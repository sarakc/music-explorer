// What a place is called in the record of places (route-ledger.js): the name beside Back, and
// the parts Back tells two steps of one name by (the filter, ☆, a chart, Grid | Graph).
// Pure; the app passes in the names only it knows.
import { VIEW_LABELS } from './router.js';
import { SECTIONS } from './sections.js';
import { hasGraph } from './graph-tabs.js';
import { CHART_TITLES } from './charts.js';
import { addedFace, hasAddedRange } from './added-window.js';

const PAGES = new Set(['artist', 'label', 'tag', 'album']);
const TAB_NAMES = new Map(SECTIONS.collection.views);
const DISCOVER_TABS = { new: 'New Releases', shortlist: 'Shortlist' };
const FACETS = ['genres', 'subgenres', 'tags', 'artists', 'labels', 'albums', 'years', 'sources', 'keys'];

/** A node id's own words (`artist:~boylan` → `boylan`), for a selection whose name isn't known yet. */
const idWords = (id) => String(id || '').replace(/^[a-z]+:~?/, '');

/** A filter in a few words: its first value and how many more, "" when nothing is set. */
export function filterText(filter) {
    if (!filter) return '';
    const words = [];
    for (const k of FACETS) for (const v of filter[k] || []) words.push(String(v));
    const b = filter.bpmRange;
    if (b && (b.min != null || b.max != null)) words.push(b.max == null ? `${b.min}+ BPM` : `${b.min ?? 0}–${b.max} BPM`);
    const y = filter.yearRange;
    if (y) words.push(`${y.min}–${y.max}`);
    const d = filter.dateAddedRange;
    if (hasAddedRange(d)) words.push(addedFace(d) || 'Added');
    if (filter.camelotCompatible) words.push('Key match');
    if (filter.rules || filter.savedRules) words.push('Filter');
    if (filter.search) words.push(`“${filter.search}”`);
    if (!words.length) return '';
    return words.length > 1 ? `${words[0]} +${words.length - 1}` : words[0];
}

function chartText(route) {
    if (route.view !== 'charts') return '';
    const levels = route.drill?.levels || [];
    if (levels.length) return `${CHART_TITLES[route.drill.chartId] || 'Chart'} · ${levels.at(-1).v}`;
    const sel = route.sel || [];
    if (sel.length) return `${CHART_TITLES[sel[0].chart] || 'Chart'} · ${sel[0].value}${sel.length > 1 ? ` +${sel.length - 1}` : ''}`;
    return route.chart ? CHART_TITLES[route.chart] || '' : '';
}

/**
 * A route's name and parts. `ctx` gives the names the route doesn't carry:
 * trackTitle(id), gigName(id), selectionName(focusId), playlistName(route).
 */
export function placeName(route, ctx = {}) {
    const r = route || { view: 'collection' };
    const graph = (hasGraph(r.view) && r.graph) || (r.view === 'discover' && !r.tab);
    let name;
    if (PAGES.has(r.view)) name = r.name;
    else if (r.view === 'track') name = ctx.trackTitle?.(r.id) || 'Track';
    else if (r.view === 'gigs') name = (r.id && ctx.gigName?.(r.id)) || 'Gigs';
    else if (graph && r.focus) name = ctx.selectionName?.(r.focus) || idWords(r.focus);
    else if (r.view === 'playlists' && r.id) name = ctx.playlistName?.(r) || 'Playlists';
    else if (r.view === 'discover') name = DISCOVER_TABS[r.tab] || 'Discover';
    else name = TAB_NAMES.get(r.view) || VIEW_LABELS[r.view] || 'Collection';
    const filter = [r.within?.name, filterText(r.filter)].filter(Boolean).join(' · ');
    return {
        name,
        parts: { filter, fav: r.fav ? '☆' : '', chart: chartText(r), mode: hasGraph(r.view) ? (r.graph ? 'Graph' : 'Grid') : '' },
    };
}
