// The pages: Settings, Similarity, Paths and Storage, and the artist, tag, track, album and
// label pages. Mixed into the app by app.js (mixin.js).
import LabelPage from '../label-page.js';
import ArtistPage from '../artist-page.js';
import TagPage from '../tag-page.js';
import AlbumPage from '../album-page.js';
import TrackPage from '../track-page.js';
import { TOOLS_TITLE } from '../tools-nav.js';
import { renderSettingsView } from '../settings.js';
import { bpmBucket, withFacetToggled } from '../entity-links.js';
import StorageView from '../storage.js';
import { createStaleGuard } from '../stale-guard.js';
import { VIEW_LABELS } from '../router.js';
import { renderSimilarityTool } from '../similarity-tool.js';
import { discogsBlockHtml, foldersLineHtml, inboxCardHtml, otherImportsCardHtml, otherImportsCounts } from '../inbox-card.js';

export class PagesPart {
    /** Placeholder for section tabs whose content lands in a later step. */
    loadUnbuiltView(view) {
        const elsewhere = null;
        document.getElementById('viewTitle').textContent = VIEW_LABELS[view];
        document.getElementById('viewSubtitle').textContent = '';
        document.getElementById('contentArea').innerHTML = `<div class="empty-state"><p>Not built yet.</p>${elsewhere ? `<a href="#/${elsewhere[0]}">${elsewhere[1]}</a>` : ''}</div>`;
    }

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
        await renderSettingsView(contentArea, {
            leadingHtml: (this.hasBackend ? inboxCardHtml() : '') + other,
            hasBackend: this.hasBackend,
            onDiscogsChanged: (status) => {
                this.backendServices = { ...this.backendServices, discogs: !!status?.connected };
                // Other imports' Discogs block follows the Discogs card on the same page.
                const block = document.getElementById('otherImportsDiscogs');
                if (block && !isStale()) { block.innerHTML = discogsBlock(); this._wireDiscogsImport(isStale); }
            },
            skins: this.skins,
            database,
            notify: (message, type) => this.showNotification(message, type),
        });
        if (isStale()) return;
        this._setupCSVListeners();
        this._setupIngestUI();
        this._setupOtherImports(isStale);
        this._scrollToSettingsSection(route.section);
        if (this.hasBackend) this._fillIngestFolders(isStale);
    }

    /** Scroll a `?section=` card into view: Inbox by its id, the rest by their heading. */
    _scrollToSettingsSection(section) {
        if (!section) return;
        const card = section === 'inbox' ? document.getElementById('settingsInbox')
            : section === 'imports' ? document.getElementById('settingsOtherImports')
            : document.getElementById(section === 'appearance' ? 'appearanceTitle' : `settings${section[0].toUpperCase()}${section.slice(1)}Title`)?.closest('section');
        if (!card) return;
        card.scrollIntoView?.({ block: 'start' });
        if (card.hasAttribute('tabindex')) card.focus({ preventScroll: true });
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

    async loadPathsView() {
        document.getElementById('viewTitle').textContent = TOOLS_TITLE;
        document.getElementById('viewSubtitle').textContent = '';
        document.getElementById('contentArea').innerHTML = `
            <div class="import-section import-path-repair">
                <div class="import-actions">
                    <button type="button" class="btn btn-sm" id="pathRepairCheckBtn">Check paths</button>
                    <span class="import-status" id="pathRepairStatus" role="status"></span>
                </div>
                <div class="paths-report" id="pathRepairReport"></div>
            </div>`;
        this._wirePathRepair();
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

    async loadArtistPageView(artistName) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadArtistPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadArtistPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!artistName) return;
        this._teardownView(this.currentView);
        this.currentView = 'artist';
        document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
        this._hideCollectionHeader();
        document.querySelector('.search-container').style.display = 'none';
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
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p><button class="btn" id="artistPageBackBtn">Back to Collection</button></div>`;
                contentArea.querySelector('#artistPageBackBtn')?.addEventListener('click', () => this.loadView('collection'));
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

        this._teardownView(this.currentView);
        this.currentView = 'tag';
        document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
        this._hideCollectionHeader();
        document.querySelector('.search-container').style.display = 'none';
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
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p><button class="btn" id="tagPageBackBtn">Back to Collection</button></div>`;
                contentArea.querySelector('#tagPageBackBtn')?.addEventListener('click', () => this.loadView('collection'));
            }
        }
    }

    async loadTrackPageView(trackId) {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadTrackPageViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadTrackPageViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        if (!trackId) return;
        this._teardownView(this.currentView);
        this.currentView = 'track';
        document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
        this._hideCollectionHeader();
        document.querySelector('.search-container').style.display = 'none';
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
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p><button class="btn" id="trackPageBackBtn">Back to Collection</button></div>`;
                contentArea.querySelector('#trackPageBackBtn')?.addEventListener('click', () => this.loadView('collection'));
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
        if (!albumName || !artistName) return;
        // Capture origin BEFORE we mutate currentView so back-restore lands
        // the user where they came from. Skip pushing on album→album hops.
        this._teardownView(this.currentView);
        this.currentView = 'album';
        document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
        this._hideCollectionHeader();
        document.querySelector('.search-container').style.display = 'none';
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
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p><button class="btn" id="albumPageBackBtn">Back to Collection</button></div>`;
                contentArea.querySelector('#albumPageBackBtn')?.addEventListener('click', () => this.loadView('collection'));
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
        this._teardownView(this.currentView);
        this.currentView = 'label';
        document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
        this._hideCollectionHeader();
        document.querySelector('.search-container').style.display = 'none';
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
                contentArea.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${this.escapeHtml(err.message)}</p><button class="btn" id="labelPageBackBtn">Back to Collection</button></div>`;
                contentArea.querySelector('#labelPageBackBtn')?.addEventListener('click', () => this.loadView('collection'));
            }
        }
    }
}
