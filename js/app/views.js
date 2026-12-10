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
import GigView from '../gig-view.js';
import { VIEW_TABS, buildRoute, parseRoute, serializeFilter } from '../router.js';
import PlaylistsView from '../playlists-view.js';
import { addToPlaylist } from '../add-to-playlist.js';
import { normalizeSort, sortComparator } from '../collection-columns.js';
import { UNBUILT_VIEWS, patchHtml, renderSectionTabs, sectionOf } from '../sections.js';
import { renderDesktopOnlyNotice } from '../desktop-only.js';
import { scopeFor } from '../collection-header.js';
import { hasHeader, routeCarries } from '../header-profiles.js';
import { hasGraph, splitSwitch, tabRoute, viewSwitchHtml, withDimmedSwitch } from '../graph-tabs.js';
import { VIEWER } from '../viewer-profile.js';
import { lackedViews } from '../capabilities.js';
import { FIRST_RUN_VIEWS, renderFirstRun } from '../first-run.js';
import { PHONE } from '../phone.js';
import { showStage } from '../view-stage.js';
import { COLUMN_BY_KEY } from './columns.js';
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
            const view = viewName === 'exploreme' ? 'collection' : viewName;
            return this.navigate({ view, id: view === 'gigs' ? this._currentGigId || undefined : undefined, filter: this._scopeFilter({ view }) });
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
        if (!onGraph) {
            showStage(false);
            if (contentArea.dataset.view !== viewName) contentArea.innerHTML = this._builtViews.has(viewName) ? '' : '<div class="loading">Loading...</div>';
        }

        // An empty library: every Collection tab, Grid or Graph, and Charts draw the first-run surface.
        if (!VIEWER && FIRST_RUN_VIEWS.has(viewName) && !(await this._rawTracks().catch(() => [1])).length) {
            if (isStale()) return;
            showStage(false);
            contentArea.dataset.view = viewName;
            renderFirstRun(contentArea, { openImports: () => this.navigate({ view: 'settings', section: 'imports' }) });
            return;
        }

        try {
            switch (viewName) {
                case 'collection': await (this._route?.graph ? this.loadAtlasView() : this.loadCollectionView()); break;
                case 'charts': await this.loadChartsView(); break;
                case 'artists': case 'albums': case 'labels': case 'tags': await (this._route?.graph ? this.loadAtlasView() : this.loadIndexView(viewName)); break;
                case 'discover': await this.loadDiscoverView(); break;
                case 'sound-check': this.loadUnbuiltView(viewName); break;
                case 'tagging': case 'fields': case 'formatting': await this.loadToolListView(viewName); break;
                case 'identities': await this.loadIdentitiesView(); break;
                case 'playlists': await (this._playlistsView ||= new PlaylistsView({ app: this })).render(contentArea, this._route); break;
                case 'rekordbox': await renderPlaylistsWorkspace(contentArea, this); break;
                case 'gigs': await this.loadGigsView(); break; // the playlists screen, on gigs alone
                case 'storage': await this.loadStorageView(); break;
                case 'duplicates': await this.loadDuplicatesView(); break;
                case 'settings': await this.loadSettingsView(this._route); break;
                case 'paths': await this.loadPathsView(); break;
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
        else if (sectionOf(view) === 'collection' && view !== this._route?.view) this.navigate({ ...this._tabRoute(view), filter: this._scopeFilter({ view }) });
        else this.loadView(view);
    }

    /** A Collection tab's route: the current mode, the graph's place, and the favourites filter on now. */
    _tabRoute(view) {
        const current = this._route?.graph && hasGraph(this._route.view) ? this._route.focus : null;
        return tabRoute(view, { graphTabs: this._graphTabs, fav: this._favRoute(), current });
    }

    /** The favourites filter Collection has on: the route's on a Collection tab, else the last one a Collection tab had. */
    _collectionFav() {
        const route = this._route;
        if (route && routeCarries(route, 'routeFav') && scopeFor(route.view) === 'collection') return route.fav || undefined;
        return this._lastCollectionFav;
    }

    /** The filter a route to `view` opens with: its scope's, live or remembered. None when the route carries no filter. */
    _scopeFilter(route) {
        if (!routeCarries(route, 'routeFilter')) return undefined;
        const scope = scopeFor(route.view);
        return scope === this._activeFilterScope ? this.filterEngine.state : this._filterScopes[scope];
    }

    /** Mark the section that owns `view` in the section row and draw its tab strip. */
    _syncNav(view) {
        this.tabBar?.sync(view);
        const section = sectionOf(view);
        document.querySelectorAll('.nav-item').forEach((item) => {
            const active = item.dataset.section === section;
            item.classList.toggle('active', active);
            if (active) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        });
        this._renderTabStrip(view);
        renderDesktopOnlyNotice(document.getElementById('desktopOnlyNotice'), view);
    }

    /** Draw the tab strip; header views add their controls after the last tab. */
    _renderTabStrip(view) {
        const el = document.getElementById('sectionTabs');
        // The web viewer has no tab strip: the map, its Collection | Discover toggle, Search and back/forward are its navigation.
        if (VIEWER) { if (el) { el.innerHTML = ''; el.hidden = true; } return; }
        const section = sectionOf(view);
        const tab = this._route?.view === view ? this._route.tab : undefined;
        const hiddenViews = [...UNBUILT_VIEWS, ...lackedViews()].filter((v) => v !== view);
        // The controls stay put while a tab switch loads; the new view repaints them.
        // Another scope's controls (Collection's ☆ and ⋯ on Favorites) never show.
        let controls = hasHeader(view) && this._header && scopeFor(this._header.view) === scopeFor(view) ? this._header.controls : '';
        // Playlists and Charts have no graph: the switch keeps its place, dimmed on the mode, also
        // while the view loads under the last tab's controls. Charts has no other controls.
        if (section === 'collection' && !hasGraph(view) && !VIEWER) controls = withDimmedSwitch(controls, viewSwitchHtml(this._graphTabs.graph, { dimmed: true }));
        // Collection's tabs open in the current mode, ☆ kept.
        const hrefFor = section === 'collection' ? (v) => buildRoute(this._tabRoute(v)) : null;
        // A phone's header: the switch sits in the first row, where the map has it, and Collection draws no title.
        let top = '';
        if (PHONE) [top, controls] = splitSwitch(controls);
        const host = document.getElementById('topSwitch');
        if (host) { patchHtml(host, top); host.hidden = !top; }
        const header = el?.closest('.main-header');
        if (header) { header.dataset.section = section; this._markTitle?.(); }
        renderSectionTabs(el, section, view, { counts: this._navCounts, viewTabs: VIEW_TABS[view], tab, hiddenViews, controlsHtml: controls, hrefFor });
        if (PHONE) el?.querySelector('.section-tab.is-active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        mountToolsApply(el, section, this._stagedState || {}, (batchId) => this._openApplyStaged(batchId));
    }

    /** Store a section or tab count and paint every element that shows it. */
    _setNavCount(key, n) {
        this._navCounts ||= {};
        this._navCounts[key] = n;
        document.querySelectorAll(`[data-nav-count="${key}"], [data-tab-count="${key}"]`).forEach((el) => {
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

    /** Chart state (sort, expand, drill, selection) changed: redraw the Charts view. */
    _refreshCharts() {
        if (this.currentView !== 'charts' || !this._chartsView) return Promise.resolve();
        return this._chartsView.render(this._route);
    }

    /** The tracks in the Tracks table's current sort (Play from the panel queues this order). */
    _sortLikeTable(tracks) {
        const ordered = [...tracks];
        if (normalizeSort(this._tableSort).length) ordered.sort(sortComparator(this._tableSort, COLUMN_BY_KEY));
        return ordered;
    }

    /** Discover: the Graph (the atlas in Discover mode), New Releases or Shortlist, by `tab`. */
    async loadDiscoverView() {
        const tab = this._route?.view === 'discover' ? this._route.tab : undefined;
        this._discoverNew?.teardown();
        this._shortlistView?.teardown();
        this._atlasView?.teardown();
        // The header (☆, the Filter band) is the Graph tab's alone.
        if (tab) this._hideCollectionHeader();
        if (tab === 'new') return (this._discoverNew ||= new DiscoverNewView({ app: this })).render(document.getElementById('contentArea'));
        if (tab === 'shortlist') return this.loadShortlistView();
        return this.loadAtlasView(); // Discover › Graph: the atlas in Discover mode
    }

    /** Shortlist view (P1.2) — delegate to the module. */
    async loadShortlistView() {
        if (!this._shortlistView) this._shortlistView = new ShortlistView({ app: this });
        await this._shortlistView.render();
    }

    /** Tools' shared list: Tagging, Fields and Formatting (tool-list.js). */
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
