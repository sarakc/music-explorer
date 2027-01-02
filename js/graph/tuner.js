// The atlas tuner (docs/guide/map-and-discover.md): the Tune chip and its panel over
// the Collection Graph. A slider per signal in groups by what it is about, each with its share of
// the pull, Blend (Prior and the caps) and Layout (how the map is laid out, layout-settings.js); a
// readout against the saved map. Each change goes to
// the tuner's worker (tuner-worker.js), whose result the map takes in one ease (AtlasView
// tunePreview). Nothing is saved until Keep, which merges the changed settings into the saved
// overrides (PATCH /api/similarity/config) and waits for the rebuilt map. Discard returns to the
// saved settings. The header's menu picks Saved, Defaults or a named tuning
// (/api/similarity/tunings) and saves, renames and deletes them. Render has the server rescore and
// lay out a named tuning (GET /api/atlas?tuning=); its map then shows in place of the preview while
// the sliders are the tuning's, and a slider moved on it previews from it. Desktop only,
// Collection only: in the app over the server (tune-server.js), and in the viewer over a visitor's
// own map (visitor/visitor-tune.js), with no named tunings, Render or Layout there
// (docs/guide/viewer-and-visitor-maps.md).
import { previewAtlas, atlasForTuner, decodeAtlas, renderAtlas, sameNodes } from './atlas-data.js';
import { serverTune } from './tune-server.js';
import { escapeHtml } from '../html.js';
import { undoSteps as tabSteps } from '../undo-toast.js';
import { VIEW_DEFAULTS, NAME_LEVELS, mergeView, sameView, changedView } from '../explore/view-settings.js';
import { STEPS, LAYER_NAMES } from '../explore/layers.js';
import { GROUPS, LIST_ORDER } from '../explore/relations.js';
import { DENSITIES } from './density.js';
import { LAYOUT_RANGES, LAYOUT_DEFAULTS, sameLayout } from '../similarity/layout-settings.js';

/** The panel's groups by what a signal is about, in order: each signal's id and name (its id shows on hover). */
export const TUNE_GROUPS = Object.freeze([
    { key: 'sound', name: 'Sound', open: true, signals: [['tags', 'Tags'], ['genre', 'Genre'], ['bpm', 'BPM'], ['key', 'Key']] },
    { key: 'people', name: 'People', signals: [['artist', 'Artists'], ['label', 'Labels'], ['credits', 'Credits'], ['discogs-identity', 'Aliases'], ['discogs-membership', 'Members'], ['members', 'Shared members'], ['label-family', 'Label family'], ['samples', 'Samples']] },
    { key: 'use', name: 'Use', signals: [['curation', 'Lists'], ['plays', 'Plays']] },
    { key: 'time', name: 'Time and place', signals: [['year', 'Year'], ['era', 'Era'], ['place', 'Place']] },
    { key: 'wikipedia', name: 'Wikipedia', signals: [['wiki-links', 'Wiki links'], ['wiki-cocite', 'Co-cited'], ['wiki-categories', 'Categories']] },
]);
/** Blend: the settings that are not signals. Caps keep their engine groups (similarity/config.js groupCaps). */
export const BLEND_CAPS = Object.freeze([['time', 'Cap · time'], ['together', 'Cap · together'], ['wikipedia', 'Cap · wikipedia']]);
/** Layout: the layout settings (layout-settings.js) and their names. Spacing is the charge's size. */
export const LAYOUT_ROWS = Object.freeze([['linkDistance', 'Link pull'], ['charge', 'Spacing'], ['gravity', 'Gravity'], ['neighbours', 'Neighbours'], ['scoreQuantile', 'Score scale'], ['tagPull', 'Tag pull']]);
/** A layout setting as its slider shows it, and back: Spacing is −charge. */
const shownLayout = (key, v) => (key === 'charge' ? -v : v);
/** A layout slider's range as shown: { min, max, step }. */
const layoutRange = (key) => { const r = LAYOUT_RANGES[key]; return key === 'charge' ? { min: -r.max, max: -r.min, step: r.step } : r; };
/**
 * Neighborhood and Display's sliders (view-settings.js): the part and field each sets, its range, and
 * its value to and from the slider's number (`word`: what the row says when that isn't the number).
 */
const steps = (list) => ({ min: 0, max: list.length - 1, step: 1, to: (v) => list.indexOf(v), from: (n) => list[n], word: (n) => String(list[n]) });
const plain = (max, min = 0, step = 1) => ({ min, max, step, to: (v) => v, from: (n) => n });
export const VIEW_ROWS = Object.freeze({
    places: { part: 'neighborhood', name: 'Places each', ...steps(STEPS) },
    density: { part: 'display', name: 'Density', ...plain(DENSITIES, 1) },
    links: { part: 'display', name: 'Faint lines', ...plain(100, 0, 5), word: (n) => `${n}%` },
    names: { part: 'display', name: 'Names', ...steps(NAME_LEVELS) },
});
/** A signal covering under this share of map nodes (or absent from the table) is thin: faint, no share. */
const THIN = 0.01;
const PRIOR = { max: 24, step: 0.5 };
const STEP = 0.25;
const OPEN_KEY = 'umm.tune.open';
const POLL_MS = 2000;

/** A slider's range for a default `d`: 0 to 3 × d in quarter steps, wide enough for the saved value. */
export const rangeFor = (d, saved = d) => Math.max(STEP * 4, Math.ceil((Math.max(3 * d, saved) / STEP)) * STEP);
const fmt = (v) => String(Math.round(v * 1000) / 1000);
/** A share (0–1) as a percentage: whole from 10%, one decimal below, 0% under 0.05%. */
export const fmtShare = (v) => { const p = v * 100; return p < 0.05 ? '0%' : p >= 9.95 ? `${Math.round(p)}%` : `${p.toFixed(1)}%`; };
const same = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 1e-9;

/** The tuner's own settings out of an engine config and layout settings: { weights, groupCaps, priorWeight, layout, view }. */
export function settingsOf(cfg, layout = null, view = null) {
    const weights = {}, groupCaps = {};
    for (const g of TUNE_GROUPS) for (const [id] of g.signals) weights[id] = cfg.weights?.[id] ?? 0;
    for (const [g] of BLEND_CAPS) groupCaps[g] = cfg.groupCaps?.[g] ?? 0;
    return { weights, groupCaps, priorWeight: cfg.priorWeight ?? 0, layout: { ...LAYOUT_DEFAULTS, ...(layout || {}) }, view: mergeView(view) };
}

/** Do two settings agree on every slider? */
export const sameSettings = (a, b) => sameEngine(a, b) && sameView(a.view, b.view);

/** Do they agree on what the worker previews: the scores and the layout? */
export function sameEngine(a, b) {
    return same(a.priorWeight, b.priorWeight) && Object.keys(a.weights).every((id) => same(a.weights[id], b.weights[id]))
        && Object.keys(a.groupCaps).every((g) => same(a.groupCaps[g], b.groupCaps[g])) && sameLayout(a.layout, b.layout);
}

/** What Keep sends: only the settings that differ from saved. */
export function changedSettings(values, saved) {
    const out = {};
    for (const [id, w] of Object.entries(values.weights)) if (!same(w, saved.weights[id])) (out.weights ||= {})[id] = w;
    for (const [g, c] of Object.entries(values.groupCaps)) if (!same(c, saved.groupCaps[g])) (out.groupCaps ||= {})[g] = c;
    if (!same(values.priorWeight, saved.priorWeight)) out.priorWeight = values.priorWeight;
    for (const [k, v] of Object.entries(values.layout || {})) if (!same(v, saved.layout?.[k] ?? LAYOUT_DEFAULTS[k])) (out.layout ||= {})[k] = v;
    const view = changedView(values.view, saved.view);
    if (view) out.view = view;
    return out;
}

const clone = (s) => ({ weights: { ...s.weights }, groupCaps: { ...s.groupCaps }, priorWeight: s.priorWeight, layout: { ...LAYOUT_DEFAULTS, ...s.layout }, view: mergeView(s.view) });
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const TUNINGS = '/api/similarity/tunings';
/** At most this many named tunings (the server's MAX_TUNINGS). */
const MAX_TUNINGS = 12;

/** The settings the blend uses: each muted signal's weight 0, its slider's value kept elsewhere. */
export function effectiveSettings(values, muted) {
    if (!muted?.size) return values;
    const weights = { ...values.weights };
    for (const id of muted) if (id in weights) weights[id] = 0;
    return { ...values, weights };
}

const ALL_SIGNALS = TUNE_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
/** Each signal's name in the panel, for Near's why-line under a preview. */
const SIGNAL_NAME = Object.fromEntries(TUNE_GROUPS.flatMap((g) => g.signals));
/** The kinds a map node's Near takes from the map on screen; the rest stay as saved. */
const MAP_KINDS = new Set(['artist', 'label', 'tag']);
/** The signals a row or group key names: a group's, or the one signal. */
const signalsOf = (key, all = ALL_SIGNALS) => (TUNE_GROUPS.find((g) => g.key === key)?.signals.map(([id]) => id) ?? [key]).filter((id) => all.includes(id));

/**
 * Solo and mute (pure): `state` is { muted: Set, solo: key|null, soloFrom: Set|null }.
 * M toggles a signal, or a group's every signal (all muted: all back). S mutes everything else;
 * S again puts back the muted set from before; S elsewhere moves the solo. M ends a solo.
 * `all`: the signals the panel draws (a visitor's map leaves out what its file cannot cover).
 */
export function pressMute(state, key, all = ALL_SIGNALS) {
    const ids = signalsOf(key, all), muted = new Set(state.muted), every = ids.every((id) => muted.has(id));
    for (const id of ids) every ? muted.delete(id) : muted.add(id);
    return { muted, solo: null, soloFrom: null };
}
export function pressSolo(state, key, all = ALL_SIGNALS) {
    if (state.solo === key) return { muted: new Set(state.soloFrom), solo: null, soloFrom: null };
    const keep = new Set(signalsOf(key, all));
    return { muted: new Set(all.filter((id) => !keep.has(id))), solo: key, soloFrom: new Set(state.solo ? state.soloFrom : state.muted) };
}

/**
 * The panel's groups for a backend: every group, or (with `signals`) only the rows of signals it
 * names, a group with none left out.
 */
/**
 * Does a map offer Tune? Not on a phone, nor in Discover; in the viewer, only over a visitor's
 * own map that has a backend (its likeness table).
 */
export const offersTune = ({ phone, discover, viewer, backend }) => !phone && !discover && (!viewer || Boolean(backend));

export function groupsFor(signals) {
    if (!signals) return TUNE_GROUPS;
    const have = new Set(signals);
    return TUNE_GROUPS.map((g) => ({ ...g, signals: g.signals.filter(([id]) => have.has(id)) })).filter((g) => g.signals.length);
}

/** Changes to one control closer together than this are one undo step. */
const STEP_MS = 1000;

const defaultFetch = async (url, init) => {
    const res = await fetch(url, init);
    if (!res.ok) { const body = await res.json().catch(() => null); const err = new Error(body?.error || `HTTP ${res.status}`); err.status = res.status; throw err; }
    return res.status === 204 ? null : res.json();
};

export class AtlasTuner {
    constructor(view, { fetchJson = defaultFetch, createWorker = () => new Worker(new URL('./tuner-worker.js', import.meta.url), { type: 'module' }), storage = globalThis.localStorage, wait = (ms) => new Promise((r) => setTimeout(r, ms)), steps = tabSteps, now = () => Date.now(), backend = null } = {}) {
        Object.assign(this, { view, fetchJson, createWorker, storage, wait, steps, now });
        // Where the table, the settings and Keep come from: the server's routes, or a visitor's map.
        this.backend = backend || serverTune({ fetchJson, wait });
        this.groups = groupsFor(this.backend.signals);
        this.signals = this.groups.flatMap((g) => g.signals.map(([id]) => id));
        this.caps = this.backend.caps ? BLEND_CAPS.filter(([g]) => this.backend.caps.includes(g)) : BLEND_CAPS;
        this.mutes = { muted: new Set(), solo: null, soloFrom: null }; this.held = false; this._step = null; this._keys = null;
        this.isOpen = false; this.worker = null; this.ready = null; this.head = null; this.workerRun = null; this.workerBase = null;
        this.cfg = null; this.saved = null; this.defaults = null; this.values = null;
        this.seq = 0; this.busy = false; this.pending = false; this.preview = null; this.keeping = false; this.failed = null; this.available = null;
        this.chip = null; this.panel = null;
        // The named tunings, the one on screen ('saved', 'defaults' or a tuning's id) and the menu ('list', 'saveas', 'rename' or null).
        this.tunings = []; this.on = 'saved'; this.menu = null;
        // Rendered atlases by `${tuning}:${renderedAt}:${saved layout run}`, and the last preview result.
        this.renders = new Map(); this._lastResult = null; this._polling = false;
    }

    /** Is a preview on the map (the settings differ from saved and a result has come back)? */
    get active() { return Boolean(this.preview); }

    // ---- the chip and the panel ----

    /** The chip is in the view's DOM: wire it, show whether a table exists, and bring the panel back if it was open. */
    mount(chip, host) {
        this.chip = chip; this.host = host;
        if (!chip) return;
        chip.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
        this._syncChip();
        this._probe();
        if (this.isOpen) this._renderPanel();
    }

    /** Settings › Map: the panel lives in `host` (its card), open, its title the card's heading, with no ×; Esc leaves it. */
    dock(host) {
        this.docked = true; this.host = host;
        return this.open();
    }

    /** The page goes: the panel closes, and what was not kept goes with it (a Keep under way finishes). */
    undock() {
        if (!this.docked) return;
        this.docked = false;
        if (!this.keeping) this._restore();
        this.close();
        this.host = null;
    }

    /** The saved settings and the saved map again, whatever was tried. */
    _restore() {
        if (!this.saved) return;
        this.on = 'saved'; this.menu = null; this.failed = null;
        this.values = clone(this.saved); this.mutes = { muted: new Set(), solo: null, soloFrom: null };
        this._step = null; this._last = null; this._lastResult = null; this.pending = false;
        this._apply(null);
        this.view.applyView?.(null);
    }

    /** Is a change to Neighborhood or Display on the docked map? */
    get _viewing() { return Boolean(this.docked && this.backend.view && this.values && this.saved && !sameView(this.values.view, this.saved.view)); }

    /** Neighborhood and Display on the docked map: as the sliders have them, or as saved while held. No score changes and nothing is requested. */
    _showView() {
        if (this.docked && this.backend.view && this.values) this.view.applyView?.((this.held ? this.saved : this.values).view);
    }

    /** The view's DOM goes: the panel with it. The worker stays while a preview is on. */
    unmount() {
        this._unwatchKeys();
        this.panel?.remove(); this.panel = null; this.chip = null; this.host = null;
        if (!this._holding()) this._stopWorker();
    }

    /** Does the worker outlive the panel: a preview on (or asked for), or Keep under way? */
    _holding() { return Boolean(this.preview || this.keeping || (this.values && this.saved && !sameEngine(this.effective, this.saved))); }

    /** The settings the map is blended by: the sliders, less the muted signals. */
    get effective() { return effectiveSettings(this.values, this.mutes.muted); }

    async _probe() {
        if (this.head || this.available != null) return this._syncChip();
        try { this.available = Boolean(await this.backend.probe()); } catch { this.available = false; }
        this._syncChip();
    }

    _syncChip() {
        const chip = this.chip;
        if (!chip) return;
        chip.disabled = this.available === false;
        chip.setAttribute('aria-expanded', String(this.isOpen));
        chip.classList.toggle('on', this.active || this.keeping);
    }

    async open() {
        this.isOpen = true;
        this._syncChip();
        try {
            if (!this.saved) await this._loadConfig();
            this._renderPanel();
            // The worker starts (or is already running): the panel shows meanwhile, and answers once it is ready.
            this._ensureWorker()?.catch((err) => { this.failed = err.message; this._renderFoot(); });
        } catch (err) { this.failed = err.message; this._renderFoot(); }
    }

    close() {
        this.isOpen = false;
        this._unwatchKeys();
        this.panel?.remove(); this.panel = null;
        this._syncChip();
        this.chip?.focus();
        if (!this._holding()) this._stopWorker();
    }

    async _loadConfig() {
        const body = await this.backend.config();
        this.cfg = body.config;
        this.saved = settingsOf(body.config, body.layout, body.view);
        this.defaults = settingsOf(body.defaults, body.layoutDefaults, body.viewDefaults);
        this.layoutPending = Boolean(body.layoutPending);
        this.values ||= clone(this.saved);
        this.tunings = this.backend.named ? await this.backend.tunings() : [];
        this._pollRenders();
    }

    // ---- tunings: the header's menu ----

    /** What `on` names: { name, values, muted }; null for a tuning since deleted. */
    _target(on = this.on) {
        if (on === 'saved') return { name: 'Saved', values: this.saved, muted: new Set() };
        if (on === 'defaults') return { name: 'Defaults', values: this.defaults, muted: new Set() };
        const t = this.tunings.find((x) => x.id === on);
        if (!t) return null;
        const d = this.defaults;
        return { name: t.name, muted: new Set(t.muted || []), values: settingsOf({ weights: { ...d.weights, ...t.weights }, groupCaps: { ...d.groupCaps, ...t.groupCaps }, priorWeight: t.priorWeight }, { ...d.layout, ...t.layout }, mergeView(d.view, t.view)) };
    }

    /** Do the sliders and mutes differ from the tuning named in the header? */
    _offTarget() {
        const t = this._target();
        return !t || !sameSettings(this.values, t.values) || !sameSet(this.mutes.muted, t.muted);
    }

    /** The settings a tuning stores: the sliders and the muted signals. */
    _tuningBody() { return { ...clone(this.values), muted: [...this.mutes.muted] }; }

    /** Set the sliders and mutes to `on`'s, as one undo step. */
    pick(on) {
        const t = this._target(on);
        this.menu = null;
        if (!t || this.keeping) return this._renderMenu();
        this.on = on;
        this.setValues(clone(t.values), { mutes: { muted: t.muted, solo: null, soloFrom: null }, control: `pick:${on}` });
        this._renderMenu();
        this._openRender();
    }

    // ---- renders ----

    /** The on-screen tuning's render state ({ state, progress, … }), or null on Saved and Defaults. */
    _renderState() { return this.tunings.find((t) => t.id === this.on)?.render || null; }

    /** Ask the server to render the named tuning on screen; the panel follows it until it is in. */
    async render() {
        const id = this.on;
        if (!this.tunings.some((t) => t.id === id) || this.keeping) return;
        try {
            const t = await this.fetchJson(`${TUNINGS}/${encodeURIComponent(id)}/render`, { method: 'POST' });
            this.tunings = this.tunings.map((x) => (x.id === id ? t : x)); this.failed = null;
        } catch (err) { this.failed = err.message; }
        this._syncMarks(); this._syncReadout(); this._renderFoot();
        this._pollRenders();
    }

    /** While a render is queued or running: the tunings again every 2 s; one that comes in opens if it is on screen. */
    async _pollRenders() {
        if (this._polling) return;
        this._polling = true;
        try {
            while (this.tunings.some((t) => ['queued', 'running'].includes(t.render?.state)) && (this.panel || this.preview)) {
                await this.wait(POLL_MS);
                try { this.tunings = (await this.fetchJson(TUNINGS))?.tunings || this.tunings; } catch { break; }
                this._syncMarks(); this._syncReadout();
                this._openRender();
            }
        } finally { this._polling = false; }
    }

    /**
     * The on-screen tuning's render, fetched once per tuning and rendering; then the map takes it,
     * and the worker starts over on it. A stale render whose nodes differ from the saved map's
     * stands on its own nodes, so the map opens it as a new map rather than easing.
     */
    async _openRender() {
        const r = this._renderState(), saved = this.view.savedAtlas, id = this.on;
        if (!r || !['ready', 'stale'].includes(r.state) || !saved) return;
        const key = `${id}:${r.renderedAt}:${saved.layoutRun}`;
        if (!this.renders.has(key)) {
            let payload;
            try { payload = await this.fetchJson(`/api/atlas?tuning=${encodeURIComponent(id)}`); } catch (err) { this.failed = err.message; this._renderFoot(); return; }
            for (const k of [...this.renders.keys()]) if (k.startsWith(`${id}:`)) this.renders.delete(k);
            const render = decodeAtlas(payload), own = r.state === 'stale' && !sameNodes(saved, render);
            this.renders.set(key, Object.assign(renderAtlas(saved, render, { own }), { render: id, renderState: r.state, renderReadout: { overlap: r.overlap, empty: r.empty } }));
        }
        if (this.on === id && this._lastResult && this._renderOnScreen()) this._apply(this._lastResult);
        if (this.on === id) this._rebase();
    }

    /** The on-screen tuning's render, loaded, whatever the sliders: the base a preview starts from. */
    _loadedRender() {
        const r = this._renderState(), saved = this.view.savedAtlas;
        if (!r || !saved) return null;
        return this.renders.get(`${this.on}:${r.renderedAt}:${saved.layoutRun}`) || null;
    }

    /** The render to show: the loaded one, while the sliders and mutes are the tuning's. */
    _renderOnScreen() { return this._offTarget() ? null : this._loadedRender(); }

    /** The atlas a preview starts from: the on-screen tuning's render, else the saved map. */
    _baseAtlas() { return this._loadedRender() || this.view.savedAtlas; }

    /** The base moved (a render came in, another tuning, back to saved): the worker starts over on it. True while it does. */
    _rebase() {
        if (!this.worker || !this.view.savedAtlas || this.workerBase === this._baseAtlas()) return false;
        this._ensureWorker()?.catch((err) => { this.failed = err.message; this._renderFoot(); });
        return true;
    }

    async saveAs(name) {
        try {
            const t = await this.fetchJson(TUNINGS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, ...this._tuningBody() }) });
            this.tunings = [...this.tunings, t]; this.on = t.id; this.failed = null;
            this._last = this._snapshot();
        } catch (err) { this.failed = err.message; }
        this._afterMenu();
    }

    /** Save: the named tuning takes the sliders and mutes on screen. */
    async saveTuning() { await this._patchTuning(this._tuningBody()); }

    async rename(name) { await this._patchTuning({ name }); }

    async _patchTuning(patch) {
        const id = this.on;
        try {
            const t = await this.fetchJson(`${TUNINGS}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
            this.tunings = this.tunings.map((x) => (x.id === id ? t : x)); this.failed = null;
        } catch (err) { this.failed = err.message; }
        this._afterMenu();
    }

    /** Delete the named tuning: a step whose undo puts it back with its id. The sliders stay; the header names Saved. */
    async deleteTuning() {
        const t = this.tunings.find((x) => x.id === this.on);
        if (!t) return;
        const gone = async () => {
            await this.fetchJson(`${TUNINGS}/${encodeURIComponent(t.id)}`, { method: 'DELETE' });
            this.tunings = this.tunings.filter((x) => x.id !== t.id);
            if (this.on === t.id) this.on = 'saved';
            this._afterMenu();
        };
        try {
            await gone();
            this.failed = null;
            this._step = null;
            this.steps.record({ label: `Delete ${t.name}`, ids: 0, quiet: () => Boolean(this.panel), redo: gone, undo: async () => {
                const back = await this.fetchJson(TUNINGS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id, name: t.name, weights: t.weights, groupCaps: t.groupCaps, priorWeight: t.priorWeight, muted: t.muted, layout: t.layout, ...(t.view ? { view: t.view } : {}) }) });
                this.tunings = [...this.tunings, back];
                this._afterMenu();
            } });
        } catch (err) { this.failed = err.message; this._afterMenu(); }
    }

    _afterMenu() { this.menu = null; this._renderMenu(); this._syncMarks(); this._renderFoot(); }

    /** The header's menu: Saved, Defaults, the named tunings; Save as…, and on a named tuning Save, Rename, Delete. Save as… and Rename edit the name in its place. */
    _renderMenu() {
        const panel = this.panel;
        if (!panel) return;
        panel.querySelector('.tune-menu')?.remove();
        const btn = panel.querySelector('.tune-tuning');
        btn?.setAttribute('aria-expanded', String(Boolean(this.menu)));
        if (!this.menu) return;
        const el = document.createElement('div');
        el.className = 'tune-menu';
        if (this.menu === 'list') {
            el.setAttribute('role', 'menu');
            const item = (on, name) => `<button type="button" role="menuitemradio" aria-checked="${this.on === on}" data-pick="${escapeHtml(on)}">${escapeHtml(name)}</button>`;
            const named = this._target()?.name && !['saved', 'defaults'].includes(this.on);
            el.innerHTML = item('saved', 'Saved') + item('defaults', 'Defaults') + (!this.backend.named ? '' : this.tunings.map((t) => item(t.id, t.name)).join('')
                + '<hr>' + `<button type="button" role="menuitem" data-menu="saveas"${this.tunings.length >= MAX_TUNINGS ? ' disabled' : ''}>Save as…</button>`
                + (named ? `<button type="button" role="menuitem" data-menu="save"${this._offTarget() ? '' : ' disabled'}>Save</button><button type="button" role="menuitem" data-menu="rename">Rename</button><button type="button" role="menuitem" data-menu="delete">Delete</button>` : ''));
        } else {
            const value = this.menu === 'rename' ? this._target()?.name || '' : '';
            el.innerHTML = `<form class="tune-form"><input type="text" maxlength="60" aria-label="${this.menu === 'rename' ? 'New name' : 'Name'}" value="${escapeHtml(value)}"><button type="submit">Save</button></form>`;
            const form = el.querySelector('form'), input = el.querySelector('input');
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const name = input.value.trim();
                if (!name) return;
                if (this.menu === 'rename') this.rename(name); else this.saveAs(name);
            });
        }
        panel.querySelector('.tune-top').after(el);
        (el.querySelector('input') || el.querySelector('[aria-checked="true"]') || el.querySelector('button'))?.focus?.();
    }

    _openGroups() {
        try { const v = JSON.parse(this.storage?.getItem(OPEN_KEY) || 'null'); if (Array.isArray(v)) return new Set(v); } catch { /* a lost preference */ }
        return new Set(this.groups.filter((g) => g.open).map((g) => g.key));
    }

    /** The settings the map on screen started from: the tick on each slider (a render's: its tuning's). */
    get base() { return (this._loadedRender() && this._target()?.values) || this.saved; }

    /** A slider's value in `settings`, by its data attributes. */
    _valueOf(input, settings) {
        const d = input.dataset, row = VIEW_ROWS[d.view];
        if (row) return row.to(settings.view[row.part][d.view]);
        return d.signal ? settings.weights[d.signal] : d.cap ? settings.groupCaps[d.cap] : d.layout ? shownLayout(d.layout, settings.layout[d.layout]) : settings.priorWeight;
    }

    /** Is a signal thin: absent from the table, or covering under 1% of map nodes? Unknown until the table is in. */
    _thin(id) {
        if (!this.head) return false;
        return !this.head.signals.includes(id) || (this.head.coverage?.[id] ?? 0) < THIN;
    }

    _renderPanel() {
        if (!this.host || !this.saved) return;
        this.panel?.remove();
        const open = this._openGroups(), cover = this.head?.coverage;
        const sm = (key, label) => `<span class="tune-sm"><button type="button" data-solo="${escapeHtml(key)}" aria-label="Solo ${escapeHtml(label)}" title="Solo">S</button><button type="button" data-mute="${escapeHtml(key)}" aria-label="Mute ${escapeHtml(label)}" title="Mute">M</button></span>`;
        const row = (key, id, name, value, max, step, title, min = 0) => `<div class="tune-row${key && this._thin(key) ? ' is-thin' : ''}" title="${escapeHtml(title)}"${key ? ` data-row="${escapeHtml(key)}"` : ''}>
            <span class="tune-name"><span>${escapeHtml(name)}</span>${key ? sm(key, name) : ''}</span>
            <span class="tune-track"><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${id} aria-label="${escapeHtml(name)}"><i class="tune-tick" aria-hidden="true"></i></span>
            <output>${fmt(value)}</output><span class="tune-pct"></span></div>`;
        const signalRow = ([id, name]) => row(id, `data-signal="${escapeHtml(id)}"`, name, this.values.weights[id], rangeFor(this.defaults.weights[id], this.saved.weights[id]), STEP,
            cover && id in cover ? `${id} · covers ${Math.round(cover[id] * 100)}%` : id);
        const section = (key, name, rows, { bar = true } = {}) => `<section class="tune-group${open.has(key) ? ' is-open' : ''}" data-group="${key}">
                <div class="tune-head"><button type="button" class="tune-fold" aria-expanded="${open.has(key)}">${escapeHtml(name)}<span class="tune-mark" aria-hidden="true"></span></button>${bar ? `${sm(key, name)}<span class="tune-bar" aria-hidden="true"><i></i></span><span class="tune-pct"></span>` : key === 'layout' ? '<span class="tune-pending" title="Placed on the next full run" hidden>pending</span>' : ''}</div>
                <div class="tune-rows"${open.has(key) ? '' : ' hidden'}>${rows}</div></section>`;
        const groups = this.groups.map((g) => section(g.key, g.name, g.signals.map(signalRow).join(''))).join('');
        const blend = row('', 'data-prior="1"', 'Prior', this.values.priorWeight, Math.max(PRIOR.max, this.saved.priorWeight), PRIOR.step, 'priorWeight')
            + this.caps.map(([g, name]) => row('', `data-cap="${g}"`, name, this.values.groupCaps[g], rangeFor(this.defaults.groupCaps[g], this.saved.groupCaps[g]), STEP, `${g} cap`)).join('');
        const layout = LAYOUT_ROWS.map(([key, name]) => { const r = layoutRange(key); return row('', `data-layout="${key}"`, name, shownLayout(key, this.values.layout[key]), r.max, r.step, key, r.min); }).join('');
        const viewRow = (key) => {
            const r = VIEW_ROWS[key], value = r.to(this.values.view[r.part][key]);
            return `<div class="tune-row has-word"><span class="tune-name"><span>${r.name}</span></span>
            <span class="tune-track"><input type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${value}" data-view="${key}" aria-label="${r.name}"${r.word ? ` aria-valuetext="${r.word(value)}"` : ''}><i class="tune-tick" aria-hidden="true"></i></span>
            <output>${r.word ? r.word(value) : value}</output></div>`;
        };
        const layerRow = (key) => `<label class="tune-row tune-switch"><span class="tune-name"><span>${LAYER_NAMES[key]}</span></span><span class="show-kind"><input type="checkbox" data-view-layer="${key}" aria-label="${LAYER_NAMES[key]}"${this.values.view.neighborhood.layers.includes(key) ? ' checked' : ''}><i class="show-toggle" aria-hidden="true"></i></span></label>`;
        const el = document.createElement('div');
        el.className = this.docked ? 'tune is-docked' : 'tune';
        el.id = 'tunePanel';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Tune');
        el.innerHTML = `<div class="tune-top">${this.docked ? '<h2 class="tune-title">Tune</h2>' : '<span class="tune-title">Tune</span>'}<button type="button" class="tune-tuning" aria-haspopup="menu" aria-expanded="false" aria-label="Tuning"><span></span> ▾</button><span class="tune-sp"></span><button type="button" class="tune-hold" aria-pressed="false" title="Hold (\\)">Saved</button>${this.docked ? '' : '<button type="button" class="tune-x" aria-label="Close" title="Close (Esc)">×</button>'}</div>
            <div class="tune-body">${groups}${section('blend', 'Blend', blend, { bar: false })}${this.backend.view ? section('neighborhood', 'Neighborhood', viewRow('places') + LIST_ORDER.map(layerRow).join(''), { bar: false }) : ''}${this.backend.layout ? section('layout', 'Layout', layout, { bar: false }) : ''}${this.backend.view ? section('display', 'Display', viewRow('density') + viewRow('links') + viewRow('names'), { bar: false }) : ''}</div>
            <div class="tune-read" role="status"></div>
            <div class="tune-foot"><span class="tune-status" role="status"></span><span class="tune-actions"><button type="button" data-act="discard">Discard</button>${this.backend.named ? '<button type="button" data-act="saveas">Save as…</button><button type="button" data-act="render" hidden>Render</button>' : ''}<button type="button" class="tune-keep" data-act="keep">Keep</button></span></div>`;
        this.host.appendChild(el);
        this.panel = el;
        el.addEventListener('input', (e) => { if (e.target.type === 'range') this._onInput(e.target); });
        el.addEventListener('change', (e) => { if (e.target.dataset.viewLayer) this._onLayer(e.target); });
        el.addEventListener('keydown', (e) => this._onKey(e));
        el.addEventListener('click', (e) => this._onClick(e));
        el.addEventListener('dblclick', (e) => { if (e.target?.type === 'range') this._toTick(e.target); });
        const hold = el.querySelector('.tune-hold');
        hold.addEventListener('pointerdown', (e) => { if (e.button === 0) { hold.setPointerCapture?.(e.pointerId); this.hold(true); } });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hold.addEventListener(type, () => this.hold(false));
        hold.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); this.hold(true); } });
        hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') this.hold(false); });
        this._watchKeys();
        this._syncMarks();
        this._syncReadout();
        this._renderFoot();
        this._renderMenu();
        this._showView();
    }

    _onKey(e) {
        if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation();
            if (this.menu) { this.menu = null; this._renderMenu(); this.panel?.querySelector('.tune-tuning')?.focus?.(); } else if (!this.docked) this.close();
            return;
        }
        const input = e.target;
        if (input?.type !== 'range' || !e.shiftKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const step = Number(input.getAttribute('step')) * 4, dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
        input.value = String(Math.max(Number(input.getAttribute('min')) || 0, Math.min(Number(input.getAttribute('max')), Number(input.value) + dir * step)));
        this._onInput(input);
    }

    _onClick(e) {
        if (!this.panel) return; // closed: a click still on its way to the old panel does nothing
        if (this.menu && !e.target.closest?.('.tune-menu, .tune-tuning')) { this.menu = null; this._renderMenu(); }
        const fold = e.target.closest?.('.tune-fold');
        if (fold) {
            const group = fold.closest('.tune-group'), rows = group.querySelector('.tune-rows'), open = fold.getAttribute('aria-expanded') !== 'true';
            fold.setAttribute('aria-expanded', String(open));
            group.classList.toggle('is-open', open);
            rows.hidden = !open;
            const keys = [...this.panel.querySelectorAll('.tune-group.is-open')].map((g) => g.dataset.group);
            try { this.storage?.setItem(OPEN_KEY, JSON.stringify(keys)); } catch { /* a UI preference only */ }
            return;
        }
        if (e.target.closest?.('.tune-x')) return this.close();
        if (e.target.closest?.('.tune-tuning')) { this.menu = this.menu ? null : 'list'; return this._renderMenu(); }
        const pick = e.target.closest?.('[data-pick]')?.dataset.pick, item = e.target.closest?.('[data-menu]')?.dataset.menu;
        if (pick) return this.pick(pick);
        if (item === 'saveas' || item === 'rename') { this.menu = item; return this._renderMenu(); }
        if (item === 'save') return this.saveTuning();
        if (item === 'delete') return this.deleteTuning();
        const solo = e.target.closest?.('[data-solo]')?.dataset.solo, mute = e.target.closest?.('[data-mute]')?.dataset.mute;
        if (solo || mute) { e.preventDefault(); if (!this.keeping) this._setMutes(solo ? pressSolo(this.mutes, solo, this.signals) : pressMute(this.mutes, mute, this.signals), `${solo ? 'S' : 'M'}:${solo || mute}`); return; }
        const act = e.target.closest?.('[data-act]')?.dataset.act;
        if (act === 'discard') { this.on = 'saved'; this.setValues(clone(this.saved), { mutes: null, control: 'discard' }); }
        else if (act === 'saveas') { this.menu = 'saveas'; this._renderMenu(); }
        else if (act === 'render') this.render();
        else if (act === 'keep') this.keep();
    }

    /** A double-click puts a slider back on its tick. */
    _toTick(input) {
        if (this.keeping || input.disabled) return;
        input.value = String(this._valueOf(input, this.base));
        this._onInput(input);
    }

    _onInput(input) {
        if (this.keeping) return;
        const v = Number(input.value);
        if (input.dataset.signal) this.values.weights[input.dataset.signal] = v;
        else if (input.dataset.cap) this.values.groupCaps[input.dataset.cap] = v;
        else if (input.dataset.prior) this.values.priorWeight = v;
        else if (input.dataset.layout) this.values.layout[input.dataset.layout] = shownLayout(input.dataset.layout, v);
        else if (VIEW_ROWS[input.dataset.view]) { const r = VIEW_ROWS[input.dataset.view]; this.values.view[r.part][input.dataset.view] = r.from(v); }
        else return;
        this._say(input, v);
        this._syncMarks();
        this._changed();
        this._recordStep(input.dataset.signal || input.dataset.cap || (input.dataset.layout && `layout:${input.dataset.layout}`) || (input.dataset.view && `view:${input.dataset.view}`) || 'prior');
    }

    /** A row's value in its words. */
    _say(input, v) {
        const word = VIEW_ROWS[input.dataset.view]?.word;
        if (word) input.setAttribute('aria-valuetext', word(v));
        input.closest('.tune-row').querySelector('output').textContent = word ? word(v) : fmt(v);
    }

    /** A connection a new exploration starts with, turned on or off. */
    _onLayer(input) {
        if (this.keeping) return;
        const key = input.dataset.viewLayer, n = this.values.view.neighborhood;
        n.layers = GROUPS.filter((g) => (g === key ? input.checked : n.layers.includes(g)));
        this._syncMarks();
        this._changed();
        this._recordStep(`view:${key}`);
    }

    /**
     * Set every slider and preview it. `mutes`: the mutes to take with them (null: none muted;
     * undefined: as they are). `control`: the undo step's control, or null for none.
     */
    setValues(values, { mutes, control = 'values' } = {}) {
        this.values = values;
        if (mutes !== undefined) this.mutes = mutes ? { muted: new Set(mutes.muted), solo: mutes.solo, soloFrom: mutes.soloFrom && new Set(mutes.soloFrom) } : { muted: new Set(), solo: null, soloFrom: null };
        for (const input of this.panel?.querySelectorAll('input[type="range"]') || []) {
            const v = this._valueOf(input, values);
            input.value = String(v);
            this._say(input, v);
        }
        for (const box of this.panel?.querySelectorAll('[data-view-layer]') || []) box.checked = values.view.neighborhood.layers.includes(box.dataset.viewLayer);
        this._syncMarks();
        this._changed();
        if (control) this._recordStep(control);
    }

    _setMutes(mutes, control) {
        this.mutes = mutes;
        this._syncMarks();
        this._changed();
        this._recordStep(control);
    }

    // ---- undo: each settled gesture, mute or solo is a step ----

    _snapshot() { return { on: this.on, values: clone(this.values), mutes: { muted: new Set(this.mutes.muted), solo: this.mutes.solo, soloFrom: this.mutes.soloFrom && new Set(this.mutes.soloFrom) } }; }

    /** A change to `control` was made: one step, or the last one grown when it is the same control within a second. */
    _recordStep(control) {
        const after = this._snapshot(), at = this.now(), last = this._step;
        if (last && last.control === control && at - last.at < STEP_MS && this.steps.list?.done?.at(-1) === last.step) {
            last.after = after; last.at = at; this._last = after;
            return;
        }
        const before = this._last || { on: 'saved', values: clone(this.saved), mutes: { muted: new Set(), solo: null, soloFrom: null } };
        const entry = { control, at, before, after };
        const restore = (which) => () => {
            if (this.keeping) throw new Error('Tune is keeping');
            this._step = null;
            this.on = entry[which].on;
            this.setValues(clone(entry[which].values), { mutes: entry[which].mutes, control: null });
            this._last = this._snapshot();
        };
        entry.step = this.steps.record({ label: 'Tune', ids: 0, quiet: () => Boolean(this.panel), undo: restore('before'), redo: restore('after') });
        this._step = entry; this._last = after;
    }

    // ---- compare: hold \ or the Saved button ----

    /** Show the saved map while held, and the map from before once let go. The panel stays as it is. */
    hold(on) {
        on = Boolean(on && (this.preview || this._viewing));
        if (on === this.held) return;
        this.held = on;
        const b = this.panel?.querySelector('.tune-hold');
        if (b) { b.classList.toggle('is-down', on); b.setAttribute('aria-pressed', String(on)); }
        if (this.preview) this.view.tunePreview(on ? null : this.preview);
        this._showView();
        this._syncReadout();
        this._retune();
    }

    /** \ holds while the panel is open and focus is not in a text field; a synthetic press (the Go list) holds until the next key or press. */
    _watchKeys() {
        if (this._keys) return;
        const doc = this.host?.ownerDocument || globalThis.document;
        const text = (t) => t?.closest?.('input:not([type="range"]),textarea,select,[contenteditable="true"]');
        const down = (e) => {
            if (this._synthetic && e.key !== '\\') { this._synthetic = false; this.hold(false); }
            if (e.key !== '\\' || !this.panel || e.metaKey || e.ctrlKey || e.altKey || text(e.target)) return;
            e.preventDefault();
            if (e.repeat) return;
            this._synthetic = e.isTrusted === false;
            this.hold(true);
        };
        const up = (e) => { if (e.key === '\\' && !this._synthetic) this.hold(false); };
        const press = () => { if (this._synthetic) { this._synthetic = false; this.hold(false); } };
        const blur = () => this.hold(false);
        doc.addEventListener('keydown', down, true); doc.addEventListener('keyup', up, true); doc.addEventListener('pointerdown', press, true);
        doc.defaultView?.addEventListener('blur', blur);
        this._keys = () => { doc.removeEventListener('keydown', down, true); doc.removeEventListener('keyup', up, true); doc.removeEventListener('pointerdown', press, true); doc.defaultView?.removeEventListener('blur', blur); };
    }

    _unwatchKeys() { this.hold(false); this._keys?.(); this._keys = null; }

    /** Each slider's tick at the base's value; a value away from it in the accent, and its group's head says it holds one. */
    _syncMarks() {
        if (!this.panel) return;
        const base = this.base;
        for (const input of this.panel.querySelectorAll('input[type="range"]')) {
            const at = this._valueOf(input, base), min = Number(input.getAttribute('min')) || 0, span = (Number(input.getAttribute('max')) - min) || 1;
            input.parentElement.querySelector('.tune-tick')?.setAttribute('style', `left: calc(7px + (100% - 14px) * ${Math.min(1, Math.max(0, (at - min) / span)).toFixed(4)})`);
            input.closest('.tune-row').classList.toggle('is-changed', !same(Number(input.value), at));
        }
        for (const box of this.panel.querySelectorAll('[data-view-layer]')) {
            const key = box.dataset.viewLayer;
            box.disabled = this.keeping;
            box.closest('.tune-row').classList.toggle('is-changed', box.checked !== base.view.neighborhood.layers.includes(key));
        }
        const pending = this.panel.querySelector('.tune-pending');
        if (pending) pending.hidden = sameLayout(this.values.layout, this.saved.layout) && !this.layoutPending;
        const { muted, solo } = this.mutes;
        for (const row of this.panel.querySelectorAll('.tune-row[data-row]')) {
            const id = row.dataset.row;
            row.classList.toggle('is-muted', muted.has(id));
            row.querySelector('[data-mute]')?.classList.toggle('is-on', muted.has(id));
            row.querySelector('[data-solo]')?.classList.toggle('is-on', solo === id);
        }
        for (const g of this.groups) {
            const head = this.panel.querySelector(`.tune-group[data-group="${g.key}"]`), off = g.signals.every(([id]) => muted.has(id));
            head?.classList.toggle('is-off', off);
            head?.querySelector('.tune-head [data-mute]')?.classList.toggle('is-on', off);
            head?.querySelector('.tune-head [data-solo]')?.classList.toggle('is-on', solo === g.key);
        }
        for (const g of this.panel.querySelectorAll('.tune-group')) g.classList.toggle('is-changed', Boolean(g.querySelector('.tune-row.is-changed, .tune-row.is-muted')));
        const differs = !sameSettings(this.values, this.saved) || muted.size > 0;
        const discard = this.panel.querySelector('[data-act="discard"]'), keep = this.panel.querySelector('[data-act="keep"]');
        if (discard) discard.disabled = !differs || this.keeping;
        if (keep) keep.disabled = sameSettings(this.effective, this.saved) || this.keeping;
        const name = this.panel.querySelector('.tune-tuning');
        if (name) {
            name.firstElementChild.textContent = this._target()?.name || 'Saved';
            name.setAttribute('aria-label', `Tuning: ${name.firstElementChild.textContent}`);
            name.classList.toggle('is-changed', this._offTarget());
            name.disabled = this.keeping;
        }
        const saveAs = this.panel.querySelector('[data-act="saveas"]');
        if (saveAs) saveAs.disabled = this.keeping || this.tunings.length >= MAX_TUNINGS;
        // Render: on a named tuning with no current render; held down while one is under way.
        const render = this.panel.querySelector('[data-act="render"]'), rs = this._renderState();
        if (render) {
            render.hidden = !rs || rs.state === 'ready';
            render.disabled = this.keeping || this._offTarget() || ['queued', 'running'].includes(rs?.state);
        }
        for (const b of this.panel.querySelectorAll('[data-solo], [data-mute]')) b.disabled = this.keeping;
        const hold = this.panel.querySelector('.tune-hold');
        if (hold) hold.disabled = !this.preview && !this._viewing && !this.held;
        for (const input of this.panel.querySelectorAll('input[type="range"]')) input.disabled = this.keeping;
    }

    /** The shares and the readout for the map on screen: the preview's, else the base's. */
    _syncReadout() {
        if (!this.panel) return;
        const read = this.preview?.readout?.share ? this.preview.readout : this.head;
        const share = new Map((this.head?.signals || []).map((id, q) => [id, read?.share?.[q] ?? 0]));
        for (const g of this.groups) {
            const section = this.panel.querySelector(`.tune-group[data-group="${g.key}"]`);
            if (!section) continue;
            let sum = 0;
            for (const [id] of g.signals) {
                const thin = this._thin(id), v = share.get(id) ?? 0;
                if (!thin) sum += v;
                const pct = section.querySelector(`input[data-signal="${id}"]`)?.closest('.tune-row').querySelector('.tune-pct');
                if (pct) pct.textContent = !read ? '' : thin ? '–' : fmtShare(v);
            }
            section.querySelector('.tune-head .tune-pct').textContent = read ? fmtShare(sum) : '';
            section.querySelector('.tune-bar i').setAttribute('style', `width: ${read ? Math.round(sum * 1000) / 10 : 0}%`);
        }
        const el = this.panel.querySelector('.tune-read');
        const links = this._linksRead();
        if (!read?.share) { el.innerHTML = links; return; }
        const rs = this._renderState(), p = rs?.progress;
        // On a visitor's map Keep's progress is the state word (its backend is not named).
        const state = this.keeping && !this.backend.named && this.keepStatus ? this.keepStatus
            : ['queued', 'running'].includes(rs?.state) && !this._offTarget()
            ? `rendering${p?.total ? ` · ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : ''}`
            : this.preview?.render ? this.preview.renderState === 'stale' ? 'stale' : 'rendered' : this.preview ? 'preview' : '';
        const word = state ? `<span class="tune-state">${state}</span>` : '';
        el.innerHTML = `<span>top-8 overlap <b>${Math.round(read.overlap * 100)}%</b></span><span>no neighbours <b>${read.empty.toLocaleString()}</b></span>${links}${word}`;
    }

    /** More of the anchor's connections were read. */
    recount() { this._syncReadout(); }

    /** The anchor's connections on the docked map, before and after: its places under the saved settings and under these. */
    _linksRead() {
        const n = this.docked && this.backend.view ? this.view.connectionsUnder?.([this.saved.view, (this.held ? this.saved : this.values).view]) : null;
        if (!n) return '';
        return `<span>connections <b>${n[0].toLocaleString()}${n[1] === n[0] ? '' : ` → ${n[1].toLocaleString()}`}</b></span>`;
    }

    _renderFoot() {
        const el = this.panel?.querySelector('.tune-status');
        if (!el) return;
        el.textContent = this.failed ? this.failed : (this.backend.named && this.keepStatus) || (this.head ? '' : 'Loading');
    }

    // ---- the worker ----

    async _ensureWorker() {
        const saved = this.view.savedAtlas;
        if (!saved) return;
        const render = this._loadedRender(), base = render || saved;
        if (this.worker && this.workerRun === saved.layoutRun && this.workerBase === base) return this.ready;
        this._stopWorker();
        const worker = this.worker = this.createWorker();
        this.workerRun = saved.layoutRun; this.workerBase = base;
        this.ready = new Promise((resolve, reject) => {
            worker.onmessage = (e) => {
                const msg = e.data;
                if (worker !== this.worker) return;
                if (msg.type === 'ready') { this.head = msg.head; this.failed = null; resolve(msg.head); this._renderPanel(); this._changed(); }
                else if (msg.type === 'result') this._onResult(msg);
                else if (msg.type === 'why') { this._whys?.get(msg.req)?.(msg.why); this._whys?.delete(msg.req); }
                else if (msg.type === 'error') {
                    this.busy = false; this.failed = msg.message;
                    if (msg.seq == null) { reject(new Error(msg.message)); this._stopWorker(); }
                    this._renderFoot();
                }
            };
            worker.onerror = (e) => { this.failed = e.message || 'Tuner failed'; this._renderFoot(); reject(new Error(this.failed)); };
        });
        this.ready.catch(() => {});
        // The table: a URL the worker fetches (the server), or the table itself (a visitor's map).
        // From a render: its table and map, ranked and settled under its tuning's settings.
        const t = render && this._target(), fromRender = t ? { base: this._engineCfg(effectiveSettings(t.values, t.muted)), baseLayout: t.values.layout } : {};
        const init = (from) => { if (worker === this.worker) worker.postMessage({ type: 'init', ...from, atlas: atlasForTuner(base, this.view._slack()), saved: this._engineCfg(this.saved), layout: this.saved.layout, ...fromRender }); };
        const from = this.backend.source(render ? render.render : null);
        if (typeof from?.then === 'function') from.then(init, (err) => { if (worker === this.worker) { this.failed = err?.message || String(err); this._renderFoot(); } });
        else init(from);
        return this.ready;
    }

    _stopWorker() {
        for (const done of this._whys?.values() || []) done({});
        this._whys = null;
        this.worker?.terminate(); this.worker = null; this.ready = null; this.head = null; this.workerRun = null; this.workerBase = null; this.busy = false; this.pending = false;
    }

    _engineCfg(values) {
        return { ...this.cfg, weights: { ...this.cfg.weights, ...values.weights }, groupCaps: { ...this.cfg.groupCaps, ...values.groupCaps }, priorWeight: values.priorWeight };
    }

    /** The settings changed: back to the saved map when they match it, else ask the worker (the newest wins). */
    _changed() {
        if (!this.values || !this.saved) return;
        this._showView();
        this._syncReadout();
        // The base moved (Saved, Discard, another tuning): the worker starts over on it, so the readout is its.
        const rebased = this._rebase();
        if (sameEngine(this.effective, this.saved)) {
            this.pending = false;
            this._apply(null);
            return;
        }
        if (rebased || !this.head || !this.worker) return;
        if (this.busy) { this.pending = true; return; }
        this.busy = true; this.pending = false;
        this.worker.postMessage({ type: 'tune', seq: ++this.seq, cfg: this._engineCfg(this.effective), layout: this.values.layout });
    }

    _onResult(msg) {
        this.busy = false;
        this.lastMs = msg.ms;
        msg.base = this.workerBase;
        this._lastResult = msg;
        // A result for settings since put back to saved is dropped; any other shows, the newest following.
        if (!sameEngine(this.effective, this.saved) && this.view.savedAtlas?.layoutRun === this.workerRun) this._apply(msg);
        if (this.pending) this._changed();
    }

    _apply(result) {
        if (!result && !this.preview) return;
        const saved = this.view.savedAtlas;
        // A render of the tuning on screen takes the preview's place: its map, the preview's shares, its own overlap.
        const rendered = result && this._renderOnScreen();
        // A preview over another base than the one now under it waits for the worker starting over on it.
        if (result && !rendered && result.base !== this._baseAtlas()) return;
        // A preview from a render stands on the render's map but is no render itself. `home`: the saved map under both.
        const { render, renderState, renderReadout, ...base } = result?.base || {};
        this.preview = !result || !saved ? null
            : rendered ? Object.assign(rendered, { seq: result.seq, home: saved, readout: { share: result.share, ...rendered.renderReadout } })
                : Object.assign(previewAtlas(base, result), { seq: result.seq, home: saved, readout: { share: result.share, overlap: result.overlap, empty: result.empty } });
        if (!this.preview) this.hold(false);
        if (!this.held) { this.view.tunePreview(this.preview); this._retune(); }
        this._syncChip();
        this._syncMarks();
        this._syncReadout();
    }

    // ---- Near follows the map on screen ----

    /**
     * Info's Near for map node `id` (`saved`: the server's neighbours): while a preview is on the
     * Collection Graph and not held, its artists, labels and tags come from the preview's ranking,
     * each with the two signals with the largest part as its reasons and `arrived` when the saved
     * list lacks it; albums and tracks stay as saved. Else `saved` as it is.
     */
    async nearFor(id, saved, { limit = 50, types = null } = {}) {
        const atlas = this.held ? null : this.preview, view = this.view;
        const node = atlas?.tuned && view._active && view.tunable ? atlas.byId.get(id) : null;
        if (!node || !MAP_KINDS.has(node.type)) return saved;
        // Under a render: the render's own rows and stored reasons.
        if (atlas.render) {
            const held = new Set((saved || []).map((n) => n.id));
            let out;
            try { out = await this.fetchJson(`/api/similarity/neighbours/${encodeURIComponent(id)}?tuning=${encodeURIComponent(atlas.render)}&limit=${limit}${types ? `&types=${encodeURIComponent(types.join(','))}` : ''}`); } catch { return saved; }
            if (this.preview !== atlas) return this.nearFor(id, saved, { limit, types });
            return (out?.neighbours || []).map((n) => (MAP_KINDS.has(n.type) && !held.has(n.id) ? { ...n, arrived: true } : n));
        }
        const t = atlas.tuned, held = new Set((saved || []).map((n) => n.id)), mine = [];
        for (let r = 0; r < t.topCount[node.i]; r++) {
            const m = atlas.nodes[t.top[node.i * t.k + r]];
            if (MAP_KINDS.has(m.type)) mine.push({ id: m.id, type: m.type, name: m.name, score: Math.round(t.topScore[node.i * t.k + r] * 1000) / 1000, linked: 0, reasons: [], arrived: !held.has(m.id) });
        }
        const why = await this._why(id, mine.map((n) => n.id));
        if (this.preview !== atlas) return this.nearFor(id, saved);
        for (const n of mine) n.reasons = (why[n.id] || []).map((signal, k) => ({ signal, s: 1 - k / 10, detail: SIGNAL_NAME[signal] || signal }));
        return [...mine, ...(saved || []).filter((n) => !MAP_KINDS.has(n.type))];
    }

    /** The two strongest signals for each pair (id, other) under the settings on screen, from the worker. */
    _why(id, others) {
        if (!this.worker || !this.head || !others.length) return Promise.resolve({});
        this._whys ||= new Map();
        const req = (this._whyReq = (this._whyReq || 0) + 1);
        return new Promise((resolve) => {
            this._whys.set(req, resolve);
            this.worker.postMessage({ type: 'why', req, id, others, cfg: this._engineCfg(this.effective) });
        });
    }

    /** The map on screen changed: Info's Near follows it. */
    _retune() { this.view.app?.panel?.retune?.(); }

    /** The selection's neighbours on a preview: each one's why-line names the pair's two strongest signals (`Lists · Year`). */
    async whyFocus() {
        const view = this.view, f = view.focus, atlas = this.preview;
        if (!f || f.outside || !atlas || this.held || !f.hood?.size) return;
        // Under a render the why-line is its stored reasons, as on the saved map.
        if (atlas.render) {
            let out;
            try { out = await this.fetchJson(`/api/similarity/neighbours/${encodeURIComponent(f.id)}?tuning=${encodeURIComponent(atlas.render)}&limit=50`); } catch { return; }
            if (view.focus !== f || this.preview !== atlas) return;
            for (const n of out?.neighbours || []) if (f.hood.has(n.id)) f.hood.set(n.id, { ...f.hood.get(n.id), reasons: n.reasons });
            return;
        }
        const why = await this._why(f.id, [...f.hood.keys()]);
        if (view.focus !== f || this.preview !== atlas) return;
        for (const [id, n] of f.hood) {
            const two = why[id] || [];
            if (two.length) f.hood.set(id, { ...n, reasons: [{ signal: two[0], line: two.map((s) => SIGNAL_NAME[s] || s).join(' · ') }] });
        }
    }

    /** The atlas the view should show for `saved`: the preview while one is on over this layout, else null. */
    atlasFor(saved) {
        if (!this.preview) {
            // The panel was open before this map came in (or a new one replaced it): the worker starts on it.
            if (this.isOpen && this.saved) this._ensureWorker()?.catch((err) => { this.failed = err.message; this._renderFoot(); });
            return null;
        }
        if (this.preview.home === saved) return this.preview;
        // The map was laid out again meanwhile: the worker starts over on it and the preview follows.
        this.preview = null;
        this._syncChip();
        this._syncReadout();
        if (this.worker || this.isOpen) this._ensureWorker()?.then(() => this._changed()).catch(() => {});
        return null;
    }

    // ---- Keep ----

    /** Did the page go while Keep was under way? Then nothing is left to retry. */
    _undockedNow() { return Boolean(this.backend.view && !this.docked && !this.isOpen); }

    async keep() {
        const patch = changedSettings(this.effective, this.saved);
        if (!Object.keys(patch).length || this.keeping) return;
        this.keeping = true; this.failed = null;
        this._syncMarks(); this._renderFoot(); this._syncChip();
        try {
            await this.backend.keep({ patch, effective: this.effective, defaults: this.defaults }, {
                status: (word) => { this.keepStatus = word; this._renderFoot(); this._syncReadout(); },
                // The kept settings are the saved ones from here, before the map that shows them is in.
                saved: (body) => { this.cfg = body.config; this.saved = settingsOf(body.config, body.layout, body.view); this.layoutPending = Boolean(body.layoutPending); this.view.viewSaved?.(this.saved.view, patch.view); },
                reload: () => this.view.reloadSaved(),
            });
        } catch (err) {
            this.failed = err.message;
        }
        this.keeping = false; this.keepStatus = null;
        if (this._undockedNow()) this._restore();
        this._syncMarks(); this._renderFoot(); this._syncChip(); this._syncReadout();
    }
}
