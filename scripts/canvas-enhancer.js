// ==UserScript==
// @name         Canvas Enhancer (Clean UI + Dark Mode + Collapse)
// @namespace    https://github.com/owengrumblesny
// @version      1.0
// @description  Modern clean look for Canvas, a light/dark toggle, collapsible giant notifications, and foldable sidebar sections.
// @match        https://*.instructure.com/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// ==/UserScript==

// If your school uses its own Canvas address (like canvas.yourschool.edu),
// add a line above like:   // @match        https://canvas.yourschool.edu/*
//
// Replaces "Canvas - Unfudge" and "Canvas - Clean Modern Look". Turn those off in Tampermonkey.

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS
    // ---------------------------------------------------------------
    const CONFIG = {
        // Look
        cleanUI:       true,      // Modern restyle (font, rounded cards, flat buttons, roomy lists)
        lightNav:      true,      // Plain left nav bar instead of the school's color block
        softCards:     true,      // Dashboard cards: rounded, toned-down color tint
        roomyLists:    true,      // More spacing in Modules / Assignments / Grades
        accentLight:   '#2563eb', // Accent color in light mode
        accentDark:    '#60a5fa', // Accent color in dark mode
        radius:        '12px',    // Corner rounding

        // Dark mode
        darkToggle:    true,      // Show the light/dark button (top right)
        followSystem:  true,      // First visit: match your OS light/dark setting
        hotkey:        'd',       // Alt + this key toggles dark mode

        // Cleanup
        collapseNotifications:  true, // Collapse huge announcements / notifications
        collapseHeight:         120,  // Pixels shown before "Show more"
        collapsibleSidebar:     true, // Click To Do / Coming Up / Recent Feedback headings to fold
        sidebarStartsCollapsed: false,
    };

    const IS_TOP = window.top === window.self;
    const KEY = 'tmCanvasDark';
    const systemDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    let darkOn = GM_getValue(KEY, CONFIG.followSystem ? systemDark : false);

    // Dark palette (also used by the recolor pass below)
    const DK = {
        bg:      '#0f1115',
        surface: '#171a21',
        surface2:'#1e222b',
        hover:   '#252a35',
        border:  '#2a2f3a',
        text:    '#e6e8eb',
        muted:   '#9aa3af',
    };

    // ---------------------------------------------------------------
    // 1. Theme variables — everything below reads these, so dark mode
    //    is just a variable swap on <html>.
    // ---------------------------------------------------------------
    let css = `
        :root {
            --tm-bg: #f6f7f9;
            --tm-surface: #ffffff;
            --tm-surface-2: #f9fafb;
            --tm-hover: #f3f4f6;
            --tm-border: #e5e7eb;
            --tm-text: #111827;
            --tm-muted: #6b7280;
            --tm-accent: ${CONFIG.accentLight};
            --tm-radius: ${CONFIG.radius};
            --tm-shadow: 0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06);
            --tm-shadow-lg: 0 10px 24px rgba(16,24,40,.12);
        }
        html.tm-dark {
            --tm-bg: ${DK.bg};
            --tm-surface: ${DK.surface};
            --tm-surface-2: ${DK.surface2};
            --tm-hover: ${DK.hover};
            --tm-border: ${DK.border};
            --tm-text: ${DK.text};
            --tm-muted: ${DK.muted};
            --tm-accent: ${CONFIG.accentDark};
            --tm-shadow: 0 1px 2px rgba(0,0,0,.3);
            --tm-shadow-lg: 0 10px 24px rgba(0,0,0,.5);
            color-scheme: dark;
        }
    `;

    // ---------------------------------------------------------------
    // 2. Clean UI
    // ---------------------------------------------------------------
    if (CONFIG.cleanUI) {
        css += `
            html, body, #application, #wrapper, #main, #not_right_side,
            .ic-Layout-wrapper, .ic-Layout-contentMain, .ic-app-main-content {
                background-color: var(--tm-bg) !important;
            }
            body, button, input, select, textarea, .ui-widget {
                font-family: "Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif !important;
                -webkit-font-smoothing: antialiased;
            }
            body { color: var(--tm-text) !important; letter-spacing: -0.005em; }

            h1, h2, h3, h4, .h1, .h2, .h3, .ic-Dashboard-header__title {
                font-weight: 650 !important;
                letter-spacing: -0.015em !important;
                color: var(--tm-text) !important;
            }
            a { color: var(--tm-accent); }
            a:hover { text-underline-offset: 2px; }

            .btn, .Button, .ui-button, .ui-state-default, .ui-widget-header,
            .ui-dialog-titlebar, .ig-header {
                background-image: none !important;
                text-shadow: none !important;
            }

            /* Main content as a card */
            #content {
                background: var(--tm-surface) !important;
                color: var(--tm-text) !important;
                border-radius: var(--tm-radius);
                box-shadow: var(--tm-shadow);
                margin: 16px !important;
                padding: 24px 28px !important;
            }
            .ic-Dashboard-header, .ic-app-nav-toggle-and-crumbs {
                background: var(--tm-bg) !important;
                border-bottom: 1px solid var(--tm-border) !important;
                box-shadow: none !important;
            }
            .ic-app-crumbs, .ic-app-crumbs a { color: var(--tm-muted) !important; font-size: 13px !important; }

            /* Course nav */
            #left-side, #section-tabs { background: var(--tm-bg) !important; }
            #section-tabs { padding: 8px 6px !important; }
            #section-tabs .section a {
                border: none !important;
                border-radius: 8px !important;
                padding: 7px 12px !important;
                margin: 1px 0 !important;
                color: var(--tm-text) !important;
                font-weight: 500;
                transition: background .12s;
            }
            #section-tabs .section a:hover { background: var(--tm-hover) !important; text-decoration: none !important; }
            #section-tabs .section a.active {
                background: color-mix(in srgb, var(--tm-accent) 14%, transparent) !important;
                color: var(--tm-accent) !important;
                font-weight: 600;
            }

            /* Right sidebar */
            #right-side-wrapper, #right-side { background: transparent !important; border: none !important; color: var(--tm-text) !important; }
            #right-side h2, #right-side .h2 {
                font-size: 13px !important;
                text-transform: uppercase;
                letter-spacing: .04em !important;
                color: var(--tm-muted) !important;
                border-bottom: none !important;
            }

            /* Buttons */
            .btn, .Button, button.ui-button, .ui-button {
                border-radius: 8px !important;
                border: 1px solid var(--tm-border) !important;
                background-color: var(--tm-surface) !important;
                color: var(--tm-text) !important;
                box-shadow: var(--tm-shadow) !important;
                font-weight: 550 !important;
                padding: 6px 14px !important;
                transition: background .12s;
            }
            .btn:hover, .Button:hover { background-color: var(--tm-hover) !important; }
            .btn-primary, .Button--primary, .ui-button.btn-primary {
                background-color: var(--tm-accent) !important;
                border-color: var(--tm-accent) !important;
                color: #fff !important;
            }
            html.tm-dark .btn-primary, html.tm-dark .Button--primary { color: #0b1220 !important; }
            .btn-primary:hover, .Button--primary:hover { filter: brightness(1.08); }

            /* Inputs */
            input[type="text"], input[type="email"], input[type="search"], input[type="number"],
            input[type="password"], input[type="url"], input[type="date"], select, textarea {
                border: 1px solid var(--tm-border) !important;
                border-radius: 8px !important;
                box-shadow: none !important;
                padding: 6px 10px !important;
                background: var(--tm-surface) !important;
                color: var(--tm-text) !important;
            }
            input::placeholder, textarea::placeholder { color: var(--tm-muted) !important; }
            input:focus, select:focus, textarea:focus {
                outline: none !important;
                border-color: var(--tm-accent) !important;
                box-shadow: 0 0 0 3px color-mix(in srgb, var(--tm-accent) 22%, transparent) !important;
            }

            /* Modals & menus */
            .ui-dialog, .ui-widget-content, [role="dialog"] .ui-dialog-content {
                background: var(--tm-surface) !important;
                color: var(--tm-text) !important;
                border-color: var(--tm-border) !important;
            }
            .ui-dialog {
                border-radius: var(--tm-radius) !important;
                box-shadow: 0 20px 40px rgba(0,0,0,.2) !important;
                overflow: hidden;
            }
            .ui-dialog-titlebar {
                background: var(--tm-surface) !important;
                border: none !important;
                border-bottom: 1px solid var(--tm-border) !important;
                color: var(--tm-text) !important;
            }
            .ui-menu, .al-options {
                background: var(--tm-surface) !important;
                border-radius: 10px !important;
                border: 1px solid var(--tm-border) !important;
                box-shadow: var(--tm-shadow-lg) !important;
                padding: 4px !important;
            }
            .ui-menu .ui-menu-item a { border-radius: 6px !important; color: var(--tm-text) !important; }
            .ui-menu .ui-menu-item a:hover, .ui-menu .ui-state-focus { background: var(--tm-hover) !important; }

            /* Tables */
            table.ic-Table, #grades_summary, table.summary {
                border-collapse: separate !important;
                border-spacing: 0 !important;
                border: 1px solid var(--tm-border) !important;
                border-radius: var(--tm-radius) !important;
                overflow: hidden;
                background: var(--tm-surface) !important;
            }
            table th, table td { color: var(--tm-text) !important; border-color: var(--tm-border) !important; }
            table.ic-Table th, #grades_summary th, table.summary th {
                background: var(--tm-surface-2) !important;
                color: var(--tm-muted) !important;
                font-size: 12px !important;
                text-transform: uppercase;
                letter-spacing: .04em;
                font-weight: 600 !important;
            }
            table.ic-Table td, table.ic-Table th, #grades_summary td, #grades_summary th { padding: 10px 14px !important; }
            table.ic-Table--striped tbody tr:nth-child(odd), #grades_summary tr:nth-child(odd) { background: transparent !important; }
            #grades_summary tr:hover td, table.ic-Table tr:hover td { background: var(--tm-surface-2) !important; }

            /* Notifications */
            .ic-notification, .ic-notification__content {
                background: var(--tm-surface) !important;
                color: var(--tm-text) !important;
            }
            .ic-notification {
                border-radius: var(--tm-radius) !important;
                border: 1px solid var(--tm-border) !important;
                box-shadow: var(--tm-shadow) !important;
                overflow: hidden;
            }
            .ic-flash-success, .ic-flash-error, .ic-flash-info, .ic-flash-warning {
                border-radius: 10px !important;
                box-shadow: var(--tm-shadow-lg) !important;
            }

            hr { border-color: var(--tm-border) !important; }
        `;

        if (CONFIG.lightNav) {
            css += `
                .ic-app-header, #header {
                    background: var(--tm-surface) !important;
                    border-right: 1px solid var(--tm-border) !important;
                    box-shadow: none !important;
                }
                .ic-app-header__menu-list-link, .ic-app-header__menu-list-link .menu-item__text { color: var(--tm-muted) !important; }
                .ic-app-header__menu-list-link svg, .ic-app-header__menu-list-link .ic-icon-svg {
                    fill: var(--tm-muted) !important;
                    color: var(--tm-muted) !important;
                }
                .ic-app-header__menu-list-link {
                    border-radius: 10px !important;
                    margin: 2px 6px !important;
                    transition: background .12s;
                }
                .ic-app-header__menu-list-link:hover { background: var(--tm-hover) !important; }
                .ic-app-header__menu-list-item--active .ic-app-header__menu-list-link {
                    background: color-mix(in srgb, var(--tm-accent) 14%, transparent) !important;
                }
                .ic-app-header__menu-list-item--active .ic-app-header__menu-list-link,
                .ic-app-header__menu-list-item--active .menu-item__text { color: var(--tm-accent) !important; }
                .ic-app-header__menu-list-item--active svg { fill: var(--tm-accent) !important; }
                .ic-app-header__logomark-container { background: transparent !important; }
                .menu-item__badge { background: var(--tm-accent) !important; }
            `;
        }

        if (CONFIG.softCards) {
            css += `
                .ic-DashboardCard {
                    background: var(--tm-surface) !important;
                    border-radius: var(--tm-radius) !important;
                    border: 1px solid var(--tm-border) !important;
                    box-shadow: var(--tm-shadow) !important;
                    overflow: hidden;
                    transition: transform .15s, box-shadow .15s;
                }
                .ic-DashboardCard:hover { transform: translateY(-2px); box-shadow: var(--tm-shadow-lg) !important; }
                .ic-DashboardCard__header_content { background: var(--tm-surface) !important; }
                .ic-DashboardCard__header_hero { opacity: .35 !important; }
                .ic-DashboardCard__header_image ~ .ic-DashboardCard__header_hero { opacity: .25 !important; }
                .ic-DashboardCard__header-title { font-weight: 650 !important; color: var(--tm-text) !important; }
                .ic-DashboardCard__header-subtitle, .ic-DashboardCard__header-term { color: var(--tm-muted) !important; }
                .ic-DashboardCard__action-container { border-top: 1px solid var(--tm-border) !important; }
                .ic-DashboardCard__action-container svg { fill: var(--tm-muted) !important; }
            `;
        }

        if (CONFIG.roomyLists) {
            css += `
                .item-group-condensed, .context_module, .ig-list {
                    border: 1px solid var(--tm-border) !important;
                    border-radius: var(--tm-radius) !important;
                    overflow: hidden;
                    background: var(--tm-surface) !important;
                    box-shadow: var(--tm-shadow) !important;
                    margin-bottom: 18px !important;
                }
                .item-group-condensed .ig-header, .context_module .ig-header {
                    background: var(--tm-surface-2) !important;
                    color: var(--tm-text) !important;
                    border: none !important;
                    border-bottom: 1px solid var(--tm-border) !important;
                    padding: 12px 16px !important;
                }
                .ig-header-title, .ig-header .name { font-weight: 650 !important; }
                .ig-row {
                    border: none !important;
                    border-bottom: 1px solid var(--tm-border) !important;
                    padding-top: 10px !important;
                    padding-bottom: 10px !important;
                    background: transparent !important;
                    color: var(--tm-text) !important;
                    transition: background .1s;
                }
                .ig-row:hover { background: var(--tm-surface-2) !important; }
                .ig-list li:last-child .ig-row, .context_module_items li:last-child .ig-row { border-bottom: none !important; }
                .ig-details, .ig-details__item { color: var(--tm-muted) !important; }
            `;
        }
    }

    // ---------------------------------------------------------------
    // 3. Dark-only extras (scrollbars, selection, things outside the clean UI rules)
    // ---------------------------------------------------------------
    css += `
        html.tm-dark, html.tm-dark body, html.tm-dark #application, html.tm-dark #wrapper,
        html.tm-dark #main, html.tm-dark #not_right_side, html.tm-dark .ic-Layout-contentMain {
            background-color: var(--tm-bg) !important;
            color: var(--tm-text) !important;
        }
        html.tm-dark a:visited { color: color-mix(in srgb, var(--tm-accent) 70%, #c084fc) !important; }
        html.tm-dark ::selection { background: color-mix(in srgb, var(--tm-accent) 40%, transparent); }
        html.tm-dark ::-webkit-scrollbar { width: 10px; height: 10px; background: var(--tm-bg); }
        html.tm-dark ::-webkit-scrollbar-thumb { background: var(--tm-border); border-radius: 5px; }
        html.tm-dark * { scrollbar-color: var(--tm-border) var(--tm-bg); }
        html.tm-dark img, html.tm-dark video { filter: none !important; }

        /* ---- Script UI ---- */
        .tm-theme-toggle {
            position: fixed; top: 10px; right: 14px; z-index: 2147483000;
            display: inline-flex; align-items: center; gap: 6px;
            padding: 6px 12px; border-radius: 999px; cursor: pointer;
            font: 600 12px/1 "Inter", system-ui, sans-serif;
            background: var(--tm-surface); color: var(--tm-text);
            border: 1px solid var(--tm-border); box-shadow: var(--tm-shadow-lg);
            transition: background .15s;
        }
        .tm-theme-toggle:hover { background: var(--tm-hover); }

        .tm-collapsed { max-height: var(--tm-collapse-h, 120px) !important; overflow: hidden !important; position: relative !important; }
        .tm-collapsed::after {
            content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 40px;
            background: linear-gradient(to bottom, transparent, var(--tm-surface)); pointer-events: none;
        }
        .tm-more-btn {
            display: block; margin: 4px 0 10px; padding: 3px 10px; cursor: pointer;
            font: 600 12px "Inter", system-ui, sans-serif; border-radius: 6px;
            background: transparent !important; color: var(--tm-accent) !important;
            border: 1px solid currentColor !important; box-shadow: none !important;
        }
        .tm-side-head { cursor: pointer; user-select: none; }
        .tm-side-head::before { content: "▾ "; }
        .tm-side-head.tm-folded::before { content: "▸ "; }
        .tm-side-folded { display: none !important; }
    `;

    GM_addStyle(css);

    function applyClass() {
        document.documentElement.classList.toggle('tm-dark', darkOn);
    }
    applyClass(); // before paint = no white flash

    // ---------------------------------------------------------------
    // 4. Dark recolor pass — Canvas's newer screens use random class names,
    //    so read each element's real colors and swap leftover white/black.
    // ---------------------------------------------------------------
    const touched = new Set();
    const SKIP = new Set(['IMG', 'VIDEO', 'CANVAS', 'SVG', 'PATH', 'IFRAME', 'SCRIPT', 'STYLE', 'LINK', 'META', 'BR', 'HTML']);

    function rgb(str) {
        const m = str && str.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
        return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    }
    const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
    const gray = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 30;

    function setProp(el, prop, val) {
        el.style.setProperty(prop, val, 'important');
        const list = el.dataset.tmDk || '';
        if (!list.includes(prop)) el.dataset.tmDk = list + prop + ' ';
        touched.add(el);
    }

    function recolor(el) {
        if (!darkOn || el.nodeType !== 1 || SKIP.has(el.tagName.toUpperCase())) return;
        if (el.closest('.tm-theme-toggle, .tm-more-btn')) return;
        const cs = getComputedStyle(el);

        const bg = rgb(cs.backgroundColor);
        if (bg && bg.a > 0.5 && gray(bg)) {
            const L = lum(bg);
            if (L > 0.9) setProp(el, 'background-color', (cs.borderStyle !== 'none' || cs.boxShadow !== 'none') ? DK.surface : DK.bg);
            else if (L > 0.7) setProp(el, 'background-color', DK.surface2);
        }
        const fg = rgb(cs.color);
        if (fg && lum(fg) < 0.4 && gray(fg)) setProp(el, 'color', DK.text);

        const bc = rgb(cs.borderTopColor);
        if (bc && cs.borderTopStyle !== 'none' && lum(bc) > 0.7 && gray(bc)) setProp(el, 'border-color', DK.border);
    }

    function recolorTree(root) {
        if (!darkOn || !root || root.nodeType !== 1) return;
        recolor(root);
        for (const el of root.querySelectorAll('*')) recolor(el);
    }

    function undoRecolor() {
        for (const el of touched) {
            for (const p of (el.dataset.tmDk || '').trim().split(/\s+/)) if (p) el.style.removeProperty(p);
            delete el.dataset.tmDk;
        }
        touched.clear();
    }

    function toggleLabel() { return darkOn ? '☀︎ Light' : '☾ Dark'; }

    function setDark(on) {
        darkOn = on;
        applyClass();
        if (on) recolorTree(document.body);
        else undoRecolor();
        const btn = document.querySelector('.tm-theme-toggle');
        if (btn) btn.textContent = toggleLabel();
    }

    function toggleDark() {
        GM_setValue(KEY, !darkOn);
        setDark(!darkOn);
    }

    // Sync across tabs and embedded Canvas frames
    GM_addValueChangeListener(KEY, (_k, _o, val) => { if (val !== darkOn) setDark(val); });

    function addToggle() {
        if (!IS_TOP || !CONFIG.darkToggle || document.querySelector('.tm-theme-toggle')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tm-theme-toggle';
        btn.title = `Toggle dark mode (Alt+${CONFIG.hotkey.toUpperCase()})`;
        btn.textContent = toggleLabel();
        btn.addEventListener('click', toggleDark);
        document.body.appendChild(btn);
    }

    document.addEventListener('keydown', (e) => {
        if (!e.altKey || e.ctrlKey || e.metaKey || e.key.toLowerCase() !== CONFIG.hotkey) return;
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        e.preventDefault();
        toggleDark();
    });

    // ---------------------------------------------------------------
    // 5. Collapse giant notifications
    // ---------------------------------------------------------------
    const COLLAPSE_TARGETS = [
        '.ic-notification',
        '#announcementWrapper > *',
        '.ic-announcement-row__content',
        '#dashboard-activity .stream-category',
        '.stream_header + .details_container',
        '.announcement_message',
        '.ic-flash-info', '.ic-flash-warning',
        '.alert:not(.alert-error)',
        '.course_info_message',
    ].join(', ');

    function collapse(el) {
        if (el.dataset.tmCol || el.closest('.tm-collapsed')) return;
        if (el.querySelector('input, textarea, select, [contenteditable="true"], iframe.tox-edit-area__iframe')) return;
        if (el.scrollHeight <= CONFIG.collapseHeight + 40) return;

        el.dataset.tmCol = '1';
        el.style.setProperty('--tm-collapse-h', CONFIG.collapseHeight + 'px');
        el.classList.add('tm-collapsed');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tm-more-btn';
        btn.textContent = 'Show more ▾';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const closed = el.classList.toggle('tm-collapsed');
            btn.textContent = closed ? 'Show more ▾' : 'Show less ▴';
        });
        el.insertAdjacentElement('afterend', btn);
    }

    function scanCollapse(root) {
        if (!CONFIG.collapseNotifications) return;
        const scope = root && root.querySelectorAll ? root : document;
        if (scope.matches && scope.matches(COLLAPSE_TARGETS)) collapse(scope);
        for (const el of scope.querySelectorAll(COLLAPSE_TARGETS)) collapse(el);
    }

    // ---------------------------------------------------------------
    // 6. Foldable sidebar sections
    // ---------------------------------------------------------------
    function scanSidebar() {
        if (!CONFIG.collapsibleSidebar) return;
        for (const h of document.querySelectorAll('#right-side h2, #right-side .h2, #right-side [class*="todo-list-header"]')) {
            if (h.dataset.tmSide) continue;
            const body = h.nextElementSibling;
            if (!body) continue;
            h.dataset.tmSide = '1';
            h.classList.add('tm-side-head');
            const storeKey = 'tmSide:' + (h.textContent || '').trim().slice(0, 40);
            if (GM_getValue(storeKey, CONFIG.sidebarStartsCollapsed)) {
                h.classList.add('tm-folded');
                body.classList.add('tm-side-folded');
            }
            h.addEventListener('click', (e) => {
                if (e.target.closest('a, button')) return;
                const folded = h.classList.toggle('tm-folded');
                body.classList.toggle('tm-side-folded', folded);
                GM_setValue(storeKey, folded);
            });
        }
    }

    // ---------------------------------------------------------------
    // Run + watch for Canvas loading more stuff
    // ---------------------------------------------------------------
    const queue = new Set();
    let pending = false;

    function flush() {
        pending = false;
        for (const r of queue) {
            if (!r.isConnected) continue;
            recolorTree(r);
            scanCollapse(r);
        }
        queue.clear();
        scanSidebar();
        addToggle();
    }

    const observer = new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) queue.add(n);
        if (!pending && queue.size) {
            pending = true;
            requestAnimationFrame(flush);
        }
    });

    function start() {
        addToggle();
        if (darkOn) recolorTree(document.body);
        scanCollapse(document);
        scanSidebar();
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
            scanCollapse(document);
            scanSidebar();
            if (darkOn) recolorTree(document.body);
        }, 1500);
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
