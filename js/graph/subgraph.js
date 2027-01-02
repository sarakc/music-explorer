// The selection's subgraph: the selected node and the rings it shows, as Show draws them,
// and the tracks they hold, for the neighbourhood (neighbourhood.js). Pure: the view
// passes the nodes, the tracks and the lit set.
//
// Its artists, labels, albums and tracks bring their own tracks, as their rows would. Tags
// describe a neighbourhood rather than hold it: a neighbouring tag like Vocals or Club would
// bring a fifth of the library, so a tag brings its tracks only when it is the selection, or
// when the subgraph holds nothing but tags (Show › Tags alone). A kind Show leaves off adds
// nothing.
//
// The queue's Around spreads its tracks across their artists (spreadArtists).
import { albumIdOf } from '../album-identity.js';
import { namedIds } from './atlas-lit.js';

/**
 * The subgraph's nodes: `focus` first (unless it is outside the library), then the `ring`
 * nodes `shows(type, id)` draws, once each. Outside nodes hold no tracks and are left out.
 */
export function subgraphNodes({ focus = null, ring = [], shows = () => true } = {}) {
    const out = [], seen = new Set();
    const add = (n) => {
        if (!n?.id || n.outside || seen.has(n.id)) return;
        seen.add(n.id);
        out.push({ id: n.id, type: n.type, name: n.name || '' });
    };
    if (focus) add(focus);
    for (const n of ring || []) if (n && shows(n.type, n.id)) add(n);
    return out;
}

/** The nodes that bring tracks: all but the tags around the selection, unless tags are all there is. */
export function trackHolders(nodes = [], focusId = null) {
    const list = (nodes || []).filter((n) => n?.id);
    if (list.every((n) => n.type === 'tag')) return list;
    return list.filter((n) => n.type !== 'tag' || n.id === focusId);
}

// Read for every track in the library at each pick: no list is made.
function anyIn(list, ids) {
    for (let i = 0; i < list.length; i++) if (ids.has(list[i])) return true;
    return false;
}

/**
 * The tracks the subgraph holds, in `tracks` order, once each: a track belongs when it is a
 * track node, on an album node, or by an artist, label or tag node that brings tracks
 * (`trackHolders`; `focusId` is the selection). `within` (a Set of track ids, the lit
 * tracks) narrows it; `playable` keeps only what can play.
 */
export function subgraphTracks({ nodes = [], focusId = null, tracks = [], within = null, playable = () => true } = {}) {
    const ids = new Set(trackHolders(nodes, focusId).map((n) => n.id));
    if (!ids.size) return [];
    // Only track and album nodes: a track's own and its album's ids say it all (its artists' are not read).
    const byCredits = [...ids].some((n) => !n.startsWith('track:') && !n.startsWith('album:'));
    const seen = new Set(), out = [];
    for (const t of tracks || []) {
        if (t?.id == null) continue;
        const id = String(t.id);
        if (seen.has(id) || (within && !within.has(id))) continue;
        const holds = ids.has(`track:${id}`)
            || (t.album && ids.has(albumIdOf(t)))
            || (byCredits && anyIn(namedIds(t), ids));
        if (!holds || !playable(t)) continue;
        seen.add(id);
        out.push(t);
    }
    return out;
}

/** A track's artist for spreading a shuffle: its credit folded, a trailing bracket dropped ("Kerri Chandler (Official)" is Kerri Chandler). */
export function artistKey(name) {
    return String(name ?? '').normalize('NFKC').toLowerCase().replace(/\s*\([^()]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
}

/**
 * A neighbourhood's shuffle spread across its artists, so one artist with many tracks doesn't
 * flood it. The map and its neighbours are unchanged: only which tracks the shuffle takes.
 * Each artist keeps at most `cap` of its tracks, picked at random; `cap` is the largest for which
 * no other artist is more than `share` of what is kept, and never under `floor`. `share` is a tenth,
 * or more with few artists (2 ÷ their number), so a small neighbourhood is left whole. The
 * selected artist (`self`, a name) keeps twice the cap: around an artist it is a strong voice,
 * around one of its tracks one artist among the rest. `keep` (track ids) always stay: the
 * selected track. Returns the kept tracks in their order. A fixed `cap` (Suggested's two per
 * artist) keeps each artist's first `cap` tracks, in order, with nothing picked at random.
 */
export function spreadArtists(tracks = [], { self = null, keep = null, floor = 3, rng = Math.random, cap: fixed = null } = {}) {
    const groups = new Map();
    for (const t of tracks || []) {
        const key = artistKey(t?.artist);
        (groups.get(key) || groups.set(key, []).get(key)).push(t);
    }
    if (Number.isInteger(fixed) && fixed > 0) {
        const kept = new Set([...groups.values()].flatMap((g) => g.slice(0, fixed)));
        return (tracks || []).filter((t) => kept.has(t));
    }
    const selfKey = self ? artistKey(self) : null;
    const times = (key) => (key === selfKey ? 2 : 1);
    const share = Math.max(0.1, 2 / Math.max(1, groups.size));
    const largest = Math.max(0, ...[...groups.values()].map((g) => g.length));
    const kept = (c) => { let sum = 0; for (const [key, g] of groups) sum += Math.min(g.length, c * times(key)); return sum; };
    const fits = (c) => { const total = kept(c); for (const [key, g] of groups) if (key !== selfKey && Math.min(g.length, c) > share * total) return false; return true; };
    let cap = floor;
    while (cap < largest && fits(cap + 1)) cap++;
    if (cap >= largest) return [...(tracks || [])];
    const keepIds = new Set([...(keep || [])].map(String));
    const out = new Set();
    for (const [key, g] of groups) {
        const room = cap * times(key);
        if (g.length <= room) { g.forEach((t) => out.add(t)); continue; }
        const must = g.filter((t) => keepIds.has(String(t?.id)));
        const rest = g.filter((t) => !keepIds.has(String(t?.id)));
        for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
        [...must, ...rest].slice(0, Math.max(room, must.length)).forEach((t) => out.add(t));
    }
    return (tracks || []).filter((t) => out.has(t));
}

/** The words for the subgraph: the filter line's pill and the queue's source. */
export const subgraphLabel = (focus) => `Around ${focus?.name || 'the selection'}`;

/**
 * The map shuffle a queue plays from (its context: Around …, Walk to …), for the map's way back
 * while the selection (`focusId`) is elsewhere: { label, focus, depth, trail }, else null.
 * Not in Discover. `depth` and `trail` are null when the queue was saved without them.
 */
export function playingSubgraph(context, { focusId = null, discover = false } = {}) {
    const r = context?.route;
    if (discover || !r?.focus || !/^graph:(around|walk):/.test(String(context.key || ''))) return null;
    if (r.focus === focusId) return null;
    return {
        label: context.label || subgraphLabel({ name: '' }),
        focus: r.focus,
        depth: Number.isInteger(r.depth) && r.depth >= 0 ? r.depth : null,
        trail: Array.isArray(r.trail) ? r.trail.filter((t) => t?.id) : null,
    };
}
