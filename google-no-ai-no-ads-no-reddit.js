// ==UserScript==
// @name         Google Search - 2000s Mode (No Ads, No AI, No Reddit)
// @namespace    https://github.com/owengrumblesny
// @version      2.0
// @description  Makes Google Search behave like old Google: plain web results, exact keyword matching, no autocorrect, no suggestion dropdown, direct links, Cached links. Strips ads, AI and Reddit.
// @match        https://www.google.com/*
// @include      /^https:\/\/www\.google\.[a-z.]+\/(search|webhp).*/
// @run-at       document-start
// @grant        GM_addStyle
// ==/UserScript==

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS — flip anything to false to turn it off.
    // ---------------------------------------------------------------
    const CONFIG = {
        // --- Old-school search behavior ---
        plainWebResults: true,  // Google's plain "Web" view (udm=14): just links, no AI Overview, no widgets
        verbatim:        true,  // Search EXACTLY what you typed. No synonyms, no "close enough" words (tbs=li:1)
        noAutocorrect:   true,  // No "Showing results for X" — searches your spelling as typed (nfpr=1)
        noSuggestions:   true,  // No autocomplete dropdown while typing
        directLinks:     true,  // Result links go straight to the site, no Google redirect/click tracking
        cachedLinks:     true,  // Adds a "Cached" link to each result (opens the Wayback Machine copy)

        // --- Junk removal ---
        hideAds:         true,  // Ads and "Sponsored" results
        hideAI:          true,  // AI Overview, AI Mode tab/buttons
        hideReddit:      true,  // Results from reddit.com + "Discussions and forums" box
        hideWidgets:     true,  // People also ask, Things to know, Short videos, Top stories, etc.

        DEBUG:           false, // true = outline hidden stuff in red instead of hiding it
    };

    const params = new URLSearchParams(location.search);
    const isSearch = location.pathname === '/search';

    // ---------------------------------------------------------------
    // 1. Rewrite the search URL with the old-school options, once.
    //    Leaves Images, News, Shopping, Maps etc. alone.
    // ---------------------------------------------------------------
    if (isSearch && params.get('q') && !params.has('tbm')) {
        let changed = false;
        const udm = params.get('udm');
        const isNormalSearch = !udm || udm === '14';

        if (CONFIG.plainWebResults && !udm) {
            params.set('udm', '14');
            changed = true;
        }
        if (CONFIG.verbatim && isNormalSearch) {
            const tbs = params.get('tbs') || '';
            if (!/(^|,)li:1(,|$)/.test(tbs)) {
                params.set('tbs', tbs ? tbs + ',li:1' : 'li:1');
                changed = true;
            }
        }
        if (CONFIG.noAutocorrect && isNormalSearch && params.get('nfpr') !== '1') {
            params.set('nfpr', '1');
            changed = true;
        }
        if (changed) {
            location.replace(location.pathname + '?' + params.toString() + location.hash);
            return;
        }
    }

    // ---------------------------------------------------------------
    // 2. Hiding rules. These only hide things; they don't restyle the page.
    // ---------------------------------------------------------------
    const HIDE = CONFIG.DEBUG
        ? 'outline: 2px dashed red !important; opacity: 0.25 !important;'
        : 'display: none !important;';

    const css = [];

    if (CONFIG.hideAds) {
        css.push(
            '#tads', '#tadsb', '#bottomads', '#atvcap',
            '[data-text-ad]', '.uEierd',
            '.commercial-unit-desktop-top', '.commercial-unit-desktop-rhs',
            '.cu-container', '.pla-unit', 'div[aria-label="Ads"]',
        );
    }
    if (CONFIG.hideAI) {
        css.push(
            'div[data-mg-cp="ai-overview"]',
            'a[href*="udm=50"]',
            'div[role="listitem"]:has(> a[href*="udm=50"])',
        );
    }
    if (CONFIG.hideReddit) {
        css.push(
            '#rso .MjjYud:has(a[href*="reddit.com"] h3)',
            '#rso .g:has(a[href*="reddit.com"] h3)',
        );
    }
    if (CONFIG.noSuggestions) {
        // The autocomplete dropdown under the search box
        css.push(
            'form[role="search"] [role="listbox"]',
            '#searchform [role="listbox"]',
            '.aajZCb', '.UUbT9', '.erkvQe',
        );
    }

    let style = '';
    if (css.length) style += css.join(',\n') + ` { ${HIDE} }\n`;
    style += `.tm-g-hide { ${HIDE} }\n`;
    GM_addStyle(style);

    // ---------------------------------------------------------------
    // 3. Helpers
    // ---------------------------------------------------------------
    const RESULT_LISTS = '#rso, #center_col, #rcnt, #botstuff, #search';
    const PROTECTED = 'html, body, #main, #rcnt, #center_col, #search, #rso, #botstuff, #searchform, form, [role="search"], #appbar, #hdtb';

    // Climb from an element to the block that sits directly in the results list.
    function topBlock(el) {
        let node = el;
        while (node && node.parentElement) {
            if (node.parentElement.matches(RESULT_LISTS)) return node;
            node = node.parentElement;
        }
        return null;
    }

    function hide(el) {
        if (!el || el.matches(PROTECTED) || el.querySelector('form, [role="search"], textarea, input[name="q"]')) return;
        el.classList.add('tm-g-hide');
    }

    // Pull the real destination out of a Google redirect link (/url?q=... or /url?url=...).
    function realUrl(href) {
        try {
            const u = new URL(href, location.origin);
            if (u.hostname.includes('google.') && u.pathname === '/url') {
                return u.searchParams.get('q') || u.searchParams.get('url') || href;
            }
        } catch (e) { /* not a URL */ }
        return href;
    }

    // ---------------------------------------------------------------
    // 4. Direct links: unwrap redirects and stop Google's click tracking.
    // ---------------------------------------------------------------
    function cleanLinks() {
        for (const a of document.querySelectorAll('#search a[href], #botstuff a[href]')) {
            if (a.dataset.tmClean) continue;
            a.dataset.tmClean = '1';
            const href = a.getAttribute('href');
            if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;

            const real = realUrl(href);
            if (real !== href) a.setAttribute('href', real);

            // Only strip tracking from links that leave Google.
            let external = false;
            try { external = !new URL(real, location.origin).hostname.includes('google.'); } catch (e) {}
            if (external) {
                a.removeAttribute('ping');
                a.removeAttribute('data-jsarwt');
                a.removeAttribute('data-usg');
                a.removeAttribute('onmousedown');
                a.removeAttribute('jsaction');
                a.setAttribute('rel', 'noreferrer noopener');
            }
        }
    }

    // Google rewrites links the moment you press the mouse. Undo that right before the click lands.
    if (CONFIG.directLinks) {
        const restore = (e) => {
            const a = e.target.closest && e.target.closest('#search a[href]');
            if (!a) return;
            const real = realUrl(a.getAttribute('href'));
            if (real !== a.getAttribute('href')) a.setAttribute('href', real);
            a.removeAttribute('ping');
        };
        document.addEventListener('mousedown', restore, true);
        document.addEventListener('click', restore, true);
        document.addEventListener('auxclick', restore, true);
    }

    // ---------------------------------------------------------------
    // 5. "Cached" link on each result (Google killed its own cache in 2024; Wayback fills in).
    // ---------------------------------------------------------------
    function addCachedLinks() {
        for (const h3 of document.querySelectorAll('#rso a h3')) {
            const a = h3.closest('a');
            const block = topBlock(a);
            if (!a || !block || block.dataset.tmCached) continue;
            const url = realUrl(a.getAttribute('href') || '');
            if (!/^https?:\/\//.test(url) || url.includes('google.')) continue;
            block.dataset.tmCached = '1';

            const cite = block.querySelector('cite');
            const link = document.createElement('a');
            link.href = 'https://web.archive.org/web/' + url;
            link.textContent = 'Cached';
            link.target = '_blank';
            link.rel = 'noreferrer noopener';
            link.style.cssText = 'margin-left:8px;font-size:12px;';
            link.dataset.tmClean = '1';

            if (cite && cite.parentElement) cite.parentElement.appendChild(link);
            else a.insertAdjacentElement('afterend', link);
        }
    }

    // ---------------------------------------------------------------
    // 6. No suggestion dropdown: tell the browser and Google's box not to autocomplete.
    // ---------------------------------------------------------------
    function killSuggestions() {
        for (const box of document.querySelectorAll('textarea[name="q"], input[name="q"]')) {
            box.setAttribute('autocomplete', 'off');
            box.setAttribute('aria-autocomplete', 'none');
        }
    }

    // ---------------------------------------------------------------
    // 7. Junk blocks found by their heading text.
    // ---------------------------------------------------------------
    const AI_HEADINGS = [/^ai overview/i, /^ai mode/i, /^ask ai/i];
    const AD_HEADINGS = [/^sponsored/i, /^ads?$/i, /^popular products/i];
    const REDDIT_HEADINGS = [/^discussions and forums/i, /^what people are saying/i];
    const WIDGET_HEADINGS = [
        /^people also ask/i, /^people also search/i, /^things to know/i,
        /^short videos/i, /^perspectives/i, /^top stories/i, /^more to ask/i,
        /^related products/i, /^from sources across the web/i,
    ];

    const RULES = [
        ...(CONFIG.hideAI ? AI_HEADINGS : []),
        ...(CONFIG.hideAds ? AD_HEADINGS : []),
        ...(CONFIG.hideReddit ? REDDIT_HEADINGS : []),
        ...(CONFIG.hideWidgets ? WIDGET_HEADINGS : []),
    ];

    function hideJunk() {
        if (RULES.length) {
            const heads = document.querySelectorAll('#search [role="heading"], #search h1, #search h2, #search h3, #search span, #botstuff [role="heading"], #botstuff span');
            for (const h of heads) {
                if (h.childElementCount > 1) continue;
                const t = (h.textContent || '').trim();
                if (!t || t.length > 60 || !RULES.some((re) => re.test(t))) continue;
                if (h.closest('a')) continue; // real result titles live inside links
                hide(topBlock(h));
            }
        }

        if (CONFIG.hideReddit) {
            for (const a of document.querySelectorAll('#search a[href*="reddit.com"]')) hide(topBlock(a));
        }

        if (CONFIG.hideAI) {
            for (const a of document.querySelectorAll('a, button, [role="button"], [role="link"]')) {
                const t = (a.textContent || a.getAttribute('aria-label') || '').trim();
                if (/^ai mode$/i.test(t) || /^dive deeper in ai mode/i.test(t) || /^ask ai mode/i.test(t)) {
                    const item = a.closest('[role="listitem"]') || a;
                    if (!item.matches(PROTECTED)) item.classList.add('tm-g-hide');
                }
            }
        }
    }

    // ---------------------------------------------------------------
    // Run + keep running as Google loads more stuff.
    // ---------------------------------------------------------------
    function scan() {
        hideJunk();
        if (CONFIG.directLinks) cleanLinks();
        if (CONFIG.cachedLinks) addCachedLinks();
        if (CONFIG.noSuggestions) killSuggestions();
    }

    let pending = false;
    const observer = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
            pending = false;
            scan();
        });
    });

    function start() {
        scan();
        observer.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
