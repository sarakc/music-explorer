// A double-click on the Mac's map plays the music of the subgraph: the picked thing's own tracks first, then those of
// what it connects to, spread across their artists as the queue's Around is. The walk (⤨, `s`) goes on past it.
import { nodeTracks } from './node-play.js';
import { spreadArtists } from './subgraph.js';
import { canWalk } from './walk-from.js';

/** The subgraph's tracks in play order: `own` (the pick's) before the rest, each in the table's order. */
export function aroundOrder({ node, name = null, tracks = [], rng = Math.random }) {
    const own = new Set(nodeTracks({ node, lit: tracks, tracks }).map((t) => String(t.id)));
    const kept = spreadArtists(tracks, { self: node.type === 'artist' ? name : null, keep: node.type === 'track' ? own : null, rng });
    return [...kept.filter((t) => own.has(String(t.id))), ...kept.filter((t) => !own.has(String(t.id)))];
}

/** Play what is round `node` ({ id, type?, name? }) on `view`'s map, from the set it lights. True once it plays. */
export async function playAround(app, view, node) {
    if (!node?.id || !canWalk()) return false;
    const out = await view.scopes.resolve(node.id, { eligible: await view.walkPool() });
    const centre = out?.payload?.focus || node, name = centre.name || node.name || '';
    const list = out?.state === 'resolved' ? aroundOrder({ node: { ...node, type: node.type || centre.type }, name, tracks: out.result.tracks }) : [];
    if (!list.length) { app.showNotification?.(out?.state === 'resolved' ? 'Nothing to play here' : 'The map is not ready yet', 'info'); return false; }
    const context = { key: `graph:around:${node.id}`, kind: 'collection', label: `Around ${name}`, route: { view: 'collection', graph: true, focus: node.id } };
    // The map stays on the pick: only a walk is followed.
    return Boolean(await app.playLocalTrack(list[0], list, context));
}
