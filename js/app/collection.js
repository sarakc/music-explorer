// The Collection view: loading it, its filter state and match mode, Exploreme, and the health
// filters. Mixed into the app by app.js (mixin.js).
import { favoriteTrackFilter } from '../favorites-filter.js';
import { describeRules } from '../filter-rules.js';
import { collectionTracks, exploremeTag, exploremeTracks } from '../stash.js';
import { createStaleGuard } from '../stale-guard.js';
import { serializeFilter } from '../router.js';
import { collectSoundQualityTagProposals } from '../sound-quality-tags.js';
import { scopeFor } from '../collection-header.js';
import { escapeHtml } from '../html.js';
import { VIEWER } from '../viewer-profile.js';
import { supports } from '../capabilities.js';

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
        const allTracks = collectionTracks(rawTracks, { includeExploreme: this._includeExploreme, includeStashed: this._stashedOnly() }).filter((t) => !isFav || isFav(t));
        await this._prepareRulesPass();
        let filtered = this.filterEngine.applyFilters(allTracks);
        // Health filter narrows further to RB-only tracks matching a predicate from the Discover card.
        if (healthFilter(this._healthFilter)) {
            const rbOnly = filtered.filter((t) => t.source === 'rekordbox');
            const ctx = buildHealthContext(allTracks.filter((t) => t.source === 'rekordbox'));
            filtered = rbOnly.filter((t) => healthFilter(this._healthFilter).predicate(t, ctx));
        }
        if (this._soundIssuesOnly) filtered = filtered.filter((track) => this._trackHasSoundIssue(track));
        const options = this.filterEngine.getNarrowedOptions(allTracks);

        // Read by the ⋯ menu's Sound issues and Tag replacements entries,
        // which stand in for the old toggles-row buttons until Tools phase 3.
        this._soundTagProposals = this._soundStatusAvailable
            ? collectSoundQualityTagProposals(this._tracksCache || allTracks, this._soundStatusIndex)
            : [];

        this._renderCollectionHeader('collection', { allTracks, filtered, options });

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

    /** Where Collection and Exploreme remember all/any; other scopes keep it in their filter only. */
    _matchModeSettingKey() {
        const scope = scopeFor(this.currentView);
        return scope === 'collection' || scope === 'exploreme' ? `filter_match_mode_${scope}` : null;
    }

    async _saveMatchMode(mode) {
        const key = this._matchModeSettingKey();
        // The viewer keeps no settings: all/any lasts for the page.
        if (!key || VIEWER) return;
        try { await this.integrationManager.database.saveSetting(key, mode); } catch (err) { console.error('persist matchMode failed', err); }
    }

    // ── Explore view ──

    async loadExploremeView() {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadExploremeViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadExploremeViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        const viewTitle = document.getElementById('viewTitle');
        const contentArea = document.getElementById('contentArea');

        viewTitle.textContent = 'Explore';

        const rawTracks = await this._allTracks();

        if (isStale()) return;
        await this._refreshFavoritedTrackIds();
        if (isStale()) return;
        // ★: the tracks in the chosen collections, and every track by an artist or label in them.
        let isFav = null;
        if (this._exploremeFavOnly) {
            let favs = [];
            try { favs = await this.integrationManager.database.listMarks(this._exploremeFavOnly); } catch (err) { console.warn('favorites unavailable', err); }
            if (isStale()) return;
            isFav = favoriteTrackFilter(favs);
        }
        const allTracks = exploremeTracks(rawTracks).filter((t) => !isFav || isFav(t));
        const filtered = this.filterEngine.applyFilters(allTracks);

        const options = this.filterEngine.getNarrowedOptions(allTracks);

        this._renderCollectionHeader('exploreme', { allTracks, filtered, options, unit: 'tracks to get to know' });

        if (allTracks.length === 0) {
            contentArea.innerHTML = `
                <div class="empty-state">
                    <h3>Nothing tagged <code>${escapeHtml(exploremeTag() || '')}</code> yet</h3>
                    <p>Add <code>${escapeHtml(exploremeTag() || '')}</code> to a Rekordbox track's comments to see it here.</p>
                </div>
            `;
            return;
        }

        contentArea.innerHTML = '';

        this._renderTable(filtered, contentArea);
    }

    /** Conditions the line shows that the filter state does not hold. Health and
     *  Sound issues narrow only the Collection table, so only it shows them. */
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
        if (this._soundIssuesOnly) extra.push({ cat: 'sound', value: '1', label: 'Sound issues' });
        return extra;
    }
}
