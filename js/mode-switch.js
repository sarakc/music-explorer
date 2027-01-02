// The places by name (docs/guide/navigation-and-phone.md): Collection, Discover, Favorites, Playlists and New Releases in the Mac's
// top bar (place-card.js); a phone has them as its tabs (tab-bar.js). Between Collection and Discover a press is
// `app.switchMode` (discover-pair.js), which carries the place across and brings the origin back.
import { discoverRoute } from './discover-switch.js';
import { hasGraph, MAP_HOME } from './graph-tabs.js';
import { SECTIONS, sectionOf } from './sections.js';
import { lackedSections } from './capabilities.js';
import { readPair } from './discover-pair.js';
import { parseRoute } from './router.js';

const PLACES = [['collection', `#/${MAP_HOME}`], ['discover', '#/discover'], ['favorites', '#/favorites'], ['gigs', '#/gigs'], ['new', '#/discover?tab=new']];
/** Is `route` New Releases, the place apart in Discover's section? */
export const isFresh = (route) => route?.view === 'discover' && route.tab === 'new';
/** Is `route` Favorites: its page, or its map or table, in Collection's section with a search and filters of their own? */
export const isFavorites = (route) => route?.view === 'favorites' || route?.filterScope === 'favorites';
/** The place a route is in, as the bar marks it. */
const placeOf = (route) => (isFresh(route) ? 'new' : isFavorites(route) ? 'favorites' : sectionOf(route?.view || 'collection'));
const NAMES = { new: 'New Releases', favorites: 'Favorites' };
/** Does the bar name this section itself? The drawer has the rest. */
export const inBar = (section) => PLACES.some(([id]) => id === section);

/** The mode a route is in, or null where Collection and Discover don't pair (a page, Playlists, Tools, Settings). */
export const modeOf = (route) => (route?.view === 'discover' ? 'discover' : hasGraph(route?.view) ? 'collection' : null);

/** Go to a place by its name: across the pair with the place carried, else as the drawer opens it. On it already, stay. */
export function goPlaceNamed(app, section) {
    const here = modeOf(app._route);
    if (here && (section === 'collection' || section === 'discover')) return here === section ? undefined : app.switchMode?.(section);
    if (section === 'gigs' && app._route?.view === 'gigs') return undefined;
    return app._goPlace?.({ section });
}

/**
 * Favorites always opens its page, from its own map and table too. Collection stays where it is, comes back as it was
 * from the Discover entered from it, and else opens as it was left.
 */
function goOwn(app, place) {
    const here = app._route;
    if (place === 'favorites') return here?.view === 'favorites' ? undefined : app._goPlace?.({ section: place });
    if (modeOf(here) === 'collection' && !isFavorites(here)) return undefined;
    if (modeOf(here) === 'discover' && !isFavorites(parseRoute(readPair()?.origin || ''))) return app.switchMode?.('collection');
    return app._goPlace?.({ section: place });
}

/** A press on one of the bar's names. New Releases and Discover are two places here, so each leads to the other. */
function goInBar(app, place) {
    if (place === 'favorites' || place === 'collection') return goOwn(app, place);
    if (place === 'new') return isFresh(app._route) ? undefined : app.navigate({ view: 'discover', tab: 'new' });
    if (place === 'discover' && isFresh(app._route)) return app.navigate(discoverRoute(true, null));
    return goPlaceNamed(app, place);
}

/** The places as links, those this install has: New Releases goes with Discover. */
export const placesHtml = ({ lacked = lackedSections() } = {}) => `<nav class="place-nav" aria-label="Places">${PLACES.filter(([id]) => !lacked.includes(id === 'new' ? 'discover' : id))
    .map(([id, href]) => [id, href, NAMES[id] || SECTIONS[id].label])
    .map(([id, href, name]) => `<a href="${href}" data-place="${id}" data-name="${name}">${name}</a>`).join('')}</nav>`;

/** The Mac's, in every section. */
export function installModeSwitch(app, host) {
    if (!host) return null;
    let drawn = '';
    host.addEventListener('click', (e) => {
        const a = e.target.closest?.('a[data-place]');
        if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        goInBar(app, a.dataset.place);
    });
    return {
        sync(route) {
            const html = placesHtml();
            if (html !== drawn) host.innerHTML = drawn = html;
            const here = placeOf(route);
            for (const a of host.querySelectorAll?.('a[data-place]') || []) {
                if (a.dataset.place === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
            }
        },
    };
}
