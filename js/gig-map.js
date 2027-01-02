import AtlasView from './graph/atlas-view.js';
import { PHONE } from './phone.js';
import { collectionIds } from './playlists-view.js';
import { laneTrackIds } from './unified-playlists.js';
import { atlasHost, showBoth } from './view-stage.js';

/** A playlist changes which tracks are bright within the complete gig. */
export function gigMapSets(rec, playlist, merged) {
    const members = lane => new Set(collectionIds(laneTrackIds(rec, lane), merged));
    const ids = members({ isBpmRoll: true });
    return { ids, lit: playlist ? members(playlist) : ids };
}

export async function openGigMap(app, { rec, playlist, tracks, stale = () => false }) {
    if (PHONE || stale()) return;
    const main = document.querySelector('.main-content');
    if (!main) return;
    main.classList.add('is-gig-map');
    main.querySelector('[data-empty-gig]')?.remove();
    const { ids, lit } = gigMapSets(rec, playlist, tracks);
    showBoth();
    if (!ids.size) {
        if (app._atlasView?.gig) app._atlasView.undock();
        // Preserve the suspended canvas so Collection can resume it.
        const host = atlasHost();
        if (host) host.hidden = true;
        const empty = document.createElement('div');
        empty.className = 'atlas-host';
        empty.dataset.emptyGig = '';
        empty.textContent = 'No tracks yet';
        main.append(empty);
        return;
    }
    const view = app._atlasView ||= new AtlasView({ app });
    await view.dockGig({ ids, lit, gigId: rec.id });
}

export function closeGigMap(app) {
    const main = document.querySelector('.main-content');
    main?.classList.remove('is-gig-map');
    main?.querySelector('[data-empty-gig]')?.remove();
    if (app._atlasView?.gig) app._atlasView.undock();
}
