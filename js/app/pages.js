// The pages: Settings, Similarity, Paths and Storage, and the artist, tag, track, album and
// label pages. Mixed into the app by app.js (mixin.js).
import LabelPage from '../label-page.js';
import ArtistPage from '../artist-page.js';
import TagPage from '../tag-page.js';
import AlbumPage from '../album-page.js';
import TrackPage from '../track-page.js';
import { renderSettingsView, settingsPage } from '../settings.js';
import AtlasView from '../graph/atlas-view.js';
import { PHONE } from '../phone.js';
import { VIEWER } from '../viewer-profile.js';
import { bpmBucket, withFacetToggled } from '../entity-links.js';
import StorageView from '../storage.js';
import { createStaleGuard } from '../stale-guard.js';
import { renderSimilarityTool } from '../similarity-tool.js';
import { discogsBlockHtml, foldersLineHtml, inboxCardHtml, otherImportsCardHtml, otherImportsCounts } from '../inbox-card.js';

export class PagesPart {
    async loadSettingsView(route = {}) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadSettingsViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadSettingsViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        const contentArea = document.getElementById('contentArea');
        // The Inbox and Other imports cards (the old Import view) come first.
        const database = this.integrationManager?.database;
        // Tracks come from the shared cache, so opening Settings doesn't refetch the library.
        const counts = await otherImportsCounts({
            getBandcampAccounts: () => this.integrationManager.getBandcampAccounts(),
            getSetting: (key) => database.getSetting(key),
            getTracks: () => this._rawTracks(),
        });
        if (isStale()) return;
        const discogsBlock = () => discogsBlockHtml({ ...counts, hasBackend: this.hasBackend, discogsAvailable: !!(this.hasBackend && this.backendServices?.discogs) });
        const other = otherImportsCardHtml({ ...counts, hasBackend: this.hasBackend, discogsAvailable: !!(this.hasBackend && this.backendServices?.discogs) });
        const page = settingsPage(route.section);
        await renderSettingsView(contentArea, {
            page,
            leadingHtml: (this.hasBackend ? inboxCardHtml() : '') + other,
            hasBackend: this.hasBackend,
            onDiscogsChanged: (status) => {
                this.backendServices = { ...this.backendServices, discogs: !!status?.connected };
                // Other imports' Discogs block follows the Discogs card on the same page.
                const block = document.getElementById('otherImportsDiscogs');
                if (block && !isStale()) { block.innerHTML = discogsBlock(); this._wireDiscogsImport(isStale); }
            },
            skins: this.skins,
            density: this.density,
            // A new word makes other tracks New: the map's and the table's caches are dropped.
            onNewWord: () => { this._dropTracks?.(); this._mergedCache = null; },
            database,
            notify: (message, type) => this.showNotification(message, type),
        });
        if (isStale()) return;
        this._setupCSVListeners();
        this._setupIngestUI();
        this._setupOtherImports(isStale);
        // ⌘K › Inbox lands on the Inbox card.
        if (route.section === 'inbox') document.getElementById('settingsInbox')?.focus?.({ preventScroll: true });
        if (this.hasBackend) this._fillIngestFolders(isStale);
        if (page === 'map') await this._openTuneMap(isStale);
    }

    /** Settings › Map on the Mac: the Collection map beside the page, Tune in its card (AtlasView dock). */
    async _openTuneMap(isStale) {
        const host = document.querySelector('[data-settings-tune]');
        if (!host || PHONE || VIEWER) return;
        document.querySelector('.main-content')?.classList.add('is-tune-page');
        await (this._atlasView ||= new AtlasView({ app: this })).dock(host);
        if (isStale()) return;
        document.getElementById('viewTitle').textContent = 'Settings';
        document.getElementById('viewSubtitle').textContent = '';
    }

    /** Leaving Settings › Map: Tune's panel closes and the map waits behind the next page. */
    _closeTuneMap() {
        document.querySelector('.main-content')?.classList.remove('is-tune-page');
        this._atlasView?.undock();
    }

    /** The Inbox card's folders line; any failure leaves it hidden. */
    async _fillIngestFolders(isStale) {
        try {
            const [paths, inbox] = await Promise.all(['/api/ingest/paths', '/api/ingest/inbox'].map(async (url) => {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`${url} ${res.status}`);
                return res.json();
            }));
            if (isStale()) return;
            const el = document.getElementById('ingestFolders');
            const html = foldersLineHtml(paths, inbox?.watcher);
            if (!el || !html) return;
            el.innerHTML = html;
            el.hidden = false;
        } catch (err) { console.warn('Settings: ingest folders unavailable', err); }
    }

    async loadSimilarityView() {
        document.getElementById('viewTitle').textContent = 'Map sources';
        document.getElementById('viewSubtitle').textContent = '';
        const contentArea = document.getElementById('contentArea');
        const fetchJson = async (path, init) => (await fetch(path, init)).json();
        try { await renderSimilarityTool(contentArea, { fetchJson }); } catch (err) {
            contentArea.innerHTML = `<div class="empty-state"><p>${this.escapeHtml(err.message)}</p></div>`;
        }
    }

    async loadStorageView() {
        const contentArea = document.getElementById('contentArea');
        if (!this.hasBackend) {
            document.getElementById('viewTitle').textContent = 'Storage';
            document.getElementById('viewSubtitle').textContent = 'Read-only library evidence';
            contentArea.innerHTML = '<div class="empty-state"><h3>Backend not running</h3><p>Start the server to scan and compare manifests.</p></div>';
            return;
        }
        if (!this.storageView) {
            this.storageView = new StorageView({
                notify: (message, type) => this.showNotification(message, type),
            });
        }
        await this.storageView.render(contentArea);
    }

    /** An object page opens: the view it leaves is put away, and the header keeps its search (the Go list; a page has no filter). */
    _enterPage(view) {
        this._teardownView(this.currentView);
        this.currentView = view;
        this._hideCollectionHeader();
        this.goList?.syncView({ ...this._route, view });
    }

    async loadArtistPageView(artistName) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadArtistPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadArtistPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!artistName) return;
        this._enterPage('artist');
        if (!this._artistPage) this._artistPage = new ArtistPage({ app: this });
        try {
            await this._artistPage.render(artistName);
            if (isStale()) return;
            this.renderCratesSidebar();
        } catch (err) {
            if (isStale()) return;
            console.error('Artist page failed:', err);
            const contentArea = document.getElementById('contentArea');
            if (contentArea) {
                // ‹ is the way back.
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p></div>`;
            }
        }
    }

    async loadTagPageView(tagName) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadTagPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadTagPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!tagName) return;
        // Same push-stack pattern as artist/label: only push from a restorable
        // origin view so tag→tag hops don't stack. Tag is not itself a

        this._enterPage('tag');
        if (!this._tagPage) this._tagPage = new TagPage({ app: this });
        try {
            await this._tagPage.render(tagName);
            if (isStale()) return;
            this.renderCratesSidebar();
        } catch (err) {
            if (isStale()) return;
            console.error('Tag page failed:', err);
            const contentArea = document.getElementById('contentArea');
            if (contentArea) {
                // ‹ is the way back.
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p></div>`;
            }
        }
    }

    async loadTrackPageView(trackId) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadTrackPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadTrackPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!trackId) return;
        this._enterPage('track');
        if (!this._trackPage) this._trackPage = new TrackPage({ app: this });
        try {
            await this._trackPage.render(trackId);
            if (isStale()) return;
            this.renderCratesSidebar();
        } catch (err) {
            if (isStale()) return;
            console.error('Track page failed:', err);
            const contentArea = document.getElementById('contentArea');
            if (contentArea) {
                // ‹ is the way back.
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p></div>`;
            }
        }
    }

    // BPM is a navigable object like artist or label: clicking one lands on
    // Collection filtered to that whole-number BPM bucket (124 → 124.00–124.99),
    // with the BPM slider left in place to widen from there.
    filterCollectionByBpm(bpm) {
        const bucket = bpmBucket(bpm);
        if (!bucket) return;
        const filter = this._cloneFilterState(this._filterScopes.collection || this._emptyFilterState());
        filter.bpmRange = bucket;
        return this.navigate({ view: 'collection', filter });
    }

    /** Collection's filter with that one year (a range replaces discrete years). */
    filterCollectionByYear(year) {
        const filter = this._cloneFilterState(this._filterScopes.collection || this._emptyFilterState());
        filter.yearRange = { min: year, max: year };
        filter.years = [];
        return this.navigate({ view: 'collection', filter });
    }

    /** Collection's filter with that one key. */
    filterCollectionByKey(key) {
        if (!key) return;
        const filter = this._cloneFilterState(this._filterScopes.collection || this._emptyFilterState());
        filter.keys = [key];
        return this.navigate({ view: 'collection', filter });
    }

    /** Collection's filter with a genre or subgenre toggled (entity-links.js `withFacetToggled`). */
    filterCollectionByFacet(cat, value, opts) {
        if (!value) return;
        const filter = withFacetToggled(this._cloneFilterState(this._filterScopes.collection || this._emptyFilterState()), cat, value, opts);
        return this.navigate({ view: 'collection', filter });
    }

    async loadAlbumPageView(albumName, artistName) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadAlbumPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadAlbumPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        // An address without its artist resolves it (album-page.js).
        if (!albumName) return;
        // Capture origin BEFORE we mutate currentView so back-restore lands
        // the user where they came from. Skip pushing on album→album hops.
        this._enterPage('album');
        if (!this._albumPage) this._albumPage = new AlbumPage({ app: this });
        try {
            await this._albumPage.render(albumName, artistName);
            if (isStale()) return;
            this.renderCratesSidebar();
        } catch (err) {
            if (isStale()) return;
            console.error('Album page failed:', err);
            const contentArea = document.getElementById('contentArea');
            if (contentArea) {
                // ‹ is the way back.
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p></div>`;
            }
        }
    }

    async loadLabelPageView(labelName) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadLabelPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadLabelPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!labelName) return;
        // Capture origin BEFORE we mutate currentView, so back-restore lands
        // the user where they came from (Collection, Discover, or Explore).
        // Skip pushing if we're already on a Label page (label→label hops).
        this._enterPage('label');
        if (!this._labelPage) this._labelPage = new LabelPage({ app: this });
        try {
            await this._labelPage.render(labelName);
            if (isStale()) return;
            this.renderCratesSidebar();
        } catch (err) {
            if (isStale()) return;
            console.error('Label page failed:', err);
            const contentArea = document.getElementById('contentArea');
            if (contentArea) {
                // ‹ is the way back.
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p></div>`;
            }
        }
    }
}
