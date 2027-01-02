// Bringing music in: the inbox and ingest, Discogs, CSV and the other imports.
// Mixed into the app by app.js (mixin.js).
import { extrasNotesHtml, inboxCountText, runDoneText, waitingRowText } from '../inbox-card.js';
import { bandcampImportSummary } from '../bandcamp-import.js';

export class ImportsPart {
    /** Other imports card: Playlist XML…, the file pickers, Bandcamp Scan and Discogs Import Collection. */
    _setupOtherImports(isStale = () => false) {
        document.getElementById('rekordboxPlaylistsBtn')?.addEventListener('click', () => this.navigate({ view: 'gigs' }));
        document.getElementById('shazamCSVPickBtn')?.addEventListener('click', () => document.getElementById('shazamCSVInput')?.click());
        document.getElementById('bandcampJSONPickBtn')?.addEventListener('click', () => document.getElementById('bandcampFileInput')?.click());

        document.getElementById('bandcampScanBtn')?.addEventListener('click', async () => {
            const input = document.getElementById('bandcampUsernameInput');
            const status = document.getElementById('bandcampImportStatus');
            const user = (input.value || '').trim();
            if (!user) { status.textContent = 'Enter a username.'; return; }
            const btn = document.getElementById('bandcampScanBtn');
            btn.disabled = true; status.textContent = 'Scanning...';
            try {
                const res = await fetch('/api/bandcamp/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user }) });
                if (isStale()) return;
                if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || `Error ${res.status}`); }
                const data = await res.json();
                if (isStale()) return;
                const result = await this.integrationManager.importBandcampData(data);
                if (isStale()) return;
                this._invalidateTracks();
                status.textContent = bandcampImportSummary(result); status.className = result.accountsKept ? 'import-status error' : 'import-status';
            } catch (err) {
            if (isStale()) return; status.textContent = err.message; status.className = 'import-status error'; }
            finally { btn.disabled = false; }
        });

        document.getElementById('bandcampFileInput')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0]; if (!file) return;
            const status = document.getElementById('bandcampImportStatus');
            try {
                const result = await this.integrationManager.importBandcampData(await file.text());
                if (isStale()) return;
                this._invalidateTracks();
                status.textContent = bandcampImportSummary(result); status.className = result.accountsKept ? 'import-status error' : 'import-status';
            } catch (err) {
            if (isStale()) return; status.textContent = err.message; status.className = 'import-status error'; }
            e.target.value = '';
        });

        this._wireDiscogsImport(isStale);
    }

    /** Other imports' Discogs → Import Collection; rewired when the block is redrawn. */
    _wireDiscogsImport(isStale = () => false) {
        document.getElementById('discogsImportBtn')?.addEventListener('click', async () => {
            const btn = document.getElementById('discogsImportBtn');
            const status = document.getElementById('discogsImportStatus');
            btn.disabled = true; status.textContent = 'Fetching...';
            try {
                const tracks = await this.integrationManager.importDiscogsCollection({
                    onProgress: ({ completed, total, title }) => {
                        if (!isStale()) status.textContent = title
                            ? `Reading tracklists ${completed + 1}/${total}: ${title}`
                            : `Saving tracks from ${total} releases…`;
                    },
                });
                if (isStale()) return;
                this._invalidateTracks();
                status.textContent = `Imported ${tracks.length} tracks from Discogs.`;
                btn.disabled = false;
            } catch (err) {
            if (isStale()) return; status.textContent = err.message; status.className = 'import-status error'; btn.disabled = false; }
        });
    }

    _setupCSVListeners() {
        // Library file…: the Import Wizard's reader and the one commit route (library-import.js).
        const card = document.getElementById('settingsOtherImports');
        if (card) import('../library-import.js').then(({ wireLibraryImport }) => wireLibraryImport(card, { onImported: () => this._invalidateTracks() }))
            .catch((err) => console.error('[library import]', err));

        document.getElementById('shazamCSVInput')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0]; if (!file) return;
            const status = document.getElementById('csvImportStatus');
            try {
                const tracks = await this.integrationManager.importShazamCSV(await file.text());
                this._invalidateTracks();
                status.textContent = `Imported ${tracks.length} Shazam tracks.`; status.className = 'import-status';
            } catch (err) { status.textContent = err.message; status.className = 'import-status error'; }
            e.target.value = '';
        });
    }

    _setupIngestUI() {
        const dropzone = document.getElementById('ingestDropzone');
        const fileInput = document.getElementById('ingestFileInput');
        const browseBtn = document.getElementById('ingestBrowseBtn');
        const rescanBtn = document.getElementById('runIngestBtn');
        const status = document.getElementById('ingestStatus');
        const activeList = document.getElementById('ingestActive');
        const errorList = document.getElementById('ingestErrors');
        const totalsEl = document.getElementById('ingestTotals');
        const extrasEl = document.getElementById('ingestExtras');
        const inboxCount = document.getElementById('ingestInboxCount');
        const inboxFiles = document.getElementById('ingestInboxFiles');
        const watcherWarning = document.getElementById('ingestWatcherWarning');
        if (!dropzone) return;

        // A dead watcher is silent by nature: files land in the inbox and simply
        // never get picked up. Say so, and point at the manual path out.
        const showWatcherStopped = (detail) => {
            if (!watcherWarning) return;
            watcherWarning.textContent = `Inbox watcher stopped${detail ? ` (${detail})` : ''}. `
                + `Dropped files won't be picked up automatically — use “Scan inbox”, or restart the server.`;
            watcherWarning.hidden = false;
        };

        // Human labels for engine stage values.
        const STAGE_LABELS = {
            'reading-tags': 'Reading tags',
            'converting': 'Converting to MP3',
            'archiving': 'Archiving FLAC',
            'organizing': 'Organizing',
            'uploading': 'Uploading',
            'starting': 'Starting…',
        };

        const rows = new Map();   // filename → active <li>
        const errs = new Map();   // filename → error <li>
        let totals = { total: 0, done: 0, errors: 0 };

        const fmtSize = (n) => {
            if (!n) return '—';
            if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
            return `${Math.round(n / 1024)} KB`;
        };

        const renderTotals = () => {
            if (totals.total === 0) { totalsEl.textContent = ''; return; }
            const pending = Math.max(0, totals.total - totals.done - totals.errors);
            totalsEl.textContent = `${totals.done}/${totals.total} done · ${totals.errors} error${totals.errors === 1 ? '' : 's'} · ${pending} pending`;
        };

        const renderIdle = () => {
            activeList.innerHTML = `<li class="ingest-row muted">Idle — waiting for new files</li>`;
            rows.clear();
        };

        const rekordboxCountEl = document.getElementById('rekordboxPendingCount');
        const rekordboxHintEl = document.getElementById('rekordboxPendingHint');
        const rekordboxStatusEl = document.getElementById('rekordboxStatus');
        let rekordboxPaths = null;

        const refreshRekordboxPending = async () => {
            if (!rekordboxCountEl) return;
            try {
                const res = await fetch('/api/ingest/rekordbox/pending');
                const data = await res.json();
                rekordboxPaths = data.paths || null;
                rekordboxCountEl.textContent = data.count === 0 ? 'none queued' : `${data.count} track${data.count === 1 ? '' : 's'} queued`;
            } catch {
                rekordboxCountEl.textContent = 'unavailable';
            }
        };

        const refreshInbox = async () => {
            try {
                const res = await fetch('/api/ingest/inbox');
                const data = await res.json();
                const unsupported = data.unsupported || [];
                const total = data.files.length + unsupported.length;
                inboxCount.textContent = inboxCountText(data);
                if (data.watcher === 'stopped') showWatcherStopped();
                else if (watcherWarning) watcherWarning.hidden = true;
                if (total === 0) {
                    inboxFiles.innerHTML = `<li class="muted">Inbox is empty</li>`;
                    return;
                }
                const row = (name, detail) =>
                    `<li><span class="ingest-inbox-name">${this.escapeHtml(name)}</span><span class="muted">${detail}</span></li>`;
                inboxFiles.innerHTML = [
                    // Its MP3 is in the library; the original stays here until the lossless folder is back.
                    ...data.files.map((f) => row(f.name, f.waiting ? waitingRowText(data.lossless) : fmtSize(f.size))),
                    ...unsupported.map((f) => row(f.name, 'Not supported')),
                ].join('');
            } catch (err) {
                inboxCount.textContent = 'unavailable';
            }
        };

        const ensureRow = (name) => {
            let li = rows.get(name);
            if (!li) {
                // Clear the idle placeholder if present.
                if (activeList.querySelector('.ingest-row.muted')) activeList.innerHTML = '';
                li = document.createElement('li');
                li.className = 'ingest-row';
                li.innerHTML = `<span class="ingest-name"></span><span class="ingest-stage">queued</span>`;
                li.querySelector('.ingest-name').textContent = name;
                activeList.appendChild(li);
                rows.set(name, li);
            }
            return li;
        };
        const setStage = (name, stageText, cls = '') => {
            const li = ensureRow(name);
            li.querySelector('.ingest-stage').textContent = stageText;
            li.className = `ingest-row ${cls}`.trim();
        };
        const removeRow = (name) => {
            const li = rows.get(name);
            if (li) { li.remove(); rows.delete(name); }
        };
        const clearError = (name) => {
            const li = errs.get(name);
            if (li) { li.remove(); errs.delete(name); }
        };
        const addError = (name, message, inboxPath = name) => {
            clearError(name);
            const li = document.createElement('li');
            li.className = 'ingest-error-row';
            const ts = new Date().toLocaleTimeString();
            li.innerHTML = `
                <span class="ingest-name"></span>
                <span class="ingest-error-msg"></span>
                <span class="muted ingest-error-ts">${ts}</span>
                <button type="button" class="btn btn-sm ingest-retry-btn">Retry</button>
                <button type="button" class="btn btn-link ingest-dismiss-btn" title="Dismiss" aria-label="Dismiss">×</button>
            `;
            li.querySelector('.ingest-name').textContent = name;
            li.querySelector('.ingest-error-msg').textContent = message;
            li.querySelector('.ingest-retry-btn').addEventListener('click', async () => {
                const btn = li.querySelector('.ingest-retry-btn');
                btn.disabled = true;
                try {
                    const res = await fetch('/api/ingest/retry', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ filename: inboxPath }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Retry failed');
                } catch (err) {
                    btn.disabled = false;
                    li.querySelector('.ingest-error-msg').textContent = err.message;
                }
            });
            li.querySelector('.ingest-dismiss-btn').addEventListener('click', () => clearError(name));
            errorList.appendChild(li);
            errs.set(name, li);
        };

        // Subscribe to SSE stream (one per view load; EventSource auto-reconnects)
        if (this._ingestSSE) { try { this._ingestSSE.close(); } catch {} }
        try {
            const es = new EventSource('/api/ingest/events');
            this._ingestSSE = es;
            es.onmessage = (ev) => {
                let evt; try { evt = JSON.parse(ev.data); } catch { return; }
                switch (evt.type) {
                    case 'run:start':
                        totals = { total: evt.count || 0, done: 0, errors: 0 };
                        renderTotals();
                        if (extrasEl) { extrasEl.innerHTML = ''; extrasEl.hidden = true; }
                        if (evt.count > 0) status.textContent = `Processing ${evt.count} file(s)...`;
                        break;
                    case 'run:skipped':
                        // Watcher fired while a run was active; engine will pick up new files
                        // on the next tick. Nothing to show — surfacing it would just confuse.
                        break;
                    case 'watcher:error':
                        showWatcherStopped(evt.code || evt.error);
                        break;
                    case 'file:start':
                        setStage(evt.file, STAGE_LABELS.starting, 'active');
                        break;
                    case 'file:stage': {
                        const label = STAGE_LABELS[evt.stage] || evt.stage;
                        setStage(evt.file, `${label}…`, 'active');
                        break;
                    }
                    case 'file:done':
                        totals.done += 1;
                        renderTotals();
                        removeRow(evt.file);
                        clearError(evt.file); // a successful retry wipes the error
                        refreshInbox();
                        refreshRekordboxPending();
                        // The engine wrote the song's track row; the next view reads it.
                        if (evt.trackId) this._invalidateTracks();
                        break;
                    case 'file:error':
                        totals.errors += 1;
                        renderTotals();
                        removeRow(evt.file);
                        addError(evt.file, evt.error || 'Unknown error', evt.inboxPath || evt.file);
                        refreshInbox();
                        break;
                    case 'run:done':
                        status.textContent = runDoneText(evt);
                        if (extrasEl) {
                            extrasEl.innerHTML = extrasNotesHtml(evt.extras);
                            extrasEl.hidden = !extrasEl.innerHTML;
                        }
                        if (rows.size === 0) renderIdle();
                        refreshInbox();
                        break;
                }
            };
        } catch (err) { console.warn('SSE unavailable:', err); }

        const uploadFiles = async (fileList) => {
            const files = [...fileList];
            if (!files.length) return;
            for (const f of files) setStage(f.name, `${STAGE_LABELS.uploading}…`, 'active');
            const fd = new FormData();
            for (const f of files) fd.append('files', f);
            status.textContent = `Uploading ${files.length} file(s)...`;
            try {
                const res = await fetch('/api/ingest/upload', { method: 'POST', body: fd });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
                status.textContent = `Uploaded ${data.received} file(s), processing...`;
                refreshInbox();
            } catch (err) {
                status.textContent = err.message;
                status.className = 'import-status error';
                for (const f of files) {
                    removeRow(f.name);
                    addError(f.name, err.message);
                }
            }
        };

        refreshInbox();
        refreshRekordboxPending();
        renderIdle();

        document.getElementById('rekordboxClearBtn')?.addEventListener('click', async () => {
            const btn = document.getElementById('rekordboxClearBtn');
            btn.disabled = true;
            try {
                const res = await fetch('/api/ingest/rekordbox/clear', { method: 'POST' });
                if (!res.ok) throw new Error(`Error ${res.status}`);
                rekordboxStatusEl.textContent = 'Cleared.';
                rekordboxStatusEl.className = 'import-status';
                refreshRekordboxPending();
            } catch (err) {
                rekordboxStatusEl.textContent = err.message;
                rekordboxStatusEl.className = 'import-status error';
            } finally { btn.disabled = false; }
        });

        document.getElementById('rekordboxOpenFolderBtn')?.addEventListener('click', () => {
            if (!rekordboxPaths) { rekordboxStatusEl.textContent = 'No paths yet.'; return; }
            rekordboxHintEl.innerHTML = `
                Folder: <code>${this.escapeHtml(rekordboxPaths.dir)}</code><br>
                M3U: <code>${this.escapeHtml(rekordboxPaths.m3u8)}</code><br>
                XML: <code>${this.escapeHtml(rekordboxPaths.xml)}</code>
            `;
        });

        browseBtn?.addEventListener('click', () => fileInput.click());
        fileInput?.addEventListener('change', (e) => { uploadFiles(e.target.files); e.target.value = ''; });

        ['dragenter', 'dragover'].forEach(evt => dropzone.addEventListener(evt, (e) => {
            e.preventDefault(); e.stopPropagation(); dropzone.classList.add('drag-over');
        }));
        ['dragleave', 'drop'].forEach(evt => dropzone.addEventListener(evt, (e) => {
            e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('drag-over');
        }));
        dropzone.addEventListener('drop', (e) => {
            if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
        });

        rescanBtn?.addEventListener('click', async () => {
            rescanBtn.disabled = true;
            status.textContent = 'Scanning inbox...';
            status.className = 'import-status';
            try {
                const res = await fetch('/api/ingest/run', { method: 'POST' });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Server error');
                if (data.processed === 0 && !data.skipped) status.textContent = data.waiting || data.errors?.length ? runDoneText(data) : 'Inbox is empty.';
            } catch (err) {
                status.textContent = err.message;
                status.className = 'import-status error';
            } finally { rescanBtn.disabled = false; }
        });
    }
}
