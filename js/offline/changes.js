// Changes made without the server (docs/guide/offline.md#changes): favorites, and gigs and their playlists. Each is
// written to this device before anything says it is done, shown over what the device kept, and sent when
// the server is back. The server decides (server/routes/offline.js): this only remembers.
//
// db-client.js asks here for each read and write (`through`). While the server answers and nothing is waiting,
// every one goes straight on.
import { withMembership, sameGig } from './gig-changes.js';

const DB = 'unified-changes';
const LISTS = { gigs: '/gigs', favorites: '/favorites', favorite_marks: '/favorite_marks' };
const ONE = /^\/(gigs|favorites|favorite_marks)\/([^/]+)(?:\/(mutate|membership))?$/;
const DOWN = new Set([502, 503, 504]);
const copy = (v) => (v == null ? v : structuredClone(v));

function openDb() {
    return new Promise((resolve, reject) => {
        const req = globalThis.indexedDB?.open(DB, 1);
        if (!req) { reject(new Error('This browser keeps nothing')); return; }
        req.onupgradeneeded = () => req.result.createObjectStore('changes', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Another tab holds the older store'));
    });
}

/** The store: `edit(id, fn)` reads, changes and writes one row in one transaction (another tab may be at it too). */
export const idbStore = {
    async all() {
        const db = await openDb();
        try { return await new Promise((resolve, reject) => { const r = db.transaction('changes').objectStore('changes').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); } finally { db.close(); }
    },
    /** `fn(row | null)` gives the next row, or null for none. Resolves with it once it is on the disk. */
    async edit(id, fn) {
        const db = await openDb();
        try {
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('changes', 'readwrite', { durability: 'strict' }), rows = tx.objectStore('changes'), r = rows.get(id);
                let next = null, failed = null;
                r.onsuccess = () => {
                    try { next = fn(r.result || null); if (next) rows.put(next); else rows.delete(id); } catch (err) { failed = err; tx.abort(); }
                };
                tx.oncomplete = () => resolve(next);
                tx.onerror = tx.onabort = () => reject(failed || tx.error || new Error('Not stored'));
            });
        } finally { db.close(); }
    },
};

export class Changes {
    /** `state()` → { on, away }: may this device hold changes, and is the server away now? */
    constructor({ store = idbStore, state = () => ({ on: false, away: false }), fetchImpl = (...a) => globalThis.fetch(...a), locks = globalThis.navigator?.locks, channel = null, uuid = () => crypto.randomUUID(), now = Date.now, device = () => '' } = {}) {
        Object.assign(this, { store, state, fetchImpl, locks, channel, uuid, now, device, rows: new Map(), listeners: new Set(), seen: new Map(), sending: null, loaded: null });
        if (channel) channel.onmessage = () => { this.loaded = null; this.load().then(() => this._changed(false)); };
    }

    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    _changed(tell = true) { for (const fn of this.listeners) { try { fn(this); } catch (err) { console.error('[changes]', err); } } if (tell) this.channel?.postMessage('changed'); }
    get size() { return this.rows.size; }

    load() {
        return (this.loaded ||= this.store.all().then((rows) => { this.rows = new Map(rows.map((r) => [r.id, r])); }, (err) => { this.loaded = null; console.warn('[changes] not read:', err.message); }));
    }

    async _edit(id, fn) {
        const row = await this.store.edit(id, fn);
        if (row) this.rows.set(id, row); else this.rows.delete(id);
        this._changed();
        return row;
    }

    // ── between the app and the server ──

    /** `go(path?)` asks the server. Answers what db-client.js would have. */
    async through({ path, method, body }, go) {
        const list = Object.keys(LISTS).find((s) => LISTS[s] === path), one = ONE.exec(path);
        if (!list && !one) return go();
        await this.load();
        if (method === 'GET') return list ? this._list(list, await go()) : this._one(one[1], decodeURIComponent(one[2]), go);
        if (!one) return go();
        const [, store, raw, verb] = one, id = decodeURIComponent(raw), row = `${store}:${id}`;
        const change = store === 'gigs' ? (verb ? { gig: id, verb, body } : null) : !verb && (method === 'PUT' || method === 'DELETE') ? { mark: true, body } : null;
        const { on, away } = this.state();
        // Deleting a gig or a collection waits for the server; and a gig with changes still here is not deleted over them.
        if (!change || !on) {
            if (this.rows.has(row)) throw new Error(`db ${method} ${path} failed: 409 — Changes made offline are still to be sent`);
            return go();
        }
        if (away || this.rows.has(row)) return this._keep(store, id, change, go);
        try {
            const answer = await go();
            if (store === 'gigs' && answer?.gig) this._saw(answer.gig);
            this._freshen(store);
            return answer;
        } catch (err) {
            // No answer: it may even have been made. Sending it again is safe (the server compares).
            if (!(err instanceof TypeError) && !DOWN.has(err.status)) throw err;
            return this._keep(store, id, change, go, err);
        }
    }

    _saw(gig) { this.seen.set(String(gig.id), JSON.stringify(gig)); }

    /** The copy the device keeps follows a change made online, for an open without the server right after it. */
    _freshen(store) { clearTimeout(this.fresh); this.fresh = setTimeout(() => { this.fetchImpl(`/api/db${LISTS[store]}`).then((r) => r.body?.cancel()).catch(() => {}); }, 2_000); this.fresh.unref?.(); }

    _list(store, answer) {
        const mine = [...this.rows.values()].filter((r) => r.store === store);
        if (!mine.length) return answer;
        const by = new Map((answer.rows || []).map((r) => [String(r.id), r]));
        for (const r of mine) if (r.mine) by.set(r.item, copy(r.mine)); else by.delete(r.item);
        return { ...answer, rows: [...by.values()] };
    }

    async _one(store, id, go) {
        const held = this.rows.get(`${store}:${id}`);
        if (held) return { row: copy(held.mine) };
        let answer;
        if (!this.state().away) {
            try { answer = await go(); } catch (err) { if (!(err instanceof TypeError) && !DOWN.has(err.status)) throw err; }
        }
        // One record is not kept by itself: the kept list has it.
        answer ||= { row: ((await go(LISTS[store])).rows || []).find((r) => String(r.id) === id) || null };
        if (store === 'gigs' && answer.row) this._saw(answer.row);
        return answer;
    }

    /** Writes the change to this device. Throws, as a refused save does, when it cannot be kept. */
    async _keep(store, id, change, go, cause = null) {
        const row = `${store}:${id}`;
        const refuse = (status, why) => Object.assign(new Error(`db change ${store} ${id} failed: ${status} — ${why}`), { status });
        let base = null;
        if (!this.rows.has(row)) {
            // The version this change was made on: the one read last, else the kept list's.
            const known = store === 'gigs' && JSON.parse(this.seen.get(id) || 'null');
            if (known && Number(known.revision || 0) === Number(change.body?.expectedRevision || 0)) base = known;
            else { try { base = ((await go(LISTS[store])).rows || []).find((r) => String(r.id) === id) || null; } catch (err) { throw cause || err; } }
        }
        const kept = await this._edit(row, (had) => {
            const was = had ? had.mine : base, n = (had?.n || 0) + 1;
            let mine;
            if (change.mark) mine = change.body?.row || null;
            else {
                const { expectedRevision = 0, gig } = change.body;
                if (change.verb === 'membership' && !was) throw refuse(404, 'no such gig');
                if (Number(was?.revision || 0) !== Number(expectedRevision)) throw refuse(409, 'Gig changed. Refresh before editing.');
                mine = change.verb === 'membership' ? withMembership(was, change.body) : copy(gig);
                // Between two of the server's revisions: a record read before this change never passes for one after it.
                mine = { ...mine, revision: Math.floor(Number((had ? had.base : base)?.revision || 0)) + n / 1000, updatedAt: this.now() };
            }
            const from = had ? had.base : base;
            // Taken back before it was ever sent.
            if (!had?.sent && (store === 'gigs' ? from && sameGig(from, mine) : Boolean(from) === Boolean(mine))) return null;
            // The save that got no answer may have been made: it goes first, as it was, and what follows builds on it.
            const sent = had ? had.sent : cause ? { key: this.uuid(), base: from, mine, n } : null;
            return { id: row, store, item: id, name: mine?.name || was?.name || '', base: from, mine, n, at: had?.at || this.now(), sent, why: '' };
        }).catch((err) => { throw err.status ? err : new Error(`This device could not keep it (${err.message})`); });
        if (!this.state().away) this.send();
        const now = kept?.mine ?? (store === 'gigs' ? base : null);
        return store === 'gigs' ? { gig: copy(now) } : change.body?.row ? { row: now } : { removed: 1 };
    }

    // ── to the server ──

    /** Sends what is waiting, oldest first, one tab at a time. → { sent, review, gone, left } */
    send() {
        return (this.sending ||= (async () => {
            await this.load();
            const told = { sent: 0, review: 0, gone: 0, left: 0 };
            if (!this.rows.size) return told;
            const run = async () => {
                this.loaded = null; await this.load();
                for (const { id } of [...this.rows.values()].sort((a, b) => a.at - b.at)) if (!(await this._send(id, told))) break;
            };
            if (this.locks) await this.locks.request('unified-changes', run); else await run();
            told.left = this.rows.size;
            this.onSent?.(told);
            return told;
        })().finally(() => { this.sending = null; }));
    }

    /** One item until nothing of it is left. False: the server is away, stop. */
    async _send(id, told) {
        for (;;) {
            // The key and what goes with it are written first: an answer that never comes is asked for again, word for word.
            const row = await this._edit(id, (r) => r && { ...r, sent: r.sent || { key: this.uuid(), base: r.base, mine: r.mine, n: r.n } });
            if (!row) return true;
            const { key, base, mine } = row.sent, kind = row.store === 'gigs' ? 'gig' : 'mark';
            const clean = (g) => g && { ...g, revision: Math.floor(Number(g.revision || 0)) };
            let res, answer = null;
            try {
                res = await this.fetchImpl('/api/offline/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, kind, id: row.item, at: row.at, device: this.device(), ...(kind === 'gig' ? { base: clean(base), mine: clean(mine) } : { store: row.store, mine }) }) });
                answer = await res.json().catch(() => null);
            } catch { return false; }
            if (res.status >= 500) { if (!DOWN.has(res.status)) await this._why(id, answer?.error || `The server failed (${res.status})`); return false; }
            // Refused: it stays here, with the reason, until it is sent again or let go.
            if (!res.ok || !answer?.result) { await this._edit(id, (r) => r && { ...r, sent: null, why: answer?.error || `Refused (${res.status})` }); return true; }
            told[answer.result === 'review' ? 'review' : answer.result === 'gone' ? 'gone' : 'sent']++;
            if (answer.gig) this._saw(answer.gig);
            // What was changed again while this was on its way goes next, against what was sent.
            const left = await this._edit(id, (r) => (!r || r.n === r.sent?.n ? null : { ...r, base: r.sent.mine, sent: null }));
            if (!left) return true;
        }
    }
    _why(id, why) { return this._edit(id, (r) => r && { ...r, why }); }

    /** Lets go of what is waiting (all, or one), after a confirmation. */
    async drop(ids = [...this.rows.keys()]) { for (const id of ids) await this._edit(id, () => null); }
}
