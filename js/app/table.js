// The Collection table: drawing its rows (virtual when long), cells, previews and the
// selection bar. Mixed into the app by app.js (mixin.js).
import { markPairHtml } from '../favorite-marks.js';
import { computeWindow, scrollTopForRow, shouldRedraw } from '../virtual-rows.js';
import { serializeFilter } from '../router.js';
import { trackActions, visibleActionRunOptions } from '../track-actions.js';
import { playlistBulkActionsHtml, wirePlaylistBulkActions } from '../playlist-bulk.js';
import { withDotsColumn } from '../playlist-dots.js';
import { wireTrackDrag } from '../track-drag.js';
import { normalizeSort, selectionBarActions, sortComparator } from '../collection-columns.js';
import { emptyTableHtml } from '../collection-header.js';
import { hasHeader } from '../header-profiles.js';
import { groupLabelAt, groupTracks, readGroup } from '../track-groups.js';
import { graphFocus } from '../graph-tabs.js';
import { escapeHtml } from '../html.js';
import { VIEWER } from '../viewer-profile.js';
import { PHONE } from '../phone.js';
import { firstMarked, markedTrackIds } from '../graph-mirror.js';
import { COLUMN_BY_KEY, playlistColumns, playlistRemoveColumn, playlistSelectColumn } from './columns.js';

export class TablePart {
    // Drop the scroll/resize listeners of the virtualized table (if any).
    _teardownTableVirtual() {
        this._vt?.teardown?.();
        this._vt = null;
    }

    /** The shared tracks table. `context` names the play context for
     *  double-click (an object page passes its own); default is the view's. */
    _renderTable(tracks, container, { context = null, playlist = null } = {}) {
        this._teardownTableVirtual();
        this._tablePlayContext = context;
        // A playlist page sorts like Tracks, by its own saved sort. With that sort cleared an
        // ordered playlist shows its stored order: a # column, and rows that drag to reorder.
        this._tablePlaylist = playlist;
        const sorts = normalizeSort(playlist ? this._playlistSort : this._tableSort);
        const inOrder = Boolean(playlist?.ordered) && !sorts.length;
        this._tablePlaylistInOrder = inOrder;
        const viewerHiddenColumns = new Set(['status', 'comments', 'source', 'gigs']);
        const orderedColumns = VIEWER ? this._orderedColumns().filter((c) => !viewerHiddenColumns.has(c.key)) : this._orderedColumns();
        // A gig's tables show a track's playlists as dots (playlist-dots.js) where the Playlists column sits.
        const dataColumns = playlist?.dots ? withDotsColumn(orderedColumns, playlist.dots) : orderedColumns;
        // ▶ shows on row hover; the playing row (`row-playing`) shows ♪.
        const playCol = {
            key: '__play',
            label: '',
            width: 26,
            cell: () => `<td class="col-play"><button type="button" class="row-play" data-row-play aria-label="Play">▶</button></td>`,
        };
        // ☆ and ♡, one click each (favorite-marks.js); the other collections are in the row menu.
        const favCol = {
            key: '__fav',
            label: '',
            width: 44,
            cell: (t, app) => `<td class="col-fav">${markPairHtml(app.marks.of('track', t.id), { collections: app.marks.collections, cls: 'row-fav-btn', attrs: `data-fav-track-id="${escapeHtml(t.id)}"` })}</td>`,
            compare: () => 0,
        };
        // On a phone each row ends in ⋯, its right-click menu (phone-rows.js).
        const menuCols = PHONE ? [{ key: '__menu', label: '', width: 44, sortable: false, cell: () => '<td class="col-menu"><button type="button" class="row-menu-btn" data-row-menu aria-label="More">⋯</button></td>' }] : [];
        const columns = VIEWER ? dataColumns : playlist ? [
            ...(playlist.bulk ? [playlistSelectColumn] : []), playCol, favCol,
            ...(inOrder ? playlistColumns(playlist) : []), ...dataColumns,
            ...(playlist.removable ? [playlistRemoveColumn] : []), ...menuCols,
        ] : [playCol, favCol, ...dataColumns, ...menuCols];
        // Tracks' Group (⋯): rows sort by the group first; a leading column names each run.
        const group = !playlist && !context && this.currentView === 'collection' ? readGroup() : 'none';
        const sorted = sorts.length ? [...tracks].sort(sortComparator(sorts, COLUMN_BY_KEY)) : tracks;
        const ordered = group === 'none' ? sorted : groupTracks(sorted, group);
        if (group !== 'none') {
            columns.unshift({ key: '__group', label: '', width: 132, sortable: false,
                cell: (t, app, idx) => { const v = groupLabelAt(ordered, idx, group); return `<td class="col-group${v ? ' is-start' : ''}" title="${escapeHtml(v)}">${escapeHtml(v)}</td>`; } });
        }
        const total = ordered.length;
        // The whole filtered, sorted set is the selection scope; rows are only
        // windowed for drawing. Ids that left the filtered set are dropped.
        const visible = ordered;
        const filteredIds = new Set(ordered.map(track => track.id));
        this._lastSelectedIdx = null;
        this._selectedTrackIds = new Set([...this._selectedTrackIds].filter(id => filteredIds.has(id)));

        const [primary, second] = sorts;
        const sortClass = (key) => (primary?.key === key ? `sort-${primary.dir}` : second?.key === key ? 'two' : '');
        const secondMark = (key) => (second?.key === key ? `<sup aria-hidden="true">${second.dir === 'asc' ? '↑' : '↓'}2</sup>` : '');
        const colgroup = columns
            .map((c) => {
                const w = (c.key === '__play' || c.key === '__fav' || c.key === '__group') ? c.width : (this._colWidths[c.key] ?? c.width);
                return `<col data-col="${c.key}"${w ? ` style="width:${w}px"` : ''}>`;
            })
            .join('');
        const thead = columns
            .map((c) => {
                if (c.key === '__select') return '<th data-col="__select" class="col-select" aria-label="Select"></th>';
                if (c.key === '__group') return '<th data-col="__group" class="col-group"></th>';
                if (c.key === '__play') return `<th data-col="__play" class="col-play"></th>`;
                if (c.key === '__fav') {
                    return `<th data-col="__fav" class="col-fav-header" title="Favorites"><span class="col-header-label" aria-hidden="true">★</span></th>`;
                }
                if (c.sortable === false) {
                    const titleAttr = c.headerTitle ? ` title="${escapeHtml(c.headerTitle)}"` : '';
                    return `<th data-col="${c.key}" class="col-nosort"${titleAttr}><span class="col-header-label">${c.label}</span></th>`;
                }
                const titleAttr = c.headerTitle ? ` title="${escapeHtml(c.headerTitle)}"` : '';
                return `
                <th tabindex="0" aria-sort="${primary?.key === c.key ? (primary.dir === 'asc' ? 'ascending' : 'descending') : 'none'}" data-col="${c.key}" class="${sortClass(c.key)}"${titleAttr}>
                    <span class="col-drag-handle" draggable="true" data-col="${c.key}" title="Drag to reorder"></span>
                    <span class="col-header-label">${c.label}</span>${secondMark(c.key)}
                    <span class="col-resize-handle" data-col="${c.key}" title="Drag to resize"></span>
                </th>`;
            })
            .join('');
        const vt = {
            ordered,
            total,
            columns,
            rowHeight: this._tableRowHeight || null,
            win: null,
            focusIdx: Math.min(Math.max(0, this._tableFocusIdx || 0), Math.max(0, total - 1)),
            idMap: new Map(ordered.map((t) => [String(t.id), t])),
            teardown: null,
        };
        this._vt = vt;
        // The Tracks graph's selection marks its rows, in its map colour (graph-mirror.js).
        const markFocus = !playlist && !context && this.currentView === 'collection' ? graphFocus.get('collection') : null;
        const marked = markFocus ? markedTrackIds(markFocus, ordered) : new Set();
        const markColour = marked.size ? this._atlasView?.nodeColour?.(markFocus) || '' : '';
        const markAttr = markColour ? ` style="--mark:${escapeHtml(markColour)}"` : '';
        const rowHtml = (t, idx) => {
            const cells = columns.map((c) => c.cell(t, this, idx).replace(/^<td/, `<td data-col="${c.key}"`)).join('');
            const dim = t._dim ? ` is-dim" title="${escapeHtml(t._dim)}` : '';
            const mark = marked.has(String(t.id)) ? ` is-graph-mark"${markAttr} data-graph-mark="1` : '';
            return `<tr class="library-table-row${this._selectedTrackIds.has(t.id) ? ' row-selected' : ''}${mark}${dim}" tabindex="${idx === vt.focusIdx ? 0 : -1}" draggable="true" data-row-idx="${idx}" data-track-id="${escapeHtml(t.id)}">${cells}</tr>`;
        };
        const spacerHtml = (h) => `<tr class="vt-spacer" aria-hidden="true"><td colspan="${columns.length}" style="height:${h}px"></td></tr>`;

        const wrapper = document.createElement('div');
        wrapper.className = 'library-table-wrapper';
        if (this.filterEngine.state.invalidFilter) wrapper.classList.add('is-filter-invalid');
        wrapper.innerHTML = `
            ${VIEWER ? '' : `<div class="selection-bar" data-selection-bar${this._selectedTrackIds.size ? '' : ' hidden'}>
                <span class="selection-count" data-selection-count role="status">${this._selectedTrackIds.size} selected</span>
                <div class="selection-bar-actions">
                    <button type="button" class="btn btn-sm" data-open-batch-tag>Edit tags</button>
                    <button type="button" class="selection-clear-btn" data-selection-clear>Clear</button>
                </div>
            </div>`}
            <table class="library-table track-table" data-sort="${escapeHtml(primary?.key || '')}">
                <colgroup>${colgroup}</colgroup>
                <thead><tr>${thead}</tr></thead>
                <tbody></tbody>
            </table>
            ${!total ? emptyTableHtml({ clearable: !context && !playlist && hasHeader(this.currentView) }) : ''}
        `;

        this._lastRenderedVisible = visible;
        this._lastRenderedOrdered = ordered;
        container.appendChild(wrapper);
        wrapper.querySelector('.empty-state [data-clear-filters]')?.addEventListener('click', () => this._clearAllFilters());
        const table = wrapper.querySelector('table');
        const tbodyEl = wrapper.querySelector('tbody');
        const scroller = container.closest?.('.main-scroll') || document.querySelector('.main-scroll');

        const measureRow = () => {
            const h = tbodyEl.querySelector('tr.library-table-row')?.getBoundingClientRect().height;
            return h > 0 ? h : null;
        };
        const draw = (win) => {
            let html = spacerHtml(win.topSpacer);
            for (let i = win.start; i < win.end; i++) html += rowHtml(ordered[i], i);
            html += spacerHtml(win.bottomSpacer);
            tbodyEl.innerHTML = html;
            vt.win = win;
            this.gigPanel?.decorateRows(tbodyEl);
            this._syncLocalPlayControls();
            // Batch-tag previews only matter for rows that exist.
            this._updateTablePreviews();
        };
        // Offset of the viewport top inside the rows, in px.
        const metrics = () => {
            const rel = Math.max(0, (scroller?.getBoundingClientRect().top ?? 0) - tbodyEl.getBoundingClientRect().top);
            return { scrollTop: rel, viewportHeight: scroller?.clientHeight || window.innerHeight };
        };
        // `force` redraws even when the window has not drifted.
        const update = (force = false) => {
            if (!total) return;
            if (!vt.rowHeight) {
                // Probe: draw the first rows plainly to learn the real height.
                draw({ start: 0, end: Math.min(total, 40), topSpacer: 0, bottomSpacer: 0 });
                vt.rowHeight = measureRow();
                if (!vt.rowHeight) return;
                this._tableRowHeight = vt.rowHeight;
                force = true;
            }
            for (let pass = 0; pass < 2; pass++) {
                const next = computeWindow({ ...metrics(), rowHeight: vt.rowHeight, total });
                if (force || shouldRedraw(vt.win, next)) {
                    const active = tbodyEl.contains(document.activeElement) ? document.activeElement : null;
                    const focusedId = active?.dataset?.trackId;
                    draw(next);
                    if (focusedId && active.matches?.('tr.library-table-row')) {
                        tbodyEl.querySelector(`tr[data-track-id="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
                    }
                }
                // Density changes alter row height without a re-render.
                const measured = measureRow();
                if (measured && Math.abs(measured - vt.rowHeight) > 0.5) {
                    vt.rowHeight = measured;
                    this._tableRowHeight = measured;
                    force = true;
                    continue;
                }
                break;
            }
        };
        vt.update = update;
        // Scroll a row by its index into view, redrawing the window.
        vt.scrollToRow = (idx) => {
            const tableTop = tbodyEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
            const header = table.querySelector('thead')?.getBoundingClientRect().height || 0;
            scroller.scrollTop = scrollTopForRow({
                index: idx, rowHeight: vt.rowHeight, scrollTop: scroller.scrollTop - tableTop,
                viewportHeight: scroller.clientHeight, headerHeight: header,
            }) + tableTop;
            update(true);
            // Rows taller than the estimate (wrapped cells) shift the window as it redraws: settle the drawn row into view.
            for (let i = 0; i < 4; i++) {
                const row = tbodyEl.querySelector(`tr[data-row-idx="${idx}"]`)?.getBoundingClientRect(), box = scroller.getBoundingClientRect();
                if (!row || (row.top >= box.top + header && row.bottom <= box.bottom)) break;
                scroller.scrollTop += row.top - (box.top + header + (box.height - header) / 3);
                update(true);
            }
        };
        // Focus a row by its index in the ordered set, scrolling and
        // redrawing first when it is outside the rendered window.
        vt.redraw = () => update(true);
        vt.focusRow = (idx) => {
            if (!total || !scroller) return null;
            idx = Math.max(0, Math.min(total - 1, idx));
            vt.focusIdx = idx;
            this._tableFocusIdx = idx;
            if (!tbodyEl.querySelector(`tr[data-row-idx="${idx}"]`)) vt.scrollToRow(idx);
            // A far jump's first redraw measures the rows; aim again with their real height.
            if (!tbodyEl.querySelector(`tr[data-row-idx="${idx}"]`)) vt.scrollToRow(idx);
            for (const r of tbodyEl.querySelectorAll('tr.library-table-row')) r.tabIndex = Number(r.dataset.rowIdx) === idx ? 0 : -1;
            const row = tbodyEl.querySelector(`tr[data-row-idx="${idx}"]`);
            row?.focus();
            return row;
        };

        this._wireTableInteractions(wrapper, tracks, container, visible, vt);
        wireTrackDrag(tbodyEl, {
            source: playlist?.source || null,
            idsFor: (id) => {
                const row = vt.idMap.get(String(id));
                const picked = row && this._selectedTrackIds.has(row.id) ? ordered.filter((t) => this._selectedTrackIds.has(t.id)) : row ? [row] : [];
                return picked.filter((t) => !t._synthetic).map((t) => String(t.id));
            },
        });

        // Draw once, restore the scroll position of a same-view re-render
        // (the browser clamps it if the list got shorter), then follow scrolling.
        update(true);
        const saved = this._tableScroll;
        // Object pages share a view name; their play context tells one page from another.
        const scrollView = context ? `${this.currentView}|${context.key}` : this.currentView;
        // A new filter or search starts at the top; other re-renders keep their place.
        const scope = serializeFilter(this.filterEngine.state);
        if (scroller && saved && saved.view === scrollView) {
            const top = saved.scope === scope ? saved.top : 0;
            if (scroller.scrollTop !== top) { scroller.scrollTop = top; update(true); }
            this._tableScroll = { ...saved, scope, top };
        }
        // Just switched from the graph (`v`): the first marked row comes into view when none is,
        // and takes keyboard focus when the map had it.
        const mirror = markFocus ? this._mirrorSwitch : null;
        this._mirrorSwitch = null;
        const firstMark = mirror && scroller ? firstMarked(ordered, marked) : -1;
        if (firstMark >= 0) {
            const box = scroller.getBoundingClientRect();
            const seen = [...tbodyEl.querySelectorAll('tr[data-graph-mark]')].some((r) => { const b = r.getBoundingClientRect(); return b.bottom > box.top && b.top < box.bottom; });
            if (mirror.focus) vt.focusRow(firstMark);
            else if (!seen) vt.scrollToRow(firstMark);
            this._tableScroll = { view: scrollView, scope, top: scroller.scrollTop };
        }
        if (scroller && total) {
            let frame = 0;
            const onScroll = () => {
                if (frame) return;
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    if (!wrapper.isConnected) { if (this._vt === vt) this._teardownTableVirtual(); return; }
                    // The page put away for the map (view-stage.js) keeps the place it had.
                    if (scroller.hidden || scroller.style.position) return;
                    this._tableScroll = { view: scrollView, scope, top: scroller.scrollTop };
                    update();
                });
            };
            scroller.addEventListener('scroll', onScroll, { passive: true });
            window.addEventListener('resize', onScroll);
            vt.teardown = () => {
                if (frame) cancelAnimationFrame(frame);
                scroller.removeEventListener('scroll', onScroll);
                window.removeEventListener('resize', onScroll);
            };
        }
    }

    _cellHtml(key, track) {
        const col = COLUMN_BY_KEY.get(key);
        if (!col) return `<td data-col="${key}"></td>`;
        return col.cell(track, this).replace(/^<td/, `<td data-col="${key}"`);
    }

    _updateTablePreviews() {
        const wrapper = document.querySelector('.library-table-wrapper');
        if (!wrapper) return;
        const tbody = wrapper.querySelector('tbody');
        if (!tbody) return;
        const idToTrack = this._vt?.idMap;
        if (!idToTrack?.size) return;

        for (const tr of tbody.querySelectorAll('tr.library-table-row')) {
            const id = tr.dataset.trackId;
            const track = idToTrack.get(id);
            if (!track) continue;
            const preview = this.batchTagEditor ? this.batchTagEditor.getPreviewForTrack(track) : null;
            const genreCell = tr.querySelector('td[data-col="genre"]');
            const commentsCell = tr.querySelector('td[data-col="comments"]');

            if (preview) {
                if (genreCell && preview.genreChanged) {
                    const oldVal = track.genre || '';
                    const newVal = preview.newGenre || '(cleared)';
                    genreCell.innerHTML =
                        (oldVal ? `<span class="bte-preview-old">${escapeHtml(oldVal)}</span>` : '') +
                        `<span class="bte-preview">${escapeHtml(newVal)}</span>`;
                } else if (genreCell) {
                    genreCell.outerHTML = this._cellHtml('genre', track);
                }
                if (commentsCell && preview.tagsChanged) {
                    const oldVal = track.comments || '';
                    const newVal = preview.newComments || '(cleared)';
                    commentsCell.innerHTML =
                        (oldVal ? `<span class="bte-preview-old">${escapeHtml(oldVal)}</span>` : '') +
                        `<span class="bte-preview">${escapeHtml(newVal)}</span>`;
                } else if (commentsCell) {
                    commentsCell.outerHTML = this._cellHtml('comments', track);
                }
            } else {
                if (genreCell) genreCell.outerHTML = this._cellHtml('genre', track);
                if (commentsCell) commentsCell.outerHTML = this._cellHtml('comments', track);
            }
        }
    }

    _updateSelectionBar(wrapper) {
        const bar = wrapper.querySelector('[data-selection-bar]');
        const countEl = wrapper.querySelector('[data-selection-count]');
        if (!bar || !countEl) return;
        const n = this._selectedTrackIds.size;
        countEl.textContent = `${n} selected`;
        let shared = bar.querySelector('[data-shared-track-actions]');
        if (!shared) {
            shared = document.createElement('span');
            shared.dataset.sharedTrackActions = '';
            const clear = bar.querySelector('[data-selection-clear]');
            if (clear) clear.before(shared); else bar.appendChild(shared);
        }
        const items = selectionBarActions(trackActions(this, [...this._selectedTrackIds]));
        shared.innerHTML = items.map((item, i) => `<button type="button" class="btn btn-sm btn-secondary" data-shared-action="${i}">${escapeHtml(item.label)}</button>`).join('');
        shared.querySelectorAll('[data-shared-action]').forEach((btn) => btn.addEventListener('click', (event) => {
            const item = items[Number(btn.dataset.sharedAction)];
            item.run(visibleActionRunOptions(item, event));
        }));
        let playlistActions = bar.querySelector('[data-playlist-bulk-host]');
        if (this._tablePlaylist?.bulk) {
            if (!playlistActions) {
                playlistActions = document.createElement('span');
                playlistActions.dataset.playlistBulkHost = '';
                bar.querySelector('.selection-bar-actions')?.prepend(playlistActions);
            }
            playlistActions.innerHTML = playlistBulkActionsHtml({ allowTransfer: this._tablePlaylist.bulk.allowTransfer !== false, allowOrder: this._tablePlaylistInOrder });
            wirePlaylistBulkActions(playlistActions, {
                ids: () => [...this._selectedTrackIds],
                run: this._tablePlaylist.bulk.run,
                transfer: this._tablePlaylist.bulk.transfer,
            });
        } else playlistActions?.remove();
        if (n > 0) bar.removeAttribute('hidden');
        else bar.setAttribute('hidden', '');
        this._selectionToSlot();
    }
}
