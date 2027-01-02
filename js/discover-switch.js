// Discover's Table | Map (docs/guide/map-and-discover.md): the same switch as Collection's, in the
// same place: one exploration (its seed, kind and filter) as a map or as `#/discover?tab=table`. From
// New Releases and Shortlist, which are lists of their own, it opens the exploration last on screen. On the Mac one switch in the
// top bar serves every place that has a map; a phone's is on its map's card and its table's (phone-card.js).
import { hasCharts, hasGraph, viewSwitchHtml } from './graph-tabs.js';
import { readPair } from './discover-pair.js';
import { exploresDiscover, parseRoute } from './router.js';

/** Is the route one of Discover's lists (New Releases, Shortlist)? */
export const isDiscoverList = (route) => route?.view === 'discover' && !exploresDiscover(route);
/** Is the route Discover's table? */
export const isDiscoverTable = (route) => route?.view === 'discover' && route.tab === 'table';
/** Where Discover's switch goes: the same exploration on the map or as its table. */
export function discoverRoute(graph, from = null, pair = readPair()) {
    const last = pair?.discover ? parseRoute(pair.discover) : null;
    const at = from?.view === 'discover' && exploresDiscover(from) ? from : last?.view === 'discover' ? last : {};
    const { tab: _t, ...rest } = at;
    return { ...rest, view: 'discover', ...(graph ? {} : { tab: 'table' }) };
}

/** Where a phone's New Releases button goes (the Mac has it by name, mode-switch.js): there, or pressed again, back to the exploration's map. */
export const freshRoute = (from, pair = readPair()) => (from?.view === 'discover' && from.tab === 'new' ? discoverRoute(true, null, pair) : { view: 'discover', tab: 'new' });

/** What Map | Table (and Collection's Charts) says on `route`: its html, or '' where there is no map. `canMapGig` and `isPage` know a gig's map and an object page; on a page, and on Favorites', none is pressed. */
export function macSwitchHtml(route, { canMapGig = () => false, isPage = () => false } = {}) {
    if (route?.view === 'discover') return viewSwitchHtml(!route.tab);
    if (isPage(route?.view) || route?.view === 'favorites') return viewSwitchHtml(null, { page: true });
    if (hasCharts(route)) return viewSwitchHtml(Boolean(route.graph), { charts: route.view === 'charts' });
    return hasGraph(route?.view) || canMapGig(route) ? viewSwitchHtml(Boolean(route.graph)) : '';
}

/** The Mac: Map | Table in the top bar (`host`). */
export function installViewSwitch(app, host, knows = {}) {
    if (!host) return null;
    host.addEventListener('click', (e) => {
        const sw = e.target.closest?.('[data-view-switch]');
        if (!sw) return;
        if (app._route?.view === 'discover') app.navigate(discoverRoute(sw.dataset.viewSwitch === 'graph', app._route));
        else app._onTabControlsClick(e);
    });
    let drawn = null;
    return {
        sync(route) {
            const html = macSwitchHtml(route, knows);
            if (html !== drawn) {
                // Focus stays on the half that was pressed.
                const half = host.contains?.(host.ownerDocument?.activeElement) ? host.ownerDocument.activeElement.dataset.viewSwitch : null;
                host.innerHTML = drawn = html;
                if (half) host.querySelector(`[data-view-switch="${half}"]`)?.focus({ preventScroll: true });
            }
        },
    };
}
