// What a click, double-click, key or drag on the Collection table does, and a row's dig
// links. Mixed into the app by app.js (mixin.js).
import { HEART } from '../favorite-marks.js';
import { openEntity, opensElsewhere, readEntityLink } from '../entity-links.js';
import { armRowDoubleClick } from '../row-double-click.js';
import { titlePress } from '../title-press.js';
import { isLocalPlayable } from '../player.js';
import { supports } from '../capabilities.js';
import { trackActions } from '../track-actions.js';
import { nextTableSort, playlistLinkRoute } from '../collection-columns.js';
import { VIEWER } from '../viewer-profile.js';
import { stepOf } from '../track-order.js';
import { playlistRowActions } from '../playlist-bulk.js';
import { trackNodeIds } from '../graph/atlas-lit.js';

export class TableEventsPart {
    _wireTableInteractions(wrapper, tracks, container, visible, vt) {
        const table = wrapper.querySelector('table');
        // A row under the pointer or the keys says in Info how it ties to the centre; nothing moves.
        const point = (e) => {
            if (e.pointerType === 'touch') return;
            const track = vt.idMap.get(e.target.closest?.('tr[data-track-id]')?.dataset.trackId);
            this.panel?.previewConnection?.(track ? { name: track.title || '', ids: [`track:${track.id}`, ...trackNodeIds(track)] } : null);
        };
        for (const t of ['pointerover', 'focusin']) table.addEventListener(t, point);
        for (const t of ['pointerleave', 'focusout']) table.addEventListener(t, () => this.panel?.previewConnection?.(null));
        table.addEventListener('keydown', event => {
            const row = event.target.closest('tr[data-track-id]');
            if (!row || event.target !== row) return;
            // Rows are windowed, so movement follows the ordered array, not the DOM.
            const idx = Number(row.dataset.rowIdx);
            const step = this._tablePlaylist?.bulk?.step ? stepOf(event) : '';
            if (step) {
                event.preventDefault();
                // Only in the playlist's own order; the selection when the row is in it.
                const id = String(visible[idx].id), picked = [...this._selectedTrackIds].map(String);
                if (this._tablePlaylistInOrder) this._tablePlaylist.bulk.step(step, picked.includes(id) ? picked : [id], id, event.repeat);
            } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
                const last = visible.length - 1;
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
                    : Math.max(0, Math.min(last, idx + (event.key === 'ArrowDown' ? 1 : -1)));
                if (this._tablePlaylist?.bulk && event.shiftKey && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                    applySelection({ idx: next, id: visible[next]?.id, shiftKey: true, cmdKey: false });
                }
                vt.focusRow(next);
                this._selectionToSlot();
            } else if (event.key === 'Enter') {
                event.preventDefault();
                this.navigate({ view: 'track', id: visible[idx].id });
            } else if (event.key === ' ') {
                event.preventDefault();
                applySelection({ idx, id: visible[idx].id, cmdKey: true });
            }
        });
        // Remove whichever table is current, not this closure's: the column menu stays open
        // across re-renders and calls this again after the first table is gone.
        const rerender = () => { container.querySelectorAll(':scope > .library-table-wrapper').forEach((w) => w.remove()); this._renderTable(tracks, container, { context: this._tablePlayContext, playlist: this._tablePlaylist }); };
        vt.rerender = rerender;

        // Delegated YouTube play triangle — survives sort/re-render because wrapper is re-wired.
        wrapper.addEventListener('click', (e) => {
            const btn = e.target.closest?.('.yt-play-btn');
            if (!btn || !wrapper.contains(btn)) return;
            e.stopPropagation();
            this._handleYtButtonClick(btn);
        });

        // Local playback follows the currently visible/sorted table order,
        // which makes previous/next useful during a focused curation pass.
        wrapper.addEventListener('click', (e) => {
            const btn = e.target.closest?.('.local-play-trigger');
            if (!btn || !wrapper.contains(btn)) return;
            e.preventDefault();
            e.stopPropagation();
            const track = visible.find((item) => String(item.id) === String(btn.dataset.localPlayId));
            if (track) this.playLocalTrack(track, this._lastRenderedOrdered || visible, this._tablePlayContext || this._collectionPlayContext());
        });

        // A double click plays the row, with the table's order as its source.
        const playRow = (id) => {
            const track = vt.idMap.get(id);
            if (track) this.playLocalTrack(track, this._lastRenderedOrdered || visible, this._tablePlayContext || this._collectionPlayContext());
        };
        // Selection bar: clear + Edit tags.
        wrapper.querySelector('[data-selection-clear]')?.addEventListener('click', () => {
            this._selectedTrackIds = new Set();
            this._lastSelectedIdx = null;
            rerender();
        });

        wrapper.querySelector('[data-open-batch-tag]')?.addEventListener('click', () => {
            if (!this.batchTagEditor) return;
            if (this._selectedTrackIds.size === 0) {
                this.showNotification('Select tracks first', 'info');
                return;
            }
            this.batchTagEditor.open();
        });
        this._updateSelectionBar(wrapper);

        // Right-click on a row → context menu. If the
        // right-clicked row is part of a multi-selection, operate on the whole
        // selection; otherwise just the clicked row.
        table.querySelector('tbody')?.addEventListener('contextmenu', (e) => {
            if (VIEWER) return;
            const tr = e.target.closest('tr.library-table-row');
            if (!tr) return;
            // Don't hijack right-click on interactive children (links, buttons,
            // form controls) so native menus still work where useful.
            if (e.target.closest('a, button, input, select')) return;
            e.preventDefault();
            const id = tr.dataset.trackId;
            const ids = (id && this._selectedTrackIds.has(id) && this._selectedTrackIds.size > 1)
                ? Array.from(this._selectedTrackIds)
                : (id ? [id] : []);
            if (!ids.length) return;
            const sourceLabel = this.currentView === 'discover' ? 'Discover' : 'Collection';
            const single = ids.length === 1 ? visible.find((item) => String(item.id) === String(ids[0])) : null;
            // Keep playlist actions in reach even when the last column is off screen.
            const extra = single ? playlistRowActions(this._tablePlaylist?.bulk, String(single.id), { allowOrder: this._tablePlaylistInOrder }) : [];
            this._openRowContextMenu({ trackIds: ids, x: e.clientX, y: e.clientY, source: sourceLabel, track: single, extra });
        });

        // Unified selection handler for row clicks and Space.
        // modifier flags reflect the event's modifier keys. `idx` is the visible-row
        // index of the click target (used for shift-range), `id` is the track id.
        const applySelection = ({ idx, id, shiftKey, cmdKey }) => {
            if (!id) return;
            const cur = this._selectedTrackIds.has(id);
            // Replace-mode (plain click): clear everything else first.
            if (!shiftKey && !cmdKey) {
                this._selectedTrackIds = new Set([id]);
                if (!Number.isNaN(idx)) this._lastSelectedIdx = idx;
            } else if (shiftKey && this._lastSelectedIdx != null && !Number.isNaN(idx)) {
                const [lo, hi] = idx < this._lastSelectedIdx ? [idx, this._lastSelectedIdx] : [this._lastSelectedIdx, idx];
                const target = !cur;
                for (let i = lo; i <= hi; i++) {
                    const t = visible[i];
                    if (!t) continue;
                    if (target) this._selectedTrackIds.add(t.id);
                    else this._selectedTrackIds.delete(t.id);
                }
            } else {
                const target = !cur;
                if (target) this._selectedTrackIds.add(id);
                else this._selectedTrackIds.delete(id);
                if (!Number.isNaN(idx)) this._lastSelectedIdx = idx;
            }
            // Reflect state without a full table re-render.
            for (const row of table.querySelectorAll('tbody tr.library-table-row')) {
                this._syncRowDomState(row, this._selectedTrackIds.has(row.dataset.trackId));
            }
            this._updateSelectionBar(wrapper);
        };

        // Playlist checkboxes are a visible alternative to modifier-click.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            const input = e.target.closest?.('[data-playlist-row-select]');
            if (!input) return;
            e.stopPropagation();
            const row = input.closest('tr[data-track-id]');
            if (!row) return;
            applySelection({
                idx: Number(row.dataset.rowIdx), id: row.dataset.trackId,
                shiftKey: e.shiftKey, cmdKey: true,
            });
            input.checked = this._selectedTrackIds.has(row.dataset.trackId);
        });

        // A row's ☆ or ♡: the track in that collection (type 'track', the track id as its name).
        table.querySelector('tbody')?.addEventListener('click', async (e) => {
            const btn = e.target.closest?.('.row-fav-btn');
            if (!btn) return;
            e.stopPropagation();
            const id = String(btn.dataset.favTrackId || '');
            if (!id) return;
            await trackActions(this, [id]).find((a) => a.id === (btn.dataset.mark === HEART ? 'heart' : 'favorite'))?.run();
        });

        // Double-click a row: the track, with the table as its source; its first click selected it.
        // A title is a link and has its own (titlePress, below). The walk is `s`. Tag review stays on the row menu and the inspector.
        const doubleRow = (e) => {
            if (e.target.closest('.cell-label-link, .cell-artist-link, .cell-token, .yt-play-btn, .row-fav-btn, .files-dot, .art-thumb, a, button, input')) return null;
            return e.target.closest('tr.library-table-row');
        };
        const double = (id) => { if (VIEWER) this.navigate({ view: 'track', id }); else playRow(id); };
        table.querySelector('tbody')?.addEventListener('dblclick', (e) => {
            const tr = doubleRow(e);
            if (!tr) return;
            e.preventDefault();
            double(tr.dataset.trackId);
        });
        // The first click may open Info's card under the pointer; the second still belongs to this row.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            const tr = e.detail === 1 ? doubleRow(e) : null;
            if (tr) armRowDoubleClick(e, tr, () => double(tr.dataset.trackId));
        });

        // Artwork thumb → the art at full size in an overlay.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            const img = e.target.closest?.('img[data-art-open]');
            if (!img || !table.contains(img)) return;
            e.preventDefault();
            e.stopPropagation();
            const track = visible.find((item) => String(item.id) === img.closest('tr')?.dataset.trackId);
            this._openArtOverlay(img.currentSrc || img.src, track ? [track.artist, track.album || track.title].filter(Boolean).join(' — ') : '', img);
        });

        // Right-click a heading → show or hide columns.
        table.querySelector('thead')?.addEventListener('contextmenu', (e) => {
            if (VIEWER) return;
            e.preventDefault();
            const heading = e.target.closest('th');
            this._openColumnMenu({ x: e.clientX, y: e.clientY, afterKey: heading?.dataset.col, onChange: rerender });
        });

        // Files dot → row drawer (P2.1). Delegated so it survives sort/re-render.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            const dot = e.target.closest?.('.files-dot');
            if (!dot || !table.contains(dot)) return;
            e.preventDefault();
            e.stopPropagation();
            this._openFilesPopover(dot);
        });

        // Row-body click: plain=replace, cmd/ctrl=toggle, shift=range.
        // Skip clicks on interactive cells so entity links + play button still navigate.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            if (e.target.closest('.cell-label-link, .cell-artist-link, .cell-token, .yt-play-btn, .row-fav-btn, .files-dot, img[data-art-open], a, button, input')) return;
            const tr = e.target.closest('tr.library-table-row');
            if (!tr) return;
            e.preventDefault();
            const idx = Number(tr.dataset.rowIdx);
            const id = tr.dataset.trackId;
            table.querySelectorAll('tbody tr.library-table-row').forEach(row => row.tabIndex = row === tr ? 0 : -1);
            vt.focusIdx = idx;
            this._tableFocusIdx = idx;
            tr.focus({ preventScroll: true });
            applySelection({
                idx, id,
                shiftKey: e.shiftKey,
                cmdKey: e.metaKey || e.ctrlKey,
            });
        });

        // Sort on header click or Enter; with Shift, the second sort (ignoring the
        // drag and resize handles and the fixed leading columns).
        const sortBy = (th, shift) => {
            if (th.dataset.col === '__fav' || th.classList.contains('col-nosort')) return;
            this._sortTable(nextTableSort(this._tablePlaylist ? this._playlistSort : this._tableSort, th.dataset.col, { shift }));
        };
        table.querySelectorAll('thead th').forEach((th) => {
            th.addEventListener('keydown', event => {
                if (event.target === th && ['Enter', ' '].includes(event.key)) {
                    event.preventDefault();
                    sortBy(th, event.shiftKey);
                    container.querySelector(`th[data-col="${th.dataset.col}"]`)?.focus();
                }
            });
            th.addEventListener('click', (e) => {
                if (e.target.closest('.col-resize-handle, .col-drag-handle')) return;
                sortBy(th, e.shiftKey);
            });
        });

        // Entity links (entity-links.js): artist, album, label and tag cells open their pages;
        // genre, subgenre, year, BPM and key cells filter Collection by that value.
        table.querySelector('tbody')?.addEventListener('click', (e) => {
            // ⌘, Ctrl or ⇧ on a link opens its address in a new tab or window, as the browser does.
            if (opensElsewhere(e) && e.target.closest?.('a[href^="#/"]')) { e.stopPropagation(); return; }
            const ent = readEntityLink(e.target);
            if (ent) {
                e.preventDefault();
                e.stopPropagation();
                const track = ent.type === 'track' ? vt.idMap.get(String(ent.name)) : null;
                if (track) titlePress(e, { id: track.id, plays: !VIEWER && supports('playback') && isLocalPlayable(track), open: () => openEntity(this, ent), play: () => playRow(String(track.id)) });
                else openEntity(this, ent);
                return;
            }
            const pl = e.target.closest('[data-playlist-gig]');
            if (pl) {
                e.preventDefault();
                e.stopPropagation();
                this.navigate(playlistLinkRoute(pl.dataset.playlistGig, pl.dataset.playlistLane));
                return;
            }
            const lab = e.target.closest('.cell-label-link');
            if (lab) {
                e.preventDefault();
                e.stopPropagation();
                const label = lab.dataset.label;
                if (label) this.navigate({ view: 'label', name: label });
                return;
            }
            const art = e.target.closest('.cell-artist-link');
            if (art) {
                e.preventDefault();
                e.stopPropagation();
                const artist = art.dataset.artist;
                if (artist) this.navigate({ view: 'artist', name: artist });
                return;
            }
        });

        // Resize: drag the right-edge handle to set a column width.
        table.querySelectorAll('.col-resize-handle').forEach((handle) => {
            handle.addEventListener('mousedown', (e) => {
                e.preventDefault(); e.stopPropagation();
                const key = handle.dataset.col;
                const col = table.querySelector(`colgroup col[data-col="${key}"]`);
                const th = handle.closest('th');
                const startX = e.clientX;
                const startW = th.getBoundingClientRect().width;
                const onMove = (ev) => {
                    const next = Math.max(48, startW + ev.clientX - startX);
                    col.style.width = `${next}px`;
                    this._colWidths[key] = next;
                };
                const onUp = () => {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);
                    document.body.classList.remove('col-resize-active');
                };
                document.body.classList.add('col-resize-active');
                document.addEventListener('mousemove', onMove);
                document.addEventListener('mouseup', onUp);
            });
        });

        // Drag-and-drop column reordering via the left-edge grip.
        const clearDropTargets = () =>
            table.querySelectorAll('th.col-drop-target').forEach((h) => h.classList.remove('col-drop-target'));

        wrapper.querySelectorAll('.col-drag-handle').forEach((handle) => {
            handle.addEventListener('click', (e) => e.stopPropagation());
            handle.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('text/plain', handle.dataset.col);
                e.dataTransfer.effectAllowed = 'move';
                wrapper.classList.add('library-col-dragging');
            });
            handle.addEventListener('dragend', () => {
                wrapper.classList.remove('library-col-dragging');
                clearDropTargets();
            });
        });
        table.querySelectorAll('thead th').forEach((th) => {
            th.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                clearDropTargets();
                th.classList.add('col-drop-target');
            });
            th.addEventListener('drop', (e) => {
                e.preventDefault();
                clearDropTargets();
                this._reorderColumn(e.dataTransfer.getData('text/plain'), th.dataset.col);
                rerender();
            });
        });
    }

    _digLinks(track) {
        const parts = [];
        // Local playback is the primary action; a hairline separates it from
        // the external "dig" services so it reads as the player, not a link.
        if (isLocalPlayable(track)) {
            parts.push(this.localPlayControlHtml(track));
            parts.push('<span class="track-links-sep" aria-hidden="true"></span>');
        }
        for (const target of this._digTargets(track)) parts.push(this._listenIconHtml(target));
        return parts.join('');
    }
}
