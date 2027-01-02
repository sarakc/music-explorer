// The Duplicates view. Mixed into the app by app.js (mixin.js).
import { createStaleGuard } from '../stale-guard.js';

export class DuplicatesPart {
    // ── Dedup Inspector ──

    async loadDuplicatesView() {
        const routeIsStale = this._routeIsStale || (() => false);
        this._loadDuplicatesViewGuard ||= createStaleGuard();
        const loadIsStale = this._loadDuplicatesViewGuard.begin();
        const isStale = () => routeIsStale() || loadIsStale();
        const viewTitle = document.getElementById('viewTitle');
        const viewSubtitle = document.getElementById('viewSubtitle');
        const contentArea = document.getElementById('contentArea');

        viewTitle.textContent = 'Duplicates';

        // Force a merge so _dedupClusters is populated, even on first load.
        await this._allTracks();
        if (isStale()) return;
        const clusters = [...(this._dedupClusters?.values() || [])];

        let hiddenRows = 0;
        let rbRb = 0, rbBc = 0, mixed = 0;
        for (const c of clusters) {
            hiddenRows += c.siblings.length;
            if (c.kind === 'rb-rb') rbRb++;
            else if (c.kind === 'rb-bc') rbBc++;
            else mixed++;
        }

        viewSubtitle.textContent = `${clusters.length} cluster${clusters.length === 1 ? '' : 's'}, ${hiddenRows} row${hiddenRows === 1 ? '' : 's'} hidden in Collection`;

        if (clusters.length === 0) {
            contentArea.innerHTML = `
                <div class="empty-state">
                    <h3>No duplicates detected</h3>
                    <p>The matcher didn't find any Bandcamp ↔ Rekordbox overlaps or repeated Rekordbox rows.</p>
                </div>
            `;
            return;
        }

        // Sort: largest clusters first, then alphabetically by primary artist/title.
        clusters.sort((a, b) => {
            const sa = a.siblings.length + 1;
            const sb = b.siblings.length + 1;
            if (sa !== sb) return sb - sa;
            const na = `${a.primary.artist || ''}|${a.primary.title || ''}`.toLowerCase();
            const nb = `${b.primary.artist || ''}|${b.primary.title || ''}`.toLowerCase();
            return na.localeCompare(nb);
        });

        const PAGE = 50;
        this._dedupShown = PAGE;

        const row = (t, isPrimary) => {
            const fmtDur = t.duration ? `${Math.floor(t.duration / 60)}:${String(Math.floor(t.duration % 60)).padStart(2, '0')}` : '';
            return `
                <tr class="${isPrimary ? 'dedup-primary' : ''}">
                    <td>${isPrimary ? '<span class="dedup-star" title="Primary">★</span>' : ''}</td>
                    <td>${this.escapeHtml(t.artist || '')}</td>
                    <td>${this.escapeHtml(t.title || '')}</td>
                    <td>${this.escapeHtml(t.album || '')}</td>
                    <td><span class="source-badge source-${t.source || t.platform}">${t.source || t.platform || ''}</span></td>
                    <td>${fmtDur}</td>
                    <td>${t.year || ''}</td>
                </tr>
            `;
        };

        const renderClusterCard = (c) => {
            const rows = [row(c.primary, true), ...c.siblings.map((s) => row(s, false))].join('');
            return `
                <div class="dedup-card">
                    <div class="dedup-card-header">
                        <span class="dedup-kind dedup-kind-${c.kind}">${c.kind}</span>
                        <span class="dedup-count">${c.siblings.length + 1} rows</span>
                        <a href="#" class="dedup-view-link" data-artist="${this.escapeHtml(c.primary.artist || '')}">View in Collection</a>
                    </div>
                    <table class="library-table dedup-table">
                        <thead><tr><th></th><th>Artist</th><th>Title</th><th>Album</th><th>Source</th><th>Dur</th><th>Year</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            `;
        };

        const rerender = () => {
            const shown = clusters.slice(0, this._dedupShown);
            const more = clusters.length - shown.length;
            contentArea.innerHTML = `
                <div class="stats-row">
                    <div class="stat-card"><h3>${clusters.length}</h3><p>Clusters</p></div>
                    <div class="stat-card"><h3>${hiddenRows}</h3><p>Rows hidden</p></div>
                    <div class="stat-card"><h3>${rbRb}</h3><p>RB ↔ RB</p></div>
                    <div class="stat-card"><h3>${rbBc + mixed}</h3><p>RB ↔ BC</p></div>
                </div>
                <div class="dedup-list">
                    ${shown.map(renderClusterCard).join('')}
                </div>
                ${more > 0 ? `<div class="dedup-more"><button class="btn btn-sm" id="dedupShowMore">Show 50 more (${more} remaining)</button></div>` : ''}
            `;

            contentArea.querySelectorAll('.dedup-view-link').forEach((a) => {
                a.addEventListener('click', (e) => {
                    e.preventDefault();
                    const artist = a.dataset.artist;
                    if (artist) this.filterEngine.setFilter('artists', [artist]);
                    this.loadView('collection');
                });
            });
            document.getElementById('dedupShowMore')?.addEventListener('click', () => {
                this._dedupShown += PAGE;
                rerender();
            });
        };

        rerender();
    }
}
