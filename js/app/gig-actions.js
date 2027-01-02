// Gigs from the app: resolving a gig's tracks, Rekordbox export and import, the gig dialogs
// and the playlist membership index. Mixed into the app by app.js (mixin.js).
import { listGigs } from '../gigs.js';
import { buildMembershipIndex } from '../gig-membership.js';
import { openRekordboxImportModal } from '../rekordbox-import.js';
import { readRekordboxImportMode, writeRekordboxImportMode } from '../settings.js';
import { playlistsCellHtml } from '../collection-columns.js';
import { escapeHtml } from '../html.js';
import { cycleDialogFocus, isTopmostBackdrop } from './backdrop.js';

export class GigActionsPart {
    // Look tracks up against the UNFILTERED IndexedDB store. Bypasses
    // `bandcamp_exclude_from_library` (applied inside
    // IntegrationManager.getAllTracks) and the merge-time hidden-id pruning
    // in `_computeMerge`. Used only for the gig-export resolve path so a gig
    // built when a track was visible doesn't drop just because the user later
    // toggled a Collection-view setting or re-imported the library.
    async _unfilteredTracksById() {
        const db = this.integrationManager?.database;
        if (!db || typeof db.getTracks !== 'function') {
            const all = await this._allTracks();
            const m = new Map();
            for (const t of all || []) m.set(t.id, t);
            return m;
        }
        const tracks = await this._unfilteredTracks();
        const m = new Map();
        for (const t of tracks || []) m.set(t.id, t);
        return m;
    }

    // Resolve a gig's stored trackIds against the unfiltered library and
    // bucket each into resolvable / unresolvable. Each unresolved track gets
    // a reason string the pre-export modal can show.
    //
    // BPM-roll lanes are populated AFTER all other lanes resolve, by taking
    // the union of those lanes' POST-DROP trackIds and sorting by BPM asc.
    // This guarantees BPM never includes tracks that were dropped (no local
    // path, missing from library) elsewhere in the gig.
    _resolveGigTracks(gig, byIdUnfiltered) {
        const playlists = Array.isArray(gig.playlists) ? gig.playlists : [];
        const exportPlaylists = playlists.map((p) => ({
            name: p.name || 'Untitled',
            tracks: [],
            isBpmRoll: !!p?.isBpmRoll,
        }));
        const dropped = []; // { laneName, trackId, reason, hint?, track? }

        const buildExportTrack = (t) => ({
            trackId: t.id,
            name: t.title || '',
            artist: t.artist || '',
            album: t.album || '',
            genre: t.genre || '',
            bpm: t.bpm || null,
            comments: t.comments || '',
            year: t.year || null,
            localPath: t.local_path || t.path || '',
        });

        // Pass 1: resolve every non-BPM-roll lane against the library.
        for (let i = 0; i < playlists.length; i += 1) {
            const p = playlists[i];
            if (p?.isBpmRoll) continue;
            const lane = exportPlaylists[i];
            for (const tid of (p.trackIds || [])) {
                const t = byIdUnfiltered.get(tid);
                if (!t) {
                    dropped.push({ laneName: lane.name, trackId: tid, reason: 'not-in-library' });
                    continue;
                }
                const localPath = t.local_path || t.path || '';
                if (!localPath) {
                    dropped.push({ laneName: lane.name, trackId: tid, reason: 'no-local-path', track: t });
                    continue;
                }
                lane.tracks.push(buildExportTrack(t));
            }
        }

        // Pass 2: populate each BPM-roll lane from the POST-DROP union of the
        // other lanes' resolved tracks, sorted by BPM ascending. Tracks with
        // no/invalid BPM sink to the bottom in their first-seen order.
        const parseBpm = (v) => {
            if (v == null || v === '') return NaN;
            const n = typeof v === 'number' ? v : parseFloat(v);
            return Number.isFinite(n) && n > 0 ? n : NaN;
        };
        for (let i = 0; i < exportPlaylists.length; i += 1) {
            if (!exportPlaylists[i].isBpmRoll) continue;
            const seen = new Set();
            const pool = [];
            for (let j = 0; j < exportPlaylists.length; j += 1) {
                if (j === i) continue;
                if (exportPlaylists[j].isBpmRoll) continue;
                for (const tr of exportPlaylists[j].tracks) {
                    if (seen.has(tr.trackId)) continue;
                    seen.add(tr.trackId);
                    pool.push(tr);
                }
            }
            pool.sort((a, b) => {
                const aN = parseBpm(a.bpm);
                const bN = parseBpm(b.bpm);
                const aBad = Number.isNaN(aN);
                const bBad = Number.isNaN(bN);
                if (aBad && bBad) return 0;
                if (aBad) return 1;
                if (bBad) return -1;
                return aN - bN;
            });
            exportPlaylists[i].tracks = pool;
        }

        // Strip the transient flag — server doesn't need it.
        for (const lane of exportPlaylists) delete lane.isBpmRoll;

        return { exportPlaylists, dropped };
    }

    // Build a `gigs` payload reflecting EVERY gig in IDB with each lane's
    // tracks already resolved to the export shape. This is what the server
    // needs to keep ~/Music/umm.xml comprehensive across all gigs (not just
    // the one being exported right now).
    //
    // The `hideFromRekordbox` flag is forwarded so the server-side writer can
    // skip those gigs when composing umm.xml. The full record is still
    // snapshotted to gigs-snapshot.json so toggling the flag back later
    // re-includes the gig without needing the client to resend playlists.
    async _buildAllGigsPayload(byIdUnfiltered) {
        const db = this.integrationManager?.database;
        if (!db) return [];
        const all = await listGigs(db);
        return (all || []).map((g) => {
            const { exportPlaylists } = this._resolveGigTracks(g, byIdUnfiltered);
            return {
                name: g.name || 'Untitled gig',
                gigDate: g.gigDate || null,
                hideFromRekordbox: !!g.hideFromRekordbox,
                playlists: exportPlaylists,
            };
        });
    }

    /** Push the current gig roster (with `hideFromRekordbox` flags) to the
     *  server, which snapshots it + re-emits ~/Music/umm.xml. Called whenever
     *  the user toggles a gig's sidebar visibility or wipes the sidebar.
     *  Returns the parsed response (or null on failure). */
    async _syncRekordboxSidebar() {
        this.showNotification('Working edits are saved. umm.xml follows in a few seconds.', 'info');
        return null;
    }

    // `targetGigId` pins the import onto one gig (detail view "Update from
    // Rekordbox"). Without it the modal offers existing-gig vs new-gig, with
    // the folder-name match preselected. Merge/replace default lives in
    // Settings; the modal's "make this my default" checkbox writes the same key.
    async _onImportRekordboxXml(targetGigId = null) {
        const db = this.integrationManager?.database;
        if (!db) return;
        const result = await openRekordboxImportModal({
            database: db,
            // Use the unfiltered IDB roster so we match against every track,
            // not just what's currently visible in Collection.
            fetchAllTracks: async () => {
                if (typeof db.getTracks === 'function') return await db.getTracks();
                return await this._allTracks();
            },
            listGigs: () => listGigs(db, { sort: 'updatedAt' }),
            targetGigId,
            getDefaultMode: () => readRekordboxImportMode(db),
            setDefaultMode: (mode) => writeRekordboxImportMode(db, mode),
            notify: (msg, kind) => this.showNotification?.(msg, kind),
        });
        if (!result) return;
        // New library records may have been added — invalidate caches.
        this._invalidateTracks();
        // Land on the gig (new or updated) so the BPM lane's fresh union is visible.
        this.navigate({ view: 'gigs', id: result.gigId });
    }

    // Shared in-app field dialog for playlist and gig-folder names. Native
    // prompts are unreliable in the embedded app shell, so every gig action
    // that requires text entry uses this visible form instead.
    _openGigFieldModal({ title, description = '', label, value = '', type = 'text', submitLabel = 'Save', allowBlank = false, onSubmit = null }) {
        return new Promise((resolve) => {
            const opener = document.activeElement;
            const backdrop = document.createElement('div');
            backdrop.className = 'enrich-backdrop';
            const dialog = document.createElement('form');
            dialog.className = 'enrich-dialog gig-create-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-label', title);
            dialog.innerHTML = `
                <header class="enrich-head">
                    <h2>${escapeHtml(title)}</h2>
                    ${description ? `<p class="muted">${escapeHtml(description)}</p>` : ''}
                </header>
                <div class="enrich-body gig-create-fields">
                    <label class="gig-create-label" for="gigFieldValue">${escapeHtml(label)}</label>
                    <input class="gig-create-input" id="gigFieldValue" name="value" type="${type}" value="${escapeHtml(String(value || ''))}" autocomplete="off">
                    <p class="error" data-field-error hidden></p>
                </div>
                <footer class="enrich-foot">
                    <div class="enrich-foot-left"></div>
                    <div class="enrich-foot-right">
                        <button type="button" class="btn btn-sm btn-secondary" data-cancel>Cancel</button>
                        <button type="submit" class="btn btn-sm">${escapeHtml(submitLabel)}</button>
                    </div>
                </footer>`;
            backdrop.appendChild(dialog);
            document.body.appendChild(backdrop);

            const input = dialog.elements.value;
            const errorEl = dialog.querySelector('[data-field-error]');
            let saving = false;
            const finish = (result) => {
                if (saving) return;
                backdrop.remove();
                opener?.focus?.();
                document.removeEventListener('keydown', onKeyDown);
                resolve(result);
            };
            const onKeyDown = (event) => {
                if (!isTopmostBackdrop(backdrop)) return;
                cycleDialogFocus(event, dialog);
                if (event.key === 'Escape') finish(null);
            };
            document.addEventListener('keydown', onKeyDown);
            backdrop.addEventListener('click', (event) => {
                if (event.target === backdrop) finish(null);
            });
            dialog.querySelector('[data-cancel]')?.addEventListener('click', () => finish(null));
            dialog.addEventListener('submit', async (event) => {
                event.preventDefault();
                const next = String(input?.value || '').trim();
                if (!allowBlank && !next) {
                    errorEl.textContent = `${label} is required.`;
                    errorEl.hidden = false;
                    input?.focus();
                    return;
                }
                if (saving) return;
                if (onSubmit) {
                    const submit = dialog.querySelector('[type="submit"]');
                    saving = input.readOnly = submit.disabled = true;
                    try { await onSubmit(next); }
                    catch (error) {
                        errorEl.textContent = error.message;
                        errorEl.hidden = false;
                        submit.textContent = 'Retry';
                        input.focus();
                        return;
                    } finally { saving = input.readOnly = submit.disabled = false; }
                }
                finish(next);
            });
            requestAnimationFrame(() => input?.focus());
        });
    }

    _openGigConfirmModal({ title, message, confirmLabel }) {
        return new Promise((resolve) => {
            const opener = document.activeElement;
            const backdrop = document.createElement('div');
            backdrop.className = 'enrich-backdrop';
            const dialog = document.createElement('div');
            dialog.className = 'enrich-dialog gig-export-confirm-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-label', title);
            dialog.innerHTML = `
                <header class="enrich-head">
                    <h2>${escapeHtml(title)}</h2>
                    ${message ? `<p>${escapeHtml(message)}</p>` : ''}
                </header>
                <footer class="enrich-foot">
                    <div class="enrich-foot-left"></div>
                    <div class="enrich-foot-right">
                        <button type="button" class="btn btn-sm btn-secondary" data-cancel>Cancel</button>
                        <button type="button" class="btn btn-sm" data-confirm>${escapeHtml(confirmLabel)}</button>
                    </div>
                </footer>`;
            backdrop.appendChild(dialog);
            document.body.appendChild(backdrop);

            const close = (result) => {
                backdrop.remove();
                opener?.focus?.();
                document.removeEventListener('keydown', onKeyDown);
                resolve(result);
            };
            const onKeyDown = (event) => {
                if (!isTopmostBackdrop(backdrop)) return;
                cycleDialogFocus(event, dialog);
                if (event.key === 'Escape') close(false);
            };
            document.addEventListener('keydown', onKeyDown);
            backdrop.addEventListener('click', (event) => {
                if (event.target === backdrop) close(false);
            });
            dialog.querySelector('[data-cancel]')?.addEventListener('click', () => close(false));
            dialog.querySelector('[data-confirm]')?.addEventListener('click', () => close(true));
            requestAnimationFrame(() => dialog.querySelector('[data-confirm]')?.focus());
        });
    }

    // Track → [{ gigId, gigName, laneId, laneName }] (gig membership Phase 2).
    // Built from gigs already in memory on first read; any gig write drops it
    // (gigs.js notifies) and visible Gigs cells refresh in place.
    async _membershipIndex() {
        if (this.__membershipIndex) return this.__membershipIndex;
        const db = this.integrationManager?.database;
        const gigs = db ? await listGigs(db).catch(() => []) : [];
        this.__membershipIndex = buildMembershipIndex(gigs);
        return this.__membershipIndex;
    }
    _dropMembershipIndex() {
        this.__membershipIndex = null;
        if (!document.querySelector('td[data-membership-id]')) return;
        this._membershipIndex().then((index) => {
            document.querySelectorAll('td[data-membership-id]').forEach((cell) => {
                const id = cell.dataset.membershipId;
                cell.outerHTML = playlistsCellHtml(id, index.get(String(id))).replace(/^<td/, '<td data-col="gigs"');
            });
        }).catch(() => {});
    }
}
