// In view: the primary results that were drawn and uncovered when List in view was pressed, frozen
// under a short reference the address carries (`in=`). The ids stay in this tab (sessionStorage), so
// a shared link or a dropped one reads as unavailable, never as everything.
const KEY = 'umm.inView';
const KEPT = 30;
const store = (s) => (s === undefined ? globalThis.sessionStorage : s);

function read(storage) {
    try { const all = JSON.parse(store(storage)?.getItem(KEY) || '[]'); return Array.isArray(all) ? all : []; } catch (_) { return []; }
}

/** Keep `ids` of `kind` with the camera they were taken at; returns the reference. */
export function takeSnapshot({ kind, ids, camera = null, anchor = null }, storage, newId = () => Math.random().toString(36).slice(2, 9)) {
    const ref = newId(), entry = { ref, kind, ids: [...ids], camera, anchor };
    try { store(storage)?.setItem(KEY, JSON.stringify([...read(storage), entry].slice(-KEPT))); } catch (_) { /* full: it lives for this page */ }
    memory.set(ref, entry);
    return ref;
}
const memory = new Map();

/** The snapshot `ref` names, as a Set with its `ref`, `kind`, `camera`; null when this tab doesn't have it. */
export function readSnapshot(ref, storage) {
    if (!ref) return null;
    const entry = memory.get(ref) || read(storage).find((e) => e?.ref === ref && Array.isArray(e.ids));
    return entry ? Object.assign(new Set(entry.ids), { ref: entry.ref, kind: entry.kind, camera: entry.camera, anchor: entry.anchor }) : null;
}

export const isSnapshotRef = (ref) => /^[a-z0-9]{4,12}$/.test(String(ref || ''));
export const _forgetSnapshots = () => memory.clear(); // tests: a reload
