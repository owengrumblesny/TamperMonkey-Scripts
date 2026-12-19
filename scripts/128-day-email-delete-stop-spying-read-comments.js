// ==UserScript==
// @name         Gmail - Delete Emails Older Than 128 Days
// @namespace    https://github.com/owengrumblesny
// @version      1.0
// @description  Moves every email older than X days to the Trash (recoverable for 30 days). Skips starred/important by default.
// @match        https://mail.google.com/*
// @run-at       document-idle
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// Why i made this
// the police dempartments in the united states are legally allowed to search through all emails older than 128 days.
// so this script will delete them to prevent spying and unconsenual searches. 
// your welcome
// ==/UserScript==

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS
    // ---------------------------------------------------------------
    const CONFIG = {
        days:          128,   // Delete emails older than this many days
        skipStarred:   true,  // Keep starred emails
        skipImportant: false, // Keep emails Gmail marked Important (Gmail marks a LOT as important)
        skipLabels:    [],    // Keep emails with these labels, e.g. ['receipts', 'school']
        confirmFirst:  true,  // Ask "are you sure?" before each run
        autoDaily:     false, // Run by itself once a day when Gmail is open (still Trash, not permanent)
        maxRounds:     30,    // Safety cap on delete passes per run
    };

    function buildQuery() {
        const q = ['older_than:' + CONFIG.days + 'd', '-in:trash', '-in:spam', '-in:chats'];
        if (CONFIG.skipStarred) q.push('-is:starred');
        if (CONFIG.skipImportant) q.push('-is:important');
        for (const l of CONFIG.skipLabels) q.push('-label:' + l.trim().replace(/\s+/g, '-'));
        return q.join(' ');
    }

    GM_addStyle(`
        .tm-del-toast {
            position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
            z-index: 2147483000; padding: 10px 16px; border-radius: 10px;
            background: #202124; color: #fff; font: 500 14px "Google Sans", Roboto, sans-serif;
            box-shadow: 0 6px 20px rgba(0,0,0,.3); max-width: 90vw;
        }
    `);

    let toast;
    function say(text, hideAfterMs) {
        if (!toast) {
            toast = document.createElement('div');
            toast.className = 'tm-del-toast';
            document.body.appendChild(toast);
        }
        toast.textContent = text;
        clearTimeout(say.t);
        if (hideAfterMs) say.t = setTimeout(() => { toast && toast.remove(); toast = null; }, hideAfterMs);
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    async function waitFor(fn, timeout = 15000, every = 250) {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
            const v = fn();
            if (v) return v;
            await sleep(every);
        }
        return null;
    }

    function visible(el) {
        return el && el.offsetParent !== null;
    }

    // Gmail ignores plain .click() on most toolbar buttons; it wants real mouse events.
    function press(el) {
        for (const type of ['mousedown', 'mouseup', 'click']) {
            el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
    }

    // ---------------------------------------------------------------
    // Page readers
    // ---------------------------------------------------------------
    const mainArea = () => document.querySelector('div[role="main"]');

    function resultRows() {
        const main = mainArea();
        return main ? [...main.querySelectorAll('tr.zA')].filter(visible) : [];
    }

    function noResults() {
        const main = mainArea();
        if (!main) return false;
        return /no messages matched your search|no conversations/i.test(main.innerText || '') && resultRows().length === 0;
    }

    function toolbar() {
        return [...document.querySelectorAll('div[gh="tm"]')].find(visible);
    }

    function selectAllBox() {
        const tb = toolbar();
        return tb && tb.querySelector('span[role="checkbox"], div[role="checkbox"]');
    }

    function selectAllMatchingLink() {
        const main = mainArea();
        if (!main) return null;
        return [...main.querySelectorAll('span[role="link"], span, a')].find((n) =>
            visible(n) && n.childElementCount === 0 && /^select all .*conversations? (that )?match/i.test((n.textContent || '').trim()));
    }

    function deleteButton() {
        const tb = toolbar();
        if (!tb) return null;
        return [...tb.querySelectorAll('[act="10"], div[role="button"][aria-label="Delete"], div[role="button"][data-tooltip="Delete"]')].find(visible);
    }

    function confirmOkButton() {
        const dlg = [...document.querySelectorAll('div[role="alertdialog"], div[role="dialog"]')].find(visible);
        if (!dlg) return null;
        return [...dlg.querySelectorAll('button, div[role="button"]')].find((b) =>
            b.getAttribute('name') === 'ok' || /^ok$/i.test((b.textContent || '').trim()));
    }

    // ---------------------------------------------------------------
    // The run
    // ---------------------------------------------------------------
    let running = false;

    async function openSearch(query) {
        const target = '#search/' + encodeURIComponent(query).replace(/%20/g, '+');
        if (location.hash === target) {
            // Force a fresh load of the same search
            location.hash = '#inbox';
            await sleep(800);
        }
        location.hash = target;
        await sleep(1200);
        return waitFor(() => (noResults() ? 'none' : (resultRows().length && selectAllBox()) ? 'rows' : null), 20000);
    }

    async function run({ auto = false } = {}) {
        if (running) return;
        const query = buildQuery();

        if (CONFIG.confirmFirst && !auto) {
            const ok = confirm(
                'Move every email older than ' + CONFIG.days + ' days to the Trash?\n\n' +
                'Search used:\n' + query + '\n\n' +
                'They stay in Trash for 30 days, so you can still undo this.'
            );
            if (!ok) return;
        }

        running = true;
        const back = location.hash || '#inbox';
        let rounds = 0;
        let usedSelectAllMatching = false;

        try {
            while (rounds < CONFIG.maxRounds) {
                rounds++;
                say('Searching for emails older than ' + CONFIG.days + ' days… (pass ' + rounds + ')');
                const state = await openSearch(query);

                if (state === 'none') {
                    say(rounds === 1 ? 'Nothing older than ' + CONFIG.days + ' days. You\'re clean.' : 'Done. Old emails moved to Trash.', 6000);
                    GM_setValue('lastRun', Date.now());
                    break;
                }
                if (!state) {
                    say('Gmail didn\'t load the search in time. Try again.', 8000);
                    break;
                }

                // 1. Tick "select all" on this page
                const box = selectAllBox();
                if (!box) { say('Couldn\'t find the select-all checkbox. Gmail may have changed its layout.', 8000); break; }
                press(box);
                await sleep(600);

                // 2. If Gmail offers "Select all N conversations that match this search", take it
                const allLink = await waitFor(selectAllMatchingLink, 2000);
                if (allLink) {
                    press(allLink);
                    usedSelectAllMatching = true;
                    await sleep(600);
                }

                // 3. Delete (= move to Trash)
                const del = await waitFor(deleteButton, 4000);
                if (!del) { say('Couldn\'t find the Delete button. Gmail may have changed its layout.', 8000); break; }
                press(del);

                // 4. Bulk actions pop up a "Confirm bulk action" box
                const ok = await waitFor(confirmOkButton, 3000);
                if (ok) press(ok);

                say(usedSelectAllMatching
                    ? 'Gmail is moving them to Trash in the background. Big inboxes can take a few minutes…'
                    : 'Moved a page to Trash, checking for more…');

                // Give Gmail time to process before checking what's left
                await sleep(usedSelectAllMatching ? 8000 : 3000);
            }

            if (rounds >= CONFIG.maxRounds) {
                say('Stopped after ' + CONFIG.maxRounds + ' passes. Run it again to keep going.', 8000);
            }
        } catch (e) {
            console.error('[Gmail delete old]', e);
            say('Something went wrong: ' + e.message, 8000);
        } finally {
            running = false;
            await sleep(1500);
            if (!auto) location.hash = back;
        }
    }

    GM_registerMenuCommand('🗑 Delete emails older than ' + CONFIG.days + ' days', () => run());
    GM_registerMenuCommand('Open the search (preview only)', () => {
        location.hash = '#search/' + encodeURIComponent(buildQuery()).replace(/%20/g, '+');
    });

    // Optional once-a-day auto run
    if (CONFIG.autoDaily) {
        const last = GM_getValue('lastRun', 0);
        if (Date.now() - last > 24 * 60 * 60 * 1000) {
            setTimeout(() => run({ auto: true }), 8000);
        }
    }
})();
