// The ★ filter on Collection, for its tables and its map: starred tracks, and every track of a starred
// artist (each one its credit names), album, label or tag. Pure.
import { favoriteEntityId } from './favorite-ids.js';
import { trackNodeIds } from './graph/atlas-lit.js';

export function favoriteTrackFilter(favs) {
    const stars = new Set((favs || []).map((f) => favoriteEntityId(f)).filter(Boolean));
    return (t) => !!t && stars.size > 0 && trackNodeIds(t).some((id) => stars.has(id));
}
