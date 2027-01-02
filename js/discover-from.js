// Discover from here, for a track (docs/guide/map-and-discover.md#discover-as-map-and-table): Discover's map with the
// track as its centre, always a new exploration. Offered by a track's menu (track-actions.js), Info's card
// (panel-info.js) and `c`; the crossing itself is `app.discoverFrom` (app/modes.js). Pure, but for the capabilities.
import { canEdit, lackedViews } from './capabilities.js';

export const DISCOVER_FROM = 'Discover from here';

/** Is it offered here? Not in the viewer, on a listening copy, or where Discover is left out. */
export const canDiscoverFrom = () => canEdit() && !lackedViews().includes('discover');

/** Discover's map round a track, or null without one. No filter and no list: a new exploration. */
export const discoverFromRoute = (id) => (id != null && id !== '' ? { view: 'discover', focus: `track:${id}` } : null);

/**
 * The track in hand, for `c`: the one selected row, or the track picked on the map; else the one Info shows; else the
 * playing one. A map's hidden table selection doesn't count, nor do several rows. Its id, or null.
 */
export function trackInHand(app) {
    const atlas = app._atlasView?._active ? app._atlasView : null;
    // Discover looks round a track's release, so its pick is the address's.
    const picked = atlas ? (atlas.discover ? app._route?.focus : (atlas.peek || atlas.focus)?.id) : null;
    if (String(picked || '').startsWith('track:')) return picked.slice(6);
    if (!atlas && app._selectedTrackIds?.size === 1) return String([...app._selectedTrackIds][0]);
    const info = app.rightSlot?.shows?.('details') && app.panel?.kind === 'track' ? app.panel.history?.at(-1)?.track?.id : null;
    return [info, app.audioPlayer?.currentTrack?.id].map((id) => (id != null ? String(id) : null)).find(Boolean) || null;
}
