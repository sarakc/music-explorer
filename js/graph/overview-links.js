// The faint lines of the whole map (docs/guide/map-and-discover.md, Lines): a bounded few, worked out
// once per map, scope and choice of connections, never while it moves. Pure.
import { ATLAS } from './atlas-config.js';

/**
 * The lines among the marks `drawn(node)` lets through: up to `webPerNode` of each one's strongest
 * neighbours among the `webNodes` heaviest that aren't albums, and `recorded` (rows of [id, id, group]
 * as AtlasData.recordedLinks: each artist's strongest collaborator and label mate). `layers` are the
 * connections switched on. `{ a, b, group }`: atlas indices and an index into WEB_GROUPS, each pair once.
 */
export const WEB_GROUPS = Object.freeze(['alike', 'made', 'label']);

export function overviewLinks(atlas, { drawn = () => true, recorded = [], layers = null } = {}) {
    const a = [], b = [], group = [], seen = new Set(), n = atlas.nodes.length;
    const on = (g) => !layers || layers.includes(g);
    const add = (i, j, g) => {
        const key = i < j ? i * n + j : j * n + i;
        if (i === j || seen.has(key)) return;
        seen.add(key);
        a.push(i); b.push(j); group.push(g);
    };
    for (const [from, to, name] of recorded) {
        const g = WEB_GROUPS.indexOf(name);
        if (g < 0 || !on(name)) continue;
        const p = atlas.byId.get(from), q = atlas.byId.get(to);
        if (p && q && drawn(p) && drawn(q)) add(p.i, q.i, g);
    }
    if (on('alike')) {
        const heavy = atlas.nodes.filter((x) => x.type !== 'album' && drawn(x)).sort((x, y) => (y.weight || 0) - (x.weight || 0) || x.i - y.i).slice(0, ATLAS.webNodes);
        const among = new Set(heavy.map((x) => x.i));
        for (const { i } of heavy) {
            const near = (atlas.linksAll?.get(i) || []).filter(([j]) => among.has(j) && j !== i).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
            for (const [j] of near.slice(0, ATLAS.webPerNode)) add(i, j, 0);
        }
    }
    return { a: Int32Array.from(a), b: Int32Array.from(b), group: Uint8Array.from(group) };
}
