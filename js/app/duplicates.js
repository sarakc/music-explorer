// The Duplicates view and the path repair under it. Mixed into the app by app.js (mixin.js).
import { CONFIRM_THRESHOLD, fetchPathReport, postPathRewrite, postPathRewriteUndo, renderPathReport, renderRewriteResult, renderUndoResult, rewriteErrorLine, rewriteSummary, totalsLine, undoSummary, wirePathSelection } from '../path-repair.js';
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

    // Tools → File paths. Check is read-only: the server walks the library
    // roots and classifies every stored path that no longer points at a file.
    // Rewrite sends the reviewed picks with the check's plan; the server
    // rechecks, backs up the database and changes rows only, never files
    // (stale stored paths spec, "Check, rewrite and undo"). Rows changed, so the
    // in-memory collection is dropped and reloads on next view.
    _wirePathRepair() {
        const checkBtn = document.getElementById('pathRepairCheckBtn');
        const status = document.getElementById('pathRepairStatus');
        const out = document.getElementById('pathRepairReport');
        if (!checkBtn || !status || !out) return;

        const setStatus = (text, error = false) => {
            status.classList.toggle('error', error);
            status.textContent = text;
        };
        const showUndo = (result, report) => {
            out.innerHTML = renderRewriteResult(result, report);
            out.querySelector('[data-paths-undo]')?.addEventListener('click', async (event) => {
                const undoBtn = event.currentTarget;
                undoBtn.disabled = true;
                undoBtn.textContent = 'Undoing…';
                try {
                    const undone = await postPathRewriteUndo(result.rewriteId);
                    this._dropTracks();
                    setStatus(undoSummary(undone));
                    out.innerHTML = renderUndoResult(undone, report);
                } catch (err) {
                    console.error('Path rewrite undo failed:', err);
                    setStatus(`Undo failed: ${err.message}`, true);
                    undoBtn.disabled = false;
                    undoBtn.textContent = 'Undo';
                }
            });
        };

        checkBtn.addEventListener('click', async () => {
            checkBtn.disabled = true;
            setStatus('Checking…');
            out.innerHTML = '';
            try {
                const report = await fetchPathReport();
                status.textContent = totalsLine(report.totals);
                out.innerHTML = renderPathReport(report);
                wirePathSelection(out, {
                    threshold: report.confirmThreshold ?? CONFIRM_THRESHOLD,
                    onRewrite: async (picks, confirm) => {
                        checkBtn.disabled = true;
                        try {
                            const result = await postPathRewrite({ planId: report.planId, picks, confirm });
                            this._dropTracks();
                            setStatus(rewriteSummary(result));
                            showUndo(result, report);
                        } catch (err) {
                            console.error('Path rewrite failed:', err);
                            setStatus(rewriteErrorLine(err), true);
                        } finally {
                            checkBtn.disabled = false;
                        }
                    },
                });
            } catch (err) {
                console.error('Path check failed:', err);
                status.classList.add('error');
                status.textContent = err.code === 'EINCOMPLETE'
                    ? `Couldn't finish: ${err.message}. Nothing was classified.`
                    : `Check failed: ${err.message}`;
            } finally {
                checkBtn.disabled = false;
            }
        });
    }
}
