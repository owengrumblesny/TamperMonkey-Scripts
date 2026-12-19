// ==UserScript==
// @name         Video Link Grabber
// @namespace    https://github.com/owengrumblesny
// @version      1.2
// @description  Right-click a video to see its file / stream links. Copy, open, download, or copy a ready-made VLC / mpv / yt-dlp command.
// @match        *://*/*
// @run-at       document-start
// @grant        GM_setClipboard
// @grant        GM_download
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      *
/*
 * ============================================================
 *  VIDEO LINK GRABBER — how it works
 * ============================================================
 *
 *  WHAT IT DOES
 *    Right-click any video -> a box pops up with every video
 *    link the page has. Copy it, open it, download it, or copy
 *    a ready-to-paste VLC / mpv / yt-dlp command.
 *    Hold SHIFT while right-clicking for the normal menu.
 *    Right-click blocked? Tampermonkey menu -> "Find video links".
 *
 *  WHERE IT FINDS LINKS
 *    1. The <video> tag itself (and its <source> tags)
 *    2. Everything the page downloaded while playing
 *       (read from performance.getEntriesByType('resource'))
 *    3. Normal <a> links pointing at video files
 *    4. The page source, searched for .m3u8 / .mpd links
 *    5. YouTube only: the player's own format list
 *       (movie_player.getPlayerResponse() -> streamingData)
 *
 *  LINK TYPES
 *    Stream playlist  .m3u8 (HLS) or .mpd (DASH). A list of small
 *                     pieces that make up the video.
 *    Video file       One complete file (.mp4, .webm...).
 *    Chunk            A partial piece. Mostly useless alone.
 *
 *  DOWNLOAD & MERGE (for .m3u8 streams)
 *    1. Reads the playlist. If it has multiple qualities,
 *       asks which one.
 *    2. Downloads every piece, 4 at a time, retrying failures.
 *    3. Glues them in order into one Blob and saves it.
 *         - Old-style streams  -> .ts  (plays in VLC/mpv)
 *         - Newer fMP4 streams -> .mp4 (init piece + fragments)
 *    4. Live streams: keeps re-reading the playlist and grabbing
 *       new pieces until you hit "Stop & save".
 *    Encrypted streams (#EXT-X-KEY) are detected and skipped.
 *
 *  YOUTUBE
 *    Normal videos have no .m3u8. Video and audio are separate
 *    tracks. "Best video + audio" downloads both and copies an
 *    ffmpeg command that joins them:
 *        ffmpeg -i video.mp4 -i audio.m4a -c copy out.mp4
 *    Some formats are scrambled by YouTube and get skipped.
 *    "Copy yt-dlp (page)" handles those. Live streams DO have
 *    an .m3u8 and can be merged like any other stream.
 *    YouTube links expire after a few hours.
 *
 *  GOOD TO KNOW
 *    - Play the video a few seconds before grabbing. Players
 *      often don't load the stream until you hit play.
 *    - Merged videos sit in memory until saved. Warns past
 *      1.5 GB (CONFIG.warnAtMB). Huge ones can crash the tab.
 *    - Tampermonkey asks permission the first time it downloads
 *      from a new domain. Pick "Always allow".
 *    - If "Download" fails on a plain file, add mp4/webm under
 *      Tampermonkey Settings -> Downloads -> Whitelisted extensions.
 *    - Copy-protected sites (Netflix, Disney+...) won't work sadly (if u have a fix pr me).
 *
 *  SETTINGS -> the CONFIG block below.
 * ============================================================
 */
// ==/UserScript==

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS
    // ---------------------------------------------------------------
    const CONFIG = {
        hijackRightClick: true, // Right-click on a video opens the grabber. Hold SHIFT for the normal menu.
        maxLinks:         25,   // How many links to show
        parallel:         4,    // Pieces downloaded at once when merging a stream
        retries:          3,    // Retries per piece before giving up
        warnAtMB:         1500, // Warn when a merged video gets this big (it's held in memory until saved)
    };

    // Remember more network requests than the default 250, so long sessions don't lose links.
    try { performance.setResourceTimingBufferSize(3000); } catch (e) {}

    // ---------------------------------------------------------------
    // Finding links
    // ---------------------------------------------------------------
    const FILE_RE = /\.(mp4|m4v|webm|mkv|mov|ogv|ogg|flv|avi|3gp)(\?|#|$)/i;
    const STREAM_RE = /\.(m3u8|mpd)(\?|#|$)|\/manifest(\.|\/|\?)|\/playlist\.m3u8/i;
    const SEGMENT_RE = /\.(ts|m4s|aac|vtt)(\?|$)|\/seg(ment)?[-_]?\d+|\/chunk[-_]?\d+|[?&]range=/i;

    function kindOf(url) {
        if (STREAM_RE.test(url)) return 'stream';
        if (FILE_RE.test(url)) return 'file';
        if (/[?&]mime=video|videoplayback/i.test(url)) return 'chunked'; // e.g. YouTube pieces
        return null;
    }

    // ---------------------------------------------------------------
    // YouTube: read the player's own format list.
    //   - Live streams: real .m3u8 (HLS) and .mpd (DASH) playlists
    //   - Normal videos: direct links for formats that aren't scrambled.
    //     Scrambled ones (signatureCipher) are left to yt-dlp, which is built for that.
    // ---------------------------------------------------------------
    function youtubeFormats() {
        if (!/(^|\.)youtube\.com$|(^|\.)youtube-nocookie\.com$/.test(location.hostname)) return null;

        const vid = new URLSearchParams(location.search).get('v') ||
            (location.pathname.match(/\/(?:shorts|live|embed)\/([\w-]{11})/) || [])[1];

        let pr = null;
        try {
            const w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
            const player = w.document.getElementById('movie_player');
            if (player && typeof player.getPlayerResponse === 'function') pr = player.getPlayerResponse();
            if (!pr && w.ytInitialPlayerResponse) pr = w.ytInitialPlayerResponse;
        } catch (e) {}

        // Last resort: dig it out of the page source (first page load only)
        if (!pr) {
            for (const s of document.scripts) {
                const t = s.textContent;
                const i = t.indexOf('ytInitialPlayerResponse = {');
                if (i === -1) continue;
                const start = t.indexOf('{', i);
                let depth = 0, end = -1, inStr = false, esc = false;
                for (let j = start; j < t.length; j++) {
                    const c = t[j];
                    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
                    if (c === '"') inStr = true;
                    else if (c === '{') depth++;
                    else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
                }
                if (end > start) { try { pr = JSON.parse(t.slice(start, end + 1)); } catch (e) {} }
                break;
            }
        }

        // YouTube is a single-page app; ignore data left over from the previous video
        if (pr && vid && pr.videoDetails && pr.videoDetails.videoId !== vid) pr = null;

        const result = { items: [], scrambled: 0, live: false, found: !!pr };
        const sd = pr && pr.streamingData;
        if (!sd) return result;

        result.live = !!(pr.videoDetails && pr.videoDetails.isLive);
        if (sd.hlsManifestUrl) result.items.push({ url: sd.hlsManifestUrl, kind: 'stream', from: 'YouTube', label: 'HLS playlist (.m3u8)' + (result.live ? ' · LIVE' : '') });
        if (sd.dashManifestUrl) result.items.push({ url: sd.dashManifestUrl, kind: 'stream', from: 'YouTube', label: 'DASH playlist (.mpd)' + (result.live ? ' · LIVE' : '') });

        const describe = (f, muxed) => {
            const mime = (f.mimeType || '').split(';')[0];
            const container = mime.split('/')[1] || '?';
            const hasVideo = mime.startsWith('video');
            const hasAudio = muxed || mime.startsWith('audio');
            const q = hasVideo ? (f.qualityLabel || (f.height ? f.height + 'p' : '')) : (f.bitrate ? Math.round(f.bitrate / 1000) + ' kbps' : 'audio');
            const what = muxed ? 'video + audio' : hasVideo ? 'video only' : 'audio only';
            return [q, container, what].filter(Boolean).join(' · ');
        };

        for (const f of sd.formats || []) {
            if (f.url) result.items.push({ url: f.url, kind: 'file', from: 'YouTube', label: describe(f, true) });
            else if (f.signatureCipher || f.cipher) result.scrambled++;
        }
        for (const f of sd.adaptiveFormats || []) {
            if (f.url) result.items.push({ url: f.url, kind: 'file', from: 'YouTube', label: describe(f, false) });
            else if (f.signatureCipher || f.cipher) result.scrambled++;
        }
        return result;
    }

    // Look through the page source for playlist links the player hasn't loaded yet
    function scanPageSource(add) {
        let html = '';
        try { html = document.documentElement.outerHTML; } catch (e) { return; }
        if (html.length > 8e6) html = html.slice(0, 8e6); // don't choke on giant pages
        const re = /https?:(?:\\?\/){2}[^"'\s<>`]+?\.(?:m3u8|mpd)(?:[?#][^"'\s<>`]*)?/gi;
        let m;
        while ((m = re.exec(html))) {
            const url = m[0]
                .replace(/\\\//g, '/')
                .replace(/\\u0026/gi, '&')
                .replace(/&amp;/g, '&')
                .replace(/\\+$/, '');
            add(url, 'page source');
        }
    }

    function collect(clickedVideo) {
        const found = new Map(); // url -> {url, kind, from, label}

        const add = (url, from, label, forceKind) => {
            if (!url || url.startsWith('blob:') || url.startsWith('data:')) return;
            try { url = new URL(url, location.href).href; } catch (e) { return; }
            if (!forceKind && SEGMENT_RE.test(url) && !STREAM_RE.test(url)) return;
            const kind = forceKind || kindOf(url) || (from === 'video tag' ? 'file' : null);
            if (!kind || found.has(url)) return;
            found.set(url, { url, kind, from, label });
        };

        // 0. YouTube's own format list (best source on YouTube)
        const yt = youtubeFormats();
        if (yt) for (const it of yt.items) add(it.url, it.from, it.label, it.kind);

        // 1. The video you right-clicked (and its <source> tags)
        const videos = clickedVideo ? [clickedVideo, ...document.querySelectorAll('video')] : [...document.querySelectorAll('video')];
        let sawBlob = false;
        for (const v of videos) {
            if ((v.currentSrc || v.src || '').startsWith('blob:')) sawBlob = true;
            add(v.currentSrc || v.src, 'video tag');
            for (const s of v.querySelectorAll('source[src]')) add(s.src, 'video tag');
        }

        // 2. Everything the page downloaded (catches .m3u8 playlists and files loaded by players)
        for (const r of performance.getEntriesByType('resource')) add(r.name, 'network');

        // 3. Plain links on the page that point at video files
        for (const a of document.querySelectorAll('a[href]')) {
            if (FILE_RE.test(a.href) || STREAM_RE.test(a.href)) add(a.href, 'page link');
        }

        // 4. Playlist links buried in the page source / player config
        scanPageSource(add);

        // On YouTube, hide the random partial chunks; the format list above is better
        let all = [...found.values()];
        if (yt && yt.found) all = all.filter((x) => x.kind !== 'chunked');

        // Streams first, then files, then chunk junk last
        const order = { stream: 0, file: 1, chunked: 2 };
        const list = all.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, CONFIG.maxLinks);
        return { list, sawBlob, yt };
    }

    // ---------------------------------------------------------------
    // Dialog (in a shadow root so the site's CSS can't mess it up,
    // built with DOM calls so sites that block innerHTML still work)
    // ---------------------------------------------------------------
    const quote = (s) => '"' + s.replace(/"/g, '\\"') + '"';

    function fileNameFor(url) {
        try {
            const last = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
            if (FILE_RE.test(last)) return last.replace(/[\\/:*?"<>|]/g, '_');
        } catch (e) {}
        return (document.title || 'video').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + '.mp4';
    }

    function openDialog(clickedVideo) {
        const old = document.getElementById('tm-vlg-host');
        if (old) old.remove();

        const { list, sawBlob, yt } = collect(clickedVideo);

        const hostEl = document.createElement('div');
        hostEl.id = 'tm-vlg-host';
        hostEl.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
        const root = hostEl.attachShadow({ mode: 'open' });

        const style = document.createElement('style');
        style.textContent = `
            * { box-sizing: border-box; }
            .overlay { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center;
                       font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111827; }
            .box { width: min(720px, 94vw); max-height: 86vh; overflow: auto; background: #fff; border-radius: 14px; padding: 18px 20px;
                   box-shadow: 0 20px 50px rgba(0,0,0,.35); }
            h2 { margin: 0 0 4px; font-size: 17px; }
            .sub { color: #6b7280; font-size: 12px; margin-bottom: 12px; }
            .item { border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
            .tag { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; margin-right: 6px; text-transform: uppercase; }
            .tag.stream { background: #dbeafe; color: #1e40af; }
            .tag.file { background: #dcfce7; color: #166534; }
            .tag.chunked { background: #f3f4f6; color: #4b5563; }
            .url { font: 12px ui-monospace, Menlo, Consolas, monospace; word-break: break-all; color: #374151; margin: 6px 0 8px; max-height: 3.6em; overflow: hidden; }
            .btns { display: flex; flex-wrap: wrap; gap: 6px; }
            button { font: 600 12px system-ui, sans-serif; padding: 5px 10px; border-radius: 7px; border: 1px solid #d1d5db; background: #f9fafb; color: #111827; cursor: pointer; }
            button:hover { background: #f3f4f6; }
            button.main { background: #111827; color: #fff; border-color: #111827; }
            .note { background: #fef3c7; color: #92400e; padding: 8px 10px; border-radius: 8px; font-size: 12px; margin-bottom: 10px; }
            .empty { color: #6b7280; padding: 12px 0; }
            .foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
            .flash { color: #059669; font-weight: 600; font-size: 12px; min-height: 1em; }
        `;

        const mk = (tag, cls, text) => {
            const n = document.createElement(tag);
            if (cls) n.className = cls;
            if (text !== undefined) n.textContent = text;
            return n;
        };

        const overlay = mk('div', 'overlay');
        const box = mk('div', 'box');
        const flash = mk('div', 'flash');
        const say = (t) => { flash.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => (flash.textContent = ''), 2500); };
        const copy = (t, label) => { GM_setClipboard(t, 'text'); say('Copied ' + label); };
        const close = () => hostEl.remove();

        box.append(mk('h2', '', '🎬 Video links'), mk('div', 'sub', location.hostname + ' · ' + list.length + ' found'));

        if (yt && yt.found) {
            const bits = [];
            if (!yt.live) bits.push('YouTube only gives .m3u8 playlists for LIVE streams. Normal videos stream as separate video and audio pieces.');
            if (yt.scrambled) bits.push(yt.scrambled + ' format(s) are scrambled by YouTube. "Copy yt-dlp (page)" gets every quality, merged, with sound.');
            bits.push('YouTube links expire after a few hours and only work on your internet connection.');
            box.append(mk('div', 'note', bits.join(' ')));
        } else if (sawBlob && !list.some((l) => l.kind === 'stream' || l.kind === 'file')) {
            box.append(mk('div', 'note', 'This video streams in chunks (no single file). If no playlist shows up, use "Copy yt-dlp (page)" below. It handles most sites, including YouTube.'));
        }

        if (!list.length) {
            box.append(mk('div', 'empty', 'No video links found yet. Play the video for a few seconds, then try again.'));
        }

        for (const item of list) {
            const row = mk('div', 'item');
            const head = mk('div');
            head.append(
                mk('span', 'tag ' + item.kind, item.kind === 'stream' ? 'Stream playlist' : item.kind === 'file' ? 'Video file' : 'Chunk (partial)'),
            );
            if (item.label) {
                const lab = mk('span', '', item.label);
                lab.style.cssText = 'font-weight:600;font-size:13px;margin-right:6px;';
                head.append(lab);
            }
            head.append(mk('span', 'sub', 'from ' + item.from));
            const url = mk('div', 'url', item.url);
            url.title = item.url;

            const btns = mk('div', 'btns');
            const b = (label, fn, main) => {
                const x = mk('button', main ? 'main' : '', label);
                x.type = 'button';
                x.addEventListener('click', fn);
                btns.append(x);
            };

            const isHls = item.kind === 'stream' && /\.m3u8|m3u8|hls/i.test(item.url + ' ' + (item.label || ''));
            if (isHls) {
                b('⬇ Download & merge', () => { close(); mergeStream(item.url, item.label || 'stream'); }, true);
                b('Copy link', () => copy(item.url, 'link'));
            } else {
                b('Copy link', () => copy(item.url, 'link'), true);
            }
            b('Open', () => GM_openInTab(item.url, { active: true }));
            if (item.kind === 'file') {
                b('Download', () => {
                    say('Downloading…');
                    GM_download({
                        url: item.url,
                        name: fileNameFor(item.url),
                        headers: { Referer: location.href },
                        onerror: () => { say('Direct download blocked. Opening it instead; right-click → Save video as.'); GM_openInTab(item.url, { active: true }); },
                        onload: () => say('Download finished'),
                    });
                });
            }
            b('VLC', () => copy('vlc ' + quote(item.url), 'VLC command'));
            b('mpv', () => copy('mpv --referrer=' + quote(location.href) + ' ' + quote(item.url), 'mpv command'));
            b('yt-dlp', () => copy('yt-dlp --referer ' + quote(location.href) + ' ' + quote(item.url), 'yt-dlp command'));

            row.append(head, url, btns);
            box.append(row);
        }

        const foot = mk('div', 'foot');
        const left = mk('div', 'btns');
        const pageBtn = mk('button', '', 'Copy yt-dlp (page)');
        pageBtn.type = 'button';
        pageBtn.title = 'Let yt-dlp figure out the video from the page address. Best for YouTube and big sites.';
        pageBtn.addEventListener('click', () => copy('yt-dlp ' + quote(location.href), 'yt-dlp page command'));
        // YouTube: best video-only + best audio-only, then a one-line ffmpeg merge
        if (yt && yt.found) {
            const files = list.filter((l) => l.from === 'YouTube' && l.kind === 'file' && l.label);
            const vids = files.filter((l) => /video only/.test(l.label));
            const auds = files.filter((l) => /audio only/.test(l.label));
            if (vids.length && auds.length) {
                const best = (arr) => arr.slice().sort((a, b) => (parseInt(b.label, 10) || 0) - (parseInt(a.label, 10) || 0))[0];
                const v = best(vids), a = best(auds);
                const base = safeName(document.title);
                const vExt = /webm/.test(v.label) ? 'webm' : 'mp4';
                const aExt = /webm/.test(a.label) ? 'webm' : 'm4a';
                const ytBtn = mk('button', 'main', '⬇ Best video + audio');
                ytBtn.type = 'button';
                ytBtn.title = v.label + '  +  ' + a.label;
                ytBtn.addEventListener('click', () => {
                    GM_download({ url: v.url, name: base + ' (video).' + vExt });
                    GM_download({ url: a.url, name: base + ' (audio).' + aExt });
                    const out = vExt === 'webm' || aExt === 'webm' ? 'mkv' : 'mp4';
                    copy(`ffmpeg -i "${base} (video).${vExt}" -i "${base} (audio).${aExt}" -c copy "${base}.${out}"`, 'ffmpeg merge command. Paste it in a terminal once both finish');
                });
                left.append(ytBtn);
            }
        }

        const refresh = mk('button', '', 'Rescan');
        refresh.type = 'button';
        refresh.addEventListener('click', () => openDialog(clickedVideo));
        left.append(pageBtn, refresh);

        const closeBtn = mk('button', 'main', 'Close');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', close);

        foot.append(left, flash, closeBtn);
        box.append(foot);

        overlay.append(box);
        overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
        root.append(style, overlay);

        // Esc closes; keep the site's keyboard shortcuts from firing underneath
        hostEl.tabIndex = -1;
        hostEl.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });

        (document.body || document.documentElement).appendChild(hostEl);
        hostEl.focus();
    }

    // ===============================================================
    // STREAM MERGER — downloads every piece of an .m3u8 stream and
    // glues them into one file. Works for normal (unencrypted) HLS,
    // both finished videos and live streams (records until you hit Stop).
    // ===============================================================
    function gmGet(url, type) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType: type || 'text',
                headers: { Referer: location.href },
                timeout: 30000,
                onload: (r) => (r.status >= 200 && r.status < 300) ? resolve(r) : reject(new Error('HTTP ' + r.status)),
                onerror: () => reject(new Error('network error')),
                ontimeout: () => reject(new Error('timed out')),
            });
        });
    }

    async function getWithRetry(url, type) {
        let lastErr;
        for (let i = 0; i <= CONFIG.retries; i++) {
            try { return await gmGet(url, type); } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); }
        }
        throw lastErr;
    }

    // Parse KEY=VALUE,KEY="quoted, value" attribute lists
    function attrs(str) {
        const out = {};
        const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
        let m;
        while ((m = re.exec(str))) out[m[1]] = m[2].replace(/^"|"$/g, '');
        return out;
    }

    const abs = (u, base) => new URL(u, base).href;

    function parseMaster(text, base) {
        const lines = text.split(/\r?\n/);
        const variants = [];
        const audios = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('#EXT-X-STREAM-INF:')) {
                const a = attrs(line.slice(18));
                let j = i + 1;
                while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) j++;
                if (j < lines.length) variants.push({
                    url: abs(lines[j].trim(), base),
                    bw: +a.BANDWIDTH || 0,
                    res: a.RESOLUTION || '',
                    audio: a.AUDIO || '',
                });
            } else if (line.startsWith('#EXT-X-MEDIA:')) {
                const a = attrs(line.slice(13));
                if (a.TYPE === 'AUDIO' && a.URI) audios.push({ url: abs(a.URI, base), group: a['GROUP-ID'], name: a.NAME || a.LANGUAGE || 'audio' });
            }
        }
        variants.sort((x, y) => y.bw - x.bw);
        return { variants, audios };
    }

    function parseMedia(text, base) {
        const lines = text.split(/\r?\n/);
        const segs = [];
        let init = null, encrypted = false, ended = false, target = 6, seq = 0;
        for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            if (line.startsWith('#EXT-X-KEY:')) {
                const a = attrs(line.slice(11));
                if (a.METHOD && a.METHOD !== 'NONE') encrypted = true;
            } else if (line.startsWith('#EXT-X-MAP:')) {
                const a = attrs(line.slice(11));
                if (a.URI) init = abs(a.URI, base);
            } else if (line.startsWith('#EXT-X-ENDLIST')) {
                ended = true;
            } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
                target = parseFloat(line.split(':')[1]) || 6;
            } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
                seq = parseInt(line.split(':')[1], 10) || 0;
            } else if (!line.startsWith('#')) {
                segs.push(abs(line, base));
            }
        }
        return { segs, init, encrypted, ended, target, seq };
    }

    function safeName(s) {
        return (s || 'video').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90) || 'video';
    }

    function saveBlob(parts, name, type) {
        const blob = new Blob(parts, { type });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        (document.body || document.documentElement).appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 120000);
        return blob.size;
    }

    const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

    // ---------- Progress panel (bottom-right, stays open after you close the link box) ----------
    function makePanel(title) {
        const host = document.createElement('div');
        host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
        const root = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = `
            .p { width: 340px; background: #111827; color: #f9fafb; border-radius: 12px; padding: 12px 14px;
                 font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,.4); }
            .t { font-weight: 700; margin-bottom: 6px; word-break: break-word; }
            .s { color: #d1d5db; font-size: 12px; min-height: 1.2em; white-space: pre-wrap; }
            .bar { height: 6px; background: #374151; border-radius: 3px; overflow: hidden; margin: 8px 0; }
            .fill { height: 100%; width: 0; background: #34d399; transition: width .2s; }
            .row { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; margin-top: 6px; }
            button { font: 600 12px system-ui, sans-serif; padding: 5px 10px; border-radius: 7px; border: none; cursor: pointer; background: #374151; color: #fff; }
            button.go { background: #059669; }
            button.stop { background: #dc2626; }
            .opts { display: flex; flex-direction: column; gap: 5px; margin-top: 6px; }
            .opts button { text-align: left; background: #1f2937; border: 1px solid #374151; }
            .opts button:hover { background: #374151; }
        `;
        const p = document.createElement('div'); p.className = 'p';
        const t = document.createElement('div'); t.className = 't'; t.textContent = title;
        const s = document.createElement('div'); s.className = 's';
        const bar = document.createElement('div'); bar.className = 'bar';
        const fill = document.createElement('div'); fill.className = 'fill'; bar.append(fill);
        const opts = document.createElement('div'); opts.className = 'opts';
        const row = document.createElement('div'); row.className = 'row';
        p.append(t, s, bar, opts, row);
        root.append(style, p);
        document.documentElement.appendChild(host);

        const button = (label, cls, fn) => {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = label; if (cls) b.className = cls;
            b.addEventListener('click', fn);
            return b;
        };
        return {
            status: (txt) => { s.textContent = txt; },
            progress: (frac) => { fill.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%'; },
            hideBar: () => { bar.style.display = 'none'; },
            choices: (list) => { opts.replaceChildren(...list.map((c) => button(c.label, '', c.onClick))); },
            clearChoices: () => opts.replaceChildren(),
            buttons: (list) => { row.replaceChildren(...list.map((b) => button(b.label, b.cls, b.onClick))); },
            close: () => host.remove(),
        };
    }

    // ---------- Entry point: given any .m3u8 link ----------
    async function mergeStream(url, label) {
        const panel = makePanel('⬇ ' + (label || 'Stream'));
        const closeBtn = { label: 'Close', onClick: () => panel.close() };
        panel.buttons([closeBtn]);
        panel.status('Reading playlist…');

        try {
            const text = (await getWithRetry(url)).responseText;
            if (!text.includes('#EXTM3U')) throw new Error('That link isn\'t an HLS (.m3u8) playlist.');

            if (text.includes('#EXT-X-STREAM-INF')) {
                // Master playlist: let you pick the quality
                const { variants, audios } = parseMaster(text, url);
                if (!variants.length) throw new Error('Playlist has no video qualities.');
                panel.hideBar();
                panel.status('Pick a quality:');
                const choices = variants.map((v) => ({
                    label: (v.res ? v.res.split('x')[1] + 'p' : 'Quality') + ' · ' + Math.round(v.bw / 1000) + ' kbps',
                    onClick: () => {
                        panel.close();
                        const sepAudio = v.audio && audios.find((a) => a.group === v.audio);
                        mergeMedia(v.url, (v.res ? v.res.split('x')[1] + 'p' : 'video'), sepAudio);
                    },
                }));
                for (const a of audios) {
                    choices.push({ label: '🔊 Audio only · ' + a.name, onClick: () => { panel.close(); mergeMedia(a.url, 'audio ' + a.name); } });
                }
                panel.choices(choices);
                return;
            }

            panel.close();
            mergeMedia(url, label || 'video');
        } catch (e) {
            panel.status('❌ ' + e.message);
        }
    }

    // ---------- Download + glue one media playlist ----------
    async function mergeMedia(url, label, separateAudio) {
        const panel = makePanel('⬇ ' + safeName(document.title) + ' · ' + label);
        let cancelled = false;
        let stopLive = false;
        const cancelBtn = { label: 'Cancel', cls: 'stop', onClick: () => { cancelled = true; panel.status('Cancelling…'); } };
        panel.buttons([cancelBtn]);
        panel.status('Reading playlist…');

        try {
            const first = parseMedia((await getWithRetry(url)).responseText, url);
            if (first.encrypted) {
                panel.hideBar();
                panel.status('🔒 This stream is encrypted, so it can\'t be merged here.');
                panel.buttons([{ label: 'Close', onClick: () => panel.close() }]);
                return;
            }
            if (!first.segs.length) throw new Error('Playlist has no pieces.');

            const isFmp4 = !!first.init || /\.(m4s|mp4)(\?|$)/i.test(first.segs[0]);
            const isAudio = /\.(aac|mp3)(\?|$)/i.test(first.segs[0]);
            const ext = isFmp4 ? 'mp4' : isAudio ? (/\.mp3/i.test(first.segs[0]) ? 'mp3' : 'aac') : 'ts';
            const type = isFmp4 ? 'video/mp4' : isAudio ? 'audio/aac' : 'video/mp2t';
            const fileName = safeName(document.title) + ' - ' + safeName(label) + '.' + ext;

            const initBuf = first.init ? (await getWithRetry(first.init, 'arraybuffer')).response : null;
            let bytes = initBuf ? initBuf.byteLength : 0;
            let warned = false;
            const sizeCheck = () => {
                if (!warned && bytes > CONFIG.warnAtMB * 1048576) {
                    warned = true;
                    alert('This video is over ' + CONFIG.warnAtMB + ' MB. It\'s held in memory until saved; very big ones can crash the tab. Cancel if your computer is struggling.');
                }
            };

            let parts;

            if (first.ended) {
                // ---- Finished video: grab all pieces in parallel ----
                const segs = first.segs;
                const chunks = new Array(segs.length);
                let done = 0, next = 0;

                const worker = async () => {
                    while (!cancelled && next < segs.length) {
                        const i = next++;
                        const r = await getWithRetry(segs[i], 'arraybuffer');
                        chunks[i] = r.response;
                        bytes += r.response.byteLength;
                        done++;
                        panel.progress(done / segs.length);
                        panel.status(`Piece ${done} of ${segs.length} · ${mb(bytes)}`);
                        sizeCheck();
                    }
                };
                await Promise.all(Array.from({ length: Math.min(CONFIG.parallel, segs.length) }, worker));
                if (cancelled) { panel.status('Cancelled.'); panel.buttons([{ label: 'Close', onClick: () => panel.close() }]); return; }
                parts = chunks;
            } else {
                // ---- Live stream: record new pieces until you press Stop ----
                panel.hideBar();
                const seen = new Set();
                const chunks = [];
                const started = Date.now();
                panel.buttons([
                    { label: '⏹ Stop & save', cls: 'go', onClick: () => { stopLive = true; panel.status('Finishing…'); } },
                    cancelBtn,
                ]);

                let pl = first;
                while (!cancelled && !stopLive) {
                    for (let k = 0; k < pl.segs.length && !cancelled && !stopLive; k++) {
                        const key = (pl.seq + k) + '|' + pl.segs[k].split('?')[0];
                        if (seen.has(key)) continue;
                        seen.add(key);
                        try {
                            const r = await getWithRetry(pl.segs[k], 'arraybuffer');
                            chunks.push(r.response);
                            bytes += r.response.byteLength;
                            sizeCheck();
                        } catch (e) { /* skip a dropped piece, keep recording */ }
                        const secs = Math.round((Date.now() - started) / 1000);
                        panel.status(`🔴 Recording ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · ${chunks.length} pieces · ${mb(bytes)}`);
                    }
                    if (pl.ended || cancelled || stopLive) break;
                    await new Promise((r) => setTimeout(r, Math.max(1000, pl.target * 500)));
                    try { pl = parseMedia((await getWithRetry(url)).responseText, url); } catch (e) { /* retry next loop */ }
                }
                if (cancelled) { panel.status('Cancelled.'); panel.buttons([{ label: 'Close', onClick: () => panel.close() }]); return; }
                parts = chunks;
            }

            panel.status('Gluing pieces together…');
            const size = saveBlob(initBuf ? [initBuf, ...parts] : parts, fileName, type);

            let msg = '✅ Saved ' + fileName + ' (' + mb(size) + ')';
            if (ext === 'ts') msg += '\n.ts files play in VLC/mpv. Want .mp4? ffmpeg -i "file.ts" -c copy "file.mp4"';
            if (separateAudio) msg += '\n\n⚠ This stream keeps audio separate, so this file may be silent.';
            panel.progress(1);
            panel.status(msg);

            const btns = [{ label: 'Close', onClick: () => panel.close() }];
            if (separateAudio) {
                btns.unshift({ label: '🔊 Get the audio too', cls: 'go', onClick: () => { panel.close(); mergeMedia(separateAudio.url, 'audio ' + separateAudio.name); } });
            }
            panel.buttons(btns);
        } catch (e) {
            panel.status('❌ Failed: ' + e.message);
            panel.buttons([{ label: 'Close', onClick: () => panel.close() }]);
        }
    }

    // ---------------------------------------------------------------
    // Right-click on a video (even if the site lays a transparent div on top of it)
    // ---------------------------------------------------------------
    function videoAt(x, y) {
        for (const n of document.elementsFromPoint(x, y)) {
            if (n.tagName === 'VIDEO') return n;
        }
        // Fallback: any video whose box contains the click
        for (const v of document.querySelectorAll('video')) {
            const r = v.getBoundingClientRect();
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && r.width > 50) return v;
        }
        return null;
    }

    if (CONFIG.hijackRightClick) {
        window.addEventListener('contextmenu', (e) => {
            if (e.shiftKey) return; // Shift + right-click = normal menu
            if (e.target && e.target.id === 'tm-vlg-host') return;
            const v = videoAt(e.clientX, e.clientY);
            if (!v) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            openDialog(v);
        }, true);
    }

    // Backup for sites where right-click is blocked or the video is hidden
    GM_registerMenuCommand('🎬 Find video links on this page', () => openDialog(null));
})();
