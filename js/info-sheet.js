// Info on a phone (docs/guide/navigation-and-phone.md, Part 4). Off the map it is a sheet: the right-hand slot
// (right-slot.js) sits inside one <bottom-sheet> element (vendor/pure-web-bottom-sheet) beside the page. The slot
// says where the sheet stands (away, its line, a third, full) and the sheet says where a pull left it. On its side the
// phone keeps the slot outside the sheet, as a side panel, and its line is a small bar at the lower left.
//
// Over the map, held either way, it is a drawer at the right (`is-drawer`), closed at the slot's line and open above
// it, and nothing of it is left on the map while it is closed. ⓘ (info-button.js) or a swipe in from the right edge
// (graph/atlas-view.js) opens it; ×, a press beside it, a swipe to the right, Esc and Back close it.
//
// The pure rules come first; `installInfoSheet` is the DOM.
import { SNAPS } from './right-slot.js';
import { sideways } from './phone.js';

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

/** Does a finger's move across the drawer close it: to the right, well past its slip, and more across than along? */
export const swipesShut = (dx, dy) => dx > 64 && dx > Math.abs(dy) * 1.6;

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

/** The height the sheet stands at: its line or full. */
export const shownSnap = (snap) => (snap === 'third' ? 'full' : snap);

/** The snap point the sheet comes in at: the element settles on a marked snap, and full is reached from the third snap point, which stands at full. */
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
    sheet.setAttribute('swipe-to-dismiss', '');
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
    // Beside the open drawer the map is dimmed: a press there closes it, and never lands on the map.
    const scrim = doc.createElement('div');
    scrim.className = 'info-scrim';
    scrim.hidden = true;
    scrim.addEventListener('click', () => slot.collapse());
    container.appendChild(scrim);
    let from = null;
    slot.el.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        from = slot.el.classList.contains('is-drawer') && e.touches.length === 1 && !e.target.closest?.('input, textarea, select') ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    slot.el.addEventListener('touchend', (e) => {
        const t = e.changedTouches[0], was = from;
        from = null;
        if (was && t && swipesShut(t.clientX - was.x, t.clientY - was.y)) slot.collapse();
    }, { passive: true });

    const landscape = () => sideways({ win });
    const reduced = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    // The third snap point sits at full, so a pull rests on the line or full.
    const heights = () => {
        const full = Math.max(0, sheet.scrollHeight - sheet.clientHeight);
        return { line: LINE_PX, third: full, full };
    };
    /** Where the sheet stands now, as a height Info has. */
    const standing = () => shownSnap(snapNear(sheet.scrollTop, heights()));
    // `shown`: the sheet is on screen. `entry`: the snap point it is coming in at, until it has got there.
    // `target`: where a move of ours is taking it (the snap points it passes on the way are not the user's).
    let shown = false, entry = null, target = null, timer = null, idle = null, queued = false;

    /** The slot lives in the sheet upright off the map, and beside the page over the map (the drawer) or on the phone's side. */
    const place = (map) => {
        const want = map || landscape() ? container : sheet;
        if (slot.el.parentElement !== want) want.appendChild(slot.el);
        slot.el.classList.toggle('is-drawer', map);
    };
    /** The drawer came or went: the keys go to its ×, and the scrim is over the map upright (on its side the map stays live beside it). */
    let read = false;
    const drawer = (open) => {
        scrim.hidden = !open || landscape();
        if (open && !read && !slot.el.contains(doc.activeElement)) slot.el.querySelector('.rs-handle')?.focus({ preventScroll: true });
        read = open;
    };
    const cover = (snap) => {
        const px = shown ? coveredHeight(snap, { viewH: win.innerHeight || 0 }) : 0;
        if (Number(sheet.dataset.covered || 0) === px) return;
        sheet.dataset.covered = String(px);
        // The phone's tools row stands on what the sheet covers (graph.css, `--info-covered`).
        doc.documentElement.style.setProperty('--info-covered', `${px}px`);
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
        const map = onMap(), view = slot.view;
        place(map);
        drawer(map && !view.hidden && !view.collapsed && view.snap !== 'line');
        const show = !map && !landscape() && sheetShows(view, { hasLine: slot.hasLine });
        if (!show) {
            if (shown) { shown = false; entry = null; target = null; sheet.hidden = true; back.hidden = true; delete sheet.dataset.snap; }
            cover(null);
            return;
        }
        const snap = shownSnap(view.snap);
        sheet.dataset.snap = snap;
        back.hidden = snap !== 'full';
        if (!shown) { shown = true; enter(snap); }
        // Still on its way in: it comes in at the height asked for now.
        else if (entry) { if (entrySnap(snap) !== entry) enter(snap); }
        else if (target !== snap && standing() !== snap) moveTo(snap);
        cover(snap);
    };
    /** Several changes in one turn (Info emptied, then filled) are one move of the sheet. */
    const soon = () => { if (queued) return; queued = true; win.requestAnimationFrame(sync); };

    /** The sheet came to rest, or passed a snap point: the slot hears where a pull left it. Off the bottom (off the map) Info goes away. */
    const settle = () => {
        if (!shown || queued) return;
        const at = standing(), want = shownSnap(slot.view.snap);
        if (entry) {
            if (at !== shownSnap(entry)) return; // not in yet
            entry = null;
            if (at !== want) moveTo(want, { instant: true });
            return;
        }
        if (target) { if (at === target) { target = null; win.clearTimeout(timer); } return; }
        if (!at) {
            if (slot.dismiss()) onDismiss?.();
            else moveTo(want);
            return;
        }
        if (at !== want) slot.setSnap(at);
    };
    sheet.addEventListener('snap-position-change', (e) => { if (e.target === sheet) settle(); });
    sheet.addEventListener('scroll', () => { win.clearTimeout(idle); idle = win.setTimeout(settle, 140); }, { passive: true });
    slot.onChange(soon);
    // The map took or left the screen (graph/atlas-view.js): the drawer or the sheet.
    doc.addEventListener('map-shown', soon);
    win.addEventListener('resize', soon);
    win.addEventListener('orientationchange', soon);
    sync();
    return sheet;
}
