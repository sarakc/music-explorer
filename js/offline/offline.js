// The page's side of opening without the server (docs/guide/offline.md): it starts the service worker
// (web/sw.js) once the app is open, asks it to bring the device's copy up to date when nothing else is
// going on, and says when what is on screen comes from that copy.
import { VIEWER } from '../viewer-profile.js';
import { dayTimeText } from '../dates.js';
import { music, setMusicAway } from './music.js';
import { Changes } from './changes.js';
import { reviewChanges, sentWords, toReview } from './changes-review.js';
import { setThrough } from '../db-client.js';
import { canEdit, capabilitiesNow, loadCapabilities, onCapabilities } from '../capabilities.js';
import { deviceName } from '../playback-device.js';

const OFF_KEY = 'umm.offline'; // 'off' when this device keeps nothing
const FILL_AFTER_MS = 4_000, RETRY_MS = 60_000, AGAIN_AFTER_MS = 5 * 60_000, LOOK_MS = 15_000;

const workers = () => globalThis.navigator?.serviceWorker;
export const offlinePossible = () => !VIEWER && Boolean(workers()) && globalThis.isSecureContext !== false;
export const offlineOn = () => { try { return offlinePossible() && localStorage.getItem(OFF_KEY) !== 'off'; } catch { return false; } };

/** Asks the worker; null when there is none or it does not answer. */
export async function askWorker(ask, { ms = 120_000 } = {}) {
    const reg = await workers()?.getRegistration('/').catch(() => null);
    const worker = reg?.active;
    if (!worker) return null;
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const timer = setTimeout(() => resolve(null), ms);
        port1.onmessage = ({ data }) => { clearTimeout(timer); port1.close(); resolve(data?.error ? null : data.value); };
        worker.postMessage({ ask }, [port2]);
    });
}

/** The words over the page: what it shows is the device's copy, or the server is back; on a listening copy, that. Empty: nothing to say. */
export function offlineWords({ away, wasAway, openedAway, keptAt, waiting = 0, unsent = 0, refused = 0, listening = false, main = null }, now = new Date()) {
    const changes = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'change' : 'changes'}`;
    if (away) {
        // Today's copy by its time alone.
        const at = dayTimeText(keptAt), today = dayTimeText(now).split(', ')[0];
        const words = at ? `Offline · as of ${at.startsWith(`${today}, `) ? at.slice(today.length + 2) : at}` : 'Offline';
        return { text: unsent ? `${words} · ${changes(unsent)} to send` : words, reload: false };
    }
    if (refused) return { text: `${changes(refused)} not sent: see Settings`, reload: false };
    if (wasAway && openedAway) return { text: 'Online again', reload: true };
    if (waiting) return { text: `Downloading · ${waiting.toLocaleString('en-US')} left`, reload: false };
    // With the main Mac behind the copy: why nothing can be edited, or that a reload is all it takes.
    if (listening && main === 'here') return { text: 'Your Mac is back', reload: true };
    return { text: !listening ? '' : main === 'away' ? 'Listening copy · your Mac is away' : 'Listening copy', reload: false };
}

class Offline {
    constructor() { Object.assign(this, { away: false, wasAway: false, openedAway: false, keptAt: null, filledAt: 0, timer: null, started: false }); this.listeners = new Set(); }

    /** From the first moment of an open: is what it draws from the device's copy? Needs no worker started here. */
    watch({ notify = null, onAway = null, onSent = null, title = undefined } = {}) {
        Object.assign(this, { notify, onAway, onSent, title });
        // Whether this is a listening copy is known with the capabilities, kept copy or not.
        this.offCaps ||= onCapabilities(() => this._paint());
        if (offlineOn()) this._changes();
        if (this.watching || !offlineOn() || !workers().controller) return;
        this._music();
        this._listen();
        askWorker('status', { ms: 5_000 }).then((status) => { if (status?.away) { this.openedAway = true; this._kept(status); } });
    }

    _listen() {
        if (this.watching) return;
        this.watching = true;
        workers().addEventListener('message', this._heard = ({ data }) => {
            if (data?.type === 'unified-away') this._setAway(data.away);
            if (data?.type === 'unified-kept') this._kept(data);
        });
        workers().startMessages?.();
    }

    /** `fn(status)` each time the copy is brought up to date; returns the unsubscribe. */
    onKept(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    /** Once the app is open: the worker, then the copy brought up to date behind whatever is on screen. */
    async start() {
        if (this.started || !offlineOn()) return;
        this.started = true;
        this._listen();
        this._music();
        this._changes();
        document.addEventListener('visibilitychange', this._seen = () => {
            // A copy whose main Mac was away: is it back?
            if (document.visibilityState === 'visible' && !this.away && capabilitiesNow()?.states?.listening?.main === 'away') loadCapabilities();
            if (document.visibilityState === 'visible') { if (this.away) askWorker('probe'); else { music().resume(); changes.send(); } }
            else if (!this.away && Date.now() - this.filledAt > AGAIN_AFTER_MS) this.fill();
        });
        addEventListener('online', this._online = () => { askWorker('probe'); music().resume(); changes.send(); });
        addEventListener('offline', this._offline = () => askWorker('probe'));
        try {
            await workers().register('/sw.js', { type: 'module', scope: '/', updateViaCache: 'none' });
            await workers().ready;
        } catch (err) { console.warn('[offline] no worker:', err.message); return; }
        const status = await askWorker('status', { ms: 5_000 });
        if (status) { if (status.away) this.openedAway = true; this._kept(status); }
        setTimeout(() => { this.fill(); if (!this.away) changes.send(); this._askReview(); }, FILL_AFTER_MS);
    }

    /** Changes made without the server: every read and write of the database goes by them from here on. */
    _changes() {
        if (this.offChanges) return;
        setThrough((request, go) => changes.through(request, go));
        this.offChanges = changes.onChange(() => this._paint());
        changes.onSent = (told) => {
            // Something is still here and nobody refused it: the server is away again.
            clearTimeout(this.sendAgain);
            if (told.left && ![...changes.rows.values()].some((r) => r.why)) askWorker('probe').then(() => { if (!this.away) this.sendAgain = setTimeout(() => changes.send(), LOOK_MS); });
            const words = sentWords(told);
            if (!words) return;
            this.onSent?.(); this.fill();
            this.notify?.(words.text, words.type, words.review ? { action: { label: 'Review', run: () => this.review() } } : {});
        };
        changes.load().then(() => this._paint());
    }

    review() { return reviewChanges({ title: this.title, notify: this.notify, after: () => { this.onSent?.(); this.fill(); } }).catch((err) => this.notify?.(`Not opened: ${err.message}`, 'error')); }

    /** Gigs both sides changed, left from another time: said once an open. */
    async _askReview() {
        if (this.away || !canEdit()) return;
        const n = (await toReview().catch(() => [])).length;
        if (n) this.notify?.(`${n === 1 ? 'A gig was' : `${n} gigs were`} changed offline and in Unified`, 'info', { action: { label: 'Review', run: () => this.review() } });
    }

    /** The music picked for this device: read, and what is still to come goes on. */
    _music() {
        if (this.offMusic) return;
        const m = music();
        let said = '';
        this.offMusic = m.onChange(() => {
            this._paint();
            const { stopped, waiting, done, failed } = m.summary();
            if (stopped === 'full' && said !== 'full') this.notify?.('Downloads stopped: this device is full', 'error');
            else if (this.bringing && !waiting) this.notify?.(failed ? `Downloaded, but ${failed} could not be: see Settings` : 'Downloaded to this device', failed ? 'error' : 'success');
            said = stopped; this.bringing = waiting > 0; this.done = done;
        });
        m.load().then(() => { if (this.away && m.any()) this.onAway?.(); if (!this.away && m.summary().waiting) m.start(); });
    }

    async fill() {
        this.filledAt = Date.now();
        const status = await askWorker('fill');
        if (status) this._kept(status);
        // Part of it could not be had (a map being built): once more in a minute.
        clearTimeout(this.retry);
        if (status?.failed.length && !status.away && this.started) this.retry = setTimeout(() => this.fill(), RETRY_MS);
        return status;
    }

    _kept(status) {
        this.keptAt = status.checkedAt || this.keptAt;
        this.status = status;
        if (status.away !== this.away) this._setAway(status.away); else this._paint();
        for (const fn of this.listeners) fn(status);
    }

    _setAway(away) {
        if (away) this.wasAway = true;
        const back = this.away && !away;
        const turned = this.away !== away;
        this.away = away;
        setMusicAway(away);
        // Rows say which music is here only when some is.
        if (turned && music().any()) this.onAway?.();
        if (back) { music().resume(); changes.send(); }
        clearInterval(this.timer);
        if (away) this.timer = setInterval(() => { if (document.visibilityState === 'visible') askWorker('probe'); }, LOOK_MS);
        if (back && !this.openedAway) this.wasAway = false;
        this._paint();
    }

    _paint() {
        const { text, reload } = offlineWords({ ...this, listening: !VIEWER && !canEdit(), main: capabilitiesNow()?.states?.listening?.main, unsent: changes.size, refused: [...changes.rows.values()].filter((r) => r.why).length, waiting: music().running ? music().summary().waiting : 0 });
        let note = document.querySelector('.offline-note');
        if (!text) { note?.remove(); return; }
        if (!note) {
            note = document.createElement('div');
            note.className = 'offline-note';
            note.setAttribute('role', 'status');
            document.body.append(note);
        }
        if (note.dataset.text === text) return;
        note.dataset.text = text;
        note.textContent = text;
        if (reload) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Reload';
            button.addEventListener('click', () => location.reload());
            note.append(button);
        }
    }

    /** Keep a copy here, or not. Off removes everything kept and the worker with it. */
    async set(on) {
        if (on) { localStorage.removeItem(OFF_KEY); await this.start(); return this.fill(); }
        localStorage.setItem(OFF_KEY, 'off');
        await music().clear();
        await changes.drop();
        this.offChanges?.(); this.offChanges = null; setThrough(null);
        this.offMusic?.(); this.offMusic = null;
        await askWorker('clear', { ms: 30_000 });
        // The worker may be gone or never have started: the page can empty the same store.
        for (const n of await caches.keys()) if (n.startsWith('unified-')) await caches.delete(n);
        await (await workers().getRegistration('/'))?.unregister();
        if (this.started) {
            workers().removeEventListener('message', this._heard);
            document.removeEventListener('visibilitychange', this._seen);
            removeEventListener('online', this._online); removeEventListener('offline', this._offline);
        }
        clearTimeout(this.retry);
        this.wasAway = false;
        this._setAway(false);
        Object.assign(this, { started: false, watching: false, keptAt: null, status: null });
        return null;
    }
}

export const offline = new Offline();
const makeChannel = () => { try { const c = new BroadcastChannel('unified-changes'); c.unref?.(); return c; } catch { return null; } };
/** This page's own changes made without the server. The listening copy takes none. */
export const changes = new Changes({ state: () => ({ on: offlineOn() && canEdit(), away: offline.away }), channel: makeChannel(), device: () => deviceName() });
