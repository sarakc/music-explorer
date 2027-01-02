// The Mac's top bar and the line under it. The bar: the section button, Back and the places by name (mode-switch.js) at the
// left, Search over Play in the middle, and at the right what is staged, Map | Table and Info. The line is about what is
// listed: the kind or the place's name, Filter, the count, what narrows it, then the map's tools, Random and Night sky.
// The section button opens the drawer: every section. The page is written with both in it. The phone mounts its own
// header. See docs/guide/navigation-and-phone.md.
import { sectionIcon, ICONS } from './symbols.js';
import { escapeHtml as esc } from './html.js';
import { SECTIONS, groupedTabs, sectionOf } from './sections.js';
import { lackedSections } from './capabilities.js';
import { SETTINGS_PAGES, settingsPage, shownSettingsPages } from './settings.js';
import { VIEW_LABELS, VIEW_TABS, exploresDiscover, buildRoute } from './router.js';
import { GRAPH_TAB, hasGraph } from './graph-tabs.js';
import { nextMenuIndex } from './menu-keys.js';
import { BACK_ICON } from './nav-back.js';
import { inBar, isFavorites, isFresh, modeOf } from './mode-switch.js';
import { PickMenu } from './graph/show-menu.js';

/** Discover's tabs as the menu names them. */
const DISCOVER_TABS = { graph: 'Map', table: 'Table', new: 'New Releases', shortlist: 'Shortlist' };
/** An object page is the Collection tab of its kind: an artist's is Artists, a track's Tracks. */
const PAGE_TAB = GRAPH_TAB;
/**
 * The views the drawer lists under the current section: those no control on the page reaches. The
 * kind menu has Collection's kinds, Map | Table is a switch, and Playlists has its own list.
 */
const DRAWER_VIEWS = {
    collection: (v) => v.view === 'charts',
    discover: (v) => v.tab === 'new' || v.tab === 'shortlist',
    tools: () => true,
    settings: () => true,
};

/** Is `route` on a map: a Collection view's (`?as=graph`) or Discover's (no tab)? */
export const onMap = (route) => Boolean(route && ((hasGraph(route.view) && route.graph) || (route.view === 'discover' && !route.tab)));

/**
 * The place's name as its parts: the section, then the view where the section has more than one
 * (or the page's own title, `title`, on a page that is no tab). On a map, the section alone.
 */
export function placeParts(route, { title = '' } = {}) {
    const view = route?.view || 'collection';
    const section = sectionOf(view);
    const name = SECTIONS[section]?.label || 'Collection';
    // Discover's map and table are the section's; a Collection tab's map names its kind, as its table does.
    if (view === 'discover' && exploresDiscover(route)) return [name];
    if (view === 'settings') return [name, SETTINGS_PAGES.find(([id]) => id === settingsPage(route.section))[1]];
    if (view === 'discover') return [name, DISCOVER_TABS[route.tab] || DISCOVER_TABS.new];
    if (PAGE_TAB[view]) return [name, SECTIONS.collection.views.find(([v]) => v === PAGE_TAB[view])[1]];
    if (SECTIONS[section].views.length < 2 && SECTIONS[section].views[0][0] === view) return [name];
    const tab = SECTIONS[section].views.find(([v]) => v === view);
    return [name, tab ? tab[1] : VIEW_LABELS[view] || title || view];
}

/**
 * What the line says of the place, each word once: "Tools › Files". The bar names Collection, Discover, Favorites, Playlists and
 * New Releases itself, and a Tools tab's switch says its views.
 */
export function placeWords(route, { title = '', hiddenViews = [] } = {}) {
    const parts = placeParts(route, { title }), view = route?.view || 'collection';
    if (isFresh(route) || view === 'favorites') return '';
    if (inBar(sectionOf(view))) return parts.slice(1).join(' › ');
    const tab = (groupedTabs(sectionOf(view), hiddenViews) || []).find((t) => t.views.includes(view));
    return (tab?.views.length > 1 ? parts.slice(0, 1) : parts).join(' › ');
}

/** The sections, names only (what is staged is the card's Write N); `here` is the current one. */
export function sectionItems(here, { lacked = lackedSections() } = {}) {
    return Object.entries(SECTIONS).filter(([id]) => !lacked.includes(id)).map(([id, def]) => ({ id, label: def.label, on: id === here }));
}

/** The drawer's places: the sections, and Favorites, a place of Collection's, after Discover (after Collection without it). */
export function drawerPlaces(route, opts) {
    const here = sectionOf(route?.view || 'collection'), fav = isFavorites(route), out = sectionItems(here, opts);
    const at = Math.max(...['collection', 'discover'].map((id) => out.findIndex((s) => s.id === id)));
    out.splice(at + 1, 0, { id: 'favorites', label: 'Favorites', on: fav });
    return out.map((s) => (fav && s.id === 'collection' ? { ...s, on: false, open: true } : s));
}

/** The card's last word while `staged` tracks wait to be written: "Write 2"; else none. */
export const writeLabel = (staged) => (staged > 0 ? `Write ${Number(staged).toLocaleString()}` : '');

/**
 * A section's views (the drawer's rows and the Go list's): { label, view, tab?, section?, on }.
 * `route` marks the current one (a tab's map marks its tab, as its table does); an object page
 * marks its kind's tab. Playlists has none.
 */
export function viewItems(section, route = {}, { hiddenViews = [] } = {}) {
    const here = sectionOf(route.view || 'collection') === section ? route : {};
    if (section === 'settings') {
        const page = here.view === 'settings' ? settingsPage(here.section) : null;
        return shownSettingsPages().map(([id, label]) => ({ label, view: 'settings', section: id, on: id === page }));
    }
    if (section === 'discover') {
        // The published viewer has no Shortlist.
        const tabs = VIEW_TABS.discover.filter((tab) => !hiddenViews.includes(tab));
        return tabs.map((tab) => ({ label: DISCOVER_TABS[tab], view: 'discover', tab, on: here.view === 'discover' && (here.tab || tabs[0]) === tab }));
    }
    const def = SECTIONS[section];
    if (!def || def.views.length < 2) return [];
    // Tools: its four tabs, each opening its first view.
    const grouped = groupedTabs(section, hiddenViews);
    if (grouped) return grouped.map((t) => ({ label: t.label, view: t.views[0], on: t.views.includes(here.view) }));
    return def.views.filter(([view]) => !hiddenViews.includes(view))
        .map(([view, label]) => ({ label, view, on: (PAGE_TAB[here.view] || here.view) === view }));
}

/** The indented rows under the current section. Settings with one page needs none: its name opens it.
 *  Collection's end in Insights, the strip over the Tracks table (`insights`: it is open). */
export function drawerViews(section, route, { hiddenViews = [], insights = false } = {}) {
    const views = viewItems(section, route, { hiddenViews }).filter(DRAWER_VIEWS[section] || (() => false));
    if (section === 'collection') views.push({ label: 'Insights', view: 'collection', tab: 'insights', on: Boolean(insights && route?.view === 'collection' && !route.graph) });
    return section === 'settings' && views.length < 2 ? [] : views;
}

const MARK = '<img class="app-mark" src="assets/brand/unified-icon.svg" alt="" />';
const dot = '<span class="place-dot" aria-hidden="true"></span>';
/** The drawer's one column: each section, with `views` indented under the current one (`open`: Collection's stay under it on Favorites). */
export function placeMenuHtml({ sections, views = [] }) {
    const on = (item) => (item.on ? ' aria-current="true"' : '');
    const sub = views.map((v) => `<button type="button" class="place-item place-sub${v.on ? ' is-on' : ''}" role="menuitem" data-place-view="${esc(v.view)}"${v.tab ? ` data-place-tab="${esc(v.tab)}"` : ''}${v.section ? ` data-place-page="${esc(v.section)}"` : ''}${on(v)}>${v.on ? dot : ''}<span>${esc(v.label)}</span></button>`).join('');
    return sections.map((s) => `<button type="button" class="place-item${s.on ? ' is-on' : ''}" role="menuitem" data-place-section="${esc(s.id)}"${on(s)}>${sectionIcon(s.id)}<span>${esc(s.label)}</span></button>${s.open || (s.on && s.id !== 'favorites') ? sub : ''}`).join('');
}

export default class PlaceCard {
    /**
     * `go(item)` opens what an item names: { section } or { view, tab?, section? (a Settings page) }.
     * `write()` opens the write preview from Write N; `insights()` says whether the Tracks table shows its strip.
     */
    constructor({ doc = globalThis.document, go = () => {}, write = () => {}, insights = () => false } = {}) {
        this.doc = doc; this.go = go; this.onWrite = write; this.insights = insights;
        this.route = {}; this.title = ''; this.staged = 0; this.hiddenViews = [];
        this.open = false;
    }

    /** Take over the page's bar (`.place-bar`, written in index.html and viewer.html, so its first frame is this header). */
    mount(bar) {
        const doc = this.doc, find = (sel) => bar.querySelector(sel);
        this.bar = bar;
        this.card = find('.place-card');
        const name = this.name = find('.place-name'), menu = this.menu = find('.place-menu');
        this.context = find('.place-context');
        this.controls = find('.place-controls');
        this.writeButton = find('.place-write');
        this.writeButton.addEventListener('click', () => this.onWrite());
        this.viewHost = find('.place-switch');
        this.kindHost = find('.view-kind');
        this.modeHost = find('.view-mode');
        // Random and Night sky end the line, in the same place over a map (#viewPair) and over a table.
        this.tableTools = find('.view-table');
        // ‹ stays in the bar, in every view (nav-back.js); the drawer's row presses it.
        this.back = find('.nav-back');
        name.addEventListener('click', () => this.toggle());
        name.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !this.open) { e.preventDefault(); this.toggle(true); } });
        menu.addEventListener('click', (e) => this._onClick(e));
        menu.addEventListener('keydown', (e) => this._onKey(e));
        this._outside = (e) => { if (this.open && !menu.contains(e.target) && !name.contains(e.target)) this.close({ restoreFocus: true }); };
        doc.addEventListener('pointerdown', this._outside, true);
        // Esc closes it wherever focus is.
        this._esc = (e) => {
            if (!this.open || e.key !== 'Escape') return;
            e.preventDefault(); e.stopPropagation();
            this.close({ restoreFocus: true });
        };
        doc.addEventListener('keydown', this._esc, true);
        // A change of place closes it at once (Back, Forward, ⌘[ ⌘], a link), before the place is drawn.
        doc.defaultView?.addEventListener('hashchange', () => this.close());
        this.sync();
        return this;
    }

    /** The place changed (a route, a page's title, what is staged): the name and Write N. */
    sync({ route = this.route, title = this.title, staged = this.staged, hiddenViews = this.hiddenViews } = {}) {
        // Another place (a route drawn without a new address too) closes the menu.
        if (this.open && buildRoute(route || {}) !== buildRoute(this.route || {})) this.close();
        Object.assign(this, { route, title, staged, hiddenViews });
        if (this.bar?.dataset) { this.bar.dataset.section = sectionOf(route?.view || 'collection'); this.bar.dataset.mode = modeOf(route) || ''; }
        if (this.context) {
            const words = this._syncPages(route) ? 'Settings ›' : placeWords(route, { title, hiddenViews });
            if (this.context.textContent !== words) this.context.textContent = words;
        }
        if (this.writeButton) {
            const label = writeLabel(staged);
            if (this.writeButton.getAttribute('aria-label') !== label) {
                this.writeButton.setAttribute('aria-label', label);
                this.writeButton.setAttribute('data-hint', label ? `Review pending tag changes · ${label}` : '');
                this.writeButton.innerHTML = label ? ICONS.tag + esc(Number(staged).toLocaleString()) : '';
            }
            this.writeButton.hidden = !label;
            this.writeButton.title = label ? `${Number(staged).toLocaleString()} ${Number(staged) === 1 ? 'track has' : 'tracks have'} pending tag changes` : '';
        }
    }

    /** On Settings the line's page name is a menu of its pages, as the kind is in Collection (a copy with one page has none). True while it stands there. */
    _syncPages(route) {
        const pages = route?.view === 'settings' ? shownSettingsPages() : [], shown = pages.length > 1, page = shown ? settingsPage(route.section) : null;
        if (!shown && !this.pages) return false;
        if (!this.pages) {
            const host = this.doc.createElement('div');
            host.className = 'atlas-pop-host view-pages';
            this.context.after(host);
            this._page = page;
            this.pages = new PickMenu(host, { label: 'Settings pages', rows: shownSettingsPages, kind: () => this._page, onPick: (section) => this.go({ view: 'settings', section }) });
        }
        if (page !== this._page) { this.pages.close(); this._page = page; if (shown) this.pages.sync(); }
        this.pages.host.hidden = !shown;
        return shown;
    }

    toggle(open = !this.open) { if (open) this._openMenu(); else this.close({ restoreFocus: true }); }

    _openMenu() {
        this.open = true;
        this._render();
        this.menu.hidden = false;
        this.card.classList.add('is-open');
        this.name.setAttribute('aria-expanded', 'true');
        (this.menu.querySelector('[data-place-section].is-on') || this.menu.querySelector('.place-item'))?.focus({ preventScroll: true });
    }

    close({ restoreFocus = false } = {}) {
        if (!this.open) return false;
        const had = this.menu.contains(this.doc.activeElement);
        this.open = false;
        this.menu.hidden = true; this.menu.innerHTML = '';
        this.card.classList.remove('is-open');
        this.name.setAttribute('aria-expanded', 'false');
        if (restoreFocus || had) this.name.focus({ preventScroll: true });
        return true;
    }

    _here() { return sectionOf(this.route?.view || 'collection'); }

    _render() {
        const here = this._here();
        this.menu.innerHTML = placeMenuHtml({ sections: drawerPlaces(this.route), views: drawerViews(here, this.route, { hiddenViews: this.hiddenViews, insights: this.insights() }) });
        if (this.back && !this.back.disabled) {
            const back = this.doc.createElement('button');
            back.type = 'button';
            back.className = 'place-item';
            back.setAttribute('role', 'menuitem');
            back.innerHTML = `${BACK_ICON}<span>Back</span>`;
            back.setAttribute('aria-label', this.back.getAttribute('aria-label') || 'Back');
            back.addEventListener('click', () => { this.close(); this.back.click(); });
            this.menu.prepend(back);
        }
        this.menu.insertAdjacentHTML('afterbegin', MARK);
    }

    _onClick(e) {
        const sec = e.target.closest?.('[data-place-section]'), view = e.target.closest?.('[data-place-view]');
        if (!sec && !view) return;
        e.preventDefault();
        this.close();
        if (sec) this.go({ section: sec.dataset.placeSection });
        else this.go({ view: view.dataset.placeView, tab: view.dataset.placeTab || undefined, section: view.dataset.placePage || undefined });
    }

    /** ↑ ↓ Home End through the column (Esc is the document's, above). */
    _onKey(e) {
        const list = [...this.menu.querySelectorAll('.place-item')];
        const to = nextMenuIndex(e.key, list.indexOf(this.doc.activeElement), list.length);
        if (to < 0) return;
        e.preventDefault();
        list[to].focus({ preventScroll: true });
    }
}
