// Two kept choices, independent of each other. The names here are older than the words on screen: what the app calls the
// current gig is readWorkingGig/writeWorkingGig (`umm.workingGig`); readCurrentGig/writeCurrentGig (`umm.gigsLast`) is
// the last visit, the gig or playlist Playlists had open.

const KEY = 'umm.gigsLast';
const listeners = new Set();

/** The last visit, or null. A Rekordbox playlist is never kept. */
export function readCurrentGig(storage = preferences()) {
    try {
        const sel = JSON.parse(storage?.getItem(KEY) || 'null');
        return sel?.id && sel.kind !== 'rb' ? { kind: 'u', id: String(sel.id), ...(sel.lane ? { lane: String(sel.lane) } : {}) } : null;
    } catch (_) { return null; }
}

/**
 * Remember the last visit. A gig named without a playlist keeps its last playlist.
 */
export function writeCurrentGig(sel, { from = '', storage = preferences() } = {}) {
    const was = readCurrentGig(storage);
    let next = sel?.id && sel.kind !== 'rb' ? { kind: 'u', id: String(sel.id), ...(sel.lane ? { lane: String(sel.lane) } : {}) } : null;
    if (next && !next.lane && was?.id === next.id && was.lane) next = { ...next, lane: was.lane };
    try {
        if (next) storage?.setItem(KEY, JSON.stringify(next)); else storage?.removeItem(KEY);
    } catch (_) { /* a preference only */ }
    if ((was?.id || null) !== (next?.id || null)) for (const fn of listeners) { try { fn(next, { from }); } catch (_) { /* never break the other side */ } }
    return next;
}

/** Hear when the last visit moves to another gig. Returns the unsubscribe. */
export function onCurrentGig(fn) { listeners.add(fn); return () => listeners.delete(fn); }

const WORKING = 'umm.workingGig';
const workingListeners = new Set();
const fallback = new WeakMap();
const unavailable = {};

function preferences() {
    try { return globalThis.localStorage; } catch { return null; }
}

export function readWorkingGig(storage = preferences()) {
    if (fallback.has(storage || unavailable)) return fallback.get(storage || unavailable);
    try { return storage?.getItem(WORKING) || null; } catch { return null; }
}

export function writeWorkingGig(id, storage = preferences()) {
    const next = id == null ? null : String(id) || null;
    if (readWorkingGig(storage) === next) return next;
    try {
        if (next) storage.setItem(WORKING, next);
        else storage.removeItem(WORKING);
        fallback.delete(storage);
    } catch {
        fallback.set(storage || unavailable, next);
    }
    for (const fn of workingListeners) {
        try { fn(next); } catch { /* keep other views in sync */ }
    }
    return next;
}

export function onWorkingGig(fn) {
    workingListeners.add(fn);
    return () => workingListeners.delete(fn);
}

/** Only validate against a successfully loaded, complete Unified gig list. */
export function validateWorkingGig(gigs, storage = preferences()) {
    const id = readWorkingGig(storage);
    if (id && Array.isArray(gigs) && !gigs.some(g => !g.standalone && String(g.id) === id)) {
        return writeWorkingGig(null, storage);
    }
    return id;
}
