// Atlas data: GET /api/atlas (cached by layout run for the session), the focus
// payload per id, the Favorites home, the building state, placing a focus
// that is not on the atlas yet, and the quarter turn an upright phone's map has. No DOM.
import { extentOf } from './atlas-geometry.js';
import { ATLAS } from './atlas-config.js';
import { rimOf } from './atlas-look.js';
import { albumArtistId } from '../credits-graph.js';
import { mapTurned } from '../phone.js';

/** An upright phone's map is the atlas a quarter turn clockwise: a spot (x, y) sits at (−y, x). `back` undoes it. */
export const turnSpot = (x, y, back = false) => (back ? [y, 0 - x] : [0 - y, x]);

/** A camera's centre through the same turn; its zoom is its own. */
export function turnCamera(cam, back = false) {
    const [cx, cy] = turnSpot(cam.cx, cam.cy, back);
    return { ...cam, cx, cy };
}

/**
 * An atlas in the frame asked for (`turned`: an upright phone's): every node's spot and every
 * step layout through turnSpot, with its extent and rim. In place, since the session shares one
 * atlas: everything placed from its spots afterwards (a focus not on it yet, Discover's outside
 * nodes, Near's small map) is in the same frame. An atlas already there is left alone.
 */
export function turnAtlas(atlas, turned) {
    if (!atlas || Boolean(atlas.turned) === Boolean(turned)) return atlas;
    const back = !turned;
    for (const n of atlas.nodes) [n.x, n.y] = turnSpot(n.x, n.y, back);
    for (const flat of atlas.steps?.layouts || []) {
        for (let i = 0; i < flat.length; i += 2) {
            const x = flat[i], y = flat[i + 1];
            if (back) { flat[i] = y; flat[i + 1] = 0 - x; } else { flat[i] = 0 - y; flat[i + 1] = x; }
        }
    }
    atlas.extent = extentOf(atlas.nodes);
    atlas.rim = rimOf(atlas.nodes, atlas.extent);
    atlas.turned = Boolean(turned);
    return atlas;
}

const defaultFetch = async (url, init) => {
    const res = await fetch(url, init);
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; err.body = await res.json().catch(() => null); throw err; }
    return res.json();
};

/**
 * Columns → node objects (with their main subgenre and its share),
 * links as index triples (up to 8 per node) and `adjacency` over them, an id lookup, and
 * the subgenres' hues. `linksAll` is every link known by node, crossLinks too (up to 24 per
 * node): the lines among a selection's shown nodes and the hovered node's. An atlas from
 * before colour has no subgenre columns: every node is grey. `scale` is the run's score
 * scale (`shownScore`), 1 on an atlas from before it. `turned`: decoded for an upright phone (turnAtlas).
 */
export function decodeAtlas(payload, { turned = false } = {}) {
    const c = payload?.nodes || {};
    const nodes = (c.id || []).map((id, i) => ({
        i, id, type: c.type[i], name: c.name[i], x: c.x[i], y: c.y[i], weight: c.weight[i],
        subgenre: c.subgenre?.[i] ?? null, share: c.share?.[i] ?? null,
    }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const links = (payload?.links || []).filter(([a, b]) => nodes[a] && nodes[b]);
    const crossLinks = (payload?.crossLinks || []).filter(([a, b]) => nodes[a] && nodes[b]);
    const adjacency = adjacencyOf(links);
    const linksAll = new Map([...adjacency].map(([i, list]) => [i, [...list]]));
    addBoth(linksAll, crossLinks);
    const subgenres = new Map((payload?.subgenres || []).filter((s) => s?.name).map((s) => [s.name, { hue: s.hue, r: s.r, tracks: s.tracks }]));
    const scale = Number(payload?.scale) > 0 ? Math.min(1, Number(payload.scale)) : 1;
    const extent = extentOf(nodes);
    return turnAtlas({ layoutRun: payload?.layoutRun ?? null, scale, nodes, links, crossLinks, byId, adjacency, linksAll, subgenres, extent,
        steps: decodeSteps(payload?.steps, nodes.length), rim: rimOf(nodes, extent), turned: false }, turned);
}

/**
 * The atlas the tuner's preview shows: `saved`'s nodes at the result's spots (`x`, `y` by node
 * index), its links and crossLinks ([a, b, score] triples as flat Float64Arrays), and the step
 * layouts that came out clean (`layouts`, shallowest first: + stops at the last of them). Colour,
 * names and step order stay the saved atlas's. `tuned` holds each node's ranked list for the
 * selection's neighbours ({ k, top, topScore, topCount }) and `saved` the atlas it came from.
 * `scale`, when given, is the preview's score scale (a changed score scale setting).
 */
export function previewAtlas(saved, { x, y, links, crossLinks, layouts, k, top, topScore, topCount, scale }) {
    const nodes = saved.nodes.map((n) => ({ ...n, x: x[n.i], y: y[n.i] }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const triples = (f) => { const out = []; for (let i = 0; i < f.length; i += 3) out.push([f[i], f[i + 1], f[i + 2]]); return out; };
    const linkList = triples(links), crossList = triples(crossLinks);
    const adjacency = adjacencyOf(linkList), linksAll = adjacencyOf(linkList);
    addBoth(linksAll, crossList);
    const extent = extentOf(nodes);
    const steps = { refK: saved.steps.refK, counts: saved.steps.counts.slice(0, Math.max(1, layouts.length)), rank: saved.steps.rank, layouts: layouts.length ? layouts : saved.steps.layouts.slice(0, 1) };
    return { ...saved, ...(scale > 0 ? { scale: Math.min(1, scale) } : {}), nodes, byId, links: linkList, crossLinks: crossList, adjacency, linksAll, extent, rim: rimOf(nodes, extent), steps,
        tuned: { k, top, topScore, topCount }, saved };
}

/** Do two atlases hold the same nodes, in any order? */
export const sameNodes = (a, b) => a.nodes.length === b.nodes.length && b.nodes.every((n) => a.byId.has(n.id));

/**
 * A render (GET /api/atlas?tuning=, decoded) as the tuner shows it: a preview atlas over `saved`
 * (previewAtlas), each node at the render's spot (the saved one when the render lacks it), the
 * render's links and crossLinks, and its own step layouts and order. `tuned` is each node's
 * strongest 8 among them, for the selection's rings. `own`: over the render's own nodes instead
 * (a stale render whose nodes differ from the saved map's), each in the saved map's colour where
 * the saved map has it, so the map opens it as a new map.
 */
export function renderAtlas(saved, render, { own = false } = {}) {
    if (own) saved = ownFrame(saved, render);
    const n = saved.nodes.length, toSaved = render.nodes.map((m) => saved.byId.get(m.id)?.i ?? -1);
    const x = Float64Array.from(saved.nodes, (s) => s.x), y = Float64Array.from(saved.nodes, (s) => s.y);
    render.nodes.forEach((m, j) => { const i = toSaved[j]; if (i >= 0) { x[i] = m.x; y[i] = m.y; } });
    const flat = (list) => {
        const out = [];
        for (const [a, b, s] of list) if (toSaved[a] >= 0 && toSaved[b] >= 0) out.push(toSaved[a], toSaved[b], s);
        return Float64Array.from(out);
    };
    const links = flat(render.links), crossLinks = flat(render.crossLinks || []);
    const k = 8, top = new Int32Array(n * k).fill(-1), topScore = new Float32Array(n * k), topCount = new Uint8Array(n);
    const lists = new Map();
    for (const f of [links, crossLinks]) for (let q = 0; q < f.length; q += 3) for (const [a, b] of [[f[q], f[q + 1]], [f[q + 1], f[q]]]) (lists.get(a) || lists.set(a, []).get(a)).push([b, f[q + 2]]);
    for (const [i, list] of lists) {
        list.sort((p, q) => q[1] - p[1]);
        list.slice(0, k).forEach(([j, s], r) => { top[i * k + r] = j; topScore[i * k + r] = s; });
        topCount[i] = Math.min(k, list.length);
    }
    const steps = render.steps, layouts = (steps?.layouts || []).map((l) => {
        const out = new Float32Array(2 * n).fill(NaN);
        toSaved.forEach((i, j) => { if (i >= 0) { out[2 * i] = l[2 * j]; out[2 * i + 1] = l[2 * j + 1]; } });
        return out;
    });
    const atlas = previewAtlas(saved, { x, y, links, crossLinks, layouts, k, top, topScore, topCount });
    if (steps) {
        const rank = new Int32Array(n).fill(n);
        toSaved.forEach((i, j) => { if (i >= 0) rank[i] = steps.rank[j]; });
        atlas.steps = { refK: steps.refK, counts: [...steps.counts], rank, layouts };
    }
    return atlas;
}

/** The render's nodes in the saved map's colour where it has them, as the atlas a render over its own nodes stands on. */
function ownFrame(saved, render) {
    const nodes = render.nodes.map((m) => { const s = saved.byId.get(m.id); return s ? { ...m, subgenre: s.subgenre, share: s.share } : { ...m }; });
    // A render without step layouts: one step, every node at its spot.
    const steps = render.steps || { refK: 1, counts: [nodes.length], rank: Int32Array.from(nodes, (_, i) => i), layouts: [Float32Array.from(nodes.flatMap((n) => [n.x, n.y]))] };
    return { ...render, layoutRun: saved.layoutRun, scale: saved.scale, nodes, byId: new Map(nodes.map((n) => [n.id, n])), subgenres: new Map([...render.subgenres, ...saved.subgenres]), steps };
}

const addBoth = (map, list) => { for (const [a, b, s] of list) for (const [x, y] of [[a, b], [b, a]]) (map.get(x) || map.set(x, []).get(x)).push([y, s]); };
const adjacencyOf = (list) => { const map = new Map(); addBoth(map, list); return map; };

/**
 * What the tuner's worker needs of an atlas: ids, spots, weights and kinds by node index, its
 * links and crossLinks, the step layouts, and the slack two nodes may share (atlas-draw.js).
 */
export function atlasForTuner(atlas, slack) {
    return {
        ids: atlas.nodes.map((n) => n.id), type: atlas.nodes.map((n) => n.type),
        x: Float64Array.from(atlas.nodes, (n) => n.x), y: Float64Array.from(atlas.nodes, (n) => n.y), weight: Float64Array.from(atlas.nodes, (n) => n.weight || 0),
        links: atlas.links, crossLinks: atlas.crossLinks || [], steps: { refK: atlas.steps.refK, counts: atlas.steps.counts, layouts: atlas.steps.layouts }, slack,
    };
}

/**
 * The + and − step layouts: `rank[i]` a node's place in step order (N for none), and
 * `layouts[k]` every node's spot at step k as [x, y] pairs by node index, NaN outside the step.
 * Null when the payload has none.
 */
function decodeSteps(steps, n) {
    if (!steps || !Array.isArray(steps.order) || !Array.isArray(steps.counts) || !Array.isArray(steps.xy)) return null;
    const rank = new Int32Array(n).fill(n);
    steps.order.forEach((i, k) => { if (i >= 0 && i < n) rank[i] = k; });
    const layouts = steps.counts.map((count, k) => {
        const out = new Float32Array(2 * n).fill(NaN), flat = steps.xy[k] || [];
        for (let j = 0; j < count; j++) {
            const i = steps.order[j];
            if (!(i >= 0 && i < n)) continue;
            out[2 * i] = flat[2 * j]; out[2 * i + 1] = flat[2 * j + 1];
        }
        return out;
    });
    return { refK: Number(steps.refK) || 1, counts: [...steps.counts], rank, layouts };
}

/**
 * Where a focus sits: its atlas position; for a track or album, its artist's;
 * else (added since the last full run) the mean of its neighbours' positions,
 * marked `unplaced`. Null when none of them is on the atlas either.
 */
export function focusPosition(atlas, focus, { neighbours = [], parent = null } = {}) {
    const own = atlas.byId.get(focus?.id);
    if (own) return { x: own.x, y: own.y, unplaced: false, node: own };
    const host = parent && atlas.byId.get(parent);
    if (host) return { x: host.x, y: host.y, unplaced: false, host };
    const placed = neighbours.map((n) => atlas.byId.get(n.id)).filter(Boolean);
    if (!placed.length) return null;
    return { x: placed.reduce((s, n) => s + n.x, 0) / placed.length, y: placed.reduce((s, n) => s + n.y, 0) / placed.length, unplaced: focus?.type !== 'track' && focus?.type !== 'album' };
}

/** An album or track focus hangs off its artist (the server's `parent`, else read from the album id). */
export function hostFor(focus, payload, atlas = null) {
    if (payload?.parent) return payload.parent;
    if (focus?.type === 'album') return albumArtistId(focus.id, (id) => Boolean(atlas?.byId?.has(id)));
    return null;
}

export const buildingText = (pct) => (Number.isFinite(pct) ? `Building the map — ${pct}%` : 'Building the map');
const pctOf = (progress) => (progress?.total ? Math.min(99, Math.round((progress.done / progress.total) * 100)) : null);

let sessionAtlas = null; // { layoutRun, atlas } shared by every visit this session

export class AtlasData {
    constructor({ fetchJson = defaultFetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), pollMs = ATLAS.pollMs, turned = mapTurned } = {}) {
        Object.assign(this, { fetchJson, wait, pollMs, turned, generation: 0, focusCache: new Map() });
    }

    /** The session's atlas, in the frame the screen has now (turned on an upright phone). */
    get atlas() { return sessionAtlas ? turnAtlas(sessionAtlas.atlas, this.turned()) : null; }

    /**
     * The atlas, polling every 2 s while the engine builds (`onBuilding(pct)`).
     * Resolves { atlas } or { failed, error }; null when cancelled.
     */
    async load({ onBuilding = () => {}, isAlive = () => true } = {}) {
        const generation = ++this.generation;
        const alive = () => generation === this.generation && isAlive();
        for (;;) {
            const payload = await this.fetchJson('/api/atlas');
            if (!alive()) return null;
            if (payload.building) {
                onBuilding(pctOf(payload.progress));
                await this.wait(this.pollMs);
                if (!alive()) return null;
                continue;
            }
            if (payload.failed || payload.layoutRun == null) return { failed: true, error: payload.error || '' };
            if (sessionAtlas?.layoutRun !== payload.layoutRun) {
                sessionAtlas = { layoutRun: payload.layoutRun, atlas: decodeAtlas(payload, { turned: this.turned() }) };
                this.focusCache.clear();
            }
            return { atlas: this.atlas };
        }
    }

    /**
     * The focus payload ({ focus, neighbours, satellites, linkedIds, parent }), cached per id.
     * In Discover mode it also has `outside`, `discogs` and `sources`, and is never cached:
     * it changes as Discogs data arrives.
     */
    async focus(id, { isAlive = () => true, mode = 'collection', ref = null, name = null } = {}) {
        const discover = mode === 'discover';
        if (!discover && this.focusCache.has(id)) return this.focusCache.get(id);
        // An artist or label you don't own: its Discogs ref, and its name for the first visit.
        const extra = discover ? `${ref ? `&ref=${encodeURIComponent(ref)}` : ''}${name ? `&name=${encodeURIComponent(name)}` : ''}` : '';
        for (;;) {
            const payload = await this.fetchJson(`/api/atlas/focus?id=${encodeURIComponent(id)}&mode=${discover ? 'discover' : 'collection'}${extra}`);
            if (!isAlive()) return null;
            if (payload.building) { await this.wait(this.pollMs); if (!isAlive()) return null; continue; }
            if (discover) return payload;
            this.focusCache.set(id, payload);
            if (this.focusCache.size > 40) this.focusCache.delete(this.focusCache.keys().next().value);
            return payload;
        }
    }

    /** Discover with no focus: favorite anchors/groups plus outside results. Never cached. */
    async discover({ per = ATLAS.discoverPerAnchor, isAlive = () => true } = {}) {
        for (;;) {
            const payload = await this.fetchJson(`/api/atlas/discover?per=${encodeURIComponent(per)}`);
            if (!isAlive()) return null;
            if (payload.building) { await this.wait(this.pollMs); if (!isAlive()) return null; continue; }
            return payload;
        }
    }

    /** Promote and refresh the provider work reachable from one owned focus. */
    dig(id) {
        return this.fetchJson('/api/atlas/dig', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
        });
    }

    cancel() { this.generation++; }
}

export const _resetSessionAtlas = () => { sessionAtlas = null; }; // tests
