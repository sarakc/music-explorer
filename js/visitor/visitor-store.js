// The visitor's latest map in this browser's IndexedDB (`music-explorer-yours`): a
// cache of their own file, worthless if lost. Store `map` holds the map (key `latest`)
// and the file's source records (key `source`, read only to adjust the reading); store
// `profiles` holds the profile each shape of file was read with, by shape, so the next
// file of that shape reads the same way. Every call resolves (false or null) and never
// rejects, storage blocked or not. A map of another format or engine version is dropped.
import { VISITOR_DB, VISITOR_STORE, VISITOR_KEY, hasStoredMap } from '../visitor-entry.js';
import { MAP_FORMAT } from './map-format.js';
import { ENGINE_VERSION } from '../similarity/config.js';

export { hasStoredMap };

export const SOURCE_KEY = 'source';
export const PROFILES_STORE = 'profiles';
const VERSION = 2;

const factory = () => { try { return globalThis.indexedDB ?? null; } catch { return null; } };

// The open database, or null.
function open() {
  return new Promise((resolve) => {
    try {
      const idb = factory();
      if (!idb) { resolve(null); return; }
      const req = idb.open(VISITOR_DB, VERSION);
      req.onupgradeneeded = () => {
        for (const name of [VISITOR_STORE, PROFILES_STORE]) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

// Runs `fn(tx)` in one transaction over `stores`; resolves the request's result it returns (or true), or `fallback`.
async function withStores(stores, mode, fn, fallback) {
  const db = await open();
  if (!db) return fallback;
  return new Promise((resolve) => {
    let result = fallback;
    const done = (v) => { try { db.close(); } catch { /* closed */ } resolve(v); };
    try {
      const tx = db.transaction(stores, mode);
      const req = fn(tx);
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => done(mode === 'readwrite' ? true : result);
      tx.onerror = () => done(fallback);
      tx.onabort = () => done(fallback);
    } catch { done(fallback); }
  });
}

/**
 * saveMap(map, { source, kept }) => Promise<boolean>: true once the map is stored, with the
 * file's source records and the profile kept for its shape (`kept`: { key, profile, filled, fits }).
 */
export async function saveMap(map, { source = null, kept = null } = {}) {
  const stores = kept ? [VISITOR_STORE, PROFILES_STORE] : [VISITOR_STORE];
  return (await withStores(stores, 'readwrite', (tx) => {
    const s = tx.objectStore(VISITOR_STORE);
    s.put(map, VISITOR_KEY);
    if (source) s.put(source, SOURCE_KEY); else s.delete(SOURCE_KEY);
    if (kept) tx.objectStore(PROFILES_STORE).put(kept, kept.key);
    return null;
  }, false)) === true;
}

/**
 * replaceMap(map) => Promise<boolean>: the stored map replaced by `map` in one put, and nothing
 * else under the database touched (Tune's Keep: the source records and kept profiles stay, and
 * a closed tab leaves the old map whole).
 */
export async function replaceMap(map) {
  return (await withStores([VISITOR_STORE], 'readwrite', (tx) => { tx.objectStore(VISITOR_STORE).put(map, VISITOR_KEY); return null; }, false)) === true;
}

/** forgetMap() => Promise<void>: the stored map, its source records, the kept profiles and the database, gone. */
export async function forgetMap() {
  try {
    const idb = factory();
    if (!idb) return;
    await new Promise((resolve) => {
      const req = idb.deleteDatabase(VISITOR_DB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  } catch { /* nothing stored */ }
}

/** loadMap() => Promise<VisitorMap | null>; a map of another format or engine is forgotten. */
export async function loadMap() {
  if (!(await hasStoredMap())) return null;
  const map = await withStores([VISITOR_STORE], 'readonly', (tx) => tx.objectStore(VISITOR_STORE).get(VISITOR_KEY), null);
  if (!map) return null;
  if (map.format !== MAP_FORMAT || map.engine !== ENGINE_VERSION) { await forgetMap(); return null; }
  return map;
}

/** loadSource() => Promise<source | null>: the stored map's source records. */
export async function loadSource() {
  if (!(await hasStoredMap())) return null;
  return (await withStores([VISITOR_STORE], 'readonly', (tx) => tx.objectStore(VISITOR_STORE).get(SOURCE_KEY), null)) ?? null;
}

/** loadKept() => Promise<keptRecord[]>: the profiles kept by shape (none without a stored map's database). */
export async function loadKept() {
  if (!(await hasStoredMap())) return [];
  const all = await withStores([PROFILES_STORE], 'readonly', (tx) => tx.objectStore(PROFILES_STORE).getAll(), null);
  return Array.isArray(all) ? all : [];
}
