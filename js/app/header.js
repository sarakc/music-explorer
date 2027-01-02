// The header over a Collection view: its controls, the Filter band and its pills, the filter
// line, the rules builder and the Grid | Graph switch. Mixed into the app by app.js (mixin.js).
// The markup comes from collection-header.js; this is the wiring. Clicks are delegated from
// #sectionTabs, #filterBand and #filterLine, bound once in setupEventListeners.
import { canMapGig } from '../playlists-view.js';
import AtlasView from '../graph/atlas-view.js';
import { listGigs } from '../gigs.js';
import { openFilterBuilder } from '../filter-builder.js';
import { describeRules, encodeRules, liftFlatState } from '../filter-rules.js';
import { patchHtml } from '../sections.js';
import { COLLECTION_VIEWS, activeConditionCount, bandHtml, bandRows, controlsHtml, placeControlsHtml, placeLineHtml, filterLineModel, aroundTokenHtml, inViewTokenHtml, bpmInputRange, rangeLeft, savedChips, countText, visibleControls, yearInputRange } from '../collection-header.js';
import { createBandPopovers } from '../band-popovers.js';
import { bandAnchor, createFloatingBand } from '../floating-band.js';
import { hasHeader, headerProfile, routeCarries } from '../header-profiles.js';
import { GRAPH_TAB, hasGraph, kindOfView, viewSwitchHtml } from '../graph-tabs.js';
import { readSnapshot, takeSnapshot } from '../explore/snapshot.js';
import { ClearedSelection } from '../graph/cleared-selection.js';
import { AtlasData } from '../graph/atlas-data.js';
import { glyphSvg, itemColour } from '../kind-glyph.js';
import { isObjectPage, pageMapRoute, showPageAs } from '../object-page.js';
import { VIEWER } from '../viewer-profile.js';
import { PHONE } from '../phone.js';
import { createFilterSheet } from '../filter-sheet.js';
import { frameBack, graphFromTable, rowNodeIds } from '../graph-mirror.js';
import { mapHas, tileSelection } from '../index-select.js';

// The band's built-in filters, after the saved ones' pinned slot.
export const PINNED_FILTERS = Object.freeze([
    { id: 'pinned:stashed', name: 'Stashed', pinned: true },
]);

// The band control a filter-line pill focuses; facets use `[data-filter-cat]`.
// Discrete years (`years`, an older link's) are edited in the Year range's inputs.
export const PILL_FOCUS = { bpm: '[data-bpm-min]', yearRange: '[data-year-min]', years: '[data-year-min]', camelot: '[data-camelot]', dateAdded: '[data-added-btn]', rules: '[data-edit-rules]', fav: '[data-fav-only]' };

/** What each kind's results are counted as. The result says its kind: a map's pick can differ from the address's tab. */
const KIND_UNITS = { track: 'tracks', artist: 'artists', album: 'albums', label: 'labels', tag: 'tags' };

export class HeaderPart {
    /** Subtitle, tab controls, band and line for a view with a header profile
     *  (header-profiles.js). The view has one count, of what it shows: `result`'s, in its kind; on the line
     *  while the line has conditions, else the subtitle's. `subtitle` replaces it ('' while nothing is counted yet);
     *  `count` is the tracks, for a view that lists no rows (a graph); `before` and
     *  `after` are the view's own controls, either side of Filter. */
    _renderCollectionHeader(view, { allTracks = [], filtered = [], count = null, bandCount = null, options = {}, unit = 'tracks', subtitle: subtitleOverride = null, before = '', after = '', result = null, notes = [] } = {}) {
        this._headerArgs = { view, allTracks, filtered, count, bandCount, options, unit, subtitle: subtitleOverride, before, after, result, notes };
        const profile = headerProfile(view, { viewer: VIEWER }) || {};
        const state = this.filterEngine.state;
        const esc = (s) => this.escapeHtml(s);
        const extra = this._filterLineExtras(view);
        const around = this._aroundPill(view);
        const inView = this._inViewPill(view, result);
        if (around && result?.anchor && !result.anchor.counted) around.context = true;
        const favOnly = this._favOnly();
        const scoped = this.filterEngine.hasActiveFilters() || extra.length > 0 || Boolean(around) || Boolean(inView);

        // Playlists and Charts have none; an object page's is drawn in _renderTabStrip.
        const viewSwitch = !this._placeCard && hasGraph(view) && this._route?.view === view ? viewSwitchHtml(Boolean(this._route.graph)) : '';
        // The Around pill is the map's, not one of Filter's conditions; Favorites counts as one.
        const filterCount = activeConditionCount(state) + extra.length + (profile.star && favOnly ? 1 : 0);
        this._favShape = this._favMenuShape();
        const fav = profile.star ? { on: favOnly, label: this._favLabel(), menu: this._favShape.menu } : null;
        const filter = { filterCount, bandOpen: this._bandOpen };
        // On the Mac Filter is the place card's (place-card.js); the middle of the bar keeps the rest.
        const placed = Boolean(this._placeCard);
        this._header = { view, controls: controlsHtml({ ...filter, before, after, viewSwitch, place: !placed }), place: placed ? placeControlsHtml(filter) : '' };
        this._renderTabStrip(view);
        if (PHONE) this._syncFilterButtons({ count: filterCount, open: this._bandOpen });

        // A saved filter that drifted is still the line's name, marked modified.
        const crateId = this._activeCrateId || this._modifiedCrate?.id || null;
        const modified = !this._activeCrateId && !!this._modifiedCrate;
        const crateName = (this._crates || []).find((c) => c.id === crateId)?.name || this._modifiedCrate?.name || '';

        const band = document.getElementById('filterBand');
        if (band) {
            const focused = band.contains(document.activeElement) ? document.activeElement : null;
            const focusSel = focused && ['data-filter-cat', 'data-bpm-min', 'data-bpm-max', 'data-year-min', 'data-year-max', 'data-camelot', 'data-added-btn', 'data-band-more']
                .filter((a) => focused.hasAttribute(a)).map((a) => `[${a}${focused.getAttribute(a) ? `="${focused.getAttribute(a)}"` : ''}]`)[0];
            band.hidden = !this._bandOpen;
            if (!this._bandOpen) { this._rangeDrafts = {}; this._filterSession = null; }
            // The saved-filter menu belongs to a chip; it goes when the chips do.
            this._closeCrateMenu?.();
            // An open picker's facet keeps its button until the picker closes (onPickerClose repaints).
            const keep = this._bandPops?.openCat || null;
            const shown = visibleControls().filter((c) => !profile.hiddenControls?.includes(c));
            const plain = bandRows(shown, state);
            this._bandKept = keep && ![...plain.main, ...(this._bandMore ? plain.rest : [])].includes(keep) ? keep : null;
            band.innerHTML = !this._bandOpen ? '' : bandHtml({
                saved: profile.saved !== false,
                rules: profile.rules !== false,
                chips: savedChips([...(this._crates || []), ...(profile.pinned ? PINNED_FILTERS : [])], { activeCrateId: crateId, modified }),
                hasFilter: this.filterEngine.hasActiveFilters(),
                controls: shown,
                keep,
                options,
                state,
                matchMode: state.matchMode === 'any' ? 'any' : 'all',
                rulesMode: !!state.rules || !!state.invalidFilter,
                rulesSummary: this._rulesSummary(),
                more: this._bandMore,
                drafts: this._rangeDrafts || {},
                count: bandCount ?? (subtitleOverride === null ? count ?? filtered.length : null),
                unit,
                fav,
                escapeHtml: esc,
            });
            // A facet button that left the row (its picker closed) hands focus to More.
            if (focusSel) (band.querySelector(focusSel) || (focused.matches('.facet-btn') ? band.querySelector('[data-band-more]') : null))?.focus();
        }

        const shown = subtitleOverride === null || result ? result?.counts?.primary ?? count ?? (scoped ? filtered : allTracks).length : null;
        const shownUnit = KIND_UNITS[result?.kind] || unit;
        const line = document.getElementById('filterLine');
        let lineCounts = false;
        if (line) {
            const swatches = this._atlasView?._active ? this._atlasView.swatches() : null;
            // Around and In view lead as tokens; the last facets fold before the line would wrap over the map.
            const tokens = (around ? aroundTokenHtml(around, { escapeHtml: esc, glyph: this._nodeGlyph(around.id) }) : '') + inViewTokenHtml(inView, { escapeHtml: esc });
            const max = Math.max(1, (PHONE ? 3 : 6) - (around ? 1 : 0) - (inView ? 1 : 0));
            // ☆ leads the conditions, so a narrow line never folds it away.
            const lead = profile.star && favOnly ? [{ cat: 'fav', value: 'fav', label: `${this._favLabel()} Favorites` }] : [];
            const none = scoped && result?.counts?.primary === 0;
            const html = placeLineHtml(filterLineModel(state, { crateName, modified, lead, extra, swatches, max }), {
                escapeHtml: esc, tokens, trail: this._trailHtml?.() || '',
                count: shown, unit: shownUnit,
                way: none ? this._wayFrom(location.hash) : null, notes,
            });
            lineCounts = html.includes('class="line-count"');
            for (const el of [line, document.getElementById('atlasLine')]) if (el) { patchHtml(el, html); el.hidden = !html; }
        }

        const own = subtitleOverride ?? (lineCounts ? '' : countText(shown, shownUnit));
        const words = [own, favOnly ? this._favLabel() : ''].filter(Boolean).join(' · ');
        const subtitle = document.getElementById('viewSubtitle');
        if (subtitle) subtitle.textContent = words;
        if (PHONE) for (const el of document.querySelectorAll('[data-bar-count]')) el.textContent = words;

        // Placed once the filter line is painted.
        if (band) {
            // Over a map the band floats under Filter (floating-band.js); the table keeps it in the flow.
            const chip = bandAnchor(document, { phone: PHONE });
            this._floatingBand ||= createFloatingBand({ doc: document, onClose: () => this._toggleBand(false) });
            this._floatingBand.sync({ band, chip, open: this._bandOpen });
            // On a phone the band is a sheet's content while Filter is open.
            if (PHONE) (this._filterSheet ||= createFilterSheet({ sheets: this.sheets, onClose: () => this._toggleBand(false) })).sync({ band, open: this._bandOpen });
            this._bandPops?.refresh(band);
        }
        this.gigPanel?.refreshFoot();
    }

    /** With nothing left, the narrowest way back from `place` (an address), once it has been worked out. */
    _wayFrom(place) {
        if (this._way?.place === place) return this._way.way;
        this._way = { place, way: null };
        const at = this._way;
        this.wayBack().then((way) => { at.way = way; if (this._way === at && way) this._repaintCollectionHeader(); }).catch((err) => console.warn('way back unavailable', err));
        return null;
    }

    /** Rules mode's one-line summary in the band. */
    _rulesSummary() {
        const state = this.filterEngine.state;
        if (state.invalidFilter) return 'This filter link could not be read.';
        if (!state.rules) return '';
        const skipped = this.filterEngine.lastSkipped?.length || 0;
        const tooBig = encodeRules(state.rules) === null && !state.crateId;
        return [
            describeRules(state.rules),
            skipped ? `${skipped} rule${skipped === 1 ? '' : 's'} waiting for data` : '',
            tooBig ? 'too large for a link — save the filter' : '',
        ].filter(Boolean).join(' · ');
    }

    /**
     * The subgraph's pill, "Around <name>", while the address of a view with a map has `focus`: on
     * the map and in the table. It is not one of Filter's conditions.
     */
    _aroundPill(view = this.currentView) {
        const r = this._route;
        if (!r?.focus || r.view !== view || !hasGraph(view)) return null;
        if (this._atlasView?.missingFocus === r.focus) return null;
        return { id: r.focus, name: this._nodeName(r.focus) };
    }

    /** In view's pill while the address has one: how many of it the result holds, or that this tab doesn't have it. */
    _inViewPill(view = this.currentView, result = null) {
        const r = this._route;
        if (!r?.inView || r.view !== view || !hasGraph(view)) return null;
        const kept = readSnapshot(r.inView);
        return kept ? { count: result?.counts.primary ?? kept.size } : { count: null };
    }

    /** List in view: the primary results drawn in the clear part of the map now, frozen as this table's list. */
    _listInView() {
        const map = this._atlasView, r = this._route, ids = map?.inView() || [];
        if (!ids.length || !hasGraph(r?.view)) return undefined;
        const kind = map.picked() || kindOfView(r.view);
        const ref = takeSnapshot({ kind, ids, camera: map.framed?.() || null, anchor: r.focus || null });
        const { graph: _g, look: _l, ...rest } = r;
        return this.navigate({ ...rest, view: GRAPH_TAB[kind], graph: false, inView: ref });
    }

    /** × on In view: everything that matches again, on the table or the map. */
    _leaveInView() {
        const { inView: _i, ...rest } = this._route;
        return this.navigate(rest);
    }

    /** A press on In view's name: the map, framed as it was when it was taken. */
    _showInView() {
        const camera = readSnapshot(this._route?.inView)?.camera;
        if (!this._route?.graph) { this._frameNext = camera; return this._setGraphView(true); }
        if (camera) this._atlasView?.frameTo?.(camera);
        return undefined;
    }

    /** A node's shape in its map colour (kind-glyph.js), for the place card's token; nothing for an id with no kind. */
    _nodeGlyph(id) {
        const type = String(id).split(':')[0];
        if (!['artist', 'album', 'label', 'tag', 'track'].includes(type)) return '';
        const atlas = this._atlasView?.atlas || new AtlasData().atlas;
        return glyphSvg(type, { fill: itemColour(atlas, id)?.fill || null });
    }

    /** A node's name: the map's centre or look, the map's node, the track's title, else its id's own words. */
    _nodeName(id) {
        const map = this._atlasView;
        if (map?.focus?.id === id && map.focus.name) return map.focus.name;
        if (map?.peek?.id === id && map.peek.name) return map.peek.name;
        const centre = this._aroundScope?.centre(id)?.name; // a table opened by its link has no map
        if (centre) return centre;
        const node = (map?.atlas || new AtlasData().atlas)?.byId.get(id);
        if (node?.name) return node.name;
        // Not in the library: as it was clicked, or as Discover draws it.
        const outside = map?.layer?.clicked?.id === id ? map.layer.clicked : map?.layer?.find?.(id);
        if (outside?.name) return outside.name;
        if (String(id).startsWith('track:')) { const t = (this._tracksCache || []).find((x) => `track:${x.id}` === id); if (t?.title) return t.title; }
        return String(id).replace(/^[a-z]+:~?/, '');
    }

    /** × on the pill: the subgraph is left, in either view; ⌘Z and Back bring it back. */
    _leaveAround() {
        const map = this._atlasView;
        if (map?._active && !map.discover) return map.cleared.clear();
        // The table: the same step as the map's (cleared-selection.js), its route without `focus`.
        this._tableCleared ||= new ClearedSelection({
            app: this,
            get route() { return this.app._route; },
            get _active() { return Boolean(hasGraph(this.app._route?.view) && !this.app._route.graph); },
            _go(patch, opts) { const { focus: _f, look: _l, ...rest } = this.app._route; return this.app.navigate({ ...rest, ...patch }, opts); },
        });
        return this._tableCleared.clear();
    }

    /** A press on the pill's name: the subgraph on the map (from the table, Map; on the map, framed). */
    _showAround() {
        const map = this._atlasView;
        if (map?._active && !map.discover) { map._follow?.(); return undefined; }
        return this._setGraphView(true);
    }

    /** A look (atlas-peek.js), made from off the map or kept for it: the map draws it, the table marks its rows. */
    _lookAt(node) {
        if (!node && !this._atlasView) return;
        (this._atlasView ||= new AtlasView({ app: this })).setLook(node);
    }

    /** Repaint the header from the last render's data (band toggle, crate list). */
    _repaintCollectionHeader() {
        const args = this._headerArgs, map = this._atlasView;
        // On the map what is round the centre is counted as it is read.
        if (args?.result && map?._active && !map.discover) Object.assign(args, map.counted());
        if (args && hasHeader(this.currentView)) this._renderCollectionHeader(args.view, args);
    }

    /** Views without the header: no band, no line, no tab controls. */
    _hideCollectionHeader() {
        this._closeCrateMenu?.();
        this._headerArgs = null;
        this._header = null;
        this._bandOpen = false;
        this._bandPops?.close();
        this._floatingBand?.stop();
        this._filterSheet?.stop();
        this.gigPanel?.refreshFoot();
        for (const id of ['filterBand', 'filterLine']) {
            const el = document.getElementById(id);
            if (el) { el.hidden = true; el.innerHTML = ''; }
        }
    }

    /** Open or close the band. Closing it (Filter, Esc, a press outside it over a map) keeps what
     *  was typed in the BPM or Year pair it had focus in. */
    _toggleBand(open = !this._bandOpen) {
        const band = document.getElementById('filterBand');
        const active = document.activeElement;
        const pending = !open && this._bandOpen && band?.contains(active) ? this._bandRangeChange(rangeLeft(active, null), band) : null;
        this._bandOpen = !!open;
        this._repaintCollectionHeader();
        if (pending) this._applyFilterChange(pending);
    }

    /** The band's facet pickers and Added presets (band-popovers.js), made on first use. */
    _bandPopovers() {
        return (this._bandPops ||= createBandPopovers({
            doc: document,
            engine: this.filterEngine,
            apply: (fn) => this._applyFilterChange(fn),
            current: () => ({ options: this._headerArgs?.options || {}, state: this.filterEngine.state }),
            onMore: () => { this._bandMore = !this._bandMore; this._repaintCollectionHeader(); },
            // A facet kept in the row only while its picker was open leaves it now.
            onPickerClose: (cat) => { if (cat && cat === this._bandKept) queueMicrotask(() => this._repaintCollectionHeader()); },
            swatches: () => (this._atlasView?._active ? this._atlasView.swatches() : null),
        }));
    }

    /** Reload the current header view in place (no route change). */
    _reloadHeaderView() {
        const view = this.currentView;
        // A graph relights in place, Tracks' and Discover's included: the map stays.
        if (this._atlasView?._active) return this._atlasView.applyRoute(this._route);
        if (view === 'collection') return this.loadCollectionView();
        if (view === 'gigs') return this._playlistsView?.refresh();
        if (COLLECTION_VIEWS.includes(view)) return this.loadIndexView(view);
        return this.loadView(view);
    }

    /** A filter change from the band or line: apply it and reload. Other
     *  conditions (health, sound issues) stay; each pill's × removes its own. */
    _applyFilterChange(fn) {
        fn();
        return this._bandOpen && routeCarries(this._route, 'routeFilter') ? this._sessionRoute() : this.loadView(this.currentView);
    }

    /** While Filter is open its first change is a step; the ones after it are that same step, changed. */
    _sessionRoute(patch = {}) {
        const here = this._places.current?.()?.id ?? null;
        if (here != null && this._filterSession === here) return this._syncRoute(patch, { replace: true }).then(() => this._reloadHeaderView());
        const out = this._syncRoute(patch);
        this._filterSession = this._places.current?.()?.id ?? null;
        return out;
    }

    /** Table | Map on a Collection tab (`v`): the same tab, ☆, filter and subgraph, in the other view; the look stays. */
    _setGraphView(graph = !this._route?.graph) {
        const route = this._route;
        if (canMapGig(route)) return this.navigate({ ...route, graph });
        if (!route || !hasGraph(route.view) || Boolean(route.graph) === graph) return false;
        const { graph: _g, look: _l, ...rest } = route;
        if (!graph) {
            // The table selects the selection's first row and marks the rest; keyboard focus on
            // the map goes to it (graph-mirror.js).
            this._mirrorSwitch = { focus: Boolean(document.activeElement?.closest?.('#atlasHost')), select: true };
            const view = GRAPH_TAB[this._atlasView?.picked?.()] || rest.view;
            return this.navigate({ ...rest, view, graph: false });
        }
        // From a table: several selected rows light their nodes, with no subgraph; one selected row
        // is the map's selection; the focused row alone is a look at its node. Tracks' rows are
        // their tracks; Artists', Albums', Labels' and Tags' tiles their own nodes (index-select.js).
        const map = (this._atlasView ||= new AtlasView({ app: this }));
        let pick, row, lit;
        if (route.view === 'collection') {
            row = document.activeElement?.closest?.('tr.library-table-row')?.dataset.trackId ?? null;
            pick = graphFromTable({ selected: this._selectedTrackIds, focusedId: row });
            lit = pick.rows ? rowNodeIds(pick.rows, this._tracksCache || []) : null;
        } else {
            const tiles = this._indexView?.view === route.view ? tileSelection(this._indexView, { has: mapHas(this) }) : { selected: [], focused: null };
            row = tiles.focused;
            pick = graphFromTable({ selected: tiles.selected, focusedId: row, nodeOf: (id) => id });
            lit = pick.rows ? new Set(pick.rows) : null;
        }
        map.setRows(lit);
        if (pick.rows) return this.navigate({ ...rest, focus: undefined, graph: true });
        if (pick.look) this._lookAt({ id: pick.look });
        // A row the map's selection picked (its first) leaves that selection as it was.
        if (pick.focus && pick.focus === this._mirrorPick) pick.focus = null;
        this._mirrorPick = null;
        // A new selection from the table ends the look: the map shows that selection alone.
        if (pick.focus) this._lookAt(null);
        const focus = pick.focus || rest.focus;
        this._keyFocusNext = row != null ? pick.focus || pick.look : null;
        this._frameNext ||= frameBack(this._mapFrame, { focus, alive: map._suspended });
        return this.navigate({ ...rest, ...(focus ? { focus } : {}), graph: true });
    }

    _viewKey() {
        const route = this._route;
        if (route?.view === 'favorites') { this._showFavorites(true); return true; }
        if (canMapGig(route) || hasGraph(route?.view)) return this._setGraphView() !== false;
        const page = pageMapRoute(route);
        if (page) this.navigate(page);
        return Boolean(page);
    }

    _onTabControlsClick(e) {
        const sw = e.target.closest('[data-view-switch]');
        if (sw) {
            const to = sw.dataset.viewSwitch;
            if (this._route?.view === 'favorites') this._showFavorites(to === 'graph');
            else if (isObjectPage(this._route?.view)) showPageAs(this, this._route, to === 'graph');
            else this._showAs(to);
            return true;
        }
        if (e.target.closest('[data-filter-toggle]')) { this._toggleBand(); return true; }
        return false;
    }

    async _onBandClick(e) {
        if (this._bandPopovers().handleClick(e)) return;
        const favBtn = e.target.closest('[data-fav-only]');
        if (favBtn) {
            if (this._favMenuShape().menu) this._openFavMenu(favBtn);
            else this._setFav(this._favOnly() ? undefined : this._favDefault());
            return;
        }
        const chip = e.target.closest('[data-crate-id]');
        if (chip) {
            const id = chip.dataset.crateId;
            this._bandOpen = false;
            if (id.startsWith('pinned:')) await this._loadPinnedFilter(id.slice('pinned:'.length));
            else await this._loadCrate(id);
            return;
        }
        // A phone's Filter is a sheet: what opens a dialog closes the sheet first.
        if (PHONE && this._bandOpen && e.target.closest('[data-save-crate], [data-edit-rules], [data-clear-rules]')) this._toggleBand(false);
        if (e.target.closest('[data-save-crate]')) { this._onSaveCrate(); return; }
        if (e.target.closest('[data-update-crate]')) {
            const id = this._activeCrateId || this._modifiedCrate?.id;
            if (id) await this._updateCrate(id);
            return;
        }
        if (e.target.closest('[data-edit-rules]')) { this._openRulesBuilder(); return; }
        if (e.target.closest('[data-clear-rules]')) {
            const rules = this.filterEngine.state.rules;
            if (rules && !(await this._openGigConfirmModal({ title: 'Discard rules?', confirmLabel: 'Discard' }))) return;
            this._applyFilterChange(() => this.filterEngine.clearCategory('rules'));
        }
    }

    _onBandChange(e) {
        const t = e.target;
        if (t.matches('[data-camelot]')) {
            this._applyFilterChange(() => this.filterEngine.setCamelotCompatible(t.checked));
        }
    }

    /** What the band's BPM or Year pair (`range`) holds, as a filter change read now; null when it
     *  is the filter already or can't be read. An empty end is open; both empty clears. */
    _bandRangeChange(range, band) {
        const engine = this.filterEngine;
        if (range === 'bpm') {
            const text = { min: band.querySelector('[data-bpm-min]')?.value, max: band.querySelector('[data-bpm-max]')?.value };
            const { range: next, error } = bpmInputRange(text.min, text.max);
            if (this._draftRange('bpm', error ? { ...text, error } : null)) return null;
            const min = next?.min ?? null, max = next?.max ?? null, cur = engine.state.bpmRange;
            if ((cur?.min ?? null) === min && (cur?.max ?? null) === max) return null;
            return () => engine.setBpmRange(min, max);
        }
        if (range === 'year') {
            const text = { min: band.querySelector('[data-year-min]')?.value, max: band.querySelector('[data-year-max]')?.value };
            const next = yearInputRange(text.min, text.max);
            if (this._draftRange('year', next === undefined ? { ...text, error: 'Year has four digits' } : null)) return null;
            const cur = engine.state.yearRange;
            if ((cur?.min ?? null) === (next?.min ?? null) && (cur?.max ?? null) === (next?.max ?? null)) return null;
            return () => engine.setYearRange(next?.min ?? null, next?.max ?? null);
        }
        return null;
    }

    /** Keep `draft` ({ min, max, error }) in its fields with its reason, or let one go. True while there is one. */
    _draftRange(range, draft) {
        const had = this._rangeDrafts?.[range];
        this._rangeDrafts = { ...this._rangeDrafts, [range]: draft };
        // A range now readable repaints with its change, or here when it says what the filter already does.
        if (this._bandOpen && (draft ? had?.error !== draft.error || had.min !== draft.min || had.max !== draft.max : had)) queueMicrotask(() => this._repaintCollectionHeader());
        return Boolean(draft);
    }

    /** Esc in a range that can't be read: its fields go back to the filter's. False when there is nothing to drop. */
    _dropRangeDraft(target, band) {
        const range = rangeLeft(target, null);
        if (!range || !this._rangeDrafts?.[range]) return false;
        this._rangeDrafts = { ...this._rangeDrafts, [range]: null };
        this._repaintCollectionHeader();
        band.querySelector(`[data-${range}-min]`)?.focus();
        return true;
    }

    /** Enter in the BPM or Year pair commits it. */
    _commitBandRange(range, band) {
        const change = this._bandRangeChange(range, band);
        if (change) this._applyFilterChange(change);
    }

    /** Focus left the BPM or Year pair: commit what it holds. When a press moved it (another band
     *  control), after that press's click, so the repaint does not swallow the click. */
    _leaveBandRange(range, band) {
        const change = this._bandRangeChange(range, band);
        if (!change) return;
        // The app makes `_afterPress` with the band's listeners, before any press.
        (this._afterPress || ((fn) => fn()))(() => this._applyFilterChange(change));
    }

    _onFilterLineClick(e) {
        if (this._onTrailClick?.(e)) return;
        if (e.target.closest('[data-clear-filters]')) { this._clearAllFilters(); return; }
        const unknown = e.target.closest('[data-unknown]');
        if (unknown) { this._setUnknown(Boolean(unknown.dataset.unknown)); return; }
        if (e.target.closest('[data-way-back]')) { if (this._way?.way) this.takeWayBack(this._way.way); return; }
        if (e.target.closest('[data-only-leave]')) { this.navigate({ view: 'discover', tab: 'new' }, { replace: true }); return; }
        if (e.target.closest('[data-only-show]')) { this._showOnly(); return; }
        if (e.target.closest('[data-around-leave]')) { this._leaveAround(); return; }
        if (e.target.closest('[data-around-show]')) { this._showAround(); return; }
        if (e.target.closest('[data-inview-leave]')) { this._leaveInView(); return; }
        if (e.target.closest('[data-inview-show]')) { this._showInView(); return; }
        if (e.target.closest('[data-pill-more]')) { this._toggleBand(true); return; }
        const pill = e.target.closest('[data-pill-cat]');
        if (!pill) return;
        const { pillCat: cat, pillValue: value } = pill.dataset;
        if (e.target.closest('.x')) { this._removeLineCondition(cat, value); return; }
        this._toggleBand(true);
        if (cat === 'search') { this._toggleBand(false); this.goList?.focus(); return; }
        const sel = PILL_FOCUS[cat] || `[data-filter-cat="${cat}"]`;
        const control = document.getElementById('filterBand')?.querySelector(sel);
        // A facet's pill opens its picker; a range's focuses its input.
        if (control?.matches?.('.facet-btn')) this._bandPopovers().handleClick({ target: control });
        else control?.focus();
    }

    async _removeLineCondition(cat, value) {
        const engine = this.filterEngine;
        if (cat === 'fav') return this._setFav(undefined);
        if (cat === 'health') { this._healthFilter = null; return this.loadView(this.currentView); }
        if (cat === 'match') {
            engine.setMatchMode('all');
            await this._saveMatchMode('all');
            return this.loadView(this.currentView);
        }
        if (cat === 'rules') {
            if (engine.state.rules && !(await this._openGigConfirmModal({ title: 'Discard rules?', confirmLabel: 'Discard' }))) return;
            return this._applyFilterChange(() => engine.clearCategory('rules'));
        }
        return this._applyFilterChange(() => {
            if (cat === 'search') engine.setSearch('');
            else if (cat === 'bpm') engine.setBpmRange(null, null);
            else if (cat === 'yearRange') engine.setYearRange(null, null);
            else if (cat === 'camelot') engine.setCamelotCompatible(false);
            else if (cat === 'dateAdded') engine.setDateAddedRange(null);
            else if (cat === 'ids') engine.clearCategory(cat);
            else engine.toggleFilter(cat, value);
        });
    }

    async _openRulesBuilder() {
        const state = this.filterEngine.state;
        const all = await this._allTracks();
        const db = this.integrationManager?.database;
        const gigs = db ? await listGigs(db).catch(() => []) : [];
        openFilterBuilder({
            app: this, rules: state.rules || liftFlatState(state), options: this.filterEngine.getFilterOptions(all || []), gigs,
            onApply: (rules) => {
                this._healthFilter = null;
                this.filterEngine.setRules(rules);
                // Same view, same scope (an index's `within`, an open playlist), new filter.
                this._syncRoute();
            },
        });
    }
}
