// What the search field asks the app while a search is typed, and what it commits (go-list.js): the
// count a text would leave here, the rows it may pick from, a pick as the new centre, and the way back
// from a result with nothing in it. Mixed into UnifiedMusicApp (app.js).
import { hasGraph } from '../graph-tabs.js';
import { favoriteTrackFilter } from '../favorites-filter.js';
import { shownTracks } from '../new-tracks.js';
import { routeCarries } from '../header-profiles.js';
import { selectResults } from '../explore/results.js';
import { conditionsOf, filteredWith, tracksOfNode, unhide } from '../search-draft.js';
import { undoSteps } from '../undo-toast.js';

export class SearchPart {
    /** The tracks Collection holds before the filter: `rows` through ☆, `all` without it, and ☆'s marks. */
    async _searchRows() {
        const all = shownTracks(await this._allTracks(), { includeStashed: this._stashedOnly() }), fav = this._favRoute?.();
        await this._prepareRulesPass();
        if (!fav) return { all, rows: all, marks: null };
        const marks = await this.integrationManager.database.listMarks(fav);
        return { all, rows: all.filter(favoriteTrackFilter(marks)), marks };
    }

    /** The result `text` would leave on this view, Around and the facets kept; null where nothing counts one. */
    async draftResult(text) {
        const view = this.currentView, r = this._route;
        // Discover's own rows, from the answer it holds.
        if (view === 'discover') { const out = this.discoverResult({ draft: text }); return out ? { kind: out.kind, counts: { primary: out.rows.length } } : null; }
        if (!hasGraph(view)) return null;
        const { all, rows } = await this._searchRows();
        let eligible = filteredWith(this.filterEngine, rows, { search: text });
        if (view === 'collection') eligible = this._healthTracks(eligible, all);
        const input = this._exploreInput(view, { library: await this._allTracks(), eligible });
        if (!r?.focus) return selectResults(input);
        const out = await this.aroundScope().resolve(r.focus, input);
        return out?.state === 'resolved' ? out.result : null;
    }

    /** Is there anything here a search could stay within: Around, In view, ☆ or a facet? */
    searchConstrained() {
        const r = this._route;
        return hasGraph(this.currentView) && Boolean(r?.focus || r?.inView || this._favRoute?.() || this.filterEngine.hasActiveFiltersExcept('search'));
    }

    /** Enter on the typed text: it becomes the filter's text, one step back away. Empty takes it off. */
    commitSearch(text) {
        const value = String(text || '').trim();
        if ((this.filterEngine.state.search || '') === value) return undefined;
        this._healthFilter = null;
        this.filterEngine.setSearch(value);
        return this._syncRoute();
    }

    /** What hides a node here: { labels, change, fav }, or null. */
    async whatHides(id) {
        if (!hasGraph(this.currentView)) return null;
        const { all, marks } = await this._searchRows();
        return unhide(this.filterEngine, tracksOfNode(id, all), { marks });
    }

    /** A thing picked in the list becomes the centre of this view. `hidden` (Show match): what hid it goes in the same step. */
    exploreFrom(id, { hidden = null } = {}) {
        const { look: _l, inView: _i, limits: _m, ...rest } = this._route;
        if (hidden) {
            this.filterEngine.state = { ...this.filterEngine.state, ...hidden.change };
            this._activeCrateId = null;
        }
        const route = { ...rest, focus: id, filter: this._cloneFilterState(this.filterEngine.state), ...(hidden?.fav ? { fav: undefined } : {}) };
        if (!hidden) return this.navigate(route);
        const from = this._places.current?.();
        const out = this.navigate(route), at = this._places.current?.();
        // ⌘Z takes the filters and the centre back together, while this is still the place on screen.
        undoSteps.record({
            label: `${hidden.labels.join(', ')} removed`, ids: 0, quiet: () => true,
            undo: () => { if (!from || this._places.current?.()?.id !== at?.id) throw new Error('the place moved on'); this._places.back(); },
        });
        return out;
    }

    /** The one condition whose going leaves the fewest results above none: { key, label, clear, fav, count }, or null. */
    async wayBack() {
        const view = this.currentView;
        if (!hasGraph(view) || !routeCarries(this._route, 'routeFilter')) return null;
        const { all, rows } = await this._searchRows(), engine = this.filterEngine, library = await this._allTracks();
        const scope = this.aroundScope(), focus = this._route.focus;
        const count = async (eligible) => {
            const input = this._exploreInput(view, { library, eligible });
            const result = focus ? (await scope.resolve(focus, input))?.result : selectResults(input);
            return result?.counts.primary || 0;
        };
        const ways = [];
        for (const c of conditionsOf(engine.state)) ways.push({ ...c, count: await count(filteredWith(engine, rows, c.clear)) });
        if (rows !== all) ways.push({ key: 'fav', label: 'Favorites', clear: {}, fav: true, count: await count(engine.applyFilters(all)) });
        return ways.filter((w) => w.count > 0).sort((a, b) => a.count - b.count)[0] || null;
    }

    /** A press on the way back: that one condition goes, the rest stay. */
    takeWayBack(way) {
        this.filterEngine.state = { ...this.filterEngine.state, ...way.clear };
        return this._syncRoute(way.fav ? { fav: undefined } : {});
    }
}
