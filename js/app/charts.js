// Charts: the aggregations behind each chart card, their sort and caps, the selection row
// and its tooltips. Mixed into the app by app.js (mixin.js).
import { inYears } from '../chart-data.js';
import { isWorkflowWord } from '../workflow-words.js';
import { primaryGenreTokensTrack } from './genre-tokens.js';

export class ChartsPart {
    // ── Acquisition timeline helpers ──

    _acquisitionHistogram(tracks) {
        const buckets = {};
        for (const t of tracks) {
            const d = (t.date_added || '').slice(0, 7);
            if (!d || d.length !== 7 || d[4] !== '-') continue;
            buckets[d] = (buckets[d] || 0) + 1;
        }
        const months = Object.keys(buckets).sort();
        if (!months.length) return [];
        // Fill gaps so dry spells are visible.
        const out = [];
        const [sy, sm] = months[0].split('-').map(Number);
        const [ey, em] = months[months.length - 1].split('-').map(Number);
        let y = sy, m = sm;
        while (y < ey || (y === ey && m <= em)) {
            const key = `${y}-${String(m).padStart(2, '0')}`;
            out.push({ month: key, count: buckets[key] || 0 });
            m++;
            if (m > 12) { m = 1; y++; }
        }
        return out;
    }

    _formatMonth(ym) {
        const [y, m] = ym.split('-').map(Number);
        const names = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        return `${names[m - 1]} ${y}`;
    }

    _monthBounds(ym) {
        const [y, m] = ym.split('-').map(Number);
        const last = new Date(y, m, 0).getDate();
        const mm = String(m).padStart(2, '0');
        return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
    }

    // ── Discover-local cross-filter (P1.2) + chart tooltips/menu (P1.3) ──

    /**
     * Filtered subset of allTracks given the current Discover-local chart selection.
     * Multiple selections AND together; selections within the same chart OR together.
     * Exposed so future agents (A4 / P2.2 context strip) can read the active slice.
     */
    getDiscoverSelectedTracks(allTracks) {
        const sel = this._discoverChartSelection || [];
        if (!sel.length) return allTracks;
        const byChart = new Map();
        for (const s of sel) {
            if (!byChart.has(s.chart)) byChart.set(s.chart, new Set());
            byChart.get(s.chart).add(s.value);
        }
        return allTracks.filter((t) => {
            for (const [chart, values] of byChart) {
                if (!this._trackMatchesChartSelection(t, chart, values)) return false;
            }
            return true;
        });
    }

    _trackMatchesChartSelection(t, chart, values) {
        if (chart === 'labels') return !!(t.label && values.has(t.label.trim()));
        if (chart === 'artists') return !!(t.artist && values.has(t.artist.trim()));
        if (chart === 'years') return t.year != null && [...values].some((v) => inYears(t.year, v));
        if (chart === 'genres') {
            const tokens = primaryGenreTokensTrack(t);
            return tokens.some((g) => values.has(g));
        }
        if (chart === 'acquisition') {
            const ym = (t.date_added || '').slice(0, 7);
            return ym && values.has(ym);
        }
        return true;
    }

    _computeChartAggregations(tracks) {
        const labelArtists = {};
        const labelTracks = {};
        const labelMaxYear = {};
        const labelTopArtist = {};
        const labelArtistCount = {};
        const labelBpms = {};
        const genreCount = {};
        const genreLabelCount = {};
        const genreBpms = {};
        const yearCount = {};
        const yearLabelCount = {};
        const artistCount = {};
        const tagCount = {};
        const albumAggMap = new Map(); // key `${artist}\u241e${album}` — same as jump-to album keys
        const currentYear = new Date().getFullYear();

        for (const t of tracks) {
            const artist = (t.artist || '').trim();
            const label = (t.label || '').trim();
            const album = (t.album || '').trim();
            const genre = (t.genre || '').trim();
            const year = t.year && Number(t.year);
            const validYear = year && year > 1900 && year <= currentYear;
            const bpm = Number(t.bpm);
            const validBpm = Number.isFinite(bpm) && bpm > 0;

            if (artist) artistCount[artist] = (artistCount[artist] || 0) + 1;
            if (artist && album) {
                const ak = `${artist}\u241e${album}`;
                const prev = albumAggMap.get(ak);
                if (prev) prev.count += 1;
                else albumAggMap.set(ak, { artist, album, count: 1 });
            }
            // Tags live in `tags` (if populated) or `comments` (comma-separated).
            const tagList = Array.isArray(t.tags) && t.tags.length
                ? t.tags
                : (t.comments ? t.comments.split(',').map((s) => s.trim()).filter(Boolean) : []);
            for (const tag of tagList) {
                if (!tag || isWorkflowWord(tag)) continue;
                tagCount[tag] = (tagCount[tag] || 0) + 1;
            }

            if (label) {
                labelTracks[label] = (labelTracks[label] || 0) + 1;
                if (artist) {
                    (labelArtists[label] ??= new Set()).add(artist);
                    const counts = (labelArtistCount[label] ??= {});
                    counts[artist] = (counts[artist] || 0) + 1;
                }
                if (validYear) labelMaxYear[label] = Math.max(labelMaxYear[label] || 0, year);
                if (validBpm) (labelBpms[label] ??= []).push(bpm);
            }
            if (genre) {
                const tokens = primaryGenreTokensTrack(t);
                for (const g of tokens) {
                    genreCount[g] = (genreCount[g] || 0) + 1;
                    if (label) {
                        const m = (genreLabelCount[g] ??= {});
                        m[label] = (m[label] || 0) + 1;
                    }
                    if (validBpm) (genreBpms[g] ??= []).push(bpm);
                }
            }
            if (validYear) {
                yearCount[year] = (yearCount[year] || 0) + 1;
                if (label) {
                    const m = (yearLabelCount[year] ??= {});
                    m[label] = (m[label] || 0) + 1;
                }
            }
        }

        for (const [label, counts] of Object.entries(labelArtistCount)) {
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
            if (top) labelTopArtist[label] = top[0];
        }

        // Full (uncapped) rankings — the Discover view applies per-card
        // sort + top-N cap below so sort/expand toggles can reshape the view
        // without re-aggregating.
        const labelsRanked = Object.entries(labelArtists)
            .map(([label, artists]) => ({ label, count: artists.size }))
            .sort((a, b) => b.count - a.count);
        const genresRanked = Object.entries(genreCount).sort((a, b) => b[1] - a[1]);
        const artistsRanked = Object.entries(artistCount)
            .map(([artist, count]) => ({ artist, count }))
            .sort((a, b) => b.count - a.count);
        const tagsRanked = Object.entries(tagCount)
            .map(([tag, count]) => ({ tag, count }))
            .sort((a, b) => b.count - a.count);
        const albumsRanked = [...albumAggMap.values()].sort((a, b) => b.count - a.count);
        const yearKeys = Object.keys(yearCount).map(Number).sort((a, b) => a - b);
        const acquisition = this._acquisitionHistogram(tracks);

        return {
            // Ranked (uncapped) — caller applies sort + cap.
            labelsRanked, genresRanked, artistsRanked, albumsRanked, tagsRanked,
            // Time-ordered — sort is chronological, caller may cap.
            yearKeys, yearCount, acquisition,
            // Legacy slices (still consumed by Go-further / tooltip helpers).
            topLabels: labelsRanked.slice(0, 12),
            topGenres: genresRanked.slice(0, 8),
            labelArtists, labelTracks, labelMaxYear, labelTopArtist, labelBpms,
            genreLabelCount, genreBpms, yearLabelCount,
        };
    }

    // ── Chart card sort/expand helpers (Discover) ──
    _chartCapFor(chartId) {
        // Doughnut is fixed (no expand), others toggle 10 ↔ 30.
        if (chartId === 'genres') return 8;
        return this._chartExpanded[chartId] ? 30 : 10;
    }

    _applyChartSort(items, chartId, keyFn) {
        const mode = this._chartSort[chartId] || 'count-desc';
        const arr = items.slice();
        if (mode === 'alpha-asc') {
            arr.sort((a, b) => String(keyFn(a)).localeCompare(String(keyFn(b))));
        } else if (mode === 'count-asc') {
            // Stable secondary by name so ties render predictably.
            arr.sort((a, b) => {
                const ca = a.count ?? a[1]; const cb = b.count ?? b[1];
                return ca - cb || String(keyFn(a)).localeCompare(String(keyFn(b)));
            });
        } else {
            arr.sort((a, b) => {
                const ca = a.count ?? a[1]; const cb = b.count ?? b[1];
                return cb - ca || String(keyFn(a)).localeCompare(String(keyFn(b)));
            });
        }
        return arr;
    }

    // Build the Set of currently selected values for a given chart id.
    _selectionSetFor(chartId) {
        const vals = (this._discoverChartSelection || [])
            .filter((s) => s.chart === chartId)
            .map((s) => String(s.value));
        return new Set(vals);
    }

    _tooltipForLabel(labelName, count, agg) {
        const owned = agg.labelTracks[labelName] || count;
        const lastYear = agg.labelMaxYear[labelName];
        const related = [];
        if (lastYear) related.push(`Last acquired: ${lastYear}`);
        const gapBucket = this._labelGapBuckets?.get(labelName);
        if (gapBucket && gapBucket.totalCatalog != null) {
            related.push(`Gap: ${Math.max(0, gapBucket.totalCatalog - gapBucket.ownedCount)} on Discogs`);
        }
        const top = agg.labelTopArtist[labelName];
        if (top) related.push(`Top artist: ${top}`);
        return { primary: `${labelName}: ${count} artists (${owned} tracks)`, related };
    }

    _tooltipForGenre(genreName, count, agg) {
        const labelMap = agg.genreLabelCount[genreName] || {};
        const topLabels = Object.entries(labelMap).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l);
        const bpms = agg.genreBpms[genreName] || [];
        const related = [];
        if (topLabels.length) related.push(`Top labels: ${topLabels.join(', ')}`);
        if (bpms.length) {
            const avg = Math.round(bpms.reduce((s, b) => s + b, 0) / bpms.length);
            related.push(`Avg BPM: ${avg}`);
        }
        return { primary: `${genreName}: ${count} tracks`, related };
    }

    _tooltipForYear(year, count, agg) {
        // A decade's labels are its years' together.
        const labelMap = {};
        for (const [y, counts] of Object.entries(agg.yearLabelCount)) if (inYears(y, year)) for (const [l, n] of Object.entries(counts)) labelMap[l] = (labelMap[l] || 0) + n;
        const top = Object.entries(labelMap).sort((a, b) => b[1] - a[1])[0];
        const related = top ? [`Top label: ${top[0]} (${top[1]})`] : [];
        return { primary: `${year}: ${count} tracks`, related };
    }

    _tooltipForAcquisition(bucket, count, _agg) {
        if (!bucket) return { primary: `${count} tracks` };
        return { primary: `${this._formatMonth(bucket.month)}: ${count} tracks added`, related: [] };
    }

    _renderChartSelectionsRow(subsetCount, totalCount) {
        const sel = this._discoverChartSelection || [];
        const hasDrill = !!(this._discoverChartDrill && this._discoverChartDrill.levels?.length);
        // Render whenever there are chart selections OR an active drill, so the
        // "Clear all" button is always reachable without hunting for the breadcrumb.
        if (!sel.length && !hasDrill) return '';
        const pills = sel.map((s, i) => {
            const labelMap = { genres: 'Genre', labels: 'Label', artists: 'Artist', years: 'Year', acquisition: 'Month' };
            const valueText = s.chart === 'acquisition' ? this._formatMonth(s.value) : s.value;
            return `
                <button class="chart-sel-pill" type="button" data-i="${i}"
                        title="Remove ${this.escapeHtml(labelMap[s.chart] || s.chart)} filter">
                    <span class="chart-sel-pill-key">${this.escapeHtml(labelMap[s.chart] || s.chart)}</span>
                    <span class="chart-sel-pill-val">${this.escapeHtml(valueText)}</span>
                    <span class="chart-sel-pill-x" aria-hidden="true">&times;</span>
                </button>`;
        }).join('');
        return `
            <div class="chart-selections" role="region" aria-label="Chart filter selections">
                <span class="chart-selections-label">Chart filter:</span>
                <div class="chart-selections-pills">${pills}</div>
                <span class="chart-selections-count">${subsetCount.toLocaleString()} of ${totalCount.toLocaleString()} tracks</span>
                <button class="chart-selections-clear" type="button">Clear all</button>
            </div>`;
    }

    _wireChartSelectionRow(contentArea) {
        const row = contentArea.querySelector('.chart-selections');
        if (!row) return;
        row.querySelectorAll('.chart-sel-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.i);
                if (Number.isInteger(i)) this._removeDiscoverChartSelection(i);
            });
        });
        // "Clear all" is an unconditional full reset: selections and drill; the filter's own line has Clear filters.
        const clear = row.querySelector('.chart-selections-clear');
        if (clear) clear.addEventListener('click', () => this._clearDiscoverChartSelection());
    }

    primaryGenreTokensTrack(track) { return primaryGenreTokensTrack(track); }
}
