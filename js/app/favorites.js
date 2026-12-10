// Favorites: the ☆ and ♡ marks on rows, the favorites filter in the address, and its menu.
// Mixed into the app by app.js (mixin.js).
import { STAR, favIds, filledGlyph, normalizeFav, paintMark, toggleFav } from '../favorite-marks.js';
import { viewsWith } from '../header-profiles.js';
import { escapeHtml } from '../html.js';

// Which views carry a filter and draw the header is declared in header-profiles.js.
// Routes that carry a filter (`routeCarries`): the six Collection views share one
// scope (`scopeFor`), the two graphs another; Favorites and Charts keep their own.
// Discover carries it on its Graph tab only.
// Views whose ☆ is the route's `fav` (Playlists has none).
export const FAV_ROUTE_VIEWS = viewsWith('routeFav');

export class FavoritesPart {
    /** Paint the rows' ☆ and ♡ again (these track ids; none given: every row). Paint only. */
    _paintRowMarks(ids = null) {
        const wanted = ids ? new Set(ids.map(String)) : null;
        document.querySelectorAll('.row-fav-btn[data-fav-track-id]').forEach((btn) => {
            if (wanted && !wanted.has(btn.dataset.favTrackId)) return;
            const id = btn.dataset.mark || STAR;
            paintMark(btn, this.marks.collection(id), this.marks.has(id, 'track', btn.dataset.favTrackId));
        });
    }

    /** After a row action: the rows' marks, then the selection bar and the track page. */
    _refreshRowFavoriteStars(ids = null) {
        this._paintRowMarks(ids);
        const wrapper = document.querySelector('.library-table-wrapper');
        if (wrapper) this._updateSelectionBar(wrapper);
        this._trackPage?.refreshActions?.();
    }

    _favOnly() {
        return Boolean(this._favRoute());
    }

    /** The favourites collections the header's ☆ has on: `true` (☆ alone), a list of ids, or undefined. */
    _favRoute() {
        if (this.currentView === 'exploreme') return normalizeFav(this._exploremeFavOnly);
        return FAV_ROUTE_VIEWS.includes(this._route?.view) ? normalizeFav(this._route.fav) : undefined;
    }

    /** What the one-click ☆ turns on: the one collection in use, else ☆. */
    _favDefault() {
        const used = this.marks.inUse();
        return used.length === 1 ? normalizeFav([used[0].id]) : true;
    }

    /** ☆ is a menu once more than one collection has marks (or one that is off is on). */
    _favMenuShape() {
        const used = this.marks.inUse().map((c) => c.id);
        const on = favIds(this._favRoute());
        const ids = [...new Set([...used, ...on])];
        return { menu: ids.length > 1, ids, key: `${ids.length > 1}|${ids.join(',')}` };
    }

    /** The header ☆'s face: off, the outline of what one click turns on; on, the glyphs of what is on, filled. */
    _favLabel() {
        const on = favIds(this._favRoute());
        if (!on.length) return this.marks.collection(favIds(this._favDefault())[0])?.glyph || '☆';
        return on.map((id) => filledGlyph(this.marks.collection(id)?.glyph || '☆')).join('');
    }

    _setFav(fav) {
        if (this.currentView === 'exploreme') {
            this._exploremeFavOnly = normalizeFav(fav);
            this.loadExploremeView();
        } else if (FAV_ROUTE_VIEWS.includes(this.currentView)) {
            this._syncRoute({ fav: normalizeFav(fav) });
        }
    }

    /** The header's ☆ menu: each collection in use, checked when on; several show what is in any of them. */
    _openFavMenu(anchor) {
        const ids = this._favMenuShape().ids;
        const menu = document.createElement('div');
        menu.className = 'row-context-menu column-menu fav-filter-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Favorites');
        // The route moves after the click: paint the choice just made, not the route's.
        const paint = (fav = this._favRoute()) => {
            const on = new Set(favIds(fav));
            menu.innerHTML = ids.map((id) => {
                const c = this.marks.collection(id);
                if (!c) return '';
                return `<button type="button" class="row-context-item" data-fav-pick="${escapeHtml(id)}" role="menuitemcheckbox" aria-checked="${on.has(id)}"><span class="column-menu-check" aria-hidden="true">${on.has(id) ? '✓' : ''}</span><span class="fav-glyph" aria-hidden="true">${escapeHtml(c.glyph)}</span><span>${escapeHtml(c.name)}</span></button>`;
            }).join('');
        };
        let chosen = this._favRoute();
        paint(chosen);
        const r = anchor.getBoundingClientRect();
        this._mountMenu(menu, { x: r.left, y: r.bottom + 4 });
        menu.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-fav-pick]');
            if (!btn) return;
            const id = btn.dataset.favPick;
            chosen = toggleFav(chosen, id);
            this._setFav(chosen);
            paint(chosen);
            menu.querySelector(`[data-fav-pick="${CSS.escape(id)}"]`)?.focus();
        });
        menu.querySelector('[data-fav-pick]')?.focus();
    }

    /** A mark given or taken anywhere: rows, the player bar and the header's ☆ follow. */
    _marksChanged() {
        // Paint only: the selection bar's update would hand Info back to the (empty) selection.
        this._paintRowMarks();
        this.audioPlayer?.refreshMarks?.();
        this.panel?._paintMarks?.();
        this._trackPage?.refreshActions?.();
        if (this._headerArgs?.view === this.currentView && this._favShape && this._favMenuShape().key !== this._favShape.key) {
            const { view, ...args } = this._headerArgs;
            this._renderCollectionHeader(view, args);
        }
    }

    // Every favourites mark, read again before each render that shows the ☆ and ♡
    // column, so the rows draw without a per-row lookup. A failed read keeps the last.
    async _refreshFavoritedTrackIds() {
        try { await this.marks.load(); } catch (_) { /* keep the last read */ }
    }
}
