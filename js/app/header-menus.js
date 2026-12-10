// The header's menus: ⋯, Tag replacements, the filter rows menu and the column menu, with the
// column order, visibility and sort they save. Mixed into the app by app.js (mixin.js).
import { isLocalPlayable } from '../player.js';
import { REQUIRED_COLUMNS, moveColumn, normalizeSort, resolveColumnLayout, showColumnAfter } from '../collection-columns.js';
import { openSoundQualityTagReview } from '../sound-quality-tag-review.js';
import { FILTER_CONTROLS, menuItems } from '../collection-header.js';
import { readGroup, writeGroup } from '../track-groups.js';
import { hasGraph } from '../graph-tabs.js';
import { escapeHtml } from '../html.js';
import { wireMenuKeys } from '../menu-keys.js';
import { COLUMN_BY_KEY } from './columns.js';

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

    /** Is a Collection tab's graph the view on screen? */
    _graphOnScreen() {
        return Boolean(this._route?.graph && hasGraph(this._route.view) && this._atlasView?._active);
    }

    /** The tabs row's ⋯ menu. */
    _openHeaderMenu(anchor) {
        const view = this._headerArgs?.view || this.currentView;
        // A graph on screen: only what acts on the map (the table's own items go).
        const graph = this._graphOnScreen();
        const items = menuItems({
            view,
            graph,
            showArt: this._showArtCol,
            scoped: this.filterEngine.hasActiveFilters(),
            insights: view === 'collection' && !graph ? !this._distributionCollapsed : undefined,
            soundIssues: view === 'collection' && this._soundStatusAvailable ? !!this._soundIssuesOnly : undefined,
            tagReplacements: view === 'collection' && (this._soundTagProposals?.length || 0) > 0,
            exploreme: view === 'collection' ? !!this._includeExploreme : undefined,
            group: view === 'collection' && !graph ? readGroup() : undefined,
        });
        const menu = document.createElement('div');
        menu.className = 'row-context-menu column-menu header-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Collection');
        menu.innerHTML = items.map((item) => {
            const check = `<span class="column-menu-check" aria-hidden="true">${item.checked ? '✓' : ''}</span>`;
            if (item.heading) return `<div class="row-context-heading" role="presentation">${escapeHtml(item.label)}</div>`;
            if (item.radio) return `<button type="button" class="row-context-item" data-menu-key="${item.key}" role="menuitemradio" aria-checked="${!!item.checked}">${check}<span>${escapeHtml(item.label)}</span></button>`;
            if (item.key === 'density') return `<div class="row-context-item header-menu-density" role="group" aria-label="Density">${check}<span>${escapeHtml(item.label)}</span><span class="header-menu-density-slot"></span></div>`;
            const role = 'checked' in item ? `menuitemcheckbox" aria-checked="${!!item.checked}` : 'menuitem';
            return `<button type="button" class="row-context-item" data-menu-key="${item.key}" role="${role}">${check}<span>${escapeHtml(item.label)}</span></button>`;
        }).join('');
        const slot = menu.querySelector('.header-menu-density-slot');
        if (slot) this.density?.mountPicker(slot);
        const r = anchor.getBoundingClientRect();
        const at = { right: r.right, y: r.bottom + 4 };
        const close = this._mountMenu(menu, at);
        menu.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-menu-key]');
            if (!btn) return;
            close();
            this._runHeaderMenuItem(btn.dataset.menuKey, { ...at, anchor });
        });
        menu.querySelector('[data-menu-key]')?.focus();
    }

    async _runHeaderMenuItem(key, { right, y, anchor }) {
        const filtered = this._headerArgs?.filtered || [];
        // The Tracks table's order where there is one; on a graph its lit tracks in that order; elsewhere the matching tracks.
        const tableOrder = () => (this._graphOnScreen() ? this._atlasView.headerTracks()
            : (['collection', 'exploreme'].includes(this.currentView) && this._lastRenderedOrdered) || filtered);
        switch (key) {
            case 'columns':
                this._openColumnMenu({ right, y, afterKey: null, onChange: () => this._reloadHeaderView() });
                break;
            case 'filters': this._openFilterRowsMenu(anchor); break;
            case 'artwork':
                this._showArtCol = !this._showArtCol;
                await this.integrationManager.database.saveSetting('collection_show_art_col', this._showArtCol);
                this._reloadHeaderView();
                break;
            case 'play-all':
            case 'shuffle-all': {
                const playable = tableOrder().filter(isLocalPlayable);
                const shuffle = key === 'shuffle-all';
                this.playLocalTrack(shuffle ? null : playable[0], playable, this._collectionPlayContext(), { shuffle });
                break;
            }
            case 'chart-slice': this._openCurrentFilterInDiscover(); break;
            case 'insights':
                this._distributionCollapsed = !this._distributionCollapsed;
                this._reloadHeaderView();
                break;
            case 'sound-issues':
                this._soundIssuesOnly = !this._soundIssuesOnly;
                this._reloadHeaderView();
                break;
            case 'exploreme':
                this._includeExploreme = !this._includeExploreme;
                try { await this.integrationManager.database.saveSetting('include_exploreme', this._includeExploreme); } catch (_) { /* the viewer keeps it for the visit */ }
                this._reloadHeaderView();
                break;
            case 'tag-replacements': await this._openTagReplacements(); break;
            default:
                if (key.startsWith('group:')) { writeGroup(key.slice(6)); this._reloadHeaderView(); }
                break;
        }
    }

    async _openTagReplacements() {
        let result;
        try {
            result = await openSoundQualityTagReview({
                proposals: this._soundTagProposals || [],
                database: this.integrationManager.database,
                onApplyStaged: () => this._openApplyStaged(),
            });
        } catch (error) {
            this.showNotification(`Could not open tag review: ${error.message}`, 'error');
            return;
        }
        if (!result) return;
        const staged = result.staged.length;
        const skipped = result.conflicts.length;
        const failed = result.failed.length;
        if (staged) this.showNotification(`${staged} quality tag${staged === 1 ? '' : 's'} staged — nothing written`, 'success');
        else if (failed) this.showNotification(`Could not stage ${failed} quality tag${failed === 1 ? '' : 's'}`, 'error');
        else if (skipped) this.showNotification(`${skipped} staged edit${skipped === 1 ? '' : 's'} left untouched`, 'info');
    }

    /** ⋯ › Filters: which band controls show. Stays open for several toggles. */
    _openFilterRowsMenu(anchor) {
        const menu = document.createElement('div');
        menu.className = 'row-context-menu column-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Filters');
        const shown = (key) => !this._filterRows.hidden.has(key);
        menu.innerHTML = FILTER_CONTROLS.map((c) => `<button type="button" class="row-context-item" data-filter-row="${c.key}" role="menuitemcheckbox" aria-checked="${shown(c.key)}"><span class="column-menu-check" aria-hidden="true">${shown(c.key) ? '✓' : ''}</span><span>${escapeHtml(c.label)}</span></button>`).join('');
        const r = anchor.getBoundingClientRect();
        this._mountMenu(menu, { right: r.right, y: r.bottom + 4 });
        menu.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-filter-row]');
            if (!btn) return;
            const key = btn.dataset.filterRow;
            const hidden = new Set(this._filterRows.hidden);
            if (hidden.has(key)) hidden.delete(key); else hidden.add(key);
            this._filterRows = { hidden };
            btn.setAttribute('aria-checked', String(shown(key)));
            btn.querySelector('.column-menu-check').textContent = shown(key) ? '✓' : '';
            this._repaintCollectionHeader();
            try { await this.integrationManager.database.saveSetting('collection_filter_rows', { hidden: [...hidden] }); } catch (err) { console.error('persist filter rows failed', err); }
        });
        menu.querySelector('[data-filter-row]')?.focus();
    }

    _orderedColumns() {
        // Art is pinned after the star (visibility-toggled via `_showArtCol`);
        // every other data column follows the saved layout.
        const artCol = this._showArtCol ? [COLUMN_BY_KEY.get('art')] : [];
        const { order, hidden } = this._colLayout;
        return [...artCol, ...order.filter((key) => !hidden.has(key)).map((key) => COLUMN_BY_KEY.get(key)).filter(Boolean)];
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

    // Right-click on the table heading: show or hide columns, Music.app style.
    // The menu stays open so several columns can be toggled in one visit.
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
        menu.innerHTML = entries.map(itemHtml).join('') + '<button type="button" class="row-context-item" data-column-reset role="menuitem"><span class="column-menu-check" aria-hidden="true"></span><span>Reset columns</span></button>';
        const close = this._mountMenu(menu, { x, y, right });
        let insertionKey = afterKey;
        menu.addEventListener('click', async (event) => {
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
                await this.integrationManager.database.saveSetting('collection_table_sort', this._tableSort);
            } catch (e) { console.error('persist table sort failed', e); }
        }, 200);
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
                await this.integrationManager.database.saveSetting('collection_columns', { order, hidden: [...hidden] });
            } catch (e) { console.error('persist col order failed', e); }
        }, 200);
    }
}
