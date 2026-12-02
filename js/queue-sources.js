// What the queue draws from, as the queue panel offers it (docs/specs/2026-12-02-queue-design.md):
// the source menu's rows, narrow to wide from the playing track, and Clear all's choices. Pure.
import { entityId } from './credits-graph.js';
import { entityTracks } from './detail-panel.js';
import { labelOf } from './similarity/label-names.js';
import { CONTEXT_CAP } from './play-queue.js';

/** The whole collection's key: the Collection table's start with no filter, and the menu's Collection. */
export const WHOLE_KEY = 'collection';
/** The Collection table's start while ☆ is off and a filter is on, and the menu's Collection · filtered. */
export const FILTERED_KEY = 'collection:filtered';
export const FILTERED_LABEL = 'Collection · filtered';

/** Is the source anything other than the whole collection? (The queue button's dot.) */
export const isNarrowed = (context) => Boolean(context) && context.key !== WHOLE_KEY;

const trim = (v) => String(v ?? '').trim();
const albumKey = (t) => (trim(t?.artist) && trim(t?.album) ? entityId('album', `${trim(t.artist)}|${trim(t.album)}`) : null);

/** Does a row stand for the source in use? Same key and the same tracks' count (a context holds at most CONTEXT_CAP). */
export function rowInUse(row, context) {
    return Boolean(context) && row.key === context.key && Math.min(row.trackIds.length, CONTEXT_CAP) === context.trackIds.length;
}

function row(key, label, kind, contextKind, tracks, route = null) {
    return { key, label, kind, contextKind, route, trackIds: tracks.map((t) => String(t.id)) };
}

/**
 * Clear all's choices: "Collection · filtered" while ☆ or the Filter band is on (`filtered`, the
 * tracks the Collection view lists now), then "Collection" (`whole`). Both in the given order.
 */
export function baseRows({ whole = [], filtered = null, playable = () => true }) {
    const out = [];
    if (filtered) out.push(row(FILTERED_KEY, FILTERED_LABEL, '', 'collection', filtered.filter(playable), { view: 'collection' }));
    out.push(row(WHOLE_KEY, 'Collection', '', 'collection', whole.filter(playable), { view: 'collection' }));
    return out;
}

/**
 * The source menu, built from the playing `track`: its album, artist and label, Around it (`around`,
 * the tracks Shuffle around this would play with its artist selected; null until known), then
 * Clear all's choices. `whole` is the collection's tracks in library order; album, artist, label and
 * Around ignore the filter. A row that would hold only the playing track is left out. A source in
 * use that is none of these (`context`) leads the list while it is the one in use. Each row has
 * `inUse`; `base` marks Clear all's choices, which the menu sets apart.
 */
export function sourceMenuRows({ track, context = null, whole = [], filtered = null, around = null, playable = () => true }) {
    const usable = whole.filter(playable);
    const narrow = [];
    if (track) {
        const album = albumKey(track);
        if (album) narrow.push(row(`panel:${album}`, trim(track.album), 'Album', 'album', entityTracks(usable, 'album', trim(track.album)).filter((t) => albumKey(t) === album), { view: 'album', name: trim(track.album), artist: trim(track.artist) }));
        const artist = trim(track.artist);
        if (artist) narrow.push(row(`panel:${entityId('artist', artist)}`, artist, 'Artist', 'artist', entityTracks(usable, 'artist', artist), { view: 'artist', name: artist }));
        const label = labelOf(track.label);
        if (label) narrow.push(row(`panel:${entityId('label', label)}`, label, 'Label', 'label', entityTracks(usable, 'label', label), { view: 'label', name: label }));
        if (around) narrow.push(row(`queue:around:track:${track.id}`, `Around ${trim(track.title) || 'this track'}`, '', 'selection', around.filter(playable)));
    }
    const rows = [
        ...narrow.map((r) => ({ ...r, base: false })),
        ...baseRows({ whole, filtered, playable }).map((r) => ({ ...r, base: true })),
    ].map((r) => ({ ...r, inUse: rowInUse(r, context) }))
        .filter((r) => r.inUse || r.trackIds.length > 1);
    if (context && !rows.some((r) => r.inUse)) {
        rows.unshift({ key: context.key, label: context.label || 'List', kind: '', contextKind: context.kind, route: context.route || null, trackIds: context.trackIds, base: false, inUse: true, current: true });
    }
    return rows;
}

/** The context a row starts: { key, kind, label, route, trackIds }. */
export const rowContext = (r) => ({ key: r.key, kind: r.contextKind, label: r.label, route: r.route, trackIds: r.trackIds });

/** Clear all: what one press does. With no filter on it goes back to Collection; with one, it asks. */
export function clearAllChoice(bases) {
    return bases.length > 1 ? { ask: true, rows: bases } : { ask: false, row: bases[0] || null };
}
