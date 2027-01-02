// The order the Tracks table shows its rows in, for the table and whatever plays or lists "in table
// order": release order, or the headings' sort with its ties in release order.
import { normalizeSort, sortComparator } from '../collection-columns.js';
import { keptForRows } from '../kept-for-rows.js';
import { releaseOrder } from '../release-order.js';
import { COLUMN_BY_KEY } from './columns.js';

// Worked out again only when the rows or the sort change (every column compares the rows' own fields).
const keptReleases = keptForRows((rows) => releaseOrder(rows));
const keptOrder = keptForRows((rows, sorts) => [...keptReleases(rows)].sort(sortComparator(JSON.parse(sorts), COLUMN_BY_KEY)));

/** A copy of `tracks` in the table's order under `sorts`. */
export function tableOrder(tracks, sorts) {
    const list = normalizeSort(sorts), rows = tracks || [];
    return (list.length ? keptOrder(rows, JSON.stringify(list)) : keptReleases(rows)).slice();
}
