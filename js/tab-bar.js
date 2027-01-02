// The phone's bottom tab bar (docs/guide/navigation-and-phone.md): Collection, Discover, Playlists and More, each its
// symbol over its name. More is a sheet with the places the page has no other control for. Tools is the Mac's. Reload is
// on Settings. phone.css shows it only on a phone; the published viewer has the places its snapshot holds and no More.
import { sectionOf } from './sections.js';
import { lackedSections, lackedViews } from './capabilities.js';
import { escapeHtml as esc } from './html.js';
import { sectionIcon } from './symbols.js';
import { openModalSheet } from './modal-sheet.js';

const TABS = [
    ['collection', 'Collection', '#/collection'],
    ['discover', 'Discover', '#/discover'],
    ['gigs', 'Playlists', '#/gigs'],
];
const MORE = [
    ['discover', 'Shortlist', '#/discover?tab=shortlist', 'shortlist'],
    ['collection', 'Charts', '#/charts', 'charts'],
    ['settings', 'Settings', '#/settings', 'settings'],
];
const DOTS = '<svg class="tab-bar-icon" viewBox="0 0 16 16" width="22" height="22" aria-hidden="true" fill="currentColor"><circle cx="3.2" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.8" cy="8" r="1.2"/></svg>';

/** The tab a place lights: its section's; Settings and Tools are under More. */
export function tabOf(view) {
    const section = sectionOf(view);
    return TABS.some(([id]) => id === section) ? section : 'more';
}

/** More's places, those this install has. */
export const moreItems = ({ lacked = lackedSections(), hidden = lackedViews() } = {}) => MORE.filter(([section, , , view]) => !lacked.includes(section) && !hidden.includes(view))
    .map(([, label, href]) => ({ label, href }));

export function tabBarHtml(view, { lacked = lackedSections(), more = true } = {}) {
    const current = tabOf(view);
    const links = TABS.filter(([id]) => !lacked.includes(id)).map(([id, label, href]) => `<a class="tab-bar-item${id === current ? ' is-active' : ''}" href="${esc(href)}" data-tab="${id}"${id === current ? ' aria-current="page"' : ''}>${sectionIcon(id, { cls: 'tab-bar-icon', size: 22 })}<span class="tab-bar-label">${label}</span></a>`);
    if (more) links.push(`<button type="button" class="tab-bar-item${current === 'more' ? ' is-active' : ''}" data-tab-more aria-haspopup="dialog">${DOTS}<span class="tab-bar-label">More</span></button>`);
    return `<nav class="tab-bar" aria-label="Sections">${links.join('')}</nav>`;
}

export class TabBar {
    /** `go(tab)` opens the tab's section (Collection where it was left; the filter is kept), `charts()` Charts with Collection's filter; without them the plain link navigates. */
    constructor({ doc = globalThis.document, win = globalThis, go = null, charts = null, more = true, sheets = null } = {}) {
        this.doc = doc; this.win = win; this.go = go; this.charts = charts; this.more = more; this.sheets = sheets; this.view = 'collection'; this.el = null;
    }

    mount(parent) {
        this.el = this.doc.createElement('div');
        this.el.className = 'tab-bar-host';
        parent.appendChild(this.el);
        this._draw();
        this.el.addEventListener('click', (e) => {
            if (e.target.closest('[data-tab-more]')) { this.openMore(); return; }
            const tab = e.target.closest('a[data-tab]')?.dataset.tab;
            if (tab && this.go) { e.preventDefault(); this.go(tab); }
        });
        return this;
    }

    /** Mark the tab that owns `view`. */
    sync(view) {
        this.view = view;
        if (this.el) this._draw();
    }

    _draw() { this.el.innerHTML = tabBarHtml(this.view, { more: this.more }); }

    /** More's sheet; a place in it is a link, and going there closes it. */
    async openMore() {
        const body = this.doc.createElement('div');
        body.className = 'row-sheet tab-more';
        body.innerHTML = `<nav class="rsh-rows" aria-label="More">${moreItems().map((it) => `<a class="rsh-row" href="${esc(it.href)}">${esc(it.label)}</a>`).join('')}</nav>`;
        const sheet = await openModalSheet({ key: 'more', label: 'More', body, sheets: this.sheets, doc: this.doc });
        body.addEventListener('click', (e) => {
            const link = e.target.closest('a');
            if (!link) return;
            const charts = this.charts && link.getAttribute('href') === '#/charts';
            if (charts) e.preventDefault();
            sheet?.close({ instant: true });
            if (charts) this.charts();
        });
        return sheet;
    }
}

export default TabBar;
