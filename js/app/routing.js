// Moving between places: navigate, Back, the address, drawing a route, recent places, and
// the keys that act on what is in focus. Mixed into the app by app.js (mixin.js).
import { rememberTool } from '../tools-nav.js';
import { listGigs } from '../gigs.js';
import { queueKeyAction } from '../queue-panel.js';
import { VIEW_LABELS, buildRoute, parseRoute, serializeFilter } from '../router.js';
import { pushRecent, recentLabel } from '../command-bar.js';
import { pageEntity } from '../gig-follow.js';
import { closeListenSheet, openListenSheet } from '../listen.js';
import { sectionOf } from '../sections.js';
import { routeFilterState, scopeFor } from '../collection-header.js';
import { headerProfile, routeCarries } from '../header-profiles.js';
import { hasGraph, rememberMode, withMode, writeGraphTabs } from '../graph-tabs.js';
import { VIEWER, VIEWER_PROFILE, isHiddenRoute } from '../viewer-profile.js';
import { lacksRoute, supports } from '../capabilities.js';
import { PHONE } from '../phone.js';
import { closeModalSheets } from '../modal-sheet.js';
import { mountNavBack } from '../nav-back.js';
import { snapshotExit } from '../visitor-entry.js';
import { placeName } from '../place-name.js';
import { capturePlace, restorePlace } from '../place-state.js';
import { infoArrives } from '../page-info.js';
import { fadeIn, fadeWanted } from '../page-fade.js';
import { infoOver, mapIdOf, phoneSubject, placeFor } from '../info-over.js';
import { graphKeyTarget } from '../graph/node-play.js';
import { showStage } from '../view-stage.js';
import { DISCOVER_VIEWS } from './views.js';

export class RoutingPart {
    // The header's ← Name (before the title) and → (in the controls cluster), from the record of places.
    _mountTopBarControls(topBar) {
        const cluster = document.createElement('div');
        cluster.className = 'top-bar-controls';
        topBar.appendChild(cluster);
        this._topBarControlsEl = cluster;
        this._navBack = mountNavBack(topBar, this._places, { controls: cluster, back: () => this.back(), exit: PHONE ? () => snapshotExit() : null });
    }

    /** Back: the sheet on top closes first (a phone), then a step back in the record of places. */
    back() { if (!this.sheets.back()) this._places.back(); }

    /** Open the history entry the browser is on in the record of places (route-ledger.js). */
    _arrive() {
        const arrival = this._places.arrive({ leaving: () => capturePlace(this) });
        if (arrival.kind !== 'same') this._arrival = arrival;
    }

    /** The record's name for the place on screen, and its address. */
    _describePlace() {
        this._places.describe(placeName(this._route, {
            trackTitle: (id) => this._tracksCache?.find((t) => String(t.id) === String(id))?.title,
            gigName: (id) => (this._currentGigId === id ? this._currentGigName : ''),
            selectionName: (id) => (this._atlasView?.focus?.id === id ? this._atlasView.focus.name : ''),
            playlistName: () => document.querySelector('#contentArea .op-name')?.firstChild?.textContent?.trim() || '',
        }));
    }

    _clearAllFilters() {
        this._healthFilter = null;
        this._soundIssuesOnly = false;
        this._activeCrateId = null;
        this._modifiedCrate = null;
        this.filterEngine.clearAll();
        return this._syncRoute();
    }

    _rememberRouteState() {
        return {};
    }

    navigate(route, { replace = false } = {}) {
        // Listen is a sheet over Collection, not a place of its own.
        if (route?.listen) {
            if (VIEWER) return undefined;
            if (headerProfile(this.currentView)?.listen) return openListenSheet(this);
            // Off the header views: `#/listen` opens Collection, and its route opens the sheet.
            location.hash = '#/listen';
            return undefined;
        }
        // On a phone a thing has no page: Info shows it over the place on screen (info-over.js).
        if (infoOver(this, phoneSubject(route, { phone: PHONE }))) return undefined;
        // Keep the short address, but stamp remembered defaults on its history
        // entry before later user choices overwrite localStorage.
        if (this._route) history.replaceState({ ...history.state, umm: this._routeState }, '', location.href);
        // Every way into a Collection tab opens it in the current mode; only `graph` given says otherwise.
        if (!VIEWER) route = withMode(route, { graphTabs: this._graphTabs, current: this._route?.graph && hasGraph(this._route.view) ? this._route.focus : null });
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

    /** Open the address bar's route. An old link (Map, Favorites, History, old
     *  graph and chart links) is rewritten in place, so the bar shows where you are. */
    _openHash() {
        this._arrive();
        let route = parseRoute(location.hash);
        // An old address (`#/favorites`, `#/history`) names no view: it opens in the current mode.
        // `#/listen` stays the Tracks table: its sheet would not survive a graph's opening pick.
        if (route.redirect && !route.listen && !VIEWER) route = withMode(route, { graphTabs: this._graphTabs });
        if (route.redirect) history.replaceState(history.state, '', buildRoute(route));
        return this._openRoute(route);
    }

    _syncRoute(patch = {}, { replace = false } = {}) {
        const route = { ...(this._route || { view: this.currentView || 'collection' }), ...patch };
        if (routeCarries(route, 'routeFilter')) route.filter = this._cloneFilterState(this.filterEngine.state);
        if (replace) {
            history.replaceState({ ...history.state, umm: this._routeState }, '', buildRoute(route));
            this._route = parseRoute(buildRoute(route));
            this._describePlace();
            return Promise.resolve();
        }
        return this.navigate(route);
    }

    /** Open a route. While it opens the panel knows a place is arriving: a change of place never
     *  opens or closes the slot (detail-panel.js `arriving`, `_selectionToSlot`). */
    async _openRoute(route) {
        const arriving = (this.panel.arriving = {});
        try { return await this._drawRoute(route); } finally { if (this.panel.arriving === arriving) this.panel.arriving = null; }
    }

    async _drawRoute(route) {
        // `#/listen` is Collection with the Listen sheet open; the sheet is not kept on the route.
        const { listen, ...rest } = route;
        route = rest;
        if ((VIEWER && isHiddenRoute(route)) || lacksRoute(route)) {
            history.replaceState(history.state, '', VIEWER_PROFILE.home);
            route = parseRoute(VIEWER_PROFILE.home);
        }
        // On a phone the address of a page opens Collection, with Info at full on its subject.
        const subject = phoneSubject(route, { phone: PHONE });
        if (subject) {
            route = parseRoute(buildRoute(placeFor(subject, { graph: this._graphTabs.graph })));
            history.replaceState(history.state, '', buildRoute(route));
        }
        const isStale = this._routeGuard.begin();
        this._collectionLoadGuard?.begin();
        const previous = this._route;
        // The right-hand slot lives in Collection, Explore and Discover; outside them Details closes and Gig hides.
        this.rightSlot.syncSection(sectionOf(route.view));
        const sameDiscover = DISCOVER_VIEWS.includes(route.view) && previous?.view === route.view;
        // The graph refocuses in place: a Collection graph, from any graph tab to any other (only
        // the lit kind changes), and Discover's Graph tab (no `tab`).
        const sameGraph = Boolean(route.graph && previous?.graph && hasGraph(route.view) && hasGraph(previous.view));
        const incremental = sameGraph || (sameDiscover && route.view === 'discover' && !route.tab && !previous?.tab);
        // A modal sheet belongs to the place it opened over.
        if (PHONE && previous && (previous.view !== route.view || Boolean(previous.graph) !== Boolean(route.graph))) closeModalSheets();
        // A phone's Info at full hides the place: a change of place brings it down to a third.
        if (PHONE && !subject && !incremental && previous && this.rightSlot.view.snap === 'full') this.rightSlot.open(this.rightSlot.view.tab, { to: 'third' });
        // Leaving a Collection graph (Grid, another view) keeps the map built behind the page.
        if (previous?.graph && !sameGraph) this._atlasView?.suspend();
        // The mode is what a tab with both views shows; Playlists and Charts leave it as it was.
        if (hasGraph(route.view)) {
            const next = rememberMode(this._graphTabs, route.view, route.graph);
            if (next !== this._graphTabs) writeGraphTabs(this._graphTabs = next);
        }
        if (routeCarries(route, 'routeFav') && scopeFor(route.view) === 'collection') this._lastCollectionFav = route.fav || undefined;
        this._route = route;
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
        this._currentGigId = route.view === 'gigs' ? route.id || null : null;
        const entities = { artist: 'loadArtistPageView', label: 'loadLabelPageView', tag: 'loadTagPageView', album: 'loadAlbumPageView', track: 'loadTrackPageView' };
        // A graph tab to another graph tab: the same map, now that tab's view.
        if (sameGraph && previous.view !== route.view) this.currentView = route.view;
        if (incremental) await this._atlasView?.applyRoute(route);
        else if (['playlists', 'gigs'].includes(route.view) && this.currentView === route.view && this._playlistsView) await this._playlistsView.render(document.getElementById('contentArea'), route);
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
        // A focused table row's node takes keyboard focus on the map (graph-mirror.js).
        if (this._keyFocusNext && route.graph) this._atlasView?.keyFocus(this._keyFocusNext);
        this._keyFocusNext = null;
        if (route.openQueue) { this.audioPlayer?.show?.(); this.queuePanel?.show?.(); }
        if (route.savedFilters) this._toggleBand(true);
        // Review's old Exploreme tab: Collection with the pinned Exploreme filter.
        if (route.exploreme) await this._loadPinnedFilter('exploreme');
        if (listen && !VIEWER) openListenSheet(this);
        else if (!headerProfile(route.view, { viewer: VIEWER })?.listen) closeListenSheet(this);
        this._routeState = this._rememberRouteState();
        history.replaceState({ ...history.state, umm: this._routeState }, '', location.href);
        this._describePlace();
        // Info is about what is in focus here: a row, else the page's subject, else nothing (page-info.js).
        const arrival = this._arrival;
        this._arrival = null;
        infoArrives(this, { fresh: arrival?.kind === 'new' });
        // Back, Forward or a reload: the place comes back as it was left (place-state.js).
        restorePlace(this, arrival?.kind === 'return' ? arrival.state : null);
        if (subject) {
            const id = route.graph ? mapIdOf(subject) : null;
            if (id) this._atlasView?.riseOn(id, { full: true }); else infoOver(this, subject, { full: true });
        }
        const label = route.name || (route.view === 'track' ? this._tracksCache?.find((t) => String(t.id) === route.id)?.title || route.id : route.view === 'gigs' && route.id ? this._currentGigName : VIEW_LABELS[route.view]);
        if (label) {
            // A filtered route is named by its filter in Recent (recentLabel).
            if (!serializeFilter(route.filter)) this._route.label = label;
            this._recordRecent(route, recentLabel(label, route.filter));
        }
    }

    _readRecentPlaces() {
        try { const recent = JSON.parse(localStorage.getItem('umm.recentPlaces') || '[]'); return Array.isArray(recent) ? recent : []; }
        catch (_) { return []; }
    }

    _recordRecent(route, label) {
        try { localStorage.setItem('umm.recentPlaces', JSON.stringify(pushRecent(this._readRecentPlaces(), { route, label }))); } catch (_) {}
    }

    async listGigsForGoList() {
        try { return await listGigs(this.integrationManager?.database, { sort: 'updatedAt' }); } catch (_) { return []; }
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
