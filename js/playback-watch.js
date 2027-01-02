// Playback that comes on without a reload (docs/guide/listening-copy.md). On the listening copy
// capabilities' `playback` is whether the Navidrome match is built: off for a while after every
// start (each push to main restarts the copy) and while Navidrome can't be reached. A page that
// opened then would hide the player until it was reloaded. While playback is off this asks again,
// at once when the page comes back into view; a track answering "not ready" (503) asks too.
import { supports, loadCapabilities, onCapabilities } from './capabilities.js';

export const RECHECK_MS = 15000;
export const UNREADY_EVENT = 'playback-unready';

// A browser has no unref; under Node (the tests) the asking never holds the process open.
const unrefTimer = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; };

export function watchPlayback({ doc = globalThis.document, load = () => loadCapabilities(), every = RECHECK_MS, setTimer = unrefTimer, clearTimer = clearTimeout } = {}) {
    let timer = null, asking = false;
    const off = () => !supports('playback');
    const later = () => { if (!timer && off()) timer = setTimer(ask, every); };
    async function ask() {
        clearTimer(timer); timer = null;
        if (asking) return;
        asking = true;
        try { await load(); } finally { asking = false; }
        later();
    }
    const visible = () => { if (doc?.visibilityState !== 'hidden' && off()) ask(); };
    doc?.addEventListener?.('visibilitychange', visible);
    doc?.addEventListener?.(UNREADY_EVENT, ask);
    const unsubscribe = onCapabilities(later);
    later();
    return () => {
        clearTimer(timer); timer = null; unsubscribe();
        doc?.removeEventListener?.('visibilitychange', visible);
        doc?.removeEventListener?.(UNREADY_EVENT, ask);
    };
}
