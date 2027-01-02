// The Collection table: drawing its rows (virtual when long), cells, previews and the
// selection bar. Mixed into the app by app.js (mixin.js).
import { favIds, markPairHtml, STAR } from '../favorite-marks.js';
import { favoriteEntityId } from '../favorite-ids.js';
import { computeWindow, scrollTopForRow, shouldRedraw } from '../virtual-rows.js';
import { serializeFilter } from '../router.js';
import { trackActions, visibleActionRunOptions } from '../track-actions.js';
import { playlistBulkActionsHtml, wirePlaylistBulkActions } from '../playlist-bulk.js';
import { wireTrackDrag } from '../track-drag.js';
import { normalizeSort, secondSortMark, selectionBarActions } from '../collection-columns.js';
import { barShows, placeTableBar, selectionBarOf } from '../table-line.js';
import { ICONS } from '../symbols.js';
import { tablePlayingMarker } from '../table-playing.js';
import { ACTION_ICONS } from '../action-icons.js';
import { emptyTableHtml } from '../collection-header.js';
import { hasHeader } from '../header-profiles.js';
import { groupLabelAt, groupTracks, readGroup } from '../track-groups.js';
import { escapeHtml } from '../html.js';
import { VIEWER } from '../viewer-profile.js';
import { isLocalPlayable } from '../player.js';
import { lostWhy } from '../unplayable.js';
import { PHONE } from '../phone.js';
import { firstMarked, markedTrackIds } from '../graph-mirror.js';
import { keptForRows } from '../kept-for-rows.js';
import { COLUMN_BY_KEY, playlistColumns, playlistRemoveColumn, playlistSelectColumn } from './columns.js';
import { tableOrder } from './table-order.js';

// The rows a selection marks, worked out again only when the selection or the rows change.
const keptMarks = keptForRows((rows, focusId) => markedTrackIds(focusId, rows));

export function memberColumns(columns, playlist) {
    return playlist?.gigContents ? columns.filter(({ key }) => key !== 'gigs' && key !== '__dots') : columns;
}

const TITLE_SHARE = 0.37;
const TITLE_MAX = 380;
const TITLE_MIN = 230;
const FIXED_WIDTH = new Set(['__fav', '__group']);

/** A gig table's Title width in a table `viewport` px wide: a share of it up to TITLE_MAX,
 *  leaving room for Artist, never under TITLE_MIN. Null leaves the column as it is
 *  (resized by hand, a phone's rows, or nothing to measure). */
export function gigTitleWidth(columns, { viewport, widths = {}, phone = PHONE } = {}) {
    const at = columns.findIndex(({ key }) => key === 'title');
    if (phone || at < 0 || !viewport || widths.title) return null;
    const last = Math.max(at, columns.findIndex(({ key }) => key === 'artist'));
    const taken = columns.slice(0, last + 1).reduce((sum, c, i) => (i === at ? sum
        : sum + ((FIXED_WIDTH.has(c.key) ? c.width : widths[c.key] ?? c.width) || 0)), 0);
    return Math.max(TITLE_MIN, Math.min(TITLE_MAX, Math.round(viewport * TITLE_SHARE), Math.floor(viewport - taken)));
}

/** Sets that width on the table in `wrapper`: at column setup and on a window resize. */
export function fitGigTitle(wrapper, columns, widths) {
    const width = gigTitleWidth(columns, { viewport: wrapper?.clientWidth, widths });
    const col = width && wrapper.querySelector('col[data-col="title"]');
    if (col) col.style.width = `${width}px`;
}

/** The favorites a table row names. */
const STARRED_TYPES = new Set(['artist', 'label', 'tag']);

export class TablePart {
    // Drop the scroll/resize listeners of the virtualized table (if any).
    _teardownTableVirtual() {
        this._vt?.teardown?.();
        this._vt = null;
        this._starredNames = null;
    }

    /** What ☆ holds by name, in Favorites' own table with ☆ on; null anywhere else. From the marks already read. */
    _starredIds() {
        if (this._route?.filterScope !== 'favorites' || !favIds(this._route.fav).includes(STAR)) return null;
        return new Set(this.marks.recordsIn(true).filter((r) => STARRED_TYPES.has(r.type)).map(favoriteEntityId));
    }

    /** A name starred or unstarred beside the table: its rows follow. */
    _paintStarredNames() {
        if (!this._starredNames) return;
        const now = this._starredIds() || new Set(), had = this._starredNames;
        if (now.size === had.size && [...now].every((id) => had.has(id))) return;
        this._starredNames = now;
        this._vt?.redraw?.();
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
        const dataColumns = memberColumns(this._orderedColumns(), playlist);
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
            ...(playlist.bulk ? [playlistSelectColumn] : []), favCol,
            ...(inOrder ? playlistColumns(playlist) : []), ...dataColumns,
            ...(playlist.removable ? [playlistRemoveColumn] : []), ...menuCols,
        ] : [favCol, ...dataColumns, ...menuCols];
        // Tracks' Group (⋯): rows sort by the group first; a leading column names each run.
        const group = !playlist && !context && this.currentView === 'collection' ? readGroup() : 'none';
        // With no heading sorted: a playlist's own order, else release order (table-order.js).
        const sorted = playlist && !sorts.length ? tracks : tableOrder(tracks, sorts);
        const grouped = group === 'none' ? sorted : groupTracks(sorted, group);
        // The look's rows, else the subgraph's centre's, carry the mark in its map colour (graph-mirror.js).
        const tracksTable = !playlist && !context && this.currentView === 'collection';
        this._starredNames = tracksTable ? this._starredIds() : null;
        const look = tracksTable ? this._atlasView?.peek?.id || null : null;
        const markFocus = tracksTable ? look || (this._route?.view === 'collection' ? this._route.focus || null : null) : null;
        const marked = markFocus ? keptMarks(grouped, markFocus) : new Set();
        const ordered = grouped;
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
        const secondMark = (key) => secondSortMark(second, key);
        const colgroup = columns
            .map((c) => {
                const w = (c.key === '__fav' || c.key === '__group') ? c.width : (this._colWidths[c.key] ?? c.width);
                return `<col data-col="${c.key}"${w ? ` style="width:${w}px"` : ''}>`;
            })
            .join('');
        const thead = columns
            .map((c) => {
                if (c.key === '__select') return '<th data-col="__select" class="col-select" aria-label="Select"></th>';
                if (c.key === '__group') return '<th data-col="__group" class="col-group"></th>';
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
        // Just switched from the map (`v`): its selection's first row (a track's own, an artist's
        // first track) is the table's selection, and comes into view below.
        const mirror = markFocus ? this._mirrorSwitch : null;
        this._mirrorSwitch = null;
        const firstMark = mirror ? firstMarked(ordered, marked) : -1;
        if (firstMark >= 0 && mirror.select && !look) {
            this._selectedTrackIds = new Set([ordered[firstMark].id]);
            // The map's own selection made it: back on the map, that selection stays.
            this._mirrorPick = `track:${ordered[firstMark].id}`;
            this._tableFocusIdx = firstMark;
            vt.focusIdx = firstMark;
        }
        const markColour = marked.size ? this._atlasView?.nodeColour?.(markFocus) || '' : '';
        const markAttr = markColour ? ` style="--mark:${escapeHtml(markColour)}"` : '';
        const rowHtml = (t, idx) => {
            const cells = columns.map((c) => c.cell(t, this, idx).replace(/^<td/, `<td data-col="${c.key}"`)).join('');
            // A song that can't be played here is fainter, and says why on hover.
            const lost = t._dim ? '' : lostWhy(t, isLocalPlayable(t)), why = t._dim || lost, inMark = marked.has(String(t.id));
            const cls = `library-table-row${this._selectedTrackIds.has(t.id) ? ' row-selected' : ''}${inMark ? ' is-graph-mark' : ''}${t._dim ? ' is-dim' : lost ? ' is-lost' : ''}`;
            return `<tr class="${cls}"${inMark ? `${markAttr} data-graph-mark="1"` : ''}${why ? ` title="${escapeHtml(why)}"` : ''} tabindex="${idx === vt.focusIdx ? 0 : -1}" draggable="true" data-row-idx="${idx}" data-track-id="${escapeHtml(t.id)}">${cells}</tr>`;
        };
        const spacerHtml = (h) => `<tr class="vt-spacer" aria-hidden="true"><td colspan="${columns.length}" style="height:${h}px"></td></tr>`;

        const wrapper = document.createElement('div');
        wrapper.className = 'library-table-wrapper';
        if (this.filterEngine.state.invalidFilter) wrapper.classList.add('is-filter-invalid');
        wrapper.innerHTML = `
            ${VIEWER ? '' : `<div class="selection-bar" data-selection-bar${barShows(this._selectedTrackIds.size) ? '' : ' hidden'}>
                <span class="selection-count" data-selection-count role="status">${this._selectedTrackIds.size} selected</span>
                <div class="selection-bar-actions">
                    <button type="button" class="selection-icon-btn" data-open-batch-tag aria-label="Edit tags" title="Edit tags">${ICONS.tag}</button>
                    <button type="button" class="selection-clear-btn selection-icon-btn" data-selection-clear aria-label="Clear selection" title="Clear selection">${ACTION_ICONS.clear}</button>
                </div>
            </div>`}
            <table class="library-table track-table" data-sort="${escapeHtml(primary?.key || '')}">
                <colgroup>${colgroup}</colgroup>
                <thead><tr>${thead}</tr></thead>
                <tbody></tbody>
            </table>
            ${!total ? emptyTableHtml({ state: this.filterEngine?.state, favorites: this._favOnly?.(), clearable: !context && !playlist && hasHeader(this.currentView) }) : ''}
        `;

        this._lastRenderedVisible = visible;
        this._lastRenderedOrdered = ordered;
        container.appendChild(wrapper);
        for (const button of wrapper.querySelectorAll('[data-remove-filter]')) {
            button.addEventListener('click', () => {
                const { removeFilter, value } = button.dataset;
                if (removeFilter === 'favorites') this._setFav(undefined);
                else this._removeLineCondition(removeFilter, value);
            });
        }
        wrapper.querySelector('.empty-state [data-clear-filters]')?.addEventListener('click', () => this._clearAllFilters());
        const fitTitle = () => { if (playlist?.gigContents) fitGigTitle(wrapper, columns, this._colWidths); };
        fitTitle();
        // A column resized here takes the same width in the gig's Suggested below.
        if (playlist?.gigContents) wrapper.addEventListener('mousedown', (e) => {
            const key = e.target.closest?.('.col-resize-handle')?.dataset.col;
            if (!key) return;
            document.addEventListener('mouseup', () => {
                const width = this._colWidths[key];
                const col = container.closest('.pl-page')?.querySelector(`.sug-table col[data-col="${key}"]`);
                if (col && width) col.style.width = `${width}px`;
            }, { once: true });
        }, true);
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
        // Just switched from the map: the first marked row comes into view when none is, and takes
        // keyboard focus when the map had it.
        if (firstMark >= 0 && scroller) {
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
                    marker.update();
                });
            };
            scroller.addEventListener('scroll', onScroll, { passive: true });
            window.addEventListener('resize', onScroll);
            window.addEventListener('resize', fitTitle);
            // The playing row, scrolled out of view: a marker at the edge points to it (table-playing.js).
            const marker = tablePlayingMarker({
                wrapper, scroller, player: this.audioPlayer, rows: () => ordered, rowHeight: () => vt.rowHeight,
                offset: () => metrics().scrollTop, header: () => table.querySelector('thead')?.getBoundingClientRect().height || 0,
                onPress: () => this.playerLinks?.show({ ask: true }),
            });
            vt.teardown = () => {
                marker.teardown();
                if (frame) cancelAnimationFrame(frame);
                scroller.removeEventListener('scroll', onScroll);
                window.removeEventListener('resize', onScroll);
                window.removeEventListener('resize', fitTitle);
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
        const bar = selectionBarOf(wrapper);
        const countEl = bar?.querySelector('[data-selection-count]');
        if (!bar || !countEl) return;
        const n = this._selectedTrackIds.size;
        countEl.textContent = `${n} selected`;
        bar.dataset.count = n;
        let shared = bar.querySelector('[data-shared-track-actions]');
        if (!shared) {
            shared = document.createElement('span');
            shared.dataset.sharedTrackActions = '';
            const clear = bar.querySelector('[data-selection-clear]');
            if (clear) clear.before(shared); else bar.appendChild(shared);
        }
        const items = selectionBarActions(trackActions(this, [...this._selectedTrackIds]));
        // Play next, Add to queue and Add to playlist… are symbols.
        shared.innerHTML = items.map((item, i) => (ACTION_ICONS[item.id]
            ? `<button type="button" class="selection-icon-btn" data-shared-action="${i}" aria-label="${escapeHtml(item.label)}" title="${escapeHtml(item.key ? `${item.label} (${item.key})` : item.label)}">${ACTION_ICONS[item.id]}</button>`
            : `<button type="button" class="btn btn-sm btn-secondary" data-shared-action="${i}">${escapeHtml(item.label)}</button>`)).join('');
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
        if (barShows(n)) bar.removeAttribute('hidden');
        else bar.setAttribute('hidden', '');
        // The Mac: the bar is Info's folded line (table-line.js).
        placeTableBar(this, wrapper, bar);
        this._selectionToSlot();
    }
}
