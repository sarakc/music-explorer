// Which views carry a filter, and what each one's header shows. Pure, no
// imports: the router, the header builders and the app's wiring all read this
// one table, so giving a view the Filter band is one entry here plus a call to
// `app._renderCollectionHeader(view, …)` from the view.
//
//   scope        the filter state the view uses; views with the same scope share it
//   header       draws the tab controls, the Filter band and the filter line
//   narrow       typed text in the search field narrows the view (the field shows on every view;
//                elsewhere it offers the Go list only)
//   listen       shows ♪ Listen in the search field
//   star         the Filter band offers Favorites
//   pinned       the band's Saved row offers the built-in Stashed filter
//   routeFilter  the route carries the filter (`f`)
//   routeFav     the route carries ☆ (`fav`)
//   tabs         a view with `?tab=`: the header, `f` and `fav` belong to these tabs (and to no `tab`)

const COLLECTION = { scope: 'collection', header: true, narrow: true, listen: true, star: true, pinned: true, routeFilter: true, routeFav: true };
const GRAPH = { scope: 'graph', header: true, narrow: true, listen: false, star: true, pinned: false, routeFilter: true, routeFav: true };

export const HEADER_PROFILES = {
    collection: COLLECTION, artists: COLLECTION, albums: COLLECTION, labels: COLLECTION, tags: COLLECTION,
    // Discover's Map and Table are one result under one filter; New Releases and Shortlist have none.
    discover: { ...GRAPH, tabs: ['graph', 'table'] },
    // Charts opens with a copy of Collection's filter and ☆ (views.js `_scopeFilter`) and names them on its own line (charts-view.js).
    charts: { scope: 'charts', header: false, narrow: false, listen: false, star: false, pinned: false, routeFilter: true, routeFav: true },
};

// The viewer's band: no Listen, no saved filters or rules (both need state it does not
// serve), and no Source, which the snapshot's tracks do not carry. Typed text still narrows its graph.
const VIEWER_BAND = { listen: false, star: false, pinned: false, saved: false, rules: false, hiddenControls: ['sources'] };

/** A view's profile, or null when it has no filter. Viewer mode keeps the graph header but removes acting chrome. */
export const headerProfile = (view, { viewer = false } = {}) => {
    const profile = Object.hasOwn(HEADER_PROFILES, view) ? HEADER_PROFILES[view] : null;
    return profile && viewer ? { ...profile, ...VIEWER_BAND } : profile;
};
/** The filter scope a view uses; a view without a profile is its own scope. */
export const scopeFor = (view) => headerProfile(view)?.scope || view;
export const hasHeader = (view) => !!headerProfile(view)?.header;
/** Does typed text narrow this route's view? A view with `tabs` narrows on those alone. */
export function narrows(route) {
    const profile = headerProfile(route?.view);
    return !!profile?.narrow && (!profile.tabs || !route.tab || profile.tabs.includes(route.tab));
}
/** Views with `flag` set, in declared order. */
export const viewsWith = (flag) => Object.keys(HEADER_PROFILES).filter((view) => HEADER_PROFILES[view][flag]);
/** Does this route carry `flag` (`routeFilter` or `routeFav`)? A view with `tabs` carries it on those alone. */
export function routeCarries(route, flag) {
    const profile = headerProfile(route?.view);
    return !!profile?.[flag] && (!profile.tabs || !route.tab || profile.tabs.includes(route.tab));
}
