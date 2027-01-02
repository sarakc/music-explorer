// The record of places (docs/guide/navigation-and-phone.md): one entry per
// history step of this tab, with its depth, id, address, name and the place's state. It
// answers what Back is called, whether there is a step back or forward, and what a place
// looked like when it was left. The rules are pure; RouteLedger keeps them over
// `history.state` (the stamp) and `sessionStorage` (the entries).

export const LEDGER_MAX = 200;
const KEY = 'umm.ledger';
/** What may differ between two steps of one name, in the order Back names it. */
const PARTS = ['filter', 'fav', 'chart', 'mode'];

export const emptyLedger = () => ({ current: null, entries: [] });

const at = (ledger, depth) => ledger.entries.find((e) => e.depth === depth) || null;
const currentEntry = (ledger) => (ledger.current == null ? null : at(ledger, ledger.current));

/** The record's part of a history entry's state, or null when it has none. */
export function stampOf(state) {
    return Number.isInteger(state?.ummDepth) && typeof state.ummId === 'string' ? { ummDepth: state.ummDepth, ummId: state.ummId } : null;
}

/**
 * Open a history entry. `stamp` is the entry's own (null for a step nobody stamped yet),
 * `loaded` says this is the first entry opened since the page loaded.
 * Returns the ledger, the stamp to write on the entry, the entry, and what happened:
 * `new` (a fresh place), `return` (Back, Forward or a reload: restore it) or `same`.
 */
export function arrive(ledger, { stamp, address, newId, loaded = false }) {
    const known = stampOf(stamp);
    if (known) {
        const entry = at(ledger, known.ummDepth);
        if (entry?.id === known.ummId) {
            if (!loaded && ledger.current === entry.depth) return { ledger, stamp: known, entry, kind: 'same' };
            return { ledger: { ...ledger, current: entry.depth }, stamp: known, entry, kind: 'return' };
        }
        // Stamped, but not by this record (a copied tab, a cleared record, a step older than it
        // holds). Another id at that depth means the record is another history's: start over.
        const fresh = { depth: known.ummDepth, id: known.ummId, address, name: '' };
        const entries = entry ? [fresh] : [...ledger.entries, fresh].sort((a, b) => a.depth - b.depth);
        return { ledger: { current: fresh.depth, entries }, stamp: known, entry: fresh, kind: 'new' };
    }
    const depth = (ledger.current ?? -1) + 1;
    const entry = { depth, id: newId, address, name: '' };
    // An unstamped page load: the step behind it may not be the app's.
    if (loaded) entry.root = true;
    const entries = [...ledger.entries.filter((e) => e.depth < depth), entry].slice(-LEDGER_MAX);
    return { ledger: { current: depth, entries }, stamp: { ummDepth: depth, ummId: entry.id }, entry, kind: 'new' };
}

const patch = (ledger, change) => {
    if (!currentEntry(ledger)) return ledger;
    return { ...ledger, entries: ledger.entries.map((e) => (e.depth === ledger.current ? change(e) : e)) };
};

/** The current entry's address, name and the parts Back can name it by. */
export function describe(ledger, { address, name, parts }) {
    return patch(ledger, (e) => ({ ...e, address: address ?? e.address, name: name ?? e.name, ...(parts ? { parts } : {}) }));
}

/** Keep the current place's state on its entry. */
export const saveState = (ledger, state) => patch(ledger, (e) => ({ ...e, state }));

export function canBack(ledger) {
    const cur = currentEntry(ledger);
    return Boolean(cur) && !cur.root && cur.depth > 0;
}

export const canForward = (ledger) => ledger.current != null && Boolean(at(ledger, ledger.current + 1));

/** What Back is called: the place behind, and what differs there when it has this place's name.
 *  An unset filter, ☆ or chart reads "all"; a place with no Table | Map (a page, behind its own map) is its name alone. */
export function backName(ledger) {
    const cur = currentEntry(ledger), prev = cur && at(ledger, cur.depth - 1);
    if (!prev?.name) return 'Back';
    if (prev.name !== cur.name) return prev.name;
    const key = PARTS.find((k) => (prev.parts?.[k] || '') !== (cur.parts?.[k] || ''));
    const part = key ? prev.parts?.[key] || (key === 'mode' ? '' : 'all') : '';
    return part ? `${prev.name} · ${part}` : prev.name;
}

/** How many steps back the nearest earlier entry that `match`es is, walking only entries `within`
 *  the same kind of place; 0 when there is none. */
export function stepsBack(ledger, match, within = () => true) {
    let entry = currentEntry(ledger);
    while (entry && !entry.root) {
        entry = at(ledger, entry.depth - 1);
        if (!entry || !within(entry)) return 0;
        if (match(entry)) return ledger.current - entry.depth;
    }
    return 0;
}

const randomId = () => Math.random().toString(36).slice(2, 10);

/** The record over this tab's history and session storage. */
export class RouteLedger {
    constructor({ win = globalThis, newId = randomId } = {}) {
        this.win = win;
        this.newId = newId;
        this._loaded = true;
        this._listeners = new Set();
        this._ledger = this._read();
    }

    _read() {
        try {
            // A tab with one history entry is new: a record here was copied from the tab that opened it.
            if (!stampOf(this.win.history?.state) && this.win.history?.length <= 1) return emptyLedger();
            const raw = JSON.parse(this.win.sessionStorage?.getItem(KEY) || 'null');
            if (raw && Array.isArray(raw.entries)) return { current: Number.isInteger(raw.current) ? raw.current : null, entries: raw.entries.filter((e) => Number.isInteger(e?.depth) && typeof e.id === 'string') };
        } catch (_) { /* unreadable: start over */ }
        return emptyLedger();
    }

    _set(ledger) {
        if (ledger === this._ledger) return;
        this._ledger = ledger;
        try { this.win.sessionStorage?.setItem(KEY, JSON.stringify(ledger)); } catch (_) { /* full or blocked: the record lives for this page */ }
        for (const fn of this._listeners) fn();
    }

    /** Open the history entry the browser is on. `leaving()` gives the state of the place being
     *  left, asked for only when this is another entry. Returns { kind, state }. */
    arrive({ leaving } = {}) {
        const { history, location } = this.win;
        if (!history) return { kind: 'same', state: undefined };
        const loaded = this._loaded;
        const next = arrive(this._ledger, { stamp: history.state, address: location?.hash || '', newId: this.newId(), loaded });
        if (next.kind === 'same') return { kind: 'same', state: undefined };
        this._loaded = false;
        let ledger = next.ledger;
        if (leaving && !loaded && this._ledger.current != null) {
            // The place left keeps its state, unless the new step just dropped it.
            const left = saveState(this._ledger, leaving());
            const kept = at(left, this._ledger.current);
            if (kept && at(ledger, kept.depth)?.id === kept.id) ledger = { ...ledger, entries: ledger.entries.map((e) => (e.depth === kept.depth ? { ...e, state: kept.state } : e)) };
        }
        if (!stampOf(history.state)) history.replaceState({ ...(history.state || {}), ...next.stamp }, '', location?.href);
        this._set(ledger);
        return { kind: next.kind, state: next.kind === 'return' ? next.entry.state : undefined };
    }

    /** After a `history.pushState` that copied the state it was pushed from: a new step. */
    pushed() {
        const { history, location } = this.win;
        const { ummDepth: _depth, ummId: _id, ...rest } = history.state || {};
        history.replaceState(rest, '', location?.href);
        return this.arrive();
    }

    /** The current entry's address (the address bar's), name and parts. */
    describe({ name, parts } = {}) { this._set(describe(this._ledger, { address: this.win.location?.hash || '', name, parts })); }

    /** Keep the current place's state (the page is going away). */
    save(state) { this._set(saveState(this._ledger, state)); }

    /** The stamp to carry onto a state that replaces this entry's. */
    stamp() { return stampOf(this.win.history?.state); }

    entries() { return this._ledger.entries; }
    current() { return currentEntry(this._ledger); }
    canBack() { return canBack(this._ledger); }
    canForward() { return canForward(this._ledger); }
    backName() { return backName(this._ledger); }
    stepsBack(match, within) { return stepsBack(this._ledger, match, within); }
    back() { this.win.history.back(); }
    forward() { this.win.history.forward(); }
    go(n) { this.win.history.go(n); }

    onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
}

let shared = null;
/** The one record this page keeps. */
export const places = () => (shared ||= new RouteLedger());
