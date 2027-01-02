// The walk (⤨): a listening walk outward over the map's links from one thing
// (docs/guide/listening.md#the-walk). It starts with the thing (a track, or a few of an
// artist's tracks), then steps to a neighbour, then that one's neighbour, never to a node it
// has been on and never back to an artist played in the last WALK_FRESH steps. Each step is
// drawn by strength with some chance, so two walks from one place differ. It goes only
// through the kinds Show draws and plays only the tracks it is given (the set: Show, ☆, the
// filter and New, playable). Tags describe a neighbourhood rather than hold it: the walk
// steps through them only when tags are all Show draws. Pure: the caller passes the atlas,
// the tracks and the chance.
import { trackNodeIds, artistNodeIds } from './atlas-lit.js';
import { albumIdOf } from '../album-identity.js';

export const WALK_STEPS = 150;   // tracks a walk plans ahead: about ten hours
export const WALK_FRESH = 10;    // steps before an artist may play again
export const WALK_FIRST = 3;     // an artist's tracks the walk starts with
const PULL = 2;                  // a link's chance goes with its strength to this power

/** The words the queue and the player bar give a walk. */
export const walkLabel = (name) => `Walk from ${String(name || '').trim() || 'here'}`;
/** The queue's key for a walk from node `id`; the map's way back reads it (subgraph.js). */
export const walkKey = (id) => `graph:walk:${id}`;
export const isWalkKey = (key) => String(key || '').startsWith('graph:walk:');

const shuffleIn = (list, rng) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
};

/** A track's artists, as node ids (a credit "A & B" is both). */
const artistsOf = (t) => {
    const ids = artistNodeIds(t?.artist);
    return ids.length ? ids : [String(t?.artist || '').trim().toLowerCase()];
};

/** Which tracks each node holds: a track its own, an album its tracks, an artist, label or tag theirs. */
export function tracksByNode(tracks = []) {
    const map = new Map();
    for (const t of tracks || []) {
        if (t?.id == null) continue;
        for (const id of new Set(trackNodeIds(t))) (map.get(id) || map.set(id, []).get(id)).push(t);
    }
    return map;
}

/**
 * The walk from `start` ({ id, type }): its tracks in play order, at most `length`.
 *   atlas     { nodes, byId, linksAll } (atlas-data.js)
 *   tracks    the set's playable tracks
 *   startTrack the track to start with when `start` is a track not in `tracks` (a row outside the set)
 *   shows     (type) => does Show draw this kind
 *   rng       the chance, [0, 1)
 * Returns { tracks, steps }: `steps` is the node each track was played from.
 */
export function walkFrom({ atlas, start, tracks = [], startTrack = null, shows = () => true, rng = Math.random, length = WALK_STEPS, fresh = WALK_FRESH, first = WALK_FIRST } = {}) {
    const out = [], steps = [];
    if (!atlas?.byId || !start?.id) return { tracks: out, steps };
    const held = tracksByNode(tracks);
    const kinds = (n) => Boolean(n) && shows(n.type);
    // Tags only when they are all the walk can step on.
    const tagsOnly = !['artist', 'album', 'label', 'track'].some((k) => shows(k));
    const steppable = (n) => kinds(n) && (n.type !== 'tag' || tagsOnly) && !n.outside;
    const recent = []; // the artists of the last `fresh` steps, one list per step
    const played = new Set();
    const blocked = (t) => played.has(String(t.id)) || artistsOf(t).some((a) => recent.some((step) => step.includes(a)));
    const play = (list, nodeId) => {
        const step = [];
        for (const t of list) {
            if (out.length >= length) break;
            out.push(t); steps.push(nodeId); played.add(String(t.id));
            for (const a of artistsOf(t)) if (!step.includes(a)) step.push(a);
        }
        recent.push(step);
        if (recent.length > fresh) recent.shift();
    };

    // The start: the track itself, or a few of the thing's tracks (an artist's), one of anything else's.
    const own = held.get(start.id) || [];
    if (start.type === 'track') {
        const id = String(start.id).replace(/^track:/, '');
        const t = own[0] || (startTrack && String(startTrack.id) === id ? startTrack : null);
        if (t) play([t], start.id);
    } else if (own.length) {
        play(shuffleIn(own, rng).slice(0, start.type === 'artist' ? first : 1), start.id);
    }
    // Where the walk stands: the thing's node when Show draws it, else what holds the first track.
    let at = atlas.byId.get(start.id);
    if (!steppable(at)) {
        const t = out[0];
        const holders = t ? [albumIdOf(t), ...artistNodeIds(t.artist), ...trackNodeIds(t)] : [];
        at = holders.map((id) => atlas.byId.get(id)).find(steppable) || at;
    }
    if (!at) return { tracks: out, steps };
    const visited = new Set([at.i]);
    const path = [at.i];

    const pick = (n) => {
        const list = (held.get(n.id) || []).filter((t) => !blocked(t));
        return list.length ? list[Math.floor(rng() * list.length)] : null;
    };
    // The next node from `i`: a neighbour not yet visited that has a track to give, by strength with chance.
    const next = (i) => {
        const options = [];
        for (const [j, score] of atlas.linksAll?.get(i) || []) {
            const n = atlas.nodes[j];
            if (visited.has(j) || !steppable(n)) continue;
            const t = pick(n);
            if (t) options.push({ n, t, w: Math.max(1e-6, Number(score) || 0) ** PULL });
        }
        if (!options.length) return null;
        let r = rng() * options.reduce((s, o) => s + o.w, 0);
        for (const o of options) { r -= o.w; if (r <= 0) return o; }
        return options[options.length - 1];
    };

    while (out.length < length) {
        let step = null;
        // A dead end goes back along the path to the last node with somewhere new to go.
        for (let k = path.length - 1; k >= 0 && !step; k--) step = next(path[k]);
        if (!step) break;
        visited.add(step.n.i);
        path.push(step.n.i);
        play([step.t], step.n.id);
    }
    return { tracks: out, steps };
}
