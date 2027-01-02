// Around, resolved: the connections of the address's `focus` (AtlasData.focus, in pages) and the
// result they give (explore/results.js) within what the library lets through. Table, Map, Shuffle
// and Info all ask here with explicit input, so none of them reads another's screen. Each state reads as
// itself: loading (with the map's build), resolved, missing (the server doesn't know the centre: the
// address drops `focus`) and failed (the load error, with its retry).
import { AtlasData } from './graph/atlas-data.js';
import { evidenceOf } from './explore/relations.js';
import { layersOf, limitsOf, startingLayers } from './explore/layers.js';
import { chooseMembers, idsHeldBy, selectResults } from './explore/results.js';

/** A failed focus load as a state: the server not knowing the centre is `missing`, anything else `failed`. */
export const failedState = (err) => (err?.status === 404 ? { state: 'missing' } : { state: 'failed', error: err?.message || '' });

const choice = (layers, limits) => `${[...layers].join()}|${JSON.stringify(limits)}|${startingLayers().places}`;

export class AroundScope {
    constructor({ data = null } = {}) {
        this.data = data || new AtlasData();
        // Per list of eligible tracks (another filter, ☆ or library is another list): the asked key → the result.
        this._memo = new WeakMap();
        this._evidence = new Map(); // payload.focus.id → { payload, evidence }, with the pages read so far
    }

    /** The library as it is now: another one means its recorded relations are asked for again. */
    libraryIs(library) {
        if (!library || library === this._library) return;
        if (this._library) this.data.forgetFocuses?.();
        this._library = library;
    }

    _key(focus, { kind, layers, limits, snapshot }) { return `${focus}|${kind}|${choice(layers, limits)}|${snapshot?.ref || ''}`; }

    _input(opts) {
        return { kind: 'track', library: null, eligible: [], snapshot: null, ...opts, layers: opts.layers || layersOf(null), limits: opts.limits || limitsOf(null) };
    }

    /** Has the server's answer for `focus` been read, and is it still current? */
    has(focus) { const kept = this._evidence.get(focus); return Boolean(kept && this.data.holds?.(focus, kept.payload)); }

    /** What `focus` names ({ id, type, name }), once it has been read; else null. */
    centre(focus) { return this._evidence.get(focus)?.payload.focus || null; }

    /** The result, when it is known now; else null. */
    known(focus, opts = {}) {
        const input = this._input(opts);
        this.libraryIs(input.library);
        if (!this.has(focus)) return null;
        return this._memo.get(input.eligible)?.get(this._key(focus, input)) || null;
    }

    /** The focus's groups with every page its places need; null when `isAlive` went false. */
    async evidence(focus, { eligible = [], layers, limits = {}, isAlive = () => true, onBuilding = () => {} } = {}) {
        const payload = await this.data.focus(focus, { isAlive, onBuilding });
        if (!payload || !isAlive()) return null;
        if (!payload.focus) return { missing: true };
        return this.fill(this.keep(payload), { eligible, layers, limits, isAlive });
    }

    /** What is read of a payload's connections: its first pages, and those read since. */
    keep(payload) {
        const id = payload.focus.id;
        let kept = this._evidence.get(id);
        if (kept?.payload === payload) return kept;
        const from = evidenceOf(payload);
        kept = { payload, evidence: { ...from, groups: { ...from.groups } } };
        this._evidence.delete(id);
        this._evidence.set(id, kept);
        if (this._evidence.size > 40) this._evidence.delete(this._evidence.keys().next().value);
        return kept;
    }

    /** Read on until every group's places are filled or it ends; null when `isAlive` went false. */
    async fill(kept, { eligible = [], layers, limits, isAlive = () => true, can = null } = {}) {
        const held = idsHeldBy(eligible), on = can ? new Set(layers) : null;
        for (;;) {
            // `can`: the map's narrower rule (the kinds it draws), for the groups it draws only.
            const wants = chooseMembers({ evidence: kept.evidence, eligible: can || ((id) => held.has(id)), layers, limits }).wants.filter((g) => !on || on.has(g));
            if (!wants.length) return kept;
            await Promise.all(wants.map((g) => this.page(kept, g, { isAlive })));
            if (!isAlive()) return null;
        }
    }

    /** The next page of group `g`, read onto what is kept. */
    async page(kept, g, { isAlive = () => true } = {}) {
        const at = kept.evidence.groups[g];
        if (at?.next == null) return at;
        const page = await this.data.evidencePage(kept.payload.focus.id, g, at.next);
        const now = kept.evidence.groups[g];
        // Two asks for one page: the first answer stands.
        if (!isAlive() || now.next !== at.next) return now;
        // A cursor that comes back as it was asked would be read for ever: the group ends there.
        const read = { items: now.items.concat(page.items), total: page.total, next: page.next === at.next ? null : page.next };
        kept.evidence = { ...kept.evidence, groups: { ...kept.evidence.groups, [g]: read } };
        return read;
    }

    /**
     * Resolve `focus`: { state: 'resolved', result, evidence, payload } | { state: 'missing' } |
     * { state: 'failed', error }, or null when `isAlive` went false.
     */
    async resolve(focus, { isAlive = () => true, onBuilding = () => {}, ...opts } = {}) {
        const input = this._input(opts), key = this._key(focus, input);
        this.libraryIs(input.library);
        try {
            const kept = await this.evidence(focus, { ...input, isAlive, onBuilding });
            if (!kept || !isAlive()) return null;
            if (kept.missing) return { state: 'missing' };
            let byKey = this._memo.get(input.eligible);
            if (!byKey) this._memo.set(input.eligible, byKey = new Map());
            const hit = byKey.get(key);
            if (hit?.payload === kept.payload && hit.pages === kept.evidence.groups) return hit;
            const { payload, evidence } = kept;
            const result = selectResults({ ...input, anchor: payload.focus, evidence });
            const out = { state: 'resolved', result, evidence, payload, pages: evidence.groups };
            byKey.set(key, out);
            return out;
        } catch (err) {
            return failedState(err);
        }
    }
}
