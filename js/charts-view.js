// Collection › Charts: the six collection charts as a full-width grid of cards.
// They count what Collection is narrowed to (its filter and ☆), named above them in the filter's own
// tokens; a press on one takes it off here. Selection (`sel`) and drill live in app.js.

import { mapAtlas } from './playlist-bars.js';
import { filterLineModel, placeLineHtml } from './collection-header.js';
import { favoriteTrackFilter } from './favorites-filter.js';
import { CHART_ORDER, loadedAtlas, renderChartCards, wireChartCards } from './charts.js';

const DRILL_LABELS = { genres: 'Genres', labels: 'Labels', years: 'Released', acquisition: 'Added' };

export default class ChartsView {
    constructor({ app }) {
        this.app = app;
        this._generation = 0;
    }

    async render(route) {
        const app = this.app;
        const generation = ++this._generation;
        document.getElementById('viewTitle').textContent = 'Collection';
        document.getElementById('viewSubtitle').textContent = '';
        const area = document.getElementById('contentArea');
        const [raw, favs] = await Promise.all([app._allTracks(),
            route?.fav ? Promise.resolve(app.integrationManager?.database?.listMarks?.(route.fav)).catch(() => []) : null]);
        if (generation !== this._generation) return;
        const isFav = route?.fav ? favoriteTrackFilter(favs) : null;
        const all = app._discoverBaseTracks(raw).filter((t) => !isFav || isFav(t));
        const scoped = app.getDiscoverSelectedTracks(all);
        const drill = app._discoverChartDrill;
        const tracks = drill?.levels?.length ? app._narrowTracksForDrill(drill.chartId, drill.levels, scoped) : scoped;
        const agg = app._computeChartAggregations(tracks);
        const crumbs = drill?.levels?.length
            ? `<div class="discover-drill-strip">${app._chartDrillBreadcrumbHtml(drill.chartId, drill.levels, DRILL_LABELS[drill.chartId] || drill.chartId)}</div>`
            : '';
        const cards = renderChartCards(app, agg, tracks, drill);
        area.innerHTML = `<div class="charts-view">${this._lineHtml(route, all.length)}${app._renderChartSelectionsRow(tracks.length, all.length)}${crumbs}<div class="discover-charts-strip charts-grid-view">${CHART_ORDER.map((id) => cards[id]).join('')}</div></div>`;
        area.querySelector('.filter-line-host')?.addEventListener('click', (e) => this._onLine(e));
        app._wireChartSelectionRow(area);
        app._wireChartDrillBreadcrumbs(area);
        wireChartCards(app, area, agg, tracks, drill);
        // The donut has the map's colours, once the map is read.
        if (!loadedAtlas(app)) mapAtlas(app).then((atlas) => { if (atlas && generation === this._generation) app.chartRenderer.recolour('discoverStripGenreChart'); });
        const open = route?.chart && area.querySelector(`[data-chart-card="${route.chart}"]`);
        if (open) {
            open.classList.add('is-open');
            open.scrollIntoView?.({ block: 'nearest' });
        }
    }

    /** What narrows Collection, as its line says it, with the count; '' for the whole collection. */
    _lineHtml(route, count) {
        const app = this.app, crates = app._crates || [], esc = (s) => app.escapeHtml(s);
        const extra = [...app._filterLineExtras('charts'), ...(route?.fav ? [{ cat: 'fav', value: 'fav', label: `${app._favLabel()} Favorites` }] : [])];
        const name = crates.find((c) => c.id === app._activeCrateId)?.name || app._modifiedCrate?.name || '';
        const model = filterLineModel(app.filterEngine.state, { crateName: name, modified: !app._activeCrateId, extra, max: Infinity });
        const html = placeLineHtml(model, { escapeHtml: esc, count });
        return html && `<div class="filter-line-host">${html}</div>`;
    }

    _onLine(e) {
        const app = this.app, pill = e.target.closest('[data-pill-cat]');
        if (e.target.closest('[data-clear-filters]')) app._clearAllFilters();
        else if (pill?.dataset.pillCat === 'fav') app._syncRoute({ fav: undefined });
        else if (pill) app._removeLineCondition(pill.dataset.pillCat, pill.dataset.pillValue);
    }

    teardown() { this._generation++; }
}
