// The sections and the tab strip under each one. Pure: no DOM access
// beyond the renderers, no app state. The drawer (place-card.js) lists the sections;
// a section with more than one view shows those views as tabs in the main
// header, so every sub-navigation looks the same.
import { escapeHtml as esc } from './html.js';

export const SECTIONS = {
    // Each tab but Charts has a Table | Map switch (`?as=graph`).
    collection: { label: 'Collection', views: [['collection', 'Tracks'], ['artists', 'Artists'], ['albums', 'Albums'], ['labels', 'Labels'], ['tags', 'Tags'], ['charts', 'Charts']] },
    discover: { label: 'Discover', views: [['discover', 'Discover']] }, // Graph / New Releases / Shortlist are ?tab= values
    // Gigs, playlists and the imported Rekordbox tree; its address is still #/gigs.
    gigs: { label: 'Playlists', views: [['gigs', 'Playlists']] },
    // Its views sit in four tabs (`tabs`: [first view, label, the others]); a tab of several has a switch between them.
    // Rekordbox is the import workspace (playlists-workspace.js).
    tools: {
        label: 'Tools',
        views: [['tagging', 'Tags'], ['fields', 'Fields'], ['formatting', 'Formatting'], ['identities', 'Discogs'], ['paths', 'File paths'], ['sound-check', 'Sound Check'], ['rekordbox', 'Rekordbox']],
        tabs: [['tagging', 'Tags'], ['fields', 'Fields', ['formatting', 'identities']], ['paths', 'Files', ['sound-check']], ['rekordbox', 'Rekordbox']],
    },
    settings: { label: 'Settings', views: [['settings', 'Settings']] },
};

// Views that live inside Collection without being tabs of it: entity pages.
const COLLECTION_CHILDREN = new Set(['artist', 'label', 'tag', 'album', 'track']);

/**
 * Views that are no tab of their section: Duplicates (Tools, by address only until Copies gives it
 * an action), and Map sources (`similarity`) and Storage, opened from Settings' Graph and Backup cards.
 */
export const UNTABBED_VIEWS = { duplicates: 'tools', similarity: 'settings', storage: 'settings' };

const VIEW_SECTION = new Map();
for (const [section, def] of Object.entries(SECTIONS)) {
    for (const [view] of def.views) VIEW_SECTION.set(view, section);
}
for (const [view, section] of Object.entries(UNTABBED_VIEWS)) VIEW_SECTION.set(view, section);

/** Which section owns a view. Unknown views fall back to Collection. */
export function sectionOf(view) {
    if (COLLECTION_CHILDREN.has(view)) return 'collection';
    return VIEW_SECTION.get(view) || 'collection';
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Labels for `?tab=` ids that are not just the id capitalised.
const TAB_LABELS = { graph: 'Map', new: 'New Releases' };

/** A section's tabs that hold several views (Tools): `{ label, views }` each, hidden views left out,
 *  a tab with none left gone. Null for a section whose tabs are its views. */
export function groupedTabs(section, hiddenViews = []) {
    const def = SECTIONS[section];
    if (!def?.tabs) return null;
    return def.tabs.map(([first, label, rest = []]) => ({ label, views: [first, ...rest].filter((v) => !hiddenViews.includes(v)) })).filter((t) => t.views.length);
}

/** Tabs to show for a section: [] when the section has a single view and no
 *  `viewTabs`. `viewTabs` are `?tab=` ids of that single view (Discover). A grouped
 *  tab (Tools) opens its first view and holds the rest (`views`). */
export function tabsFor(section, { counts = {}, viewTabs, hiddenViews = [] } = {}) {
    const def = SECTIONS[section];
    if (!def) return [];
    const grouped = groupedTabs(section, hiddenViews);
    if (grouped) return grouped.map((t) => ({ view: t.views[0], label: t.label, views: t.views, count: 0 }));
    if (def.views.length < 2) {
        if (!viewTabs?.length) return [];
        return viewTabs.map((tab) => ({ view: def.views[0][0], tab, label: TAB_LABELS[tab] || cap(tab), count: 0 }));
    }
    return def.views.filter(([view]) => !hiddenViews.includes(view)).map(([view, label, countKey]) => ({
        view, label, count: countKey && counts[countKey] > 0 ? counts[countKey] : 0,
    }));
}

/** HTML for the tab strip. Empty string hides the strip. */
/** `hrefFor(view)` gives a tab's address when it is more than `#/<view>` (Collection: ☆ and each tab's Grid | Graph). */
export function sectionTabsHtml(section, view, { counts = {}, viewTabs, tab, hiddenViews = [], hrefFor = null } = {}) {
    const tabs = tabsFor(section, { counts, viewTabs, hiddenViews });
    if (!tabs.length) return '';
    return tabs.map((t) => {
        const active = t.tab ? t.tab === (tab || viewTabs[0]) : (t.views || [t.view]).includes(view);
        const count = `<span class="section-tab-count" data-tab-count="${esc(t.view)}"${t.count ? '' : ' hidden'}>${t.count || ''}</span>`;
        // The first tab is the view's default: no `tab` in its URL.
        const query = t.tab && t.tab !== viewTabs[0] ? `?tab=${esc(t.tab)}` : '';
        const href = !t.tab && hrefFor ? hrefFor(t.view) : `#/${t.view}${query}`;
        return `<a class="section-tab${active ? ' is-active' : ''}" href="${esc(href)}" data-view="${esc(t.view)}"${t.tab ? ` data-tab="${esc(t.tab)}"` : ''} role="tab" aria-selected="${active}">${esc(t.label)}${count}</a>`;
    }).join('');
}

/** The switch between the views of `view`'s tab (Tools' Fields: Fields · Formatting · Discogs);
 *  '' when its tab holds it alone. */
export function viewSwitchesHtml(section, view, { hiddenViews = [] } = {}) {
    const tab = (groupedTabs(section, hiddenViews) || []).find((t) => t.views.includes(view));
    if (!tab || tab.views.length < 2) return '';
    const label = (v) => SECTIONS[section].views.find(([id]) => id === v)?.[1] || v;
    const links = tab.views.map((v) => `<a class="sub-tab${v === view ? ' is-active' : ''}" href="#/${esc(v)}" data-view="${esc(v)}"${v === view ? ' aria-current="page"' : ''}>${esc(label(v))}</a>`);
    return `<nav class="sub-tabs" aria-label="${esc(tab.label)}">${links.join('')}</nav>`;
}

/** Render into the strip element; hides it when there is nothing to show.
 *  `controlsHtml` (a header view's tab controls) goes last, after the tabs,
 *  and shows alone in a section with a single view. */
export function renderSectionTabs(el, section, view, opts = {}) {
    if (!el) return;
    const html = sectionTabsHtml(section, view, opts) + viewSwitchesHtml(section, view, opts);
    const controls = opts.controlsHtml || '';
    patchHtml(el, html + controls);
    el.hidden = !html && !controls;
}

// What a switch between the two views changes in the header: the Grid | Graph switch's pressed
// state, and the links that carry the mode (a tab opens in the current mode).
const SWITCH_STATE = /(data-view-switch="\w+") class="(?:is-active)?" aria-pressed="(?:true|false)"/g;
const HREF = /\shref="[^"]*"/g;

/**
 * Draw `html` into `el` only when it changed; when only the switch's pressed state and the
 * links changed (a switch between the two views), they are set where they are, so the header
 * stays as it is. True when redrawn.
 */
export function patchHtml(el, html) {
    const key = html.replace(SWITCH_STATE, '$1').replace(HREF, '');
    // Anything else that wrote into `el` since (a cleared header, a count) means a redraw.
    if (el._drawn === key && el.innerHTML === el._drawnDom) {
        if (el._drawnHtml !== html) {
            const next = el.ownerDocument.createElement('template');
            next.innerHTML = html;
            const now = [...el.querySelectorAll('[href], [data-view-switch]')], want = [...next.content.querySelectorAll('[href], [data-view-switch]')];
            now.forEach((node, i) => {
                for (const name of ['href', 'class', 'aria-pressed']) {
                    const v = want[i]?.getAttribute(name);
                    if (v != null && node.getAttribute(name) !== v) node.setAttribute(name, v);
                }
            });
            el._drawnHtml = html; el._drawnDom = el.innerHTML;
        }
        return false;
    }
    el.innerHTML = html;
    el._drawn = key; el._drawnHtml = html; el._drawnDom = el.innerHTML;
    return true;
}
