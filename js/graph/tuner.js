// The atlas tuner (docs/specs/2026-11-26-atlas-tuner-design.md): the Tune chip and its panel over
// the Collection Graph. A slider per signal, per capped group and for Prior; each change goes to
// the tuner's worker (tuner-worker.js), whose result the map takes in one ease (AtlasView
// tunePreview). Nothing is saved until Keep, which merges the changed settings into the saved
// overrides (PATCH /api/similarity/config) and waits for the rebuilt map. Discard returns to the
// saved settings; Defaults previews the engine's. App only, desktop only, Collection only.
import { previewAtlas, atlasForTuner } from './atlas-data.js';
import { escapeHtml } from '../html.js';

/** The panel's groups, in order: each signal's name (its id shows on hover) and the cap's group, if any. */
export const TUNE_GROUPS = Object.freeze([
    { key: 'library', name: 'Library', open: true, signals: [['tags', 'Tags'], ['genre', 'Genre'], ['artist', 'Artists'], ['label', 'Labels'], ['bpm', 'BPM'], ['key', 'Key']] },
    { key: 'time', name: 'Time', cap: 'time', signals: [['year', 'Year'], ['era', 'Era']] },
    { key: 'together', name: 'Together', cap: 'together', open: true, signals: [['curation', 'Lists'], ['plays', 'Plays']] },
    { key: 'discogs', name: 'Discogs', signals: [['discogs-identity', 'Aliases'], ['discogs-membership', 'Members'], ['label-family', 'Label family'], ['credits', 'Credits']] },
    { key: 'facts', name: 'Facts', signals: [['place', 'Place'], ['samples', 'Samples'], ['members', 'Members']] },
    { key: 'wikipedia', name: 'Wikipedia', cap: 'wikipedia', signals: [['wiki-links', 'Links'], ['wiki-cocite', 'Co-cited'], ['wiki-categories', 'Categories']] },
]);
const PRIOR = { max: 24, step: 0.5 };
const STEP = 0.25;
const OPEN_KEY = 'umm.tune.open';
const POLL_MS = 2000;
/** How long Keep waits for the rebuilt map's step layouts: 10 minutes of polls. */
const KEEP_LAYOUT_TRIES = 300;

/** A slider's range for a default `d`: 0 to 3 × d in quarter steps, wide enough for the saved value. */
export const rangeFor = (d, saved = d) => Math.max(STEP * 4, Math.ceil((Math.max(3 * d, saved) / STEP)) * STEP);
const fmt = (v) => String(Math.round(v * 100) / 100);
const same = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 1e-9;

/** The tuner's own settings out of an engine config: { weights, groupCaps, priorWeight }. */
export function settingsOf(cfg) {
    const weights = {}, groupCaps = {};
    for (const g of TUNE_GROUPS) {
        for (const [id] of g.signals) weights[id] = cfg.weights?.[id] ?? 0;
        if (g.cap) groupCaps[g.cap] = cfg.groupCaps?.[g.cap] ?? 0;
    }
    return { weights, groupCaps, priorWeight: cfg.priorWeight ?? 0 };
}

/** Do two settings agree on every slider? */
export function sameSettings(a, b) {
    return same(a.priorWeight, b.priorWeight) && Object.keys(a.weights).every((id) => same(a.weights[id], b.weights[id]))
        && Object.keys(a.groupCaps).every((g) => same(a.groupCaps[g], b.groupCaps[g]));
}

/** What Keep sends: only the settings that differ from saved. */
export function changedSettings(values, saved) {
    const out = {};
    for (const [id, w] of Object.entries(values.weights)) if (!same(w, saved.weights[id])) (out.weights ||= {})[id] = w;
    for (const [g, c] of Object.entries(values.groupCaps)) if (!same(c, saved.groupCaps[g])) (out.groupCaps ||= {})[g] = c;
    if (!same(values.priorWeight, saved.priorWeight)) out.priorWeight = values.priorWeight;
    return out;
}

const clone = (s) => ({ weights: { ...s.weights }, groupCaps: { ...s.groupCaps }, priorWeight: s.priorWeight });

const defaultFetch = async (url, init) => {
    const res = await fetch(url, init);
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err; }
    return res.status === 204 ? null : res.json();
};

export class AtlasTuner {
    constructor(view, { fetchJson = defaultFetch, createWorker = () => new Worker(new URL('./tuner-worker.js', import.meta.url), { type: 'module' }), storage = globalThis.localStorage, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
        Object.assign(this, { view, fetchJson, createWorker, storage, wait });
        this.isOpen = false; this.worker = null; this.ready = null; this.head = null; this.workerRun = null;
        this.cfg = null; this.saved = null; this.defaults = null; this.values = null;
        this.seq = 0; this.busy = false; this.pending = false; this.preview = null; this.keeping = false; this.failed = null; this.available = null;
        this.chip = null; this.panel = null;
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

    /** The view's DOM goes: the panel with it. The worker stays while a preview is on. */
    unmount() {
        this.panel?.remove(); this.panel = null; this.chip = null; this.host = null;
        if (!this._holding()) this._stopWorker();
    }

    /** Does the worker outlive the panel: a preview on (or asked for), or Keep under way? */
    _holding() { return Boolean(this.preview || this.keeping || (this.values && this.saved && !sameSettings(this.values, this.saved))); }

    async _probe() {
        if (this.head || this.available != null) return this._syncChip();
        try { const res = await fetch('/api/similarity/likeness', { method: 'HEAD' }); this.available = res.ok; } catch { this.available = false; }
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
        this.panel?.remove(); this.panel = null;
        this._syncChip();
        this.chip?.focus();
        if (!this._holding()) this._stopWorker();
    }

    async _loadConfig() {
        const body = await this.fetchJson('/api/similarity/config');
        this.cfg = body.config;
        this.saved = settingsOf(body.config);
        this.defaults = settingsOf(body.defaults);
        this.values ||= clone(this.saved);
    }

    _openGroups() {
        try { const v = JSON.parse(this.storage?.getItem(OPEN_KEY) || 'null'); if (Array.isArray(v)) return new Set(v); } catch { /* a lost preference */ }
        return new Set(TUNE_GROUPS.filter((g) => g.open).map((g) => g.key));
    }

    _renderPanel() {
        if (!this.host || !this.saved) return;
        this.panel?.remove();
        const open = this._openGroups(), cover = this.head?.coverage || {};
        const row = (id, name, value, max, step, { cap = false, title = id } = {}) => `<label class="tune-row${cap ? ' tune-cap' : ''}" title="${escapeHtml(title)}">
            <span class="tune-name">${escapeHtml(name)}</span>
            <span class="tune-track"><input type="range" min="0" max="${max}" step="${step}" value="${value}" data-${cap ? 'cap' : 'signal'}="${escapeHtml(id)}" aria-label="${escapeHtml(name)}">${cap ? '' : `<i class="tune-cover" style="width:${Math.round((cover[id] ?? 0) * 100)}%"></i>`}</span>
            <output>${fmt(value)}</output></label>`;
        const groups = TUNE_GROUPS.map((g) => {
            const isOpen = open.has(g.key);
            const capRow = g.cap ? row(g.cap, 'Cap', this.values.groupCaps[g.cap], rangeFor(this.defaults.groupCaps[g.cap], this.saved.groupCaps[g.cap]), STEP, { cap: true, title: `${g.cap} cap` }) : '';
            const rows = g.signals.map(([id, name]) => row(id, name, this.values.weights[id], rangeFor(this.defaults.weights[id], this.saved.weights[id]), STEP)).join('');
            return `<section class="tune-group" data-group="${g.key}">
                <button type="button" class="tune-head" aria-expanded="${isOpen}">${escapeHtml(g.name)}<span class="tune-mark" aria-hidden="true"></span></button>
                <div class="tune-rows"${isOpen ? '' : ' hidden'}>${capRow}${rows}</div></section>`;
        }).join('');
        const el = document.createElement('div');
        el.className = 'tune';
        el.id = 'tunePanel';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Tune');
        el.innerHTML = `<div class="tune-top"><span class="tune-title">Tune</span><button type="button" class="tune-x" aria-label="Close" title="Close (Esc)">×</button></div>
            <div class="tune-body">${groups}
            <section class="tune-group tune-prior">${row('priorWeight', 'Prior', this.values.priorWeight, Math.max(PRIOR.max, this.saved.priorWeight), PRIOR.step, { title: 'priorWeight' }).replace('data-signal="priorWeight"', 'data-prior="1"')}</section></div>
            <div class="tune-foot"><span class="tune-status" role="status"></span><span class="tune-actions"><button type="button" data-act="defaults">Defaults</button><button type="button" data-act="discard">Discard</button><button type="button" class="tune-keep" data-act="keep">Keep</button></span></div>`;
        this.host.appendChild(el);
        this.panel = el;
        el.addEventListener('input', (e) => this._onInput(e.target));
        el.addEventListener('keydown', (e) => this._onKey(e));
        el.addEventListener('click', (e) => this._onClick(e));
        this._syncMarks();
        this._renderFoot();
    }

    _onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
        const input = e.target;
        if (input?.type !== 'range' || !e.shiftKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const step = Number(input.getAttribute('step')) * 4, dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
        input.value = String(Math.max(0, Math.min(Number(input.getAttribute('max')), Number(input.value) + dir * step)));
        this._onInput(input);
    }

    _onClick(e) {
        const head = e.target.closest?.('.tune-head');
        if (head) {
            const rows = head.nextElementSibling, open = head.getAttribute('aria-expanded') !== 'true';
            head.setAttribute('aria-expanded', String(open));
            rows.hidden = !open;
            const keys = [...this.panel.querySelectorAll('.tune-group[data-group]')].filter((g) => g.querySelector('.tune-head').getAttribute('aria-expanded') === 'true').map((g) => g.dataset.group);
            try { this.storage?.setItem(OPEN_KEY, JSON.stringify(keys)); } catch { /* a UI preference only */ }
            return;
        }
        if (e.target.closest?.('.tune-x')) return this.close();
        const act = e.target.closest?.('[data-act]')?.dataset.act;
        if (act === 'defaults') this.setValues(clone(this.defaults));
        else if (act === 'discard') this.setValues(clone(this.saved));
        else if (act === 'keep') this.keep();
    }

    _onInput(input) {
        if (this.keeping) return;
        const v = Number(input.value);
        if (input.dataset.signal) this.values.weights[input.dataset.signal] = v;
        else if (input.dataset.cap) this.values.groupCaps[input.dataset.cap] = v;
        else if (input.dataset.prior) this.values.priorWeight = v;
        else return;
        input.closest('.tune-row').querySelector('output').textContent = fmt(v);
        this._syncMarks();
        this._changed();
    }

    /** Set every slider (Defaults, Discard) and preview it. */
    setValues(values) {
        this.values = values;
        for (const input of this.panel?.querySelectorAll('input[type="range"]') || []) {
            const v = input.dataset.signal ? values.weights[input.dataset.signal] : input.dataset.cap ? values.groupCaps[input.dataset.cap] : values.priorWeight;
            input.value = String(v);
            input.closest('.tune-row').querySelector('output').textContent = fmt(v);
        }
        this._syncMarks();
        this._changed();
    }

    /** A value away from saved shows in the accent, and its group's header says it holds one. */
    _syncMarks() {
        if (!this.panel) return;
        for (const input of this.panel.querySelectorAll('input[type="range"]')) {
            const saved = input.dataset.signal ? this.saved.weights[input.dataset.signal] : input.dataset.cap ? this.saved.groupCaps[input.dataset.cap] : this.saved.priorWeight;
            input.closest('.tune-row').classList.toggle('is-changed', !same(Number(input.value), saved));
        }
        for (const g of this.panel.querySelectorAll('.tune-group')) g.classList.toggle('is-changed', Boolean(g.querySelector('.tune-row.is-changed')));
        const changed = !sameSettings(this.values, this.saved);
        for (const act of ['discard', 'keep']) { const b = this.panel.querySelector(`[data-act="${act}"]`); if (b) b.disabled = !changed || this.keeping; }
        const d = this.panel.querySelector('[data-act="defaults"]');
        if (d) d.disabled = this.keeping || sameSettings(this.values, this.defaults);
        for (const input of this.panel.querySelectorAll('input[type="range"]')) input.disabled = this.keeping;
    }

    _renderFoot() {
        const el = this.panel?.querySelector('.tune-status');
        if (!el) return;
        el.textContent = this.failed ? this.failed : this.keepStatus || (this.head ? '' : 'Loading');
    }

    // ---- the worker ----

    async _ensureWorker() {
        const saved = this.view.savedAtlas;
        if (!saved) return;
        if (this.worker && this.workerRun === saved.layoutRun) return this.ready;
        this._stopWorker();
        const worker = this.worker = this.createWorker();
        this.workerRun = saved.layoutRun;
        this.ready = new Promise((resolve, reject) => {
            worker.onmessage = (e) => {
                const msg = e.data;
                if (worker !== this.worker) return;
                if (msg.type === 'ready') { this.head = msg.head; this.failed = null; resolve(msg.head); this._renderPanel(); this._changed(); }
                else if (msg.type === 'result') this._onResult(msg);
                else if (msg.type === 'steps') this._onSteps(msg);
                else if (msg.type === 'error') {
                    this.busy = false; this.failed = msg.message;
                    if (msg.seq == null) { reject(new Error(msg.message)); this._stopWorker(); }
                    this._renderFoot();
                }
            };
            worker.onerror = (e) => { this.failed = e.message || 'Tuner failed'; this._renderFoot(); reject(new Error(this.failed)); };
        });
        this.ready.catch(() => {});
        worker.postMessage({ type: 'init', url: '/api/similarity/likeness', atlas: atlasForTuner(saved, this.view._slack()), saved: this._engineCfg(this.saved) });
        return this.ready;
    }

    _stopWorker() {
        this.worker?.terminate(); this.worker = null; this.ready = null; this.head = null; this.workerRun = null; this.busy = false; this.pending = false;
    }

    _engineCfg(values) {
        return { ...this.cfg, weights: { ...this.cfg.weights, ...values.weights }, groupCaps: { ...this.cfg.groupCaps, ...values.groupCaps }, priorWeight: values.priorWeight };
    }

    /** The settings changed: back to the saved map when they match it, else ask the worker (the newest wins). */
    _changed() {
        if (!this.values || !this.saved) return;
        if (sameSettings(this.values, this.saved)) {
            this.pending = false;
            this._apply(null);
            return;
        }
        if (!this.head || !this.worker) return;
        if (this.busy) { this.pending = true; return; }
        this.busy = true; this.pending = false;
        this.worker.postMessage({ type: 'tune', seq: ++this.seq, cfg: this._engineCfg(this.values), upTo: this.view.detail ?? 0 });
    }

    _onResult(msg) {
        this.busy = false;
        this.lastMs = msg.ms;
        // A result for settings since put back to saved is dropped; any other shows, the newest following.
        if (!sameSettings(this.values, this.saved) && this.view.savedAtlas?.layoutRun === this.workerRun) this._apply(msg);
        if (this.pending) this._changed();
    }

    /** Deeper step layouts for the preview on the map: + reaches them. */
    _onSteps(msg) {
        const p = this.preview;
        if (!p || p.seq !== msg.seq || p.steps.layouts.length !== msg.k) return;
        p.steps = { ...p.steps, counts: p.saved.steps.counts.slice(0, msg.k + 1), layouts: [...p.steps.layouts, msg.layout] };
        this.view.tuneSteps?.(msg.k);
    }

    _apply(result) {
        if (!result && !this.preview) return;
        const saved = this.view.savedAtlas;
        this.preview = result && saved ? Object.assign(previewAtlas(saved, result), { seq: result.seq }) : null;
        this.view.tunePreview(this.preview);
        this._syncChip();
    }

    /** The atlas the view should show for `saved`: the preview while one is on over this layout, else null. */
    atlasFor(saved) {
        if (!this.preview) {
            // The panel was open before this map came in (or a new one replaced it): the worker starts on it.
            if (this.isOpen && this.saved) this._ensureWorker()?.catch((err) => { this.failed = err.message; this._renderFoot(); });
            return null;
        }
        if (this.preview.saved === saved) return this.preview;
        // The map was laid out again meanwhile: the worker starts over on it and the preview follows.
        this.preview = null;
        this._syncChip();
        if (this.worker || this.isOpen) this._ensureWorker()?.then(() => this._changed()).catch(() => {});
        return null;
    }

    // ---- Keep ----

    async keep() {
        const patch = changedSettings(this.values, this.saved);
        if (!Object.keys(patch).length || this.keeping) return;
        this.keeping = true; this.failed = null; this.keepStatus = 'queued';
        this._syncMarks(); this._renderFoot(); this._syncChip();
        let body;
        try {
            const before = (await this.fetchJson('/api/similarity/status')).lastRun?.id ?? 0;
            let run = null;
            body = await this.fetchJson('/api/similarity/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
            for (;;) {
                await this.wait(POLL_MS);
                const s = await this.fetchJson('/api/similarity/status');
                run = s.lastRun;
                this.keepStatus = s.state === 'running' && s.progress?.total ? `running · ${s.progress.done.toLocaleString()} of ${s.progress.total.toLocaleString()}` : s.state;
                this._renderFoot();
                if (s.state !== 'idle' || !run || run.id <= before) continue;
                if (run.error) throw new Error(`Last run failed: ${run.error}`);
                if (run.config_hash === body.configHash) break;
            }
            this.cfg = body.config;
            this.saved = settingsOf(body.config);
            // The rebuilt map is served once its step layouts are worked out (the old one stays up
            // meanwhile): the preview stays until it arrives. A run whose layout failed keeps the old map.
            this.keepStatus = 'laying out';
            this._renderFoot();
            for (let tries = 0; ; tries++) {
                const atlas = await this.view.reloadSaved();
                if (!atlas || run.layout_error || (atlas.layoutRun ?? 0) >= run.id || tries >= KEEP_LAYOUT_TRIES) break;
                await this.wait(POLL_MS);
            }
        } catch (err) {
            this.failed = err.message;
        }
        this.keeping = false; this.keepStatus = null;
        this._syncMarks(); this._renderFoot(); this._syncChip();
    }
}
