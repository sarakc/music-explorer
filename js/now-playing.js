// Now playing on a phone (docs/guide/navigation-and-phone.md).
// A tap on the player bar, outside its buttons, opens the player's own element in a modal sheet
// at full (modal-sheet.js), with the queue panel's body under the transport; a stand keeps the
// bar's place in the dock meanwhile. The player draws itself as before: the sheet only restyles
// it (phone.css). A name closes the sheet and opens Info on it; the cover closes it and shows the
// playing track where it is.
import { openModalSheet, closeModalSheets } from './modal-sheet.js';
import { readEntityLink } from './entity-links.js';

/** Does a tap here on the bar open Now playing? The bar's buttons and fields keep their job; the cover and the names open it. */
export function opensNowPlaying(target) {
    if (!target?.closest) return false;
    if (target.closest('[data-player-cover]')) return true;
    return !target.closest('button, input, select, label');
}

/** In Now playing, does a tap here leave it: the cover (the track becomes the selection), a name (Info opens on it) or the wave (the map draws the music)? */
export function leavesNowPlaying(target, { readLink = readEntityLink } = {}) {
    if (!target?.closest) return false;
    return Boolean(target.closest('[data-player-cover], [data-player-action="visualize"], a[href^="#/"]')) || Boolean(readLink(target));
}

export function installNowPlaying({ app = null, player, queuePanel = null, sheets = null, doc = globalThis.document, win = globalThis, open: openSheet = openModalSheet } = {}) {
    const host = player?.host;
    if (!host || !doc) return null;
    let entry = null, opening = false, stand = null;

    const back = () => {
        queuePanel?.close?.({ restoreFocus: false });
        host.classList.remove('is-now-playing');
        if (stand?.parentNode) { stand.parentNode.insertBefore(host, stand); stand.remove(); }
        stand = null;
    };
    const close = () => entry?.close();
    const open = async () => {
        if (entry || opening || host.hidden) return null;
        opening = true;
        // The stand holds the bar's row in the dock, so the page behind does not move.
        stand = doc.createElement('div');
        stand.className = 'local-player-host local-player-stand';
        stand.setAttribute('aria-hidden', 'true');
        host.parentNode.insertBefore(stand, host);
        const body = doc.createElement('div');
        body.className = 'now-playing';
        body.appendChild(host);
        host.classList.add('is-now-playing');
        queuePanel?.show?.({ focus: false });
        const made = await openSheet({
            key: 'playing', label: 'Now playing', body, full: true, sheets, doc, win, className: 'now-playing-host',
            onClose: () => { entry = null; back(); },
        });
        opening = false;
        entry = made;
        if (!made) back();
        return made;
    };

    // Capture: the bar's own handlers (the cover, the names) never see the tap that opens the sheet.
    host.addEventListener('click', (e) => {
        // The click that ends a long-press on the bar belongs to its menu (player-links.js).
        if (app?.playerLinks?._pressed) return;
        if (entry) {
            if (e.target.closest?.('[data-player-action="menu"]')) { app?.playerLinks?.openMenu?.(e.clientX || 0, e.clientY || 0); return; }
            // The cover leaves Now playing for the playing track, shown where it is; a name leaves it and does its own job.
            if (e.target.closest?.('[data-player-cover]')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeModalSheets();
                app?.playerLinks?.show?.({ ask: true });
            } else if (leavesNowPlaying(e.target)) closeModalSheets();
            return;
        }
        if (opening || !opensNowPlaying(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        open();
    }, true);
    // The bar's queue button, where the bar still has one (on its side), opens the same sheet.
    player.onQueueButton = () => { if (!entry) open(); };
    // Nothing loaded any more: the bar goes, and the sheet with it.
    player.subscribe?.(() => { if (entry && host.hidden) close(); });

    return { open, close, get isOpen() { return Boolean(entry); } };
}
