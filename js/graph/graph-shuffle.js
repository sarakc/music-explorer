// The tracks the graph's Shuffle plays: the owned, locally playable tracks that
// pass the Filter band and ☆, by the same node test atlas-lit.js lights nodes with.
// Pure: the view passes the tracks, the ids that pass the filter, and the favorites.
import { albumIdOf } from '../album-identity.js';
import { favoriteEntityId } from '../favorite-ids.js';
import { trackNodeIds } from './atlas-lit.js';

/**
 * `tracks` the owned tracks (outside nodes are no tracks, so they add nothing),
 * `passing` a Set of track ids that pass the filter or null with no filter,
 * `favorites` the favorite records or null with ☆ off, `playable` the playable test.
 * A track is in a favorite artist, label or tag by the nodes it belongs to (as the
 * atlas lights them), in a favorite album by its artist and album, or is itself a favorite.
 */
export function shufflePool({ tracks = [], passing = null, favorites = null, playable = () => true } = {}) {
    let starNodes = null, starAlbums = null, starTracks = null;
    if (favorites) {
        starNodes = new Set(); starAlbums = new Set(); starTracks = new Set();
        for (const r of favorites) {
            const id = favoriteEntityId(r);
            if (!id) continue;
            if (r.type === 'album') starAlbums.add(id);
            else if (r.type === 'track') starTracks.add(id);
            else starNodes.add(id);
        }
    }
    const seen = new Set();
    const pool = [];
    for (const t of tracks || []) {
        if (!t || !playable(t)) continue;
        const id = String(t.id);
        if (seen.has(id)) continue;
        if (passing && !passing.has(id)) continue;
        if (favorites) {
            const star = starTracks.has(`track:${id}`)
                || trackNodeIds(t).some((n) => starNodes.has(n))
                || (t.album && starAlbums.has(albumIdOf(t)));
            if (!star) continue;
        }
        seen.add(id);
        pool.push(t);
    }
    return pool;
}
