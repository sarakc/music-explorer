// The songs that can't be played here (docs/guide/listening-copy.md): on the listening copy, those Navidrome
// doesn't have; on the main Mac, those the last path check found no file for. The server names their
// saved paths in its capabilities (`states.unplayable`), and a song the player asked for in vain joins
// them until the page is loaded again. The player leaves them out of every queue; the table and the
// map show them fainter.
import { capabilitiesNow, onCapabilities, supports } from './capabilities.js';
import { notOnDevice } from './offline/music.js';

const key = (path) => String(path || '').normalize('NFC');
const found = new Set();
const listeners = new Set();
let from = null, paths = new Set(), version = 0;

function named() {
    const list = capabilitiesNow()?.states?.unplayable || null;
    if (list !== from) { from = list; paths = new Set((list || []).map(key)); version++; }
    return paths;
}

/** Is this saved path one that can't be played here? */
export const isLostPath = (path) => { const p = named(); return (p.size > 0 || found.size > 0) && (p.has(key(path)) || found.has(key(path))); };

/** Goes up each time the answer may have changed. */
export const lostVersion = () => { named(); return version; };

/** The player found this path can't be played. */
export function markLost(path) {
    if (!path || found.has(key(path))) return;
    found.add(key(path)); version++;
    tell();
}

const tell = () => { for (const fn of listeners) { try { fn(); } catch (err) { console.error('[unplayable]', err); } } };
/** Called when the songs that can't be played change; returns the unsubscribe. */
export function onLost(fn) { listeners.add(fn); return () => listeners.delete(fn); }
onCapabilities(() => { const was = version; named(); if (version !== was) tell(); });

/** Why a song can't be played here, in a few words for its row, or '' when it can. `playable`: the player's own test. */
export function lostWhy(track, playable) {
    if (!supports('playback') || !track) return '';
    if (playable) return notOnDevice(track) ? 'Not on this device' : '';
    if (capabilitiesNow()?.mode === 'listening') return 'Not in Navidrome';
    return track.local_path && track.availability === 'local' ? 'File not found' : 'No file here';
}

/** Tests: forget what the player found. */
export function resetLost() { found.clear(); version++; }
