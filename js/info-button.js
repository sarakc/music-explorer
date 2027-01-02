// Info's button (docs/guide/info.md): a phone's ⓘ, at the end of the bar's line. It opens Info in the drawer at the
// right (right-slot.js; a table has its sheet) and closes it again, as a swipe in from the right edge does. A tap on a
// map leaves Info alone. The Mac has no ⓘ: a click on a mark, a row or a tile opens Info, and `i`.
import { PHONE } from './phone.js';

const ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="4.9" r=".95" fill="currentColor"/></svg>';

export const infoButtonHtml = () => `<button type="button" class="atlas-chip atlas-icon info-toggle" data-info-toggle aria-label="Info" title="Info" aria-expanded="false" aria-controls="rightSlot">${ICON}</button>`;

/** How the button stands: away where the place has no Info; `open` while the drawer is; faint with nothing to open (`has`: something is picked or shown). */
export function infoButtonState(view, { atLine = false, has = false } = {}) {
    const hidden = !view || view.hidden || !view.tabs.includes('details');
    const open = !hidden && !view.collapsed && !atLine;
    return { hidden, open, empty: !hidden && !open && !has && view.tabs.length < 2 };
}

/** How far in from the right edge a phone's swipe for Info may start, px. The system's own Back swipe takes the outermost 20 or so. */
export const EDGE_PX = 48;

/** What a finger that started at the right edge is doing: 'open' (in, well past its slip), 'wait' (going in, not far yet), or null (the map's). */
export function edgeSwipe(dx, dy) {
    if (dx >= 0 || Math.abs(dy) > Math.abs(dx) * 0.8) return null;
    return dx < -36 ? 'open' : 'wait';
}

/** Wire every ⓘ on the page (the bars are drawn at different times) and keep them on what the slot shows. */
export function installInfoButton(app, { doc = globalThis.document } = {}) {
    const slot = app?.rightSlot;
    if (!slot || !doc) return null;
    const map = () => (app._atlasView?._active ? app._atlasView : null);
    const has = () => { const m = map(); return Boolean(m ? m.bar?.shown?.() : !(slot.empty && slot.awaitsInfo) || (!PHONE && app._selectedTrackIds?.size)); };
    const state = () => infoButtonState(slot.view, { atLine: slot.atLine, has: has() });
    const sync = () => {
        const s = state();
        for (const b of doc.querySelectorAll('[data-info-toggle]')) {
            b.hidden = s.hidden;
            b.setAttribute('aria-expanded', String(s.open));
            b.setAttribute('aria-disabled', String(s.empty));
            b.title = s.open ? 'Close Info' : s.empty ? 'Nothing selected' : PHONE ? 'Info' : 'Info (i)';
        }
    };
    /** Open Info on what is picked; with nothing for it, the slot's other tab (the gig, Discover's list). False when nothing opened. */
    const open = (trigger = null) => {
        const s = state(), m = map();
        if (s.hidden || s.open || s.empty) return s.open;
        if (m?.bar?.shown?.()) m.showInfo(); else slot.expand('details');
        if (slot.view.collapsed || slot.atLine) { const other = slot.view.tabs.find((t) => t !== 'details'); if (other) slot.expand(other); }
        if (trigger) slot.trigger = trigger;
        return !slot.view.collapsed && !slot.atLine;
    };
    doc.addEventListener('click', (e) => {
        const b = e.target?.closest?.('[data-info-toggle]');
        if (!b) return;
        if (state().open) slot.collapse(); else open(b);
    });
    slot.onChange(sync);
    app.panel?.onShown?.(() => queueMicrotask(sync));
    sync();
    return { sync, open };
}
