// The Collection's distribution cards (BPM, key, year and the rest): counts, the card, and a
// click on a row. Mixed into the app by app.js (mixin.js).

// DJ-sensible BPM buckets. Ranges are half-open on the top except the last bucket.
const DISTRIBUTION_BPM_BUCKETS = [
    { id: 'bpm-lt100',    label: '<100',     min: null, max: 99  },
    { id: 'bpm-100-114',  label: '100–114',  min: 100,  max: 114 },
    { id: 'bpm-115-124',  label: '115–124',  min: 115,  max: 124 },
    { id: 'bpm-125-134',  label: '125–134',  min: 125,  max: 134 },
    { id: 'bpm-135plus',  label: '135+',     min: 135,  max: null },
];

export class DistributionPart {
    // Aggregate `tracks` for the distribution strip. Reuses `_computeChartAggregations`
    // for genres/labels/years (one scan, already-filtered subset — counts honor the
    // active filter). BPM bucketing is inline since it's small and needs custom ranges.
    _computeDistributionAggregations(tracks) {
        const agg = this._computeChartAggregations(tracks);
        const genres = agg.genresRanked.map(([value, count]) => ({ value, count }));
        const labels = agg.labelsRanked.map(({ label, count }) => ({ value: label, count }));
        const years = Object.entries(agg.yearCount)
            .map(([y, c]) => ({ value: String(y), count: c }))
            .sort((a, b) => b.count - a.count || Number(b.value) - Number(a.value));

        // Acquisition year: year of `date_added`. Separate from track `year` (release year).
        const acqYearCount = {};
        for (const t of tracks) {
            const d = (t.date_added || '').slice(0, 4);
            if (!d || d.length !== 4 || !/^\d{4}$/.test(d)) continue;
            acqYearCount[d] = (acqYearCount[d] || 0) + 1;
        }
        const acqYears = Object.entries(acqYearCount)
            .map(([y, c]) => ({ value: y, count: c }))
            .sort((a, b) => b.count - a.count || Number(b.value) - Number(a.value));

        // BPM buckets.
        const buckets = DISTRIBUTION_BPM_BUCKETS.map(b => ({ ...b, count: 0 }));
        for (const t of tracks) {
            const bpm = Number(t.bpm);
            if (!Number.isFinite(bpm) || bpm <= 0) continue;
            for (const b of buckets) {
                if ((b.min == null || bpm >= b.min) && (b.max == null || bpm <= b.max)) {
                    b.count += 1;
                    break;
                }
            }
        }
        const bpm = buckets.map(b => ({
            value: b.id, label: b.label, count: b.count, min: b.min, max: b.max,
        }));

        return { genres, labels, bpm, years: acqYears };
    }

    _distributionRowIsSelected(cardId, value) {
        if (cardId === 'genres') return this.filterEngine.state.genres.includes(value);
        if (cardId === 'labels') return this.filterEngine.state.labels.includes(value);
        if (cardId === 'years') {
            // Years card shows acquisition years (date_added). Wire to dateAddedRange.
            const r = this.filterEngine.state.dateAddedRange;
            return !!(r && r.from === `${value}-01-01` && r.to === `${value}-12-31`);
        }
        if (cardId === 'bpm') {
            const r = this.filterEngine.state.bpmRange;
            if (!r) return false;
            const bucket = DISTRIBUTION_BPM_BUCKETS.find(b => b.id === value);
            if (!bucket) return false;
            const a = (r.min == null ? null : Number(r.min));
            const b = (r.max == null ? null : Number(r.max));
            return a === bucket.min && b === bucket.max;
        }
        return false;
    }

    _distributionCardSpec(cardId) {
        if (cardId === 'genres') return { title: 'Top Genres' };
        if (cardId === 'labels') return { title: 'Top Labels' };
        if (cardId === 'bpm')    return { title: 'BPM' };
        if (cardId === 'years')  return { title: 'Released' };
        return { title: cardId };
    }

    _renderDistributionCard(cardId, rows) {
        const spec = this._distributionCardSpec(cardId);
        const expanded = !!this._distributionExpanded[cardId];
        const isBpm = cardId === 'bpm';
        // BPM has a fixed 5 rows, never needs expansion.
        const defaultCap = 5;
        const expandedCap = 15;
        const cap = isBpm ? rows.length : (expanded ? expandedCap : defaultCap);
        const view = rows.slice(0, cap);
        const total = rows.length;
        const showExpand = !isBpm && total > defaultCap;
        const maxCount = view.reduce((m, r) => Math.max(m, r.count), 0) || 1;

        const expandBtn = showExpand
            ? `<button class="mini-chart-expand" type="button" data-card="${cardId}" aria-pressed="${expanded ? 'true' : 'false'}">${expanded ? 'Show less' : 'Show more'}</button>`
            : '';

        let bodyHtml;
        if (view.length === 0) {
            bodyHtml = `<div class="mini-chart-empty">No matches</div>`;
        } else {
            bodyHtml = view.map((r) => {
                const pct = Math.max(2, Math.round((r.count / maxCount) * 100));
                const selected = this._distributionRowIsSelected(cardId, r.value);
                const display = isBpm ? r.label : r.value;
                const title = isBpm ? r.label : String(r.value);
                return `<button class="mini-chart-row${selected ? ' is-selected' : ''}"
                        type="button"
                        data-card="${cardId}"
                        data-value="${this.escapeHtml(String(r.value))}"
                        aria-pressed="${selected ? 'true' : 'false'}"
                        title="${this.escapeHtml(title)}">
                    <span class="mini-chart-fill" style="width:${pct}%"></span>
                    <span class="mini-chart-name">${this.escapeHtml(String(display))}</span>
                    <span class="mini-chart-count">${r.count.toLocaleString()}</span>
                </button>`;
            }).join('');
        }

        const footHtml = (showExpand && total > defaultCap && !expanded)
            ? `<div class="mini-chart-foot">+${(total - defaultCap).toLocaleString()} more</div>`
            : '';

        return `<section class="mini-chart-card" data-card="${cardId}">
            <header class="mini-chart-header">
                <h4>${spec.title}</h4>
                ${expandBtn}
            </header>
            <div class="mini-chart-body">${bodyHtml}</div>
            ${footHtml}
        </section>`;
    }

    _renderCollectionDistribution(filtered, contentArea) {
        const strip = document.createElement('section');
        strip.className = 'collection-distribution-strip';
        if (this._distributionCollapsed) strip.classList.add('is-collapsed');

        const count = filtered.length;
        const countText = `${count.toLocaleString()} track${count === 1 ? '' : 's'}`;

        if (this._distributionCollapsed) {
            // Collapsed mode: thin header only, skip aggregation entirely.
            strip.innerHTML = `
                <div class="distribution-collapsed-bar">
                    <span class="distribution-collapsed-label">Distribution &middot; your filter &middot; ${this.escapeHtml(countText)}</span>
                    <button type="button" class="distribution-toggle" data-action="expand" aria-pressed="true" title="Expand">Show</button>
                </div>`;
            strip.querySelector('.distribution-toggle').addEventListener('click', () => {
                this._distributionCollapsed = false;
                this.loadCollectionView();
            });
            contentArea.appendChild(strip);
            return;
        }

        const agg = this._computeDistributionAggregations(filtered);

        const cardIds = ['genres', 'labels', 'bpm', 'years'];
        const cardsHtml = cardIds.map((id) => this._renderDistributionCard(id, agg[id])).join('');

        strip.innerHTML = `
            <header class="distribution-strip-header">
                <span class="distribution-strip-label">Distribution</span>
                <span class="distribution-strip-count">${this.escapeHtml(countText)}</span>
                <button type="button" class="distribution-toggle" data-action="collapse" aria-pressed="false" title="Collapse">Hide</button>
            </header>
            <div class="mini-chart-grid">${cardsHtml}</div>
        `;

        strip.querySelector('.distribution-toggle').addEventListener('click', () => {
            this._distributionCollapsed = true;
            this.loadCollectionView();
        });

        strip.querySelectorAll('.mini-chart-expand').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.dataset.card;
                this._distributionExpanded[id] = !this._distributionExpanded[id];
                this.loadCollectionView();
            });
        });

        strip.querySelectorAll('.mini-chart-row').forEach((row) => {
            row.addEventListener('click', () => this._onDistributionRowClick(row.dataset.card, row.dataset.value));
        });

        contentArea.appendChild(strip);
    }

    _onDistributionRowClick(cardId, value) {
        this._healthFilter = null;
        if (cardId === 'genres' || cardId === 'labels') {
            this.filterEngine.toggleFilter(cardId, value);
            this.loadCollectionView();
            return;
        }
        if (cardId === 'years') {
            // Acquisition year → dateAddedRange spanning that year. Click again to clear.
            const selected = this._distributionRowIsSelected('years', value);
            if (selected) this.filterEngine.setDateAddedRange(null);
            else this.filterEngine.setDateAddedRange({ from: `${value}-01-01`, to: `${value}-12-31` });
            this.loadCollectionView();
            return;
        }
        if (cardId === 'bpm') {
            const bucket = DISTRIBUTION_BPM_BUCKETS.find(b => b.id === value);
            if (!bucket) return;
            const selected = this._distributionRowIsSelected('bpm', value);
            if (selected) this.filterEngine.setBpmRange(null, null);
            else this.filterEngine.setBpmRange(bucket.min, bucket.max);
            this.loadCollectionView();
        }
    }
}
