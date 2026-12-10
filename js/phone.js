// The phone layout (docs/guide/navigation-and-phone.md, and
// 2026-12-06-phone-upright-and-quieter-map-design.md): where it applies, whether the map is
// turned (an upright phone's), and whether there is a step back (the record of places,
// route-ledger.js). The layout itself is CSS behind `html.is-phone` (PHONE_QUERY as the page
// loads) and `html.is-landscape` (a phone on its side).
// Imports nothing from the graph, so atlas-config.js can import it.

import { places } from './route-ledger.js';

export const PHONE_QUERY = '(max-width: 768px), (max-height: 500px) and (pointer: coarse)';
export const LANDSCAPE_QUERY = '(max-height: 500px) and (pointer: coarse)';

const matches = (q, win = globalThis) => Boolean(win.matchMedia?.(q).matches);

/** A phone when the page loads: `html.is-phone`, set by the page's head script, and every phone
 *  rule in the stylesheets hangs off it, so a window resized across the query keeps one layout. */
export const PHONE = Boolean(globalThis.document?.documentElement?.classList.contains('is-phone')) || matches(PHONE_QUERY);

const MARK_SCALE = 1.3; // dots ×1.3 against the desktop's proportions; names by √1.3

/** The graph's numbers on a phone: bigger marks and names (half as many), a longer tap
 *  reach, and room for the larger controls. Off a phone, `cfg` itself. */
export function phoneAtlas(cfg, phone = PHONE) {
    if (!phone) return cfg;
    const sizes = cfg.nameSizes.map((px) => Math.round(px * Math.sqrt(MARK_SCALE) * 2) / 2);
    return {
        ...cfg, markScale: MARK_SCALE, nameSizes: sizes, namesAtFit: cfg.namesAtFit / 2, hitPad: 12, hitMinPx: 14,
        fitInsetTop: 48, fitInsetBottom: 24, followMarginX: 36, followMarginY: 60,
    };
}

/**
 * Is the map turned (atlas-data.js's turnAtlas)? On the phone layout held upright: the map is
 * wider than it is tall, so a quarter turn fills a tall screen. A phone on its side, and the
 * desktop, keep it flat.
 */
export function mapTurned({ phone = PHONE, win = globalThis } = {}) {
    return Boolean(phone) && (win.innerHeight || 0) > (win.innerWidth || 0);
}

/** The phone layout, as decided when the page loaded (`html.is-phone`). */
export const isPhone = (doc = globalThis.document) => Boolean(doc?.documentElement?.classList.contains('is-phone'));

/** A client point in an element's own px, given its on-screen rect. */
export const toLocal = (clientX, clientY, rect) => ({ x: clientX - rect.left, y: clientY - rect.top });

/** A pointer event's spot in `el`'s own px. */
export const localPoint = (e, el) => toLocal(e.clientX, e.clientY, el.getBoundingClientRect());

/** An on-screen rect in `base`'s own px, as { x0, x1, y0, y1 }. */
export const rectToLocal = (r, base) => ({ x0: r.left - base.left, x1: r.right - base.left, y0: r.top - base.top, y1: r.bottom - base.top });

export const localRect = rectToLocal;

/** The viewport's width and height. */
export function viewSize({ win = globalThis } = {}) {
    return { w: win.innerWidth || 0, h: win.innerHeight || 0 };
}

/** Is there an earlier in-app entry to go back to? */
export const canGoBack = () => places().canBack();

/** Wire the phone layout once: `html.is-phone`, `html.is-landscape` (a phone on its side), and
 *  `html.can-back` (with a `phone-back` event on the document when canGoBack() changes). */
export function installPhone({ doc = globalThis.document, win = globalThis } = {}) {
    const root = doc?.documentElement;
    if (!root || root.dataset.phone) return;
    root.dataset.phone = '1';
    root.classList.add('is-phone');

    const side = () => {
        const landscape = matches(LANDSCAPE_QUERY, win);
        if (landscape !== root.classList.contains('is-landscape')) root.classList.toggle('is-landscape', landscape);
    };
    win.addEventListener('resize', side);
    win.addEventListener('orientationchange', side);
    side();

    let could = null;
    const back = () => {
        const can = canGoBack();
        root.classList.toggle('can-back', can);
        if (could !== null && could !== can) doc.dispatchEvent(new win.CustomEvent('phone-back', { detail: { canGoBack: can } }));
        could = can;
    };
    places().onChange(back);
    back();
}

/** What Info covers of the page, px: its sheet along the bottom upright (info-sheet.js keeps the
 *  height its snap point covers), a side panel on the right in phone landscape; nothing when it is away
 *  or, on its side, down at its line. */
export function panelInset({ doc = globalThis.document, win = globalThis } = {}) {
    // Off the phone layout the slot is a column beside the map.
    if (!doc || !isPhone(doc)) return { bottom: 0, right: 0 };
    if (matches(LANDSCAPE_QUERY, win)) return { bottom: 0, right: doc.querySelector('.right-slot:not(.is-collapsed):not(.is-line)')?.offsetWidth || 0 };
    return { bottom: Number(doc.querySelector('.info-sheet:not([hidden])')?.dataset.covered) || 0, right: 0 };
}

/** Each settled change of the side panel's width on a phone on its side reaches the graph as a
 *  `phone-sheet` event. Upright, Info's sheet sends its own (info-sheet.js). The queue is part of
 *  Now playing (now-playing.js). */
export function installSheet({ doc = globalThis.document, win = globalThis } = {}) {
    const root = doc?.documentElement;
    if (!root || root.dataset.sheet) return;
    root.dataset.sheet = '1';
    let last = '', timer = null, watched = null;
    const check = () => {
        const inset = panelInset({ doc, win }), key = String(Math.round(inset.right / 3));
        if (key !== last) { last = key; doc.dispatchEvent(new win.CustomEvent('phone-sheet', { detail: inset })); }
    };
    const settle = () => { clearTimeout(timer); timer = setTimeout(check, 260); };
    const find = () => {
        const slot = doc.querySelector('.right-slot');
        if (!slot || slot === watched) return;
        watched = slot;
        if (win.ResizeObserver) new win.ResizeObserver(settle).observe(slot);
        new win.MutationObserver(settle).observe(slot, { attributes: true, attributeFilter: ['class'] });
    };
    new win.MutationObserver(find).observe(doc.body, { childList: true, subtree: true });
    win.addEventListener('resize', settle);
    find();
}
