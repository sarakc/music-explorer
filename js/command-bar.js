// What the Go list (go-list.js) finds: any view, gig, playlist, saved filter, cached release,
// command or entity, ranked. Pure index and ranking, and the read of its sources; no DOM.

import { buildRoute, serializeFilter, VIEW_TABS } from './router.js';
import { dayText } from './dates.js';
import { SECTIONS, tabsFor, UNBUILT_VIEWS } from './sections.js';
import { cachedGapReleases, unownedCachedReleases } from './cached-releases.js';
import { exploreRouteFor } from './track-actions.js';
import { entityId, artistNodeIds } from './credits-graph.js';
import { VIEWER, isHiddenRoute } from './viewer-profile.js';
import { lacksRoute, supports } from './capabilities.js';
import { withoutStashed } from './stash.js';
import { favoriteTrackFilter } from './favorites-filter.js';
import { albumArtistOf } from './album-identity.js';
import { narrows } from './header-profiles.js';
import { foldText } from './fold-text.js';
import { filterLineModel } from './collection-header.js';

// Each section, then every tab as "Section › Tab", the Graph view and Favorites (☆ on Tracks). Inbox opens
// Settings at its Inbox card; Listen is the sheet under the search field.
export const VIEW_ITEMS = [
    ...Object.entries(SECTIONS).flatMap(([id, { label, views }]) => {
        const tabs = tabsFor(id, { viewTabs: VIEW_TABS[views[0][0]], hiddenViews: UNBUILT_VIEWS });
        return [{ label, route: { view: views[0][0] } }, ...tabs.map((t) => ({ label: `${label} › ${t.label}`, route: t.tab ? { view: t.view, tab: t.tab } : { view: t.view } }))];
    }),
    { label: 'Collection › Graph', route: { view: 'collection', graph: true } },
    { label: 'Favorites', route: { view: 'collection', fav: true } },
    // Map sources and Storage are no tabs: Settings' Graph and Backup cards open them. Duplicates has no entry.
    { label: 'Settings › Map sources', route: { view: 'similarity' } },
    { label: 'Settings › Storage', route: { view: 'storage' } },
    { label: 'Inbox', route: { view: 'settings', section: 'inbox' } },
    { label: 'Listen', route: { view: 'collection', listen: true } },
];
// The viewer reaches only the views it serves: no Listen, gigs, saved filters,
// Shortlist or player commands, and no cached-release hits (picking one adds it to the Shortlist).
export const VIEWER_VIEW_ITEMS = VIEW_ITEMS.filter((item) => !item.route.listen && !isHiddenRoute(item.route));

export function buildIndex(tracks) {
    const artists = new Map(), labels = new Map(), tags = new Map(), albums = new Map(), titles = [];
    const bump = (map, key) => { if (key) map.set(key, (map.get(key) || 0) + 1); };
    for (const t of tracks || []) {
        if (!t) continue;
        const artist = (t.artist || '').trim(), album = (t.album || '').trim(), label = (t.label || '').trim();
        bump(artists, artist); bump(labels, label);
        const title = (t.title || '').trim();
        if (title && t.id != null) titles.push({ id: String(t.id), title, artist, album });
        // An album is its album artist's (a compilation's "Various Artists"), as the map and the Albums grid have it.
        const owner = album ? albumArtistOf(t) : '';
        if (owner && album) {
            const key = `${owner}␞${album}`;
            const prev = albums.get(key);
            if (prev) prev.count += 1; else albums.set(key, { artist: owner, album, count: 1 });
        }
        if (Array.isArray(t.tags) && t.tags.length) for (const tag of t.tags) bump(tags, tag);
        else if (t.comments) for (const tag of t.comments.split(',').map((s) => s.trim()).filter(Boolean)) bump(tags, tag);
    }
    return { artists, labels, tags, albums, titles };
}

export function rankScore(name, needle) {
    needle = foldText(needle || '');
    const n = foldText(name || '');
    if (n === needle) return 0;
    if (n.startsWith(needle)) return 1;
    if (n.includes(needle)) return 2;
    return 3;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The map node an entity hit stands for (`artist:~name`, an album's `album:…`, `track:<id>`). */
export function hitNodeId(route) {
    if (!route?.view) return null;
    if (route.view === 'track') return route.id != null ? `track:${route.id}` : null;
    if (route.view === 'album') return entityId('album', `${route.artist || ''}|${route.name || ''}`);
    return ['artist', 'label', 'tag'].includes(route.view) ? entityId(route.view, route.name) : null;
}

/** Is an entity hit in the selection's neighbourhood ({ nodeIds, trackIds })? An artist
 *  credit ("cktrl ft. Mereba") is when any artist in it is. */
export function inNeighbourhood(route, hood) {
    if (!hood || !route) return false;
    const id = hitNodeId(route);
    if (id && hood.nodeIds?.has(id)) return true;
    if (route.view === 'artist' && artistNodeIds(route.name).some((n) => hood.nodeIds?.has(n))) return true;
    return route.view === 'track' && Boolean(hood.trackIds?.has(String(route.id)));
}

/** Does the index of the rows the view lists (`visible`, buildIndex) hold the entity hit? */
export function inIndex(visible, route, trackIds = new Set((visible?.titles || []).map((t) => t.id))) {
    if (!visible || !route) return true;
    if (route.view === 'artist') return visible.artists.has(route.name);
    if (route.view === 'label') return visible.labels.has(route.name);
    if (route.view === 'tag') return visible.tags.has(route.name);
    if (route.view === 'album') return visible.albums.has(`${route.artist}␞${route.name}`);
    if (route.view === 'track') return trackIds.has(String(route.id));
    return true;
}

/** A keyed action (key-actions.js) matches its label or one of its other names. */
const actionScore = (a, q) => Math.min(rankScore(a.label, q), ...(a.words || []).map((w) => rankScore(w, q) + 0.5));

/**
 * The Go list's hits for `query`. With text, entity hits come in up to three groups (search
 * everywhere spec): "Near <name>" for those in the selection's neighbourhood (`hood`:
 * { name, nodeIds, trackIds }), then the rest by kind, then "Hidden by filter" for those
 * `visible` (the index of the rows ☆ and the filter let through) does not hold. Keyed
 * `actions` list under "Actions" with their keys.
 */
export function search(index, query, { views = VIEW_ITEMS, gigs = [], crates = [], recents = [], releases = [], shortlistIds = new Set(), commands = [], actions = [], hood = null, visible = null } = {}) {
    recents = Array.isArray(recents) ? recents.filter((r) => r?.route && r.label) : [];
    const q = foldText(String(query || '').trim());
    if (!q) {
        const seen = new Set(), out = [];
        for (const r of recents) {
            const key = buildRoute(r.route);
            if (seen.has(key) || out.length >= 8) continue;
            seen.add(key); out.push({ label: r.label, sub: '', source: 'Recent', route: r.route });
        }
        for (const v of views) out.push({ label: v.label, sub: '', source: 'Views', route: v.route });
        return out;
    }
    const out = [];
    for (const c of commands) if (rankScore(c.label, q) < 3) out.push({ label: c.label, sub: '', source: c.source || 'Player', run: c.run });
    for (const a of actions.map((a) => [a, actionScore(a, q)]).filter(([, sc]) => sc < 3).sort((x, y) => x[1] - y[1]).map(([a]) => a)) {
        out.push({ label: a.label, sub: '', source: 'Actions', keyHint: a.key, press: a.press });
    }
    for (const v of views) if (rankScore(v.label, q) < 3) out.push({ label: v.label, sub: '', source: 'Views', route: v.route });
    for (const g of gigs) if (rankScore(g.name, q) < 3) out.push(g.standalone ? { label: g.name, sub: '', source: 'Playlists', route: { view: 'playlists', kind: 'u', id: g.id } } : { label: g.name, sub: dayText(g.gigDate), source: 'Gigs', route: { view: 'gigs', id: g.id } });
    for (const c of crates) if (rankScore(c.name, q) < 3) out.push({ label: c.name, sub: '', source: 'Saved filters', route: { view: 'collection', filter: c.filterState } });
    const ents = [];
    const push = (source, label, count, route, sub) => { const s = rankScore(label, q); if (s < 3) ents.push({ label, sub: sub ?? plural(count, 'track'), source, route, _s: s, _c: count }); };
    for (const [name, count] of index?.artists || []) push('Artists', name, count, { view: 'artist', name });
    for (const [name, count] of index?.labels || []) push('Labels', name, count, { view: 'label', name });
    for (const [name, count] of index?.tags || []) push('Tags', name, count, { view: 'tag', name });
    for (const { artist, album, count } of (index?.albums || new Map()).values()) push('Albums', album, count, { view: 'album', name: album, artist }, artist);
    for (const { id, title, artist, album } of index?.titles || []) push('Tracks', title, 1, { view: 'track', id }, [artist, album].filter(Boolean).join(' · '));
    ents.sort((a, b) => a._s - b._s || b._c - a._c);
    const clean = (e) => { delete e._s; delete e._c; return e; };
    const trackIds = new Set((visible?.titles || []).map((t) => t.id));
    const hidden = [], near = [], rest = [];
    for (const e of ents) {
        if (visible && !inIndex(visible, e.route, trackIds)) hidden.push(e);
        else if (hood && inNeighbourhood(e.route, hood)) near.push(e);
        else rest.push(e);
    }
    const nearHits = near.slice(0, 8).map((e) => ({ ...clean(e), source: `Near ${hood?.name || 'the selection'}` }));
    const hiddenHits = hidden.slice(0, 8).map((e) => ({ ...clean(e), source: 'Hidden by filter', hidden: true }));
    // The best eight of the rest, then each kind's hits together under one heading, kinds in the order of their best hit.
    const top = rest.slice(0, 8), kinds = [...new Set(top.map((e) => e.source))];
    for (const kind of kinds) for (const e of top) if (e.source === kind) out.push(clean(e));
    const cached = releases.filter(r => q.split(/\s+/).every(term =>
        foldText(`${r.title} ${r.artist || ''} ${r.label || ''} ${r.catno || ''}`).includes(term),
    )).sort((a, b) => rankScore(a.title, q) - rankScore(b.title, q));
    const hits = cached.slice(0, 8).map(release => ({
        label: release.title,
        sub: [release.artist, release.label, release.catno, release.year,
            shortlistIds.has(String(release.id)) ? 'On Shortlist' : 'Add to Shortlist'].filter(Boolean).join(' · '),
        source: 'Cached releases · not in collection', release,
    }));
    return [...nearHits, ...out.slice(0, 20 - hits.length), ...hiddenHits, ...hits];
}

const ENTITY_TYPES = new Set(['artist', 'label', 'tag', 'album', 'track']);
/**
 * While a graph is open (a Collection tab's Graph, Discover › Graph), picking an entity
 * focuses it there, keeping the graph's ☆ and filter; anywhere else it opens
 * its page. `current` is the route you are on.
 */
export function routeForPick(entry, current) {
    const r = entry?.route;
    const graph = Boolean(current?.graph) || (current?.view === 'discover' && !current.tab);
    if (!graph || !ENTITY_TYPES.has(r?.view)) return r;
    const focus = exploreRouteFor({ type: r.view, name: r.name, artist: r.artist, id: r.id })?.focus;
    if (!focus) return r;
    const route = { view: current.view, focus };
    if (current.graph) route.graph = true;
    if (current.fav) route.fav = current.fav;
    if (current.filter) route.filter = current.filter;
    return route;
}

// A range pill's value reads alone: "BPM 120–130" is "120–130" in a name.
const BARE_RANGES = new Set(['bpm', 'yearRange']);

/**
 * A Recent entry's name: the place's `name`, then, on a filtered route, the filter line's pill
 * values in order ("Collection · Electronic, 120–130"), cut with an ellipsis past `max` characters.
 */
export function recentLabel(name, filter, { max = 48 } = {}) {
    if (!serializeFilter(filter)) return name;
    const words = filterLineModel(filter, { max: Infinity }).pills
        .map((p) => (BARE_RANGES.has(p.cat) ? p.label.replace(/^\S+ /, '') : p.label));
    if (filter.rules || filter.savedRules) words.push('Rules');
    if (filter.search) words.push(`“${filter.search}”`);
    const label = words.length ? `${name} · ${words.join(', ')}` : name;
    return label.length > max ? `${label.slice(0, max - 1).replace(/[\s,·]+$/, '')}…` : label;
}

/** Recent, newest first, one entry per route. A filtered place changed again (the band's next
 *  pick) takes the place of its own entry at the top, so Recent keeps where the filter ended up. */
export function pushRecent(list, entry, max = 8) {
    const key = buildRoute(entry.route);
    const seen = new Set([key]);
    const place = (route) => buildRoute({ ...route, filter: undefined });
    const filtered = (route) => Boolean(serializeFilter(route?.filter));
    let prior = Array.isArray(list) ? list : [];
    if (filtered(entry.route) && filtered(prior[0]?.route) && place(prior[0].route) === place(entry.route)) prior = prior.slice(1);
    const rest = prior.filter((e) => {
        if (!e?.route || !e.label) return false;
        const hash = buildRoute(e.route);
        if (seen.has(hash)) return false;
        seen.add(hash); return true;
    });
    return [entry, ...rest].slice(0, max);
}

/**
 * What the Go list searches, read once each time it opens: gigs and playlists, saved filters,
 * releases the server has cached (and this session's), the Shortlist, the player's and the gig
 * panel's commands, the index of the collection and the recent places. A source that fails
 * reads as empty; the views always answer.
 */
// What the index counts: the rows Collection shows (duplicates merged, stashed tracks out),
// so a hit's "N tracks" is the number its page lists.
const collectionRows = (app) => withoutStashed(app._mergedCache || app._tracksCache || []);

/**
 * The index of the rows the view at `here` lists with the typed text cleared: the collection
 * through ☆ (as the table) and the filter. Null when neither is on or the view does not
 * narrow (nothing is hidden), or when ☆ cannot be read (nothing is called hidden).
 */
export async function visibleIndex(app, here) {
    const engine = app?.filterEngine;
    if (!engine || !narrows(here)) return null;
    const fav = app._favRoute?.();
    if (!fav && !engine.hasActiveFiltersExcept('search')) return null;
    let rows = collectionRows(app);
    if (fav) {
        try { rows = rows.filter(favoriteTrackFilter(await app.integrationManager.database.listMarks(fav))); }
        catch (_) { return null; }
    }
    try { await app._prepareRulesPass?.(); } catch (_) { return null; }
    return buildIndex(engine.applyFiltersExcept(rows, 'search'));
}

let cacheNoted = false;
export function readSources(app) {
    if (VIEWER) {
        return Promise.resolve({
            views: VIEWER_VIEW_ITEMS, gigs: [], crates: [], releases: [], shortlistIds: new Set(), commands: [],
            index: buildIndex(collectionRows(app)), recents: app._readRecentPlaces?.() || [],
        });
    }
    return Promise.all([
        Promise.resolve().then(() => app.listGigsForGoList?.() ?? []).catch(() => []),
        Promise.resolve().then(() => app.crateManager?.list?.() ?? []).catch(() => []),
        app.hasBackend ? fetch('/api/discogs/cached-releases').then((r) => {
            if (!r.ok) throw new Error('Cached release search unavailable');
            return r.json();
        }).then((data) => data.releases || []).catch(() => {
            // Once a session: the list opens each time the field takes focus.
            if (!cacheNoted) app.showNotification?.('Could not load server cache; searching releases from this session.', 'info');
            cacheNoted = true;
            return [];
        }) : Promise.resolve([]),
        Promise.resolve().then(() => app.integrationManager?.database?.listShortlist() ?? []).catch(() => []),
    ]).then(([gigs, crates, releases, shortlist]) => ({
        gigs, crates, index: buildIndex(collectionRows(app)),
        // No entry for a page this library leaves out, nor Listen without its local model.
        views: VIEW_ITEMS.filter((item) => !lacksRoute(item.route) && !(item.route.listen && !supports('listen'))),
        recents: app._readRecentPlaces?.() || [],
        releases: unownedCachedReleases([...releases, ...cachedGapReleases(app)], app._tracksCache || []),
        shortlistIds: new Set(shortlist.map((item) => String(item.id))),
        commands: [...(app.playerCommands?.() || []), ...(app.gigPanel?.commands?.() || [])],
    }));
}
