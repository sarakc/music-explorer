// Collection's Table | Map switch: which tabs have it, the kind each tab is about, the one mode
// the whole section is in (a UI preference), and the routes into Collection that open in that
// mode with ☆ and the subgraph kept. Pure apart from the storage it is handed.
import { ICONS } from './symbols.js';

/** Tabs with a Graph view (`?as=graph`). Playlists has an independent map. Charts is the third way to look at them (`hasCharts`). */
export const GRAPH_TABS = ['collection', 'artists', 'albums', 'labels', 'tags'];
export const hasGraph = (view) => GRAPH_TABS.includes(view);
/** Does the switch have Charts here: Collection's tabs and Charts itself. Favorites, Discover, pages and gigs have two symbols. */
export const hasCharts = (route) => route?.view === 'charts' || (hasGraph(route?.view) && !route.filterScope);
/** The kind each tab lists and its map is about (the kind menu's pick): Tracks is `collection`. */
export const VIEW_KIND = { collection: 'track', artists: 'artist', albums: 'album', labels: 'label', tags: 'tag' };
export const kindOfView = (view) => VIEW_KIND[view] || null;
/** The map a link to "the map" opens when no tab was last on one: Artists, with its context kinds. */
export const MAP_HOME = 'artists';
export const MAP_HOME_HASH = `#/${MAP_HOME}?as=graph`;

const KEY = 'umm.graphTabs';

/** The Collection tab whose Graph view a focus of each kind opens on. */
export const GRAPH_TAB = { artist: 'artists', label: 'labels', tag: 'tags', album: 'albums', track: 'collection' };
/**
 * A link to a node on the map (a row's Show on map, a page's Map, Near's Map ›): Collection's map
 * as its address was last, looking at the node (`look`, which the app swaps for that address).
 */
export const graphRouteFor = (id, type) => ({ view: GRAPH_TAB[type] || MAP_HOME, graph: true, look: id });

/** The node a map route names: its link's look, else its subgraph's centre. */
export const mapNodeOf = (route) => route?.look || route?.focus || null;

/**
 * `{ graph, last }`: Collection's one mode (true: every tab with a Graph opens as a graph; it
 * is the graph unless the table was last on screen), and the last graph tab (Collection |
 * Discover returns there). The old per-tab list (`graph: [tab…]`) reads as graph mode. Before
 * the kind menu (no `kinds`), Tracks' map was every kind's: a last `collection` reads as Artists.
 */
export function readGraphTabs(storage = globalThis.localStorage) {
    try {
        const v = JSON.parse(storage?.getItem(KEY) || 'null') || {};
        const last = hasGraph(v.last) && (v.kinds || v.last !== 'collection') ? v.last : MAP_HOME;
        return { graph: v.graph !== false, last };
    } catch (_) { return { graph: true, last: MAP_HOME }; }
}

/**
 * A tab with a Graph was shown as a graph or a table: that is the mode. Playlists and Charts
 * leave it as it was. Returns the new state; unchanged when nothing moved.
 */
export function rememberMode(state, view, graph) {
    if (!hasGraph(view)) return state;
    const g = Boolean(graph), last = g ? view : state.last;
    if (state.graph === g && last === state.last) return state;
    return { graph: g, last };
}

export function writeGraphTabs(state, storage = globalThis.localStorage) {
    try { storage?.setItem(KEY, JSON.stringify({ ...state, kinds: 1 })); } catch (_) { /* a preference only */ }
}

/**
 * A route into a Collection tab, in the current mode: one that leaves `graph` unset opens as a
 * map in map mode. `current` is the subgraph on screen (a tab switch keeps it); a route that
 * names its own `focus` keeps that. `graph` given is kept; every other view passes through.
 */
export function withMode(route, { graphTabs, current = null } = {}) {
    if (!route || !hasGraph(route.view)) return route;
    const id = route.focus || current;
    const out = id ? { ...route, focus: id } : route;
    return out.graph === undefined && graphTabs?.graph ? { ...out, graph: true } : out;
}

/** The route a Collection tab link opens: the tab in the current mode, with the favourites filter and the subgraph (`current`) carried. */
export function tabRoute(view, { graphTabs, fav, current = null } = {}) {
    const r = withMode({ view }, { graphTabs, current });
    if (fav) r.fav = fav;
    return r;
}

export const GRID_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h2m2 0h8M2 8h2m2 0h8M2 13h2m2 0h8" stroke="currentColor" stroke-width="1.5"/></svg>';
export const GRAPH_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12.5" cy="11" r="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="4" r="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 10.5 7 5.8M9 5.8l2.5 3.6M5.5 12h5" stroke="currentColor" stroke-width="1.2"/></svg>';
export const CHARTS_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 13.5V8M8 13.5v-11M12.5 13.5V5.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

/**
 * The Map | Table switch for the tab controls: icons named in their hints, pressed on the mode (`v` toggles). On an
 * object page (`page`) neither is pressed: Table is the page's tracks in the Tracks table, Map (`v`) its node.
 * `charts` adds Collection's third, Charts: false beside the mode, true on Charts, where it alone is pressed.
 */
export function viewSwitchHtml(graph, { page = false, charts = null } = {}) {
    const none = page || charts === true;
    const b = (id, label, icon, on, key = true) => `<button type="button" data-view-switch="${id}" class="${on ? 'is-active' : ''}" aria-pressed="${on}" aria-label="${label}" title="${label}${key ? ' (v)' : ''}">${icon}</button>`;
    return `<span class="view-switch" role="group" aria-label="View">${b('graph', 'Map', GRAPH_ICON, !none && Boolean(graph), !charts)}${b('grid', 'Table', GRID_ICON, !none && !graph, !none)}${charts === null ? '' : b('charts', 'Charts', CHARTS_ICON, charts, false)}</span>`;
}

/** New Releases, one press from Discover's map and lists: pressed on it, and a press there goes back to the map. */
export const freshSwitchHtml = (on, cls = '') => `<button type="button" class="fresh-switch${cls ? ` ${cls}` : ''}${on ? ' is-active' : ''}" data-new-releases aria-pressed="${Boolean(on)}" aria-label="New Releases" title="New Releases">${ICONS.fresh}</button>`;

/**
 * Tab controls with `sw` in the switch's place: replacing a switch they hold (the last tab's,
 * still up while the next view loads), first in them otherwise, or alone. `sw` '' takes it out.
 */
export function withSwitch(controls, sw = '') {
    if (!controls) return sw ? `<div class="tab-controls">${sw}</div>` : '';
    if (controls.includes('class="view-switch')) return controls.replace(/<span class="view-switch[^]*?<\/button><\/span>/, sw);
    return sw ? controls.replace('<div class="tab-controls">', `<div class="tab-controls">${sw}`) : controls;
}
