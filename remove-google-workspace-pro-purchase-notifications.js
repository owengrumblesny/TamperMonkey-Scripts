// ==UserScript==
// @name         Google - Hide Upgrade / Workspace / Pro Upsells
// @namespace    https://github.com/owengrumblesny
// @version      1.1
// @description  Hides "Upgrade", "Try Google Workspace", Google One, Gemini/AI Pro and storage upsell prompts.
// @match        https://mail.google.com/*
// @match        https://drive.google.com/*
// @match        https://docs.google.com/*
// @match        https://calendar.google.com/*
// @match        https://photos.google.com/*
// @match        https://myaccount.google.com/*
// @run-at       document-idle
// @grant        GM_addStyle
// ==/UserScript==

(function () {
    'use strict';

    // True = outline matches in red instead of hiding them. Use it if something real disappears.
    const DEBUG = false;

    // Links that only ever go to upsell pages.
    const UPSELL_HREFS = [
        'one.google.com',
        'workspace.google.com',
        'gemini.google.com/upgrade',
        'gemini.google/subscriptions',
        'google.com/storage',
        '/upgrade',
        'utm_campaign=upsell',
        'upsell',
    ];

    // Text on buttons / links / banners that's pure sales pitch.
    const UPSELL_TEXT = [
        /^upgrade$/i,
        /upgrade (to|your|now|storage|plan)/i,
        /try google workspace/i,
        /get google workspace/i,
        /google workspace (business|individual)/i,
        /custom (business )?email/i,
        /google one/i,
        /get more storage/i,
        /get storage/i,
        /storage (is )?(almost )?full/i,
        /try gemini/i,
        /get gemini/i,
        /gemini advanced/i,
        /google ai (pro|premium|ultra)/i,
        /unlock (more|gemini|premium)/i,
        /start (your )?(free )?trial/i,
        /try (it )?free for/i,
        /\bgo premium\b/i,
    ];

    GM_addStyle(`
        .tm-upsell-hidden { display: none !important; }
        .tm-upsell-debug  { outline: 2px dashed red !important; opacity: 0.3 !important; }
    `);

    const CLICKABLE = 'a, button, [role="button"], [role="link"], [role="menuitem"]';
    // Max text an ancestor can hold and still count as "just the promo box".
    // Keeps the script from walking up and hiding a whole sidebar or page.
    const MAX_BANNER_TEXT = 220;

    function textMatches(text) {
        const t = text.trim();
        if (!t || t.length > 120) return false;
        return UPSELL_TEXT.some((re) => re.test(t));
    }

    function hrefMatches(el) {
        const href = (el.getAttribute && el.getAttribute('href')) || '';
        return href && UPSELL_HREFS.some((h) => href.includes(h));
    }

    // Walk up from a matched button to the small box around it (banner, card, chip),
    // but stop before anything big enough to contain real content.
    // Anything that holds a search box, text field, or the top bar is off-limits.
    // (Search bars have almost no text, so the text-length check alone can't protect them.)
    const NEVER_CLIMB_INTO = 'input, textarea, select, form, [role="search"], [role="combobox"], [role="searchbox"], [contenteditable="true"]';
    const STOP_AT = '[role="main"], [role="navigation"], [role="banner"], [role="search"], header, nav, form, table, tbody, tr';

    function promoContainer(el) {
        let best = el;
        let node = el.parentElement;
        for (let i = 0; i < 5 && node && node !== document.body; i++) {
            const len = (node.textContent || '').trim().length;
            if (len > MAX_BANNER_TEXT) break;
            if (node.matches(STOP_AT)) break;
            if (node.querySelector(NEVER_CLIMB_INTO)) break;
            // Don't swallow other real buttons/links sitting next to the promo.
            const otherClickables = [...node.querySelectorAll(CLICKABLE)].filter(
                (c) => c !== el && !el.contains(c) && !hrefMatches(c) && !textMatches(c.textContent || '')
            );
            if (otherClickables.length > 1) break;
            best = node;
            node = node.parentElement;
        }
        return best;
    }

    function hide(el) {
        el.classList.add(DEBUG ? 'tm-upsell-debug' : 'tm-upsell-hidden');
        el.dataset.tmUpsell = '1';
    }

    function scan() {
        const els = document.querySelectorAll(CLICKABLE);
        for (const el of els) {
            if (el.dataset.tmUpsell || el.closest('[data-tm-upsell]')) continue;
            // Never touch your actual emails or documents.
            if (el.closest('div[role="main"] tr.zA, .a3s, .kix-appview-editor, [contenteditable="true"]')) continue;
            // Never hide the search bar or anything that contains a text field.
            if (el.matches(NEVER_CLIMB_INTO) || el.querySelector(NEVER_CLIMB_INTO)) continue;
            if (el.closest('form, [role="search"]') && !hrefMatches(el)) continue;

            const label = el.getAttribute('aria-label') || '';
            if (hrefMatches(el) || textMatches(el.textContent || '') || textMatches(label)) {
                hide(promoContainer(el));
            }
        }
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
    else window.addEventListener('DOMContentLoaded', start);
})();
