// A track table's sort from the sort symbol, on a phone, where the headings are hidden: the same
// columns and the same saved sort as the headings (docs/guide/navigation-and-phone.md).
import { firstSortDir, nextSort, normalizeSort } from '../collection-columns.js';
import { mountSortMenu } from '../sort-menu.js';
import { COLUMN_BY_KEY } from './columns.js';

const BY_BPM = [{ key: 'bpm', dir: 'asc' }];
const item = (c) => ({ value: c.key, label: c.label, first: firstSortDir(c.key) });

/** The menu's `{ items, value, dir }` for `sorts`. `own`: the word for the list's own order; without one (a whole gig) that order is by BPM. */
export function trackSortState(columns, sorts, own) {
    const [first] = normalizeSort(sorts).length ? normalizeSort(sorts) : own ? [] : BY_BPM;
    const shown = columns.filter((c) => c.sortable !== false);
    // Sorted by a column that is hidden here: it is still the sort, so it is still named.
    const hidden = first && !shown.some((c) => c.key === first.key) ? COLUMN_BY_KEY.get(first.key) : null;
    const items = [...(own ? [{ value: '', label: own }] : []), ...shown.map(item), ...(hidden ? [item(hidden)] : [])];
    return { items, value: first?.key ?? '', dir: first?.dir ?? null };
}

/** The symbol in `host` for Tracks, or for the open playlist's table (`playlist`). Returns `{ sync, close }`. */
export function mountTrackSort(app, host, { playlist = false, own }) {
    const saved = () => normalizeSort(playlist ? app._playlistSort : app._tableSort);
    const state = () => trackSortState(app._orderedColumns(), saved(), own);
    const menu = mountSortMenu(host, { ...state(), onPick: (key) => {
        const now = saved();
        app._sortTable(key ? nextSort(now.length || own ? now : BY_BPM, key) : [], { playlist, top: true });
    } });
    return { close: menu.close, sync: () => menu.update(state()) };
}
