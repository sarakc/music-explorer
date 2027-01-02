// Collection as it was last left, for a way back that is a new step rather than Back
// (docs/guide/navigation-and-phone.md): the tab bar, the drawer, Charts' tabs, a view picked in
// search. Its address and state (place-state.js) stay in sessionStorage, so a reload on another
// screen still knows them. Pure over the storage it is handed.
import { hasGraph } from './graph-tabs.js';
import { buildRoute, parseRoute } from './router.js';

const KEY = 'umm.leftCollection';

/** Keep a Collection place as it is left; every other place leaves the kept one alone. */
export function keepLeft(route, state, storage = globalThis.sessionStorage) {
    if (!hasGraph(route?.view)) return;
    if (route.filterScope) {
        // Keep just the filters. A sheet's request and results never enter storage.
        const { filterScope, filter, fav } = route;
        try { storage?.setItem(`${KEY}.${filterScope}`, buildRoute({ view: 'collection', filterScope, filter, fav })); } catch (_) { /* memory only */ }
        return;
    }
    try { storage?.setItem(KEY, JSON.stringify({ address: buildRoute(route), state: state || {} })); } catch (_) { /* full or blocked: it opens at the top */ }
}

/** `{ address, state }` of the Collection place last left in this tab, or null. */
export function readLeft(storage = globalThis.sessionStorage) {
    try {
        const v = JSON.parse(storage?.getItem(KEY) || 'null');
        return typeof v?.address === 'string' && hasGraph(parseRoute(v.address).view) ? { address: v.address, state: v.state || {} } : null;
    } catch (_) { return null; }
}

/** The state to bring back at `address`: the kept one when it is the very place that was left, else null. */
export const stateAt = (address, left = readLeft()) => (left && left.address === address ? left.state : null);

export function readDestination(filterScope, storage = globalThis.sessionStorage) {
    try {
        const route = parseRoute(storage?.getItem(`${KEY}.${filterScope}`) || '');
        return route.filterScope === filterScope ? route : null;
    } catch (_) { return null; }
}
