// ==UserScript==
// @name         Amazon - Remove Sponsored + Debloat
// @namespace    https://github.com/owengrumblesny
// @version      1.2
// @description  Hides sponsored listings, ad banners, video ads, Rufus AI, and other Amazon clutter.
// @match        https://www.amazon.com/*
// @match        https://smile.amazon.com/*
// @match        https://www.amazon.ca/*
// @match        https://www.amazon.co.uk/*
// @run-at       document-start
// @grant        GM_addStyle
// ==/UserScript==

// v1.1: fixed blank page. Removed broad wildcard selectors, every rule now skips the
// page's main containers, and the JS refuses to hide anything big.

(function () {
    'use strict';

    // ---------------------------------------------------------------
    // SETTINGS — flip anything to false if you want it back.
    // ---------------------------------------------------------------
    const CONFIG = {
        sponsoredResults: true,   // "Sponsored" products in search results
        sponsoredBanners: true,   // Brand banners, video ads, ad carousels in search
        sponsoredBrandBar: true,  // The "Sponsored" brand/store strip with multiple products at the top of search
        productPageAds:   true,   // Sponsored carousels + ad boxes on product pages
        rufus:            true,   // "Ask Rufus" AI button and panel
        topPromoBanner:   true,   // Promo strip near the nav bar (Prime Day, etc.)
        recsCarousels:    true,   // "Customers also viewed", "Inspired by your history", etc.
        browsingHistory:  true,   // "Your browsing history" footer strip
        adFeedbackLinks:  true,   // "Ad feedback" junk

        // Homepage
        homeHero:         true,   // Giant rotating banner at the top of the homepage
        homeAds:          true,   // Sponsored cards / ad tiles on the homepage
        homeCarousels:    true,   // Scrolling product rows ("Today's deals", "Inspired by...", etc.)
        homeCards:        false,  // ALL the promo card grid. True = nearly empty homepage (just nav + search)
        DEBUG:            false,  // true = outline matches in red instead of hiding
    };

    const HIDE = CONFIG.DEBUG
        ? 'outline: 2px dashed red !important; opacity: 0.25 !important;'
        : 'display: none !important;';

    // Big page wrappers that must NEVER be hidden. Every CSS rule gets :not() for these.
    const PROTECTED_IDS = [
        'a-page', 'pageContent', 'dp', 'dp-container', 'ppd', 'centerCol', 'leftCol',
        'rightCol', 'search', 'navbar', 'nav-belt', 'nav-main', 'gw-layout',
        'desktop-grid-1', 'main-content', 'productTitle', 'cart', 'sc-active-cart',
    ];
    const GUARD = ':not(html):not(body)' + PROTECTED_IDS.map((id) => `:not(#${id})`).join('')
        + ':not(.s-main-slot):not(.s-desktop-content):not(.s-matching-dir)';

    // ---------------------------------------------------------------
    // CSS selectors — specific IDs/attributes only, no broad wildcards.
    // ---------------------------------------------------------------
    const css = [];

    if (CONFIG.sponsoredResults) {
        css.push(
            '.s-result-item.AdHolder',
            'div[data-component-type="sp-sponsored-result"]',
            'div[data-component-type="s-search-result"]:has(.puis-sponsored-label-text)',
            'div[data-component-type="s-search-result"]:has(.s-sponsored-label-info-icon)',
            'div[data-component-type="s-search-result"]:has(a[href*="/sspa/click"])',
        );
    }

    if (CONFIG.sponsoredBanners) {
        css.push(
            'div[data-component-type="sbv-video-single-product"]',
            '.s-result-item[cel_widget_id*="MAIN-VIDEO"]',
            '.s-result-item[cel_widget_id*="MAIN-SHOPPING_ADVISER"]',
            '.s-result-item[cel_widget_id*="TOP-BANNER"]',
            '.s-result-item[cel_widget_id*="FEATURED_ASINS_LIST"]',
            '#ape_Search_auto-header-desktop-default_placement',
        );
    }

    if (CONFIG.sponsoredBrandBar) {
        css.push(
            '.s-result-item[cel_widget_id*="MAIN-SB"]',
            '.s-result-item[cel_widget_id*="SB_BANNER"]',
            '.s-result-item[cel_widget_id*="sb_desktop"]',
            'div[data-cel-widget^="sb_"]',
            'div[data-component-type="s-ads-metrics"]',
            '#pdagDesktopSparkleAsinsContainer',
            '.sbx-desktop',
            '#sbx-desktop',
            '.s-top-slot > div:has(.puis-sponsored-label-text)',
            '.s-top-slot > div:has(a[href*="/sspa/click"])',
        );
    }

    if (CONFIG.productPageAds) {
        css.push(
            'div[id^="sp_detail"]',
            '#sims-themis-sponsored-products-2_feature_div',
            'div[id^="ape_Detail"]',
            '#amsDetailRight_feature_div',
            '#percolate-ui-ilm_div',
            '#dp-ads-center-promo_feature_div',
            '#ad-display-center-1_feature_div',
            '#heroQuickPromo_feature_div',
        );
    }

    if (CONFIG.rufus) {
        css.push(
            '#nav-rufus-disco',
            '#nav-flyout-rufus',
            'div[id^="rufus-panel"]',
            '#dpx-rex-nice-widget-container',
        );
    }

    if (CONFIG.topPromoBanner) {
        css.push('#nav-upnav', '#nav-swmslot', '#nav-belt-promo');
    }

    if (CONFIG.recsCarousels) {
        css.push(
            '#similarities_feature_div',
            '#session-sims-feature',
            '#purchase-sims-feature',
            '#sims-consolidated-1_feature_div',
            '#sims-consolidated-2_feature_div',
        );
    }

    if (CONFIG.browsingHistory) {
        css.push('#rhf');
    }

    if (CONFIG.adFeedbackLinks) {
        css.push('.ad-feedback-text', 'span[id^="ad-feedback"]', 'a[id^="ad-feedback"]');
    }

    // Homepage (the "gateway" page) — only applied there so it can't touch other pages.
    const path = location.pathname;
    const IS_HOME = path === '/' || path.startsWith('/ref=') || path.startsWith('/gp/homepage') || path === '/home';

    if (IS_HOME) {
        if (CONFIG.homeHero) {
            css.push(
                '#gw-desktop-herotator',
                '#desktop-banner',
                '.gw-hero-carousel',
                'div[id^="gw-hero"]',
                '#gw-ftGr-desktop-hero-1',
            );
        }
        if (CONFIG.homeAds) {
            css.push(
                'div[id^="ad-display"]',
                'div[id^="ape_Gateway"]',
                'div[data-cel-widget^="adplacements"]',
                '.ad-placement-container',
                'div[id^="desktop-ad"]',
                '.a-cardui:has(.ad-feedback-text)',
                '.a-cardui:has(a[href*="/sspa/click"])',
                '.a-cardui:has(a[href*="aax-us"])',
            );
        }
        if (CONFIG.homeCarousels) {
            css.push('#gw-layout .a-carousel-container', '#gw-layout [data-a-carousel-options]');
        }
        if (CONFIG.homeCards) {
            css.push('#gw-card-layout', '.gw-card-layout', '#gw-layout .a-cardui');
        }
    }

    const guarded = css.map((sel) => sel + GUARD);
    GM_addStyle(guarded.join(',\n') + ` { ${HIDE} }\n.tm-amz-hide${GUARD} { ${HIDE} }`);

    // ---------------------------------------------------------------
    // JS safety: refuse to hide anything that holds real page content.
    // ---------------------------------------------------------------
    const PROTECTED_SELECTOR = PROTECTED_IDS.map((id) => `#${id}`).join(',')
        + ',.s-main-slot,#add-to-cart-button,#buy-now-button,#productTitle';

    function safeToHide(el) {
        if (!el || el === document.body || el === document.documentElement) return false;
        if (el.matches(PROTECTED_SELECTOR)) return false;
        if (el.querySelector(PROTECTED_SELECTOR)) return false;
        // A block holding several search results is a wrapper, not an ad.
        if (el.querySelectorAll('div[data-component-type="s-search-result"]').length > 1) return false;
        // Anything taller than most of the screen is too big to be one ad box.
        const rect = el.getBoundingClientRect();
        if (rect.height > window.innerHeight * 1.5) return false;
        return true;
    }

    function hide(el) {
        if (safeToHide(el)) el.classList.add('tm-amz-hide');
    }

    // ---------------------------------------------------------------
    // Text fallback for sponsored stuff Amazon renames classes on.
    // ---------------------------------------------------------------
    const SPONSOR_WORDS = new Set(['Sponsored', 'Sponsored Ad']);
    const SPONSORED_HEADING = /^sponsored|sponsored products/i;
    const RECS_HEADINGS = [
        /^related to items you'?ve viewed/i,
        /^inspired by your (browsing )?history/i,
        /^customers (also|who) (viewed|bought)/i,
        /^products related to this item/i,
        /^brands related to/i,
    ];

    function scanSearchResults() {
        if (!CONFIG.sponsoredResults) return;
        const items = document.querySelectorAll('div[data-component-type="s-search-result"]:not(.tm-amz-hide)');
        for (const item of items) {
            for (const el of item.querySelectorAll('span, a')) {
                if (el.childElementCount !== 0) continue;
                if (SPONSOR_WORDS.has((el.textContent || '').trim())) {
                    hide(item);
                    break;
                }
            }
        }
    }

    function scanCarousels() {
        const wantSponsored = CONFIG.productPageAds || CONFIG.sponsoredBanners;
        // Only look at carousel headings, never product title h2s inside search results.
        const headings = document.querySelectorAll('.a-carousel-heading, h2.a-carousel-heading, [class*="carousel-heading"]');
        for (const h of headings) {
            const text = (h.textContent || '').trim();
            if (!text || text.length > 100) continue;

            const isSponsored = SPONSORED_HEADING.test(text);
            const isRecs = RECS_HEADINGS.some((re) => re.test(text));
            if (!(isSponsored && wantSponsored) && !(isRecs && CONFIG.recsCarousels)) continue;

            // Climb only to the carousel itself.
            const block = h.closest('.a-carousel-container, [data-a-carousel-options]');
            if (block) hide(block.closest('[id$="_feature_div"]') || block);
        }
    }

    // The sponsored brand bar: one widget with a "Sponsored" tag plus several product
    // links or a "Shop the store" link. Usually sits above or at the top of the results.
    function scanBrandBar() {
        if (!CONFIG.sponsoredBrandBar) return;
        const widgets = document.querySelectorAll(
            '.s-top-slot > div:not(.tm-amz-hide), ' +
            '.s-main-slot > .s-widget:not(.tm-amz-hide), ' +
            '.s-main-slot > .s-result-item:not([data-component-type="s-search-result"]):not(.tm-amz-hide), ' +
            '.s-widget-container:not(.tm-amz-hide)'
        );
        for (const w of widgets) {
            // Must carry a "Sponsored" label somewhere inside.
            let sponsored = false;
            for (const el of w.querySelectorAll('span, a, div')) {
                if (el.childElementCount !== 0) continue;
                const t = (el.textContent || '').trim();
                if (t === 'Sponsored' || t === 'Sponsored Ad' || /^sponsored by/i.test(t)) {
                    sponsored = true;
                    break;
                }
            }
            if (!sponsored) continue;

            // And look like a store strip: several product links, a store link, or ad click links.
            const productLinks = new Set(
                [...w.querySelectorAll('a[href*="/dp/"], a[href*="/sspa/click"]')].map((a) => a.getAttribute('href'))
            ).size;
            const storeLink = w.querySelector('a[href*="/stores/"], a[href*="/s?"][href*="me="]');
            if (productLinks >= 2 || storeLink) hide(w);
        }
    }

    // Homepage: hide any card or row that carries a "Sponsored" tag, and the carousel rows.
    function scanHome() {
        if (!IS_HOME) return;

        if (CONFIG.homeAds) {
            for (const el of document.querySelectorAll('#gw-layout span, #gw-layout div, #gw-layout a, #pageContent span, #pageContent a')) {
                if (el.childElementCount !== 0) continue;
                const t = (el.textContent || '').trim();
                if (t !== 'Sponsored' && t !== 'Sponsored Ad' && !/^sponsored by/i.test(t)) continue;
                const card = el.closest('.a-cardui, [data-card-metrics-id], .a-carousel-container, [id$="_feature_div"], [data-cel-widget]');
                if (card) hide(card);
            }
        }

        if (CONFIG.homeCarousels) {
            for (const c of document.querySelectorAll('.a-carousel-container:not(.tm-amz-hide)')) {
                // Hide the whole row (heading + carousel), but only the row.
                const row = c.closest('.a-cardui, [data-card-metrics-id], [id^="desktop-"][id$="_feature_div"]') || c;
                hide(row);
            }
        }
    }

    function scan() {
        scanSearchResults();
        scanBrandBar();
        scanCarousels();
        scanHome();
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
