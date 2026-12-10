// Info as a sheet on a phone held upright (docs/guide/navigation-and-phone.md,
// Part 4). The right-hand slot (right-slot.js) sits inside one <bottom-sheet> element
// (vendor/pure-web-bottom-sheet): beside the page, so the map behind it stays live. The slot
// says where the sheet stands (away, its line, a third, full) and the sheet says where a pull
// left it. On its side the phone keeps the slot as a side panel, outside the sheet, and its
// line is a small bar at the lower left.
//
// The pure rules come first; `installInfoSheet` is the DOM.
import { SNAPS } from './right-slot.js';
import { LANDSCAPE_QUERY } from './phone.js';

/** The line's height, px: the grab handle and one row of 44px. */
export const LINE_PX = 62;
/** A third: this share of the view's height, above the dock. */
export const THIRD = 0.32;

/** The sheet element's own snap index: 0 is away (pulled off the bottom), then the line, a third and full. */
export const snapIndex = (snap) => SNAPS.indexOf(snap) + 1;
export const snapAt = (index) => SNAPS[index - 1] || null;

/** Does the sheet show: the slot is open, and at its line there is a line to show? */
export function sheetShows(view, { hasLine = false } = {}) {
    return Boolean(view) && !view.hidden && !view.collapsed && (view.snap !== 'line' || hasLine);
}

/** What the sheet covers of the page above the dock, px. Full covers no more than a third does: the map is not refitted under a sheet that hides it. */
export function coveredHeight(snap, { viewH = 0 } = {}) {
    if (!SNAPS.includes(snap)) return 0;
    return snap === 'line' ? LINE_PX : Math.round(viewH * THIRD);
}

/** A pull below the line takes Info away only off the map: on the map the line stays while there is a selection. */
export const dismissable = ({ onMap = false } = {}) => !onMap;

/** The snap point a sheet showing `shown` px of itself rests on: the nearest; null when it is off the bottom. */
export function snapNear(shown, { line = LINE_PX, third = 0, full = 0 } = {}) {
    if (!(shown > 1)) return null;
    let best = null, gap = Infinity;
    for (const [snap, px] of [['line', line], ['third', third], ['full', full]]) {
        const d = Math.abs(shown - px);
        if (d < gap) { gap = d; best = snap; }
    }
    return best;
}

/** The snap point the sheet comes in at: the element settles on a marked snap, and full is reached from a third. */
export const entrySnap = (snap) => (snap === 'line' ? 'line' : 'third');

export async function installInfoSheet({ slot, doc = globalThis.document, win = globalThis, onMap = () => false, onDismiss = null, onBack = null } = {}) {
    const root = doc?.documentElement;
    if (!slot?.phone || !root || root.dataset.infoSheet) return null;
    root.dataset.infoSheet = '1';
    const { registerSheetElements } = await import('./vendor/pure-web-bottom-sheet/index.js');
    if (!win.customElements.get('bottom-sheet')) registerSheetElements();
    slot._ensure();
    const container = doc.querySelector('.app-container');
    const sheet = doc.createElement('bottom-sheet');
    sheet.className = 'info-sheet';
    sheet.setAttribute('nested-scroll', '');
    sheet.setAttribute('expand-to-scroll', '');
    sheet.hidden = true;
    // Snap points, highest first, as the element reads them; the sheet's own top is full.
    sheet.innerHTML = '<div slot="snap" class="info-snap-third"></div><div slot="snap" class="info-snap-line initial"></div>';
    // At full the sheet covers the header and its ←, so it carries its own, beside the grab handle.
    const back = doc.createElement('button');
    back.type = 'button';
    back.slot = 'header';
    back.className = 'info-sheet-back';
    back.setAttribute('aria-label', 'Back');
    back.textContent = '←';
    back.hidden = true;
    back.addEventListener('click', () => onBack?.());
    sheet.appendChild(back);
    container.appendChild(sheet);

    const landscape = () => Boolean(win.matchMedia?.(LANDSCAPE_QUERY).matches);
    const reduced = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const heights = () => ({ line: LINE_PX, third: Math.round((win.innerHeight || 0) * THIRD), full: Math.max(0, sheet.scrollHeight - sheet.clientHeight) });
    // `shown`: the sheet is on screen. `entry`: the snap point it is coming in at, until it has got there.
    // `target`: where a move of ours is taking it (the snap points it passes on the way are not the user's).
    let shown = false, entry = null, target = null, timer = null, idle = null, queued = false;

    /** The slot lives in the sheet upright and beside the page on the phone's side. */
    const place = () => {
        const want = landscape() ? container : sheet;
        if (slot.el.parentElement !== want) want.appendChild(slot.el);
    };
    const cover = (snap) => {
        const px = shown ? coveredHeight(snap, { viewH: win.innerHeight || 0 }) : 0;
        if (Number(sheet.dataset.covered || 0) === px) return;
        sheet.dataset.covered = String(px);
        doc.dispatchEvent(new win.CustomEvent('phone-sheet', { detail: { bottom: px, right: 0 } }));
    };
    const moveTo = (snap, { instant = false } = {}) => {
        target = snap;
        win.clearTimeout(timer);
        timer = win.setTimeout(() => { target = null; }, 900);
        sheet.snapToPoint(snapIndex(snap), { behavior: instant || reduced() ? 'instant' : 'smooth' });
    };
    /** Bring the sheet in at `snap`: the element settles on the snap marked `initial` each time it is laid out afresh. */
    const enter = (snap) => {
        entry = entrySnap(snap); target = null;
        for (const el of sheet.querySelectorAll('[slot="snap"]')) el.classList.toggle('initial', el.classList.contains(`info-snap-${entry}`));
        sheet.hidden = true;
        void sheet.offsetHeight;
        sheet.hidden = false;
    };
    const sync = () => {
        queued = false;
        place();
        const view = slot.view, show = !landscape() && sheetShows(view, { hasLine: slot.hasLine });
        sheet.toggleAttribute('swipe-to-dismiss', dismissable({ onMap: onMap() }));
        if (!show) {
            if (shown) { shown = false; entry = null; target = null; sheet.hidden = true; back.hidden = true; delete sheet.dataset.snap; }
            cover(null);
            return;
        }
        const snap = view.snap;
        sheet.dataset.snap = snap;
        back.hidden = snap !== 'full';
        if (!shown) { shown = true; enter(snap); }
        // Still on its way in: it comes in at the height asked for now.
        else if (entry) { if (entrySnap(snap) !== entry) enter(snap); }
        else if (target !== snap && snapNear(sheet.scrollTop, heights()) !== snap) moveTo(snap);
        cover(snap);
    };
    /** Several changes in one turn (Info emptied, then filled) are one move of the sheet. */
    const soon = () => { if (queued) return; queued = true; win.requestAnimationFrame(sync); };

    /** The sheet came to rest, or passed a snap point: the slot hears where a pull left it. Off the bottom (off the map) Info goes away. */
    const settle = () => {
        if (!shown || queued) return;
        const at = snapNear(sheet.scrollTop, heights()), want = slot.view.snap;
        if (entry) {
            if (at !== entry) return; // not in yet
            entry = null;
            if (at !== want) moveTo(want, { instant: true });
            return;
        }
        if (target) { if (at === target) { target = null; win.clearTimeout(timer); } return; }
        if (!at) {
            if (sheet.hasAttribute('swipe-to-dismiss') && slot.dismiss()) onDismiss?.();
            else moveTo(want);
            return;
        }
        if (at !== want) slot.setSnap(at);
    };
    sheet.addEventListener('snap-position-change', (e) => { if (e.target === sheet) settle(); });
    sheet.addEventListener('scroll', () => { win.clearTimeout(idle); idle = win.setTimeout(settle, 140); }, { passive: true });
    slot.onChange(soon);
    win.addEventListener('resize', soon);
    win.addEventListener('orientationchange', soon);
    sync();
    return sheet;
}
