// The right-hand slot: one column at the right of Collection and Discover with two fixed tabs, Gigs and Info,
// and of Tools with Info alone. There is no ×: the slot
// collapses to a thin strip naming both tabs. Content stays with its owners:
// the detail panel renders into the Info pane (detail-panel.js), the gig panel
// into the Gigs pane (gig-panel.js). Pure rules first; the class is the DOM.
//
// Keys: Esc collapses, `]` toggles collapsed/expanded (⌘] stays browser
// forward). State `umm.rightSlot = { collapsed, tab, auto }`.
//
// On the phone layout the slot is Info's sheet (info-sheet.js), with no strip: it is away
// (collapsed, until Info has something), at its line, at a third or full (`snap`). Its
// line (`.rs-line`) is drawn by its owners: the map's selection bar and Info's own line.
// Nothing of it is stored.
import { escapeHtml as esc } from './html.js';
import { VIEWER } from './viewer-profile.js';
import { PHONE } from './phone.js';

export const SLOT_SECTIONS = ['collection', 'discover', 'tools'];
// Sections whose slot has the Gigs tab as well as Info.
const GIG_SECTIONS = ['collection'];
export const TAB_LABELS = { gig: 'Gigs', discover: 'Discover', details: 'Info' };
const STORAGE_KEY = 'umm.rightSlot';

export const slotAllowed = (section) => SLOT_SECTIONS.includes(section);

export const SNAPS = ['line', 'third', 'full'];

/** What the slot shows in a section: Gigs and Info in Collection, Discover and Info in Discover, Info in Tools, nothing elsewhere.
 *  On a phone Collection's is Info alone: the gig panel is reached in Gigs. */
export function slotView(state, section, { phone = false } = {}) {
    const tabs = !slotAllowed(section) ? [] : VIEWER || section === 'tools' ? ['details'] : GIG_SECTIONS.includes(section) ? (phone ? ['details'] : ['gig', 'details']) : ['discover', 'details'];
    const tab = tabs.includes(state.tab) ? state.tab : tabs[0] || null;
    return { tabs, tab, hidden: !tabs.length, collapsed: !tabs.length || Boolean(state.collapsed) };
}

// `auto` marks a collapse the slot made itself because Info was empty. Anything
// the user does to the slot clears it, so a slot the user closed stays closed.
export const toggleCollapsed = (state) => ({ ...state, collapsed: !state.collapsed, auto: false });
export const collapseSlot = (state) => ({ ...state, collapsed: true, auto: false });
export const expandSlot = (state, tab = state.tab) => ({ ...state, tab, collapsed: false, auto: false });

/** Info has nothing to show: collapse to the strip, only when Info is the open tab. */
export function autoCollapse(state, section, opts) {
    const v = slotView(state, section, opts);
    return v.hidden || v.collapsed || v.tab !== 'details' ? state : { ...state, collapsed: true, auto: true };
}

/** Collapsed only because Info was empty, and Info is still the tab here: content opens it again. */
export function awaitsInfo(state, section, opts) {
    const v = slotView(state, section, opts);
    return Boolean(state.auto) && !v.hidden && v.collapsed && v.tab === 'details';
}

/** The sheet away on a phone: Info's tab, waiting for content. */
export const AWAY = Object.freeze({ tab: 'details', collapsed: true, auto: true });

/** Where a phone's sheet stands after a move: `to` names the snap point, `raise` lifts a line to a third, `lower` brings it down to its line; a sheet that was away starts at its line. */
export function nextSnap(snap, { wasCollapsed = false, raise = false, lower = false, to = null } = {}) {
    if (SNAPS.includes(to)) return to;
    const at = wasCollapsed || !SNAPS.includes(snap) ? 'line' : snap;
    if (lower) return 'line';
    return raise && at === 'line' ? 'third' : at;
}

/** The first visit starts collapsed to the strip, on Gigs; a phone starts with its sheet away. */
export function readSlotState(storage = globalThis.localStorage, { phone = false } = {}) {
    if (phone) return { ...AWAY };
    const first = { tab: VIEWER ? 'details' : 'gig', collapsed: true, auto: false };
    try {
        const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
        if (!saved) return first;
        const collapsed = Boolean(saved.collapsed);
        return { tab: VIEWER ? 'details' : TAB_LABELS[saved.tab] ? saved.tab : 'gig', collapsed, auto: collapsed && Boolean(saved.auto) };
    } catch (_) { return first; }
}

export default class RightSlot {
    constructor({ app, storage = globalThis.localStorage, phone = PHONE } = {}) {
        this.app = app;
        this.storage = storage;
        this.phone = Boolean(phone);
        this.state = readSlotState(storage, { phone: this.phone });
        this.snap = 'line';
        this.section = 'collection';
        this.panes = new Map();
        this.lines = new Map();
        this.listeners = new Set();
    }

    /** Called with every change of what shows (tab, collapse, section; on a phone the snap point and the line). */
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    get view() {
        const v = slotView(this.state, this.section, { phone: this.phone });
        return this.phone ? { ...v, snap: v.collapsed ? null : this.snap } : v;
    }
    /** Does the slot hold this tab in the current section? */
    has(tab) { return this.view.tabs.includes(tab); }
    /** Is this tab what the expanded slot shows right now? */
    shows(tab) { const v = this.view; return !v.collapsed && v.tab === tab; }
    /** A phone's sheet at its line: Info is filled behind it, and nothing of it is read yet. */
    get atLine() { return this.phone && !this.view.collapsed && this.snap === 'line'; }
    /** Is this tab being read: shown, and on a phone raised past its line? */
    reads(tab) { return this.shows(tab) && !this.atLine; }
    /** Does content sent to Info bring it into view: it shows, or (a phone) the sheet is away until there is some? */
    takes(tab = 'details') { return this.shows(tab) || (this.phone && tab === 'details' && this.awaitsInfo); }

    // ---- the line (a phone) ----

    /** A fresh element in the line for one owner (`map`: the selection bar; `info`: Info's own), replacing its last. The map's comes first. */
    lineHost(owner) {
        this._ensure();
        this.lines.get(owner)?.remove();
        const el = document.createElement('div');
        el.className = `rs-line-part rs-line-${owner}`;
        el.hidden = true;
        const line = this.el.querySelector('.rs-line');
        if (owner === 'map') line.prepend(el); else line.appendChild(el);
        this.lines.set(owner, el);
        return el;
    }

    dropLine(owner) {
        const el = this.lines.get(owner);
        if (!el) return;
        el.remove(); this.lines.delete(owner);
        this.lineChanged();
    }

    /** Is there anything for the line to say? */
    get hasLine() { return [...this.lines.values()].some((el) => !el.hidden); }

    /** An owner drew or emptied its part of the line. */
    lineChanged() {
        if (!this.el) return;
        const had = this.el.classList.contains('has-line');
        this.render();
        if (had !== this.hasLine) this._tell({ user: false });
    }

    _ensure() {
        if (this.el || typeof document === 'undefined') return;
        const el = document.createElement('aside');
        el.className = 'right-slot';
        el.hidden = true;
        el.innerHTML = '<button type="button" class="rs-handle" data-rs-collapse aria-label="Collapse side panel" title="Collapse (])">›</button><div class="rs-line" hidden></div><div class="rs-tabs" role="tablist" aria-label="Side panel"></div><div class="rs-strip"></div><div class="rs-panes"></div>';
        document.querySelector('.app-container')?.appendChild(el);
        el.addEventListener('click', (event) => {
            const t = event.target.closest('[data-rs-tab],[data-rs-expand],[data-rs-collapse]');
            if (!t) return;
            if (t.dataset.rsTab) this.select(t.dataset.rsTab);
            else if (t.dataset.rsExpand) this.expand(t.dataset.rsExpand);
            else this.collapse();
        });
        this.el = el;
    }

    /** The element a tab's owner renders into. Created on first use, kept for the session. */
    paneFor(tab, { tag = 'div', className = '' } = {}) {
        this._ensure();
        if (!this.panes.has(tab)) {
            const pane = document.createElement(tag);
            pane.className = `rs-pane ${className}`.trim();
            pane.dataset.rsPane = tab;
            pane.hidden = true;
            this.el.querySelector('.rs-panes').appendChild(pane);
            this.panes.set(tab, pane);
            this.render();
        }
        return this.panes.get(tab);
    }

    /** The state, kept for the next visit (a phone keeps nothing: its sheet starts away). */
    _store(state) {
        this.state = state;
        if (this.phone) return;
        try { this.storage?.setItem(STORAGE_KEY, JSON.stringify({ collapsed: state.collapsed, tab: state.tab, auto: Boolean(state.auto) })); } catch (_) { /* a preference only */ }
    }

    _tell(how) { for (const fn of this.listeners) { try { fn(this.view, how); } catch (_) { /* never break the slot */ } } }

    /** `user` tells listeners whether the user moved the slot (a tab, the strip, `]`, Esc, a pull) or it moved by itself.
     *  On a phone `raise` lifts a sheet at its line to a third, `lower` brings it down to its line and `to` names its snap point. */
    _set(next, { focus = null, user = true, raise = false, lower = false, to = null } = {}) {
        if (this.phone) this.snap = nextSnap(this.snap, { wasCollapsed: this.state.collapsed, raise, lower, to });
        this._store(next);
        this.render();
        if (focus) focus();
        this._tell({ user });
    }

    /** Bring a tab forward and expand. `trigger` is where focus returns on collapse. Content calls this, so it is not the user's move.
     *  On a phone the sheet stays at the height it has (its line, when it was away) unless it is asked to `raise`, or sent `to` a snap point. */
    open(tab, { trigger = null, raise = false, to = null } = {}) {
        if (this.state.collapsed || !this.shows(tab)) this.trigger = trigger || (typeof document !== 'undefined' ? document.activeElement : null);
        this._set(expandSlot(this.state, tab), { user: false, raise, to });
    }

    select(tab) { if (this.has(tab)) this._set(expandSlot(this.state, tab), { raise: true }); }

    expand(tab = null) { this._set(expandSlot(this.state, tab && this.has(tab) ? tab : this.state.tab), { raise: true }); }

    /** Collapse to the strip. A phone's sheet comes down to its line (false when it is there already, or away). */
    collapse({ restoreFocus = true } = {}) {
        if (this.view.collapsed || this.atLine) return false;
        const focus = restoreFocus ? () => this._restoreFocus() : null;
        if (this.phone) this._set(this.state, { focus, lower: true });
        else this._set(collapseSlot(this.state), { focus });
        return true;
    }

    /** A phone's sheet pulled to a snap point. */
    setSnap(snap) {
        if (!this.phone || this.view.collapsed || !SNAPS.includes(snap) || snap === this.snap) return;
        this.snap = snap;
        this.render();
        this._tell({ user: true });
    }

    /** A phone's sheet pulled down past its line: away, until Info has something new. */
    dismiss() {
        if (!this.phone || this.view.collapsed) return false;
        this._set({ ...AWAY });
        return true;
    }

    /** `i`: a tab comes forward, or the slot collapses when that tab is what it shows. True where the slot has the tab. */
    toggleTab(tab) {
        if (!this.has(tab)) return false;
        if (this.reads(tab)) { this.collapse(); return true; }
        this.trigger = typeof document !== 'undefined' ? document.activeElement : null;
        this._set(expandSlot(this.state, tab), { raise: true });
        return true;
    }

    /** Info is empty: collapse to the strip when Info is the open tab, remembering it was automatic. True when it did. */
    autoCollapse({ restoreFocus = false } = {}) {
        const next = autoCollapse(this.state, this.section, { phone: this.phone });
        if (next === this.state) return false;
        this._set(next, { focus: restoreFocus ? () => this._restoreFocus() : null, user: false });
        return true;
    }

    /** Discover's list has nothing to show (New Releases, Shortlist): collapse onto Info, as an automatic collapse. */
    park() {
        if (!this.shows('discover')) return;
        this._set({ ...this.state, tab: 'details', collapsed: true, auto: true }, { user: false });
    }

    /** Discover's list has content again: reopen it, unless the user closed the slot. A phone's sheet opens only when asked. */
    unpark() {
        if (this.phone || this.section !== 'discover' || this.shows('discover') || (this.view.collapsed && !this.state.auto)) return;
        this._set({ ...this.state, tab: 'discover', collapsed: false, auto: false }, { user: false });
    }

    /** Collapsed only because Info was empty: content sent to Info opens it again. */
    get awaitsInfo() { return awaitsInfo(this.state, this.section, { phone: this.phone }); }

    _restoreFocus() { if (this.trigger?.isConnected && !this.el?.contains(this.trigger)) this.trigger.focus({ preventScroll: true }); }

    /** Esc: collapse an expanded slot. True when it did, so nothing else handles the key. */
    escape() { return this.collapse(); }

    /** `]`: collapse or expand. True when the slot has something to show. */
    toggle() {
        if (this.view.hidden) return false;
        if (this.view.collapsed || this.atLine) { this.trigger = typeof document !== 'undefined' ? document.activeElement : null; this._set(expandSlot(this.state), { raise: true }); }
        else this.collapse();
        return true;
    }

    /** Route changes: outside Collection Gigs hides; outside the three sections the slot hides. Owners hear of it. */
    syncSection(section) {
        const changed = section !== this.section;
        this.section = section;
        // Discover opens on its own tab, closed: the map comes first, and the list opens when asked for.
        // Collection's tab and collapse come back when you return. A phone's sheet starts away in each section.
        if (changed && this.phone) {
            this._store({ ...AWAY }); this.snap = 'line';
        } else if (changed && section === 'discover') {
            this._collectionState = this.state;
            this._store({ ...this.state, tab: 'discover', collapsed: true, auto: false });
        } else if (changed && section === 'collection' && this._collectionState) {
            this._store(this._collectionState);
            this._collectionState = null;
        }
        this.render();
        if (changed) for (const fn of this.listeners) { try { fn(this.view, { user: false }); } catch (_) { /* never break the slot */ } }
    }

    render() {
        if (typeof document === 'undefined') return;
        const container = document.querySelector('.app-container');
        const v = this.view;
        container?.classList.toggle('has-panel', !v.hidden && !v.collapsed && !this.phone);
        container?.classList.toggle('has-slot-strip', !v.hidden && v.collapsed && !this.phone);
        if (!this.el) return;
        this.el.hidden = v.hidden;
        this.el.classList.toggle('is-collapsed', v.collapsed);
        const tabs = this.el.querySelector('.rs-tabs');
        if (this.phone) { this._renderPhone(v, tabs); return; }
        tabs.hidden = v.collapsed;
        tabs.innerHTML = v.collapsed ? '' : v.tabs.map((t) => `<span class="rs-tab${t === v.tab ? ' is-active' : ''}"><button type="button" role="tab" aria-selected="${t === v.tab}" data-rs-tab="${t}">${esc(TAB_LABELS[t])}</button></span>`).join('');
        const strip = this.el.querySelector('.rs-strip');
        strip.hidden = !v.collapsed;
        strip.innerHTML = v.collapsed ? v.tabs.map((t) => `<button type="button" class="rs-strip-tab" data-rs-expand="${t}" aria-label="Show ${esc(TAB_LABELS[t])}">${esc(TAB_LABELS[t])}</button>`).join('') : '';
        this.el.querySelector('.rs-handle').hidden = v.collapsed;
        for (const [tab, pane] of this.panes) pane.hidden = v.collapsed || v.tab !== tab;
    }

    /** The phone's sheet: its line while it is there, its tab row (where there is more than one tab) above the panes once raised, and no strip. */
    _renderPhone(v, tabs) {
        const el = this.el, line = !v.collapsed && v.snap === 'line', many = v.tabs.length > 1;
        el.classList.toggle('is-line', line);
        el.classList.toggle('is-full', v.snap === 'full');
        el.classList.toggle('has-line', this.hasLine);
        el.querySelector('.rs-line').hidden = false; // shown and hidden by `.is-line` (CSS), so it can ease
        tabs.hidden = v.collapsed || line || !many;
        tabs.innerHTML = tabs.hidden ? '' : v.tabs.map((t) => `<span class="rs-tab${t === v.tab ? ' is-active' : ''}"><button type="button" role="tab" aria-selected="${t === v.tab}" data-rs-tab="${t}">${esc(TAB_LABELS[t])}</button></span>`).join('');
        el.querySelector('.rs-strip').hidden = true;
        el.querySelector('.rs-handle').hidden = v.collapsed || line;
        for (const [tab, pane] of this.panes) pane.hidden = v.collapsed || v.tab !== tab;
    }
}
