// ==UserScript==
// @name         Spotify Web Enhancer
// @namespace    https://github.com/owengrumblesny
// @version      1.0
// @description  Full-page Library grid (playlists + artists), hides the library sidebar, debloats Home, mutes ads, themes, playlist export, sleep timer, copy now playing.
// @match        https://open.spotify.com/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// ==/UserScript==

/*
 * ============================================================
 *  SPOTIFY WEB ENHANCER — how it works
 * ============================================================
 *  LIBRARY PAGE   "Library" button in the top bar (or Alt+Y) opens a full page
 *                 of your playlists, artists and albums as big cards, with
 *                 search, filters and sorting. Hover a card for a ▶ play button.
 *                 It reads your library from Spotify's sidebar (scrolling it in
 *                 the background) and caches it, so it opens instantly.
 *  HIDE SIDEBAR   The left "Your Library" bar is moved off-screen (still loaded,
 *                 so the Library page can read it). Main view gets the space.
 *  DEBLOAT        Hides podcast/audiobook shelves and chips, Premium upsells,
 *                 "Install app" buttons and banner ads.
 *  MUTE ADS       Watches the player. When an ad plays it clicks mute, then
 *                 unmutes when your music returns. (It mutes; it can't skip.)
 *  THEME          Recolors Spotify via its own color variables. Presets below.
 *  TOOLS (🛠)     Export playlist to CSV/text, copy now playing (Alt+C),
 *                 sleep timer (15/30/45/60 min or end of song).
 *  SETTINGS -> CONFIG below.
 * ============================================================
 */

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS
    // ---------------------------------------------------------------
    const CONFIG = {
        // Library
        libraryPage:     true,   // Add the full-page Library grid
        hideSidebar:     true,   // Move the left library bar off-screen
        libraryHotkey:   'y',    // Alt + this opens the Library page

        // Debloat
        hidePodcasts:    true,   // Podcast / show / episode shelves and chips
        hideAudiobooks:  true,   // Audiobook shelves and chips
        hideUpsells:     true,   // "Explore Premium", "Install App", upgrade banners
        hideBannerAds:   true,   // Visual ad slots on Home

        // Ads
        muteAds:         true,   // Mute audio ads, unmute after

        // Look
        theme:           'midnight', // 'default' | 'midnight' | 'oled' | 'nord' | 'rose'
        accent:          '',         // Override accent color, e.g. '#ff5c8a' ('' = theme's own)
        compact:         true,       // Tighter track rows

        // Tools
        toolsButton:     true,   // 🛠 menu in the top bar
        exportButton:    true,   // "Export" button on playlist/album pages
        copyHotkey:      'c',    // Alt + this copies "Song – Artist"
    };

    const THEMES = {
        midnight: { base: '#0b0f1a', highlight: '#161c2c', press: '#1d2438', elevated: '#121726', elevatedHi: '#1a2133', text: '#e6e9f2', subdued: '#9aa3b8', accent: '#8b5cf6' },
        oled:     { base: '#000000', highlight: '#121212', press: '#1a1a1a', elevated: '#0a0a0a', elevatedHi: '#161616', text: '#ffffff', subdued: '#a7a7a7', accent: '#1ed760' },
        nord:     { base: '#2e3440', highlight: '#3b4252', press: '#434c5e', elevated: '#353b49', elevatedHi: '#3f4656', text: '#eceff4', subdued: '#a3acc0', accent: '#88c0d0' },
        rose:     { base: '#191724', highlight: '#26233a', press: '#2f2b45', elevated: '#1f1d2e', elevatedHi: '#2a2740', text: '#e0def4', subdued: '#908caa', accent: '#ebbcba' },
    };

    // ===============================================================
    // CSS
    // ===============================================================
    let css = '';
    const hide = (sel) => { css += sel + ' { display: none !important; }\n'; };

    if (CONFIG.hideUpsells) {
        hide([
            'button[data-testid="upgrade-button"]',
            'a[href*="/premium"][data-testid]',
            'a[href^="https://www.spotify.com/premium"]',
            'a[href*="/download"][data-testid]',
            '[data-testid="install-app-button"]',
            '[data-testid="premium-upsell"]',
        ].join(', '));
    }
    if (CONFIG.hideBannerAds) {
        hide([
            '[data-testid="ad-slot-container"]',
            '[data-testid="leaderboard-ad-wrapper"]',
            '[data-testid="home-ads-container"]',
            '[data-testid="embedded-ad"]',
            '[data-testid="billboard-minimized"]',
            '.desktop-ad',
        ].join(', '));
    }

    // Sidebar off-screen but still rendered (so the Library page can read it).
    if (CONFIG.hideSidebar) {
        css += `
            html:not(.tmsp-show-sidebar) .Root__nav-bar,
            html:not(.tmsp-show-sidebar) #Desktop_LeftSidebar_Id {
                position: fixed !important; left: -10000px !important; top: 0 !important;
                width: 320px !important; height: 100vh !important; visibility: visible !important;
            }
            html:not(.tmsp-show-sidebar) .Root__nav-bar + .LayoutResizer__resize-bar,
            html:not(.tmsp-show-sidebar) [data-testid="LayoutResizer__resize-bar"]:first-of-type { display: none !important; }
        `;
    }

    // Theme
    const T = THEMES[CONFIG.theme];
    if (T) {
        const accent = CONFIG.accent || T.accent;
        css += `
            .encore-dark-theme, .encore-dark-theme .encore-base-set, .encore-dark-theme .encore-muted-accent-set {
                --background-base: ${T.base} !important;
                --background-highlight: ${T.highlight} !important;
                --background-press: ${T.press} !important;
                --background-elevated-base: ${T.elevated} !important;
                --background-elevated-highlight: ${T.elevatedHi} !important;
                --background-elevated-press: ${T.press} !important;
                --background-tinted-base: ${T.highlight} !important;
                --text-base: ${T.text} !important;
                --text-subdued: ${T.subdued} !important;
                --text-bright-accent: ${accent} !important;
                --essential-bright-accent: ${accent} !important;
                --decorative-subdued: ${T.press} !important;
            }
            .encore-dark-theme .encore-bright-accent-set {
                --background-base: ${accent} !important;
                --background-highlight: color-mix(in srgb, ${accent} 85%, #fff) !important;
                --background-press: color-mix(in srgb, ${accent} 80%, #000) !important;
            }
            body, .Root, .Root__top-container, .Root__now-playing-bar { background-color: ${T.base} !important; }
            .Root__main-view, .Root__right-sidebar, .Root__nav-bar { background-color: ${T.base} !important; }
            :root { --tmsp-accent: ${accent}; --tmsp-bg: ${T.base}; --tmsp-card: ${T.elevated}; --tmsp-card-hi: ${T.elevatedHi}; --tmsp-text: ${T.text}; --tmsp-sub: ${T.subdued}; }
        `;
    } else {
        css += `:root { --tmsp-accent: ${CONFIG.accent || '#1ed760'}; --tmsp-bg: #121212; --tmsp-card: #181818; --tmsp-card-hi: #282828; --tmsp-text: #fff; --tmsp-sub: #b3b3b3; }`;
    }

    if (CONFIG.compact) {
        css += `
            [data-testid="tracklist-row"] { height: 44px !important; min-height: 44px !important; }
            [data-testid="tracklist-row"] img { width: 32px !important; height: 32px !important; }
        `;
    }

    // Script UI
    css += `
        .tmsp-hidden { display: none !important; }
        .tmsp-topbtn {
            display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 14px; margin-left: 8px;
            border-radius: 999px; border: none; cursor: pointer; font: 700 14px/1 inherit;
            background: var(--tmsp-card-hi); color: var(--tmsp-text);
        }
        .tmsp-topbtn:hover { transform: scale(1.04); }
        .tmsp-topbtn.active { background: var(--tmsp-accent); color: #000; }
        .tmsp-float { position: fixed; top: 12px; left: 90px; z-index: 9999; }

        .tmsp-menu {
            position: fixed; z-index: 100000; min-width: 230px; padding: 6px; border-radius: 8px;
            background: var(--tmsp-card-hi); color: var(--tmsp-text); box-shadow: 0 16px 40px rgba(0,0,0,.6);
            font: 14px/1.3 inherit;
        }
        .tmsp-menu button {
            display: block; width: 100%; text-align: left; padding: 10px 12px; border: none; border-radius: 4px;
            background: transparent; color: inherit; font: inherit; cursor: pointer;
        }
        .tmsp-menu button:hover { background: rgba(255,255,255,.1); }
        .tmsp-menu .sep { height: 1px; background: rgba(255,255,255,.1); margin: 4px 0; }
        .tmsp-menu .lbl { padding: 6px 12px 2px; font-size: 11px; color: var(--tmsp-sub); text-transform: uppercase; letter-spacing: .06em; }

        .tmsp-toast {
            position: fixed; bottom: 110px; left: 50%; transform: translateX(-50%); z-index: 100001;
            padding: 10px 16px; border-radius: 8px; background: #fff; color: #000; font: 600 14px inherit;
            box-shadow: 0 8px 24px rgba(0,0,0,.5);
        }

        /* ---- Library page ---- */
        .tmsp-lib {
            position: absolute; inset: 0; z-index: 50; overflow-y: auto;
            background: linear-gradient(180deg, color-mix(in srgb, var(--tmsp-accent) 22%, var(--tmsp-bg)) 0, var(--tmsp-bg) 320px);
            color: var(--tmsp-text); padding: 24px 32px 60px; border-radius: 8px;
        }
        .tmsp-lib h1 { font-size: 48px; font-weight: 900; margin: 18px 0 18px; letter-spacing: -.02em; }
        .tmsp-lib-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 20px; position: sticky; top: -24px; padding: 12px 0; z-index: 2;
                        background: color-mix(in srgb, var(--tmsp-bg) 92%, transparent); backdrop-filter: blur(8px); }
        .tmsp-chip { padding: 7px 14px; border-radius: 999px; border: none; cursor: pointer; font: 600 13px inherit;
                     background: rgba(255,255,255,.08); color: var(--tmsp-text); }
        .tmsp-chip:hover { background: rgba(255,255,255,.14); }
        .tmsp-chip.on { background: var(--tmsp-text); color: #000; }
        .tmsp-search { flex: 1 1 200px; max-width: 320px; padding: 9px 14px; border-radius: 999px; border: 1px solid rgba(255,255,255,.15);
                       background: rgba(255,255,255,.06); color: var(--tmsp-text); font: 14px inherit; outline: none; }
        .tmsp-search:focus { border-color: var(--tmsp-accent); }
        .tmsp-sel { padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,.06); color: var(--tmsp-text); border: 1px solid rgba(255,255,255,.15); font: 13px inherit; }
        .tmsp-sec { margin: 26px 0 12px; font-size: 22px; font-weight: 800; }
        .tmsp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 18px; }
        .tmsp-card { position: relative; padding: 12px; border-radius: 8px; background: var(--tmsp-card); cursor: pointer; transition: background .2s; text-decoration: none; color: inherit; display: block; }
        .tmsp-card:hover { background: var(--tmsp-card-hi); }
        .tmsp-img { position: relative; width: 100%; aspect-ratio: 1; border-radius: 6px; overflow: hidden; background: #333; box-shadow: 0 8px 24px rgba(0,0,0,.5); margin-bottom: 12px; }
        .tmsp-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .tmsp-card.artist .tmsp-img { border-radius: 50%; }
        .tmsp-img .ph { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 48px; color: var(--tmsp-sub); }
        .tmsp-liked .tmsp-img { background: linear-gradient(135deg, #450af5, #c4efd9); }
        .tmsp-play {
            position: absolute; right: 18px; bottom: 74px; width: 46px; height: 46px; border-radius: 50%; border: none; cursor: pointer;
            background: var(--tmsp-accent); color: #000; font-size: 18px; display: flex; align-items: center; justify-content: center;
            box-shadow: 0 8px 16px rgba(0,0,0,.4); opacity: 0; transform: translateY(8px); transition: all .2s;
        }
        .tmsp-card:hover .tmsp-play { opacity: 1; transform: none; }
        .tmsp-play:hover { transform: scale(1.06) !important; }
        .tmsp-title { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .tmsp-sub { color: var(--tmsp-sub); font-size: 13px; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .tmsp-empty { color: var(--tmsp-sub); padding: 30px 0; }
        .tmsp-status { color: var(--tmsp-sub); font-size: 12px; margin-left: auto; }
    `;

    GM_addStyle(css);

    // ===============================================================
    // Helpers
    // ===============================================================
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    function el(tag, props = {}, ...kids) {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (k === 'class') n.className = v;
            else if (k === 'text') n.textContent = v;
            else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
            else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
        }
        for (const kid of kids.flat()) if (kid) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
        return n;
    }

    let toastEl;
    function toast(text, ms = 2200) {
        if (toastEl) toastEl.remove();
        toastEl = el('div', { class: 'tmsp-toast', text });
        document.body.appendChild(toastEl);
        const mine = toastEl;
        setTimeout(() => mine.remove(), ms);
    }

    function scrollParent(node) {
        let n = node && node.parentElement;
        while (n && n !== document.body) {
            const s = getComputedStyle(n);
            if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 20) return n;
            n = n.parentElement;
        }
        return null;
    }

    // Navigate inside Spotify without reloading the page
    function spaGo(href) {
        if (location.pathname === href) return;
        history.pushState({}, '', href);
        window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
        setTimeout(() => { if (location.pathname !== href) location.href = href; }, 1500);
    }

    async function waitFor(fn, timeout = 8000) {
        const end = Date.now() + timeout;
        while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(150); }
        return null;
    }

    function csvCell(v) {
        const s = String(v == null ? '' : v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    function saveFile(text, name, type) {
        const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    const fileSafe = (s) => (s || 'spotify').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 90);

    // ===============================================================
    // Now playing
    // ===============================================================
    function nowPlaying() {
        const w = $('[data-testid="now-playing-widget"]');
        if (!w) return null;
        const title = $('a[href*="/track/"], a[href*="/episode/"], [data-testid="context-item-link"]', w);
        const artists = $$('a[href*="/artist/"], a[href*="/show/"]', w).map((a) => a.textContent.trim());
        return { widget: w, title: title ? title.textContent.trim() : '', artists, hasLink: !!$('a[href*="/track/"], a[href*="/episode/"], a[href*="/chapter/"]', w) };
    }

    function copyNowPlaying() {
        const np = nowPlaying();
        if (!np || !np.title) return toast('Nothing playing');
        const text = np.title + (np.artists.length ? ' – ' + np.artists.join(', ') : '');
        GM_setClipboard(text, 'text');
        toast('Copied: ' + text);
    }

    function playPauseBtn() { return $('[data-testid="control-button-playpause"]'); }
    function pausePlayback() {
        const b = playPauseBtn();
        if (b && /pause/i.test(b.getAttribute('aria-label') || '')) b.click();
    }

    // ===============================================================
    // Ad muting
    // ===============================================================
    let mutedByUs = false;
    function muteBtn() { return $('button[data-testid="volume-bar-toggle-mute-button"]'); }

    function adPlaying() {
        if (/advertisement/i.test(document.title)) return true;
        const np = nowPlaying();
        if (!np) return false;
        const txt = (np.widget.textContent || '').trim();
        if (/\badvertisement\b/i.test(txt)) return true;
        // Ads show text in the widget but no link to a track/episode
        return txt.length > 0 && !np.hasLink && !$('a[href*="/local"]', np.widget);
    }

    function adLoop() {
        if (!CONFIG.muteAds) return;
        const btn = muteBtn();
        if (!btn) return;
        const label = btn.getAttribute('aria-label') || '';
        const isMuted = /unmute/i.test(label);
        if (adPlaying()) {
            if (!isMuted) { btn.click(); mutedByUs = true; toast('🔇 Ad muted'); }
        } else if (mutedByUs) {
            if (isMuted) btn.click();
            mutedByUs = false;
        }
    }

    // ===============================================================
    // Debloat: shelves and chips
    // ===============================================================
    const POD_RE = /\/(show|episode)\//;
    const BOOK_RE = /\/audiobook\//;
    const CONTENT_RE = /\/(album|playlist|artist|track|show|episode|audiobook)\//;
    const POD_HEAD = /podcast|episode|\bshows?\b/i;
    const BOOK_HEAD = /audiobook/i;
    const UPSELL_TEXT = /^(explore premium|upgrade|try premium|get premium|go premium|install app|try \d+ months? (for )?\$?0)$/i;

    function debloat() {
        // Shelves
        for (const sec of $$('section')) {
            if (sec.dataset.tmsp) continue;
            if ($$('h2', sec).length > 3) continue; // a wrapper, not a shelf
            const links = $$('a[href]', sec).map((a) => a.getAttribute('href'));
            const content = links.filter((h) => CONTENT_RE.test(h));
            const head = ($('h2', sec) || {}).textContent || sec.getAttribute('aria-label') || '';
            const pod = content.filter((h) => POD_RE.test(h)).length;
            const book = content.filter((h) => BOOK_RE.test(h)).length;
            const isPod = CONFIG.hidePodcasts && (POD_HEAD.test(head) || (content.length >= 2 && pod / content.length >= 0.5));
            const isBook = CONFIG.hideAudiobooks && (BOOK_HEAD.test(head) || (content.length >= 2 && book / content.length >= 0.5));
            if (isPod || isBook) { sec.classList.add('tmsp-hidden'); sec.dataset.tmsp = '1'; }
        }

        // Filter chips (Home, Search, sidebar)
        for (const chip of $$('button, [role="checkbox"]')) {
            if (chip.dataset.tmsp) continue;
            const t = (chip.textContent || '').trim();
            if ((CONFIG.hidePodcasts && /^(podcasts|podcasts & shows)$/i.test(t)) || (CONFIG.hideAudiobooks && /^audiobooks$/i.test(t))) {
                chip.classList.add('tmsp-hidden');
                chip.dataset.tmsp = '1';
            }
        }

        // Upsell buttons by text
        if (CONFIG.hideUpsells) {
            for (const b of $$('header button, header a, nav button, nav a, [data-testid="topbar"] button, [data-testid="topbar"] a')) {
                if (b.dataset.tmsp) continue;
                if (UPSELL_TEXT.test((b.textContent || '').trim())) { b.classList.add('tmsp-hidden'); b.dataset.tmsp = '1'; }
            }
        }
    }

    // ===============================================================
    // LIBRARY: read the (hidden) sidebar, cache it, show it as a grid
    // ===============================================================
    const URI_RE = /spotify:(playlist|artist|album|show|audiobook):([A-Za-z0-9]{22})/;
    const LIKED_RE = /spotify:(user:[^:"\s]+:collection|collection)(?![:\w])/;

    function sidebar() { return $('#Desktop_LeftSidebar_Id') || $('.Root__nav-bar'); }

    function readRow(row) {
        const html = row.outerHTML;
        let type, id, href;
        const m = html.match(URI_RE);
        if (m) { type = m[1]; id = m[2]; href = '/' + type + '/' + id; }
        else if (LIKED_RE.test(html) || /\/collection\/tracks/.test(html)) { type = 'liked'; href = '/collection/tracks'; id = 'liked'; }
        else {
            const a = $('a[href]', row);
            const h = a && a.getAttribute('href');
            const mm = h && h.match(/^\/(playlist|artist|album|show|audiobook)\/([A-Za-z0-9]{22})/);
            if (!mm) return null;
            type = mm[1]; id = mm[2]; href = h;
        }
        const titleEl = $('[data-encore-id="listRowTitle"]', row) || $('p', row) || $('span', row);
        const subEl = $('[data-encore-id="listRowSubtitle"]', row);
        const img = $('img', row);
        const title = (titleEl && titleEl.textContent.trim()) || row.getAttribute('aria-label') || '';
        if (!title) return null;
        return {
            key: type + ':' + id,
            type, href, title,
            sub: subEl ? subEl.textContent.replace(/\s+/g, ' ').trim() : '',
            img: img ? (img.currentSrc || img.src) : '',
        };
    }

    let harvesting = false;
    async function harvestLibrary() {
        if (harvesting) return GM_getValue('library', []);
        const sb = sidebar();
        if (!sb) return GM_getValue('library', []);
        harvesting = true;
        try {
            const found = new Map();
            const grab = () => {
                for (const row of $$('[role="row"], li[role="listitem"], [data-testid="rootlist-item"]', sb)) {
                    const it = readRow(row);
                    if (it && !found.has(it.key)) found.set(it.key, { ...it, order: found.size });
                }
            };
            grab();
            const firstRow = $('[role="row"], li[role="listitem"]', sb);
            const scroller = scrollParent(firstRow);
            if (scroller) {
                const start = scroller.scrollTop;
                scroller.scrollTop = 0;
                await sleep(250);
                let same = 0, last = -1;
                for (let i = 0; i < 400 && same < 3; i++) {
                    grab();
                    scroller.scrollTop += scroller.clientHeight * 0.85;
                    await sleep(220);
                    if (scroller.scrollTop === last) same++; else same = 0;
                    last = scroller.scrollTop;
                }
                grab();
                scroller.scrollTop = start;
            }
            const list = [...found.values()];
            if (list.length) GM_setValue('library', list);
            return list.length ? list : GM_getValue('library', []);
        } finally {
            harvesting = false;
        }
    }

    // Play something: go to its page, then press its big green play button
    async function playItem(href) {
        spaGo(href);
        const btn = await waitFor(() => {
            if (location.pathname !== href) return null;
            return $('[data-testid="action-bar-row"] [data-testid="play-button"]') || $('main [data-testid="play-button"]');
        });
        if (btn && !/pause/i.test(btn.getAttribute('aria-label') || '')) btn.click();
    }

    let libOverlay = null;
    let libPath = '';
    const libState = { filter: 'all', sort: 'recent', q: '' };

    function closeLibrary() {
        if (libOverlay) libOverlay.remove();
        libOverlay = null;
        const b = $('.tmsp-libbtn');
        if (b) b.classList.remove('active');
    }

    function card(it) {
        const isArtist = it.type === 'artist';
        const isLiked = it.type === 'liked';
        const imgBox = el('div', { class: 'tmsp-img' },
            it.img ? el('img', { src: it.img, alt: '', loading: 'lazy' }) : el('div', { class: 'ph', text: isLiked ? '♥' : isArtist ? '👤' : '♪' }));
        const play = el('button', { class: 'tmsp-play', type: 'button', title: 'Play', text: '▶',
            onclick: (e) => { e.preventDefault(); e.stopPropagation(); closeLibrary(); playItem(it.href); } });
        const typeName = { playlist: 'Playlist', artist: 'Artist', album: 'Album', show: 'Podcast', audiobook: 'Audiobook', liked: 'Playlist' }[it.type] || '';
        let sub = it.sub || typeName;
        if (isArtist) sub = 'Artist';
        return el('a', {
            class: 'tmsp-card' + (isArtist ? ' artist' : '') + (isLiked ? ' tmsp-liked' : ''),
            href: it.href,
            onclick: (e) => { e.preventDefault(); closeLibrary(); spaGo(it.href); },
        }, imgBox, play, el('div', { class: 'tmsp-title', text: it.title }), el('div', { class: 'tmsp-sub', text: sub }));
    }

    function renderLibrary(items, statusText) {
        if (!libOverlay) return;
        const body = $('.tmsp-lib-body', libOverlay);
        const status = $('.tmsp-status', libOverlay);
        if (status && statusText !== undefined) status.textContent = statusText;

        let list = items.filter((it) => {
            if (CONFIG.hidePodcasts && it.type === 'show') return false;
            if (CONFIG.hideAudiobooks && it.type === 'audiobook') return false;
            return true;
        });
        if (libState.q) {
            const q = libState.q.toLowerCase();
            list = list.filter((it) => (it.title + ' ' + it.sub).toLowerCase().includes(q));
        }
        if (libState.sort === 'az') list = list.slice().sort((a, b) => a.title.localeCompare(b.title));
        else list = list.slice().sort((a, b) => a.order - b.order);

        const liked = list.filter((i) => i.type === 'liked');
        const playlists = list.filter((i) => i.type === 'playlist');
        const artists = list.filter((i) => i.type === 'artist');
        const albums = list.filter((i) => i.type === 'album');
        const other = list.filter((i) => i.type === 'show' || i.type === 'audiobook');

        const section = (title, arr) => arr.length ? [el('div', { class: 'tmsp-sec', text: title }), el('div', { class: 'tmsp-grid' }, arr.map(card))] : [];

        const out = [];
        const f = libState.filter;
        if (f === 'all' || f === 'playlists') out.push(...section('Playlists', [...liked, ...playlists]));
        if (f === 'all' || f === 'artists') out.push(...section('Artists', artists));
        if (f === 'all' || f === 'albums') out.push(...section('Albums', albums));
        if (f === 'all' && other.length) out.push(...section('Podcasts & Audiobooks', other));

        if (!out.length) {
            out.push(el('div', { class: 'tmsp-empty', text: items.length
                ? 'Nothing matches.'
                : 'Reading your library… If this stays empty, open Spotify\'s own "Your Library" once (Tampermonkey menu → "Show Spotify sidebar") so it loads, then come back.' }));
        }
        body.replaceChildren(...out);
    }

    async function openLibrary() {
        if (libOverlay) return closeLibrary();
        const main = $('.Root__main-view') || $('main');
        if (!main) return toast('Couldn\'t find Spotify\'s main view');
        if (getComputedStyle(main).position === 'static') main.style.position = 'relative';

        const chips = ['all', 'playlists', 'artists', 'albums'].map((f) =>
            el('button', { class: 'tmsp-chip' + (libState.filter === f ? ' on' : ''), type: 'button', 'data-f': f,
                text: f[0].toUpperCase() + f.slice(1),
                onclick: (e) => {
                    libState.filter = f;
                    $$('.tmsp-chip', libOverlay).forEach((c) => c.classList.toggle('on', c.dataset.f === f));
                    renderLibrary(GM_getValue('library', []));
                } }));

        const search = el('input', { class: 'tmsp-search', type: 'search', placeholder: 'Search your library', value: libState.q });
        search.addEventListener('input', () => { libState.q = search.value; renderLibrary(GM_getValue('library', [])); });
        search.addEventListener('keydown', (e) => e.stopPropagation()); // don't trigger Spotify shortcuts

        const sort = el('select', { class: 'tmsp-sel' },
            el('option', { value: 'recent', text: 'Recents' }),
            el('option', { value: 'az', text: 'A–Z' }));
        sort.value = libState.sort;
        sort.addEventListener('change', () => { libState.sort = sort.value; renderLibrary(GM_getValue('library', [])); });

        const refresh = el('button', { class: 'tmsp-chip', type: 'button', text: '↻ Refresh', onclick: () => refreshLib(true) });

        libOverlay = el('div', { class: 'tmsp-lib' },
            el('h1', { text: 'Your Library' }),
            el('div', { class: 'tmsp-lib-bar' }, ...chips, search, sort, refresh, el('span', { class: 'tmsp-status' })),
            el('div', { class: 'tmsp-lib-body' }));
        main.appendChild(libOverlay);
        libPath = location.pathname;
        const b = $('.tmsp-libbtn');
        if (b) b.classList.add('active');

        const cached = GM_getValue('library', []);
        renderLibrary(cached, cached.length ? 'Updating…' : 'Loading…');
        refreshLib(false);
    }

    async function refreshLib(loud) {
        if (libOverlay) $('.tmsp-status', libOverlay).textContent = 'Updating…';
        const list = await harvestLibrary();
        renderLibrary(list, list.length + ' items');
        if (loud) toast('Library refreshed: ' + list.length + ' items');
    }

    // ===============================================================
    // Playlist export
    // ===============================================================
    async function exportPlaylist(format) {
        const firstRow = $('main [data-testid="tracklist-row"]') || $('[data-testid="tracklist-row"]');
        if (!firstRow) return toast('Open a playlist or album first');
        const name = fileSafe((($('main h1') || {}).textContent || 'playlist').trim());
        const scroller = scrollParent(firstRow);
        const rows = new Map();

        const grab = () => {
            for (const row of $$('[data-testid="tracklist-row"]')) {
                const trackA = $('a[href*="/track/"], a[href*="/episode/"]', row);
                const idx = (row.closest('[aria-rowindex]') || row).getAttribute('aria-rowindex');
                const key = idx || (trackA && trackA.getAttribute('href'));
                if (!key || rows.has(key)) continue;
                const dur = $$('div, span', row).map((n) => n.childElementCount === 0 ? n.textContent.trim() : '').find((t) => /^\d+:\d{2}(:\d{2})?$/.test(t)) || '';
                rows.set(key, {
                    n: idx ? parseInt(idx, 10) - 1 : rows.size + 1,
                    title: trackA ? trackA.textContent.trim() : (($('[data-encore-id="text"]', row) || {}).textContent || '').trim(),
                    artists: [...new Set($$('a[href*="/artist/"]', row).map((a) => a.textContent.trim()))].join(', '),
                    album: (($('a[href*="/album/"]', row) || {}).textContent || '').trim(),
                    duration: dur,
                    url: trackA ? 'https://open.spotify.com' + trackA.getAttribute('href') : '',
                });
            }
        };

        toast('Reading tracks… (scrolling the list)', 60000);
        if (scroller) {
            const start = scroller.scrollTop;
            let same = 0, last = -1;
            for (let i = 0; i < 2000 && same < 4; i++) {
                grab();
                scroller.scrollTop += scroller.clientHeight * 0.8;
                await sleep(200);
                if (scroller.scrollTop === last) same++; else same = 0;
                last = scroller.scrollTop;
            }
            grab();
            scroller.scrollTop = start;
        } else {
            grab();
        }

        const list = [...rows.values()].sort((a, b) => a.n - b.n);
        if (!list.length) return toast('No tracks found');

        if (format === 'csv') {
            const lines = [['#', 'Title', 'Artists', 'Album', 'Duration', 'Spotify URL'].join(',')];
            list.forEach((t, i) => lines.push([i + 1, t.title, t.artists, t.album, t.duration, t.url].map(csvCell).join(',')));
            saveFile(lines.join('\n'), name + '.csv', 'text/csv');
        } else if (format === 'txt') {
            saveFile(list.map((t, i) => `${i + 1}. ${t.title} – ${t.artists}`).join('\n'), name + '.txt', 'text/plain');
        } else {
            GM_setClipboard(list.map((t) => `${t.title} – ${t.artists}`).join('\n'), 'text');
        }
        toast((format === 'copy' ? 'Copied ' : 'Exported ') + list.length + ' tracks');
    }

    // ===============================================================
    // Sleep timer
    // ===============================================================
    let sleepTimer = null, sleepEndSong = null, sleepUntil = 0;

    function cancelSleep(silent) {
        clearTimeout(sleepTimer); clearInterval(sleepEndSong);
        sleepTimer = sleepEndSong = null; sleepUntil = 0;
        if (!silent) toast('Sleep timer off');
        updateToolsLabel();
    }

    function setSleep(minutes) {
        cancelSleep(true);
        if (minutes === 'song') {
            const start = (nowPlaying() || {}).title;
            sleepEndSong = setInterval(() => {
                const cur = (nowPlaying() || {}).title;
                if (cur && cur !== start) { pausePlayback(); cancelSleep(true); toast('😴 Paused (end of song)'); }
            }, 1000);
            toast('😴 Pausing after this song');
        } else {
            sleepUntil = Date.now() + minutes * 60000;
            sleepTimer = setTimeout(() => { pausePlayback(); cancelSleep(true); toast('😴 Sleep timer: paused'); }, minutes * 60000);
            toast('😴 Pausing in ' + minutes + ' min');
        }
        updateToolsLabel();
    }

    function updateToolsLabel() {
        const b = $('.tmsp-toolsbtn');
        if (!b) return;
        if (sleepUntil) b.textContent = '🛠 😴' + Math.max(1, Math.ceil((sleepUntil - Date.now()) / 60000)) + 'm';
        else if (sleepEndSong) b.textContent = '🛠 😴♪';
        else b.textContent = '🛠';
    }
    setInterval(updateToolsLabel, 30000);

    // ===============================================================
    // Tools menu
    // ===============================================================
    let menuEl = null;
    function closeMenu() { if (menuEl) menuEl.remove(); menuEl = null; }

    function openMenu(anchor) {
        if (menuEl) return closeMenu();
        const item = (label, fn) => el('button', { type: 'button', text: label, onclick: () => { closeMenu(); fn(); } });
        const r = anchor.getBoundingClientRect();
        menuEl = el('div', { class: 'tmsp-menu', style: `top:${r.bottom + 6}px;left:${Math.max(8, r.left)}px;` },
            el('div', { class: 'lbl', text: 'Library' }),
            item('📚 Open Library page', openLibrary),
            item((document.documentElement.classList.contains('tmsp-show-sidebar') ? 'Hide' : 'Show') + ' Spotify sidebar', toggleSidebar),
            el('div', { class: 'sep' }),
            el('div', { class: 'lbl', text: 'This playlist' }),
            item('⬇ Export as CSV (spreadsheet)', () => exportPlaylist('csv')),
            item('⬇ Export as text list', () => exportPlaylist('txt')),
            item('📋 Copy track list', () => exportPlaylist('copy')),
            el('div', { class: 'sep' }),
            el('div', { class: 'lbl', text: 'Now playing' }),
            item('📋 Copy song – artist (Alt+' + CONFIG.copyHotkey.toUpperCase() + ')', copyNowPlaying),
            el('div', { class: 'sep' }),
            el('div', { class: 'lbl', text: 'Sleep timer' + (sleepUntil || sleepEndSong ? ' (on)' : '') }),
            item('😴 15 minutes', () => setSleep(15)),
            item('😴 30 minutes', () => setSleep(30)),
            item('😴 45 minutes', () => setSleep(45)),
            item('😴 1 hour', () => setSleep(60)),
            item('😴 End of this song', () => setSleep('song')),
            ...(sleepUntil || sleepEndSong ? [item('✖ Turn off sleep timer', () => cancelSleep())] : []),
        );
        document.body.appendChild(menuEl);
        setTimeout(() => document.addEventListener('mousedown', function off(e) {
            if (menuEl && !menuEl.contains(e.target) && e.target !== anchor) { closeMenu(); document.removeEventListener('mousedown', off); }
        }), 0);
    }

    function toggleSidebar() {
        const on = document.documentElement.classList.toggle('tmsp-show-sidebar');
        GM_setValue('showSidebar', on);
    }
    if (GM_getValue('showSidebar', false)) document.documentElement.classList.add('tmsp-show-sidebar');

    // ===============================================================
    // Top bar buttons + export button
    // ===============================================================
    function addTopButtons() {
        if ($('.tmsp-libbtn') || $('.tmsp-toolsbtn')) return;
        const home = $('[data-testid="home-button"]') || $('a[aria-label="Home"]') || $('button[aria-label="Home"]');
        const btns = [];
        if (CONFIG.libraryPage) btns.push(el('button', { class: 'tmsp-topbtn tmsp-libbtn', type: 'button', title: 'Your Library (Alt+' + CONFIG.libraryHotkey.toUpperCase() + ')', text: '📚 Library', onclick: openLibrary }));
        if (CONFIG.toolsButton) {
            const t = el('button', { class: 'tmsp-topbtn tmsp-toolsbtn', type: 'button', title: 'Tools', text: '🛠' });
            t.addEventListener('click', () => openMenu(t));
            btns.push(t);
        }
        if (!btns.length) return;
        if (home && home.parentElement) {
            let after = home;
            for (const b of btns) { after.insertAdjacentElement('afterend', b); after = b; }
        } else if (document.body) {
            const wrap = el('div', { class: 'tmsp-float' }, ...btns);
            document.body.appendChild(wrap);
        }
    }

    function addExportButton() {
        if (!CONFIG.exportButton || !/^\/(playlist|album|collection\/tracks)/.test(location.pathname)) return;
        const bar = $('[data-testid="action-bar-row"]');
        if (!bar || $('.tmsp-export', bar)) return;
        const b = el('button', { class: 'tmsp-topbtn tmsp-export', type: 'button', text: '⬇ Export', title: 'Export this track list' });
        b.addEventListener('click', () => {
            if (menuEl) return closeMenu();
            const r = b.getBoundingClientRect();
            const item = (label, fn) => el('button', { type: 'button', text: label, onclick: () => { closeMenu(); fn(); } });
            menuEl = el('div', { class: 'tmsp-menu', style: `top:${r.bottom + 6}px;left:${r.left}px;` },
                item('CSV (opens in Excel / Sheets)', () => exportPlaylist('csv')),
                item('Text list (.txt)', () => exportPlaylist('txt')),
                item('Copy to clipboard', () => exportPlaylist('copy')));
            document.body.appendChild(menuEl);
            setTimeout(() => document.addEventListener('mousedown', function off(e) {
                if (menuEl && !menuEl.contains(e.target)) { closeMenu(); document.removeEventListener('mousedown', off); }
            }), 0);
        });
        bar.appendChild(b);
    }

    // ===============================================================
    // Hotkeys
    // ===============================================================
    document.addEventListener('keydown', (e) => {
        if (!e.altKey || e.ctrlKey || e.metaKey) return;
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        const k = e.key.toLowerCase();
        if (k === CONFIG.libraryHotkey && CONFIG.libraryPage) { e.preventDefault(); openLibrary(); }
        else if (k === CONFIG.copyHotkey) { e.preventDefault(); copyNowPlaying(); }
        else if (k === 'escape' || e.key === 'Escape') closeLibrary();
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && libOverlay) closeLibrary(); });

    GM_registerMenuCommand('📚 Open Library page', openLibrary);
    GM_registerMenuCommand('Show / hide Spotify sidebar', toggleSidebar);
    GM_registerMenuCommand('⬇ Export current playlist (CSV)', () => exportPlaylist('csv'));

    // ===============================================================
    // Main loop
    // ===============================================================
    let lastPath = location.pathname;
    let pending = false;

    function tick() {
        pending = false;
        addTopButtons();
        addExportButton();
        debloat();
    }

    function start() {
        new MutationObserver(() => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(tick);
        }).observe(document.body, { childList: true, subtree: true });

        setInterval(() => {
            adLoop();
            if (location.pathname !== lastPath) {
                lastPath = location.pathname;
                if (libOverlay && location.pathname !== libPath) closeLibrary();
            }
        }, 500);

        // Build the library cache in the background once Spotify has loaded
        setTimeout(() => { if (CONFIG.libraryPage) harvestLibrary(); }, 6000);
        tick();
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
