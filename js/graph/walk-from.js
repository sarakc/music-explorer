// The walk (⤨) started: a double tap or double click on a node (Collection's map, Discover's
// owned nodes), an index tile or a search result; ⤨ in Info, on a row and on the
// selection's line; `s`. The walk itself is walk.js; this plans it over the set the map and
// the table share (AtlasView.walkPool) and plays it as the queue's source, "Walk from <name>",
// in order. Nothing plays in the viewer or where the library has no playback.
import { walkFrom as planWalk, walkKey, walkLabel } from './walk.js';
import { VIEWER } from '../viewer-profile.js';
import { supports } from '../capabilities.js';

/** Can a walk start here? Not in the viewer, and only where the library plays. */
export const canWalk = () => !VIEWER && supports('playback');

/** The map's view, made (not drawn) when a table starts the walk before the map was ever opened. */
export async function mapView(app) {
    if (!app._atlasView) {
        const { default: AtlasView } = await import('./atlas-view.js');
        app._atlasView ||= new AtlasView({ app });
    }
    return app._atlasView;
}

/**
 * Walk from `node` ({ id, type?, name? }; a track row's node is `track:<id>`). `track` is the
 * row's own track, played first even when the set leaves it out. Resolves true when the walk
 * started playing.
 */
export async function walkFrom(app, node, { track = null, rng = Math.random } = {}) {
    if (!app || !node?.id || !canWalk()) return false;
    const view = await mapView(app);
    const atlas = await view.walkAtlas?.();
    if (!atlas) { app.showNotification?.('The map is not ready yet', 'info'); return false; }
    const tracks = await view.walkPool();
    const type = node.type || atlas.byId.get(node.id)?.type || String(node.id).split(':')[0];
    const { tracks: list } = planWalk({ atlas, start: { id: node.id, type }, tracks, startTrack: track, shows: (t) => view.shows(t), rng });
    if (!list.length) { app.showNotification?.('Nothing to walk to here', 'info'); return false; }
    const name = node.name || atlas.byId.get(node.id)?.name || track?.title || list[0].title || '';
    const context = { key: walkKey(node.id), kind: 'collection', label: walkLabel(name), route: { view: 'collection', graph: true, focus: node.id } };
    const started = await app.playLocalTrack(list[0], list, context, { shuffle: false });
    if (started) view.walkStarted?.();
    return Boolean(started);
}
