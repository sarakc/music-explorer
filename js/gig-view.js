// Gig dialogs: the add-tracks track picker, the add-to-gig playlist picker, the create-gig
// modal, prune and duplicate. The gig screen itself is the playlists screen
// (playlists-view.js). `this.app` is the App instance for database access, notifications,
// navigation and the generic field and confirm modals.
import FilterEngine from './filter-engine.js';
import { facetOptionsHtml } from './facet-options.js';
import { writeGigTarget } from './track-actions.js';
import { laneMembership, nextLaneState, membershipDiff } from './gig-membership.js';
import {
    createGig, listGigs, getGig, addPlaylistToGig, addTracksToGigPlaylist,
    seedDefaultGigLanes, setGigPlaylists, ensureLaneIds, setLaneMembership,
} from './gigs.js';
import { escapeHtml } from './html.js';


// Escape should only dismiss the topmost in-app dialog. Every modal backdrop
// registers its own document keydown listener, so without this guard one key
// press collapses the whole stack.
const isTopmostBackdrop = (backdrop) => {
    const all = document.querySelectorAll('.enrich-backdrop');
    return all.length > 0 && all[all.length - 1] === backdrop;
};

// Lane rows of the membership editor. A row is a laneMembership() entry;
// `some` renders indeterminate (the caller sets the DOM property after
// injecting), BPM lanes render disabled with `auto`.
export function renderLaneRows(rows) {
    if (!rows?.length) {
        return '<div class="gig-lane-picker-empty muted">This gig has no playlists yet. <button type="button" class="link-chip chip-sm" data-add-lane>Add one</button></div>';
    }
    return rows.map((row) => {
        if (row.isBpmRoll) {
            return `<label class="gig-lane-picker-lane is-auto"><input type="checkbox" disabled> <span class="gig-lane-picker-name">${escapeHtml(row.name || 'BPM')}</span> <span class="muted">auto</span></label>`;
        }
        const checked = row.state === 'all' ? ' checked' : '';
        const some = row.state === 'some' ? ' data-indeterminate="true"' : '';
        const count = row.state === 'some' ? `${row.inCount} of the selection` : row.state === 'all' ? 'all selected' : '';
        return `<label class="gig-lane-picker-lane${row.state === 'all' ? ' is-active' : ''}"><input type="checkbox" data-lane-id="${escapeHtml(row.laneId ?? '')}"${checked}${some}> <span class="gig-lane-picker-name">${escapeHtml(row.name || 'Untitled')}</span>${count ? ` <span class="muted">${count}</span>` : ''}</label>`;
    }).join('');
}

export function describeDiff({ add = [], remove = [] } = {}) {
    const parts = [];
    if (add.length) parts.push(`Add to ${add.length}`);
    if (remove.length) parts.push(`${parts.length ? 'remove' : 'Remove'} from ${remove.length}`);
    return parts.length ? parts.join(' · ') : 'Save';
}

export default class GigView {
    constructor({ app }) {
        this.app = app;
    }

    /** The gig screen is the playlists screen (playlists-view.js): draw it again after a dialog here changed a gig. */
    render() { return this.app._playlistsView?.refresh(); }

    // ── Prune broken tracks (#2) ───────────────────────────────────────
    // Walks every non-BPM-roll lane and drops trackIds that don't resolve to
    // a usable record (no library entry, no local path, etc.). Surfaces the
    // dropped set in a confirm modal before persisting. BPM-roll lanes have
    // empty `trackIds` by design, so they're skipped.
    async _pruneBrokenGigTracks(gigId) {
        const db = this.app.integrationManager?.database;
        if (!db) return;
        const gig = await getGig(db, gigId);
        if (!gig) return;
        const byId = await this.app._unfilteredTracksById();
        const { dropped } = this.app._resolveGigTracks(gig, byId);
        if (!dropped.length) {
            this.app.showNotification?.('No broken tracks in this gig.', 'info');
            return;
        }
        const proceed = await this._showPruneModal({ dropped, gig });
        if (!proceed) return;

        // Build a `dropped` lookup so the rewrite is O(N).
        const droppedSet = new Set();
        for (const d of dropped) droppedSet.add(`${d.laneName}::${d.trackId}`);

        const playlists = Array.isArray(gig.playlists) ? gig.playlists : [];
        const nextPlaylists = playlists.map((p) => {
            // BPM-roll lanes carry empty trackIds by design — leave them alone.
            if (p?.isBpmRoll) return { ...p, trackIds: [] };
            const laneName = p.name || 'Untitled';
            const filtered = (p.trackIds || []).filter(
                (tid) => !droppedSet.has(`${laneName}::${tid}`),
            );
            return { ...p, trackIds: filtered };
        });

        await setGigPlaylists(db, gigId, nextPlaylists);
        this.app.showNotification?.(
            `Pruned ${dropped.length} ${dropped.length === 1 ? 'track' : 'tracks'} from ${gig.name || 'gig'}.`,
            'success',
        );
        this.render();
    }

    _showPruneModal({ dropped, gig }) {
        return new Promise((resolve) => {
            const backdrop = document.createElement('div');
            backdrop.className = 'enrich-backdrop';
            const dialog = document.createElement('div');
            dialog.className = 'enrich-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-label', 'Prune broken tracks');
            backdrop.appendChild(dialog);
            document.body.appendChild(backdrop);

            const close = (val) => {
                backdrop.remove();
                document.removeEventListener('keydown', escHandler);
                resolve(val);
            };
            const escHandler = (e) => { if (e.key === 'Escape' && isTopmostBackdrop(backdrop)) close(false); };
            document.addEventListener('keydown', escHandler);
            backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(false); });

            const reasonLabel = {
                'not-in-library': 'Missing from library',
                'no-local-path': 'No local file (Bandcamp / Discogs / streaming row)',
                'path-outside-roots': 'Path outside LIBRARY_DIR / LOSSLESS_DIR',
            };
            const byReason = new Map();
            for (const d of dropped) {
                if (!byReason.has(d.reason)) byReason.set(d.reason, []);
                byReason.get(d.reason).push(d);
            }
            const groupsHtml = Array.from(byReason.entries()).map(([reason, items]) => {
                const rowsHtml = items.slice(0, 100).map((d) => {
                    const t = d.track;
                    const label = t
                        ? `${escapeHtml(t.artist || 'Unknown')} – ${escapeHtml(t.title || d.trackId)}`
                        : `<code>${escapeHtml(d.trackId)}</code>`;
                    return `<li><span class="muted">[${escapeHtml(d.laneName)}]</span> ${label}</li>`;
                }).join('');
                const overflow = items.length > 100
                    ? `<li class="muted">…and ${items.length - 100} more</li>`
                    : '';
                return `<section class="export-drop-group">
                    <h3>${escapeHtml(reasonLabel[reason] || reason)} <span class="muted">· ${items.length}</span></h3>
                    <ul class="export-drop-list">${rowsHtml}${overflow}</ul>
                </section>`;
            }).join('');

            dialog.innerHTML = `
                <header class="enrich-head">
                    <h2>Prune broken tracks from "${escapeHtml(gig.name || 'Gig')}"</h2>
                    <p><strong>${dropped.length} ${dropped.length === 1 ? 'track will be removed' : 'tracks will be removed'}</strong> from this gig. Files on disk are not touched.</p>
                </header>
                <div class="enrich-body export-drop-body">${groupsHtml}</div>
                <footer class="enrich-foot">
                    <div class="enrich-foot-left"></div>
                    <div class="enrich-foot-right">
                        <button type="button" class="btn btn-sm btn-secondary" data-cancel>Cancel</button>
                        <button type="button" class="btn btn-sm" data-confirm>Remove ${dropped.length} broken ${dropped.length === 1 ? 'track' : 'tracks'}</button>
                    </div>
                </footer>
            `;
            dialog.querySelector('[data-cancel]')?.addEventListener('click', () => close(false));
            dialog.querySelector('[data-confirm]')?.addEventListener('click', () => close(true));
        });
    }

    async _openTrackPicker(gigId, laneIdx) {
        const db = this.app.integrationManager?.database;
        if (!db) return;
        const all = await this.app._allTracks();
        // Picker only shows tracks with both `availability === 'local'` AND a
        // resolvable file path. Without a local_path the gig export has nothing
        // to point Rekordbox at, so it's better to hide the row up-front than
        // to silently drop it later (P5.4 export bug).
        const locals = (all || []).filter((t) => t.availability === 'local' && (t.local_path || t.path));
        const g = await getGig(db, gigId);
        const lane = g?.playlists?.[laneIdx];
        if (!lane) return;
        if (lane.isBpmRoll) {
            // Defensive: the Add-tracks button is hidden on auto-derived lanes,
            // so we shouldn't get here in normal flow.
            this.app.showNotification?.('BPM playlist is auto-built from other playlists; add tracks there.', 'info');
            return;
        }

        // Map of trackId -> [laneName, …] across this gig so we can show
        // "In <lane>" hints and disable rows already in the current lane.
        const inLanes = new Map();
        for (const p of (g.playlists || [])) {
            for (const tid of p.trackIds || []) {
                if (!inLanes.has(tid)) inLanes.set(tid, []);
                inLanes.get(tid).push(p.name || 'Untitled');
            }
        }
        const inThisLane = new Set(lane.trackIds || []);

        // Favorites snapshot (artists / labels / track-level stars).
        const favs = await db.listFavorites().catch(() => []);
        const favArtists = new Set();
        const favLabels = new Set();
        const favTrackIds = new Set();
        for (const f of favs) {
            if (!f) continue;
            const name = String(f.name || '').trim().toLowerCase();
            if (f.type === 'artist' && name) favArtists.add(name);
            else if (f.type === 'label' && name) favLabels.add(name);
            else if (f.type === 'track' && f.name) favTrackIds.add(String(f.name));
        }

        // Per-picker FilterEngine — independent of Collection's live scope.
        const pickerEngine = new FilterEngine();
        let favoritesOnly = false;

        const backdrop = document.createElement('div');
        backdrop.className = 'enrich-backdrop gig-picker-backdrop';
        const dialog = document.createElement('div');
        dialog.className = 'enrich-dialog gig-picker-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Add tracks to playlist');
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);

        const close = () => {
            backdrop.remove();
            document.removeEventListener('keydown', escHandler);
        };
        const escHandler = (e) => { if (e.key === 'Escape' && isTopmostBackdrop(backdrop)) close(); };
        document.addEventListener('keydown', escHandler);
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

        const matchesFavorites = (t) => {
            if (favTrackIds.has(String(t.id))) return true;
            if (t.artist && favArtists.has(String(t.artist).trim().toLowerCase())) return true;
            if (t.label && favLabels.has(String(t.label).trim().toLowerCase())) return true;
            return false;
        };

        const renderRows = (list) => {
            const ROW_CAP = 500;
            const rows = list.slice(0, ROW_CAP).map((t) => {
                const dupHint = inLanes.get(t.id);
                const isInThis = inThisLane.has(t.id);
                const dupBadge = dupHint && dupHint.length
                    ? `<span class="gig-picker-inlane" title="Already in: ${escapeHtml(dupHint.join(', '))}">In ${escapeHtml(dupHint[0])}${dupHint.length > 1 ? ` +${dupHint.length - 1}` : ''}</span>`
                    : '';
                return `
                    <label class="gig-picker-row${isInThis ? ' is-in-lane' : ''}${dupHint ? ' is-dup' : ''}">
                        <input type="checkbox" data-pick="${escapeHtml(t.id)}"${isInThis ? ' disabled' : ''}>
                        <span class="gig-picker-title">${escapeHtml(t.title || '(untitled)')}${dupBadge}</span>
                        <span class="gig-picker-artist">${escapeHtml(t.artist || '')}</span>
                        <span class="gig-picker-bpm">${t.bpm ? Math.round(Number(t.bpm)) : ''}</span>
                        <span class="gig-picker-genre">${escapeHtml(t.genre || '')}</span>
                    </label>
                `;
            }).join('');
            const overflow = list.length > ROW_CAP
                ? `<div class="gig-picker-overflow muted">Showing ${ROW_CAP} of ${list.length} matches. Add facets to narrow.</div>`
                : '';
            return rows + overflow;
        };

        dialog.innerHTML = `
            <header class="enrich-head">
                <h2>Add tracks to "${escapeHtml(lane.name)}"</h2>
                <p class="muted" data-picker-summary></p>
            </header>
            <div class="gig-picker-facets" data-picker-facets></div>
            <div class="gig-picker-search-row">
                <input type="search" class="gig-picker-search" placeholder="Filter by title / artist / genre…" autofocus />
                <label class="gig-picker-fav-toggle">
                    <input type="checkbox" data-picker-fav>
                    <span>Favorites only</span>
                </label>
                <span class="gig-picker-selected" data-picker-selected>0 selected</span>
            </div>
            <div class="enrich-body gig-picker-body"></div>
            <footer class="enrich-foot">
                <div class="enrich-foot-left">
                    <button type="button" class="btn btn-sm btn-secondary" data-pick-clear>Clear selected</button>
                    <button type="button" class="btn btn-sm btn-secondary" data-pick-reset-filters>Reset filters</button>
                </div>
                <div class="enrich-foot-right">
                    <button type="button" class="btn btn-sm btn-secondary" data-pick-cancel>Cancel</button>
                    <button type="button" class="btn btn-sm" data-pick-apply>Add selected</button>
                </div>
            </footer>
        `;

        const body = dialog.querySelector('.gig-picker-body');
        const facetsEl = dialog.querySelector('[data-picker-facets]');
        const summaryEl = dialog.querySelector('[data-picker-summary]');
        const searchEl = dialog.querySelector('.gig-picker-search');
        const favEl = dialog.querySelector('[data-picker-fav]');
        const selectedLabel = dialog.querySelector('[data-picker-selected]');

        const selectedIds = new Set(); // preserved across re-renders

        const updateSelectedLabel = () => {
            selectedLabel.textContent = `${selectedIds.size} selected`;
        };

        const computeCandidates = () => {
            let list = locals;
            if (favoritesOnly) list = list.filter(matchesFavorites);
            list = pickerEngine.applyFilters(list);
            return list;
        };

        const renderFacets = (sourceTracks) => {
            const opts = pickerEngine.getFilterOptions(sourceTracks);
            const state = pickerEngine.state;
            const select = (cat, label, values) => {
                if (!values || !values.length) return '';
                const active = state[cat] || [];
                const optsHtml = facetOptionsHtml({ values: values.slice(0, 400), active, escapeHtml });
                return `<select class="filter-select gig-picker-select" data-picker-cat="${cat}">
                    <option value="">+ ${escapeHtml(label)}${active.length ? ` (${active.length})` : ''}</option>
                    ${optsHtml}
                </select>`;
            };
            const bpm = opts.bpm;
            const range = state.bpmRange || {};
            const bpmHtml = bpm
                ? `<span class="gig-picker-bpm-range">
                    <span class="muted">BPM</span>
                    <input type="number" class="gig-picker-bpm-input" data-picker-bpm="min" placeholder="${bpm.min}" value="${range.min != null ? range.min : ''}" min="0" />
                    <span class="muted">–</span>
                    <input type="number" class="gig-picker-bpm-input" data-picker-bpm="max" placeholder="${bpm.max}" value="${range.max != null ? range.max : ''}" min="0" />
                </span>`
                : '';
            const cats = [
                { key: 'genres', label: 'Genre' },
                { key: 'subgenres', label: 'Subgenre' },
                { key: 'labels', label: 'Label' },
                { key: 'tags', label: 'Tag' },
            ];
            const activePills = [];
            for (const c of cats) {
                for (const v of (state[c.key] || [])) {
                    activePills.push(`<span class="filter-pill gig-picker-pill" data-picker-pill data-picker-cat="${c.key}" data-picker-val="${escapeHtml(v)}">${c.label}: ${escapeHtml(v)} <span class="x">&times;</span></span>`);
                }
            }
            if (state.bpmRange) {
                const lo = state.bpmRange.min != null ? state.bpmRange.min : (bpm ? bpm.min : '');
                const hi = state.bpmRange.max != null ? state.bpmRange.max : (bpm ? bpm.max : '');
                activePills.push(`<span class="filter-pill gig-picker-pill" data-picker-pill data-picker-cat="bpmRange">BPM: ${lo}–${hi} <span class="x">&times;</span></span>`);
            }
            facetsEl.innerHTML = `
                <div class="gig-picker-facet-row">
                    ${select('genres', 'Genre', opts.genres)}
                    ${select('subgenres', 'Subgenre', opts.subgenres)}
                    ${select('labels', 'Label', opts.labels)}
                    ${select('tags', 'Tag', opts.tags)}
                    ${bpmHtml}
                </div>
                ${activePills.length ? `<div class="gig-picker-pills">${activePills.join('')}</div>` : ''}
            `;
        };

        const refreshBody = () => {
            const candidates = computeCandidates();
            body.innerHTML = renderRows(candidates);
            for (const cb of body.querySelectorAll('input[data-pick]')) {
                if (selectedIds.has(cb.dataset.pick)) cb.checked = true;
            }
            const newish = candidates.filter((t) => !inThisLane.has(t.id)).length;
            summaryEl.textContent = `${newish} candidate${newish === 1 ? '' : 's'} (playlist: ${lane.trackIds.length} ${lane.trackIds.length === 1 ? 'track' : 'tracks'} already)`;
        };

        const wireFacets = () => {
            facetsEl.querySelectorAll('.gig-picker-select').forEach((sel) => {
                sel.addEventListener('change', () => {
                    if (!sel.value) return;
                    pickerEngine.toggleFilter(sel.dataset.pickerCat, sel.value);
                    sel.value = '';
                    fullRefresh();
                });
            });
            facetsEl.querySelectorAll('[data-picker-pill]').forEach((pill) => {
                pill.addEventListener('click', () => {
                    const cat = pill.dataset.pickerCat;
                    if (cat === 'bpmRange') pickerEngine.setBpmRange(null, null);
                    else pickerEngine.toggleFilter(cat, pill.dataset.pickerVal);
                    fullRefresh();
                });
            });
            const commitBpm = () => {
                const minEl = facetsEl.querySelector('[data-picker-bpm="min"]');
                const maxEl = facetsEl.querySelector('[data-picker-bpm="max"]');
                const minV = minEl && minEl.value !== '' ? Number(minEl.value) : null;
                const maxV = maxEl && maxEl.value !== '' ? Number(maxEl.value) : null;
                pickerEngine.setBpmRange(minV, maxV);
                fullRefresh();
            };
            facetsEl.querySelectorAll('.gig-picker-bpm-input').forEach((inp) => {
                inp.addEventListener('change', commitBpm);
                inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitBpm(); } });
            });
        };

        const fullRefresh = () => {
            const facetSource = favoritesOnly ? locals.filter(matchesFavorites) : locals;
            renderFacets(facetSource);
            wireFacets();
            refreshBody();
        };

        // Lightweight debounce on the search box.
        let searchTimer = null;
        searchEl.addEventListener('input', () => {
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(() => {
                pickerEngine.setSearch(searchEl.value || '');
                refreshBody();
            }, 90);
        });

        favEl.addEventListener('change', () => {
            favoritesOnly = !!favEl.checked;
            fullRefresh();
        });

        // Track checkbox toggles into our cross-render selection set.
        body.addEventListener('change', (e) => {
            const cb = e.target.closest?.('input[data-pick]');
            if (!cb) return;
            const id = cb.dataset.pick;
            if (cb.checked) selectedIds.add(id);
            else selectedIds.delete(id);
            updateSelectedLabel();
        });

        dialog.querySelector('[data-pick-clear]')?.addEventListener('click', () => {
            selectedIds.clear();
            body.querySelectorAll('input[data-pick]:checked').forEach((b) => { b.checked = false; });
            updateSelectedLabel();
        });
        dialog.querySelector('[data-pick-reset-filters]')?.addEventListener('click', () => {
            pickerEngine.clearAll();
            favoritesOnly = false;
            favEl.checked = false;
            searchEl.value = '';
            fullRefresh();
        });
        dialog.querySelector('[data-pick-cancel]')?.addEventListener('click', () => close());
        dialog.querySelector('[data-pick-apply]')?.addEventListener('click', async () => {
            const ids = Array.from(selectedIds).filter((id) => !inThisLane.has(id));
            if (ids.length) {
                await addTracksToGigPlaylist(db, gigId, laneIdx, ids);
                this.app.showNotification?.(`Added ${ids.length} track${ids.length === 1 ? '' : 's'} to ${lane.name}`, 'success');
            }
            close();
            this.render();
        });

        fullRefresh();
        updateSelectedLabel();
        requestAnimationFrame(() => searchEl?.focus());
    }

    // Shared "pick a gig + lane, add these tracks" modal — used by Collection
    // right-click and the bulk-action bar. Confirms via toast and silently
    // skips ids that are already in the chosen lane.
    // The membership editor (gig membership Phase 1). One gig at a time; every
    // lane is a checkbox against the selection: checked = every selected track
    // is in it, indeterminate = some are. Save writes one transactional diff.
    async openLanePicker(trackIds, { source = '', snapshot = false } = {}) {
        const db = this.app.integrationManager?.database;
        if (!db) return;
        const ids = Array.from(new Set((trackIds || []).filter(Boolean).map(String)));
        if (!ids.length) {
            this.app.showNotification?.('No tracks selected.', 'info');
            return;
        }

        let gigs = await listGigs(db, { sort: 'updatedAt' });

        // No gigs yet → create a blank gig, then let the user add the playlist
        // that should receive the selected tracks.
        if (!gigs.length) {
            const values = await this._openCreateGigModal();
            if (!values) return;
            const gig = await createGig(db, values);
            await seedDefaultGigLanes(db, gig.id);
            gigs = await listGigs(db, { sort: 'updatedAt' });
        }

        const backdrop = document.createElement('div');
        backdrop.className = 'enrich-backdrop gig-picker-backdrop gig-lane-picker-backdrop';
        const dialog = document.createElement('div');
        dialog.className = 'enrich-dialog gig-lane-picker-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Add to gig');
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);

        const close = () => {
            backdrop.remove();
            document.removeEventListener('keydown', escHandler);
        };
        const escHandler = (e) => { if (e.key === 'Escape' && isTopmostBackdrop(backdrop)) close(); };
        document.addEventListener('keydown', escHandler);
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

        // Per gig: the lane states the dialog opened with (`before`) and the
        // states the user has toggled to (`after`). Lanes still without ids
        // are migrated the moment that gig is selected, before any edit.
        const state = new Map();
        const laneStates = async (gigId) => {
            if (state.has(gigId)) return state.get(gigId);
            let gig = gigs.find((g) => g.id === gigId);
            if (gig && gig.playlists?.some((lane) => !lane.id)) {
                gig = await ensureLaneIds(db, gig);
                gigs = gigs.map((g) => (g.id === gigId ? gig : g));
            }
            const before = laneMembership(gig, ids);
            const entry = { before, after: before.map((row) => ({ ...row })) };
            state.set(gigId, entry);
            return entry;
        };
        let selectedGigId = (gigs.find((g) => !g.standalone) || gigs[0])?.id || '';
        const currentDiff = () => { const s = state.get(selectedGigId); return s ? membershipDiff(s.before, s.after) : { add: [], remove: [] }; };
        const renderLanes = () => renderLaneRows(state.get(selectedGigId)?.after || []);

        // Gigs first, then playlists without a gig in their own group.
        const renderGigList = () => {
            const row = (g) => {
                const trackN = Array.isArray(g.playlists)
                    ? g.playlists.reduce((acc, p) => acc + (Array.isArray(p.trackIds) ? p.trackIds.length : 0), 0)
                    : 0;
                return `
                    <label class="gig-lane-picker-gig${g.id === selectedGigId ? ' is-active' : ''}">
                        <input type="radio" name="gig-pick" value="${escapeHtml(g.id)}"${g.id === selectedGigId ? ' checked' : ''}>
                        <span class="gig-lane-picker-gig-name">${escapeHtml(g.name || 'Untitled')}</span>
                        <span class="muted">${g.gigDate ? escapeHtml(g.gigDate) + ' · ' : ''}${trackN} ${trackN === 1 ? 'track' : 'tracks'}</span>
                    </label>
                `;
            };
            const loose = gigs.filter((g) => g.standalone);
            return gigs.filter((g) => !g.standalone).map(row).join('')
                + (loose.length ? `<div class="gig-lane-picker-group muted">Playlists</div>${loose.map(row).join('')}` : '');
        };

        const sourceLabel = source ? ` from ${escapeHtml(source)}` : '';
        dialog.innerHTML = `
            <header class="enrich-head">
                <h2>Add ${ids.length} track${ids.length === 1 ? '' : 's'} to a gig${sourceLabel}</h2>
                <p class="muted">Pick a gig, then the playlists these tracks belong in.</p>
                ${snapshot ? '<p class="muted">One-time copy of all current matches, including tracks beyond the displayed rows. Existing playlist tracks are skipped. Later filter changes will not update this playlist.</p>' : ''}
            </header>
            <div class="gig-lane-picker-body">
                <div class="gig-lane-picker-col">
                    <h3 class="gig-lane-picker-h">Gig</h3>
                    <div class="gig-lane-picker-list" data-gig-list>${renderGigList()}</div>
                    <button type="button" class="btn btn-sm btn-secondary gig-lane-picker-new" data-new-gig>+ New gig</button>
                </div>
                <div class="gig-lane-picker-col">
                    <h3 class="gig-lane-picker-h">Playlists</h3>
                    <div class="gig-lane-picker-list" data-lane-list></div>
                </div>
            </div>
            <footer class="enrich-foot">
                <div class="enrich-foot-left"></div>
                <div class="enrich-foot-right">
                    <button type="button" class="btn btn-sm btn-secondary" data-glp-cancel>Cancel</button>
                    <button type="button" class="btn btn-sm" data-glp-apply>Save</button>
                </div>
            </footer>
        `;

        const gigListEl = dialog.querySelector('[data-gig-list]');
        const laneListEl = dialog.querySelector('[data-lane-list]');
        const applyBtn = () => dialog.querySelector('[data-glp-apply]');

        const refreshLanes = async () => {
            await laneStates(selectedGigId);
            if (!laneListEl.isConnected) return;
            laneListEl.innerHTML = renderLanes();
            laneListEl.querySelectorAll('input[data-indeterminate="true"]').forEach((input) => { input.indeterminate = true; });
            wireLanes();
            const btn = applyBtn(); if (btn) btn.textContent = describeDiff(currentDiff());
        };
        const refreshGigs = () => {
            gigListEl.innerHTML = renderGigList();
            wireGigs();
        };

        const wireGigs = () => {
            gigListEl.querySelectorAll('input[name="gig-pick"]').forEach((r) => {
                r.addEventListener('change', () => {
                    selectedGigId = r.value;
                    refreshGigs();
                    refreshLanes();
                });
            });
        };
        const wireLanes = () => {
            laneListEl.querySelectorAll('input[data-lane-id]').forEach((input) => {
                input.addEventListener('change', () => {
                    const entry = state.get(selectedGigId);
                    const row = entry?.after.find((r) => r.laneId === input.dataset.laneId);
                    if (!row) return;
                    row.state = nextLaneState(row.state);
                    refreshLanes();
                });
            });
            laneListEl.querySelector('[data-add-lane]')?.addEventListener('click', async () => {
                const name = await this.app._openGigFieldModal({
                    title: 'Add playlist',
                    label: 'Playlist name',
                    submitLabel: 'Add playlist',
                });
                if (name == null) return;
                await addPlaylistToGig(db, selectedGigId, { name });
                gigs = await listGigs(db, { sort: 'updatedAt' });
                state.delete(selectedGigId);
                await refreshLanes();
            });
        };

        wireGigs();
        await refreshLanes();

        dialog.querySelector('[data-new-gig]')?.addEventListener('click', async () => {
            const values = await this._openCreateGigModal();
            if (!values) return;
            const gig = await createGig(db, values);
            await seedDefaultGigLanes(db, gig.id);
            gigs = await listGigs(db, { sort: 'updatedAt' });
            selectedGigId = gig.id;
            refreshGigs();
            await refreshLanes();
        });

        dialog.querySelector('[data-glp-cancel]')?.addEventListener('click', () => close());
        dialog.querySelector('[data-glp-apply]')?.addEventListener('click', async (event) => {
            const applyButton = event.currentTarget;
            if (applyButton.disabled) return;
            const entry = state.get(selectedGigId);
            const diff = entry ? membershipDiff(entry.before, entry.after) : { add: [], remove: [] };
            if (!diff.add.length && !diff.remove.length) { close(); return; }
            applyButton.disabled = true;
            try {
                const gig = await setLaneMembership(db, selectedGigId, { trackIds: ids, addLaneIds: diff.add, removeLaneIds: diff.remove });
                if (!gig) throw new Error('that gig no longer exists');
                if (diff.add.length) writeGigTarget(localStorage, { gigId: gig.id, laneIds: diff.add });
                const names = (laneIds) => laneIds.map((id) => gig.playlists.find((l) => String(l.id) === id)?.name || '?').join(', ');
                const parts = [];
                if (diff.add.length) parts.push(`added ${ids.length} to ${names(diff.add)}`);
                if (diff.remove.length) parts.push(`removed from ${names(diff.remove)}`);
                this.app.showNotification?.(`${gig.name}: ${parts.join(' · ')}`, 'success');
                close();
                if (this.app._route?.view === 'gigs') await this.render();
            } catch (error) {
                this.app.showNotification?.(`Could not save: ${error.message}`, 'error');
                state.delete(selectedGigId);
                gigs = await listGigs(db, { sort: 'updatedAt' });
                refreshGigs(); await refreshLanes();
            } finally {
                applyButton.disabled = false;
            }
        });
    }
    async createGigFromPrompt() {
        const db = this.app.integrationManager?.database;
        if (!db) return;
        const values = await this._openCreateGigModal();
        if (!values) return;
        try {
            const created = await createGig(db, values);
            await seedDefaultGigLanes(db, created.id);
            // Open the new gig directly so the user lands inside the workspace.
            this.app.navigate({ view: 'gigs', id: created.id });
        } catch (err) {
            console.error('[gigs] create failed:', err);
            this.app.showNotification?.(`Could not create gig: ${err?.message || 'unknown error'}`, 'error');
        }
    }

    // Native prompts can be suppressed or appear behind an app-hosted browser,
    // which made the New gig action look like a no-op. Keep this in-app so the
    // creation step is visible, keyboard-friendly, and can show validation.
    _openCreateGigModal() {
        return new Promise((resolve) => {
            const backdrop = document.createElement('div');
            backdrop.className = 'enrich-backdrop';
            const dialog = document.createElement('form');
            dialog.className = 'enrich-dialog gig-create-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-label', 'Create a new gig');
            dialog.innerHTML = `
                <header class="enrich-head">
                    <h2>New gig</h2>
                    <p class="muted">Create a folder of playlists for a show.</p>
                </header>
                <div class="enrich-body gig-create-fields">
                    <label class="gig-create-label" for="newGigName">Gig name</label>
                    <input class="gig-create-input" id="newGigName" name="name" type="text" autocomplete="off" autofocus placeholder="e.g. Friday at Elsewhere">
                    <label class="gig-create-label" for="newGigDate">Gig date <span class="muted">(optional)</span></label>
                    <input class="gig-create-input" id="newGigDate" name="gigDate" type="date">
                    <p class="error" data-create-gig-error hidden></p>
                </div>
                <footer class="enrich-foot">
                    <div class="enrich-foot-left"></div>
                    <div class="enrich-foot-right">
                        <button type="button" class="btn btn-sm btn-secondary" data-cancel>Cancel</button>
                        <button type="submit" class="btn btn-sm">Create gig</button>
                    </div>
                </footer>`;
            backdrop.appendChild(dialog);
            document.body.appendChild(backdrop);

            const nameInput = dialog.elements.name;
            const dateInput = dialog.elements.gigDate;
            const errorEl = dialog.querySelector('[data-create-gig-error]');
            const finish = (result) => {
                backdrop.remove();
                document.removeEventListener('keydown', onKeyDown);
                resolve(result);
            };
            const onKeyDown = (event) => {
                if (event.key === 'Escape' && isTopmostBackdrop(backdrop)) finish(null);
            };
            document.addEventListener('keydown', onKeyDown);
            backdrop.addEventListener('click', (event) => {
                if (event.target === backdrop) finish(null);
            });
            dialog.querySelector('[data-cancel]')?.addEventListener('click', () => finish(null));
            dialog.addEventListener('submit', (event) => {
                event.preventDefault();
                const name = String(nameInput?.value || '').trim();
                if (!name) {
                    errorEl.textContent = 'Give this gig a name.';
                    errorEl.hidden = false;
                    nameInput?.focus();
                    return;
                }
                finish({ name, gigDate: String(dateInput?.value || '').trim() || null });
            });
            requestAnimationFrame(() => nameInput?.focus());
        });
    }

    // Duplicate a gig: copy lanes (preserve `isBpmRoll`), name "<orig> (copy)",
    // gigDate cleared, hideFromRekordbox reset to false. Lands the user on the
    // new gig's detail view so they can immediately tweak it.
    async _duplicateGig(id) {
        const db = this.app.integrationManager?.database;
        if (!db) return;
        const src = await getGig(db, id);
        if (!src) return;
        const newName = `${src.name || 'Untitled gig'} (copy)`;
        const created = await createGig(db, { name: newName, gigDate: null });
        const lanes = Array.isArray(src.playlists) ? src.playlists.map((p) => {
            const lane = {
                name: p.name || 'Untitled playlist',
                trackIds: Array.isArray(p.trackIds) ? [...p.trackIds] : [],
            };
            if (p.isBpmRoll) lane.isBpmRoll = true;
            return lane;
        }) : [];
        await setGigPlaylists(db, created.id, lanes);
        // hideFromRekordbox defaults to false on a freshly-created gig — no
        // explicit clear needed (createGig doesn't set the flag).
        this.app.showNotification?.(`Duplicated to "${newName}".`, 'success');
        // Drop into the new gig's detail view so further edits feel direct.
        this.app.navigate({ view: 'gigs', id: created.id });
    }

}
