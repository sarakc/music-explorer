// The header over a Collection view: its controls, the Filter band and its pills, the filter
// line, the rules builder and the Grid | Graph switch. Mixed into the app by app.js (mixin.js).
// The markup comes from collection-header.js; this is the wiring. Clicks are delegated from
// #sectionTabs, #filterBand and #filterLine, bound once in setupEventListeners.
import AtlasView from '../graph/atlas-view.js';
import { listGigs } from '../gigs.js';
import { openFilterBuilder } from '../filter-builder.js';
import { describeRules, encodeRules, liftFlatState } from '../filter-rules.js';
import { exploreRouteFor } from '../track-actions.js';
import { patchHtml } from '../sections.js';
import { COLLECTION_VIEWS, activeConditionCount, bandHtml, bandRows, controlsHtml, filterLineHtml, filterLineModel, rangeLeft, savedChips, subtitleText, visibleControls, yearInputRange } from '../collection-header.js';
import { createBandPopovers } from '../band-popovers.js';
import { bandAnchor, createFloatingBand } from '../floating-band.js';
import { hasHeader, headerProfile } from '../header-profiles.js';
import { graphFocus, hasGraph, viewSwitchHtml } from '../graph-tabs.js';
import { VIEWER } from '../viewer-profile.js';
import { PHONE } from '../phone.js';
import { createFilterSheet } from '../filter-sheet.js';
import { graphFromTable, rowArtistIds } from '../graph-mirror.js';

// The band's built-in filters, after the saved ones' pinned slot.
export const PINNED_FILTERS = Object.freeze([
    { id: 'pinned:exploreme', name: 'Exploreme', pinned: true },
    { id: 'pinned:stashed', name: 'Stashed', pinned: true },
]);

// The band control a filter-line pill focuses; facets use `[data-filter-cat]`.
// Discrete years (`years`, an older link's) are edited in the Year range's inputs.
export const PILL_FOCUS = { bpm: '[data-bpm-min]', yearRange: '[data-year-min]', years: '[data-year-min]', camelot: '[data-camelot]', dateAdded: '[data-added-btn]', rules: '[data-edit-rules]' };

export class HeaderPart {
    /** Subtitle, tab controls, band and line for a view with a header profile
     *  (header-profiles.js). `subtitle` replaces the track count; `count` counts
     *  in place of `filtered`, for a view that lists no rows (a graph); `before` and
     *  `after` are the view's own controls, either side of Filter. */
    _renderCollectionHeader(view, { allTracks = [], filtered = [], count = null, bandCount = null, options = {}, unit = 'tracks', subtitle: subtitleOverride = null, before = '', after = '' } = {}) {
        this._headerArgs = { view, allTracks, filtered, count, bandCount, options, unit, subtitle: subtitleOverride, before, after };
        const profile = headerProfile(view, { viewer: VIEWER }) || {};
        const state = this.filterEngine.state;
        const esc = (s) => this.escapeHtml(s);
        const extra = this._filterLineExtras(view);
        const favOnly = this._favOnly();
        const scoped = this.filterEngine.hasActiveFilters() || extra.length > 0;

        const subtitle = document.getElementById('viewSubtitle');
        if (subtitle) subtitle.textContent = subtitleOverride ?? subtitleText({ total: allTracks.length, filtered: count ?? filtered.length, scoped, unit }) + (favOnly ? ` · ${this._favLabel()}` : '');

        // Playlists' switch is dimmed in _renderTabStrip.
        const viewSwitch = hasGraph(view) && this._route?.view === view ? viewSwitchHtml(Boolean(this._route.graph), { viewer: VIEWER }) : '';
        const filterCount = activeConditionCount(state) + extra.length;
        this._favShape = this._favMenuShape();
        this._header = { view, controls: controlsHtml({ favOnly, favLabel: this._favLabel(), favMenu: this._favShape.menu, filterCount, bandOpen: this._bandOpen, star: profile.star, menu: profile.menu, before, after, viewSwitch }) };
        this._renderTabStrip(view);
        if (VIEWER) this._atlasView?.syncFilterChip({ count: filterCount, open: this._bandOpen });

        // A saved filter that drifted is still the line's name, marked modified.
        const crateId = this._activeCrateId || this._modifiedCrate?.id || null;
        const modified = !this._activeCrateId && !!this._modifiedCrate;
        const crateName = (this._crates || []).find((c) => c.id === crateId)?.name || this._modifiedCrate?.name || '';

        const band = document.getElementById('filterBand');
        if (band) {
            const focused = band.contains(document.activeElement) ? document.activeElement : null;
            const focusSel = focused && ['data-filter-cat', 'data-bpm-min', 'data-bpm-max', 'data-year-min', 'data-year-max', 'data-camelot', 'data-added-btn', 'data-band-more']
                .filter((a) => focused.hasAttribute(a)).map((a) => `[${a}${focused.getAttribute(a) ? `="${focused.getAttribute(a)}"` : ''}]`)[0];
            band.hidden = !this._bandOpen;
            // The saved-filter menu belongs to a chip; it goes when the chips do.
            this._closeCrateMenu?.();
            // An open picker's facet keeps its button until the picker closes (onPickerClose repaints).
            const keep = this._bandPops?.openCat || null;
            const controlsFor = (k) => visibleControls(this._filterRows, state, k).filter((c) => !profile.hiddenControls?.includes(c));
            const shown = controlsFor(keep);
            const plain = bandRows(controlsFor(null), state);
            this._bandKept = keep && ![...plain.main, ...(this._bandMore ? plain.rest : [])].includes(keep) ? keep : null;
            band.innerHTML = !this._bandOpen ? '' : bandHtml({
                saved: profile.saved !== false,
                rules: profile.rules !== false,
                chips: savedChips([...(this._crates || []), ...(profile.pinned ? PINNED_FILTERS : [])], { activeCrateId: crateId, modified }),
                hasFilter: this.filterEngine.hasActiveFilters(),
                controls: shown,
                keep,
                options,
                state,
                matchMode: state.matchMode === 'any' ? 'any' : 'all',
                rulesMode: !!state.rules || !!state.invalidFilter,
                rulesSummary: this._rulesSummary(),
                more: this._bandMore,
                count: bandCount ?? (subtitleOverride === null ? count ?? filtered.length : null),
                unit,
                escapeHtml: esc,
            });
            // A facet button that left the row (its picker closed) hands focus to More.
            if (focusSel) (band.querySelector(focusSel) || (focused.matches('.facet-btn') ? band.querySelector('[data-band-more]') : null))?.focus();
        }

        const line = document.getElementById('filterLine');
        if (line) {
            const swatches = this._atlasView?._active ? this._atlasView.swatches() : null;
            const html = filterLineHtml(filterLineModel(state, { crateName, modified, extra, swatches }), { escapeHtml: esc });
            patchHtml(line, html);
            line.hidden = !html;
        }

        // Placed once the filter line is painted: in the viewer the line moves the map's chip.
        if (band) {
            // Over a map the band floats under Filter (floating-band.js); the table keeps it in the flow.
            const chip = bandAnchor(document, { viewer: VIEWER, phone: PHONE, graph: !!this._atlasView?._active });
            this._floatingBand ||= createFloatingBand({ doc: document, onClose: () => this._toggleBand(false) });
            this._floatingBand.sync({ band, chip, open: this._bandOpen });
            // On a phone the band is a sheet's content while Filter is open.
            if (PHONE) (this._filterSheet ||= createFilterSheet({ sheets: this.sheets, onClose: () => this._toggleBand(false) })).sync({ band, open: this._bandOpen });
            this._bandPops?.refresh(band);
        }
        this.gigPanel?.refreshFoot();
    }

    /** Rules mode's one-line summary in the band. */
    _rulesSummary() {
        const state = this.filterEngine.state;
        if (state.invalidFilter) return 'This filter link could not be read.';
        if (!state.rules) return '';
        const skipped = this.filterEngine.lastSkipped?.length || 0;
        const tooBig = encodeRules(state.rules) === null && !state.crateId;
        return [
            describeRules(state.rules),
            skipped ? `${skipped} rule${skipped === 1 ? '' : 's'} waiting for data` : '',
            tooBig ? 'too large for a link — save the filter' : '',
        ].filter(Boolean).join(' · ');
    }

    /** Repaint the header from the last render's data (band toggle, crate list). */
    _repaintCollectionHeader() {
        const args = this._headerArgs;
        if (args && hasHeader(this.currentView)) this._renderCollectionHeader(args.view, args);
    }

    /** Views without the header: no band, no line, no tab controls. */
    _hideCollectionHeader() {
        this._closeCrateMenu?.();
        this._headerArgs = null;
        this._header = null;
        this._bandOpen = false;
        this._bandPops?.close();
        this._floatingBand?.stop();
        this._filterSheet?.stop();
        this.gigPanel?.refreshFoot();
        for (const id of ['filterBand', 'filterLine']) {
            const el = document.getElementById(id);
            if (el) { el.hidden = true; el.innerHTML = ''; }
        }
    }

    /** Open or close the band. Closing it (Filter, Esc, a press outside it over a map) keeps what
     *  was typed in the BPM or Year pair it had focus in. */
    _toggleBand(open = !this._bandOpen) {
        const band = document.getElementById('filterBand');
        const active = document.activeElement;
        const pending = !open && this._bandOpen && band?.contains(active) ? this._bandRangeChange(rangeLeft(active, null), band) : null;
        this._bandOpen = !!open;
        this._repaintCollectionHeader();
        if (pending) this._applyFilterChange(pending);
    }

    /** The band's facet pickers and Added presets (band-popovers.js), made on first use. */
    _bandPopovers() {
        return (this._bandPops ||= createBandPopovers({
            doc: document,
            engine: this.filterEngine,
            apply: (fn) => this._applyFilterChange(fn),
            current: () => ({ options: this._headerArgs?.options || {}, state: this.filterEngine.state }),
            onMore: () => { this._bandMore = !this._bandMore; this._repaintCollectionHeader(); },
            // A facet kept in the row only while its picker was open leaves it now.
            onPickerClose: (cat) => { if (cat && cat === this._bandKept) queueMicrotask(() => this._repaintCollectionHeader()); },
            swatches: () => (this._atlasView?._active ? this._atlasView.swatches() : null),
        }));
    }

    /** Reload the current header view in place (no route change). */
    _reloadHeaderView() {
        const view = this.currentView;
        // A graph relights in place, Tracks' and Discover's included: the map stays.
        if (this._atlasView?._active) return this._atlasView.applyRoute(this._route);
        if (view === 'exploreme') return this.loadExploremeView();
        if (view === 'collection') return this.loadCollectionView();
        if (view === 'playlists' || view === 'gigs') return this._playlistsView?.refresh();
        if (COLLECTION_VIEWS.includes(view)) return this.loadIndexView(view);
        return this.loadView(view);
    }

    /** A filter change from the band or line: apply it and reload. Other
     *  conditions (health, sound issues) stay; each pill's × removes its own. */
    _applyFilterChange(fn) {
        fn();
        return this.loadView(this.currentView);
    }

    /** ☆/★: Collection keeps it in the route (`fav`); Explore Me, which has
     *  no route of its own, keeps it for the session. */
    /** Grid | Graph on a Collection tab (`v`): the same tab, ☆ and filter, in the other view. */
    _setGraphView(graph = !this._route?.graph) {
        const route = this._route;
        if (!route || !hasGraph(route.view) || Boolean(route.graph) === graph) return false;
        const { focus, graph: _g, ...rest } = route;
        if (!graph) {
            // The table marks the selection's rows; keyboard focus on the map goes to the first (graph-mirror.js).
            this._mirrorSwitch = { focus: Boolean(document.activeElement?.closest?.('#atlasHost')) };
            return this.navigate({ ...rest, graph: false });
        }
        // From the Tracks table: its selected rows, or its focused row, say where the map opens.
        const row = route.view === 'collection' ? document.activeElement?.closest?.('tr.library-table-row')?.dataset.trackId ?? null : null;
        const pick = route.view === 'collection'
            ? graphFromTable({ selected: this._selectedTrackIds, focusedId: row, remembered: graphFocus.get(route.view) })
            : { focus: graphFocus.get(route.view) || null, rows: null };
        (this._atlasView ||= new AtlasView({ app: this })).setRows(pick.rows ? rowArtistIds(pick.rows, this._tracksCache || []) : null);
        this._keyFocusNext = row != null && pick.focus ? pick.focus : null;
        return this.navigate({ ...rest, graph: true, focus: pick.focus || undefined });
    }

    _viewKey() {
        const route = this._route;
        if (hasGraph(route?.view)) return this._setGraphView() !== false;
        const page = ['artist', 'label', 'tag'].includes(route?.view) && exploreRouteFor({ type: route.view, name: route.name });
        if (page) this.navigate(page);
        return Boolean(page);
    }

    _onTabControlsClick(e) {
        const favBtn = e.target.closest('[data-fav-only]');
        if (favBtn) {
            if (this._favMenuShape().menu) this._openFavMenu(favBtn);
            else this._setFav(this._favOnly() ? undefined : this._favDefault());
            return true;
        }
        const sw = e.target.closest('[data-view-switch]');
        if (sw) { this._setGraphView(sw.dataset.viewSwitch === 'graph'); return true; }
        if (e.target.closest('[data-filter-toggle]')) { this._toggleBand(); return true; }
        const menuBtn = e.target.closest('[data-header-menu]');
        if (menuBtn) { this._openHeaderMenu(menuBtn); return true; }
        return false;
    }

    async _onBandClick(e) {
        if (this._bandPopovers().handleClick(e)) return;
        const chip = e.target.closest('[data-crate-id]');
        if (chip) {
            const id = chip.dataset.crateId;
            this._bandOpen = false;
            if (id.startsWith('pinned:')) await this._loadPinnedFilter(id.slice('pinned:'.length));
            else await this._loadCrate(id);
            return;
        }
        // A phone's Filter is a sheet: what opens a dialog closes the sheet first.
        if (PHONE && this._bandOpen && e.target.closest('[data-save-crate], [data-edit-rules], [data-clear-rules]')) this._toggleBand(false);
        if (e.target.closest('[data-save-crate]')) { this._onSaveCrate(); return; }
        if (e.target.closest('[data-update-crate]')) {
            const id = this._activeCrateId || this._modifiedCrate?.id;
            if (id) { this._modifiedCrate = null; await this._updateCrate(id); }
            return;
        }
        if (e.target.closest('[data-edit-rules]')) { this._openRulesBuilder(); return; }
        if (e.target.closest('[data-clear-rules]')) {
            const rules = this.filterEngine.state.rules;
            if (rules && !(await this._openGigConfirmModal({ title: 'Discard rules?', confirmLabel: 'Discard' }))) return;
            this._applyFilterChange(() => this.filterEngine.clearCategory('rules'));
        }
    }

    _onBandChange(e) {
        const t = e.target;
        if (t.matches('[data-camelot]')) {
            this._applyFilterChange(() => this.filterEngine.setCamelotCompatible(t.checked));
        }
    }

    /** What the band's BPM or Year pair (`range`) holds, as a filter change read now; null when it
     *  is the filter already or can't be read. Year: a range (an empty end takes the oldest or newest
     *  year present), empty clears. */
    _bandRangeChange(range, band) {
        const engine = this.filterEngine;
        if (range === 'bpm') {
            const read = (sel) => { const v = band.querySelector(sel)?.value; return v === '' || v == null ? null : Number(v); };
            const min = read('[data-bpm-min]');
            const max = read('[data-bpm-max]');
            const cur = engine.state.bpmRange;
            if ((cur?.min ?? null) === min && (cur?.max ?? null) === max) return null;
            return () => engine.setBpmRange(min, max);
        }
        if (range === 'year') {
            const next = yearInputRange(band.querySelector('[data-year-min]')?.value, band.querySelector('[data-year-max]')?.value, this._headerArgs?.options?.yearSpan);
            if (next === undefined) return null;
            const cur = engine.state.yearRange;
            if ((cur?.min ?? null) === (next?.min ?? null) && (cur?.max ?? null) === (next?.max ?? null)) return null;
            return () => engine.setYearRange(next?.min ?? null, next?.max ?? null);
        }
        return null;
    }

    /** Enter in the BPM or Year pair commits it. */
    _commitBandRange(range, band) {
        const change = this._bandRangeChange(range, band);
        if (change) this._applyFilterChange(change);
    }

    /** Focus left the BPM or Year pair: commit what it holds. When a press moved it (another band
     *  control), after that press's click, so the repaint does not swallow the click. */
    _leaveBandRange(range, band) {
        const change = this._bandRangeChange(range, band);
        if (!change) return;
        // The app makes `_afterPress` with the band's listeners, before any press.
        (this._afterPress || ((fn) => fn()))(() => this._applyFilterChange(change));
    }

    _onFilterLineClick(e) {
        if (e.target.closest('[data-clear-filters]')) { this._clearAllFilters(); return; }
        if (e.target.closest('[data-pill-more]')) { this._toggleBand(true); return; }
        const pill = e.target.closest('[data-pill-cat]');
        if (!pill) return;
        const { pillCat: cat, pillValue: value } = pill.dataset;
        if (e.target.closest('.x')) { this._removeLineCondition(cat, value); return; }
        this._toggleBand(true);
        const sel = PILL_FOCUS[cat] || `[data-filter-cat="${cat}"]`;
        const control = document.getElementById('filterBand')?.querySelector(sel);
        // A facet's pill opens its picker; a range's focuses its input.
        if (control?.matches?.('.facet-btn')) this._bandPopovers().handleClick({ target: control });
        else control?.focus();
    }

    async _removeLineCondition(cat, value) {
        const engine = this.filterEngine;
        if (cat === 'health') { this._healthFilter = null; return this.loadView(this.currentView); }
        if (cat === 'sound') { this._soundIssuesOnly = false; return this.loadView(this.currentView); }
        if (cat === 'match') {
            engine.setMatchMode('all');
            await this._saveMatchMode('all');
            return this.loadView(this.currentView);
        }
        if (cat === 'rules') {
            if (engine.state.rules && !(await this._openGigConfirmModal({ title: 'Discard rules?', confirmLabel: 'Discard' }))) return;
            return this._applyFilterChange(() => engine.clearCategory('rules'));
        }
        return this._applyFilterChange(() => {
            if (cat === 'bpm') engine.setBpmRange(null, null);
            else if (cat === 'yearRange') engine.setYearRange(null, null);
            else if (cat === 'camelot') engine.setCamelotCompatible(false);
            else if (cat === 'dateAdded') engine.setDateAddedRange(null);
            else if (cat === 'ids') engine.clearCategory(cat);
            else engine.toggleFilter(cat, value);
        });
    }

    async _openRulesBuilder() {
        const state = this.filterEngine.state;
        const all = await this._allTracks();
        const db = this.integrationManager?.database;
        const gigs = db ? await listGigs(db).catch(() => []) : [];
        openFilterBuilder({
            app: this, rules: state.rules || liftFlatState(state), options: this.filterEngine.getFilterOptions(all || []), gigs,
            onApply: (rules) => {
                this._healthFilter = null;
                this.filterEngine.setRules(rules);
                // Same view, same scope (an index's `within`, an open playlist), new filter.
                this._syncRoute();
            },
        });
    }
}
