// The table's selection on the Mac (docs/guide/info.md): its count and actions (the table's
// selection bar, app/table.js) are the folded Info card's line, as the map's selection is
// (right-slot.js). The bar is still drawn and wired with each table, then moved into the line;
// while no table is on screen (a map, a page without one) its part of the line hides. A phone
// keeps the bar in the table, from two rows on, and the viewer has none.
// It is as wide as its actions need, and where that reaches the current gig's card (working-strip.js) it stands above it.
import { onMap } from './place-card.js';
import { PHONE } from './phone.js';

/** The table's selection bar: in its table, or moved into Info's line. */
export function selectionBarOf(wrapper) {
    return wrapper?.querySelector?.('[data-selection-bar]') || wrapper?._selectionBar || null;
}

/** Is the bar up for `count` selected rows? On a phone one row has Info's line and its ⋯: the bar starts at two. */
export const barShows = (count, phone = PHONE) => count > (phone ? 1 : 0);

/** Does the line show the table's selection now: a bar with rows chosen, its table on the page, off a map? */
export function tableLineShows({ bar, wrapper, route }) {
    return Boolean(bar && !bar.hidden && wrapper?.isConnected && !onMap(route));
}

/** Room between the selection's card and the current gig's. */
const GAP = 12;

/** How far up the selection's card (`card`) stands so as not to cover the current gig's (`gig`): boxes, null for one that is away. */
export function lineLift(card, gig, gap = GAP) {
    if (!card?.width || !gig?.width || card.left >= gig.right + gap) return 0;
    return Math.round(gig.height + gap);
}

/** The card's height and lift, for what stands clear of it (place-card.css, the queue in components.css). */
function measureLine(app) {
    const slot = app.rightSlot.el, root = slot.ownerDocument.documentElement;
    const card = slot.classList.contains('is-collapsed') ? slot.getBoundingClientRect() : null;
    root.style.setProperty('--sel-h', `${Math.round(card?.height || 0)}px`);
    root.style.setProperty('--sel-lift', `${lineLift(card, app.workingStrip?.el?.getBoundingClientRect())}px`);
}

/** Measured again when either card or the window changes size; asking twice for the same element changes nothing. */
function watchLine(app) {
    const slot = app.rightSlot.el;
    if (!slot || !globalThis.ResizeObserver) return;
    app._lineSizes ||= new ResizeObserver(() => measureLine(app));
    for (const el of [slot, slot.parentElement, app.workingStrip?.el]) if (el) app._lineSizes.observe(el);
}

/** Move a table's bar into Info's line (once per table) and show or hide its part. */
export function placeTableBar(app, wrapper, bar = selectionBarOf(wrapper)) {
    const slot = app?.rightSlot;
    if (!bar || !slot?.lineHost || slot.phone || !bar.ownerDocument?.documentElement.classList.contains('has-place-card')) return;
    wrapper._selectionBar = bar;
    app._tableLine = { wrapper, bar };
    let host = slot.lines?.get('table');
    if (!host) host = slot.lineHost('table');
    if (bar.parentElement !== host) host.replaceChildren(bar);
    syncTableLine(app);
    watchLine(app);
}

/** Show or hide the table's part of the line for the place on screen (a route drawn, a table drawn). */
export function syncTableLine(app) {
    const host = app?.rightSlot?.lines?.get('table'), t = app?._tableLine;
    if (!host) return;
    const shows = tableLineShows({ bar: t?.bar, wrapper: t?.wrapper, route: app._route });
    if (host.hidden === !shows) return;
    host.hidden = !shows;
    app.rightSlot.lineChanged();
}
