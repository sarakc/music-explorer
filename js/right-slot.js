// The right-hand slot: one column at the right of Collection and Discover with two fixed tabs, Info and
// the gig panel (Discover's list in Discover), and of Gigs and Tools with Info alone. The gig panel's tab is named
// after the gig it shows, or the page it follows (`setName`). Open, it is a drawer at the right between the bars; the
// top bar's ⓘ opens it (info-button.js) and its × closes it. Closed, nothing of it is left but, on a table, the
// selection's line (table-line.js). Content stays with its owners:
// the detail panel renders into the Info pane (detail-panel.js), the gig panel
// into the Gigs pane (gig-panel.js). Pure rules first; the class is the DOM.
//
// Keys: Esc closes, `]` toggles closed/open (⌘] stays browser
// forward). State `umm.rightSlot = { collapsed, tab, auto, closed? }`.
//
// On the phone layout the slot is Info's sheet off the map and a drawer over the map (info-sheet.js): it is away
// (collapsed, until Info has something), at its line, at a third or full (`snap`). At its line the sheet shows
// Info's own line (`.rs-line`, info-line.js), and the drawer, closed, nothing.
// Nothing of it is stored.
import { escapeHtml as esc } from './html.js';
import { VIEWER } from './viewer-profile.js';
import { canEdit } from './capabilities.js';
import { PHONE } from './phone.js';
import { markSvg } from './kind-glyph.js';
import { ICONS } from './symbols.js';

export const SLOT_SECTIONS = ['collection', 'discover', 'gigs', 'tools'];
// Sections whose slot is Info alone: Gigs (the gig panel would repeat the screen) and Tools.
const INFO_SECTIONS = ['gigs', 'tools'];
// Sections whose slot has the Gigs tab as well as Info.
const GIG_SECTIONS = ['collection'];
export const TAB_LABELS = { gig: 'Gigs', discover: 'Discover', details: 'Info' };
const STORAGE_KEY = 'umm.rightSlot';

const INFO_ICON = '<svg class="rs-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="4.9" r=".95" fill="currentColor"/></svg>';
export const TAB_ICONS = { details: INFO_ICON, discover: ICONS.list.replace('<svg ', '<svg class="rs-icon" '), gig: `<svg class="rs-icon" viewBox="0 0 16 16" aria-hidden="true">${markSvg('gig', 8, 8, 6, { fill: 'currentColor' })}</svg>` };

// Info's and Discover's tabs are their symbols; the gig's is its mark and its name.
const tabIconOnly = (tab) => tab === 'details' || tab === 'discover';
const tabFace = (tab, name) => (tab === 'gig' ? `${TAB_ICONS.gig}<span>${esc(name)}</span>` : TAB_ICONS[tab] || esc(name));
/** A tab of the slot's row. */
const tabHtml = (t, on, name) => `<span class="rs-tab${on ? ' is-active' : ''}"><button type="button" role="tab" aria-selected="${on}" data-rs-tab="${t}"${tabIconOnly(t) ? ` aria-label="${esc(name)}" title="${esc(name)}"` : ''}>${tabFace(t, name)}</button></span>`;

export const slotAllowed = (section) => SLOT_SECTIONS.includes(section);

export const SNAPS = ['line', 'third', 'full'];

/** What the slot shows in a section: Gigs and Info in Collection, Discover and Info in Discover, Info in Gigs and Tools, nothing elsewhere.
 *  On a phone, and on a listening copy (nothing to add to a gig), Collection's is Info alone. */
export function slotView(state, section, { phone = false } = {}) {
    const tabs = !slotAllowed(section) ? [] : VIEWER || INFO_SECTIONS.includes(section) ? ['details'] : GIG_SECTIONS.includes(section) ? (phone || !canEdit() ? ['details'] : ['gig', 'details']) : ['discover', 'details'];
    const tab = tabs.includes(state.tab) ? state.tab : tabs[0] || null;
    return { tabs, tab, hidden: !tabs.length, collapsed: !tabs.length || Boolean(state.collapsed) };
}

// `auto` marks a collapse the slot made itself because Info was empty. Anything
// the user does to the slot clears it. `closed` marks Info closed by
// the user (not the gig panel or Discover's list): selections then leave it folded, in every section
// and after a reload, until Info is opened again. `info`: Info is what the slot shows, or will.
export const collapseSlot = (state, { info = state.tab === 'details' } = {}) => ({ ...state, collapsed: true, auto: false, ...(info ? { closed: true } : {}) });
export function expandSlot({ closed, ...state }, tab = state.tab, { info = tab === 'details' } = {}) {
    return { ...state, tab, collapsed: false, auto: false, ...(closed && !info ? { closed } : {}) };
}
export const toggleCollapsed = (state) => (state.collapsed ? expandSlot(state) : collapseSlot(state));

/** Info has nothing to show: close, only when Info is the open tab. */
export function autoCollapse(state, section, opts) {
    const v = slotView(state, section, opts);
    return v.hidden || v.collapsed || v.tab !== 'details' ? state : { ...state, collapsed: true, auto: true };
}

/** Collapsed only because Info was empty, and Info is still the tab here: content opens it again. */
export function awaitsInfo(state, section, opts) {
    const v = slotView(state, section, opts);
    return Boolean(state.auto) && !v.hidden && v.collapsed && v.tab === 'details';
}

/**
 * Is this selection a press (a click on a tile)? It opens Info also after × (U3). A table's rows never do. The arrow keys and what the app selects by itself leave a closed Info closed.
 */
let pressedAt = -Infinity;
const PRESS_MS = 500;
const pressing = () => performance.now() - pressedAt < PRESS_MS;
globalThis.document?.addEventListener?.('click', (e) => { pressedAt = e.target?.closest?.('.entity-tile') && !e.target.closest('button, input') ? performance.now() : -Infinity; }, true);
globalThis.document?.addEventListener?.('keydown', () => { pressedAt = -Infinity; }, true);

/** Folded, and Info not closed by the user: a tile selected here opens Info. */
export function reveals(state, section, opts) {
    const v = slotView(state, section, opts);
    return v.collapsed && v.tabs.includes('details') && !state.closed;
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

/** The first visit starts closed, on Gigs; a phone starts with its sheet away. */
export function readSlotState(storage = globalThis.localStorage, { phone = false } = {}) {
    if (phone) return { ...AWAY };
    const first = { tab: VIEWER ? 'details' : 'gig', collapsed: true, auto: false };
    try {
        const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
        if (!saved) return first;
        const collapsed = Boolean(saved.collapsed);
        return { tab: VIEWER ? 'details' : TAB_LABELS[saved.tab] ? saved.tab : 'gig', collapsed, auto: collapsed && Boolean(saved.auto), ...(saved.closed === true ? { closed: true } : {}) };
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
        this.names = new Map();
        this.listeners = new Set();
    }

    /** A tab's name: what its owner named it (the gig panel: the gig, or the page it follows), else its word. */
    nameOf(tab) { return this.names.get(tab) || TAB_LABELS[tab]; }

    /** The owner names its tab (null gives the word back). */
    setName(tab, name) {
        const next = String(name ?? '').trim();
        if ((this.names.get(tab) || '') === next) return;
        if (next) this.names.set(tab, next); else this.names.delete(tab);
        this.render();
    }

    /** Called with every change of what shows (tab, collapse, section; on a phone the snap point and the line). */
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    get view() {
        const v = slotView(this.madeWay ? { ...this.state, collapsed: true } : this.state, this.section, { phone: this.phone });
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

    /** A fresh element in the line for one owner (`info`: a phone's Info; `table`: the Mac's selection), replacing its last. */
    lineHost(owner) {
        this._ensure();
        this.lines.get(owner)?.remove();
        const el = document.createElement('div');
        el.className = `rs-line-part rs-line-${owner}`;
        el.hidden = true;
        this.el.querySelector('.rs-line').appendChild(el);
        this.lines.set(owner, el);
        return el;
    }

    /** Is there anything for the line to say? */
    get hasLine() { return [...this.lines.values()].some((el) => !el.hidden); }

    /** An owner drew or emptied its part of the line. */
    lineChanged() {
        if (!this.el) return;
        const had = this.el.classList.contains('has-line');
        // A phone's sheet away comes in at its line when there is a line to show (a look: Random, a search pick, the cold open's pick).
        if (!had && this.hasLine && this.phone && this.state.collapsed && this.state.auto && !this.view.hidden) { this.open(this.state.tab, { to: 'line' }); return; }
        this.render();
        if (had !== this.hasLine) this._tell({ user: false });
    }

    _ensure() {
        if (this.el || typeof document === 'undefined') return;
        const el = document.createElement('aside');
        el.className = 'right-slot';
        el.id = 'rightSlot';
        el.setAttribute('aria-label', 'Info');
        el.hidden = true;
        el.innerHTML = '<button type="button" class="rs-handle" data-rs-collapse aria-label="Close" title="Close">×</button><div class="rs-line" hidden></div><div class="rs-tabs" role="tablist" aria-label="Side panel"></div><div class="rs-panes"></div>';
        document.querySelector('.app-container')?.appendChild(el);
        el.addEventListener('click', (event) => {
            const t = event.target.closest('[data-rs-tab],[data-rs-collapse]');
            if (!t) return;
            if (t.dataset.rsTab) this.select(t.dataset.rsTab);
            else this.collapse();
        });
        this.el = el;
    }

    /** Info has nothing to show (detail-panel.js): ⓘ goes faint (info-button.js). */
    setEmpty(empty) { this.empty = Boolean(empty); }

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
        try { this.storage?.setItem(STORAGE_KEY, JSON.stringify({ collapsed: state.collapsed, tab: state.tab, auto: Boolean(state.auto), ...(state.closed ? { closed: true } : {}) })); } catch (_) { /* a preference only */ }
    }

    _tell(how) { for (const fn of this.listeners) { try { fn(this.view, how); } catch (_) { /* never break the slot */ } } }

    /** `user` tells listeners whether the user moved the slot (a tab, ⓘ, `]`, Esc, a pull) or it moved by itself.
     *  On a phone `raise` lifts a sheet at its line to a third, `lower` brings it down to its line and `to` names its snap point. */
    _set(next, { focus = null, user = true, raise = false, lower = false, to = null } = {}) {
        if (this.phone) this.snap = nextSnap(this.snap, { wasCollapsed: this.state.collapsed, raise, lower, to });
        this.madeWay = false;
        this._store(next);
        this.render();
        if (focus) focus();
        this._tell({ user });
    }

    _expanded(tab = this.state.tab) { return expandSlot(this.state, tab, { info: slotView({ ...this.state, tab }, this.section, { phone: this.phone }).tab === 'details' }); }

    /** Bring a tab forward and expand. `trigger` is where focus returns on collapse. Content calls this, so it is not the user's move.
     *  On a phone the sheet stays at the height it has (its line, when it was away) unless it is asked to `raise`, or sent `to` a snap point. */
    open(tab, { trigger = null, raise = false, to = null } = {}) {
        if (this.state.collapsed || !this.shows(tab)) this.trigger = trigger || (typeof document !== 'undefined' ? document.activeElement : null);
        this._set(this._expanded(tab), { user: false, raise, to });
    }

    select(tab) { if (this.has(tab)) this._set(this._expanded(tab), { raise: true }); }

    expand(tab = null) { this._set(this._expanded(tab && this.has(tab) ? tab : this.state.tab), { raise: true }); }

    /** Folded while something else needs its place (the queue, queue-beside-info.js), its own state kept: back as it was after. Any move of the slot ends it. */
    makeWay(on) {
        const next = Boolean(on) && !this.phone && !slotView(this.state, this.section).collapsed;
        if (next === Boolean(this.madeWay)) return;
        this.madeWay = next;
        this.render();
        this._tell({ user: false });
    }

    /** Close. A phone's sheet comes down to its line (false when it is there already, or away). */
    collapse({ restoreFocus = true } = {}) {
        if (this.view.collapsed || this.atLine) return false;
        const focus = restoreFocus ? () => this._restoreFocus() : null;
        if (this.phone) this._set(this.state, { focus, lower: true });
        else this._set(collapseSlot(this.state, { info: this.view.tab === 'details' }), { focus });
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
        this._set(this._expanded(tab), { raise: true });
        return true;
    }

    /** Info is empty: close when Info is the open tab, remembering it was automatic. True when it did. */
    autoCollapse({ restoreFocus = false } = {}) {
        const next = autoCollapse(this.state, this.section, { phone: this.phone });
        if (next === this.state) return false;
        this._set(next, { focus: restoreFocus ? () => this._restoreFocus() : null, user: false });
        return true;
    }

    /** Discover's list has nothing to show (New Releases, Shortlist): collapse onto Info, as an automatic collapse. */
    park() {
        const v = slotView(this.state, this.section, { phone: this.phone });
        if (v.collapsed || v.tab !== 'discover') return;
        this._set({ ...this.state, tab: 'details', collapsed: true, auto: true }, { user: false });
    }

    /** Discover's list has content again: reopen it, unless the user closed the slot. A phone's sheet opens only when asked. */
    unpark() {
        if (this.phone || this.section !== 'discover' || this.shows('discover') || (this.view.collapsed && !this.state.auto)) return;
        this._set({ ...this.state, tab: 'discover', collapsed: false, auto: false }, { user: false });
    }

    /** Collapsed only because Info was empty: content sent to Info opens it again. */
    get awaitsInfo() { return awaitsInfo(this.state, this.section, { phone: this.phone }); }

    /** Does a tile selected here open Info (reveals)? A phone's sheet has its own line for that. */
    get reveals() { return !this.phone && reveals({ ...this.state, collapsed: this.madeWay || this.state.collapsed, closed: this.state.closed && !pressing() }, this.section); }

    _restoreFocus() { if (this.trigger?.isConnected && !this.el?.contains(this.trigger)) this.trigger.focus({ preventScroll: true }); }

    /** Esc: collapse an expanded slot. True when it did, so nothing else handles the key. */
    escape() { return this.collapse(); }

    /** `]`: collapse or expand. True when the slot has something to show. */
    toggle() {
        if (this.view.hidden) return false;
        if (this.view.collapsed || this.atLine) { this.trigger = typeof document !== 'undefined' ? document.activeElement : null; this._set(this._expanded(), { raise: true }); }
        else this.collapse();
        return true;
    }

    /** No current gig any more: its panel closes, also the one kept for Collection. */
    closeGig() {
        if (this.shows('gig')) this.collapse();
        else if (this._collectionState?.tab === 'gig') this._collectionState = { ...this._collectionState, collapsed: true, auto: false };
    }

    /** Route changes: outside Collection Gigs hides; outside the three sections the slot hides. Owners hear of it. */
    syncSection(section) {
        const from = this.section, changed = section !== from, was = this.state, before = slotView(was, from, { phone: this.phone });
        this.section = section;
        // Discover opens on its own tab, closed: the map comes first, and the list opens when asked for.
        // Collection's tab and collapse come back when you return, and from anywhere an open gig panel does: what Info, in
        // its place meanwhile, did or had done to it is Info's own. A phone's sheet starts away in each section.
        if (changed && !this.phone && from === 'collection' && before.tab === 'gig' && !before.collapsed) this._collectionState = was;
        if (changed && this.phone) {
            this._store({ ...AWAY }); this.snap = 'line';
        } else if (changed && section === 'discover') {
            this._collectionState ||= this.state;
            this._store({ ...this.state, tab: 'discover', collapsed: true, auto: false });
        } else if (changed && section === 'collection' && this._collectionState) {
            // Info closed or opened by the user meanwhile: that holds here too.
            const { closed, ...back } = this._collectionState;
            this._store(!this.state.closed ? back : back.tab === 'details' ? collapseSlot(back) : { ...back, closed: true });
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
        if (!this.el) return;
        // The Mac's one line, a table's selection, stands alone while the drawer is closed.
        const line = !this.phone && v.collapsed && this.hasLine;
        this.el.hidden = v.hidden || (!this.phone && v.collapsed && !line);
        this.el.classList.toggle('is-collapsed', v.collapsed);
        const tabs = this.el.querySelector('.rs-tabs');
        if (this.phone) { this._renderPhone(v, tabs); return; }
        this.el.classList.toggle('has-line', line);
        this.el.querySelector('.rs-line').hidden = !line;
        tabs.hidden = v.collapsed;
        // The Mac draws Info first; which tab opens first is still the section's own (slotView).
        const drawn = v.tabs.includes('details') ? ['details', ...v.tabs.filter((t) => t !== 'details')] : v.tabs;
        tabs.innerHTML = v.collapsed ? '' : drawn.map((t) => tabHtml(t, t === v.tab, this.nameOf(t))).join('');
        this.el.querySelector('.rs-handle').hidden = v.collapsed;
        for (const [tab, pane] of this.panes) pane.hidden = v.collapsed || v.tab !== tab;
    }

    /** The phone's sheet: its line while it is there, its tab row (where there is more than one tab) above the panes once raised. */
    _renderPhone(v, tabs) {
        const el = this.el, line = !v.collapsed && v.snap === 'line', many = v.tabs.length > 1;
        el.classList.toggle('is-line', line);
        el.classList.toggle('is-full', v.snap === 'full');
        el.classList.toggle('has-line', this.hasLine);
        el.querySelector('.rs-line').hidden = false; // shown and hidden by `.is-line` (CSS), so it can ease
        tabs.hidden = v.collapsed || line || !many;
        tabs.innerHTML = tabs.hidden ? '' : v.tabs.map((t) => tabHtml(t, t === v.tab, this.nameOf(t))).join('');
        el.querySelector('.rs-handle').hidden = v.collapsed || line;
        for (const [tab, pane] of this.panes) pane.hidden = v.collapsed || v.tab !== tab;
    }
}
