// This browser as a playback device (docs/guide/listening.md, "Every device plays on its own"):
// an id kept in localStorage, so every tab of one browser shares one queue, and a plain name
// for the other devices' Devices menu.

const KEY = 'umm.device';
let memo = null;

const mint = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** This browser's device id (32 hex digits); one per tab where storage is blocked. */
export function deviceId(storage = globalThis.localStorage) {
    if (memo) return memo;
    let id = null;
    try { id = storage?.getItem(KEY); } catch (_) { /* blocked */ }
    if (!/^[a-f0-9]{32}$/.test(id || '')) {
        id = mint();
        try { storage?.setItem(KEY, id); } catch (_) { /* blocked: this tab only */ }
    }
    return (memo = id);
}

/** For tests: forget the remembered id. */
export function resetDeviceId() { memo = null; }

/** A plain name for this device from the browser's own description. */
export function deviceName({ userAgent = globalThis.navigator?.userAgent || '', touchPoints = globalThis.navigator?.maxTouchPoints || 0 } = {}) {
    if (/iPhone|iPod/.test(userAgent)) return 'iPhone';
    if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'iPad';
    if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? 'Android phone' : 'Android tablet';
    if (/Macintosh|Mac OS X/.test(userAgent)) return 'Mac';
    if (/Windows/.test(userAgent)) return 'Windows';
    if (/CrOS/.test(userAgent)) return 'Chromebook';
    if (/Linux/.test(userAgent)) return 'Linux';
    return 'Browser';
}
