// Sound Check and file-pair status for rows: the data behind them, the cells, and the Files
// popover. Mixed into the app by app.js (mixin.js).
import { buildSoundStatusIndex, isSoundIssue, soundStatusForTrack } from '../sound-check-status.js';
import { escapeHtml } from '../html.js';
import { VIEWER } from '../viewer-profile.js';
import { dayTimeText } from '../dates.js';

export class FilesStatusPart {
    _soundStatusFor(track) {
        return soundStatusForTrack(track, this._soundStatusIndex);
    }

    _trackHasSoundIssue(track) {
        return isSoundIssue(this._soundStatusFor(track));
    }

    async _ensureSoundCheckData({ force = false } = {}) {
        const STALE_MS = 60_000;
        if (this._soundStatusInflight) return this._soundStatusInflight;
        if (!force && this._soundStatusLoadedAt && (Date.now() - this._soundStatusLoadedAt) < STALE_MS) {
            return this._soundStatusIndex;
        }
        this._soundStatusInflight = (async () => {
            try {
                const response = await fetch('/api/sound-check/status');
                if (!response.ok) throw new Error(`Sound Check status failed: ${response.status}`);
                const payload = await response.json();
                this._soundStatusIndex = buildSoundStatusIndex(payload?.items);
                this._soundStatusAvailable = payload?.available === true;
                this._dropFilterContext();
                return this._soundStatusIndex;
            } catch (error) {
                this._soundStatusIndex = buildSoundStatusIndex();
                this._soundStatusAvailable = false;
                console.warn('Sound Check status unavailable:', error);
                return this._soundStatusIndex;
            } finally {
                this._soundStatusLoadedAt = Date.now();
                this._soundStatusInflight = null;
            }
        })();
        return this._soundStatusInflight;
    }

    // Files column (P2.1) ─── pair / drift status helpers.
    //
    // Two GETs once per Collection mount: /api/library/scan (cached server-side)
    // builds the universe of paired/mp3-only paths; /api/library/drift overlays
    // the subset that's drifted or missing. We avoid a per-row /api/library/pair
    // hit (which would be 5000+ requests) and skip enriching scanLibrary on the
    // server side. Drift may lag by one rescan cycle — that's fine; per-row
    // "Rescan this row" hits /api/library/pair for fresh truth on demand.
    _filesStatusFor(absMp3Path) {
        if (!absMp3Path) return 'unknown';
        if (!this._filesPairMap) return 'loading';
        return this._filesPairMap.get(absMp3Path) || 'unknown';
    }

    async _ensureFilesPairData({ force = false } = {}) {
        if (VIEWER) return new Map();
        const STALE_MS = 60_000;
        if (this._filesPairInflight) return this._filesPairInflight;
        if (!force && this._filesPairMap && (Date.now() - this._filesPairLoadedAt) < STALE_MS) {
            return this._filesPairMap;
        }
        this._filesPairInflight = (async () => {
            try {
                const [scanRes, driftRes] = await Promise.all([
                    fetch('/api/library/scan').then((r) => r.ok ? r.json() : null).catch(() => null),
                    fetch('/api/library/drift').then((r) => r.ok ? r.json() : null).catch(() => null),
                ]);
                const map = new Map();
                if (scanRes && Array.isArray(scanRes.pairs)) {
                    for (const p of scanRes.pairs) if (p?.mp3?.path) map.set(p.mp3.path, 'paired');
                }
                if (scanRes && Array.isArray(scanRes.mp3Only)) {
                    for (const p of scanRes.mp3Only) if (p?.mp3?.path) map.set(p.mp3.path, 'mp3only');
                }
                if (driftRes && Array.isArray(driftRes.drifted)) {
                    for (const d of driftRes.drifted) {
                        if (!d?.mp3Path) continue;
                        // missing.mp3 takes priority — file no longer at the recorded path.
                        if (d.missing?.mp3 && !d.missing?.flac) map.set(d.mp3Path, 'flaconly');
                        else map.set(d.mp3Path, 'drift');
                    }
                }
                this._filesPairMap = map;
                this._filesPairLoadedAt = Date.now();
                return map;
            } finally {
                this._filesPairInflight = null;
            }
        })();
        return this._filesPairInflight;
    }

    // Patch the rendered attention cells in-place once bulk file data lands.
    // Avoids a full table re-render so selection / scroll position aren't
    // disrupted; unchanged cells are left alone so an open popover keeps its anchor.
    _refreshFilesCells() {
        const cells = document.querySelectorAll('td.col-status[data-files-path]');
        if (!cells.length) return;
        const byId = this._vt?.idMap;
        if (!byId) return;
        // Only rendered rows exist in the DOM; rows scrolling into view are
        // drawn from the cached pair map, so nothing is refetched.
        for (const cell of cells) {
            const track = byId.get(cell.closest('tr')?.dataset.trackId);
            if (!track) continue;
            const next = this._cellHtml('status', track);
            if (next.includes(`data-attention="${cell.dataset.attention}"`)) continue;
            cell.outerHTML = next;
        }
    }

    // Drawer for a single row's pair status. Floating panel anchored under the
    // clicked dot — same lifecycle pattern as `_openDiscoverChartMenu`.
    async _openFilesPopover(btn) {
        if (!btn) return;
        const path = btn.dataset.filesPath;
        if (!path) return;
        this._closeFilesPopover();

        const popover = document.createElement('div');
        popover.className = 'files-popover';
        popover.setAttribute('role', 'dialog');
        popover.innerHTML = this._filesPopoverHtml({ path, data: null, loading: true });
        document.body.appendChild(popover);
        this._filesPopover = popover;
        this._positionFilesPopover(popover, btn);

        const dismiss = (ev) => {
            if (ev.type === 'keydown' && ev.key !== 'Escape') return;
            if (ev.type === 'mousedown' && (popover.contains(ev.target) || btn.contains(ev.target))) return;
            if (ev.type === 'keydown') ev.stopImmediatePropagation();
            this._closeFilesPopover();
        };
        this._filesPopoverDismiss = dismiss;
        document.addEventListener('keydown', dismiss, true);
        document.addEventListener('mousedown', dismiss);

        const data = await this._fetchFilesRow(path);
        if (this._filesPopover !== popover) return; // user closed/reopened
        popover.innerHTML = this._filesPopoverHtml({ path, data, loading: false });
        this._wireFilesPopover(popover, btn);
        this._positionFilesPopover(popover, btn);
    }

    _closeFilesPopover() {
        if (this._filesPopover) {
            this._filesPopover.remove();
            this._filesPopover = null;
        }
        if (this._filesPopoverDismiss) {
            document.removeEventListener('keydown', this._filesPopoverDismiss, true);
            document.removeEventListener('mousedown', this._filesPopoverDismiss);
            this._filesPopoverDismiss = null;
        }
    }

    _positionFilesPopover(popover, anchor) {
        const rect = anchor.getBoundingClientRect();
        const w = popover.offsetWidth || 360;
        const h = popover.offsetHeight || 220;
        const x = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8));
        const y = Math.min(rect.bottom + 4, window.innerHeight - h - 8);
        popover.style.left = `${x}px`;
        popover.style.top = `${y}px`;
    }

    async _fetchFilesRow(mp3Path) {
        try {
            const r = await fetch(`/api/library/pair?mp3=${encodeURIComponent(mp3Path)}`);
            if (!r.ok) return { error: `HTTP ${r.status}` };
            return await r.json();
        } catch (err) {
            return { error: err?.message || 'fetch failed' };
        }
    }

    _filesFmtBytes(n) {
        if (!n && n !== 0) return '—';
        if (n >= 1024 ** 3) return `${(n / (1024 ** 3)).toFixed(1)} GB`;
        if (n >= 1024 ** 2) return `${(n / (1024 ** 2)).toFixed(1)} MB`;
        if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
        return `${n} B`;
    }

    _filesFmtDate(ts) {
        if (!ts) return '—';
        return dayTimeText(ts) || '—';
    }

    _filesPopoverHtml({ path, data, loading }) {
        const escPath = escapeHtml(path);
        if (loading) {
            return `
                <div class="files-pop-head">
                    <div class="files-pop-row"><span class="files-pop-key">MP3</span><code class="files-pop-path">${escPath}</code></div>
                </div>
                <div class="files-pop-body files-pop-loading">Loading…</div>
            `;
        }
        if (data?.error) {
            return `
                <div class="files-pop-head">
                    <div class="files-pop-row"><span class="files-pop-key">MP3</span><code class="files-pop-path">${escPath}</code></div>
                </div>
                <div class="files-pop-body files-pop-error">Error: ${escapeHtml(data.error)}</div>
                <div class="files-pop-actions">
                    <button type="button" class="files-pop-btn" data-files-action="rescan">Rescan this row</button>
                </div>
            `;
        }

        const paired = !!data?.paired;
        const sc = data?.sidecar;
        const drift = data?.drift;
        const flacPath = data?.flacPath || '';
        const mp3Size = sc?.mp3?.size;
        const flacSize = sc?.flac?.size;
        const mp3Mtime = sc?.mp3?.mtimeMs;
        const flacMtime = sc?.flac?.mtimeMs;
        const lastSynced = sc?.lastSyncedAt;

        const mp3StatusHtml = !paired
            ? `<span class="files-pop-tag files-pop-tag--mp3only">no pair</span>`
            : drift?.missing?.mp3
                ? `<span class="files-pop-tag files-pop-tag--missing">missing</span>`
                : drift?.mp3Drift
                    ? `<span class="files-pop-tag files-pop-tag--drift">modified ${escapeHtml(this._filesFmtDate(mp3Mtime))}</span>`
                    : `<span class="files-pop-tag files-pop-tag--sync">in sync</span>`;
        const flacStatusHtml = !paired
            ? `<span class="files-pop-tag files-pop-tag--mp3only">no pair</span>`
            : drift?.missing?.flac
                ? `<span class="files-pop-tag files-pop-tag--missing">missing</span>`
                : drift?.flacDrift
                    ? `<span class="files-pop-tag files-pop-tag--drift">modified ${escapeHtml(this._filesFmtDate(flacMtime))}</span>`
                    : `<span class="files-pop-tag files-pop-tag--sync">in sync</span>`;

        return `
            <div class="files-pop-head">
                <div class="files-pop-row">
                    <span class="files-pop-key">MP3</span>
                    <code class="files-pop-path" data-files-copy="${escPath}" title="Click to copy">${escPath}</code>
                </div>
                <div class="files-pop-row">
                    <span class="files-pop-key">FLAC</span>
                    ${flacPath
                        ? `<code class="files-pop-path" data-files-copy="${escapeHtml(flacPath)}" title="Click to copy">${escapeHtml(flacPath)}</code>`
                        : `<span class="files-pop-empty">no pair</span>`}
                </div>
            </div>
            <div class="files-pop-grid">
                <div class="files-pop-cell"><span class="files-pop-key">MP3 size</span><span class="files-pop-val">${escapeHtml(this._filesFmtBytes(mp3Size))}</span></div>
                <div class="files-pop-cell"><span class="files-pop-key">FLAC size</span><span class="files-pop-val">${escapeHtml(this._filesFmtBytes(flacSize))}</span></div>
                <div class="files-pop-cell"><span class="files-pop-key">MP3</span>${mp3StatusHtml}</div>
                <div class="files-pop-cell"><span class="files-pop-key">FLAC</span>${flacStatusHtml}</div>
                <div class="files-pop-cell files-pop-cell--wide"><span class="files-pop-key">Last synced</span><span class="files-pop-val">${escapeHtml(this._filesFmtDate(lastSynced))}</span></div>
            </div>
            <div class="files-pop-actions">
                <button type="button" class="files-pop-btn" data-files-action="rescan">Rescan this row</button>
                <button type="button" class="files-pop-btn" data-files-action="reveal" data-path="${escPath}">Reveal in Finder</button>
            </div>
        `;
    }

    _wireFilesPopover(popover, anchorBtn) {
        const path = anchorBtn?.dataset?.filesPath || '';
        popover.querySelectorAll('[data-files-copy]').forEach((el) => {
            el.addEventListener('click', async (e) => {
                e.stopPropagation();
                const value = el.dataset.filesCopy;
                if (!value) return;
                try {
                    await navigator.clipboard.writeText(value);
                    const prev = el.textContent;
                    el.classList.add('files-pop-copied');
                    el.textContent = 'copied';
                    setTimeout(() => {
                        el.classList.remove('files-pop-copied');
                        el.textContent = prev;
                    }, 700);
                } catch {
                    this.showNotification?.('Copy failed', 'error');
                }
            });
        });
        popover.querySelector('[data-files-action="rescan"]')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            popover.querySelector('.files-pop-actions')?.classList.add('is-busy');
            const data = await this._fetchFilesRow(path);
            if (this._filesPairMap) {
                if (!data?.paired) this._filesPairMap.set(path, 'mp3only');
                else if (data.drift?.missing?.mp3 && !data.drift?.missing?.flac) this._filesPairMap.set(path, 'flaconly');
                else if (data.drift?.mp3Drift || data.drift?.flacDrift || data.drift?.missing?.flac) this._filesPairMap.set(path, 'drift');
                else this._filesPairMap.set(path, 'paired');
            }
            this._refreshFilesCells();
            popover.innerHTML = this._filesPopoverHtml({ path, data, loading: false });
            this._wireFilesPopover(popover, anchorBtn);
            // A rescan that clears the problem removes the glyph; keep the popover where it was.
            if (anchorBtn.isConnected) this._positionFilesPopover(popover, anchorBtn);
        });
        popover.querySelector('[data-files-action="reveal"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const p = e.currentTarget.dataset.path || '';
            if (!p) return;
            // file:// URLs only reveal in Finder when opened from the desktop, not
            // from a browser tab — most browsers block them silently. Best-effort
            // attempt, then fall through to copying the path so the user can paste it.
            try { window.open('file://' + p, '_blank', 'noopener'); } catch {}
            navigator.clipboard?.writeText(p).then(() => {
                this.showNotification?.('Path copied — paste into Finder (⌘⇧G)', 'info');
            }).catch(() => {});
        });
    }
}
