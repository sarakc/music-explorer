// The one layout every artist, label, tag, album and track page shares, top to
// bottom: header (art, type, name, fact chips, Play · Shuffle · Explore · ☆ ♡), then
// Info's parts in Info's look (docs/STYLE.md, Info): the charts, plain and in the thing's map
// colour; rows of artwork tiles; the tracks table scoped to the page; then whatever sections the
// page keeps below. Near and Connections are Info's, beside the page (Info shows the page's subject). On the Mac the top bar's Map | Table serves
// the page (`showPageAs`); the viewer, which has no such pair on a page, keeps a Map button in the header.

import { buildRoute, emptyFilter } from './router.js';
import { coverMosaicHtml } from './cover-art.js';
import { buildEntityIndex, queryIndex } from './entity-index.js';
import { entityTileHtml } from './index-view.js';
import { exploreRouteFor } from './track-actions.js';
import { linksRowHtml, mountLinksRow } from './entity-links-row.js';
import { escapeHtml as esc, TYPE_WORD } from './html.js';
import { mountPageFacts } from './facts-view.js';
import { VIEWER, visitorHides } from './viewer-profile.js';
import { GRAPH_ICON, mapNodeOf } from './graph-tabs.js';
import { markPairHtml, paintMark } from './favorite-marks.js';
import { ICONS, iconAct } from './symbols.js';
import { canEdit } from './capabilities.js';
import { itemColour } from './kind-glyph.js';
import { AtlasData } from './graph/atlas-data.js';
import { isWorkflowWord } from './workflow-words.js';
import { primaryGenreTokensTrack } from './app/genre-tokens.js';

const FACET = { artist: 'artists', label: 'labels', tag: 'tags', album: 'albums' };
const KIND_TYPE = { artists: 'artist', labels: 'label', tags: 'tag', albums: 'album' };
const CHART_TITLE = { years: 'Years', labels: 'Labels', artists: 'Artists', tags: 'Tags' };
export const PAGE_CHARTS = { artist: ['labels', 'tags'], label: ['artists', 'tags'], tag: ['artists', 'labels'], album: [] };
export const PAGE_TILES = { artist: ['albums'], label: ['artists', 'albums'], tag: ['artists', 'labels', 'albums'], album: [] };
const CHART_TOP = 5;
const TILE_TOP = 12;

/** The object pages' views: an address `#/<view>/…` is a page. */
export const PAGE_VIEWS = ['artist', 'label', 'tag', 'album', 'track'];
export const isObjectPage = (view) => PAGE_VIEWS.includes(view);

/** A page route's node on the map: its Collection tab's map, focused on it. None for an album address without its artist (album-page.js offers the albums of that title). */
export const pageMapRoute = (route) => (isObjectPage(route?.view) && !(route.view === 'album' && !route.artist)
    ? exploreRouteFor({ type: route.view, name: route.name, artist: route.artist, id: route.id }) : null);

/**
 * Table | Map on a page, as Info's pair: Map is its node on the map; Table its tracks in the
 * Tracks table (Info stays on it, detail-panel.js `_showInCollection`), a track's own row marked
 * and brought into view, as when the map's selection switches to the table (graph-mirror.js).
 */
export function showPageAs(app, route, graph) {
    const map = pageMapRoute(route);
    if (graph) return map ? app.navigate(map) : undefined;
    if (route?.view !== 'track') return app.panel?._showInCollection?.({ type: route.view, name: route.name, id: mapNodeOf(map) });
    // The track's row is marked, as a look's rows are.
    if (mapNodeOf(map)) app._lookAt?.({ id: mapNodeOf(map) });
    app._mirrorSwitch = { focus: false };
    return app.navigate({ view: 'collection', graph: false, filter: app._scopeFilter?.({ view: 'collection' }) });
}

/** The play context for a page: double-click and Play queue its tracks under this name. */
export function entityPlayContext({ type, name, artist }) {
    const route = type === 'album' ? { view: 'album', name, artist: artist || '' } : { view: type, name };
    return { key: type === 'album' ? `album:${artist || ''}::${name}` : `${type}:${name}`, kind: type, label: name, route };
}

/** A page's artists, labels, albums or tags: of the tags, those about the music (workflow-words.js), as Charts lists them. */
const pageIndex = (tracks, kind) => buildEntityIndex(tracks, kind).filter((it) => kind !== 'tags' || !isWorkflowWord(it.name));

/** The genre most of the tracks have, as the library writes it; '' with none, or only `own` (lower case). */
function topGenre(tracks, own = '') {
    const counts = new Map();
    for (const t of tracks) for (const g of primaryGenreTokensTrack(t)) if (g.toLowerCase() !== own) counts.set(g, (counts.get(g) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || '';
}

const validYear = (y) => { const n = Number(y); return Number.isInteger(n) && n > 1900 && n <= new Date().getFullYear() + 1 ? n : null; };

/**
 * Header chips: track count, year span and the most common genre, or with no genre the most common
 * tag (neither says `ownTag`, and a note for the work is no tag here), each omitted when unknown, as
 * `{ text, href? }`: the years and the genre open Collection filtered to them, the tag its page.
 */
export function factChipItems(tracks, { ownTag = '' } = {}) {
    const chips = [{ text: `${tracks.length.toLocaleString()} track${tracks.length === 1 ? '' : 's'}` }];
    const years = tracks.map((t) => validYear(t.year)).filter(Boolean);
    if (years.length) {
        const lo = Math.min(...years), hi = Math.max(...years);
        chips.push({ text: lo === hi ? String(lo) : `${lo}–${hi}`, href: buildRoute({ view: 'collection', filter: { ...emptyFilter(), yearRange: { min: lo, max: hi } } }) });
    }
    const own = ownTag.trim().toLowerCase();
    const genre = topGenre(tracks, own);
    const [topTag] = genre ? [] : pageIndex(tracks, 'tags').filter((t) => t.key !== own).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    if (genre) chips.push({ text: genre, href: buildRoute({ view: 'collection', filter: { ...emptyFilter(), genres: [genre] } }) });
    if (topTag) chips.push({ text: topTag.name, href: buildRoute({ view: 'tag', name: topTag.name }) });
    return chips;
}

/** The chips' words alone. */
export const factChips = (tracks, opts) => factChipItems(tracks, opts).map((c) => c.text);

/** A chip: a word, or `{ text, href? }` (a link). */
const chipHtml = (c) => (typeof c === 'string' ? `<span class="op-chip">${esc(c)}</span>`
    : c.href ? `<a class="op-chip op-chip-link" href="${esc(c.href)}">${esc(c.text)}</a>` : `<span class="op-chip">${esc(c.text)}</span>`);

/** Year → track count, ascending. */
export function yearCounts(tracks) {
    const m = new Map();
    for (const t of tracks) { const y = validYear(t.year); if (y) m.set(y, (m.get(y) || 0) + 1); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

// ── Gap sections link into Discover ──

/** "Open in Discover" for a gap section heading: Discover's graph around this entity. */
export const openInDiscoverHtml = (entityId) => (entityId
    ? `<a class="op-all nr-act nr-icon" href="${esc(buildRoute({ view: 'discover', focus: entityId }))}" data-open-in-discover aria-label="Open in Discover" title="Open in Discover">${ICONS.compass}</a>` : '');

/** The Discogs release id a gap row stands for: a master's main release, else its own id. */
export const gapReleaseId = (r) => (r?.type === 'master' ? r.mainRelease ?? null : r?.id ?? null);

/** "Show in Discover" for a gap row; nothing without a Discogs release id. */
export const showInDiscoverHtml = (releaseId) => (releaseId != null && releaseId !== ''
    ? iconAct('a', `href="${esc(buildRoute({ view: 'discover', focus: `release:discogs:${releaseId}` }))}"`, 'Show in Discover', ICONS.compass) : '');

/** The page's favorite record name: albums are `Artist::Album`, tracks their id. */
export const favoriteName = ({ type, name, artist, id }) => (type === 'album' ? `${artist || ''}::${name}` : type === 'track' ? String(id) : name);

export function objectHeaderHtml({ type, name, artHtml, chips = [], subHtml = '', extraHtml = '', actionsHtml = '' }) {
    return `<header class="op-header">
        <div class="op-art${type === 'album' || type === 'track' ? ' is-single' : ''}">${artHtml}</div>
        <div class="op-head-body">
            <div class="op-type">${TYPE_WORD[type] || ''}</div>
            <h1 class="op-name">${esc(name)}</h1>
            ${subHtml}
            ${chips.length ? `<div class="op-chips">${chips.map(chipHtml).join('')}</div>` : ''}
            ${extraHtml}
            <div class="op-actions" data-op-actions>
                ${actionsHtml}
                ${canEdit() ? markPairHtml(new Set(), { cls: 'lp-action op-fav', attrs: 'data-op-fav' }) : ''}
            </div>
        </div>
    </header>`;
}

/** A count in tabular figures, and its words for a title. */
const tracksWord = (n) => `${n.toLocaleString()} track${n === 1 ? '' : 's'}`;

/**
 * Years as a bar a year, from the first to the last (a year with none is a gap), no curve. The
 * tallest is labelled with its count; the first and last years sit under the ends. Each bar opens
 * Collection filtered to the page's thing and that year.
 */
export function yearsChartHtml(years) {
    if (years.length < 2) return '';
    const first = years[0][0], last = years.at(-1)[0], byYear = new Map(years), max = Math.max(...years.map(([, c]) => c));
    const bars = [];
    for (let y = first; y <= last; y += 1) {
        const c = byYear.get(y) || 0;
        bars.push(c ? `<button type="button" class="op-bar" data-op-year="${y}" style="--h:${(c / max).toFixed(3)}" title="${y} · ${tracksWord(c)}" aria-label="${y}, ${tracksWord(c)}"></button>` : '<span class="op-bar is-gap" aria-hidden="true"></span>');
    }
    return `<div class="op-years"><span class="op-years-max">${max.toLocaleString()}</span><div class="op-years-bars">${bars.join('')}</div><div class="op-years-ends"><span>${first}</span><span>${last}</span></div></div>`;
}

/** A kind's top five as bars, each count at its end; "+ N more" opens them all. One value is a line of words. */
export function rankHtml(rows, { kind, all }) {
    if (!rows.length) return '';
    if (rows.length === 1) return `<p class="op-rank-one"><a href="${esc(buildRoute({ view: KIND_TYPE[kind], name: rows[0].name }))}">${esc(rows[0].name)}</a> <span class="op-n">${tracksWord(rows[0].count)}</span></p>`;
    const top = rows.slice(0, CHART_TOP), max = top[0].count;
    const more = rows.length - top.length;
    return `<ol class="op-rank">${top.map((r) => `<li><a class="op-rank-name" href="${esc(buildRoute({ view: KIND_TYPE[kind], name: r.name }))}">${esc(r.name)}</a><span class="op-rank-bar" style="--w:${(r.count / max).toFixed(3)}" aria-hidden="true"></span><span class="op-n">${r.count.toLocaleString()}</span></li>`).join('')}</ol>${more > 0 ? `<a class="op-more" href="${esc(all)}">+ ${more} more</a>` : ''}`;
}

/** The charts as Info's parts: a heading in small capitals over plain marks in the thing's colour. */
export function chartsHtml(type, name, tracks) {
    const parts = [];
    const years = yearCounts(tracks);
    if (years.length >= 2) parts.push(['years', yearsChartHtml(years)]);
    else if (years.length === 1) parts.push(['years', `<p class="op-rank-one">${years[0][0]} <span class="op-n">${tracksWord(years[0][1])}</span></p>`]);
    for (const kind of PAGE_CHARTS[type] || []) {
        const rows = queryIndex(pageIndex(tracks, kind), { sort: 'tracks' });
        const html = rankHtml(rows, { kind, all: buildRoute({ view: kind, within: { type, name } }) });
        if (html) parts.push([kind, html]);
    }
    if (!parts.length) return '';
    return `<div class="op-charts">${parts.map(([id, html]) => `<div class="op-part" data-op-chart="${id}"><h2 class="op-part-head">${CHART_TITLE[id]}</h2>${html}</div>`).join('')}</div>`;
}

/** Paint the page's thing in its map colour (its node's) as `--thing`: now when the session has the map,
 *  else once it has loaded (the page draws without waiting; with no node it stays neutral). */
function paintThing(root, route) {
    const id = mapNodeOf(pageMapRoute(route));
    if (!id || !root) return;
    const data = new AtlasData();
    const paint = (atlas) => { const c = itemColour(atlas, id); if (c?.fill) root.style.setProperty('--thing', c.fill); };
    if (data.atlas) return paint(data.atlas);
    if (typeof fetch !== 'function' || !globalThis.location) return;
    data.load({ isAlive: () => root.isConnected }).then((r) => { if (r?.atlas && root.isConnected) paint(r.atlas); }).catch(() => {});
}

function tilesHtml(type, name, tracks) {
    return (PAGE_TILES[type] || []).map((kind) => {
        const items = queryIndex(buildEntityIndex(tracks, kind), { sort: 'tracks' });
        if (!items.length) return '';
        const all = buildRoute({ view: kind, within: { type, name } });
        return `<section class="lp-section op-tiles" data-op-tiles="${kind}">
            <div class="lp-section-head"><h2 class="lp-section-title">${CHART_TITLE[kind] || 'Albums'}</h2><span class="lp-section-count">${items.length}</span><a class="op-all" href="${esc(all)}">All</a></div>
            <div class="op-tile-row" role="list">${items.slice(0, TILE_TOP).map((it) => entityTileHtml(it)).join('')}</div>
        </section>`;
    }).join('');
}

/**
 * Draw the shared layout into `contentArea` and wire it. `keptHtml` is the page's
 * own sections, placed below the tracks. Returns the page root element.
 */
export function renderObjectPage(app, contentArea, { type, name, artist = '', id, tracks, artHtml, subHtml = '', extraHtml = '', chips, keptHtml = '', pageClass = '', playTracks, favName, actionsHtml = '' }) {
    const art = artHtml ?? coverMosaicHtml(tracks, { max: type === 'album' ? 1 : 4, type });
    contentArea.innerHTML = `<div class="label-page object-page ${pageClass}">
        ${objectHeaderHtml({ type, name, artHtml: art, chips: chips ?? factChipItems(tracks, { ownTag: type === 'tag' ? name : '' }), subHtml, extraHtml: `${visitorHides('links') ? '' : linksRowHtml(type)}${extraHtml}`, actionsHtml })}
        ${type === 'track' ? '' : `<section class="lp-section op-parts">${chartsHtml(type, name, tracks)}</section>`}
        ${type === 'track' ? '' : tilesHtml(type, name, tracks)}
        ${type === 'track' ? '' : `<section class="lp-section op-tracks"><div class="lp-section-head"><h2 class="lp-section-title">Tracks</h2><span class="lp-section-count">${tracks.length.toLocaleString()}</span></div><div class="op-tracks-host"></div></section>`}
        ${keptHtml}
    </div>`;
    const root = contentArea.querySelector('.object-page');
    // The thing's map colour: the charts' marks and the parts' edge (Info's 3px line).
    paintThing(root, { view: type, name, artist, id });
    const scroller = contentArea.closest?.('.main-scroll');
    if (scroller) scroller.scrollTop = 0;
    const context = type === 'track'
        ? { key: `track:${id}`, kind: 'track', label: name, route: { view: 'track', id: String(id) } }
        : entityPlayContext({ type, name, artist });
    const actions = root.querySelector('[data-op-actions]');
    if (!VIEWER && type !== 'track') app.mountListPlay?.(actions, playTracks || tracks, context, { position: 'afterbegin' });
    root.querySelector('[data-op-explore]')?.addEventListener('click', () => {
        const route = exploreRouteFor({ type, name, artist, id });
        if (route) app.navigate(route);
    });
    if (canEdit()) wireFavorite(app, root, { type, name, artist, id }, favName);
    if (!visitorHides('links')) mountLinksRow(root.querySelector('[data-op-links]'), { type, name });
    if (type !== 'tag') mountPageFacts(app, root, { type, name, artist, id });
    if (type !== 'track') {
        wireYears(app, root, type, name);
        const host = root.querySelector('.op-tracks-host');
        if (host && app._renderTable) {
            app._renderTable(tracks, host, { context });
            app._ensureFilesPairData?.().then(() => app._refreshFilesCells?.()).catch(() => {});
        }
    }
    return root;
}

/** The page's ☆ and ♡: painted from the session's marks, one click each. */
function wireFavorite(app, root, entity, storedName) {
    const marks = app.marks;
    const buttons = [...(root?.querySelectorAll('[data-op-fav]') || [])];
    if (!marks || !buttons.length) return;
    const favName = storedName ?? favoriteName(entity);
    const paint = () => buttons.forEach((btn) => {
        const on = marks.has(btn.dataset.mark, entity.type, favName);
        paintMark(btn, marks.collection(btn.dataset.mark), on);
        btn.classList.toggle('is-favorite', on);
    });
    paint();
    for (const btn of buttons) btn.addEventListener('click', async () => {
        try {
            await marks.toggle(btn.dataset.mark, entity.type, favName);
            paint();
            await app.renderCratesSidebar?.();
        } catch (err) { app.showNotification?.(`Favorite not saved: ${err?.message || err}`, 'error'); }
    });
}

/** A year's bar opens Collection filtered to the page's thing and that year. */
function wireYears(app, root, type, name) {
    root.querySelector('.op-years-bars')?.addEventListener('click', (e) => {
        const y = e.target.closest('[data-op-year]')?.dataset.opYear;
        if (!y || !app.filterEngine) return;
        app.filterEngine.clearAll();
        if (FACET[type]) app.filterEngine.setFilter(FACET[type], [name]);
        app.filterEngine.setFilter('years', [y]);
        app.navigate({ view: 'collection', filter: app.filterEngine.state });
    });
}
