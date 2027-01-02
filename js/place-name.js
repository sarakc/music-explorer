// What a place is called: one name for Back, Recent and the browser's title (the record of places,
// route-ledger.js), and the parts Back tells two steps of one name by (the filter, ☆, a chart, Table | Map).
// Pure; the app passes in the names only it knows.
import { VIEW_LABELS, yearRangeText } from './router.js';
import { SECTIONS, sectionOf } from './sections.js';
import { hasGraph } from './graph-tabs.js';
import { CHART_TITLES } from './charts.js';
import { SETTINGS_PAGES, settingsPage } from './settings.js';
import { addedFace, hasAddedRange } from './added-window.js';

const PAGES = new Set(['artist', 'label', 'tag', 'album']);
const TAB_NAMES = new Map(SECTIONS.collection.views);
const TOOL_NAMES = new Map(SECTIONS.tools.views);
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
    if (y) words.push(yearRangeText(y));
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
 * trackTitle(id), gigName(id) (a gig's, or any playlist's on Playlists), selectionName(focusId).
 */
export function placeName(route, ctx = {}) {
    const r = route || { view: 'collection' };
    const graph = (hasGraph(r.view) && r.graph) || (r.view === 'discover' && !r.tab);
    let name;
    if (PAGES.has(r.view)) name = r.name;
    else if (r.view === 'track') name = ctx.trackTitle?.(r.id) || 'Track';
    else if (r.view === 'gigs') name = (r.id && ctx.gigName?.(r.id)) || (r.kind === 'rb' && r.id ? 'Rekordbox playlist' : 'Playlists');
    else if (graph && r.focus) name = ctx.selectionName?.(r.focus) || idWords(r.focus);
    else if (r.view === 'discover') name = DISCOVER_TABS[r.tab] || 'Discover';
    else if (r.view === 'settings') name = `Settings › ${SETTINGS_PAGES.find(([id]) => id === settingsPage(r.section))[1]}`;
    // A Tools list is named as its card names it, apart from Playlists' Rekordbox ones.
    else if (sectionOf(r.view) === 'tools') name = `Tools › ${TOOL_NAMES.get(r.view) || VIEW_LABELS[r.view] || r.view}`;
    else name = TAB_NAMES.get(r.view) || VIEW_LABELS[r.view] || 'Collection';
    if (r.filterScope) name = `${r.filterScope === 'listen' ? 'Listen' : 'Favorites'} › ${name}`;
    const only = r.only ? ctx.selectionName?.(r.only) || idWords(r.only) : '';
    const filter = [r.within?.name, only, filterText(r.filter)].filter(Boolean).join(' · ');
    return {
        name,
        parts: { filter, fav: r.fav ? '☆' : '', chart: chartText(r), mode: hasGraph(r.view) ? (r.graph ? 'Map' : 'Table') : '' },
    };
}

/** The page a page sits under, for a ‹ with nothing behind it (an address opened directly): Map sources
 *  under Settings › Map, Storage under Settings › Backup, and on a phone (`phone`), where it shows on its
 *  own, a gig or playlist (a Rekordbox one too) under the Playlists list. Null elsewhere. */
export function placeAbove(route, { phone = false } = {}) {
    if (route?.view === 'similarity') return { view: 'settings', section: 'map' };
    if (route?.view === 'storage') return { view: 'settings', section: 'library' };
    if (route?.view === 'gigs' && route.id && phone) return { view: 'gigs' };
    return null;
}
