// Map settings, behind the sliders (docs/guide/map-and-discover.md): the kinds drawn on the map,
// the lines and their switches (the same choice Connections makes in Info), density, zoom, List in
// view and Tuner. It stays open across changes. On the Mac a panel under the strip; on a phone a sheet.
// A line's row under the pointer or the keys shows that kind of connection on the map until it leaves.
import { kindRows } from './show-menu.js';
import { SHOW_LINES } from './atlas-options.js';
import { LIST_ORDER } from '../explore/relations.js';
import { LAYER_NAMES, lastLayer } from '../explore/layers.js';
import { lineSample } from './connection-lines.js';
import { DENSITIES, DENSITY } from './density.js';
import { openModalSheet } from '../modal-sheet.js';

const LAST = 'One connection stays on';
const toggle = (attr, on) => `<input type="checkbox" ${attr}${on ? ' checked' : ''}><i class="show-toggle" aria-hidden="true"></i>`;
const row = (attr, lead, label, on, more = '', fixed = false) => `<label class="show-item show-row show-kind${on ? ' is-on' : ''}"${more}>${lead}<span class="show-name">${label}</span>${toggle(`${attr} aria-label="${label}"${fixed ? ' disabled' : ''}`, on)}</label>`;

/**
 * The panel's inside. `kinds`: this map's kinds
 * `show`: what is drawn; `layers`: the connections on; `density` 1–7 and `marks`, how many marks are in
 * the clear part of the map; `inView`: how many results List in view would take, `favorites`: are they emphasized, `recent`: are recent releases shown (each null: not offered).
 */
export function settingsHtml({ kinds = [], show = {}, layers = [], changed = false, density = DENSITY, marks = 0, inView = null, tuner = false, favorites = null, recent = null } = {}) {
    const extra = kindRows(show, kinds);
    const stars = favorites == null ? '' : row('data-favorites-out', '', 'Emphasize favorites', favorites);
    const fresh = recent == null ? '' : row('data-recent-releases', '', 'Recent releases', recent);
    const links = SHOW_LINES.map(([key, name]) => row(`data-atlas-show="${key}"`, '', name, Boolean(show[key]))).join('');
    const lines = !layers ? '' : LIST_ORDER.map((key) => row(`data-layer="${key}"`, lineSample(key), LAYER_NAMES[key], layers.includes(key), ` data-layer-row="${key}"${lastLayer(layers, key) ? ` title="${LAST}"` : ''}`, lastLayer(layers, key))).join('');
    return `<div class="ms-part"><div class="ms-head">Show on the map</div>${extra}${stars}${fresh}</div>`
        + `<div class="ms-part"><div class="ms-head">${layers ? 'Connections' : 'Lines'}${changed ? '<button type="button" class="ms-reset" data-layers-reset>Reset</button>' : ''}</div>${lines}${links}</div>`
        + `<div class="ms-part ms-line"><label class="ms-head" for="mapDensity">Density</label><input type="range" id="mapDensity" min="1" max="${DENSITIES}" step="1" value="${density}" data-density><output class="ms-n" for="mapDensity" data-marks aria-label="Marks in view">${Number(marks).toLocaleString()}</output></div>`
        + '<div class="ms-part ms-line"><span class="ms-head">Zoom</span><span class="atlas-zoom"><button type="button" data-lens="-1" aria-label="Zoom out" title="Zoom out">−</button><button type="button" data-lens="1" aria-label="Zoom in" title="Zoom in">+</button></span></div>'
        + `<div class="ms-part ms-acts">${inView == null ? '' : `<button type="button" class="ms-act" data-list-in-view${inView ? '' : ' disabled'}>List in view (${Number(inView).toLocaleString()})</button>`}${tuner ? '<button type="button" class="ms-act" data-tuner>Tuner</button>' : ''}</div>`;
}

export default class MapSettings {
    /** `read()` gives settingsHtml's values; `on` the actions: layer(key, on), favorites(on), recent(on), reset(), density(n), zoom(dir), listInView(), tuner(), preview(key or null). */
    constructor({ host, button, read, on, phone = false, sheets = null, doc = globalThis.document }) {
        Object.assign(this, { host, button, read, on, phone, sheets, doc });
        this.open = false; this.sheet = null;
        const box = this.box = doc.createElement('div');
        box.className = 'map-settings atlas-pop'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Map settings');
        box.addEventListener('change', (e) => {
            const layer = e.target.dataset?.layer;
            if (layer) on.layer(layer, e.target.checked);
            else if (e.target.matches?.('[data-favorites-out]')) on.favorites(e.target.checked);
            else if (e.target.matches?.('[data-recent-releases]')) on.recent(e.target.checked);
        });
        box.addEventListener('input', (e) => { if (e.target.matches?.('[data-density]')) { on.density(Number(e.target.value)); this.count(); } });
        box.addEventListener('click', (e) => {
            const lens = Number(e.target.closest?.('[data-lens]')?.dataset.lens) || 0;
            if (lens) on.zoom(lens);
            else if (e.target.closest?.('[data-layers-reset]')) on.reset();
            else if (e.target.closest?.('[data-list-in-view]')) { this.close(); on.listInView(); }
            else if (e.target.closest?.('[data-tuner]')) { this.close(); on.tuner(); }
        });
        const over = (e) => on.preview(e.target.closest?.('[data-layer-row]')?.dataset.layerRow || null);
        box.addEventListener('pointerover', over); box.addEventListener('focusin', over);
        box.addEventListener('pointerleave', () => on.preview(null)); box.addEventListener('focusout', () => on.preview(null));
        for (const t of ['pointerdown', 'wheel', 'dblclick']) box.addEventListener(t, (e) => e.stopPropagation());
        this._outside = (e) => { if (this.open && !this.phone && !box.contains(e.target) && !button.contains(e.target)) this.close({ focus: false }); };
        this._press = () => this.toggle();
        button.addEventListener('click', this._press);
    }

    toggle() { return this.open ? this.close() : this._open(); }

    async _open() {
        this.open = true;
        this.render();
        this.button.setAttribute('aria-expanded', 'true');
        this.doc.addEventListener('pointerdown', this._outside, true);
        if (!this.phone) { this.host.append(this.box); this.box.querySelector('input, button')?.focus({ preventScroll: true }); return; }
        const sheet = await openModalSheet({ key: 'map-settings', label: 'Map settings', body: this.box, sheets: this.sheets, doc: this.doc, onClose: () => { this.sheet = null; this.close({ focus: false }); } });
        if (this.open) this.sheet = sheet; else sheet?.close();
    }

    /** Closed: true when it was open. Focus goes back to the sliders. */
    close({ focus = true } = {}) {
        if (!this.open) return false;
        this.open = false;
        this.on.preview(null);
        this.doc.removeEventListener('pointerdown', this._outside, true);
        this.button.setAttribute('aria-expanded', 'false');
        if (this.sheet) this.sheet.close(); else this.box.remove();
        if (focus) this.button.focus?.({ preventScroll: true });
        return true;
    }

    destroy() { this.close({ focus: false }); this.button.removeEventListener('click', this._press); }

    /** What it shows changed: drawn again, focus staying on the control pressed. */
    sync() {
        if (!this.open) return;
        const at = this.box.contains(this.doc.activeElement) ? this.doc.activeElement : null;
        const sel = ['data-atlas-show', 'data-favorites-out', 'data-recent-releases', 'data-layer', 'data-lens', 'data-density'].filter((a) => at?.hasAttribute?.(a)).map((a) => `[${a}="${at.getAttribute(a)}"]`)[0];
        // The slider being dragged stays the same element.
        if (at?.matches?.('[data-density]')) { this.count(); return; }
        this.render();
        if (sel) this.box.querySelector(sel)?.focus({ preventScroll: true });
    }

    /** The counts alone, as the camera moves. */
    count() {
        if (!this.open) return;
        const { marks = 0, inView = null } = this.read(), out = this.box.querySelector('[data-marks]'), list = this.box.querySelector('[data-list-in-view]');
        if (out) out.textContent = Number(marks).toLocaleString();
        if (list && inView != null) { list.textContent = `List in view (${Number(inView).toLocaleString()})`; list.disabled = !inView; }
    }

    render() { this.box.innerHTML = settingsHtml(this.read()); }
}
