// ==UserScript==
// @name         Gmail - Hide Sponsored Ads
// @namespace    https://github.com/owengrumblesny
// @version      1.0
// @description  Hides the sponsored "ad emails" Gmail drops at the top of your inbox tabs.
// @match        https://mail.google.com/*
// @run-at       document-idle
// @grant        GM_addStyle
// ==/UserScript==

(function () {
    'use strict';

    // Set to false to fully hide ads. True = leave a faint outline so you can see it's working.
    const DEBUG = false;

    // Badge text Gmail puts on sponsored rows. Add your language if Gmail isn't in English.
    const AD_LABELS = new Set(['Ad', 'Ads', 'Sponsored', 'Anzeige', 'Publicité', 'Anuncio', 'Annuncio']);

    GM_addStyle(`
        .tm-gmail-ad-hidden { display: none !important; }
        .tm-gmail-ad-debug  { outline: 2px dashed red !important; opacity: 0.25 !important; }
    `);

    // A row counts as an ad if it has a small "leaf" element whose whole text is just "Ad"/"Sponsored".
    // Matching the exact text of a childless element avoids nuking real emails that mention ads.
    function isAdRow(row) {
        const leaves = row.querySelectorAll('span, div');
        for (const el of leaves) {
            if (el.childElementCount !== 0) continue;
            const text = (el.textContent || '').trim();
            if (text.length > 0 && text.length <= 10 && AD_LABELS.has(text)) {
                return true;
            }
        }
        return false;
    }

    function hideRow(row) {
        row.classList.add(DEBUG ? 'tm-gmail-ad-debug' : 'tm-gmail-ad-hidden');
        row.dataset.tmAdChecked = 'ad';
    }

    function scan() {
        // Inbox rows live inside the main region as table rows.
        const rows = document.querySelectorAll('div[role="main"] tr');
        for (const row of rows) {
            if (row.dataset.tmAdChecked === 'ad') continue;
            if (isAdRow(row)) hideRow(row);
        }
    }

    // Gmail is a single-page app: rows get swapped in and out constantly, so watch for changes.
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

    if (document.body) {
        start();
    } else {
        window.addEventListener('DOMContentLoaded', start);
    }
})();
