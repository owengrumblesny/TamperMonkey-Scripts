// ==UserScript==
// @name         Auto Redirect Blocker
// @namespace    https://github.com/owengrumblesny
// @version      1.0
// @description  Stops pages from sending you somewhere else on their own (JS redirects, meta refresh, timed redirects). Links and buttons YOU click still work.
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS
    // ---------------------------------------------------------------
    const CONFIG = {
        crossSiteOnly:  true,  // Only block redirects to a DIFFERENT site (safer: logins/checkouts on the same site keep working)
        blockAutoReload: false, // Also block pages that auto-refresh themselves
        showToast:      true,  // Show a "Blocked redirect" box with Go anyway / Allow site buttons
        // Sites allowed to redirect you (login pages etc.). You can add more from the toast.
        defaultAllow: [
            'accounts.google.com', 'mail.google.com', 'docs.google.com',
            'login.microsoftonline.com', 'login.live.com',
            'appleid.apple.com', 'github.com',
            'instructure.com', // Canvas
            'paypal.com', 'checkout.stripe.com',
        ],
    };

    const host = location.hostname;
    const userAllow = GM_getValue('allow', []);
    const allowList = [...CONFIG.defaultAllow, ...userAllow];

    // Matches the site and any subdomain (allowing "instructure.com" covers "school.instructure.com")
    const onList = (h, list) => list.some((d) => h === d || h.endsWith('.' + d));

    if (onList(host, allowList)) return;

    // Rough "same site" check: compare the last two parts of the hostname (example.com, co.uk-style sites aside).
    function siteOf(h) {
        const parts = h.split('.');
        return parts.slice(-2).join('.');
    }

    // Did the user just click / press a key? Browsers track this for ~5 seconds after real input.
    function userJustActed() {
        return !!(navigator.userActivation && navigator.userActivation.isActive);
    }

    let allowNext = false; // set by "Go anyway"

    // ---------------------------------------------------------------
    // Toast
    // ---------------------------------------------------------------
    function showToast(url) {
        if (!CONFIG.showToast) return;
        const make = () => {
            const old = document.getElementById('tm-redirect-toast');
            if (old) old.remove();

            const box = document.createElement('div');
            box.id = 'tm-redirect-toast';
            box.style.cssText = [
                'position:fixed', 'bottom:18px', 'right:18px', 'z-index:2147483647',
                'max-width:420px', 'padding:12px 14px', 'border-radius:10px',
                'background:#1f2937', 'color:#fff', 'box-shadow:0 8px 24px rgba(0,0,0,.35)',
                'font:13px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
            ].join(';');

            const title = document.createElement('div');
            title.textContent = '🛑 Blocked an automatic redirect to:';
            title.style.cssText = 'font-weight:600;margin-bottom:4px;';

            const where = document.createElement('div');
            where.textContent = url;
            where.style.cssText = 'word-break:break-all;opacity:.8;margin-bottom:10px;font-size:12px;';

            const row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;';

            const btn = (label, bg, fn) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = label;
                b.style.cssText = `padding:5px 10px;border-radius:6px;border:none;cursor:pointer;font:600 12px system-ui,sans-serif;background:${bg};color:#fff;`;
                b.addEventListener('click', fn);
                return b;
            };

            row.append(
                btn('Dismiss', '#4b5563', () => box.remove()),
                btn('Allow this site', '#2563eb', () => {
                    const list = GM_getValue('allow', []);
                    if (!list.includes(host)) list.push(host);
                    GM_setValue('allow', list);
                    allowNext = true;
                    location.href = url;
                }),
                btn('Go anyway', '#059669', () => {
                    allowNext = true;
                    location.href = url;
                }),
            );

            box.append(title, where, row);
            (document.body || document.documentElement).appendChild(box);
        };
        if (document.body) make();
        else document.addEventListener('DOMContentLoaded', make, { once: true });
    }

    // ---------------------------------------------------------------
    // Main blocker: the Navigation API sees EVERY navigation the page starts
    // (location.href, location.replace, meta refresh, setTimeout redirects, form.submit()...)
    // ---------------------------------------------------------------
    const nav = window.navigation || (typeof unsafeWindow !== 'undefined' && unsafeWindow.navigation);

    if (nav) {
        nav.addEventListener('navigate', (e) => {
            if (allowNext) { allowNext = false; return; }
            if (!e.cancelable) return;              // browser back/forward/address bar: never touch
            if (e.userInitiated) return;            // you clicked a link or submitted a form
            if (e.destination.sameDocument) return; // in-page navigation (single-page apps, #anchors)
            if (e.downloadRequest) return;          // downloads

            if (e.navigationType === 'reload') {
                if (!CONFIG.blockAutoReload || userJustActed()) return;
                e.preventDefault();
                console.info('[Redirect Blocker] Blocked auto-reload');
                return;
            }

            if (userJustActed()) return; // a button you clicked that navigates with JS

            let dest;
            try { dest = new URL(e.destination.url); } catch (err) { return; }
            if (!/^https?:$/.test(dest.protocol)) return;

            if (CONFIG.crossSiteOnly && siteOf(dest.hostname) === siteOf(host)) return;
            if (onList(dest.hostname, CONFIG.defaultAllow)) return; // e.g. a site sending you to Google/Microsoft login

            e.preventDefault();
            console.info('[Redirect Blocker] Blocked redirect to', dest.href);
            showToast(dest.href);
        });
    } else {
        // ---------------------------------------------------------------
        // Fallback for browsers without the Navigation API (older Firefox):
        // only meta-refresh redirects can be caught, and only if removed early.
        // ---------------------------------------------------------------
        const killMeta = (node) => {
            if (node.tagName === 'META' && /refresh/i.test(node.getAttribute('http-equiv') || '')) {
                const m = (node.getAttribute('content') || '').match(/url\s*=\s*['"]?([^'";]+)/i);
                node.remove();
                if (m) showToast(new URL(m[1], location.href).href);
            }
        };
        new MutationObserver((muts) => {
            for (const mu of muts) for (const n of mu.addedNodes) if (n.nodeType === 1) {
                killMeta(n);
                if (n.querySelectorAll) n.querySelectorAll('meta[http-equiv]').forEach(killMeta);
            }
        }).observe(document.documentElement, { childList: true, subtree: true });
    }

    // ---------------------------------------------------------------
    // Menu: manage the allow list
    // ---------------------------------------------------------------
    GM_registerMenuCommand('Allow redirects on ' + host, () => {
        const list = GM_getValue('allow', []);
        if (!list.includes(host)) list.push(host);
        GM_setValue('allow', list);
        alert(host + ' can redirect again. Reload the page.');
    });
    GM_registerMenuCommand('Show / reset allowed sites', () => {
        const list = GM_getValue('allow', []);
        const reset = confirm('Sites you allowed:\n\n' + (list.length ? list.join('\n') : '(none)') + '\n\nOK = clear this list, Cancel = keep it.');
        if (reset) GM_setValue('allow', []);
    });
})();
