// Discover's outside music as Connections in Info lists it.
import { itemColour } from '../kind-glyph.js';

/** The owned atlas node nearest an outside node: the first of its `near` that isn't a tag, else the closest by position. */
function nearestOwned(atlas, n, x, y) {
    for (const id of n.near || []) { const o = atlas.byId.get(id); if (o && o.type !== 'tag') return o; }
    let best = null, bestD = Infinity;
    for (const o of atlas.nodes || []) {
        if (o.type === 'tag') continue;
        const d = (o.x - x) ** 2 + (o.y - y) ** 2;
        if (d < bestD) { best = o; bestD = d; }
    }
    return best;
}

/**
 * Discover's music you don't own, for Connections: the live layer's ring nodes, closest first, where the
 * layer settled them, in the colour of the owned node nearest each (as the graph's outlines).
 * Only when Info shows the Discover graph's own focus; otherwise []. Releases join Albums.
 */
export function outsideNear(view, entityId) {
    const layer = view?.layer, atlas = view?.atlas;
    if (!view?.discover || !layer || !atlas?.byId || !entityId || view.focus?.id !== entityId) return [];
    return [...(layer.placed?.() || layer.nodes || [])]
        .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
        .map((n) => {
            const x = Number.isFinite(n.px) ? n.px : n.x, y = Number.isFinite(n.py) ? n.py : n.y;
            const near = nearestOwned(atlas, n, x, y);
            return {
                id: n.id, type: n.type === 'release' ? 'album' : n.type, name: n.name, owned: false, x, y,
                score: n.score, reasons: n.reasons || [], colour: near ? itemColour(atlas, near.id) : null,
            };
        })
        .filter((n) => n.name)
        .slice(0, 24);
}
