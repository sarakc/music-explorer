// A page this library leaves out (capabilities.js `lacksRoute`) opens home. This says why, where
// its address was opened: a bookmark, a recent place, a link from another page. The public
// viewer says nothing: it names no feature it does not serve.
import { capabilitiesNow, routeNeed, supports } from './capabilities.js';
import { placeParts } from './place-card.js';
import { VIEWER } from './viewer-profile.js';

/** Why `route` opens home here, in a sentence, or null when it opens. */
export function leftOutReason(route = {}) {
    const need = routeNeed(route);
    if (!need) return null;
    const name = route.view === 'gigs' ? 'This Rekordbox playlist' : placeParts(route).join(' › ');
    // A listening copy changes nothing, whatever else the page would need.
    if (!supports('edits')) return `${name} is not on the listening copy: nothing is changed from here.`;
    if (need === 'tagging') return `${name} is not shown: this library's tag suggestions have not passed calibration (npm run tags:calibrate -- --save). Tags can still be edited in Info.`;
    if (need === 'rekordbox') return `${name} is not shown: Rekordbox is not part of this library.`;
    return `${name} is not shown in this library.`;
}

/** Why a press to play starts nothing while `playback` is off. A listening copy asks again by itself (playback-watch.js). */
export const noPlaybackReason = () => (capabilitiesNow()?.mode === 'listening'
    ? 'Nothing can play yet: this copy is not connected to Navidrome. It tries again by itself.'
    : 'Nothing can play: Unified can read none of this library\'s files. Settings › Library shows the folders it plays from.');

/** Tell the person why the address they opened is not what they see. True when something was said. */
export function tellLeftOut(app, route, { viewer = VIEWER } = {}) {
    const reason = viewer ? null : leftOutReason(route);
    if (!reason) return false;
    app?.showNotification?.(reason, 'info');
    return true;
}
