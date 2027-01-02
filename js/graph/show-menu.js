// Table picks a single kind. Map and Map settings share the same independent switches.
import { SHOW_LINES, NODE_KINDS } from './atlas-options.js';
import { newRowHtml } from '../new-tracks.js';

const LINE_TITLES = { links: 'The lines between marks. Off, the marks stay' };
const LAST_KIND = 'One kind stays on, or the map is empty';
const CHEVRON = '<svg class="kind-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The kinds in the menu's order, each with its shape on the map (a track its soft disc), filled, no outline. */
export const KINDS = [
    ['track', 'Tracks', '<circle cx="6" cy="6" r="4.4" opacity=".4"/><circle cx="6" cy="6" r="2.8" opacity=".6"/>'],
    ['artist', 'Artists', '<circle cx="6" cy="6" r="4.4"/>'],
    ['album', 'Albums', '<rect x="1.6" y="1.6" width="8.8" height="8.8" rx="2"/>'],
    ['label', 'Labels', '<path d="M1.5 10.5V2.5l8 8z"/>'],
    ['tag', 'Tags', '<path d="M6 .9 11.1 6 6 11.1.9 6z"/>'],
];
export const kindLabel = (kind) => KINDS.find(([k]) => k === kind)?.[1] || 'Show';

/** Is `key` the last node kind on, which can't be turned off (NODE_KINDS)? */
const lastKind = (show, key, kinds) => {
    const on = (kinds || NODE_KINDS).filter((k) => show?.[k] !== false);
    return on.length === 1 && on[0] === key;
};

const box = (attr, on, disabled = false) => `<input type="checkbox" ${attr}${on ? ' checked' : ''}${disabled ? ' disabled' : ''}>`;
export const shapeSvg = (shape) => `<svg class="show-shape" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${shape}</svg>`;

/** A switch, drawn (`.show-toggle`) behind its checkbox. */
const toggle = (attr, on, disabled = false) => `${box(attr, on, disabled)}<i class="show-toggle" aria-hidden="true"></i>`;

/** A row that is one switch: its name (a kind's shape before it), then the switch. */
const switchRow = (key, label, on, { shape = '', fixed = false, title = '' } = {}) => `<label class="show-item show-row show-kind${on ? ' is-on' : ''}"${title ? ` title="${title}"` : ''}>${shape}<span class="show-name">${label}</span>${toggle(`data-atlas-show="${key}" aria-label="${label}"`, on, fixed)}</label>`;

/** Only kinds available on this map count toward the last visible switch. */
export function kindRows(show, kinds) {
    return KINDS.filter(([key]) => !kinds || kinds.includes(key)).map(([key, label, shape]) => {
        const last = lastKind(show, key, kinds);
        return switchRow(key, label, show?.[key] !== false, { shape: shapeSvg(shape), fixed: last, title: last ? LAST_KIND : '' });
    }).join('');
}

function pickRow([key, label, shape], picked) {
    return `<div class="show-row${picked ? ' is-picked' : ''}"><button type="button" class="show-item kind-pick${picked ? ' is-on' : ''}" role="menuitemradio" aria-checked="${picked}" data-kind-pick="${key}">${shape ? shapeSvg(shape) : ''}<span class="show-name">${label}</span></button></div>`;
}

export function showMenuHtml(show, open, { kind = null, graph = true, kinds = null, fresh = null } = {}) {
    const has = (key) => !kinds || kinds.includes(key);
    const visible = KINDS.filter(([key]) => has(key) && show?.[key] !== false);
    const label = graph ? visible.map(([, name]) => name).join(', ') || 'Show' : kindLabel(kind);
    const shapes = graph && (!kind || visible.length > 1);
    const content = shapes ? `<span class="chip-shapes">${visible.map(([, , shape]) => shapeSvg(shape)).join('')}</span>` : label;
    const chip = `<button type="button" class="atlas-chip show-chip${shapes ? '' : ' kind-chip'}" data-show-toggle aria-expanded="${open}" aria-haspopup="true"${shapes ? ` aria-label="Show: ${label}" title="${label}"` : ''}>${content}${CHEVRON}</button>`;
    if (!open) return chip;
    // Under the rule: New, then on a map Links, then Filter.
    const lines = graph ? SHOW_LINES.map(([key, name]) => switchRow(key, name, Boolean(show?.[key]), { title: LINE_TITLES[key] })).join('') : '';
    const under = `${fresh ? newRowHtml(fresh) : ''}${lines}`;
    const kindsHtml = graph ? kindRows(show, kinds) : KINDS.filter(([key]) => has(key) || key === kind).map((k) => pickRow(k, k[0] === kind)).join('');
    return `${chip}<div class="atlas-pop show-pop${graph ? ' has-switches' : ''}" role="group" aria-label="${label}">${kindsHtml}${under ? `<hr class="show-rule">${under}` : ''}</div>`;
}

export default class ShowMenu {
    /**
     * Draw the chip into `host`; `show()` reads what the map shows now, `kind()` the picked kind
     * (null: Discover's Show), `graph()` whether a map is on screen, `kinds()` the kinds the map
     * has (null: all). `onPick(kind)` opens that kind's tab. With `onFilter`, the menu ends with
     * Filter, its count from `filterCount()`. `fresh()`: Show › New's choice for its row, or null.
     */
    constructor(host, { show = () => ({}), kind = () => null, graph = () => true, kinds = () => null, onPick = null, fresh = () => null } = {}) {
        this.host = host; this.show = show; this.open = false;
        Object.assign(this, { kind, graph, kinds, onPick, fresh });
        this._outside = (e) => { if (this.open && !this.host.contains(e.target)) this.close(); };
        host.addEventListener('click', (e) => {
            const pick = e.target.closest('[data-kind-pick]');
            if (pick) { this.close({ restoreFocus: true }); if (pick.dataset.kindPick !== this.kind()) this.onPick?.(pick.dataset.kindPick); return; }
            if (e.target.closest('[data-show-toggle]')) this.toggle();
        });
        host.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this.open) return;
            e.preventDefault(); e.stopPropagation();
            this.close({ restoreFocus: true });
        });
        host.ownerDocument.addEventListener('pointerdown', this._outside, true);
        this.render();
    }

    destroy() { this.host.ownerDocument.removeEventListener('pointerdown', this._outside, true); }

    /** Back on screen after destroy() (the map suspended and resumed): it listens for clicks elsewhere again. */
    attach() { this.host.ownerDocument.addEventListener('pointerdown', this._outside, true); }

    toggle() {
        if (this.open) { this.close({ restoreFocus: true }); return; }
        this.open = true; this.render();
        (this.host.querySelector('[data-kind-pick].is-on') || this.host.querySelector('[data-atlas-show]:not(:disabled), [data-show-new]:checked'))?.focus();
    }

    close({ restoreFocus = false } = {}) {
        if (!this.open) return false;
        const hadFocus = this.host.contains(this.host.ownerDocument.activeElement);
        this.open = false;
        this.render();
        if (restoreFocus || hadFocus) this.host.querySelector('[data-show-toggle]')?.focus();
        return true;
    }

    /** What the map shows or the kind changed: the chip, and an open menu, are drawn again, focus staying on the box pressed. */
    sync() {
        const active = this.open && this.host.contains(this.host.ownerDocument.activeElement) ? this.host.ownerDocument.activeElement : null;
        const key = active?.dataset?.atlasShow, fresh = active?.matches?.('[data-show-new]');
        this.render();
        if (key) this.host.querySelector(`[data-atlas-show="${key}"]`)?.focus();
        else if (fresh) this.host.querySelector('[data-show-new]:checked')?.focus();
    }

    render() {
        this.host.innerHTML = showMenuHtml(this.show(), this.open, { kind: this.kind(), graph: this.graph(), kinds: this.kinds(), fresh: this.fresh() });
    }
}

/**
 * The kind menu over any short list, one of them picked: Settings' pages on the Mac's line (place-card.js). `rows()` is
 * [[id, label]], `kind()` the current id, `label` what the menu lists; `onPick(id)` runs for another than the current one.
 */
export class PickMenu extends ShowMenu {
    constructor(host, { rows, label = '', ...opts }) { super(host, { ...opts, graph: () => false, kinds: () => ({ rows: rows(), label }) }); }

    sync() {
        const chip = this.host.querySelector('[data-show-toggle]'), had = chip && this.host.ownerDocument.activeElement === chip;
        super.sync();
        if (had && !this.open) this.host.querySelector('[data-show-toggle]').focus();
    }

    render() {
        const { rows, label } = this.kinds(), picked = this.kind();
        this.host.innerHTML = `<button type="button" class="atlas-chip show-chip kind-chip" data-show-toggle aria-expanded="${this.open}" aria-haspopup="true">${rows.find(([id]) => id === picked)?.[1] || ''}${CHEVRON}</button>`
            + (this.open ? `<div class="atlas-pop show-pop" role="group" aria-label="${label}">${rows.map((row) => pickRow(row, row[0] === picked)).join('')}</div>` : '');
    }
}
