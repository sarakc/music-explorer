// Opening a view: loadView and each view's loader, the section nav and its tab strip, and
// what a view leaves behind when another opens. Mixed into the app by app.js (mixin.js).
import { renderPlaylistsWorkspace } from '../playlists-workspace.js';
import AtlasView from '../graph/atlas-view.js';
import ChartsView from '../charts-view.js';
import IndexView from '../index-view.js';
import ShortlistView from '../shortlist.js';
import { ToolListView } from '../tool-list.js';
import { IdentityListView } from '../identity-tool.js';
import { TOOLS_TITLE, isToolListView, mountToolsApply } from '../tools-nav.js';
import DiscoverNewView from '../discover-new.js';
import FavoritesPage from '../favorites-page.js';
import DiscoverTableView from '../discover-table.js';
import GigView from '../gig-view.js';
import { VIEW_TABS, buildRoute, parseRoute, serializeFilter } from '../router.js';
import PlaylistsView, { canMapGig } from '../playlists-view.js';
import { addToPlaylist } from '../add-to-playlist.js';
import { SECTIONS, patchHtml, renderSectionTabs, sectionOf } from '../sections.js';
import { scopeFor } from '../collection-header.js';
import { hasHeader, routeCarries } from '../header-profiles.js';
import { readShow, writeShow } from '../graph/atlas-options.js';
import { GRAPH_TAB, hasGraph, MAP_HOME, tabRoute, viewSwitchHtml, withSwitch } from '../graph-tabs.js';
import { readLeft, readDestination, stateAt } from '../left-place.js';
import { isObjectPage } from '../object-page.js';
import { goPlaceNamed, modeOf } from '../mode-switch.js';
import { VIEWER } from '../viewer-profile.js';
import { lackedViews, supports } from '../capabilities.js';
import { toolsEntryView } from '../tools-nav.js';
import { FIRST_RUN_VIEWS, renderFirstRun } from '../first-run.js';
import { PHONE } from '../phone.js';
import { showStage } from '../view-stage.js';
import { onMap } from '../place-card.js';
import { tableOrder } from './table-order.js';
import { DISCOVER_DRILL_STORAGE_KEY } from './chart-drill.js';

export const DISCOVER_VIEWS = ['charts', 'discover'];

export class ViewsPart {
    // ── Navigation ──

    /** Tear down any stateful resources owned by the view we're leaving. */
    _teardownView(prevView) {
        if (!prevView) return;

        this._teardownTableVirtual();
        this._tableScroll = null;
        if (prevView === 'storage') this.storageView?.destroy();
        if (prevView === 'settings') { this._ingestSSE?.close(); this._ingestSSE = null; }
        if (isToolListView(prevView)) this._toolList?.destroy();
        if (prevView === 'favorites') this._favoritesPage?.teardown();
        if (prevView === 'track') this._trackPage?.dispose();
        if (['artists', 'albums', 'labels', 'tags'].includes(prevView)) this._indexView?.teardown();

        if (DISCOVER_VIEWS.includes(prevView)) {
            // Destroy all live Chart.js instances registered in chartRenderer.
            const instances = this.chartRenderer?._instances;
            if (instances) {
                for (const canvasId of Object.keys(instances)) {
                    this.chartRenderer.destroy(canvasId);
                }
            }

            // Clear drill state in-memory and in sessionStorage so return to
            // Discover always starts fresh — user said drill must not persist.
            this._discoverChartDrill = null;
            try { sessionStorage.removeItem(DISCOVER_DRILL_STORAGE_KEY); } catch (_) {}

            // Also clear chart selection state so it doesn't ghost on return.
            this._discoverChartSelection = [];
            try { sessionStorage.removeItem('discover_chart_selection'); } catch (_) {}

            // Dismiss any open context menu and remove its stray listeners.
            if (typeof this._closeDiscoverChartMenu === 'function') this._closeDiscoverChartMenu();

            if (prevView === 'discover') { this._discoverNew?.teardown(); this._shortlistView?.teardown(); this._atlasView?.teardown(); }
            if (prevView === 'charts') this._chartsView?.teardown();

            // BandcampFollowDiff is wired via renderBandcampFollowDiff(bcMount, …).
            // Its listeners are DOM-scoped to bcMount which is removed when
            // contentArea.innerHTML is replaced — no explicit dispose needed.
        }
    }

    async loadView(viewName, { routed = false } = {}) {
        if (!routed) {
            if (viewName === this._route?.view) return this._syncRoute();
            return this.navigate({ view: viewName, id: viewName === 'gigs' ? this._currentGigId || undefined : undefined, filter: this._scopeFilter({ view: viewName }) });
        }
        const isStale = this._routeIsStale || (() => false);
        const prevView = this.currentView;
        if (prevView !== viewName) this._teardownView(prevView);
        this.currentView = viewName;
        // A Collection load still awaiting IndexedDB must not resume on top of
        // the view we're switching to; bump its generation so it bails.
        if (viewName !== 'collection') this._collectionLoadGuard?.begin();
        if (typeof this._closeDiscoverChartMenu === 'function') this._closeDiscoverChartMenu();
        if (typeof this._closeFilesPopover === 'function') this._closeFilesPopover();
        // The header's filter band and line belong to the header views; the search field shows on
        // every view (the viewer's is the map's Search chip), narrowing where the view has a filter.
        if (!hasHeader(viewName)) this._hideCollectionHeader();
        this._syncNav(viewName);
        this.goList?.syncView({ ...this._route, view: viewName });

        const contentArea = document.getElementById('contentArea');
        if (!contentArea) return;
        // A graph draws in its own host (view-stage.js); every other view is the page. The page
        // still holding this view stays until it redraws; "Loading..." only the first time a view is built.
        const onGraph = (viewName === 'discover' && !this._route?.tab) || (hasGraph(viewName) && this._route?.graph);
        // The map's data is asked for now, alongside the tracks (the first-run check below waits for them).
        if (onGraph) { const map = (this._atlasView ||= new AtlasView({ app: this })); if (!map.atlas) map.data.prefetch?.(); }
        if (!onGraph) {
            showStage(false);
            if (contentArea.dataset.view !== viewName) {
                contentArea.innerHTML = this._builtViews.has(viewName) ? '' : '<div class="loading">Loading...</div>';
                // Another page starts at its top; Back and a return put their scroll back once it has drawn (place-state.js).
                const scroller = contentArea.closest('.main-scroll');
                if (scroller) scroller.scrollTop = 0;
            }
        }

        // An empty library: every Collection tab, Grid or Graph, and Charts draw the first-run surface.
        if (!VIEWER && FIRST_RUN_VIEWS.has(viewName) && !(await this._rawTracks().catch(() => [1])).length) {
            if (isStale()) return;
            showStage(false);
            contentArea.dataset.view = viewName;
            renderFirstRun(contentArea, { openImports: () => this.navigate({ view: 'settings', section: 'library' }) });
            return;
        }

        try {
            switch (viewName) {
                case 'collection': await (this._route?.graph ? this.loadAtlasView() : this.loadCollectionView()); break;
                case 'favorites': await this.loadFavoritesPage(); break;
                case 'charts': await this.loadChartsView(); break;
                case 'artists': case 'albums': case 'labels': case 'tags': await (this._route?.graph ? this.loadAtlasView() : this.loadIndexView(viewName)); break;
                case 'discover': await this.loadDiscoverView(); break;
                case 'tagging': case 'fields': case 'formatting': case 'paths': case 'sound-check': await this.loadToolListView(viewName); break;
                case 'identities': await this.loadIdentitiesView(); break;
                case 'rekordbox': await renderPlaylistsWorkspace(contentArea, this); break;
                case 'gigs': await this.loadGigsView(); break; // the playlists screen: every playlist's page
                case 'storage': await this.loadStorageView(); break;
                case 'duplicates': await this.loadDuplicatesView(); break;
                case 'settings': await this.loadSettingsView(this._route); break;
                case 'similarity': await this.loadSimilarityView(); break;
                default: await this.loadCollectionView();
            }
            if (isStale()) return;
            this._builtViews.add(viewName);
            if (!onGraph) contentArea.dataset.view = viewName;
            this.renderCratesSidebar();
        } catch (error) {
            delete contentArea.dataset.view;
            if (isStale()) return;
            console.error(`Error loading ${viewName}:`, error);
            contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(error.message)}</p><button class="btn" id="viewRetryBtn">Retry</button></div>`;
            contentArea.querySelector('#viewRetryBtn')?.addEventListener('click', () => this.loadView(viewName));
        }
    }

    /** Open a section or section tab. The non-routed loadView path builds
     *  the route from the live filter state, so a typed search survives. */
    _goToView(view, tab) {
        if (!view) return;
        if (tab) this.navigate({ view, tab, filter: this._scopeFilter({ view, tab }) });
        // A Collection tab opens in the current mode, ☆ kept.
        else if (hasGraph(view) && view !== this._route?.view) this._openCollection(view);
        else if (sectionOf(view) === 'collection' && view !== this._route?.view) this.navigate({ ...this._tabRoute(view), filter: this._scopeFilter({ view }) });
        else this.loadView(view);
    }

    /** A section's name in the menu or the section row: its first view. Collection opens in the current mode with the
     *  favourites filter it had; Tools on the last tool used. */
    _goSection(id) {
        // Collection opens with the subgraph its last address had.
        if (id === 'favorites') return this._goFavorites();
        if (id === 'collection') return this._openCollection(this._lastCollection?.view || MAP_HOME);
        return this._goToView(id === 'tools' ? toolsEntryView() : SECTIONS[id]?.views[0][0]);
    }

    /**
     * A phone's Collection tab: Collection as it was left (its kind, Table or Map, the subgraph, ☆,
     * the filter, the selection and the scroll), else Artists' map. Pressed on Collection itself, it
     * stays; Charts and Favorites, places of their own, go back.
     */
    _goTab(tab) {
        if (tab === 'gigs') return this._goSection(tab);
        // Between Collection and Discover the place is carried across, as by the Mac's names.
        if (tab === 'discover' || modeOf(this._route) === 'discover') return goPlaceNamed(this, tab);
        const here = this._route?.view;
        if (sectionOf(here) === 'collection' && here !== 'charts' && here !== 'favorites' && !this._route.filterScope) return undefined;
        return this._openCollection(this._lastCollection?.view || MAP_HOME);
    }

    /**
     * Open Collection's `view` in the current mode, ☆ and the filter kept. From a Collection tab the
     * subgraph comes along; from anywhere else the view is as it was last left (left-place.js), or,
     * when another kind was, has that one's subgraph. `more` goes on the route.
     */
    _openCollection(view, more = {}) {
        const filter = this._scopeFilter({ view });
        if (hasGraph(this._route?.view) && !this._route.filterScope) return this.navigate({ ...this._tabRoute(view), ...more, filter });
        const last = this._lastCollection, from = location.hash;
        const out = this.navigate({ ...(last?.view === view ? last : { focus: last?.focus }), view, fav: this._collectionFav(), ...more, filter });
        const state = location.hash === from ? null : stateAt(location.hash);
        // The place comes back as Back would bring it (place-state.js).
        if (state) this._arrival = { kind: 'return', state };
        return out;
    }

    /**
     * Collection's Map | Table | Charts (`graph`, `grid`, `charts`). Charts draws what Collection is narrowed to; from
     * Charts the other two open Collection as it was left, its kind, subgraph, filter and ☆, as a map or a table.
     */
    _showAs(to) {
        const charts = this._route?.view === 'charts';
        if (to === 'charts') return charts ? false : this._goPlace({ view: 'charts' });
        if (charts) return this._openCollection(this._lastCollection?.view || MAP_HOME, { graph: to === 'graph' });
        return this._setGraphView(to === 'graph');
    }

    /** After a reload on another screen: the Collection place this tab was last on, its filter and ☆ (left-place.js). */
    _recallCollection() {
        const left = readLeft();
        if (!left || !this._places.entries().length) return;
        const last = parseRoute(left.address);
        this._rememberCollectionRoute(last);
        if (!last.filter) return;
        this._filterScopes.collection = this._cloneFilterState(last.filter);
        // The first route keeps the live state as its scope's: the empty one would replace this.
        if (this._activeFilterScope === 'collection') this.filterEngine.state = this._cloneFilterState(last.filter);
    }

    /** A view picked in search opens as the drawer and the tabs open it; Listen names its own place. */
    _goViewItem(route) {
        if (route.listen) return this.navigate(route);
        return hasGraph(route.view) ? this._openCollection(route.view, route.graph ? { graph: true } : {}) : this._goPlace(route);
    }

    /** Favorites opens its page (favorites-page.js), from wherever it is pressed. */
    _goFavorites() { return this.navigate({ view: 'favorites' }); }

    /** Map or Table on Favorites' page: the favorites in Collection's views, with the search and filters they had. */
    _showFavorites(graph) { return this.navigate({ ...this._destinationFilters('favorites'), graph }); }

    /** Favorites and Listen reuse Collection's controls, each with its own filter in this tab. */
    _destinationFilters(filterScope) {
        const route = { view: 'collection', filterScope };
        const saved = !VIEWER && !this._filterScopes[filterScope] ? readDestination(filterScope) : null;
        const filter = saved?.filter || this._scopeFilter(route);
        const fav = saved?.fav || this._destinationFav?.[filterScope];
        return { ...route, filter, fav: fav || (filterScope === 'favorites' ? true : undefined) };
    }

    /** The kind menu picked `kind`: its Collection tab as a table or a map (`graph`), with the subgraph, ☆ and filter. */
    pickKind(kind, graph = Boolean(this._route?.graph)) {
        const view = GRAPH_TAB[kind], r = this._route;
        if (!view) return undefined;
        // An explicit table choice adds this kind. Merely visiting a table changes nothing.
        if (!graph) {
            const map = this._atlasView, show = map?.show || readShow();
            if (!show[kind] && (!map?.atlas || map._kinds().includes(kind))) {
                const next = writeShow({ ...show, [kind]: true });
                if (map) map.show = next;
                if (this._mapFrame?.camera) this._mapFrame.camera.show = { ...next };
            }
        }
        const tab = this._tabRoute(view);
        return this.navigate({ ...tab, layers: r?.layers, limits: r?.limits, graph, filter: this._scopeFilter(tab) });
    }

    /** What the place card's menu names: a section, a Settings page, Discover's tab, a gig or playlist on Gigs, or a view (Collection's in the current mode, as the kind menu picks it). */
    _goPlace({ view, tab, section } = {}) {
        if (!view) return this._goSection(section);
        if (view === 'favorites') return this._goFavorites();
        if (view === 'settings') return this.navigate({ view, section });
        if (view === 'discover') return this._goToView(view, tab === VIEW_TABS.discover[0] ? undefined : tab);
        if (tab === 'insights') return this._openInsights();
        if (hasGraph(view)) return this._openCollection(view);
        if (sectionOf(view) === 'collection') return this.navigate({ ...this._tabRoute(view), filter: this._scopeFilter({ view }) });
        return this._goToView(view);
    }

    /** The drawer's Insights: the Tracks table with its strip open. */
    _openInsights() {
        this._distributionCollapsed = false;
        const r = this._route;
        if (r?.view === 'collection' && !r.graph) return this._reloadHeaderView();
        return this._openCollection('collection', { graph: false });
    }

    /** A Collection tab's route: the current mode, the subgraph, and the favourites filter on now. */
    _tabRoute(view) {
        const current = hasGraph(this._route?.view) ? this._route.focus : null;
        const tab = tabRoute(view, { graphTabs: this._graphTabs, fav: view === 'charts' ? this._collectionFav() : this._favRoute(), current });
        if (hasGraph(view) && this._route?.filterScope) tab.filterScope = this._route.filterScope;
        return tab;
    }

    /** The favourites filter Collection has on: the route's on a Collection tab, else the last one a Collection tab had. */
    _collectionFav() {
        const route = this._route;
        if (route && !route.filterScope && routeCarries(route, 'routeFav') && scopeFor(route.view) === 'collection') return route.fav || undefined;
        return this._lastCollectionFav;
    }

    /** The filter a route to `view` opens with: its scope's, live or remembered. None when the route carries no filter. */
    _scopeFilter(route) {
        if (!routeCarries(route, 'routeFilter')) return undefined;
        const own = route.filterScope || scopeFor(route.view);
        // Charts opened from anywhere else draws what Collection is narrowed to.
        const scope = own === 'charts' && this._route?.view !== 'charts' ? 'collection' : own;
        return scope === this._activeFilterScope ? this.filterEngine.state : this._filterScopes[scope];
    }

    /** Mark the section that owns `view` in a phone's tab bar and draw its tab strip. */
    _syncNav(view) {
        this.tabBar?.sync(view);
        this._renderTabStrip(view);
    }

    /** Draw the tab strip; header views add their controls after the last tab. */
    _renderTabStrip(view) {
        const el = document.getElementById('sectionTabs');
        const section = sectionOf(view);
        const tab = this._route?.view === view ? this._route.tab : undefined;
        const hiddenViews = lackedViews().filter((v) => v !== view);
        // The controls stay put while a tab switch loads; the new view repaints them.
        // Another scope's controls (Collection's ☆ and ⋯ on Favorites) never show.
        let controls = hasHeader(view) && this._header && scopeFor(this._header.view) === scopeFor(view) ? this._header.controls : '';
        // An object page has Table | Map, neither pressed (object-page.js `showPageAs`). Playlists and
        // Charts have no graph: no switch, also while the view loads under the last tab's controls.
        // The Mac's is in the top bar (discover-switch.js).
        if (this._placeCard) controls = section === 'gigs' ? '' : withSwitch(controls);
        else if (section === 'collection' && !hasGraph(view)) controls = withSwitch(controls, isObjectPage(view) ? viewSwitchHtml(null, { page: true }) : '');
        if (view === 'gigs') controls = '';
        // Collection's tabs open in the current mode, ☆ kept.
        const hrefFor = section === 'collection' ? (v) => buildRoute(this._tabRoute(v)) : null;
        const header = el?.closest('.main-header');
        if (header) { header.dataset.section = section; }
        renderSectionTabs(el, section, view, { counts: this._navCounts, viewTabs: VIEW_TABS[view]?.filter((t) => !hiddenViews.includes(t)), tab, hiddenViews, controlsHtml: controls, hrefFor });
        // The place card: its name and menu, and the view's ☆ and Filter.
        if (this._placeCard) {
            const place = hasHeader(view) && this._header && scopeFor(this._header.view) === scopeFor(view) ? this._header.place || '' : '';
            patchHtml(this._placeCard.controls, place);
            this._placeCard.sync({ route: this._route?.view === view ? this._route : { view }, title: document.getElementById('viewTitle')?.textContent || '', hiddenViews });
            // The kind chip: a Collection tab's, as a table or a map, and Discover's map's Show.
            const route = this._route?.view === view ? this._route : { view };
            const kindHost = this._placeCard.kindHost;
            if (kindHost) {
                const shown = hasGraph(view) || (view === 'discover' && onMap(route));
                if (!shown) this._kindMenu?.close();
                kindHost.hidden = !shown;
                if (shown) this._kindMenu?.sync();
            }
        }
        if (PHONE) el?.querySelector('.section-tab.is-active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        this._paintWrite(section);
    }

    /**
     * Write for what is staged, in every section: on the Mac the place card's Write N (Tools' tab
     * row keeps only a batch to resume); on a phone `N staged · Write` at the end of the tab row.
     */
    _paintWrite(section = sectionOf(this.currentView)) {
        const state = this._stagedState || {};
        const card = this._placeCard;
        const shown = card ? section === 'tools' : true;
        mountToolsApply(document.getElementById('sectionTabs'), shown, card ? { ...state, staged: 0 } : state, (batchId) => this._openApplyStaged(batchId));
        card?.sync({ staged: supports('tagWrites') ? state.staged || 0 : 0 });
    }

    /**
     * The capabilities answer changed (a first read that failed and came later, a Settings switch,
     * an import): the tabs, the drawer's views and Write follow it. An open Tools list is drawn again
     * only when it turned read-only or stopped being so, so its rows keep what was done to them.
     */
    _capabilitiesChanged() {
        const view = this.currentView;
        if (!view) return;
        this._syncNav(view);
        if (isToolListView(view) && this._toolList && this._toolList.readOnly !== this._toolList.drawnReadOnly) this.loadToolListView(view);
    }

    /** Store a section or tab count and paint every element that shows it. */
    _setNavCount(key, n) {
        this._navCounts ||= {};
        this._navCounts[key] = n;
        document.querySelectorAll(`[data-tab-count="${key}"]`).forEach((el) => {
            if (n > 0) { el.textContent = n; el.hidden = false; }
            else { el.textContent = ''; el.hidden = true; }
        });
    }

    /**
     * The visualizer, from the player's wave: the Collection graph on the playing track with the
     * mode started there; leaving it comes back to the address it was opened from. The wave again
     * while it runs leaves it.
     */
    openVisualizer() {
        const track = this.audioPlayer?.currentTrack;
        if (VIEWER || track?.id == null) return undefined;
        const view = (this._atlasView ||= new AtlasView({ app: this }));
        if (view.viz.on) return view.viz.stop();
        const back = location.hash, from = this._places.current()?.depth, focus = `track:${track.id}`;
        // Leaving goes back to the step it was opened from, so no step is left behind.
        view.visualize({ onExit: () => {
            const steps = (this._places.current()?.depth ?? from) - from;
            if (steps > 0) history.go(-steps);
            else if (location.hash !== back) this.navigate(parseRoute(back), { replace: true });
        } });
        const here = this._route?.graph && this._route.view === 'collection' && view._active && !view.discover;
        if (here && this._route.focus === focus) return undefined;
        return this.navigate({ view: 'collection', graph: true, focus, filter: this._scopeFilter({ view: 'collection' }) });
    }

    /** A Collection graph: the map kept behind the page comes back as it was, else it is built. */
    async loadAtlasView() {
        if (!this._atlasView) this._atlasView = new AtlasView({ app: this });
        const view = this._atlasView;
        return view.canResume(this._route) ? view.resume(this._route) : view.render(this._route);
    }

    async loadChartsView() {
        if (this._route?.view === 'charts' && (serializeFilter(this._route.filter) !== serializeFilter(this.filterEngine.state)
            || JSON.stringify(this._route.sel || []) !== JSON.stringify(this._discoverChartSelection || []))) return this._syncRoute({ sel: this._discoverChartSelection });
        if (!this._chartsView) this._chartsView = new ChartsView({ app: this });
        return this._chartsView.render(this._route);
    }

    /** Artists, Albums, Labels or Tags: a tile grid of the collection. */
    async loadIndexView(view) {
        if (!this._indexView) this._indexView = new IndexView({ app: this });
        return this._indexView.render(this._route?.view === view ? this._route : { view });
    }

    /** Favorites' page; Back brings its unfolded sections too. */
    loadFavoritesPage() {
        const open = this._arrival?.kind === 'return' ? this._arrival.state?.open : [];
        return (this._favoritesPage ||= new FavoritesPage({ app: this })).render(document.getElementById('contentArea'), { open });
    }

    /** Chart state (sort, expand, drill, selection) changed: redraw the Charts view. */
    _refreshCharts() {
        if (this.currentView !== 'charts' || !this._chartsView) return Promise.resolve();
        return this._chartsView.render(this._route);
    }

    /** The tracks in the Tracks table's current sort (Play from the panel queues this order). */
    _sortLikeTable(tracks) {
        return tableOrder(tracks, this._tableSort);
    }

    /** Discover: its Map (the atlas in Discover mode) or Table, New Releases or Shortlist, by `tab`. */
    async loadDiscoverView() {
        const tab = this._route?.view === 'discover' ? this._route.tab : undefined;
        this._discoverNew?.teardown();
        this._discoverTable?.teardown();
        this._shortlistView?.teardown();
        this._atlasView?.teardown();
        if (tab === 'table') return (this._discoverTable ||= new DiscoverTableView({ app: this })).render(document.getElementById('contentArea'), this._route);
        // The header (☆, the Filter band) is the exploration's: its Map and Table.
        if (tab) this._hideCollectionHeader();
        if (tab === 'new') return (this._discoverNew ||= new DiscoverNewView({ app: this })).render(document.getElementById('contentArea'), this._route);
        if (tab === 'shortlist') return this.loadShortlistView();
        return this.loadAtlasView(); // Discover › Graph: the atlas in Discover mode
    }

    /** Shortlist view (P1.2) — delegate to the module. */
    async loadShortlistView() {
        if (!this._shortlistView) this._shortlistView = new ShortlistView({ app: this });
        await this._shortlistView.render();
    }

    /** Tools' shared list: Tagging, Fields, Formatting, File paths and Sound Check (tool-list.js). */
    async loadToolListView(view) {
        document.getElementById('viewTitle').textContent = TOOLS_TITLE;
        document.getElementById('viewSubtitle').textContent = '';
        this._toolList?.destroy();
        this._toolList = new ToolListView({ app: this });
        await this._toolList.render(document.getElementById('contentArea'), this._route?.view === view ? this._route : { view });
    }

    /** Tools › Discogs: pick the Discogs match of ambiguous artists and labels (identity-tool.js). */
    async loadIdentitiesView() {
        document.getElementById('viewTitle').textContent = TOOLS_TITLE;
        document.getElementById('viewSubtitle').textContent = '';
        await new IdentityListView({ app: this }).render(document.getElementById('contentArea'), this._route?.view === 'identities' ? this._route : { view: 'identities' });
    }

    // Gig views live in gig-view.js (gig membership Phase 0). These delegates
    // keep the router, track actions and the [data-gig-new] handlers unchanged.
    get _gigView() { return this.__gigView ||= new GigView({ app: this }); }
    /** Gigs is the playlists screen (playlists-view.js) with gigs and loose playlists in its list. */
    loadGigsView() { return (this._playlistsView ||= new PlaylistsView({ app: this })).render(document.getElementById('contentArea'), this._route?.view === 'gigs' ? this._route : { view: 'gigs' }); }
    _openGigLanePicker(trackIds, opts) { return this._gigView.openLanePicker(trackIds, opts); }
    _addToPlaylist(trackIds, opts) { return addToPlaylist(this, trackIds, opts); }
}
