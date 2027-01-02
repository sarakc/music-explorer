// The mirror: a Collection table and its map show the same place and the same selection. Under a
// subgraph the Tracks table lists its tracks (around-scope.js) and marks the centre's rows, or the
// look's while there is one, in its map colour; coming from the map its first marked row (a
// track's own, an artist's first track) is selected and in view. One selected row is the map's
// selection (its track); several light their track nodes, with no neighbours; keyboard focus
// crosses with the switch. Artists, Albums, Labels and Tags do the same with their tiles, each
// tile its own node (index-select.js). Pure.
import { subgraphTracks } from './graph/subgraph.js';
import { artistNodeIds } from './graph/atlas-lit.js';
import { entityId, leadArtistId } from './credits-graph.js';
import { buildEntityIndex } from './entity-index.js';

/** A node id's kind: `artist:~x` is an artist. */
export const nodeType = (id) => String(id || '').split(':')[0] || null;

/** The track ids (strings) a graph selection marks in the table: the node's own tracks, as its row would list them. */
export function markedTrackIds(focusId, tracks = []) {
    const type = nodeType(focusId);
    if (!focusId || !type) return new Set();
    return new Set(subgraphTracks({ nodes: [{ id: focusId, type }], focusId, tracks }).map((t) => String(t.id)));
}

/** The index of the first marked row in table order, or -1. */
export function firstMarked(ordered = [], marked = new Set()) {
    if (!marked.size) return -1;
    return ordered.findIndex((t) => marked.has(String(t?.id)));
}

/**
 * What the map opens with from the table (`v`): several selected rows light their tracks (and
 * the map has no subgraph); one selected row is the selection (its track, with its subgraph);
 * the focused row alone is a look at its track; else nothing new (the map keeps its own).
 */
export function graphFromTable({ selected = [], focusedId = null, nodeOf = (id) => `track:${id}` } = {}) {
    const ids = [...selected].map(String);
    if (ids.length > 1) return { focus: null, look: null, rows: ids };
    if (ids.length === 1) return { focus: nodeOf(ids[0]), look: null, rows: null };
    return { focus: null, look: focusedId != null ? nodeOf(String(focusedId)) : null, rows: null };
}

/**
 * A tile's node on the map (an index item: `{ type, name, artist? }`). An artist's credit that is
 * no node of the map's (`has`) is its first credited artist that is, as a track's artist is.
 */
export function itemNodeId(item, has = null) {
    if (!item?.type) return null;
    if (item.type === 'album') return entityId('album', `${item.artist || ''}|${item.name || ''}`);
    const own = entityId(item.type, item.name);
    if (item.type !== 'artist' || !has || !own || has(own)) return own;
    return leadArtistId(item.name, has) || own;
}

/**
 * The tile the map's selection comes back to (`id`), as an index into `shown` (a grid of `view`'s
 * items in order), or -1: its own tile, else the first tile its tracks give (a label's first
 * artist on Artists).
 */
export function firstTileFor(shown = [], id, { view, tracks = [], has = null } = {}) {
    if (!id || !shown.length) return -1;
    const own = shown.findIndex((it) => itemNodeId(it, has) === id);
    if (own >= 0) return own;
    const marked = markedTrackIds(id, tracks);
    if (!marked.size) return -1;
    const keys = new Set(buildEntityIndex(tracks.filter((t) => marked.has(String(t?.id))), view, tracks).map((it) => it.key));
    return shown.findIndex((it) => keys.has(it.key));
}

/** The atlas node ids several rows light: their tracks', or their artists' while Show hides tracks. */
export function rowNodeIds(trackIds = [], tracks = [], { tracksShown = true } = {}) {
    const want = new Set([...trackIds].map(String)), out = new Set();
    if (tracksShown) { for (const id of want) out.add(`track:${id}`); return out; }
    for (const t of tracks) if (want.has(String(t?.id))) for (const id of artistNodeIds(t.artist)) out.add(id);
    return out;
}

/**
 * The frame a map comes back on from the table, or null for its own: one still built behind the table
 * (`alive`) has its camera; one built again (Discover was in between) takes the frame it was left on
 * (`kept`: { focus, camera }), round the same centre only.
 */
export function frameBack(kept, { focus = null, alive = false } = {}) {
    return !alive && kept?.camera && (kept.focus || null) === (focus || null) ? kept.camera : null;
}
