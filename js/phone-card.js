// The phone's bar on a table (docs/guide/navigation-and-phone.md): a Collection table, and Discover's lists, wear the
// map's bar, every control in the same place: ‹ · Search · Map | Table, then a line: the kind ▾ ("New" on Discover's
// lists) · Filter · Tracks' sort symbol · the count · New Releases on Discover · ⓘ. Re-centre, Random (table-moves.js) and Night sky, which
// darkens the table too, are a card at the foot. Charts wears the first row alone, its third symbol lit; Favorites' page
// the first row, neither half lit, and its name. The header's search field, kind tabs and Filter make way while it shows
// (phone.css, `html.has-phone-card`). Search is the one chip the map uses too (goList.mountChip).
import { isDiscoverList, isDiscoverTable, discoverRoute, freshRoute } from './discover-switch.js';
import ShowMenu from './graph/show-menu.js';
import { hasCharts, hasGraph, kindOfView, freshSwitchHtml, viewSwitchHtml } from './graph-tabs.js';
import { readShow } from './graph/atlas-options.js';
import { hasNew, newChoice } from './new-tracks.js';
import { mountTrackSort } from './app/track-sort.js';
import { ICONS } from './symbols.js';
import { infoButtonHtml } from './info-button.js';
import { WHOLE_MAP, slideView, tablePairHtml } from './graph/map-strip.js';
import { randomRow, recentreTable, tableSky } from './table-moves.js';

/** Does the card show on this route: a Collection tab as a table, or one of Discover's lists? */
export const wearsCard = (route) => Boolean((hasGraph(route?.view) && !route?.graph) || (route?.view === 'discover' && route.tab));

export function installPhoneCard(app, topBar, doc = globalThis.document) {
    if (!topBar || !doc) return null;
    const card = doc.createElement('div');
    card.className = 'phone-card';
    card.hidden = true;
    card.innerHTML = '<span class="bar-top"><div class="atlas-pop-host bar-search" data-phone-search></div><span class="phone-card-switch" data-phone-switch></span></span>'
        + `<span class="bar-line"><div class="atlas-pop-host" data-phone-kind></div><span class="phone-card-new" data-phone-new hidden>New</span><button type="button" class="atlas-chip atlas-icon bar-filter" data-phone-filter aria-label="Filter" aria-expanded="false">${ICONS.filter}<span class="n" hidden></span></button><span class="bar-sort" data-phone-sort hidden></span><span class="bar-count" data-bar-count></span><span class="phone-card-fresh" data-phone-fresh hidden></span>${infoButtonHtml()}</span>`
        + `<span class="bar-row"><span class="atlas-strip"><button type="button" class="atlas-chip atlas-icon" data-table-move="recentre" title="Re-centre" aria-label="Re-centre">${WHOLE_MAP}</button>${tablePairHtml()}</span></span>`;
    const sky = tableSky(card.querySelector('[data-table-move="sky"]'), doc);
    topBar.prepend(card);
    const top = card.querySelector('.bar-top');
    const search = card.querySelector('[data-phone-search]'), kindHost = card.querySelector('[data-phone-kind]');
    const kind = new ShowMenu(kindHost, {
        show: () => app._atlasView?.show || readShow(),
        kind: () => kindOfView(app._route?.view),
        graph: () => false,
        kinds: () => null,
        onPick: (k) => app.pickKind?.(k),
        fresh: () => (hasNew() ? newChoice() : null),
    });
    // Artists, Albums, Labels and Tags have theirs over their grid (index-view.js).
    const sortHost = card.querySelector('[data-phone-sort]');
    let sort = null;
    card.addEventListener('click', (e) => {
        const move = e.target.closest?.('[data-table-move]')?.dataset.tableMove;
        if (e.target.closest?.('[data-phone-filter]')) { app._toggleBand?.(); return; }
        if (e.target.closest?.('[data-new-releases]')) { app.navigate(freshRoute(app._route)); return; }
        if (move === 'recentre') { recentreTable(app, doc); return; }
        if (move === 'random') { randomRow(app, doc); return; }
        if (move === 'sky') { sky.toggle(); return; }
        const to = e.target.closest?.('[data-view-switch]')?.dataset.viewSwitch, view = app._route?.view, here = view === 'charts' ? 'charts' : view === 'favorites' ? null : 'grid';
        if (!to || to === here) return;
        if (!here) { app._showFavorites(to === 'graph'); return; }
        slideView(here, to, doc);
        if (view === 'discover') app.navigate(discoverRoute(true, app._route)); else app._showAs?.(to);
    });
    let home = null;
    const sync = (route) => {
        const charts = route?.view === 'charts', favorites = route?.view === 'favorites', alone = charts || favorites, lists = wearsCard(route), on = lists || alone, discover = isDiscoverList(route), table = isDiscoverTable(route);
        card.hidden = !on;
        card.classList.toggle('is-discover', discover);
        card.classList.toggle('is-favorites', favorites);
        kindHost.hidden = discover || table;
        const words = card.querySelector('[data-phone-new]');
        words.hidden = !discover && !favorites;
        words.textContent = favorites ? 'Favorites' : route?.tab === 'shortlist' ? 'Shortlist' : 'New';
        // The count is the library's: not on Discover's own lists.
        for (const el of card.querySelectorAll('[data-bar-count]')) el.style.visibility = discover ? 'hidden' : '';
        card.querySelector('[data-phone-filter]').hidden = discover;
        sortHost.hidden = route?.view !== 'collection' || Boolean(route.graph);
        if (sortHost.hidden) sort?.close(); else if (sort) sort.sync(); else sort = mountTrackSort(app, sortHost, { own: 'Release order' });
        card.querySelector('.bar-line').hidden = charts;
        card.querySelector('.bar-row').hidden = alone;
        if (alone) sky.leave(); else sky.paint();
        doc.documentElement.classList.toggle('has-phone-card', lists);
        doc.documentElement.classList.toggle('has-charts-card', alone);
        // ‹ leads the card while it shows, as on the map's; off the table it goes back to its place in the top bar.
        const back = top.querySelector(':scope > .nav-back') || topBar.querySelector(':scope > .nav-back');
        if (back && on && back.parentElement !== top) { home = back.nextSibling; top.prepend(back); }
        else if (back && !on && back.parentElement === top) topBar.insertBefore(back, home?.parentNode === topBar ? home : topBar.firstChild);
        if (!on) return;
        card.querySelector('[data-phone-switch]').innerHTML = viewSwitchHtml(false, favorites ? { page: true } : hasCharts(route) ? { charts } : {});
        const fresh = card.querySelector('[data-phone-fresh]');
        fresh.hidden = !(discover || table);
        fresh.innerHTML = fresh.hidden ? '' : freshSwitchHtml(route.tab === 'new', 'atlas-chip atlas-icon');
        if (!discover && !table && !alone) kind.render();
        if (app.goList?.chipHost !== search) app.goList?.mountChip(search);
    };
    return { sync, kind };
}
