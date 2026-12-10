// Charts' selections and drill-down: what is picked on a chart, the drill path in the address,
// and the chart menu. Mixed into the app by app.js (mixin.js).
import { isExploremeTrack, isStashedTrack } from '../stash.js';
import { buildRoute } from '../router.js';
import { primaryGenreTokensTrack, subgenreTokensTrack } from './genre-tokens.js';

// Discover chart drill-down (P1.5) — single active drill, sessionStorage-backed.
export const DISCOVER_DRILL_STORAGE_KEY = 'discover_chart_drill';

export const GENRE_DRILL_APPEND_KIND = ['genre', 'subgenre', 'tag', 'glabel', 'gartist'];

export class ChartDrillPart {
    _addDiscoverChartSelection(chart, value) {
        if (value == null || value === '') return;
        const exists = this._discoverChartSelection.some((s) => s.chart === chart && s.value === value);
        if (exists) return;
        this._discoverChartSelection.push({ chart, value });
        this._saveDiscoverChartSelection();
        this._closeDiscoverChartMenu();
        this._syncRoute({ sel: this._discoverChartSelection });
    }

    // Translate the current Collection filterEngine state into a Discover view:
    //   - chart-mappable facets (genres, labels, years) → discoverChartSelection
    //     entries (one per value, preserving the existing {chart, value} shape).
    //   - everything else (search, BPM, date range, tags, subgenres, artists,
    //     sources, keys) → cached into _filterScopes.explore so the Discover
    //     subset matches even though those facets aren't chart-pillable.
    _openCurrentFilterInDiscover() {
        if (!this.filterEngine.hasActiveFilters()) return;
        const live = this.filterEngine.state;

        // Build the chart selection from chart-mappable facets.
        const sel = [];
        for (const v of live.genres || []) sel.push({ chart: 'genres', value: String(v) });
        for (const v of live.labels || []) sel.push({ chart: 'labels', value: String(v) });
        for (const v of live.years || []) sel.push({ chart: 'years', value: String(v) });
        this._discoverChartSelection = sel;
        this._saveDiscoverChartSelection();

        // Everything else survives via the Discover filter scope so the same
        // subset is in view, even though those facets won't appear as pills.
        // Strip chart-mapped facets so they don't double-filter on top of the
        // chart selection (which already enforces them).
        const scoped = this._cloneFilterState(live);
        scoped.genres = [];
        scoped.labels = [];
        scoped.years = [];
        this._filterScopes.charts = scoped;

        this.navigate({ view: 'charts', filter: scoped, sel });
    }

    _removeDiscoverChartSelection(index) {
        this._discoverChartSelection.splice(index, 1);
        this._saveDiscoverChartSelection();
        this._closeDiscoverChartMenu();
        this._syncRoute({ sel: this._discoverChartSelection });
    }

    _clearDiscoverChartSelection() {
        const hadSel = this._discoverChartSelection.length > 0;
        const hadCarriedFilter = this._activeFilterScope === 'charts'
            && this.filterEngine.hasActiveFilters();
        const hadDrill = !!(this._discoverChartDrill && this._discoverChartDrill.levels?.length);
        if (!hadSel && !hadCarriedFilter && !hadDrill) return;
        this._discoverChartSelection = [];
        this._saveDiscoverChartSelection();
        this._clearDiscoverChartDrill();
        // Also clear any non-pill filters that rode along from "Dig from this"
        // so the user has a single Reset-to-zero gesture on the chart row.
        if (hadCarriedFilter) {
            this.filterEngine.clearAll();
            this._filterScopes.charts = this._emptyFilterState();
        }
        this._closeDiscoverChartMenu();
        this._syncRoute({ sel: this._discoverChartSelection });
    }

    // sessionStorage-backed — ephemeral exploration state, scoped to this tab.
    _loadDiscoverChartSelection() {
        const ALLOWED_CHARTS = new Set(['genres', 'labels', 'artists', 'years', 'acquisition']);
        try {
            const raw = sessionStorage.getItem('discover_chart_selection');
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            // Strict shape check: reject entries from a stale storage schema so we
            // never surface a pre-existing selection (e.g. a pre-fix "Reggae")
            // that would silently AND with a new click like "Electronic".
            return parsed.filter((s) =>
                s && typeof s === 'object'
                && ALLOWED_CHARTS.has(s.chart)
                && typeof s.value === 'string' && s.value.length > 0,
            );
        } catch { return []; }
    }

    _saveDiscoverChartSelection() {
        try {
            sessionStorage.setItem('discover_chart_selection', JSON.stringify(this._discoverChartSelection || []));
        } catch (e) { console.error('persist chart selection failed', e); }
    }

    /** Raw library rows → Discover “dig slice”: exclude Explore Me, optionally apply Discover filter scope. */
    _discoverBaseTracks(rawTracks) {
        let tracks = rawTracks.filter((t) => !isExploremeTrack(t) && !isStashedTrack(t));
        if (this._activeFilterScope === 'charts' && this.filterEngine.hasActiveFilters()) {
            tracks = this.filterEngine.applyFilters(tracks);
        }
        return tracks;
    }

    _loadDiscoverChartDrill() {
        const ALLOW_CHART = new Set(['genres', 'labels', 'years', 'acquisition']);
        try {
            const raw = sessionStorage.getItem(DISCOVER_DRILL_STORAGE_KEY);
            if (!raw) return null;
            const o = JSON.parse(raw);
            if (!o || typeof o !== 'object' || !ALLOW_CHART.has(o.chartId)) return null;
            if (!Array.isArray(o.levels)) return null;
            const levels = o.levels.filter((l) => l && typeof l === 'object'
                && typeof l.k === 'string' && typeof l.v === 'string' && l.v.length > 0);
            if (!levels.length) return null;
            return { chartId: o.chartId, levels };
        } catch {
            return null;
        }
    }

    _saveDiscoverChartDrill() {
        try {
            if (!this._discoverChartDrill || !this._discoverChartDrill.levels?.length) {
                sessionStorage.removeItem(DISCOVER_DRILL_STORAGE_KEY);
            } else {
                sessionStorage.setItem(DISCOVER_DRILL_STORAGE_KEY, JSON.stringify(this._discoverChartDrill));
            }
        } catch (e) { console.error('persist chart drill failed', e); }
        // Each drill step is a history entry on Charts' address.
        if (this.currentView === 'charts' && this._route?.view === 'charts') {
            const drill = this._discoverChartDrill?.levels?.length ? { chartId: this._discoverChartDrill.chartId, levels: this._discoverChartDrill.levels.map((l) => ({ ...l })) } : undefined;
            const next = { ...this._route, drill };
            if (buildRoute(next) !== buildRoute(this._route)) {
                // A new entry, one deeper for Back: the record stamps it as its own step.
                history.pushState(history.state, '', buildRoute(next));
                this._places.pushed();
                this._route = next;
                this._describePlace();
            }
        }
    }

    _clearDiscoverChartDrill() {
        this._discoverChartDrill = null;
        this._saveDiscoverChartDrill();
    }

    _narrowTracksForDrill(chartId, levels, parentTracks) {
        let t = parentTracks;
        if (chartId === 'genres') {
            for (const lev of levels) {
                if (lev.k === 'genre') {
                    t = t.filter((tr) => primaryGenreTokensTrack(tr).includes(lev.v));
                } else if (lev.k === 'subgenre') {
                    t = t.filter((tr) => subgenreTokensTrack(tr).includes(lev.v));
                } else if (lev.k === 'tag') {
                    const want = lev.v.toLowerCase();
                    t = t.filter((tr) => Array.isArray(tr.tags)
                        && tr.tags.some((tg) => String(tg || '').toLowerCase() === want));
                } else if (lev.k === 'glabel') {
                    t = t.filter((tr) => (tr.label || '').trim() === lev.v);
                } else if (lev.k === 'gartist') {
                    t = t.filter((tr) => (tr.artist || '').trim() === lev.v);
                }
            }
        } else if (chartId === 'labels') {
            for (const lev of levels) {
                if (lev.k === 'label') {
                    t = t.filter((tr) => (tr.label || '').trim() === lev.v);
                } else if (lev.k === 'lartist') {
                    t = t.filter((tr) => (tr.artist || '').trim() === lev.v);
                }
            }
        } else if (chartId === 'years') {
            for (const lev of levels) {
                if (lev.k === 'year') {
                    t = t.filter((tr) => String(tr.year) === lev.v);
                } else if (lev.k === 'yr_label') {
                    t = t.filter((tr) => (tr.label || '').trim() === lev.v);
                }
            }
        } else if (chartId === 'acquisition') {
            for (const lev of levels) {
                if (lev.k === 'month') {
                    t = t.filter((tr) => (tr.date_added || '').slice(0, 7) === lev.v);
                } else if (lev.k === 'm_label') {
                    t = t.filter((tr) => (tr.label || '').trim() === lev.v);
                }
            }
        }
        return t;
    }

    /**
     * Build the next drill view for the Genres card. `levels` = current path; children are one step deeper.
     * Returns ranked [label, count][] for doughnut / bar, or null to fall back to default genre chart.
     */
    _genreDrillRankedBuckets(levels, narrowTracks) {
        const depth = levels.length;
        if (depth === 0) return null;
        if (depth >= 5) return []; // 5 levels: genre → subgenre → tag → label → artist (terminal)
        const map = {};
        const bump = (key) => {
            if (!key) return;
            map[key] = (map[key] || 0) + 1;
        };
        if (depth === 1) {
            for (const tr of narrowTracks) for (const sg of subgenreTokensTrack(tr)) bump(sg);
        } else if (depth === 2) {
            for (const tr of narrowTracks) {
                if (Array.isArray(tr.tags)) for (const tg of tr.tags) bump(String(tg || '').trim());
            }
        } else if (depth === 3) {
            for (const tr of narrowTracks) bump((tr.label || '').trim());
        } else if (depth === 4) {
            for (const tr of narrowTracks) bump((tr.artist || '').trim());
        }
        return Object.entries(map).filter(([k]) => k).sort((a, b) => b[1] - a[1]);
    }

    /** Top artists on a label within narrowTracks (Labels card drill level 2). */
    _labelDrillArtistsRanked(labelName, narrowTracks) {
        const map = {};
        for (const tr of narrowTracks) {
            if ((tr.label || '').trim() !== labelName) continue;
            const a = (tr.artist || '').trim();
            if (a) map[a] = (map[a] || 0) + 1;
        }
        return Object.entries(map).sort((a, b) => b[1] - a[1]);
    }

    /** Labels that released in year (Years card drill). */
    _yearDrillLabelsRanked(yearStr, narrowTracks) {
        const map = {};
        const y = Number(yearStr);
        for (const tr of narrowTracks) {
            const ty = tr.year && Number(tr.year);
            if (ty !== y) continue;
            const lb = (tr.label || '').trim();
            if (lb) map[lb] = (map[lb] || 0) + 1;
        }
        return Object.entries(map).sort((a, b) => b[1] - a[1]);
    }

    /** Labels acquired in month (Acquisition drill). */
    _monthDrillLabelsRanked(monthYm, narrowTracks) {
        const map = {};
        for (const tr of narrowTracks) {
            if ((tr.date_added || '').slice(0, 7) !== monthYm) continue;
            const lb = (tr.label || '').trim();
            if (lb) map[lb] = (map[lb] || 0) + 1;
        }
        return Object.entries(map).sort((a, b) => b[1] - a[1]);
    }

    _chartDrillBreadcrumbHtml(chartId, levels, rootLabel) {
        if (!levels?.length) return '';
        // Back arrow — first-class drill-out control. Pops one level.
        const back = `<button type="button" class="chart-drill-back" data-drill-chart="${chartId}" title="Back one level" aria-label="Back one level">←</button>`;
        const bits = [`<button type="button" class="chart-drill-crumb chart-drill-root" data-drill-chart="${chartId}" data-drill-keep="0">${this.escapeHtml(rootLabel)}</button>`];
        for (let i = 0; i < levels.length; i++) {
            const lv = levels[i];
            let txt = lv.v;
            if (lv.k === 'month' && /^\d{4}-\d{2}$/.test(lv.v)) txt = this._formatMonth(lv.v);
            const esc = this.escapeHtml(txt);
            if (i < levels.length - 1) {
                bits.push(`<span class="chart-drill-sep">›</span><button type="button" class="chart-drill-crumb" data-drill-chart="${chartId}" data-drill-keep="${i + 1}">${esc}</button>`);
            } else {
                bits.push(`<span class="chart-drill-sep">›</span><span class="chart-drill-active">${esc}</span>`);
            }
        }
        // Exit chip: clear the entire drill in one tap.
        bits.push(`<button type="button" class="chart-drill-exit" data-drill-chart="${chartId}" title="Exit drill">&times; exit</button>`);
        return `<div class="chart-drill-trail" data-drill-chart="${chartId}" aria-label="Drill path">${back}${bits.join('')}</div>`;
    }

    _wireChartDrillBreadcrumbs(contentArea) {
        contentArea.querySelectorAll('.chart-drill-crumb').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.drillChart;
                const keep = Number(btn.dataset.drillKeep);
                if (!this._discoverChartDrill || this._discoverChartDrill.chartId !== id) return;
                if (!Number.isInteger(keep) || keep < 0) return;
                if (keep === 0) this._clearDiscoverChartDrill();
                else this._discoverChartDrill.levels = this._discoverChartDrill.levels.slice(0, keep);
                this._saveDiscoverChartDrill();
                this._refreshCharts();
            });
        });
        // "× exit" chip — clears the entire drill immediately.
        contentArea.querySelectorAll('.chart-drill-exit').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.drillChart;
                if (this._discoverChartDrill?.chartId === id) this._clearDiscoverChartDrill();
                this._refreshCharts();
            });
        });
        // "← back" button — pops one drill level at a time.
        contentArea.querySelectorAll('.chart-drill-back').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.drillChart;
                if (this._discoverChartDrill?.chartId !== id) return;
                const lvs = this._discoverChartDrill.levels || [];
                if (!lvs.length) return;
                if (lvs.length === 1) {
                    this._clearDiscoverChartDrill();
                } else {
                    this._discoverChartDrill.levels = lvs.slice(0, lvs.length - 1);
                    this._saveDiscoverChartDrill();
                }
                this._refreshCharts();
            });
        });
    }

    /**
     * Context menu "Drill into…" — starts a new drill or appends along the active chart path.
     * Switching chart replaces drill state (single active drill).
     */
    _drillIntoFromMenu(chart, rawValue) {
        if (rawValue == null || rawValue === '') return;
        const v = String(rawValue);
        const cur = this._discoverChartDrill;

        if (cur && cur.chartId === chart) {
            if (chart === 'genres' && cur.levels.length < 5) {
                const kind = GENRE_DRILL_APPEND_KIND[cur.levels.length];
                cur.levels.push({ k: kind, v });
                this._saveDiscoverChartDrill();
                this._closeDiscoverChartMenu();
                this._refreshCharts();
                return;
            }
            if (chart === 'labels' && cur.levels.length === 1) {
                cur.levels.push({ k: 'lartist', v });
                this._saveDiscoverChartDrill();
                this._closeDiscoverChartMenu();
                this._refreshCharts();
                return;
            }
        }

        if (chart === 'genres') {
            this._discoverChartDrill = { chartId: 'genres', levels: [{ k: 'genre', v }] };
        } else if (chart === 'labels') {
            this._discoverChartDrill = { chartId: 'labels', levels: [{ k: 'label', v }] };
        } else if (chart === 'years') {
            this._discoverChartDrill = { chartId: 'years', levels: [{ k: 'year', v }] };
        } else if (chart === 'acquisition') {
            this._discoverChartDrill = { chartId: 'acquisition', levels: [{ k: 'month', v }] };
        } else return;
        this._saveDiscoverChartDrill();
        this._closeDiscoverChartMenu();
        this._refreshCharts();
    }

    /** Plain-click on a chart segment: always drill in (last.fm-style).
     *  - No drill yet (or drill on a different chart) → start a fresh drill seeded with this value.
     *  - Drill already active on this chart → deepen it.
     *  Returns true so the caller skips its fallback chart-selection add. */
    _appendDiscoverDrillClick(chartId, rawLabel) {
        const val = String(rawLabel);
        const SEED_KIND = { genres: 'genre', labels: 'label', years: 'year', acquisition: 'month' };
        const seedKind = SEED_KIND[chartId];
        if (!seedKind) return false;

        let d = this._discoverChartDrill;
        if (!d || d.chartId !== chartId) {
            this._discoverChartDrill = { chartId, levels: [{ k: seedKind, v: val }] };
            this._saveDiscoverChartDrill();
            // Cross-chart drill: the Labels card shows the labels released in
            // that year or added in that month.
            this._refreshCharts();
            return true;
        }

        const L = d.levels.length;
        if (chartId === 'genres') {
            if (L >= 5) return true; // at max depth (genre → subgenre → tag → label → artist)
            const kind = GENRE_DRILL_APPEND_KIND[L];
            d.levels.push({ k: kind, v: val });
        } else if (chartId === 'labels' && L === 1) {
            d.levels.push({ k: 'lartist', v: val });
        } else {
            return true; // at max depth for this chart — swallow click, don't fall through to selection
        }
        this._saveDiscoverChartDrill();
        this._refreshCharts();
        return true;
    }

    _openDiscoverChartMenu(chart, value, info) {
        let menu = document.getElementById('discoverChartContextMenu');
        if (!menu) {
            menu = document.createElement('div');
            menu.id = 'discoverChartContextMenu';
            menu.className = 'chart-context-menu';
            menu.setAttribute('role', 'menu');
            menu.hidden = true;
            document.body.appendChild(menu);
        }
        const items = this._chartMenuItems(chart, value);
        if (!items.length) return;
        menu.innerHTML = items.map((it, i) =>
            `<button class="chart-ctx-item" type="button" role="menuitem" data-i="${i}">${this.escapeHtml(it.label)}</button>`,
        ).join('');
        menu.hidden = false;
        const x = Math.min(info.clientX, window.innerWidth - 240);
        const y = Math.min(info.clientY, window.innerHeight - (items.length * 32 + 16));
        menu.style.left = `${x}px`;
        menu.style.top = `${y}px`;

        const buttons = menu.querySelectorAll('.chart-ctx-item');
        buttons.forEach((b, i) => {
            b.addEventListener('click', () => {
                this._closeDiscoverChartMenu();
                items[i].run();
            });
        });
        if (buttons[0]) buttons[0].focus();

        const dismiss = (ev) => {
            if (ev.type === 'keydown' && ev.key !== 'Escape') return;
            if (ev.type === 'mousedown' && menu.contains(ev.target)) return;
            // Local Esc-handler — stopImmediatePropagation so the global handler doesn't also clear search.
            if (ev.type === 'keydown') ev.stopImmediatePropagation();
            this._closeDiscoverChartMenu();
        };
        this._chartMenuDismiss = dismiss;
        // capture on keydown so we run before the global document handler.
        document.addEventListener('keydown', dismiss, true);
        document.addEventListener('mousedown', dismiss);
    }

    _closeDiscoverChartMenu() {
        const menu = document.getElementById('discoverChartContextMenu');
        if (menu) {
            menu.hidden = true;
            menu.innerHTML = '';
        }
        if (this._chartMenuDismiss) {
            document.removeEventListener('keydown', this._chartMenuDismiss, true);
            document.removeEventListener('mousedown', this._chartMenuDismiss);
            this._chartMenuDismiss = null;
        }
    }

    _chartMenuItems(chart, value) {
        const items = [];
        const d = this._discoverChartDrill;
        let canDrillMore = false;
        if (chart === 'genres') {
            canDrillMore = !(d?.chartId === 'genres' && d.levels.length >= 5);
        } else if (chart === 'years') {
            // Labels chart does not drill — it is selection-only.
            canDrillMore = !(d?.chartId === 'years' && d.levels.length >= 2);
        } else if (chart === 'acquisition') {
            canDrillMore = !(d?.chartId === 'acquisition' && d.levels.length >= 2);
        }
        if (canDrillMore) {
            items.push({ label: 'Drill into…', run: () => this._drillIntoFromMenu(chart, value) });
        }

        if (chart === 'labels') {
            items.push({ label: `Open label page: ${value}`, run: () => this.navigate({ view: 'label', name: value }) });
            items.push({ label: 'Filter Collection by this label', run: () => {
                this.filterEngine.setFilter('labels', [value]);
                this.loadView('collection');
            } });
            items.push({ label: 'Add to chart selection', run: () => this._addDiscoverChartSelection('labels', value) });
        } else if (chart === 'genres') {
            items.push({ label: 'Filter Collection by this genre', run: () => {
                this.filterEngine.setFilter('genres', [value]);
                this.loadView('collection');
            } });
            const hideSel = d?.chartId === 'genres' && d.levels.length >= 1;
            if (!hideSel) {
                items.push({ label: 'Add to chart selection', run: () => this._addDiscoverChartSelection('genres', value) });
            }
        } else if (chart === 'years') {
            if (d?.chartId === 'years' && d.levels.length === 1) {
                items.push({
                    label: 'Filter Collection (year + label)',
                    run: () => {
                        this.filterEngine.setFilter('years', [String(d.levels[0].v)]);
                        this.filterEngine.setFilter('labels', [value]);
                        this.loadView('collection');
                    },
                });
            } else {
                items.push({ label: 'Filter Collection by this year', run: () => {
                    this.filterEngine.setFilter('years', [String(value)]);
                    this.loadView('collection');
                } });
            }
            const hideSel = d?.chartId === 'years' && d.levels.length >= 1;
            if (!hideSel) {
                items.push({ label: 'Add to chart selection', run: () => this._addDiscoverChartSelection('years', String(value)) });
            }
        } else if (chart === 'acquisition') {
            if (d?.chartId === 'acquisition' && d.levels.length === 1) {
                items.push({
                    label: 'Filter Collection (month + label)',
                    run: () => {
                        this.filterEngine.setFilter('labels', [value]);
                        this.filterEngine.setDateAddedRange(this._monthBounds(d.levels[0].v));
                        this.loadView('collection');
                    },
                });
            } else {
                items.push({ label: 'Filter Collection by this month', run: () => {
                    this.filterEngine.setDateAddedRange(this._monthBounds(value));
                    this.loadView('collection');
                } });
            }
            const hideSel = d?.chartId === 'acquisition' && d.levels.length >= 1;
            if (!hideSel) {
                items.push({ label: 'Add to chart selection', run: () => this._addDiscoverChartSelection('acquisition', value) });
            }
        }
        return items;
    }
}
