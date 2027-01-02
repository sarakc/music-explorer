// The Collection view: loading it, its filter state and match mode, and the health
// filters. Mixed into the app by app.js (mixin.js).
import { favoriteTrackFilter } from '../favorites-filter.js';
import { describeRules } from '../filter-rules.js';
import { shownTracks } from '../new-tracks.js';
import { createStaleGuard } from '../stale-guard.js';
import { serializeFilter } from '../router.js';
import { scopeFor } from '../collection-header.js';
import { escapeHtml } from '../html.js';
import { supports, canEdit } from '../capabilities.js';
import { hasGraph, kindOfView } from '../graph-tabs.js';
import { AroundScope } from '../around-scope.js';
import { AtlasData, buildingText } from '../graph/atlas-data.js';
import { layersOf, limitsOf } from '../explore/layers.js';
import { wholeResult } from '../explore/results.js';
import { readSnapshot } from '../explore/snapshot.js';

// Collection-Health predicates. Always RB-only — Bandcamp shells aren't gaps to fix in Yate.
// Matches "Genre: Subgenre" — colon-separated with at least one non-empty side on each.
export const GENRE_COMPOSITE_RE = /^[^:]+:\s*[^:]+$/;

export const HEALTH_FILTERS = {
    missing_bpm:     { label: 'Missing BPM',      predicate: (t) => !t.bpm },
    missing_key:     { label: 'Missing key',      predicate: (t) => !t.tonality },
    missing_genre:   { label: 'Missing genre',    predicate: (t) => !(t.genre && t.genre.trim()) },
    malformed_genre: { label: 'Genre not "X: Y"', needs: 'genreParents', predicate: (t) => !!(t.genre && t.genre.trim()) && !GENRE_COMPOSITE_RE.test(t.genre.trim()) },
    untagged:        { label: 'Untagged',         predicate: (t) => (!Array.isArray(t.tags) || t.tags.length === 0) && !(t.comments && t.comments.trim()) },
    orphan_artist:   { label: 'Orphan artists',   predicate: (t, ctx) => !(t.label && t.label.trim()) && ctx.artistCounts.get((t.artist || '').toLowerCase()) === 1 },
    label_of_one:    { label: 'Label-of-one',     predicate: (t, ctx) => !!(t.label && t.label.trim()) && ctx.labelCounts.get(t.label.toLowerCase()) === 1 },
    missing_year:    { label: 'Missing year',     predicate: (t) => !t.year },
};

/** A health filter this library has: `Genre not "X: Y"` only where genres are written `Parent: Sub` (capabilities.js). */
export const healthFilter = (key) => {
    const f = key ? HEALTH_FILTERS[key] : null;
    return f && (!f.needs || supports(f.needs)) ? f : null;
};

export const buildHealthContext = (rbTracks) => {
    const artistCounts = new Map();
    const labelCounts = new Map();
    for (const t of rbTracks) {
        const a = (t.artist || '').toLowerCase();
        if (a) artistCounts.set(a, (artistCounts.get(a) || 0) + 1);
        const l = (t.label || '').toLowerCase();
        if (l) labelCounts.set(l, (labelCounts.get(l) || 0) + 1);
    }
    return { artistCounts, labelCounts };
};

// An In view this tab doesn't have: it lists nothing until it is let go.
const GONE = Object.freeze(new Set());

export class CollectionPart {
    // ── Collection View ──

    async loadCollectionView() {
        if (this._route?.view === 'collection' && serializeFilter(this._route.filter) !== serializeFilter(this.filterEngine.state)) return this._syncRoute();
        const viewTitle = document.getElementById('viewTitle');
        const contentArea = document.getElementById('contentArea');

        // Loads overlap whenever a second filter change lands while this one is
        // still awaiting IndexedDB. Each call clears `contentArea` and appends
        // its sections afterwards, so an older call that resumes late would
        // stack a stale table under the fresh one. Bail out after every await
        // once a newer load has begun.
        this._collectionLoadGuard ||= createStaleGuard();
        const loadIsStale = this._collectionLoadGuard.begin();
        const routeIsStale = this._routeIsStale || (() => false);
        const isStale = () => loadIsStale() || routeIsStale();

        viewTitle.textContent = 'Collection';

        // Resolve active-crate drift before rendering so the filter line sees it.
        await this._syncActiveCrateState();
        if (isStale()) return;
        // Read every favourites mark so the table's ☆ and ♡ render without
        // per-row async lookups.
        await this._refreshFavoritedTrackIds();
        await this._membershipIndex();
        if (isStale()) return;

        const [rawTracks] = await Promise.all([
            this._allTracks(),
            this._ensureSoundCheckData(),
        ]);
        if (isStale()) return;
        // ★: the tracks in the chosen collections, and every track by an artist or label in them.
        const favOnly = !!this._route?.fav && this._route.view === 'collection';
        let isFav = null;
        if (favOnly) {
            let favs = [];
            try { favs = await this.integrationManager.database.listMarks(this._route.fav); } catch (err) { console.warn('favorites unavailable', err); }
            if (isStale()) return;
            isFav = favoriteTrackFilter(favs);
        }
        const allTracks = shownTracks(rawTracks, { includeStashed: this._stashedOnly() }).filter((t) => !isFav || isFav(t));
        await this._prepareRulesPass();
        let filtered = this.filterEngine.applyFilters(allTracks);
        filtered = this._healthTracks(filtered, allTracks);
        const options = this.filterEngine.getNarrowedOptions(allTracks);
        // The rows are the shared result (explore/results.js): what Around and In view hold of these.
        const out = await this._explored('collection', { library: rawTracks, eligible: filtered, isStale, area: contentArea, header: () => this._renderCollectionHeader('collection', { allTracks, filtered, options, subtitle: '' }) });
        if (out?.stop || isStale()) return;
        filtered = out.result.tracks;

        this._renderCollectionHeader('collection', { allTracks, filtered, options, result: out.result });

        if (allTracks.length === 0 && !favOnly) {
            contentArea.innerHTML = `
                <div class="empty-state">
                    <h3>No music yet</h3>
                    <p>Import a Rekordbox XML or CSV to get started.</p>
                    <button class="btn" id="collectionGoImportBtn">Go to Inbox</button>
                </div>
            `;
            contentArea.querySelector('#collectionGoImportBtn')?.addEventListener('click', () => this.navigate({ view: 'settings', section: 'inbox' }));
            return;
        }

        contentArea.innerHTML = '';

        if (!this._distributionCollapsed) this._renderCollectionDistribution(filtered, contentArea);

        if (favOnly && !allTracks.length) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.innerHTML = '<p>No favorites yet.</p>';
            contentArea.appendChild(empty);
            return;
        }
        this._renderTable(filtered, contentArea);
        // Files column (P2.1): kick the bulk pair/drift fetch in the
        // background and patch dots in-place when it lands. Cached for 60s
        // so re-renders during a session don't re-fetch.
        this._ensureFilesPairData()
            .then(() => this._refreshFilesCells())
            .catch((err) => console.warn('files pair data load failed:', err));
    }

    /** Health narrows Tracks further, to Rekordbox's tracks that match its check (from Tools). */
    _healthTracks(filtered, allTracks) {
        const health = healthFilter(this._healthFilter);
        if (!health) return filtered;
        const own = (t) => t.source === 'rekordbox';
        const ctx = buildHealthContext(allTracks.filter(own));
        return filtered.filter((t) => own(t) && health.predicate(t, ctx));
    }

    /** Around, resolved (around-scope.js): one for the table, the map, Info and the queue. */
    aroundScope() { return (this._aroundScope ||= new AroundScope({ data: this.atlasData() })); }

    /** The map's data, shared by the map and everything that asks about Around. */
    atlasData() { return (this._atlasData ||= new AtlasData()); }

    /** What the address asks the shared result for on `view`, whatever is on screen (explore/results.js). */
    _exploreInput(view, { library = null, eligible = [] } = {}) {
        const r = this._route?.view === view ? this._route : null;
        return { kind: kindOfView(view), library, eligible, layers: layersOf(r), limits: limitsOf(r), snapshot: r?.inView ? readSnapshot(r.inView) || GONE : null };
    }

    /**
     * What `centre` connects to within what is let through here, for Connections in Info: Around's own
     * places when it is the centre, else `limits`. See AroundScope.resolve.
     */
    async connectionsOf(centre, limits = {}, opts = {}) {
        const view = this.currentView, map = this._atlasView;
        const { all, rows } = await this._searchRows();
        let eligible = all;
        if (map?._active && !map.discover && map._eligible) eligible = map._eligible;
        else if (hasGraph(view)) { eligible = this.filterEngine.applyFilters(rows); if (view === 'collection') eligible = this._healthTracks(eligible, all); }
        const input = { ...this._exploreInput(view, { library: all, eligible }), snapshot: null };
        return this.aroundScope().resolve(centre.id, { ...input, ...(this._route?.focus === centre.id ? {} : { limits }), ...opts });
    }

    /** The next page of one group of what connectionsOf gave. */
    connectionsPage(out, key) { const scope = this.aroundScope(); return scope.page(scope.keep(out.payload), key); }

    /** Around, its connections or a page of them changed: Info's list follows. */
    _repaintConnections() { this.panel?.repaintConnections?.(); }

    /**
     * `view`'s result within `eligible`: { result }. While Around resolves, `area` shows the loading
     * (and the map's build) under the header (`header()` draws it); a failed load shows its error with
     * a retry; a centre the server doesn't know leaves the address; an In view this tab doesn't have
     * says so and lists nothing until it is let go. Those return { stop: true }.
     */
    async _explored(view, { library = null, eligible = [], isStale = () => false, area = null, header = null } = {}) {
        const r = this._route?.view === view ? this._route : null, input = this._exploreInput(view, { library, eligible });
        const focus = r && hasGraph(view) ? r.focus : null;
        if (input.snapshot === GONE) {
            header?.();
            if (area) {
                area.innerHTML = '<div class="empty-state"><h3>In view selection unavailable</h3><button class="btn" data-inview-leave>Show all matches</button></div>';
                area.querySelector('[data-inview-leave]').addEventListener('click', () => this._leaveInView());
            }
            return { stop: true };
        }
        if (!focus) return { result: wholeResult(input) };
        const scope = this.aroundScope();
        const known = scope.known(focus, input);
        if (known) return known;
        if (!scope.has(focus)) {
            header?.();
            if (area) area.innerHTML = '<div class="empty-state around-state"><p>Loading</p></div>';
        }
        const out = await scope.resolve(focus, {
            ...input, isAlive: () => !isStale(),
            onBuilding: (pct) => { const p = area?.querySelector('.around-state p'); if (p) p.textContent = buildingText(pct); },
        });
        if (!out || isStale()) return { stop: true };
        if (out.state === 'resolved') return out;
        if (out.state === 'missing') {
            const { focus: _f, inView: _i, ...rest } = r;
            this.navigate(rest, { replace: true });
            return { stop: true };
        }
        if (area) {
            area.innerHTML = '<div class="empty-state"><h3>Error</h3><p>Connections unavailable.</p><button class="btn" data-around-retry>Retry</button></div>';
            area.querySelector('[data-around-retry]')?.addEventListener('click', () => this.loadView(view));
        }
        return { stop: true };
    }

    _cloneFilterState(s) {
        // Every array facet is `[...(s.key || [])]` so older persisted state
        // (crates, filter-scope caches) missing newer facets like `albums`
        // doesn't blow up on iteration.
        return {
            artists: [...(s.artists || [])],
            labels: [...(s.labels || [])],
            albums: [...(s.albums || [])],
            genres: [...(s.genres || [])],
            subgenres: [...(s.subgenres || [])],
            tags: [...(s.tags || [])],
            years: [...(s.years || [])],
            sources: [...(s.sources || [])],
            keys: [...(s.keys || [])],
            bpmRange: s.bpmRange ? { min: s.bpmRange.min, max: s.bpmRange.max } : null,
            yearRange: s.yearRange ? { min: s.yearRange.min, max: s.yearRange.max } : null,
            camelotCompatible: !!s.camelotCompatible,
            search: s.search || '',
            ids: s.ids ? { ids: [...s.ids.ids], label: s.ids.label } : null,
            dateAddedRange: s.dateAddedRange ? { ...s.dateAddedRange } : null,
            matchMode: s.matchMode === 'any' ? 'any' : 'all',
            rules: s.rules ? JSON.parse(JSON.stringify(s.rules)) : null,
            invalidFilter: !!s.invalidFilter,
            savedRules: s.savedRules || null,
            crateId: s.crateId || null,
        };
    }

    _emptyFilterState(matchMode = 'all') {
        return {
            artists: [], labels: [], albums: [], genres: [], subgenres: [], tags: [], years: [], sources: [],
            keys: [], bpmRange: null, yearRange: null, camelotCompatible: false,
            dateAddedRange: null, search: '', ids: null,
            matchMode: matchMode === 'any' ? 'any' : 'all',
            rules: null, invalidFilter: false, savedRules: null, crateId: null,
        };
    }

    /** Where Collection remembers all/any; other scopes keep it in their filter only. */
    _matchModeSettingKey() {
        const scope = this._route?.filterScope || scopeFor(this.currentView);
        return scope === 'collection' ? 'filter_match_mode_collection' : null;
    }

    async _saveMatchMode(mode) {
        const key = this._matchModeSettingKey();
        // The viewer keeps no settings: all/any lasts for the page.
        if (!key || !canEdit()) return;
        try { await this.integrationManager.database.saveSetting(key, mode); } catch (err) { console.error('persist matchMode failed', err); }
    }

    /** Conditions the line shows that the filter state does not hold. Health
     *  narrows only the Collection table, so only it shows it. */
    _filterLineExtras(view = this.currentView) {
        const state = this.filterEngine.state;
        const extra = [];
        if (state.rules || state.invalidFilter) {
            extra.push({ cat: 'rules', value: 'rules', label: state.invalidFilter ? 'Unreadable filter link' : describeRules(state.rules) });
        }
        if (state.ids) extra.push({ cat: 'ids', value: 'ids', label: state.ids.label || `${state.ids.ids.length} tracks` });
        if (view !== 'collection') return extra;
        const health = healthFilter(this._healthFilter)?.label;
        if (health) extra.push({ cat: 'health', value: this._healthFilter, label: `Health: ${health}` });
        return extra;
    }
}
