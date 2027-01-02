// The table heading's menu (columns, and on Tracks Group and Insights), with the
// column order, visibility and sort it saves. Mixed into the app by app.js (mixin.js).
import { REQUIRED_COLUMNS, moveColumn, normalizeSort, resolveColumnLayout, showColumnAfter } from '../collection-columns.js';
import { GROUPINGS, readGroup, writeGroup } from '../track-groups.js';
import { supports } from '../capabilities.js';
import { escapeHtml } from '../html.js';
import { wireMenuKeys } from '../menu-keys.js';
import { VIEWER } from '../viewer-profile.js';
import { COLUMN_BY_KEY } from './columns.js';

const VIEWER_LACKS_COLUMNS = new Set(['status', 'comments', 'source', 'gigs']);

export class HeaderMenusPart {
    /** Shared shell for the header's pop-up menus: place at x/y, close on outside click or Esc. */
    _mountMenu(menu, { x, y, right }) {
        document.querySelectorAll('.row-context-menu').forEach((m) => m.remove());
        document.body.appendChild(menu);
        const rect = menu.getBoundingClientRect();
        if (right != null) x = right - rect.width;
        menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - rect.width - 8))}px`;
        menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - rect.height - 8))}px`;
        const restoreFocus = wireMenuKeys(menu);
        const close = () => {
            restoreFocus();
            menu.remove();
            document.removeEventListener('mousedown', outside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const outside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        setTimeout(() => {
            document.addEventListener('mousedown', outside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);
        return close;
    }

    _orderedColumns() {
        // Art is pinned after the star (visibility-toggled via `_showArtCol`);
        // every other data column follows the saved layout.
        const artCol = this._showArtCol ? [COLUMN_BY_KEY.get('art')] : [];
        const { order, hidden } = this._colLayout;
        return [...artCol, ...order.filter((key) => !hidden.has(key) && !(VIEWER && VIEWER_LACKS_COLUMNS.has(key))).map((key) => COLUMN_BY_KEY.get(key)).filter(Boolean)];
    }

    _reorderColumn(dragged, target) {
        if (dragged === 'art' || target === 'art') return;
        const order = moveColumn(this._colLayout.order, dragged, target);
        if (!order) return;
        this._colLayout = { ...this._colLayout, order };
        this._saveColOrder();
    }

    _setColumnHidden(key, hide) {
        if (REQUIRED_COLUMNS.includes(key)) return;
        const hidden = new Set(this._colLayout.hidden);
        if (hide) hidden.add(key); else hidden.delete(key);
        this._colLayout = { ...this._colLayout, hidden };
        this._saveColOrder();
    }

    // Right-click on the table heading: show or hide columns, Music.app style; on Tracks also
    // Group by › (its choices folded under one row) and Insights. The menu stays open so several columns can be toggled.
    _openColumnMenu({ x, y, right, afterKey, onChange }) {
        const menu = document.createElement('div');
        menu.className = 'row-context-menu column-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Columns');
        const entries = [
            { key: 'art', label: 'Artwork', on: () => this._showArtCol, required: false },
            ...this._colLayout.order.map((key) => {
                const col = COLUMN_BY_KEY.get(key);
                return { key, label: col?.menuLabel || col?.label || key, on: () => !this._colLayout.hidden.has(key), required: REQUIRED_COLUMNS.includes(key) };
            }),
        ];
        const itemHtml = (entry, i) => `<button type="button" class="row-context-item" data-column-toggle="${i}" role="menuitemcheckbox" aria-checked="${entry.on()}"${entry.required ? ' disabled' : ''}><span class="column-menu-check" aria-hidden="true">${entry.on() ? '✓' : ''}</span><span>${escapeHtml(entry.label)}</span></button>`;
        const check = (on) => `<span class="column-menu-check" aria-hidden="true">${on ? '✓' : ''}</span>`;
        const tracks = this.currentView === 'collection';
        const group = tracks ? readGroup() : null;
        // Group by › folds its choices under one row that names the current one.
        const groupings = GROUPINGS.filter(([id]) => id !== 'subgenre' || supports('genreParents'));
        const groupLabel = groupings.find(([id]) => id === group)?.[1] || 'None';
        const groupHtml = !tracks ? '' : '<div class="row-context-sep" role="separator"></div>'
            + `<button type="button" class="row-context-item fav-sub-toggle" data-group-sub aria-haspopup="true" aria-expanded="false"><span>Group by</span><span class="column-menu-value">${escapeHtml(groupLabel)} ›</span></button>`
            + `<div class="fav-sub" role="group" aria-label="Group by" hidden>${groupings
                .map(([id, label]) => `<button type="button" class="row-context-item" data-group="${id}" role="menuitemradio" aria-checked="${group === id}">${check(group === id)}<span>${escapeHtml(label)}</span></button>`).join('')}</div>`
            + `<button type="button" class="row-context-item" data-insights role="menuitemcheckbox" aria-checked="${!this._distributionCollapsed}">${check(!this._distributionCollapsed)}<span>Insights</span></button>`;
        menu.innerHTML = entries.map(itemHtml).join('') + '<button type="button" class="row-context-item" data-column-reset role="menuitem"><span class="column-menu-check" aria-hidden="true"></span><span>Reset columns</span></button>' + groupHtml;
        const close = this._mountMenu(menu, { x, y, right });
        let insertionKey = afterKey;
        menu.addEventListener('click', async (event) => {
            const fold = event.target.closest('[data-group-sub]');
            if (fold) {
                const sub = fold.nextElementSibling, open = Boolean(sub?.hidden);
                if (sub) sub.hidden = !open;
                fold.setAttribute('aria-expanded', String(open));
                if (open) sub.querySelector('[aria-checked="true"], button')?.focus();
                return;
            }
            const pick = event.target.closest('[data-group]');
            if (pick) { writeGroup(pick.dataset.group); close(); this._reloadHeaderView(); return; }
            if (event.target.closest('[data-insights]')) { this._distributionCollapsed = !this._distributionCollapsed; close(); this._reloadHeaderView(); return; }
            if (event.target.closest('[data-column-reset]')) {
                this._colLayout = resolveColumnLayout(null);
                this._saveColOrder();
                close();
                onChange();
                return;
            }
            const btn = event.target.closest('[data-column-toggle]');
            if (!btn || btn.disabled) return;
            const entry = entries[Number(btn.dataset.columnToggle)];
            if (entry.key === 'art') {
                this._showArtCol = !this._showArtCol;
                await this.integrationManager.database.saveSetting('collection_show_art_col', this._showArtCol);
            } else {
                const wasVisible = entry.on();
                if (wasVisible) this._setColumnHidden(entry.key, true);
                else {
                    this._colLayout = showColumnAfter(this._colLayout, entry.key, insertionKey);
                    insertionKey = entry.key;
                    this._saveColOrder();
                }
            }
            btn.setAttribute('aria-checked', String(entry.on()));
            btn.querySelector('.column-menu-check').textContent = entry.on() ? '✓' : '';
            onChange();
        });
        menu.querySelector('[data-column-toggle]:not([disabled])')?.focus();
    }

    // Debounced persistence for table sort + column order. Mirrors the
    // filter_match_mode settings-store pattern.
    _saveTableSort() {
        clearTimeout(this._saveTableSortTimer);
        this._saveTableSortTimer = setTimeout(async () => {
            try {
                await this.integrationManager.database.saveSetting('collection_sort', this._tableSort);
            } catch (e) { console.error('persist table sort failed', e); }
        }, 200);
    }

    /** Sort the table on screen, by a heading or the phone's symbol (`top`: and go to its top), and save it. */
    _sortTable(sorts, { playlist = Boolean(this._tablePlaylist), top = false } = {}) {
        if (playlist) this._setPlaylistSort(sorts);
        else {
            this._tableSort = normalizeSort(sorts);
            this._saveTableSort();
        }
        const scroller = top && !playlist ? document.querySelector('.main-scroll') : null;
        if (scroller) { scroller.scrollTop = 0; this._tableScroll = null; }
        this._vt?.rerender?.();
        if (playlist) this._tablePlaylist?.onSort?.();
    }

    /** Set and save the sort every playlist table shares; `[]` is the playlist's own order. */
    _setPlaylistSort(sorts) {
        this._playlistSort = normalizeSort(sorts);
        clearTimeout(this._savePlaylistSortTimer);
        this._savePlaylistSortTimer = setTimeout(async () => {
            try {
                await this.integrationManager.database.saveSetting('playlist_table_sort', this._playlistSort);
            } catch (e) { console.error('persist playlist sort failed', e); }
        }, 200);
    }

    _saveColOrder() {
        clearTimeout(this._saveColOrderTimer);
        this._saveColOrderTimer = setTimeout(async () => {
            try {
                const { order, hidden } = this._colLayout;
                await this.integrationManager.database.saveSetting('table_columns', { order, hidden: [...hidden] });
            } catch (e) { console.error('persist col order failed', e); }
        }, 200);
    }
}
