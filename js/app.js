// Unified — Collection intelligence and discovery
import PasteLink from './paste-link.js';
import { offline } from './offline/offline.js';
import { notOnDevice } from './offline/music.js';
import { wireSiteLinks, openSiteKey } from './site-links.js';
import IntegrationManager from '../integration-manager.js';
import FilterEngine from './filter-engine.js';
import ChartRenderer from './chart-renderer.js';
import ReleaseChecker from './release-checker.js';
import { SkinManager } from './skins.js';
import DensityManager from './density.js';
import DetailPanel from './detail-panel.js';
import './panel-release.js';
import './panel-outside.js';
import './panel-info.js';
import { closeNote, notesHost, showNote, undoToast, undoSteps } from './undo-toast.js';
import { undoKeyHere } from './undo-steps.js';
import { FavoriteMarks, STAR, markForKey } from './favorite-marks.js';
import { EnrichmentOrchestrator, DiscogsReleaseAdapter, MusicBrainzAdapter, FlacSidecarAdapter } from './enrichment.js';
import CrateManager from './crates.js';
import { watchPlayback } from './playback-watch.js';
import LabelGap from './label-gap.js';
import { ownershipStates } from './library-ownership.js';
import { watchArrivals } from './arrivals.js';
import { onGigsChanged } from './gigs.js';
import { createDiscogsQueueClient } from './discogs-queue-client.js';
import { BatchTagEditor } from './tag-editor.js';
import { TrackReviewController, TrackReviewDrawer } from './track-review.js';
import { PendingTagDiffs } from './pending-tag-diffs.js';
import { createUnhandledRejectionHandler } from './durable-read-errors.js';
import LocalAudioPlayer from './player.js';
import PlayQueueClient from './play-queue-client.js';
import { isStashedTrack } from './stash.js';
import { PlayHistory } from './play-history.js';
import QueuePanel from './queue-panel.js';
import { queueBesideInfo } from './queue-beside-info.js';
import { createStaleGuard } from './stale-guard.js';
import GoList from './go-list.js';
import { trackActions, gigShortcutRunOptions } from './track-actions.js';
import { installInfoButton } from './info-button.js';
import RightSlot from './right-slot.js';
import GigPanel from './gig-panel.js';
import WorkingStrip from './working-strip.js';
import { buildSoundStatusIndex } from './sound-check-status.js';
import { normalizeSort, readPlaylistSort, resolveColumnLayout, DEFAULT_PLAYLIST_SORT } from './collection-columns.js';
import { closeListenSheet, toggleListenSheet } from './listen.js';
import { escapeTarget, rangeLeft } from './collection-header.js';
import { createAfterPress } from './after-press.js';
import Preview from './preview.js';
import DiscoverPanel from './discover-panel.js';
import { hasGraph, readGraphTabs, MAP_HOME_HASH } from './graph-tabs.js';
import { escapeHtml } from './html.js';
import { VIEWER, VIEWER_PROFILE } from './viewer-profile.js';
import { loadCapabilities, onCapabilities, canEdit } from './capabilities.js';
import { onLost } from './unplayable.js';
import { PHONE, installPhone, installSheet } from './phone.js';
import { wireShiftDrag } from './shift-drag.js';
import { installNowPlaying } from './now-playing.js';
import { places } from './route-ledger.js';
import { capturePlace } from './place-state.js';
import { PlayerLinks } from './player-links.js';
import { PlayerTags } from './player-tags.js';
import { TabBar } from './tab-bar.js';
import { opened } from './opening.js';
import { fetchAhead, dropAhead } from './boot-ahead.js';
import { installPhoneRows } from './phone-rows.js';
import { installNewChoice } from './new-tracks.js';
import { SheetBack } from './sheet-back.js';
import { installHoverHints, installPressHints } from './hover-hint.js';
import { nodeKeyIntent } from './graph/node-play.js';
import { mixin } from './app/mixin.js';
import { LIBRARY_TABLE_COLUMNS } from './app/columns.js';
// The app's methods, one area each (js/app/; mixed in at the end of this file).
import { ViewsPart } from './app/views.js';
import { PagesPart } from './app/pages.js';
import { RoutingPart } from './app/routing.js';
import { TracksPart } from './app/tracks.js';
import { CollectionPart } from './app/collection.js';
import { HeaderPart } from './app/header.js';
import { ModesPart } from './app/modes.js';
import { DiscoverPart } from './app/discover.js';
import { SearchPart } from './app/search.js';
import { HeaderMenusPart } from './app/header-menus.js';
import { toggleKeys } from './keys-dialog.js';
import { FavoritesPart, FAV_ROUTE_VIEWS } from './app/favorites.js';
import { SavedFiltersPart } from './app/saved-filters.js';
import { TablePart } from './app/table.js';
import { TableEventsPart } from './app/table-events.js';
import { SelectionPart } from './app/selection.js';
import { FilesStatusPart } from './app/files-status.js';
import { TagWritesPart } from './app/tag-writes.js';
import { RowMenuPart } from './app/row-menu.js';
import { PlaybackPart } from './app/playback.js';
import { ChartsPart } from './app/charts.js';
import { ChartDrillPart } from './app/chart-drill.js';
import { setStartingLayers } from './explore/layers.js';
import { mergeView } from './explore/view-settings.js';
import { setStartingDensity } from './graph/density.js';
import { DistributionPart } from './app/distribution.js';
import { DuplicatesPart } from './app/duplicates.js';
import { ImportsPart } from './app/imports.js';
import { GigActionsPart } from './app/gig-actions.js';

class UnifiedMusicApp {
    constructor() {
        notesHost(); // there before the first note, so that one is spoken too
        this.integrationManager = null;
        this.currentView = 'collection';
        this.hasBackend = false;
        this.backendServices = {};
        this.storageView = null;
        this.filterEngine = new FilterEngine();
        // "Occurs under" for Genre and Subgenre is read from the whole library, in the table and on the map alike.
        this.filterEngine.setGenreLibrary(() => this._mergedCache || this._tracksCache);
        // Per-view saved filter state so filters in Collection don't leak into Charts or the map.
        // `discover` is also tracked so the "Open in Discover" jump can carry
        // non-chart-mappable filters (search, BPM, tags, etc.) into Discover's
        // subset without polluting Collection's scope.
        this._filterScopes = { collection: null, charts: null, graph: null };
        // Views built once this session: "Loading..." shows only the first time.
        this._builtViews = new Set();
        this._activeFilterScope = 'collection';
        // Collection header: the filter band is open for this session only.
        this._bandOpen = false;
        // More in the band (the controls behind it), for the session.
        this._bandMore = false;
        // Saved filters, refreshed by renderCratesSidebar for the band's chips.
        this._crates = [];
        this._includeStashed = false;
        this.chartRenderer = new ChartRenderer();
        this.releaseChecker = null;
        this._tracksCache = null;
        this._tracksLoad = null;
        this._mergedCache = null;
        this._dedupClusters = null;
        /** @type {{ key: string, dir: 'asc'|'desc' }[]} the primary sort, then the tie-break */
        this._tableSort = [];
        /** Every playlist table's sort (`playlist_table_sort`); empty is the playlist's own order. */
        this._playlistSort = [...DEFAULT_PLAYLIST_SORT];
        /** @type {Record<string, number>} column key → width in px */
        this._colWidths = {};
        /** Data-column order and hidden set; see collection-columns.js. */
        this._colLayout = resolveColumnLayout(null);
        // Leftmost album-art column visibility (P1.4). Default ON; persisted
        // to the IDB settings store as `collection_show_art_col`.
        this._showArtCol = true;
        // Ad-hoc Collection-Health predicate key. Cleared by any user filter touch.
        this._healthFilter = null;
        // Collection row selection for batch tagging.
        this._selectedTrackIds = new Set();
        this._lastSelectedIdx = null;
        this.batchTagEditor = null;
        // Discover-local chart cross-filter (P1.2). Each entry: { chart, value }.
        // Not synced to the global filter bar — explicitly deferred.
        // Restored from sessionStorage so it survives view switches within a session.
        this._discoverChartSelection = this._loadDiscoverChartSelection();
        // In-place chart drill (P1.5). One active drill at a time; not in IDB.
        this._discoverChartDrill = this._loadDiscoverChartDrill();
        // Per-chart sort mode ('count-desc' | 'alpha-asc' | 'count-asc') and
        // expanded state (false = cap at default top-N, true = cap at 30).
        // Restored from IDB settings in init() before first Discover render.
        this._chartSort = { genres: 'count-desc', labels: 'count-desc', years: 'count-desc', acquisition: 'count-desc' };
        this._chartExpanded = { genres: false, labels: false, years: false, acquisition: false };

        // Insights: the distribution strip above the table, aggregating the
        // filtered subset across 4 facets. Opened from ⋯ › Insights, session only.
        this._distributionCollapsed = true;
        this._distributionExpanded = { genres: false, labels: false, bpm: false, years: false };

        // Universal Go-further panel collapse on Collection. Persisted (`collection_go_further_collapsed`).
        this._collectionGoFurtherCollapsed = false;

        // Browser history owns navigation; entry state remembers implicit defaults.
        this._route = null;
        this._places = places();
        // The sheets Back closes before it steps back a place (a phone).
        this.sheets = new SheetBack();
        this._routeGuard = createStaleGuard();
        this.rightSlot = new RightSlot({ app: this });
        this.gigPanel = new GigPanel({ app: this, slot: this.rightSlot });
        this.panel = new DetailPanel({ app: this });
        if (!VIEWER) this.workingStrip = new WorkingStrip({ app: this, panel: this.gigPanel, slot: this.rightSlot });
        this.preview = new Preview({ app: this });
        this.discoverPanel = new DiscoverPanel({ app: this });
        wireSiteLinks(document);
        installHoverHints(document);
        installPressHints(document);
        // Info refills when it comes into view or the section changes: Collection and Gigs from
        // the focused row (a new section forgets the last one), the map from its focus.
        const fromRows = ({ sectionChanged }) => {
            if (this._route?.graph) return this._atlasView?.refreshPanel();
            if (sectionChanged) this._infoFocusedId = undefined;
            this._selectionToSlot();
        };
        this.panel.follow('collection', fromRows);
        this.panel.follow('gigs', fromRows);
        this.panel.follow('discover', () => this._atlasView?.refreshPanel());
        // The top bar's ⓘ (info-button.js).
        this.infoButton = installInfoButton(this);
        this._graphTabs = readGraphTabs();
        // Every favourites mark, for rows, Info, the player bar and the header (favorite-marks.js).
        this.marks = new FavoriteMarks({ database: () => this.integrationManager?.database });

        // Files column (P2.1). Map<absMp3Path, 'paired'|'mp3only'|'flaconly'|'drift'>
        // populated by /api/library/scan + /api/library/drift on first Collection
        // mount. `null` until the bulk data resolves; rows render a loading dot
        // until then. Per-row "Rescan" patches a single entry without refetching.
        this._filesPairMap = null;
        this._filesPairLoadedAt = 0;
        this._filesPairInflight = null;
        this._filesPopover = null;

        // Sound Check evidence is operational state read through the server,
        // not curation stored in SQLite. Clean tracks render no marker.
        this._soundStatusIndex = buildSoundStatusIndex();
        this._soundStatusLoadedAt = 0;
        this._soundStatusInflight = null;

        // One audio element lives outside #contentArea so playback survives
        // Collection sorts, filters, and navigation to detail/Prepare views.
        // The queue itself lives in SQLite (playback_queue) and survives reloads.
        this.audioPlayer = new LocalAudioPlayer({
            host: document.getElementById('localPlayerHost'),
            app: this,
            store: new PlayQueueClient(),
            history: new PlayHistory(),
            resolveTrack: (id) => this._trackById(id),
            // Next passes over stashed tracks; a direct click still plays one.
            // Offline it passes over what isn't on this device.
            skip: (id) => { const t = this._trackById(id); return isStashedTrack(t) || notOnDevice(t); },
            marks: VIEWER ? null : this.marks,
            visualize: VIEWER ? null : () => this.openVisualizer(),
            onStateChange: () => this._syncLocalPlayControls(),
        });
        // Which songs can't be played here changed: the queue lets go of them, and the table and map mark them.
        onLost(() => { this.audioPlayer.dropLost(); this._reloadHeaderView?.(); this._atlasView?._dirty?.(); });
        this.queuePanel = new QueuePanel({ host: this.audioPlayer.host, player: this.audioPlayer, app: this });
        queueBesideInfo({ slot: this.rightSlot, queuePanel: this.queuePanel, win: window });
        // The bar's cover, menu and Info following the music (player-links.js); the viewer has no player.
        if (!VIEWER) { this.playerLinks = new PlayerLinks({ app: this }); this.playerLinks.mount(this.audioPlayer.host); }
        // On a phone a tap on the bar opens Now playing, and the queue is part of it (now-playing.js).
        if (PHONE && !VIEWER) this.nowPlaying = installNowPlaying({ app: this, player: this.audioPlayer, queuePanel: this.queuePanel, sheets: this.sheets });
        // The bar's Tags (`t`): the playing track's Tags control above the bar; it and the queue panel take turns.
        if (!VIEWER) {
            this.playerTags = new PlayerTags({ app: this, player: this.audioPlayer, queuePanel: this.queuePanel });
            this.playerTags.mount();
            this.queuePanel.onShow = () => this.playerTags.close({ restoreFocus: false });
        }
        if (!VIEWER) window.addEventListener('pagehide', () => {
            this.audioPlayer.flushPosition();
            this.audioPlayer.leave();
        });
        // The connection is back, or the page is in view again: audio that stopped coming is asked for now.
        if (!VIEWER) {
            window.addEventListener('online', () => this.audioPlayer.retryNow());
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.audioPlayer.retryNow(); });
        }

        this.init();
    }

    async init() {
        try {
            // First of all, so the header is whole as soon as the app's code is here, whatever the data takes.
            const topBar = document.querySelector('.top-bar');
            if (topBar) this._mountTopBarControls(topBar);
            if (!VIEWER) offline.watch({ notify: (...a) => this.showNotification(...a), onAway: () => { this._reloadHeaderView?.(); this._atlasView?._dirty?.(); }, onSent: () => this._changesSent(), title: (id) => { const t = this._trackById(id); return t ? [t.title, t.artist].filter(Boolean).join(' · ') : String(id); } });
            await this.detectBackend();
            this.integrationManager = new IntegrationManager();
            await this.integrationManager.initialize({ health: this._health });
            await this.integrationManager.database.readSettings(); // one read for every setting below
            this.releaseChecker = new ReleaseChecker(this.integrationManager.database);
            this.enrichmentOrchestrator = new EnrichmentOrchestrator({
                database: this.integrationManager.database,
            });
            // Adapter priority (first-writer-wins): FLAC sidecar beats external
            // sources because the user's own rip tags are the authoritative truth;
            // Discogs covers year/country/catno/genre/style broadly; MusicBrainz
            // fills in the canonical release date / ISRC / MBIDs that Discogs
            // doesn't carry as cleanly.
            this.enrichmentOrchestrator.registerAdapter(new FlacSidecarAdapter());
            this.enrichmentOrchestrator.registerAdapter(new DiscogsReleaseAdapter());
            this.enrichmentOrchestrator.registerAdapter(new MusicBrainzAdapter());
            this.crateManager = new CrateManager(this.integrationManager.database);
            this._activeCrateId = null;
            // Set when a filter change drops an active crate. Shown as a pill so the
            // user can restore the crate's saved filters with one click.
            this._modifiedCrate = null;
            // The server's Discogs queue fetches in the background; this client only
            // says what is in focus and hears when a job lands. Failures are silent.
            this.discogsQueue = VIEWER ? null : createDiscogsQueueClient();
            this.labelGap = new LabelGap({ database: this.integrationManager.database, queue: this.discogsQueue, ownership: (releases) => ownershipStates(this, releases) });
            this._labelGapState = null;
            if (!VIEWER) this.batchTagEditor = new BatchTagEditor({
                database: this.integrationManager.database,
                pendingDiffs: new PendingTagDiffs(this.integrationManager.database),
                getSelectedTrackIds: () => this._selectedTrackIds,
                getAllTracks: () => this._tracksCache || [],
                onPreviewChanged: () => this._updateTablePreviews(),
                onCommitted: (result) => this._batchEdited(result),
            });
            if (!VIEWER) {
                await this.batchTagEditor.init();
                this.batchTagEditor.mount();
            }

            // Single-track tag review (P3.2c/d). Staged changes reach disk here
            // or through the batch apply (batch-confirm.js), never directly.
            if (!VIEWER) this.trackReview = new TrackReviewDrawer({
                confirm: (message) => this._openGigConfirmModal({
                    title: 'Discard staged changes',
                    message,
                    confirmLabel: 'Discard',
                }),
                controller: new TrackReviewController({
                    database: this.integrationManager.database,
                    pendingDiffs: new PendingTagDiffs(this.integrationManager.database),
                    // Tools' count in the section row and the tab-row Apply follow a stage, discard or write here.
                    onChanged: () => this._refreshStaged(),
                    onWritten: async () => {
                        this._dropTracks();
                        this._mergedCache = null;
                    },
                }),
                // A write's notification carries Undo (`writeStaged`); the rest are plain.
                notify: (message, tone, opts) => (opts?.action ? undoToast(message, opts.action.run, { type: tone, title: opts.title, redo: opts.redo, ids: opts.ids, key: opts.key }) : this.showNotification?.(message, tone, opts)),
                onClosed: async () => {
                    // The written value is already in IndexedDB; re-render so the
                    // table stops disagreeing with the file on disk.
                    if (this._tracksCache === null) {
                        if (this.currentView === 'collection') await this.loadCollectionView();
                    }
                },
            });
            this.trackReview?.mount();
            // What this library and this Mac support (capabilities.js); it also sets New's word.
            // The viewer's answer is worked out from its tracks (genres written `Parent: Sub`), with no request.
            if (VIEWER) await loadCapabilities({ tracks: await this._rawTracks().catch(() => []) });
            else { await loadCapabilities(); watchPlayback(); onCapabilities(() => this._capabilitiesChanged()); }
            this._includeStashed = (await this.integrationManager.database.getSetting('include_stashed')) === true;
            this._devTools ||= (await this.integrationManager.database.getSetting('dev_tools')) === true;
            const collMode = await this.integrationManager.database.getSetting('filter_match_mode_collection');
            // Restore Collection table sort + column order from persistent settings.
            // A stored key whose column is gone or no longer sorts is dropped.
            const sortableKeys = LIBRARY_TABLE_COLUMNS.filter((c) => c.sortable !== false).map((c) => c.key);
            this._tableSort = normalizeSort(await this.integrationManager.database.getSetting('collection_sort'), sortableKeys);
            this._playlistSort = readPlaylistSort(await this.integrationManager.database.getSetting('playlist_table_sort'), sortableKeys);
            // `table_columns` and `collection_sort` replace `collection_columns` and `collection_table_sort`,
            // which are deliberately not migrated: the 2026-12-29 defaults replace them.
            const savedColumns = await this.integrationManager.database.getSetting('table_columns');
            this._colLayout = resolveColumnLayout(savedColumns);
            // Tune's Neighborhood and Display, before the first address is read.
            this._savedView = mergeView(await this.integrationManager.database.getSetting('atlas_view'));
            setStartingLayers(this._savedView.neighborhood);
            setStartingDensity(this._savedView.display.density);
            const savedShowArt = await this.integrationManager.database.getSetting('collection_show_art_col');
            if (savedShowArt === false) this._showArtCol = false;
            // Discover chart per-card sort + expanded state.
            const ALLOWED_SORTS = new Set(['count-desc', 'alpha-asc', 'count-asc']);
            for (const id of ['genres', 'labels', 'years', 'acquisition']) {
                try {
                    const s = await this.integrationManager.database.getSetting(`discover_chart_sort_${id}`);
                    if (typeof s === 'string' && ALLOWED_SORTS.has(s)) this._chartSort[id] = s;
                    const e = await this.integrationManager.database.getSetting(`discover_chart_expanded_${id}`);
                    if (e === true) this._chartExpanded[id] = true;
                } catch (_) { /* ignore — keep defaults */ }
            }
            try {
                const gfCollapsed = await this.integrationManager.database.getSetting('collection_go_further_collapsed');
                if (gfCollapsed === true) this._collectionGoFurtherCollapsed = true;
            } catch (_) { /* keep defaults */ }
            this._filterScopes.collection = this._emptyFilterState(collMode === 'any' ? 'any' : 'all');
            this.filterEngine.state = this._cloneFilterState(this._filterScopes.collection);
            this.skins = new SkinManager();
            await this.skins.load();
            this.density = new DensityManager();
            this.density.load();
            try { await this.marks.load(); } catch (err) { console.warn('favorites unavailable', err); }
            document.addEventListener('favorites-changed', () => this._marksChanged());
            this.setupEventListeners();
            // Show › New: All, Hide or Only (new-tracks.js).
            installNewChoice(this);
            // The phone's bottom tab bar (phone.css shows it only on a phone).
            this.tabBar = new TabBar({ go: (tab) => this._goTab(tab), charts: () => this._goPlace({ view: 'charts' }), more: !VIEWER, sheets: this.sheets }).mount(document.body);
            onGigsChanged(() => { this._dropMembershipIndex(); this._dropFilterContext(); });
            await this._refreshStaged();
            this.renderCratesSidebar();
            if (!location.hash || location.hash === '#') history.replaceState(null, '', VIEWER ? VIEWER_PROFILE.home : MAP_HOME_HASH);
            if (!PHONE && !VIEWER) wireShiftDrag();
            if (PHONE) { installPhone(); installPhoneRows(); this._installInfoSheet(); this._installInfoBack(); }
            installSheet();
            if (!VIEWER) this._recallCollection();
            await this._openHash();
            opened();
            this._releasePresses?.();
            if (!VIEWER) offline.start();
            this.integrationManager.database.endSettingsRead();
            dropAhead();
            if (!VIEWER) this.gigPanel.load();
            if (!this.panel.kind) this.panel.clear();
            if (!VIEWER) this._restorePlayback();
            if (!VIEWER && canEdit()) watchArrivals({ app: this }); // the inbox's own window: the listening copy files nothing
            // B1: Ask the browser to persist this origin's storage so the OS
            // can't evict cached data under storage pressure.
            // Safe to call on every load — Chrome/Firefox only prompt once,
            // and a granted permission is a one-liner the user never sees again.
            if (navigator.storage?.persist) {
                navigator.storage.persist().catch(() => { /* non-fatal */ });
            }
        } catch (error) {
            opened();
            this.integrationManager?.database?.endSettingsRead();
            dropAhead();
            console.error('Failed to initialize:', error);
            this.showNotification('Failed to initialize app', 'error');
        }
    }


    async detectBackend() {
        this._health = null;
        try {
            const res = await fetchAhead('/api/health', { signal: AbortSignal.timeout(2000) });
            if (res.ok) {
                const data = await res.json();
                this._health = data;
                this.hasBackend = true;
                this.backendServices = data.services || {};
            }
        } catch {
            this.hasBackend = false;
        }
    }

    setupEventListeners() {
        window.addEventListener('hashchange', () => this._openHash());
        // The page going away (a reload, the tab closing) keeps the place it was on.
        window.addEventListener('pagehide', () => this._places.save(capturePlace(this)));
        // Durable reads (`getAllTracks()` and friends) now go over the network
        // to the server-owned SQLite database and can throw mid-session — a
        // dead route (`hashchange`), a server restart, SQLITE_BUSY past the
        // client timeout, a 413. Neither `hashchange` nor `navigate()`'s
        // callers await or catch `_openRoute()`, so without this the failure
        // surfaced as nothing: the previous view stayed on screen, unchanged,
        // with no indication anything went wrong. This does not call
        // `event.preventDefault()`, so the browser still logs the rejection.
        window.addEventListener('unhandledrejection', createUnhandledRejectionHandler((message, tone) => this.showNotification?.(message, tone)));
        // A page's own title (Map sources, Storage) names the place in the Mac's bar.
        const viewTitle = document.getElementById('viewTitle');
        if (viewTitle && this._placeCard) new MutationObserver(() => this._placeCard.sync({ title: viewTitle.textContent })).observe(viewTitle, { childList: true, characterData: true, subtree: true });
        document.getElementById('sectionTabs')?.addEventListener('click', (e) => {
            if (this._onTabControlsClick(e)) return;
            const tab = e.target.closest('a[data-view]');
            if (!tab) return;
            e.preventDefault();
            this._goToView(tab.dataset.view, tab.dataset.tab);
        });
        document.getElementById('placeControls')?.addEventListener('click', (e) => this._onTabControlsClick(e));
        const band = document.getElementById('filterBand');
        band?.addEventListener('click', (e) => this._onBandClick(e));
        band?.addEventListener('change', (e) => this._onBandChange(e));
        // BPM and Year commit when focus leaves their pair (or on Enter): From → To repaints nothing;
        // a press on another band control commits after its click. A field removed by a repaint
        // (Chrome sends it focusout) is not a commit. ↓ on a facet button opens its picker.
        this._afterPress = createAfterPress({ doc: document });
        // A range field entered is replaced by what is typed next.
        band?.addEventListener('focusin', (e) => { if (e.target.closest('.filter-bpm') && e.target.matches('input')) requestAnimationFrame(() => { if (document.activeElement === e.target) e.target.select(); }); });
        band?.addEventListener('focusout', (e) => {
            if (!e.target.isConnected || !band.contains(e.target)) return;
            const range = rangeLeft(e.target, e.relatedTarget);
            if (range) this._leaveBandRange(range, band);
        });
        band?.addEventListener('keydown', (e) => {
            if (this._bandPopovers().handleKey(e)) return;
            if (e.key === 'Escape' && this._dropRangeDraft(e.target, band)) { e.preventDefault(); e.stopPropagation(); return; }
            if (e.key === 'Enter' && e.target.matches('[data-bpm-min], [data-bpm-max]')) { e.preventDefault(); this._commitBandRange('bpm', band); }
            if (e.key === 'Enter' && e.target.matches('[data-year-min], [data-year-max]')) { e.preventDefault(); this._commitBandRange('year', band); }
        });
        // Right-click a saved-filter chip: rename, duplicate, update, delete.
        band?.addEventListener('contextmenu', (e) => {
            const chip = e.target.closest('[data-crate-id]');
            if (!chip || chip.dataset.crateId.startsWith('pinned:')) return;
            e.preventDefault();
            this._openCrateMenu(chip.dataset.crateId, chip);
        });
        document.getElementById('filterLine')?.addEventListener('click', (e) => this._onFilterLineClick(e));

        // Art images speculatively hit /api/library/art/ for local tracks.
        // When the request fails (no embedded art, or the file is no longer
        // at the stored path) swap the img for a muted placeholder span so
        // the surface never shows a broken-image icon. `data-art-fallback`
        // may carry the placeholder's class list; empty means table thumb.
        // Error events don't bubble, so this listener runs in capture phase.
        document.addEventListener('error', (e) => {
            const img = e.target;
            if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-art-fallback')) return;
            const placeholder = document.createElement('span');
            placeholder.className = img.getAttribute('data-art-fallback') || 'art-thumb art-placeholder';
            placeholder.setAttribute('aria-hidden', 'true');
            img.replaceWith(placeholder);
        }, true);

        if (!VIEWER) document.querySelector('[data-listen]')?.addEventListener('click', () => toggleListenSheet(this));
        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
            // The one search: typed text narrows the view, and the Go list under it goes (go-list.js).
            this.pasteLink = new PasteLink({ app: this, input: searchInput });
            this.goList = new GoList({ app: this, input: searchInput, pasteLink: this.pasteLink });
        }

        document.addEventListener('keydown', (e) => {
            // Chrome's autofill sends a keydown with no key.
            if (typeof e.key !== 'string') return;
            const target = e.target;
            const tag = target && target.tagName;
            const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable);
            const search = document.getElementById('searchInput');
            // ⌘K and `/` land in the search field (on the phone's graph and in the viewer, the map's Search chip opens it).
            if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                this.goList?.focus();
                return;
            }
            if (e.defaultPrevented) return;
            // An open playlist dialog owns the keys: its Esc must not also clear the selection it acts on.
            if (document.querySelector('.playlist-dialog[open]')) return;
            // ⌘Z and ⌘⇧Z: the tab's steps (undo-steps.js); in a text field they stay the browser's.
            const undoWay = undoKeyHere(e);
            if (undoWay) { e.preventDefault(); undoSteps[undoWay](); return; }
            // ⌘⇧L toggles the Listen sheet, but never behind an open modal.
            if (!VIEWER && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l'
                && !document.querySelector('.bte-root.bte-open, .tr-root.tr-open, .enrich-backdrop')) {
                e.preventDefault();
                toggleListenSheet(this);
                return;
            }
            if (target?.closest('.detail-panel')) return;
            if (!e.metaKey && !e.ctrlKey && !e.altKey && !isEditable && tag !== 'SELECT'
                && !document.querySelector('.bte-open, .tr-open, .enrich-backdrop')) {
                if (e.key.toLowerCase() === 'q') {
                    if (this._queueKey(e)) return;
                    if (e.shiftKey) {
                        const item = trackActions(this, this._actionTargetIds()).find((a) => a.id === 'queue');
                        if (item) { e.preventDefault(); item.run(); }
                    }
                    return;
                }
                // `t`: the player's Tags (Tagging keeps its own `t`, the playing row's Add tag…).
                if (e.key === 't' && !e.shiftKey && this._route?.view !== 'tagging' && this.playerTags?.toggle()) { e.preventDefault(); return; }
                // `]` collapses or expands the right-hand slot.
                if (e.key === ']' && this.rightSlot?.toggle()) { e.preventDefault(); return; }
                // `i`: Info, wherever the slot exists; a selection on the map has the bar's own `i`.
                if (e.key === 'i' && !e.shiftKey && !(this._atlasView?._active && this._atlasView.focus) && this.rightSlot?.toggleTab('details')) { e.preventDefault(); return; }
                // `g`: the gig panel, in the same slot by the same rules. The focus stays, so the next key acts on the same rows.
                if (e.key === 'g' && this.gigPanel?.toggle({ focus: false })) { e.preventDefault(); return; }
                // `p`: what the cover does (player-links.js): the playing track becomes the selection here, and Info opens on it.
                if (e.key === 'p' && !e.shiftKey && this.playerLinks?.press()) { e.preventDefault(); return; }
                // `s` on a table: the walk from its selection (the map's card has its own `s`).
                if (e.key === 's' && !e.shiftKey && this._walkKey?.()) { e.preventDefault(); return; }
                // `c`: Discover from the track in hand (discover-from.js).
                if (e.key === 'c' && this._discoverKey()) { e.preventDefault(); return; }
                // `v`: Grid | Graph on a Collection tab; on an object page, its node on the map.
                if (e.key === 'v' && this._viewKey()) { e.preventDefault(); return; }
                // `b`, `d`, `y`, `w`: Bandcamp, Discogs, YouTube, WhoSampled for what Info shows; on the graph
                // with Info closed, for what the map is on.
                const onMap = this._atlasView?._active && !this.rightSlot?.shows?.('details');
                if (['b', 'd', 'y', 'w'].includes(e.key) && (onMap ? this._atlasView.bar?.openSite(e.key) : openSiteKey(e.key, this.panel?.host))) { e.preventDefault(); return; }
                // `*`: ☆ on a Collection tab (one click, as the header's ☆ with one collection in use).
                if (e.key === '*' && FAV_ROUTE_VIEWS.includes(this._route?.view)) { e.preventDefault(); this._syncRoute({ fav: this._favOnly() ? undefined : this._favDefault() }); return; }
                if (['f', 'F', 'G', 'e', 'n'].includes(e.key)) {
                    // On the graph: `f` (☆) and `⇧F` (♡) mark an artist, album, label or tag itself; `e`, `n` are for tracks only.
                    const node = this._atlasView?._active ? this._graphKeyTarget()?.node : null;
                    const intent = node ? nodeKeyIntent(e.key.toLowerCase(), node) : 'tracks';
                    if (intent === 'none') { e.preventDefault(); return; }
                    if (intent === 'star') {
                        e.preventDefault();
                        if (node.name) this.marks.toggle(markForKey(e.key) || STAR, node.type, node.name).catch((err) => this.showNotification(`Favorite not saved: ${err?.message || err}`, 'error'));
                        return;
                    }
                    const key = e.key === 'F' ? '⇧F' : e.key === 'G' ? '⌘G' : e.key; // ⇧G is the same action's other target
                    const item = trackActions(this, this._actionTargetIds()).find((a) => a.key === key);
                    if (item) {
                        e.preventDefault();
                        item.run(item.id === 'gig' ? gigShortcutRunOptions(e.key) : undefined);
                        return;
                    }
                }
                if ((e.key === 'N' || e.key === 'P') && this.audioPlayer?.queue.current) {
                    e.preventDefault();
                    if (e.key === 'N') this.audioPlayer.next(); else this.audioPlayer.previous();
                    return;
                }
                // Space is play/pause only when nothing interactive has focus;
                // rows, buttons and fields keep their own Space behaviour.
                if (e.key === ' ' && !e.shiftKey && this.audioPlayer?.queue.current
                    && !target?.closest?.('a, button, input, select, textarea, summary, [tabindex], [role="button"], [role="row"], [role="option"]')) {
                    e.preventDefault();
                    this.audioPlayer.toggle();
                    return;
                }
            }
            if (e.key === '?' && !isEditable) { e.preventDefault(); toggleKeys(); return; }
            if (e.key === '/' && !isEditable) {
                if (this.goList?.focus()) e.preventDefault();
                return;
            }
            // ⌘[ / Ctrl+[ → back (mirrors browser + IDE conventions).
            if (e.key === '[' && (e.metaKey || e.ctrlKey) && !isEditable) {
                e.preventDefault();
                history.back();
                return;
            }
            if (e.key === ']' && (e.metaKey || e.ctrlKey) && !isEditable) {
                e.preventDefault();
                history.forward();
                return;
            }
            // ⌘G / Ctrl+G adds the selected tracks to the current gig's target playlist, in place of the browser's Find Next.
            if (e.key.toLowerCase() === 'g' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !isEditable
                && !document.querySelector('.bte-open, .tr-open, .enrich-backdrop')) {
                const item = trackActions(this, this._actionTargetIds()).find((a) => a.id === 'gig');
                if (item) { e.preventDefault(); item.run(gigShortcutRunOptions('⌘G')); }
                return;
            }
            // ⌘A / Ctrl+A → select every filtered track (not just the drawn rows).
            if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !isEditable) {
                const wrap = document.querySelector('.library-table-wrapper');
                const visible = this._lastRenderedVisible;
                if (wrap && Array.isArray(visible) && visible.length) {
                    e.preventDefault();
                    for (const t of visible) this._selectedTrackIds.add(t.id);
                    for (const row of wrap.querySelectorAll('tbody tr.library-table-row')) this._syncRowDomState(row, true);
                    this._updateSelectionBar(wrap);
                    return;
                }
            }
            if (e.key === 'Escape') {
                // Let the tag-editor's own Escape handler close it first;
                // don't also clear search in the background.
                if (document.querySelector('.bte-root.bte-open')) return;
                if (document.querySelector('.tr-root.tr-open')) return;
                // In-app modals (gig pickers, export confirms…) own Escape
                // while they are open; clearing the selection behind them
                // silently discards what the user was about to act on.
                if (document.querySelector('.enrich-backdrop')) return;
                // The order lives in escapeTarget (collection-header.js).
                const escTarget = escapeTarget({
                    fieldFocused: !!this.goList?.hasFocus(),
                    sheetOpen: !!this._listenView?.isOpen,
                    crateMenuOpen: !!this._closeCrateMenu,
                    pickerOpen: !!this._bandPops?.isOpen,
                    bandOpen: !!this._bandOpen,
                    slotExpanded: !!this.rightSlot && !this.rightSlot.view.collapsed && !this.rightSlot.atLine,
                    hasSelection: this._selectedTrackIds.size > 0,
                    hasAround: Boolean(this._route?.focus && hasGraph(this._route.view)),
                });
                // Over a map its open menu and its settings go before Info does, and a look after it.
                if (['slot', null, 'selection', 'around'].includes(escTarget) && this._atlasView?._active && this._atlasView.dismiss({ look: escTarget !== 'slot' })) { e.preventDefault(); return; }
                if (escTarget === 'field') { this.goList.escape(); return; }
                if (escTarget === 'sheet') { closeListenSheet(this); return; }
                if (escTarget === 'crate-menu') { this._closeCrateMenu(); return; }
                if (escTarget === 'picker') { this._bandPops.close(); return; }
                if (escTarget === 'band') {
                    this._toggleBand(false);
                    if (document.getElementById('filterBand')?.contains(document.activeElement)) document.activeElement.blur();
                    return;
                }
                // On the graph, the Esc after the slot collapses clears the focus.
                if (escTarget === 'slot') { this.rightSlot.escape(); return; }
                if (this._atlasView?._active && this._atlasView.handleEscape(e)) return;
                if (escTarget === 'selection') {
                    const wrap = document.querySelector('.library-table-wrapper');
                    this._selectedTrackIds = new Set();
                    this._lastSelectedIdx = null;
                    if (wrap) {
                        for (const row of wrap.querySelectorAll('tbody tr.library-table-row')) this._syncRowDomState(row, false);
                        this._updateSelectionBar(wrap);
                    }
                    return;
                }
                if (escTarget === 'around') { this._leaveAround(); return; }
                // Native <select> dropdown: blurring the focused select closes the popup.
                if (tag === 'SELECT') {
                    target.blur();
                    return;
                }
                // Nothing else took it: the newest note closes.
                if (!e.defaultPrevented && !target?.closest?.('input, textarea, [contenteditable="true"]') && !document.querySelector('dialog[open]') && closeNote()) e.preventDefault();
            }
        });
    }

    // ── Utilities ──

    escapeHtml(s) {
        return escapeHtml(s);
    }

    showNotification(message, type = 'info', { title = '', action = null } = {}) {
        showNote(message, { type, title, action, ...(type === 'error' ? {} : { ms: 3000 }) });
    }
}

mixin(UnifiedMusicApp,
    ViewsPart, PagesPart, RoutingPart, TracksPart,
    CollectionPart, HeaderPart, ModesPart, DiscoverPart, SearchPart, HeaderMenusPart, FavoritesPart,
    SavedFiltersPart, TablePart, TableEventsPart, SelectionPart,
    FilesStatusPart, TagWritesPart, RowMenuPart, PlaybackPart,
    ChartsPart, ChartDrillPart, DistributionPart, DuplicatesPart,
    ImportsPart, GigActionsPart,
);
const app = new UnifiedMusicApp();
window.app = app;
export default app;
