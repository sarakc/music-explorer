// Music picked for this device: what is picked, what is here, and the one transfer at a time that brings it
// (docs/guide/offline.md). Nothing is ever fetched that wasn't picked. The audio is the library's own, from the
// address the player uses (`/api/library/audio`), on the listening copy too.
import { PIECE, allRows, putRow, putRows, putPiece, restartRow, removeRows, removeAll } from './music-store.js';

const ROOM = 50 * 1e6; // left free on the device
const AGAIN_MS = [2_000, 5_000, 15_000, 60_000];
export const REFUSED = Object.freeze({ 403: 'Outside the library folders', 404: 'File not found', 415: 'Not a format that plays', 416: 'The file is empty' });

export const audioUrl = (path) => `/api/library/audio?path=${encodeURIComponent(path)}`;
const pathOf = (track) => String(track?.local_path || track?.path || track?.file || '').trim();
const by = (row, who) => row.by?.includes(who);

export class Music {
    constructor({ fetchImpl = (...a) => globalThis.fetch(...a), store = { allRows, putRow, putRows, putPiece, restartRow, removeRows, removeAll }, estimate = () => globalThis.navigator?.storage?.estimate?.(), locks = globalThis.navigator?.locks, channel = null, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
        Object.assign(this, { fetchImpl, store, estimate, locks, channel, wait, now, rows: new Map(), listeners: new Set(), running: null, stopped: '', active: null, tries: 0, loaded: null });
        if (channel) channel.onmessage = () => { this.loaded = null; this.load(); };
    }

    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    _changed({ tell = true } = {}) { for (const fn of this.listeners) { try { fn(this); } catch (err) { console.error('[music]', err); } } if (tell) this.channel?.postMessage('changed'); }

    load() {
        return (this.loaded ||= this.store.allRows().then((rows) => { this.rows = new Map(rows.map((r) => [r.path, r])); this._changed({ tell: false }); }, (err) => { this.loaded = null; console.warn('[music] not read:', err.message); }));
    }

    /** Is the whole track here? Answered at once, from what was read at the open. */
    has(track) { return this.rows.get(pathOf(track))?.state === 'done'; }
    any() { for (const r of this.rows.values()) if (r.state === 'done') return true; return false; }
    picked(track) { return this.rows.has(pathOf(track)); }

    /** { count, done, waiting, failed, bytes, stopped, active } */
    summary() {
        const rows = [...this.rows.values()], of = (state) => rows.filter((r) => r.state === state).length;
        return { count: rows.length, done: of('done'), waiting: of('waiting'), failed: of('failed'), bytes: rows.reduce((n, r) => n + (r.got || 0), 0), stopped: this.stopped, active: this.active && this.rows.get(this.active) || null };
    }

    /** Picks `tracks` for `who` ('track', or a playlist's key). Answers how many are new here. */
    async add(tracks, who = 'track') {
        await this.load();
        const put = [];
        let added = 0;
        for (const t of tracks) {
            const path = pathOf(t), had = this.rows.get(path);
            if (!path) continue;
            if (!had) added++;
            const row = had ? { ...had, by: [...new Set([...(had.by || []), who])], ...(had.state === 'failed' ? { state: 'waiting', why: '' } : {}) }
                : { path, id: String(t.id), title: t.title || '', artist: t.artist || '', by: [who], state: 'waiting', why: '', size: 0, got: 0, pieces: 0, type: '', tag: '', at: this.now() + put.length / 1000 };
            put.push(row);
        }
        if (put.length) await this.store.putRows(put);
        for (const r of put) this.rows.set(r.path, r);
        this._changed();
        this.start();
        return added;
    }

    /** Takes `tracks` off this device; with a playlist's key, only those nothing else picked. */
    async remove(tracks, who = null) {
        await this.load();
        const gone = [], kept = [];
        for (const t of tracks) {
            const row = this.rows.get(typeof t === 'string' ? t : pathOf(t));
            if (!row || (who && !by(row, who))) continue;
            const left = who ? row.by.filter((w) => w !== who) : [];
            if (left.length) kept.push({ ...row, by: left }); else gone.push(row.path);
        }
        for (const p of gone) this.rows.delete(p);
        for (const r of kept) this.rows.set(r.path, r);
        if (gone.includes(this.active)) this.abort?.abort();
        if (kept.length) await this.store.putRows(kept);
        if (gone.length) await this.store.removeRows(gone);
        // A piece on its way as this ran may have been written after it.
        await this.settling?.catch(() => {});
        if (gone.length) await this.store.removeRows(gone.filter((p) => !this.rows.has(p)));
        if (this.stopped === 'full') { this.stopped = ''; this.start(); }
        this._changed();
        return gone.length;
    }

    async clear() {
        this.rows.clear(); this.abort?.abort(); this.stopped = '';
        await this.settling?.catch(() => {});
        await this.store.removeAll();
        this.loaded = null;
        this._changed();
    }

    /** Goes on with whatever is waiting: after a pick, an open, a connection back, or Retry. One transfer for all tabs. */
    start({ retry = false } = {}) {
        if (this.running) { if (retry) this.wake?.(); return this.running; }
        if (retry) { this.tries = 0; }
        this.stopped = '';
        const run = () => this._run();
        return (this.running = (async () => {
            await this.load();
            if (retry) for (const r of this.rows.values()) if (r.state === 'failed') { const next = { ...r, state: 'waiting', why: '' }; this.rows.set(r.path, next); await this.store.putRow(next); }
            if (![...this.rows.values()].some((r) => r.state === 'waiting')) return;
            if (this.locks) await this.locks.request('unified-music', run); else await run();
        })().catch((err) => { this.stopped = err.name === 'QuotaExceededError' ? 'full' : 'error'; console.warn('[music] stopped:', err.message); })
            .finally(() => {
                this.running = null; this.active = null; this._changed();
                // Picked just as this run ended.
                if (!this.stopped && [...this.rows.values()].some((r) => r.state === 'waiting')) this.start();
            }));
    }

    /** The server may be back: a wait ends now, or what was left waiting starts. */
    resume() { if (this.running) this.wake?.(); else if (this.stopped !== 'full') this.start(); }

    async _run() {
        // Another tab may have brought some while this one waited its turn.
        this.loaded = null; await this.load();
        for (;;) {
            const row = [...this.rows.values()].filter((r) => r.state === 'waiting').sort((a, b) => a.at - b.at)[0];
            if (!row) return;
            this.active = row.path;
            this._changed({ tell: false });
            const end = await (this.settling = this._bring(row));
            this.settling = null;
            if (end === 'full') { this.stopped = 'full'; return; }
            if (end === 'away') {
                // Waited for a little longer each time; a connection back or Retry cuts it short.
                this.stopped = 'away'; this._changed({ tell: false });
                await Promise.race([this.wait(AGAIN_MS[Math.min(this.tries++, AGAIN_MS.length - 1)]), new Promise((r) => { this.wake = r; })]);
                this.stopped = '';
            } else this.tries = 0;
        }
    }

    /** One track, piece by piece from where it was left. → 'done' | 'failed' | 'gone' | 'away' | 'full' */
    async _bring(from) {
        let row = from;
        const keep = async (change) => { row = { ...row, ...change }; if (this.rows.has(row.path)) { this.rows.set(row.path, row); await this.store.putRow(row); } };
        const again = async () => { row = { ...row, size: 0, got: 0, pieces: 0, tag: '' }; await this.store.restartRow(row); this.rows.set(row.path, row); };
        while (this.rows.has(row.path)) {
            const abort = this.abort = new AbortController(), at = row.pieces * PIECE;
            let res, buffer;
            try {
                res = await this.fetchImpl(audioUrl(row.path), { headers: { Range: `bytes=${at}-${at + PIECE - 1}` }, signal: abort.signal, cache: 'no-store' });
                if (REFUSED[res.status] && !(res.status === 416 && at)) { await keep({ state: 'failed', why: REFUSED[res.status] }); return 'failed'; }
                if (res.status === 416) { await again(); continue; }
                if (res.status !== 206) { res.body?.cancel().catch(() => {}); return this.rows.has(row.path) ? 'away' : 'gone'; }
                buffer = await res.arrayBuffer();
            } catch { return this.rows.has(row.path) ? 'away' : 'gone'; }
            const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1] || 0);
            const tag = res.headers.get('etag') || res.headers.get('last-modified') || '';
            // The file changed since its first piece: two files' pieces never make one track.
            if (row.pieces && (size !== row.size || tag !== row.tag)) { await again(); continue; }
            // Cut short without an error: asked for again.
            if (!size || buffer.byteLength !== Math.min(PIECE, size - at)) return 'away';
            if (!row.pieces && !(await this._room(size))) return 'full';
            if (!this.rows.has(row.path)) return 'gone';
            const got = at + buffer.byteLength, done = got === size;
            const next = { ...(this.rows.get(row.path) || row), size, tag, type: res.headers.get('content-type') || '', got, pieces: row.pieces + 1, state: done ? 'done' : 'waiting' };
            try { await this.store.putPiece(next, row.pieces, buffer); } catch (err) { if (err?.name === 'QuotaExceededError') return 'full'; throw err; }
            if (!this.rows.has(row.path)) return 'gone';
            row = next; this.rows.set(row.path, row);
            this._changed({ tell: done });
            if (done) return 'done';
        }
        return 'gone';
    }

    async _room(size) {
        const e = await Promise.resolve(this.estimate()).catch(() => null);
        return !e?.quota || e.quota - (e.usage || 0) > size + ROOM;
    }
}

// (`unref`: in node, an open channel would keep a finished test running.)
const makeChannel = () => { try { const c = new BroadcastChannel('unified-music'); c.unref?.(); return c; } catch { return null; } };
let one = null;
/** This page's own. */
export const music = () => (one ||= new Music({ channel: makeChannel() }));

// What the player asks, at once: is this track here, and is it the only kind that plays now?
let away = false;
export const setMusicAway = (next) => { away = next; };
export const onDevice = (track) => Boolean(one?.has(track));
/**
 * Away from the server, and this track is not one of those picked for the device. With none picked nothing is
 * told apart: the player waits for the server, as it does when it restarts.
 */
export const notOnDevice = (track) => away && Boolean(one?.any()) && !onDevice(track);

const count = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'track' : 'tracks'}`;
/** Picks tracks for this device and says so. `who`: a playlist's key, when a playlist was picked. */
export async function bring(app, tracks, who) {
    const added = await music().add(tracks, who);
    app.showNotification?.(added ? `Downloading ${count(added)}` : 'Already picked for this device', added ? 'success' : 'info');
}
/** Takes them off, and says what went. */
export async function takeOff(app, tracks, who) {
    const gone = await music().remove(tracks, who);
    app.showNotification?.(gone ? `Removed ${count(gone)} from this device` : 'Kept: picked elsewhere too', 'info');
}
