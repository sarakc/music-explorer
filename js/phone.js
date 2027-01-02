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

/**
 * A phone on its side: a short touch window, unless the screen says it is held upright. The
 * keyboard makes an upright window short too; going by the window alone, it laid the page out
 * sideways (the player squeezed beside the tab bar, Info a side panel) while typing.
 */
export function sideways({ win = globalThis } = {}) {
    if (!matches(LANDSCAPE_QUERY, win)) return false;
    return !String(win.screen?.orientation?.type || '').startsWith('portrait');
}

/** A phone when the page loads: `html.is-phone`, set by the page's head script, and every phone
 *  rule in the stylesheets hangs off it, so a window resized across the query keeps one layout. */
export const PHONE = Boolean(globalThis.document?.documentElement?.classList.contains('is-phone')) || matches(PHONE_QUERY);

// The fit shrinks a phone's map to about half the desktop's, so marks are ×1.4 (×2 made the map solid
// with every node drawn), with more between small and large, a floor (a larger one where the density keeps
// marks apart), and more growth zooming in. Names by √1.3.
const MARK_SCALE = 1.4, MARK_CONTRAST = 1.2, MARK_MIN_PX = 2.5, MARK_MIN_SPACED_PX = 4.2, GROW_MAX = 6, CLOSE_MAX = 8.5, THIN_PX = 32, NAME_SCALE = 1.3;

/** The graph's numbers on a phone: bigger marks and names (a third as many), a longer tap
 *  reach, and room for the larger controls. Off a phone, `cfg` itself. */
export function phoneAtlas(cfg, phone = PHONE) {
    if (!phone) return cfg;
    const sizes = cfg.nameSizes.map((px) => Math.max(13, Math.round(px * Math.sqrt(NAME_SCALE) * 2) / 2)); // never under 13 px on a phone
    return {
        ...cfg, markScale: MARK_SCALE, markContrast: MARK_CONTRAST, markMinPx: MARK_MIN_PX, markMinSpacedPx: MARK_MIN_SPACED_PX, growMax: GROW_MAX, closeMax: CLOSE_MAX, thinPx: THIN_PX, focusPad: [40, 36], apartWide: 62, apartRow: 34, nameObstacleMinPx: 4.6, apartMax: 20, apartGap: 3, nameSizes: sizes, namesAtFit: cfg.namesAtFit / 3, pickNamesMax: Math.round(cfg.pickNamesMax / 3), pickOutlines: 7, hitPad: 0, hitMinPx: 22,
        fitInsetTop: 56, fitInsetBottom: 24, followMarginX: 36, followMarginY: 60,
        areasMax: Math.round(cfg.areasMax / 2), areaSizes: cfg.areaSizes.map((px) => Math.max(13, px)), areaHitMinPx: 44,
    };
}

/**
 * Is the map turned (atlas-data.js's turnAtlas)? On the phone layout held upright: the map is
 * wider than it is tall, so a quarter turn fills a tall screen. A phone on its side, and the
 * desktop, keep it flat. A touch screen says which way it is held (screen.orientation): the
 * keyboard makes the window wider than tall but never turns the screen, and a map built again
 * under it would take the search field away as it opens.
 */
export function mapTurned({ phone = PHONE, win = globalThis } = {}) {
    if (!phone) return false;
    const held = matches('(pointer: coarse)', win) ? String(win.screen?.orientation?.type || '') : '';
    if (held) return held.startsWith('portrait');
    return (win.innerHeight || 0) > (win.innerWidth || 0);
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
        const landscape = sideways({ win });
        if (landscape !== root.classList.contains('is-landscape')) root.classList.toggle('is-landscape', landscape);
    };
    win.addEventListener('resize', side);
    win.addEventListener('orientationchange', side);
    win.screen?.orientation?.addEventListener?.('change', side);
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

/** The room the map keeps between Info's drawer and the selection on the Mac, px. */
export const CARD_GAP = 32;

/** The height the phone's tools row takes above the dock, with its gap (graph.css `.bar-row`). */
export const TOOLS_ROW_PX = 60;

/** How much of the map's foot the Mac's player bar stands over, px. */
function underPlayer(doc) {
    const map = doc.querySelector('.atlas-host.is-atlas:not([hidden]) .atlas')?.getBoundingClientRect?.();
    const bar = doc.querySelector('.local-player-host:not([hidden])')?.getBoundingClientRect?.();
    return map?.height && bar?.height ? Math.max(0, Math.round(map.bottom - bar.top)) : 0;
}

/** What Info covers of the page, px: on the Mac its open drawer at the right (place-card.css), and at the foot
 *  the player's bar, which the map runs on under;
 *  on a phone on its side the drawer beside the map. Upright the drawer lies over the map while it is read, and the map
 *  keeps its place under it: only the tools row at the foot counts. Nothing when Info is closed. */
export function panelInset({ doc = globalThis.document, win = globalThis } = {}) {
    const root = doc?.documentElement;
    if (root?.classList.contains('has-place-card')) {
        const card = doc.querySelector('.app-container > .right-slot:not([hidden]):not(.is-collapsed)');
        return { bottom: underPlayer(doc), right: card ? card.offsetWidth + CARD_GAP : 0 };
    }
    if (!doc || !isPhone(doc)) return { bottom: 0, right: 0 };
    if (sideways({ win })) return { bottom: 0, right: doc.querySelector('.right-slot:not(.is-collapsed):not(.is-line)')?.offsetWidth || 0 };
    return { bottom: doc.querySelector('.atlas-top .bar-row') ? TOOLS_ROW_PX : 0, right: 0 };
}

/** Each settled change of what Info covers at the right (the drawer opening or closing, on the Mac and on a phone
 *  on its side) reaches the graph as an `info-inset` event. The queue is part of Now playing (now-playing.js). */
export function installSheet({ doc = globalThis.document, win = globalThis } = {}) {
    const root = doc?.documentElement;
    if (!root || root.dataset.sheet || !win?.MutationObserver || !win.addEventListener) return;
    root.dataset.sheet = '1';
    let last = '', timer = null, watched = null;
    const check = () => {
        const inset = panelInset({ doc, win }), key = `${Math.round(inset.right / 3)}|${root.classList.contains('has-place-card') ? Math.round(inset.bottom) : ''}`;
        if (key !== last) { last = key; doc.dispatchEvent(new win.CustomEvent('info-inset', { detail: inset })); }
    };
    const settle = () => { clearTimeout(timer); timer = setTimeout(check, 260); };
    const find = () => {
        const slot = doc.querySelector('.right-slot');
        if (!slot || slot === watched) return;
        watched = slot;
        if (win.ResizeObserver) new win.ResizeObserver(settle).observe(slot);
        new win.MutationObserver(settle).observe(slot, { attributes: true, attributeFilter: ['class', 'hidden'] });
        const player = doc.getElementById('localPlayerHost');
        if (player) new win.MutationObserver(settle).observe(player, { attributes: true, attributeFilter: ['hidden'] });
    };
    new win.MutationObserver(find).observe(doc.body, { childList: true, subtree: true });
    win.addEventListener('resize', settle);
    find();
}
