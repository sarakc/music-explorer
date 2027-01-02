// Collection › Artists, Albums, Labels and Tags: a grid of artwork tiles with a
// sort. Tiles are plain links to the entity pages, drawn in chunks as the grid
// scrolls so first paint stays fast at library scale. The Collection filter (and
// ★, from the tabs row) narrow the grid through the tracks: an entity shows while
// it has a matching track, counting those. Text typed in the search field is part
// of that filter, so an item shows when its name or one of its tracks matches;
// name matches come first. Tiles are selected as table rows are, and the selection is the
// map's (index-select.js).

import { mountSortMenu } from './sort-menu.js';
import { buildRoute, serializeFilter } from './router.js';
import { coverMosaicHtml } from './cover-art.js';
import { entityId } from './credits-graph.js';
import { EntityPictures } from './entity-pictures.js';
import { buildEntityIndex, itemRoute, missingBandcamp, queryIndex, withinTracks, INDEX_CHUNK, INDEX_SORTS } from './entity-index.js';
import { escapeHtml as esc } from './html.js';
import { shownTracks, newChoice } from './new-tracks.js';
import { VIEWER } from './viewer-profile.js';
import { favoriteTrackFilter } from './favorites-filter.js';
import { kindOfView } from './graph-tabs.js';
import { firstTileFor, itemNodeId } from './graph-mirror.js';
import { mapHas, wireTileSelection } from './index-select.js';
import { wholeResult } from './explore/results.js';

const firstDir = (sort) => INDEX_SORTS.find((s) => s.value === sort)?.first;
const tracksWord = (n) => `${n.toLocaleString()} track${n === 1 ? '' : 's'}`;

/** One tile: artwork or mosaic, name and track count (albums also show their artist). `selectable`: it carries its key, selected or not. */
export function entityTileHtml(item, { selectable = false, selected = false } = {}) {
    let sub = item.type === 'album' && item.artist ? `${esc(item.artist)} · ${tracksWord(item.count)}` : tracksWord(item.count);
    if (item.suggested) sub += ' · <span class="entity-tile-flag">Suggested</span>';
    const own = selectable ? ` data-key="${esc(item.key)}"` : '';
    const picture = item.type === 'artist' || item.type === 'label' ? ` data-picture="${esc(entityId(item.type, item.name))}"` : '';
    return `<a class="entity-tile${selected ? ' is-selected' : ''}"${own} href="${esc(buildRoute(itemRoute(item)))}" title="${esc(item.name)}">`
        + `<span class="entity-tile-art${item.type === 'tag' ? ' is-tag' : ''}"${picture}>${coverMosaicHtml(item.covers, { max: item.type === 'album' ? 1 : 4, type: item.type })}</span>`
        + `<span class="entity-tile-name">${esc(item.name)}</span><span class="entity-tile-sub">${sub}</span></a>`;
}

function defaultObserve(sentinel, onVisible) {
    if (typeof IntersectionObserver !== 'function') return () => {};
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) onVisible(); }, { rootMargin: '800px' });
    io.observe(sentinel);
    return () => io.disconnect();
}

export default class IndexView {
    constructor({ app, observe = defaultObserve, storage = globalThis.localStorage } = {}) {
        this.app = app; this.observe = observe; this.storage = storage;
        this._generation = 0; this._cache = null; this._disconnect = null;
        this.selected = new Set(); this.anchor = null;
    }

    /** The tiles' selection (keys) changed: mark the drawn tiles. */
    select(keys, anchor = this.anchor) {
        this.selected = keys;
        this.anchor = anchor;
        for (const tile of this.grid?.querySelectorAll('.entity-tile[data-key]') || []) tile.classList.toggle('is-selected', keys.has(tile.dataset.key));
        if (this.grid) this.grid.dataset.selecting = keys.size > 1 ? '1' : '';
    }

    /** The kind's saved sort, `{ sort, dir }`: kept as "name", or "name:desc" when reversed. */
    _sortFor(view) {
        try {
            const [sort, dir] = String(this.storage?.getItem(`umm.indexSort.${view}`) || '').split(':');
            if (firstDir(sort)) return { sort, dir: dir === 'asc' || dir === 'desc' ? dir : firstDir(sort) };
        } catch (_) { /* ephemeral */ }
        // Most tracks first, so a grid opens on what the collection holds most of (not on "!!!" and "$-Crew"); albums by newest.
        return { sort: view === 'albums' ? 'recent' : 'tracks', dir: 'desc' };
    }

    async render(route) {
        const app = this.app, view = route.view;
        const generation = ++this._generation;
        this.teardown(false);
        const title = document.getElementById('viewTitle');
        const area = document.getElementById('contentArea');
        // The title is the section; the tabs say which tab.
        if (title) title.textContent = 'Collection';
        const [all, favs, linkRows] = await Promise.all([
            app._allTracks(),
            route.fav ? Promise.resolve(app.integrationManager?.database?.listMarks?.(route.fav)).catch(() => []) : null,
            route.links ? Promise.resolve(app.integrationManager?.database?.getAllEntityLinks?.()).catch(() => null) : null,
        ]);
        if (generation !== this._generation) return;
        // Another tab starts with nothing selected; the same tab (back from a page or the map) keeps it.
        if (this.view !== view) { this.selected = new Set(); this.anchor = null; }
        // Stashed tracks are out of Collection, but under the pinned Stashed filter.
        const stashedOnly = !!app._stashedOnly?.(), choice = newChoice();
        if (this._base?.all !== all || this._base.stashedOnly !== stashedOnly || this._base.choice !== choice) {
            this._base = { all, stashedOnly, choice, tracks: shownTracks(all, { includeStashed: stashedOnly, choice }) };
        }
        const tracks = this._base.tracks;
        // The Collection filter: only matching tracks build the index. A
        // `saved:` link resolves its rules first, as on Tracks.
        await app._prepareRulesPass?.();
        if (generation !== this._generation) return;
        const engine = app.filterEngine;
        const filtering = !!engine?.hasActiveFilters?.();
        const s = engine?.state || {};
        const filterKey = filtering ? JSON.stringify([serializeFilter(s), s.ids || null, s.rules || null]) : '';
        // The tiles are the shared result (explore/results.js): what Around and In view hold of the
        // tracks that pass, by this kind.
        const passKey = `${filterKey}|${route.fav ? JSON.stringify(favs) : ''}`;
        if (this._pass?.tracks !== tracks || this._pass.key !== passKey) {
            const isFav = route.fav ? favoriteTrackFilter(favs) : null;
            const own = isFav ? tracks.filter((t) => isFav(t)) : tracks;
            this._pass = { tracks, key: passKey, eligible: filtering ? engine.applyFilters(own) : own };
        }
        const eligible = this._pass.eligible;
        const out = app._explored ? await app._explored(view, {
            library: all, eligible, isStale: () => generation !== this._generation, area,
            header: () => app._renderCollectionHeader?.(view, { allTracks: tracks, filtered: tracks, options: {}, unit: 'tracks', subtitle: '' }),
        }) : { result: wholeResult({ kind: kindOfView(view), library: all, eligible }) };
        if (out?.stop || generation !== this._generation) return;
        const { result } = out, around = Boolean(route.focus && result.anchor), inView = Boolean(route.inView);
        const matching = result.tracks;
        this.route = route;
        this.view = view;
        const items = route.within ? buildEntityIndex(withinTracks(matching, route.within, all), view, all) : result.items;
        // links=missing: without a linked Bandcamp page, most tracks first. Unreadable links are an error, never "none missing".
        this.linksError = Boolean(route.links && !Array.isArray(linkRows));
        this.items = route.links ? (this.linksError ? [] : missingBandcamp(items, linkRows)) : items;
        this.favKeys = route.fav && !favs?.length ? new Set() : null;
        this.query = s.search || '';
        this.filtering = filtering || around || inView;
        ({ sort: this.sort, dir: this.dir } = route.links ? { sort: 'tracks', dir: 'desc' } : this._sortFor(view));
        const scopeChip = (route.within
            ? `<a class="link-chip index-scope" href="${esc(buildRoute({ view, fav: route.fav, links: route.links, filter: engine?.state }))}" title="Show all">${esc(route.within.name)} <span aria-hidden="true">✕</span></a>`
            : '') + (route.links
            ? `<a class="link-chip index-scope" href="${esc(buildRoute({ view, within: route.within, fav: route.fav, filter: engine?.state }))}" title="Show all">No Bandcamp link <span aria-hidden="true">✕</span></a>`
            : '');
        area.innerHTML = `<div class="index-view">
            <div class="index-toolbar">
                <span class="index-sort"></span>
                ${scopeChip}
            </div>
            <div class="index-grid" role="list"></div>
            <p class="index-empty" hidden></p>
            <div class="index-sentinel" aria-hidden="true"></div>
        </div>`;
        this.root = area.querySelector('.index-view');
        const scroller = area.closest?.('.main-scroll');
        this.grid = this.root.querySelector('.index-grid');
        this._wire();
        this._paint();
        wireTileSelection(this);
        // A return to the same grid (from the graph, Back) keeps its place; a new filter, sort or search starts at the top.
        const place = [view, route.within?.type || '', route.within?.name || '', passKey, route.focus || '', JSON.stringify([route.layers, route.limits]), route.inView || '', this.sort, this.dir, this.query].join('|');
        const top = this._place?.key === place ? this._place.top : 0;
        this._place = { key: place, top };
        if (scroller) {
            while (top && this.drawn < this.shown.length && scroller.scrollHeight - scroller.clientHeight < top) this._more();
            scroller.scrollTop = top;
            const onScroll = () => { if (this._place && !scroller.hidden && !scroller.style.position && this.root?.isConnected) this._place.top = scroller.scrollTop; };
            scroller.addEventListener('scroll', onScroll, { passive: true });
            this._unscroll = () => scroller.removeEventListener('scroll', onScroll);
        }
        this._fromMap(route, matching, scroller);
        // The header (subtitle, tab controls, band, line) is the same on all six views.
        // It counts the tiles, which a scope chip narrows further; links that could not be read count nothing.
        const counted = this.linksError ? { subtitle: '' } : { result: { ...result, counts: { ...result.counts, primary: this.shown.length } } };
        app._renderCollectionHeader?.(view, { allTracks: tracks, filtered: matching, options: engine?.getNarrowedOptions?.(tracks) || {}, unit: 'tracks', ...counted });
    }

    /**
     * Just switched from the map (`v`): the tile its selection (the centre, `focus`) gives is
     * selected and in view, and takes keyboard focus when the map had it (graph-mirror.js). A look
     * leaves the table as it is.
     */
    _fromMap(route, tracks, scroller) {
        const app = this.app, mirror = app._mirrorSwitch;
        app._mirrorSwitch = null;
        if (!mirror || !route.focus) return;
        const has = mapHas(app);
        const idx = firstTileFor(this.shown, route.focus, { view: this.view, tracks, has });
        if (idx < 0) return;
        const item = this.shown[idx];
        if (mirror.select) {
            this.select(new Set([item.key]), item.key);
            // The map's own selection made it: back on the map, that selection stays.
            app._mirrorPick = itemNodeId(item, has);
        }
        while (this.drawn <= idx && this.drawn < this.shown.length) this._more();
        const tile = [...this.grid.querySelectorAll('.entity-tile[data-key]')].find((t) => t.dataset.key === item.key);
        if (!tile) return;
        const box = scroller?.getBoundingClientRect?.(), b = tile.getBoundingClientRect();
        if (box && (b.top < box.top || b.bottom > box.bottom)) tile.scrollIntoView({ block: 'center' });
        if (mirror.focus) tile.focus({ preventScroll: true });
    }

    /** Re-run filter and sort, then draw the first chunk. */
    _paint() {
        this.shown = queryIndex(this.items, { first: this.query, sort: this.sort, dir: this.dir, favKeys: this.favKeys });
        const n = this.shown.length;
        // Use metadata, so late image loads cannot shift rows.
        this.grid.classList.toggle('is-compact', this.shown.filter(item => item.covers?.length).length < n / 2);
        this.drawn = 0;
        this.pictures?.stop();
        this.pictures = new EntityPictures({ db: this.app.integrationManager?.database });
        this.grid.innerHTML = '';
        this.grid.dataset.selecting = this.selected.size > 1 ? '1' : '';
        const empty = this.root.querySelector('.index-empty');
        const msg = this.linksError ? 'Links could not be read.'
            : this.favKeys && !this.favKeys.size ? 'No favorites yet.'
            : !this.shown.length ? (this.items.length || this.filtering ? 'No matches.' : this.route.links ? 'Every one has a Bandcamp link.' : 'Nothing here yet.') : '';
        empty.textContent = msg;
        empty.hidden = !msg;
        this._more();
        this._disconnect?.();
        this._disconnect = this.observe(this.root.querySelector('.index-sentinel'), () => this._more());
    }

    /** Draw the next chunk of tiles. */
    _more() {
        if (!this.shown || this.drawn >= this.shown.length) return;
        const next = this.shown.slice(this.drawn, this.drawn + INDEX_CHUNK);
        this.drawn += next.length;
        const selectable = true;
        this.grid.insertAdjacentHTML('beforeend', next.map((it) => entityTileHtml(it, { selectable, selected: this.selected.has(it.key) })).join(''));
        this.pictures.watch(this.grid);
    }

    _wire() {
        mountSortMenu(this.root.querySelector('.index-sort'), {
            items: INDEX_SORTS, value: this.sort, dir: this.dir,
            onPick: (sort, dir) => {
                this.sort = sort;
                this.dir = dir;
                try { this.storage?.setItem(`umm.indexSort.${this.view}`, dir === firstDir(sort) ? sort : `${sort}:${dir}`); } catch (_) { /* ephemeral */ }
                this._place = null; // a new sort starts at the top
                this._paint();
            },
        });
    }

    teardown(bump = true) {
        if (bump) this._generation++;
        this._disconnect?.();
        this._disconnect = null;
        this.pictures?.stop();
        this._unscroll?.();
        this._unscroll = null;
    }
}
