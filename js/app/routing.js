// Moving between places: navigate, Back, the address, drawing a route, recent places, and
// the keys that act on what is in focus. Mixed into the app by app.js (mixin.js).
import { installViewSwitch } from '../discover-switch.js';
import { installModeSwitch } from '../mode-switch.js';
import { installPhoneCard, wearsCard } from '../phone-card.js';
import { installTablePair } from '../table-moves.js';
import { syncTableLine } from '../table-line.js';
import { rememberTool } from '../tools-nav.js';
import { listGigs } from '../gigs.js';
import { queueKeyAction } from '../queue-panel.js';
import { buildRoute, parseRoute, serializeFilter } from '../router.js';
import { pushRecent, recentLabel } from '../command-bar.js';
import { pageEntity } from '../gig-follow.js';
import { closeListenSheet, openListenSheet } from '../listen.js';
import { sectionOf } from '../sections.js';
import { activeConditionCount, controlsHtml, placeControlsHtml, routeFilterState } from '../collection-header.js';
import { hasHeader, headerProfile, routeCarries } from '../header-profiles.js';
import { MAP_HOME_HASH, hasGraph, kindOfView, rememberMode, viewSwitchHtml, withMode, writeGraphTabs } from '../graph-tabs.js';
import { isObjectPage } from '../object-page.js';
import { canMapGig } from '../playlists-view.js';
import { closeGigMap } from '../gig-map.js';
import ShowMenu from '../graph/show-menu.js';
import { hasNew, newChoice } from '../new-tracks.js';
import { readShow } from '../graph/atlas-options.js';
import { VIEWER, VIEWER_PROFILE, isHiddenRoute } from '../viewer-profile.js';
import { lacksRoute, supports } from '../capabilities.js';
import { tellLeftOut } from '../left-out.js';
import { PHONE } from '../phone.js';
import { phoneHeader } from '../opening.js';
import { closeModalSheets } from '../modal-sheet.js';
import { mountNavBack } from '../nav-back.js';
import PlaceCard, { onMap } from '../place-card.js';
import { snapshotExit } from '../visitor-entry.js';
import { placeAbove, placeName } from '../place-name.js';
import { keepLeft } from '../left-place.js';
import { capturePlace, placeKey, restorePlace } from '../place-state.js';
import { infoArrives } from '../page-info.js';
import { fadeIn, fadeWanted } from '../page-fade.js';
import { infoOver, phoneSubject, placeFor } from '../info-over.js';
import { graphKeyTarget } from '../graph/node-play.js';
import { showStage } from '../view-stage.js';
import { DISCOVER_VIEWS } from './views.js';
import PlaylistsView from '../playlists-view.js';

export class RoutingPart {
    // The header's ← Name (before the title) and → (in the controls cluster), from the record of places.
    _mountTopBarControls(topBar) {
        if (PHONE) phoneHeader();
        const cluster = document.createElement('div');
        cluster.className = 'top-bar-controls';
        topBar.appendChild(cluster);
        this._topBarControlsEl = cluster;
        // With nothing behind it, ‹ leaves a visitor's phone map for the snapshot, and a page for the one it sits under (placeAbove).
        const up = () => {
            const above = placeAbove(this._route, { phone: PHONE });
            return above ? { label: `Back to ${placeName(above).name}`, go: () => this.navigate(above) } : null;
        };
        this._navBack = mountNavBack(topBar, this._places, { controls: cluster, back: () => this.back(), exit: () => (PHONE && snapshotExit()) || up() });
        // The Mac's header is a bar and a line (place-card.js): the places, Search and Map | Table, then what is listed and the
        // map's own controls. A phone's table wears its map's card.
        if (PHONE) this._phoneCard = installPhoneCard(this, topBar);
        const bar = PHONE ? null : topBar.closest('.place-bar');
        if (bar) {
            this._placeCard = new PlaceCard({ go: (item) => this._goPlace(item), write: () => this._openApplyStaged(), insights: () => !this._distributionCollapsed }).mount(bar);
            // The kind chip on the line: on a Collection tab, as a table or a map; on Discover's map, Show.
            this._modeSwitch = installModeSwitch(this, this._placeCard.modeHost);
            this._viewSwitch = installViewSwitch(this, this._placeCard.viewHost, { canMapGig, isPage: isObjectPage });
            this._tablePair = installTablePair(this, this._placeCard.tableTools);
            this._kindMenu = new ShowMenu(this._placeCard.kindHost, {
                // Until a map is up its kinds are read as that map will read them: the chip keeps its width.
                show: () => (this._atlasView?._showMode ? this._atlasView.show : readShow(undefined, { discover: this._route?.view === 'discover' })),
                kind: () => (hasGraph(this._route?.view) ? this._atlasView?.atlas && this._route?.graph ? this._atlasView.picked() : kindOfView(this._route.view) : null),
                graph: () => onMap(this._route),
                kinds: () => (this._route?.graph && this._atlasView?.atlas ? this._atlasView._kinds() : null),
                onPick: (kind) => this.pickKind(kind),
                // Show › New on Collection's tabs, table or map, where the install has its word.
                fresh: () => (hasGraph(this._route?.view) && hasNew() ? newChoice() : null),
            });
            this._holdPresses(bar);
            this._firstLook(this._firstRoute());
        }
    }

    /** The place the address names, for the header before anything has loaded; `_openHash` opens it. */
    _firstRoute() {
        const home = parseRoute(VIEWER ? VIEWER_PROFILE.home : MAP_HOME_HASH);
        const route = location.hash.length > 1 ? parseRoute(location.hash) : home;
        if (VIEWER && isHiddenRoute(route)) return home;
        return route.redirect && !route.listen ? withMode(route, { graphTabs: this._graphTabs }) : route;
    }

    /** Draw the Mac's bar for `route` from the address alone, each control where it stays; the view then fills in counts. */
    _firstLook(route) {
        const { view } = route;
        // The bar reads the place from `_route`, which is no place yet: `_drawRoute` must still find none.
        this._route = route;
        try {
            if (hasHeader(view)) {
                const filterCount = activeConditionCount(route.filter || {}) + (route.fav ? 1 : 0);
                this._header = { view, controls: controlsHtml({ filterCount, bandOpen: false, place: false }), place: placeControlsHtml({ filterCount, bandOpen: false }) };
            }
            this._viewSwitch.sync(route);
            this._modeSwitch.sync(route);
            this._tablePair.sync(wearsCard(route));
            this._renderTabStrip(view);
        } finally { this._route = null; }
    }

    /** The bar is on screen before the app can answer it: the last press waits, and is made once the first place is open. The drawer opens at once. */
    _holdPresses(bar) {
        let held = null;
        const hold = (e) => {
            const el = e.target.closest?.('button, a[href]');
            if (!el || el.matches('.place-name')) return;
            e.preventDefault(); e.stopPropagation();
            held = el;
        };
        bar.addEventListener('click', hold, true);
        this._releasePresses = () => {
            this._releasePresses = null;
            bar.removeEventListener('click', hold, true);
            if (held?.isConnected) held.click();
        };
    }

    /** Back: the sheet on top closes first (a phone), then a step back in the record of places. */
    back() { if (!this.sheets.back()) this._places.back(); }

    /** Open the history entry the browser is on in the record of places (route-ledger.js). */
    _arrive() {
        const arrival = this._places.arrive({ leaving: () => { const state = capturePlace(this); if (!VIEWER) keepLeft(this._route, state); return state; } });
        if (arrival.kind !== 'same') this._arrival = arrival;
    }

    /** The place on screen's name (place-name.js): the one Back, Recent and the browser's title use. */
    _placeName() {
        return placeName(this._route, {
            trackTitle: (id) => this._tracksCache?.find((t) => String(t.id) === String(id))?.title,
            gigName: (id) => this._playlistsView?.knownName?.(this._route) || (this._currentGigId === id ? this._currentGigName : ''),
            selectionName: (id) => (this._route?.only === id && this._nameOf(id)) || [this._atlasView?.focus, this._atlasView?.layer?.clicked].find((n) => n?.id === id)?.name || '',
        });
    }

    /** The record's name for the place on screen, and its address; the browser's title names it too. */
    _describePlace() {
        const described = this._placeName(), focus = this._route?.focus;
        // The centre's name, for the trail (trail.js).
        if (focus) described.parts = { ...described.parts, anchor: this._nodeName(focus) };
        this._places.describe(described);
        this._keepPair();
        if (!VIEWER && typeof document !== 'undefined') document.title = `${described.name} · Unified`;
    }

    _clearAllFilters() {
        this._healthFilter = null;
        this._activeCrateId = null;
        this._modifiedCrate = null;
        this.filterEngine.clearAll();
        // Facets, ☆ and the text: Around, In view and the reasons each have their own way out.
        return this._syncRoute(this._route?.fav ? { fav: undefined } : {});
    }

    _rememberCollectionRoute(route) {
        if (!hasGraph(route.view)) return;
        if (route.filterScope) {
            (this._destinationFav ||= {})[route.filterScope] = route.fav;
            return;
        }
        this._lastCollectionFav = route.fav || undefined;
        const { graph: _g, look: _l, ...last } = route;
        this._lastCollection = { ...last, graph: Boolean(route.graph) };
    }

    _rememberRouteState() {
        return {};
    }

    navigate(route, { replace = false } = {}) {
        // Listen is a sheet over Collection, not a place of its own.
        if (route?.listen) {
            if (VIEWER) return undefined;
            if (this._route?.filterScope === 'listen' && headerProfile(this.currentView)?.listen) return openListenSheet(this);
            // A Listen destination opens its remembered results beneath the sheet.
            location.hash = '#/listen';
            return undefined;
        }
        // On a phone a thing has no page: Info shows it over the place on screen (info-over.js).
        if (infoOver(this, phoneSubject(route, { phone: PHONE }))) return undefined;
        // Keep the short address, but stamp remembered defaults on its history
        // entry before later user choices overwrite localStorage.
        if (this._route) history.replaceState({ ...history.state, umm: this._routeState }, '', location.href);
        // Every way into a Collection tab opens it in the current mode; only `graph` given says otherwise.
        // A link that names its own destination carries no subgraph: it leaves it, and Back returns to it.
        route = withMode(route, { graphTabs: this._graphTabs });
        // In view belongs to the kind and the centre it was taken with.
        const was = this._route;
        if (route.inView && was?.inView === route.inView && (route.view !== was.view || (route.focus || null) !== (was.focus || null))) route = { ...route, inView: undefined };
        const hash = buildRoute(route);
        if (replace) {
            // A replaced entry keeps its step in the record of places.
            history.replaceState(this._places.stamp(), '', hash);
            return this._openRoute(parseRoute(hash));
        }
        if (hash === location.hash) return this._openRoute(parseRoute(hash));
        location.hash = hash;
        // The new step is stamped as it is made; `hashchange` opens it.
        this._arrive();
    }

    /** Open the address bar's route. An old link (Map, History, old
     *  graph and chart links) is rewritten in place, so the bar shows where you are. */
    _openHash() {
        this._arrive();
        let route = parseRoute(location.hash);
        // An old address (`#/history`) names no view: it opens in the current mode.
        // `#/listen` stays the Tracks table: its sheet would not survive a graph's opening pick.
        if (route.redirect && route.listen && !VIEWER) route = { ...route, ...this._destinationFilters('listen') };
        if (route.redirect && !route.listen) route = withMode(route, { graphTabs: this._graphTabs });
        if (route.redirect) history.replaceState(history.state, '', buildRoute(route));
        return this._openRoute(route);
    }

    _syncRoute(patch = {}, { replace = false } = {}) {
        const route = { ...(this._route || { view: this.currentView || 'collection' }), ...patch };
        if (routeCarries(route, 'routeFilter')) route.filter = this._cloneFilterState(this.filterEngine.state);
        if (replace) {
            history.replaceState({ ...history.state, umm: this._routeState }, '', buildRoute(route));
            this._route = parseRoute(buildRoute(route));
            this._rememberCollectionRoute(this._route);
            this._describePlace();
            return Promise.resolve();
        }
        return this.navigate(route);
    }

    /** Open a route. While it opens the panel knows a place is arriving: a change of place never
     *  opens or closes the slot (detail-panel.js `arriving`, `_selectionToSlot`). */
    async _openRoute(route) {
        const arriving = (this.panel.arriving = {});
        try { return await this._drawRoute(route); } finally { if (this.panel.arriving === arriving) { this.panel.arriving = null; this.panel.settleArrival?.(); } }
    }

    async _drawRoute(route) {
        // `#/listen` is Collection with the Listen sheet open; the sheet is not kept on the route.
        const { listen, ...rest } = route;
        route = rest;
        if ((VIEWER && isHiddenRoute(route)) || lacksRoute(route)) {
            // The address opens home, and says why (left-out.js).
            tellLeftOut(this, route);
            history.replaceState(history.state, '', VIEWER_PROFILE.home);
            route = parseRoute(VIEWER_PROFILE.home);
        }
        // On a phone the address of a page opens Collection, with Info at full on its subject.
        const subject = phoneSubject(route, { phone: PHONE });
        if (subject) {
            route = parseRoute(buildRoute(placeFor(subject, { graph: this._graphTabs.graph })));
            history.replaceState(history.state, '', buildRoute(route));
        }
        // A link to a node on the map (Show on map, a page's Map, Near's Map ›): Collection's map as
        // its address was last, and a look at the node once it is drawn.
        const lookAt = route.look && route.graph && hasGraph(route.view) ? route.look : null;
        if (lookAt) {
            route = { ...(this._lastCollection || { view: route.view }), graph: true };
            history.replaceState(history.state, '', buildRoute(route));
            route = parseRoute(buildRoute(route));
        }
        const isStale = this._routeGuard.begin();
        this._collectionLoadGuard?.begin();
        const previous = this._route;
        // Each place keeps its own selection: another place starts with none, and Back and Forward
        // bring that place's back (place-state.js).
        if (previous && placeKey(previous) !== placeKey(route)) {
            this._selectedTrackIds = new Set();
            this._lastSelectedIdx = null;
            this._tableFocusIdx = 0;
        }
        // The right-hand slot lives in Collection, Explore and Discover; outside them Details closes and Gig hides.
        this.rightSlot.syncSection(sectionOf(route.view));
        const sameDiscover = DISCOVER_VIEWS.includes(route.view) && previous?.view === route.view;
        // The graph refocuses in place: a Collection graph, from any graph tab to any other (only
        // the lit kind changes), and Discover's Graph tab (no `tab`).
        const sameGraph = Boolean(route.graph && previous?.graph && hasGraph(route.view) && hasGraph(previous.view));
        const incremental = sameGraph || (sameDiscover && route.view === 'discover' && !route.tab && !previous?.tab);
        // A modal sheet belongs to the place it opened over.
        if (PHONE && previous && (previous.view !== route.view || Boolean(previous.graph) !== Boolean(route.graph))) closeModalSheets();
        // A phone's Info hides the place: a change of place brings it down to its line, and closes the map's drawer.
        if (PHONE && !subject && !incremental && previous) this.rightSlot.collapse({ restoreFocus: false });
        // Leaving a Collection graph (Grid, another view) keeps the map built behind the page.
        if (previous?.graph && previous.view !== 'gigs' && !sameGraph) {
            // Its frame is kept too: Discover in between builds the map again.
            const camera = this._atlasView?._active ? this._atlasView.framed() : null;
            if (camera) this._mapFrame = { focus: previous.focus || null, camera };
            this._atlasView?.suspend();
        }
        if (previous?.view === 'gigs') {
            this._playlistsView?.leave?.();
            if (previous.graph && !(route.view === 'gigs' && route.graph && !PHONE)) {
                closeGigMap(this);
                if (route.view === 'gigs') showStage(false);
            }
        }
        if (previous?.view === 'settings') this._closeTuneMap?.();
        // The mode is what a tab with both views shows; Playlists and Charts leave it as it was.
        if (hasGraph(route.view)) {
            const next = rememberMode(this._graphTabs, route.view, route.graph);
            if (next !== this._graphTabs) writeGraphTabs(this._graphTabs = next);
        }
        this._rememberCollectionRoute(route);
        this._route = route;
        // A table comes back in the order it had.
        if (this._arrival?.kind === 'return' && this._arrival.state?.sort) this._tableSort = this._arrival.state.sort;
        this._phoneCard?.sync(route);
        this._viewSwitch?.sync(route);
        this._modeSwitch?.sync(route);
        this._tablePair?.sync(wearsCard(route));
        syncTableLine(this);
        // The map draws the link's look as it opens (kept until then).
        if (lookAt) this._lookAt({ id: lookAt });
        this.gigPanel?.setPage(pageEntity(route));
        this._routeIsStale = isStale;
        if (route.dev && !this._devTools) {
            // #/similarity?dev=1 switches the dev-only tools on (setting `dev_tools`).
            this._devTools = true;
            this.integrationManager?.database?.saveSetting('dev_tools', true)?.catch?.(() => {});
        }
        if (this._activeFilterScope) this._filterScopes[this._activeFilterScope] = this._cloneFilterState(this.filterEngine.state);
        if (routeCarries(route, 'routeFilter')) {
            // A tab switch among the six Collection views keeps the same state object.
            const next = routeFilterState(route, { activeScope: this._activeFilterScope, state: this.filterEngine.state, empty: () => this._emptyFilterState() });
            // Frozen lists belong to the destination too, even though they have no URL form.
            if (next.scope !== this._activeFilterScope && (route.filterScope || ['listen', 'favorites'].includes(this._activeFilterScope))) {
                next.state.ids = this._filterScopes[next.scope]?.ids || null;
            }
            if (next.state !== this.filterEngine.state) this.filterEngine.state = { ...this._cloneFilterState(next.state), ids: next.state.ids };
            // The saved filter in use belongs to its scope: Favorites' is not Collection's.
            if (next.scope !== this._activeFilterScope) this._swapScopeCrate(this._activeFilterScope, next.scope);
            this._activeFilterScope = next.scope;
            this._filterScopes[next.scope] = this._cloneFilterState(this.filterEngine.state);
        }
        const persist = (field, value, key) => {
            if (!value) return;
            this[field] = value;
            try { localStorage.setItem(key, value); } catch (_) {}
        };
        rememberTool(route.view);
        if (DISCOVER_VIEWS.includes(route.view)) {
            // Only a view departure tears down Explore or Charts; a same-view focus,
            // chart or selection change redraws in place.
            if (!sameDiscover) this._teardownView(this.currentView);
            this.currentView = route.view;
            if (route.view === 'charts') {
                this._discoverChartSelection = route.sel || [];
                this._saveDiscoverChartSelection();
                // The drill is in the address: Back and a reload return to it.
                this._discoverChartDrill = route.drill || null;
            }
        }
        const gigId = route.view === 'gigs' ? route.id || null : null;
        if (gigId !== this._currentGigId) this._currentGigName = '';
        this._currentGigId = gigId;
        // The step is named as the place opens, so leaving before it is drawn still leaves Back a
        // name. A Rekordbox playlist, which may wait seconds on the workspace, goes in Recent now too.
        this._describePlace();
        if (route.view === 'gigs' && route.kind === 'rb' && route.id) this._recordRecent(route, this._playlistsView?.knownName?.(route) || 'Rekordbox playlist');
        const entities = { artist: 'loadArtistPageView', label: 'loadLabelPageView', tag: 'loadTagPageView', album: 'loadAlbumPageView', track: 'loadTrackPageView' };
        // A graph tab to another graph tab: the same map, now that tab's view.
        if (sameGraph && previous.view !== route.view) this.currentView = route.view;
        if (incremental) await this._atlasView?.applyRoute(route);
        else if (route.view === 'gigs' && this.currentView === 'gigs' && this._playlistsView) await this._playlistsView.render(document.getElementById('contentArea'), route);
        else {
            const loader = entities[route.view];
            if (loader) {
                // An object page draws into the page outside loadView.
                showStage(false);
                const area = document.getElementById('contentArea');
                if (area) delete area.dataset.view;
                await this[loader](route.view === 'track' ? route.id : route.name, route.artist);
            } else await this.loadView(route.view, { routed: true });
        }
        if (isStale()) return;
        // The arriving page or grid fades in; the one that left was cut (page-fade.js).
        if (fadeWanted(previous, route)) fadeIn(document.getElementById('contentArea'));
        this._syncNav(route.view);
        syncTableLine(this);
        this._repaintConnections?.();
        // A focused table row's node takes keyboard focus on the map (graph-mirror.js).
        if (this._keyFocusNext && route.graph) this._atlasView?.keyFocus(this._keyFocusNext);
        this._keyFocusNext = null;
        // The frame the map was left on, or In view's (header.js).
        if (this._frameNext && route.graph) this._atlasView?.frameTo(this._frameNext);
        this._frameNext = null;
        if (route.openQueue) { this.audioPlayer?.show?.(); this.queuePanel?.show?.(); }
        if (route.savedFilters) this._toggleBand(true);
        if (listen && !VIEWER) openListenSheet(this);
        else if (!headerProfile(route.view, { viewer: VIEWER })?.listen) closeListenSheet(this);
        this._routeState = this._rememberRouteState();
        history.replaceState({ ...history.state, umm: this._routeState }, '', location.href);
        this._describePlace();
        // Info is about what is in focus here: a row, else the page's subject, else nothing (page-info.js).
        const arrival = this._arrival;
        this._arrival = null;
        infoArrives(this, { fresh: arrival?.kind === 'new', moved: Boolean(previous) && placeKey(previous) !== placeKey(route) });
        // Back, Forward or a reload: the place comes back as it was left (place-state.js).
        restorePlace(this, arrival?.kind === 'return' ? arrival.state : null);
        // A page's address on a phone: Info at full on it, over the map's look at it.
        if (lookAt && subject && this._atlasView?._active) {
            this._atlasView.peekAt({ id: lookAt }, { glide: false, info: true });
            this.rightSlot.open('details', { raise: true, to: 'full' });
        } else if (subject) infoOver(this, subject, { full: true });
        // Recent names the place as Back does; a filtered route adds its filter (recentLabel).
        const { name } = this._placeName();
        if (!serializeFilter(route.filter)) this._route.label = name;
        this._recordRecent(route, recentLabel(name, route.filter));
    }

    _readRecentPlaces() {
        try { const recent = JSON.parse(localStorage.getItem('umm.recentPlaces') || '[]'); return Array.isArray(recent) ? recent : []; }
        catch (_) { return []; }
    }

    _recordRecent(route, label) {
        try { localStorage.setItem('umm.recentPlaces', JSON.stringify(pushRecent(this._readRecentPlaces(), { route, label }))); } catch (_) {}
    }

    async listGigsForGoList() {
        try { return await listGigs(this.integrationManager?.database, { sort: 'updatedAt' }); } catch (_) { return null; }
    }

    /** The Rekordbox playlists search finds: as last read (playlists-view.js). */
    rekordboxPlaylistsForGoList() {
        if (VIEWER || !supports('rekordbox')) return [];
        return (this._playlistsView ||= new PlaylistsView({ app: this })).keptRekordboxPlaylists();
    }

    /** A gig's or playlist's menu action, asked for from the gig panel or the current gig's card. */
    _playlistAction(id, target) {
        return (this._playlistsView ||= new PlaylistsView({ app: this })).actOn(id, target);
    }

    /** With the graph showing: a hovered row beside it (Info, a gig, the queue), else the graph's node. */
    _graphKeyTarget() {
        const row = document.querySelector('[data-track-id]:hover');
        return graphKeyTarget(row?.dataset.trackId, row?.dataset.trackId ? null : this._atlasView.actionTarget());
    }

    _actionTargetIds() {
        // On the graph, the node under the keys or the pointer; the table's hidden selection never.
        if (this._atlasView?._active) return this._graphKeyTarget()?.ids || [];
        if (this.currentView === 'collection' && this._selectedTrackIds?.size) return [...this._selectedTrackIds];
        const row = document.querySelector('[data-track-id]:hover');
        if (row?.dataset.trackId) return [row.dataset.trackId];
        if (this.currentView === 'track' && this._route?.id) return [this._route.id];
        return [];
    }

    // `q` always toggles the queue panel. Shift+Q returns false when targets
    // exist so the caller can run Add to queue.
    _queueKey(e) {
        const panel = this.queuePanel;
        const player = this.audioPlayer;
        if (!panel || !player || !supports('playback')) return false;
        const action = queueKeyAction({
            shiftKey: e.shiftKey,
            targets: this._actionTargetIds().length,
            hasCurrent: Boolean(player.queue.current),
        });
        if (action === 'queue') return false;
        if (action === 'none') return true;
        e.preventDefault();
        if (action === 'toggle') this._toggleQueue();
        return true;
    }
}
