// The trail's play symbol: the music of every step on the way here, in the order of the path. Each
// step gives one track at a time and the path goes round again, so a step with many tracks does not
// hold the way up. The tracks are those a walk may play (AtlasView.walkPool).
import { nodeTracks } from './graph/node-play.js';
import { shuffled } from './play-queue.js';
import { mapView } from './graph/walk-from.js';

/** The path's tracks in play order, once each. `steps`: [{ id }], oldest first; one with nothing to play is passed over. */
export function trailTracks(steps, tracks, { rng = Math.random } = {}) {
    const used = new Set(), out = [];
    const piles = steps.filter((s, i) => steps.findIndex((x) => x.id === s.id) === i)
        .map((s) => shuffled(nodeTracks({ node: { id: s.id, type: String(s.id).split(':')[0] }, lit: tracks, tracks }), rng));
    while (piles.some((p) => p.length)) {
        for (const pile of piles) {
            let t = pile.shift();
            while (t && used.has(String(t.id))) t = pile.shift();
            if (t) { used.add(String(t.id)); out.push(t); }
        }
    }
    return out;
}

/** Play the path. True once it plays. */
export async function playTrail(app, steps) {
    const here = steps.at(-1);
    if (!here) return false;
    const { look: _look, ...route } = app._route || {};
    const list = trailTracks(steps, await (await mapView(app)).walkPool());
    if (!list.length) { app.showNotification?.('Nothing to play here', 'info'); return false; }
    const context = { key: `graph:trail:${here.id}`, kind: 'collection', label: `Walk to ${here.name}`, route };
    return Boolean(await app.playLocalTrack(list[0], list, context, { shuffle: false }));
}
