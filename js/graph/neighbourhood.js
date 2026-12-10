// The selection's neighbourhood: the selected node and the rings it shows at the current
// − / + depth, as the map draws them, and the tracks they hold. It is live: it moves with the
// selection. The Go list puts matches in it first ("Near BOYLAN"), and the selection bar's
// Shuffle around this plays it. Pure.
import { ATLAS } from './atlas-config.js';
import { ringOf } from './atlas-settle.js';
import { hostFor } from './atlas-data.js';
import { shows } from './atlas-options.js';
import { subgraphNodes, subgraphTracks } from './subgraph.js';

/** The ids a focus links to: the server's, and the neighbours marked linked. */
export function linkedIdsOf(payload) {
    return new Set([...(payload?.linkedIds || []), ...(payload?.neighbours || []).filter((n) => n.linked).map((n) => n.id)]);
}

/**
 * A selection's rings at ring depth `depth` (an index into ATLAS.selectDepth): its neighbours
 * (an album's or track's links first), then their strongest links, as the map draws them.
 */
export function selectionRing({ atlas, focus, payload, linkedIds = linkedIdsOf(payload), depth, at = null }) {
    const own = atlas.byId.get(focus.id)?.i ?? null, idx = (id) => atlas.byId.get(id)?.i;
    const ids = [...((focus.type === 'album' || focus.type === 'track') ? linkedIds : []), ...(payload?.neighbours || []).map((n) => n.id)];
    const first = [...new Set(ids.map(idx).filter((i) => i != null && i !== own))];
    return ringOf({ focusIndex: own, at, first, adjacency: atlas.adjacency, links: atlas.linksAll, depth: ATLAS.selectDepth[depth] || ATLAS.selectDepth[0] });
}

/**
 * The neighbourhood of the focus in `payload`: its name, the ids of the nodes it shows (the
 * selection, what holds it, and the rings Show (`show`) draws at `depth`) and the tracks
 * they hold (subgraph.js), in `tracks` order. `within` (a Set of track ids) and `playable`
 * narrow the tracks. Returns { name, nodeIds: Set, tracks }.
 */
export function neighbourhoodOf({ atlas, payload, depth, show = null, tracks = [], within = null, playable = () => true }) {
    const f = payload?.focus;
    if (!atlas || !f?.id) return { name: '', nodeIds: new Set(), tracks: [] };
    const ring = selectionRing({ atlas, focus: f, payload, depth });
    const keep = new Set([f.id, hostFor(f, payload, atlas)].filter(Boolean));
    const nodes = subgraphNodes({ focus: f, ring: [...ring.set].map((i) => atlas.nodes[i]), shows: (type, id) => shows(show, type, id, keep) });
    const nodeIds = new Set([...keep, ...nodes.map((n) => n.id)]);
    return { name: f.name || '', nodeIds, tracks: subgraphTracks({ nodes, focusId: f.id, tracks, within, playable }) };
}
