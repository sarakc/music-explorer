// Track rows on a phone (docs/guide/navigation-and-phone.md). Touch becomes
// the desktop's own events, so the existing handlers do the work: a tap on a Collection row
// selects it, as a click does (or ⌘-clicks it while a selection is open), a double tap is the
// row's double-click (it plays; a tile walks), a long-press ⌘-clicks it to start a selection, and ⋯ (`[data-row-menu]`) opens the row's right-click menu. The rows of Artists,
// Albums, Labels and Tags (their tiles, index-select.js) take the same tap, double tap and
// long-press; theirs is open while more than one is selected. Installed once at boot on a phone
// (app.js).

export const LONG_PRESS_MS = 500;
export const MOVE_PX = 8;
export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_PX = 30;
const ROW = 'tr.library-table-row';
const TILE = '.index-grid .entity-tile[data-key]';
// Rows this layer drives: Collection's, which end in ⋯, and the index grids' selectable tiles.
// Rekordbox's workspace and the viewer's lists share the row class without ⋯ and keep their own clicks.
const trackRow = (el) => {
    const row = el?.closest?.(ROW);
    return row?.querySelector('[data-row-menu]') ? row : el?.closest?.(TILE) || null;
};
// What in a row keeps its own tap: links, buttons, fields, tokens, the cover. A tile is itself a
// link, and has nothing inside that keeps its own tap.
const INTERACTIVE = 'a, button, input, select, textarea, label, .cell-token, .cell-label-link, .cell-artist-link, .files-dot, img[data-art-open]';
const inner = (el, row) => {
    const hit = el?.closest?.(INTERACTIVE);
    return Boolean(hit) && hit !== row && !hit.matches?.(TILE);
};

/** What a tap does: select the row (its own click), toggle it in the selection, or pass to whatever was tapped.
 *  A ⌘, Ctrl or ⇧ click keeps its desktop meaning: a narrow desktop window lays out as a phone. */
export function tapAction({ inRow, interactive, selecting, synthetic = false, modified = false }) {
    if (synthetic || modified || !inRow || interactive) return 'pass';
    return selecting ? 'toggle' : 'select';
}

/**
 * Is a tap at `at` (ms) and point x, y the second of a double tap after `last` ({ at, x, y })? By
 * place, not row: the first tap's selection can move the rows under the finger.
 */
export function isDoubleTap(last, { at, x, y }, ms = DOUBLE_TAP_MS, px = DOUBLE_TAP_PX) {
    return Boolean(last && at - last.at >= 0 && at - last.at < ms && Math.hypot(x - last.x, y - last.y) <= px);
}

/** A press held without moving more than MOVE_PX. */
export function pressTracker() {
    let at = null, moved = false;
    return {
        down(x, y) { at = { x, y }; moved = false; },
        move(x, y) { if (at && Math.hypot(x - at.x, y - at.y) > MOVE_PX) moved = true; },
        up() { at = null; },
        still() { return Boolean(at) && !moved; },
    };
}

/** Where ⋯ opens its menu: its own centre. */
export const menuPoint = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

export function installPhoneRows({ doc = globalThis.document, win = globalThis } = {}) {
    const root = doc?.documentElement;
    if (!root || root.dataset.phoneRows) return;
    root.dataset.phoneRows = '1';
    const fire = (el, type, init = {}) => {
        const E = win.MouseEvent || win.Event;
        const ev = new E(type, { bubbles: true, cancelable: true, ...init });
        ev.phoneRows = true;
        el.dispatchEvent(ev);
    };
    // A selection is open while its bar shows (selected rows may be scrolled out of the DOM). The bar
    // starts at two rows, so the one row a long-press picked holds it open for the tap after it.
    let pressed = null;
    const selecting = (row) => {
        if (row?.matches?.(TILE)) return row.closest('.index-grid')?.dataset.selecting === '1';
        const table = row?.closest('.library-table-wrapper'), bar = table?.querySelector('[data-selection-bar]');
        if (!bar) return false;
        const open = !bar.hidden || (pressed === table && bar.dataset.count === '1');
        pressed = null;
        return open;
    };

    let swallow = false, lastTap = null;
    // Capture phase: the row's own click-to-select never sees a tap we turn into a toggle.
    doc.addEventListener('click', (e) => {
        if (e.phoneRows) return;
        if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
        const menu = e.target.closest?.('[data-row-menu]');
        if (menu) {
            e.preventDefault(); e.stopPropagation();
            const row = menu.closest('[data-track-id]');
            const p = menuPoint(menu.getBoundingClientRect());
            if (row) fire(row, 'contextmenu', { clientX: p.x, clientY: p.y, button: 2 });
            return;
        }
        const row = trackRow(e.target);
        // The second tap of a double tap: the first tap's row's double-click, and nothing else.
        const plain = row && !inner(e.target, row) && !(e.metaKey || e.ctrlKey || e.shiftKey);
        const tap = { at: e.timeStamp || Date.now(), x: e.clientX, y: e.clientY };
        if (plain && isDoubleTap(lastTap, tap)) {
            const first = lastTap.row?.isConnected ? lastTap.row : row;
            lastTap = null;
            e.preventDefault(); e.stopPropagation();
            fire(first.querySelector('td, .entity-tile-art') || first, 'dblclick');
            return;
        }
        lastTap = plain ? { ...tap, row } : null;
        const act = tapAction({
            inRow: Boolean(row), interactive: Boolean(row) && inner(e.target, row), selecting: selecting(row),
            modified: e.metaKey || e.ctrlKey || e.shiftKey,
        });
        if (act === 'pass' || act === 'select') return;
        e.preventDefault(); e.stopPropagation();
        fire(e.target, 'click', { metaKey: true });
    }, true);

    // A long-press starts (or adds to) a selection. A press that moves is a scroll.
    const press = pressTracker();
    let timer = null, touch = false;
    doc.addEventListener('pointerdown', (e) => {
        swallow = false;
        touch = e.pointerType !== 'mouse';
        if (!touch) return;
        const row = trackRow(e.target);
        if (!row || inner(e.target, row)) return;
        press.down(e.clientX, e.clientY);
        const target = e.target;
        win.clearTimeout(timer);
        timer = win.setTimeout(() => {
            if (!press.still()) return;
            press.up();
            swallow = true; // the click that ends this press is not a tap
            fire(target, 'click', { metaKey: true });
            pressed = row.closest('.library-table-wrapper');
        }, LONG_PRESS_MS);
    });
    doc.addEventListener('pointermove', (e) => press.move(e.clientX, e.clientY), { passive: true });
    const end = () => { win.clearTimeout(timer); press.up(); };
    doc.addEventListener('pointerup', end);
    doc.addEventListener('pointercancel', end);
    // The browser's own double-click on a row is the one fired above, never a second.
    doc.addEventListener('dblclick', (e) => {
        if (!e.phoneRows && trackRow(e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    // Android opens a native menu on a long-press: on a row, the long-press is ours.
    doc.addEventListener('contextmenu', (e) => {
        if (!e.phoneRows && touch && trackRow(e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
}
