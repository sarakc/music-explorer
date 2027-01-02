// A playlist's tracks in the order Sara gives them: where a dragged row lands, and ⌥↑ ⌥↓. For a playlist's table
// (playlists-view.js) and the gig panel's (gig-panel.js); both save through unified-playlists.js.
import { reorderIds } from './unified-playlists.js';

const MARKS = ['is-drop-before', 'is-drop-after'];
export const clearLine = (root) => root.querySelectorAll(MARKS.map((c) => `.${c}`).join()).forEach((el) => el.classList.remove(...MARKS));
/** The thin line above or below `row`, the only one in `root`. */
export function showLine(root, row, after) {
    clearLine(root);
    row.classList.add(MARKS[after ? 1 : 0]);
}

/** Is the pointer on the row's lower half? */
export function onLowerHalf(row, y) {
    const box = row.getBoundingClientRect();
    return y > box.top + box.height / 2;
}

/**
 * Where `moved` land when dropped above or below `overId` in `order`: { beforeId }, null for last; or null where
 * nothing would change.
 */
export function trackLanding(order, moved, overId, after) {
    const ids = (order || []).map(String), at = ids.indexOf(String(overId));
    if (at < 0) return null;
    const beforeId = ids[at + (after ? 1 : 0)] ?? null;
    return reorderIds(ids, moved, beforeId).every((id, i) => id === ids[i]) ? null : { beforeId };
}

/** ⌥↑ is 'up', ⌥↓ is 'down', any other key ''. */
export const stepOf = (e) => (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && { ArrowUp: 'up', ArrowDown: 'down' }[e.key]) || '';

/** Steps one after another, each from what the one before it saved. A held key waits for the save, so none pile up. */
export class Steps {
    constructor() { this.waiting = 0; this.turn = Promise.resolve(); }

    add(run, { held = false } = {}) {
        if (held && this.waiting) return Promise.resolve(null);
        this.waiting += 1;
        const go = async () => { try { return await run(); } finally { this.waiting -= 1; } };
        return (this.turn = this.turn.then(go, go));
    }
}
