// A gig's tables show a track's playlists as a row of dots, one per playlist of the gig in
// the list's order: filled when the track is in it. A click toggles that membership
// (docs/guide/gigs-and-playlists.md). Pure: the view wires the clicks.
import { escapeHtml as esc } from './html.js';

const str = (value) => String(value);
const DOT_PX = 14;
const PAD_PX = 26;

/** The gig's playlists that take tracks, as the dots' columns: `[{ id, name }]`. */
export const dotLanes = (gig) => (Array.isArray(gig?.playlists) ? gig.playlists : [])
    .filter((lane) => lane && !lane.isBpmRoll && lane.id != null)
    .map((lane) => ({ id: str(lane.id), name: lane.name || 'Untitled playlist' }));

/** Track id → the set of playlist ids holding it, over the gig's playlists that take tracks. */
export function dotMembership(gig) {
    const held = new Map();
    for (const lane of Array.isArray(gig?.playlists) ? gig.playlists : []) {
        if (!lane || lane.isBpmRoll || lane.id == null) continue;
        for (const id of lane.trackIds || []) {
            const key = str(id);
            if (!held.has(key)) held.set(key, new Set());
            held.get(key).add(str(lane.id));
        }
    }
    return held;
}

/** One row's dots. `interactive` false draws marks that take no click (a phone, a read-only gig). */
export function dotsCellHtml(trackId, lanes, held, { interactive = true } = {}) {
    const has = held instanceof Set ? held : new Set(held || []);
    const dots = (lanes || []).map((lane) => {
        const on = has.has(str(lane.id));
        const cls = `pl-dot${on ? ' is-on' : ''}`;
        return interactive
            ? `<button type="button" class="${cls}" data-dot="${esc(lane.id)}" aria-pressed="${on}" aria-label="${esc(lane.name)}"></button>`
            : `<span class="${cls}" data-dot="${esc(lane.id)}" title="${esc(lane.name)}"></span>`;
    }).join('');
    return `<td class="col-dots"><span class="pl-dots" data-dots-track="${esc(trackId)}">${dots}</span></td>`;
}

/** The dots as a table column. `dots` is `{ lanes, held: Map, interactive }`. */
export function dotsColumn(dots) {
    const lanes = dots?.lanes || [];
    return {
        key: '__dots', label: 'Playlists', width: lanes.length * DOT_PX + PAD_PX, sortable: false,
        cell: (track) => dotsCellHtml(track.id, lanes, dots?.held?.get(str(track.id)), { interactive: dots?.interactive !== false }),
        compare: () => 0,
    };
}

/** The table's data columns with the dots where the Playlists column sits; after Title when it is hidden. */
export function withDotsColumn(columns, dots) {
    const column = dotsColumn(dots);
    const list = columns || [];
    if (list.some((c) => c.key === 'gigs')) return list.map((c) => (c.key === 'gigs' ? column : c));
    const at = list.findIndex((c) => c.key === 'title');
    return at < 0 ? [...list, column] : [...list.slice(0, at + 1), column, ...list.slice(at + 1)];
}

/**
 * What a click on a track's dot does: add to or take out of that playlist, for the whole
 * selection when the clicked row is in it. `on` is where the clicked track ends up.
 */
export function dotToggle({ trackId, laneId, held, selected = [] }) {
    const id = str(trackId);
    const chosen = (selected || []).map(str);
    const ids = chosen.includes(id) ? chosen : [id];
    const on = !(held?.get(id)?.has(str(laneId)));
    return { ids, laneId: str(laneId), on };
}

/** CSS that marks one playlist's dots (while the pointer is on its row in the list). */
export const litDotsCss = (laneId) => (laneId == null || laneId === '' ? ''
    : `.pl-dot[data-dot="${String(laneId).replace(/["\\]/g, '\\$&')}"] { --dot-lit: 1; }`);
