// The music picked for this device (docs/guide/offline.md), in the browser's IndexedDB. Read by the page
// (music.js) and by the service worker (web/sw.js), which plays it. A track is its row and its audio cut
// in pieces: each piece and the row's count of them are written together, so a transfer cut
// short goes on from the last piece written, and half a piece is never kept.
//
// row: { path, id, title, artist, by: [who picked it], state: 'waiting' | 'done' | 'failed', why, size, got, pieces, type, tag, at }
export const DB = 'unified-music';
export const PIECE = 1024 * 1024;

const open = (idb = globalThis.indexedDB) => new Promise((resolve, reject) => {
    if (!idb) { reject(new Error('This browser keeps nothing')); return; }
    const req = idb.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('tracks', { keyPath: 'path' }); req.result.createObjectStore('pieces'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Another tab holds the older store'));
});

/** `fn(tracks, pieces)` in one transaction; resolves what its request found once everything is written. */
async function within(mode, fn) {
    const db = await open();
    // Another tab removing the whole store is not held up by this one.
    db.onversionchange = () => db.close();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(['tracks', 'pieces'], mode);
            const req = fn(tx.objectStore('tracks'), tx.objectStore('pieces'));
            tx.oncomplete = () => resolve(req?.result);
            tx.onerror = tx.onabort = () => reject(tx.error || req?.error || new Error('Not stored'));
        });
    } finally { db.close(); }
}
const pieces = (path, from = 0, to = Infinity) => IDBKeyRange.bound([path, from], [path, to]);

export const allRows = () => within('readonly', (t) => t.getAll());
export const getRow = (path) => within('readonly', (t) => t.get(path));
export const putRow = (row) => within('readwrite', (t) => t.put(row));
export const putRows = (rows) => within('readwrite', (t) => { for (const r of rows) t.put(r); });
/** A piece and the row that counts it, or neither. */
export const putPiece = (row, n, buffer) => within('readwrite', (t, p) => { p.put(buffer, [row.path, n]); t.put(row); });
export const readPiece = (path, n) => within('readonly', (t, p) => p.get([path, n]));
/** The track from its start again: its pieces gone, its row as given. */
export const restartRow = (row) => within('readwrite', (t, p) => { p.delete(pieces(row.path)); t.put(row); });
export const removeRows = (paths) => within('readwrite', (t, p) => { for (const path of paths) { t.delete(path); p.delete(pieces(path)); } });

/** Everything gone, the store with it. */
export const removeAll = () => new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { resolve(); return; }
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    // Whoever still reads lets go (onversionchange); the removal then goes through by itself.
    req.onblocked = () => {};
});

/** One byte range of `Range`, as the server reads it: { start, end }, null for the whole, false when it can't be met. */
export function rangeOf(header, size) {
    if (!header) return null;
    const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!m || (!m[1] && !m[2])) return false;
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    return start >= size || start > end ? false : { start, end };
}

/** The kept track as the server would answer, a piece in memory at a time; null when it is not all here. */
export async function answerKept(path, rangeHeader) {
    const row = await getRow(path).catch(() => null);
    if (row?.state !== 'done') return null;
    const range = rangeOf(rangeHeader, row.size);
    if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${row.size}` } });
    const { start, end } = range || { start: 0, end: row.size - 1 };
    let at = start;
    const body = new ReadableStream({
        async pull(out) {
            if (at > end) { out.close(); return; }
            const n = Math.floor(at / PIECE), from = at - n * PIECE;
            const buffer = await readPiece(path, n);
            if (!buffer) { out.error(new Error('A piece is missing')); return; }
            const part = new Uint8Array(buffer, from, Math.min(buffer.byteLength - from, end - at + 1));
            at += part.byteLength;
            out.enqueue(part);
        },
    }, { highWaterMark: 0 });
    return new Response(body, {
        status: range ? 206 : 200,
        headers: { 'Content-Type': row.type || 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store', ...(range ? { 'Content-Range': `bytes ${start}-${end}/${row.size}` } : {}) },
    });
}
