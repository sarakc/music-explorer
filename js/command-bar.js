// What the Go list (go-list.js) finds: any view, gig, playlist (a gig's, Unified's, Rekordbox's), saved filter, cached release,
// command or entity, ranked. Pure index and ranking, and the read of its sources; no DOM.

import { buildRoute, serializeFilter, VIEW_TABS } from './router.js';
import { dayText } from './dates.js';
import { gigMarks } from './unified-playlists.js';
import { SECTIONS } from './sections.js';
import { sectionItems, viewItems } from './place-card.js';
import { cachedGapReleases, unownedCachedReleases } from './cached-releases.js';
import { exploreRouteFor } from './track-actions.js';
import { entityId, artistNodeIds } from './credits-graph.js';
import { VIEWER, isHiddenRoute } from './viewer-profile.js';
import { lacksRoute, supports } from './capabilities.js';
import { withoutStashed } from './stash.js';
import { favoriteTrackFilter } from './favorites-filter.js';
import { albumArtistOf } from './album-identity.js';
import { narrows } from './header-profiles.js';
import { foldText, searchTerms } from './fold-text.js';
import { hasGraph, MAP_HOME, mapNodeOf } from './graph-tabs.js';
import { filterLineModel } from './collection-header.js';

// Views mirror the place menu (place-card.js): each section, then each of its views as
// "Section › View" (Settings' pages too; every Tools view, not only its four tabs), then the map of the whole collection and Favorites.
// Inbox opens Settings at its Inbox card; Listen is the sheet under the search field.
export const VIEW_ITEMS = [
    ...sectionItems(null).flatMap(({ id, label }) => {
        const views = SECTIONS[id].tabs ? SECTIONS[id].views.map(([view, label]) => ({ view, label })) : viewItems(id);
        const route = (v) => ({ view: v.view, ...(v.tab && v.tab !== VIEW_TABS[v.view]?.[0] ? { tab: v.tab } : {}), ...(v.section ? { section: v.section } : {}) });
        return [{ label, section: id, route: { view: SECTIONS[id].views[0][0] } }, ...views.map((v) => ({ label: `${label} › ${v.label}`, route: route(v) }))];
    }),
    { label: 'Collection › Map', route: { view: MAP_HOME, graph: true } },
    { label: 'Favorites', route: { view: 'favorites' } },
    // Map sources and Storage are no tabs: Settings' Graph and Backup cards open them. Duplicates has no entry.
    { label: 'Settings › Map sources', route: { view: 'similarity' } },
    { label: 'Settings › Storage', route: { view: 'storage' } },
    { label: 'Inbox', route: { view: 'settings', section: 'inbox' } },
    { label: 'Listen', route: { view: 'collection', listen: true } },
];
// The viewer reaches only the views it serves: no Listen, gigs, saved filters,
// Shortlist or player commands, and no cached-release hits (picking one adds it to the Shortlist).
/**
 * The views search lists here: none for a page this library leaves out, nor Listen without its
 * local model. A section's own entry opens its first view that is shown (Tools without Tags
 * opens Fields), and goes only when the section has none left.
 */
export function shownViewItems(items = VIEW_ITEMS) {
    return items.map((item) => {
        if (!item.section || !lacksRoute(item.route)) return item;
        const first = SECTIONS[item.section].views.map(([view]) => ({ view })).find((route) => !lacksRoute(route));
        return first ? { ...item, route: first } : item;
    }).filter((item) => !lacksRoute(item.route) && !(item.route.listen && !supports('listen')));
}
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

/** Two or more words, each in the name or in `also`, at least one in the name. */
export function wordsMatch(name, also, terms) {
    if (!terms || terms.length < 2) return false;
    const own = foldText(name || ''), all = `${own} ${foldText(also || '')}`;
    return terms.every((t) => all.includes(t)) && terms.some((t) => own.includes(t));
}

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
    if (route.view === 'artist') {
        if (visible.artists.has(route.name)) return true;
        // One artist is there while any credit that names it is; a joint credit only as itself.
        const ids = artistNodeIds(route.name);
        visible.artistNodes ||= new Set([...visible.artists.keys()].flatMap((name) => artistNodeIds(name)));
        return ids.length === 1 && visible.artistNodes.has(ids[0]);
    }
    if (route.view === 'label') return visible.labels.has(route.name);
    if (route.view === 'tag') return visible.tags.has(route.name);
    if (route.view === 'album') return visible.albums.has(`${route.artist}␞${route.name}`);
    if (route.view === 'track') return trackIds.has(String(route.id));
    return true;
}

/** A keyed action (key-actions.js) matches its label or one of its other names. */
const actionScore = (a, q) => Math.min(rankScore(a.label, q), ...(a.words || []).map((w) => rankScore(w, q) + 0.5));

/**
 * The Go list's hits for `query`: with none, Recent (the place menu lists the views). With text, entity hits come in up to three groups (search
 * everywhere spec): "Around <name>" for those in the selection's neighbourhood (`hood`:
 * { name, nodeIds, trackIds }), then the rest by kind, then "Hidden by filters" for those
 * `visible` (the index of the rows ☆ and the filter let through) does not hold. Keyed
 * `actions` list under "Actions" with their keys.
 */
export function search(index, query, { views = VIEW_ITEMS, gigs = [], rekordbox = [], crates = [], recents = [], releases = [], shortlistIds = new Set(), commands = [], actions = [], hood = null, visible = null } = {}) {
    recents = Array.isArray(recents) ? recents.filter((r) => r?.route && r.label) : [];
    const q = foldText(String(query || '').trim());
    if (!q) {
        const seen = new Set(), out = [], marks = gigMarks(gigs);
        for (const r of recents) {
            const key = recentKey(r.route);
            if (seen.has(key) || out.length >= 8) continue;
            seen.add(key); out.push({ label: r.label, sub: isGigRoute(r.route) ? marks.get(String(r.route.id)) || '' : '', source: 'Recent', route: r.route });
        }
        return out;
    }
    const out = [], marks = gigMarks(gigs);
    for (const c of commands) if (rankScore(c.label, q) < 3) out.push({ label: c.label, sub: '', source: c.source || 'Player', run: c.run });
    for (const a of actions.map((a) => [a, actionScore(a, q)]).filter(([, sc]) => sc < 3).sort((x, y) => x[1] - y[1]).map(([a]) => a)) {
        out.push({ label: a.label, sub: '', source: 'Actions', keyHint: a.key, press: a.press });
    }
    for (const v of views) if (rankScore(v.label, q) < 3) out.push({ label: v.label, sub: '', source: 'Views', route: v.route });
    for (const g of gigs) if (!g.standalone && rankScore(g.name, q) < 3) out.push({ label: g.name, sub: marks.get(String(g.id)) || dayText(g.gigDate), source: 'Gigs', route: { view: 'gigs', id: g.id } });
    for (const p of playlistHits(q, { gigs, rekordbox })) out.push(p);
    for (const c of crates) if (rankScore(c.name, q) < 3) out.push({ label: c.name, sub: '', source: 'Saved filters', route: { view: 'collection', filter: c.filterState } });
    const ents = [];
    const terms = searchTerms(q);
    // `also`: an album's artist, a track's artist and album. Two or more words may spread over the name
    // and those ("das efx check it out"), one of them in the name; such a hit ranks after the name's own.
    const push = (source, label, count, route, sub, also = '') => {
        const s = rankScore(label, q) < 3 ? rankScore(label, q) : wordsMatch(label, also, terms) ? 2.5 : 3;
        if (s < 3) ents.push({ label, sub: sub ?? plural(count, 'track'), source, route, _s: s, _c: count });
    };
    for (const [name, count] of index?.artists || []) push('Artists', name, count, { view: 'artist', name });
    for (const [name, count] of index?.labels || []) push('Labels', name, count, { view: 'label', name });
    for (const [name, count] of index?.tags || []) push('Tags', name, count, { view: 'tag', name });
    for (const { artist, album, count } of (index?.albums || new Map()).values()) push('Albums', album, count, { view: 'album', name: album, artist }, artist, artist);
    for (const { id, title, artist, album } of index?.titles || []) push('Tracks', title, 1, { view: 'track', id }, artist || '', `${artist} ${album}`);
    ents.sort((a, b) => a._s - b._s || b._c - a._c);
    const clean = (e) => { delete e._s; delete e._c; return e; };
    const trackIds = new Set((visible?.titles || []).map((t) => t.id));
    const hidden = [], near = [], rest = [];
    for (const e of ents) {
        if (visible && !inIndex(visible, e.route, trackIds)) hidden.push(e);
        else if (hood && inNeighbourhood(e.route, hood)) near.push(e);
        else rest.push(e);
    }
    const nearHits = near.slice(0, 8).map((e) => ({ ...clean(e), source: `Around ${hood?.name || 'the selection'}` }));
    const hiddenHits = hidden.slice(0, 8).map((e) => ({ ...clean(e), source: 'Hidden by filters', hidden: true }));
    // The best eight of the rest, then each kind's hits together under one heading, kinds in the order of their best hit.
    const top = rest.slice(0, 8), kinds = [...new Set(top.map((e) => e.source))];
    for (const kind of kinds) for (const e of top) if (e.source === kind) out.push(clean(e));
    const cached = releases.filter(r => q.split(/\s+/).every(term =>
        foldText(`${r.title} ${r.artist || ''} ${r.label || ''} ${r.catno || ''}`).includes(term),
    )).sort((a, b) => rankScore(a.title, q) - rankScore(b.title, q));
    const hits = cached.slice(0, 8).map(release => ({
        label: release.title,
        sub: [release.artist, release.label, release.catno, release.year, release.ownership === 'uncertain' && 'May be yours',
            shortlistIds.has(String(release.id)) ? 'On Shortlist' : 'Add to Shortlist'].filter(Boolean).join(' · '),
        source: 'Cached releases · not in collection', release,
    }));
    return [...nearHits, ...out.slice(0, 20 - hits.length), ...hiddenHits, ...hits];
}

/**
 * Playlists as one kind, best first and at most `max`: those without a gig, each gig's own
 * ("NovHC › Wonky", found by either name; not its derived BPM playlist), and the imported
 * Rekordbox playlists (`rekordbox`: { id, name }). Each opens its page on Gigs.
 */
export function playlistHits(q, { gigs = [], rekordbox = [], max = 8 } = {}) {
    const hits = [], marks = gigMarks(gigs);
    const push = (score, hit) => { if (score < 3) hits.push({ ...hit, source: 'Playlists', _s: score }); };
    for (const g of gigs) {
        if (g.standalone) { push(rankScore(g.name, q), { label: g.name, sub: '', route: { view: 'gigs', id: g.id } }); continue; }
        for (const lane of g.playlists || []) {
            if (lane?.isBpmRoll || !lane?.name || lane.id == null) continue;
            const label = `${g.name} › ${lane.name}`;
            push(Math.min(rankScore(lane.name, q), rankScore(label, q)), { label, sub: marks.get(String(g.id)) || '', route: { view: 'gigs', id: g.id, lane: String(lane.id) } });
        }
    }
    for (const p of rekordbox) if (p?.id != null && p.name) push(rankScore(p.name, q), { label: p.name, sub: 'Rekordbox', route: { view: 'gigs', kind: 'rb', id: String(p.id) } });
    return hits.sort((a, b) => a._s - b._s).slice(0, max).map(({ _s, ...hit }) => hit);
}

const ENTITY_TYPES = new Set(['artist', 'label', 'tag', 'album', 'track']);
/**
 * On a Collection tab (map or table) and Discover's map, picking an entity makes it the
 * centre there, keeping ☆, the filter and the connections; anywhere else it opens its page. `current` is the route you are on.
 */
/** The map node an owned hit stands for ({ id, type, name }; a search result's double walks from it), else null. */
export function nodeOfHit(entry) {
    const r = entry?.route;
    if (entry?.release || !ENTITY_TYPES.has(r?.view)) return null;
    const id = mapNodeOf(exploreRouteFor({ type: r.view, name: r.name, artist: r.artist, id: r.id }));
    return id ? { id, type: r.view, name: entry.label || r.name || '' } : null;
}

export function routeForPick(entry, current) {
    const r = entry?.route;
    const graph = Boolean(current?.graph) || hasGraph(current?.view) || (current?.view === 'discover' && (!current.tab || current.tab === 'table'));
    if (!graph || !ENTITY_TYPES.has(r?.view)) return r;
    const focus = mapNodeOf(exploreRouteFor({ type: r.view, name: r.name, artist: r.artist, id: r.id }));
    if (!focus) return r;
    const route = { view: current.view, focus };
    if (current.graph) route.graph = true;
    if (current.view === 'discover' && current.tab) route.tab = current.tab;
    if (current.fav) route.fav = current.fav;
    if (current.filterScope) route.filterScope = current.filterScope;
    if (current.filter) route.filter = current.filter;
    if (current.layers) route.layers = current.layers;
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
    const words = filterLineModel(filter, { max: Infinity }).pills.sort((a, b) => (a.cat === 'search') - (b.cat === 'search'))
        .map((p) => (BARE_RANGES.has(p.cat) ? p.label.replace(/^\S+ /, '') : p.label));
    if (filter.rules || filter.savedRules) words.push('Rules');
    const label = words.length ? `${name} · ${words.join(', ')}` : name;
    return label.length > max ? `${label.slice(0, max - 1).replace(/[\s,·]+$/, '')}…` : label;
}

const PAGE_KINDS = new Set(['artist', 'label', 'tag', 'album', 'track']);

/** What makes two Recent entries one place: the route, except that a page and its node on the map
 *  (unfiltered) are one place, the one visited last. */
export function recentKey(route) {
    const r = route || {};
    if (!serializeFilter(r.filter) && !r.fav) {
        const focus = PAGE_KINDS.has(r.view) ? mapNodeOf(exploreRouteFor({ type: r.view, name: r.name, artist: r.artist, id: r.id }))
            : r.graph && hasGraph(r.view) ? mapNodeOf(r) : null;
        if (focus) return `node:${focus}`;
    }
    return buildRoute(r);
}

/** A gig's or playlist's own page (a Rekordbox one is not kept in the same list). */
const isGigRoute = (route) => route?.view === 'gigs' && Boolean(route.id) && route.kind !== 'rb';

/** Recent without the gigs that are gone; `gigs` null (they could not be read) leaves it whole. The stored list
 *  keeps them, so Undo of a delete brings its entry back. */
export const liveRecents = (recents, gigs) => (gigs ? (recents || []).filter((r) => !isGigRoute(r?.route) || gigs.some((g) => String(g.id) === String(r.route.id))) : recents || []);

/** Recent, newest first, one entry per place (recentKey). A filtered place changed again (the band's next
 *  pick) takes the place of its own entry at the top, so Recent keeps where the filter ended up. */
export function pushRecent(list, entry, max = 8) {
    const key = recentKey(entry.route);
    const seen = new Set([key]);
    const place = (route) => buildRoute({ ...route, filter: undefined });
    const filtered = (route) => Boolean(serializeFilter(route?.filter));
    let prior = Array.isArray(list) ? list : [];
    if (filtered(entry.route) && filtered(prior[0]?.route) && place(prior[0].route) === place(entry.route)) prior = prior.slice(1);
    const rest = prior.filter((e) => {
        if (!e?.route || !e.label) return false;
        const hash = recentKey(e.route);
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
            views: VIEWER_VIEW_ITEMS, gigs: [], rekordbox: [], crates: [], releases: [], shortlistIds: new Set(), commands: [],
            index: buildIndex(collectionRows(app)), recents: app._readRecentPlaces?.() || [],
        });
    }
    return Promise.all([
        Promise.resolve().then(() => app.listGigsForGoList?.() ?? null).catch(() => null),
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
    ]).then(async ([gigs, crates, releases, shortlist]) => ({
        gigs: gigs || [], crates, index: buildIndex(collectionRows(app)),
        // The Rekordbox playlists as last read (a first open starts the read, for the next).
        rekordbox: app.rekordboxPlaylistsForGoList?.() || [],
        // No entry for a page this library leaves out, nor Listen without its local model.
        views: shownViewItems(),
        recents: liveRecents(app._readRecentPlaces?.(), gigs),
        releases: await unownedCachedReleases(app, [...releases, ...cachedGapReleases(app)]),
        shortlistIds: new Set(shortlist.map((item) => String(item.id))),
        commands: [...(app.playerCommands?.() || []), ...(app.gigPanel?.commands?.() || [])],
    }));
}
