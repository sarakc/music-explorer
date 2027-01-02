// The page Favorites opens on (docs/guide/collection.md, Favorites): what ☆ holds, as tiles of artists, labels and
// albums, the tracks as the app's table and the tags as chips. An artist or label New Releases has something for
// comes first and carries a mark, which opens New Releases narrowed to it. Map and Table, in the top bar, show the
// same favorites in Collection's views. The pure model comes first, the view after it.
import { buildRoute } from './router.js';
import { buildEntityIndex } from './entity-index.js';
import { entityTileHtml } from './index-view.js';
import { EntityPictures } from './entity-pictures.js';
import { groupFavorites, favoriteRoute } from './favorites-list.js';
import { favoriteName } from './object-page.js';
import { STAR, itemKey } from './favorite-marks.js';
import { shownTracks } from './new-tracks.js';
import { ICONS } from './symbols.js';
import { escapeHtml as esc } from './html.js';
import { canEdit } from './capabilities.js';
import { undoToast, notSaved } from './undo-toast.js';

/** The sections in order; `index` is the kind's tiles (entity-index.js). */
const SECTIONS = [['artist', 'Artists', 'artists'], ['label', 'Labels', 'labels'], ['album', 'Albums', 'albums'], ['track', 'Tracks'], ['tag', 'Tags']];
/** How many rows of tiles, and how many tracks, a folded section shows. */
export const TILE_ROWS = 2;
export const TRACKS_SHOWN = 10;
/** New Releases is waited for this long; slower, its marks come in after the page. */
const WAIT_MS = 400;
const norm = (s) => String(s ?? '').trim().toLowerCase();

/** How many new releases each artist or label has: entity id → count, from New Releases' own answer. */
export function newCounts(data) {
    const out = new Map();
    for (const g of data?.groups || []) for (const row of g.releases || []) for (const id of new Set(row.entityIds || [])) out.set(id, (out.get(id) || 0) + 1);
    return out;
}

const countsKey = (counts) => JSON.stringify([...counts]);

/**
 * The page's sections, those with something in them: `{ type, label, items }`. The latest starred
 * first, and before them the artists and labels with new releases (`fresh`, their number).
 */
export function favoriteSections(records, { tracks = [], library = tracks, fresh = new Map() } = {}) {
    const trackById = new Map(library.map((t) => [String(t.id), t]));
    const groups = new Map(groupFavorites(records, { trackById }).map((g) => [g.type, g.items]));
    return SECTIONS.map(([type, label, index]) => {
        const items = groups.get(type) || [];
        if (!items.length) return null;
        if (type === 'track') return { type, label, items: items.map((it) => ({ ...it, track: trackById.get(it.id.slice('track:'.length)) })) };
        if (!index) return { type, label, items };
        const own = new Map(buildEntityIndex(tracks, index, library).map((it) => [it.key, it]));
        const tiles = items.map((it) => {
            const key = type === 'album' ? `${norm(it.sub)}|${norm(it.name)}` : norm(it.name);
            const tile = own.get(key) || { type, key, name: it.name, artist: it.sub, count: 0, covers: [] };
            return { ...it, tile, fresh: type === 'album' ? 0 : fresh.get(it.id) || 0 };
        });
        return { type, label, items: [...tiles.filter((it) => it.fresh), ...tiles.filter((it) => !it.fresh)] };
    }).filter(Boolean);
}

/** The mark's words: "1 new release", "2 new releases". */
export const newWords = (n) => `${n.toLocaleString('en-US')} new release${n === 1 ? '' : 's'}`;

/** New Releases' symbol on a tile, its number only from two on. Its look is `.fav-new` (components.css). */
export function newMarkHtml(item) {
    if (!item.fresh) return '';
    const words = newWords(item.fresh);
    return `<a class="fav-new" href="${esc(buildRoute({ view: 'discover', tab: 'new', only: item.id }))}" aria-label="${esc(item.name)}: ${words}" title="${words}">${ICONS.fresh}${item.fresh > 1 ? `<span>${item.fresh.toLocaleString('en-US')}</span>` : ''}</a>`;
}

/** One tile: Collection's own, ★ to unstar (`edit`) and the new-releases mark. */
export const favoriteTileHtml = (item, { edit = true } = {}) => `<div class="fav-tile" role="listitem">${entityTileHtml(item.tile)}${newMarkHtml(item)}`
    + `${edit ? `<button type="button" class="fav-tile-star" data-fav-unstar="${esc(item.id)}" aria-label="Unfavorite ${esc(item.name)}" title="Unfavorite">★</button>` : ''}</div>`;

const moreHtml = (type, n) => (n > 0 ? `<button type="button" class="fav-more" data-fav-more="${type}">+ ${n.toLocaleString('en-US')} more</button>` : '');
const tagHtml = (it) => `<a class="chip-s" href="${esc(buildRoute(favoriteRoute(it)))}">${esc(it.name)}</a>`;

/** The page with its tiles and tracks still to be drawn: how many fit is known once it is on screen. */
export function favoritesPageHtml(sections) {
    if (!sections.length) return '<div class="fav-page"><p class="index-empty">No favorites yet.</p></div>';
    return `<div class="fav-page">${sections.map((s) => `<section class="fav-section" data-fav-section="${s.type}">
        <h2 class="fav-heading">${s.label} <span>${s.items.length.toLocaleString('en-US')}</span></h2>
        ${s.type === 'track' ? '<div class="fav-tracks" data-fav-body></div>' : s.type === 'tag' ? `<div class="fav-tags">${s.items.map(tagHtml).join('')}</div>` : '<div class="fav-grid" role="list" data-fav-body></div>'}
        <div class="fav-foot" data-fav-foot></div>
    </section>`).join('')}</div>`;
}

/** How many tiles stand in a row of `grid` now. */
function columnsOf(grid) {
    const tracks = globalThis.getComputedStyle?.(grid)?.gridTemplateColumns || '';
    return /px/.test(tracks) ? tracks.trim().split(/\s+/).length : 6;
}

export default class FavoritesPage {
    constructor({ app, fetchImpl = (...a) => globalThis.fetch(...a), columns = columnsOf } = {}) {
        this.app = app; this.fetchImpl = fetchImpl; this.columns = columns;
        this.open = new Set(); this.fresh = new Map(); this.sections = []; this.generation = 0;
    }

    teardown() {
        this.generation++;
        this.resize?.disconnect();
        this.resize = null;
        this.pictures?.stop();
        this.root = null;
    }

    /** `open`: the sections unfolded when this step was left (place-state.js); a new visit starts folded. */
    async render(area, { open = [] } = {}) {
        this.teardown();
        const live = ((generation) => () => generation === this.generation)(this.generation);
        const { app } = this, marks = app.marks;
        this.area = area;
        this.open = new Set(open);
        const title = document.getElementById('viewTitle');
        if (title) title.textContent = 'Favorites';
        // Unreadable favorites are an error, never "No favorites yet".
        const read = marks.load().catch((err) => { if (!marks.records.length) throw err; });
        // The counts of the last visit draw at once; a first visit waits for them a moment.
        const held = this.releases;
        const releases = this.releases = this._releases().then((fresh) => { this.fresh = fresh; return true; }, (err) => { console.warn('new releases unavailable', err); return true; });
        const [library] = await Promise.all([app._allTracks(), read]);
        if (!held) await Promise.race([releases, new Promise((done) => { setTimeout(done, WAIT_MS); })]);
        if (!live()) return;
        this.library = library;
        const drawn = countsKey(this.fresh);
        this._draw();
        releases.then(() => { if (live() && countsKey(this.fresh) !== drawn) this._draw(); });
    }

    async _releases() {
        const res = await this.fetchImpl('/api/discover/new-releases');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return newCounts(await res.json());
    }

    _draw() {
        const { area, app } = this, records = app.marks.recordsIn(true), scroller = area.closest?.('.main-scroll'), top = scroller?.scrollTop || 0;
        this.starred = this._starKey();
        this.sections = favoriteSections(records, { tracks: shownTracks(this.library), library: this.library, fresh: this.fresh });
        area.innerHTML = favoritesPageHtml(this.sections);
        this.root = area.querySelector('.fav-page');
        this.root.addEventListener('click', (e) => this._click(e));
        this.pictures?.stop();
        this.pictures = new EntityPictures({ db: app.integrationManager?.database });
        for (const s of this.sections) this._fill(s);
        if (scroller) scroller.scrollTop = top;
        // A wider or narrower window has other rows.
        this.resize?.disconnect();
        const grid = this.root.querySelector('.fav-grid');
        if (!grid || typeof ResizeObserver !== 'function') return;
        let cols = this.columns(grid);
        this.resize = new ResizeObserver(() => {
            if (!grid.isConnected || !grid.clientWidth) return;
            const now = this.columns(grid);
            if (now === cols) return;
            cols = now;
            for (const s of this.sections) if (s.type !== 'track' && !this.open.has(s.type)) this._fill(s);
        });
        this.resize.observe(grid);
    }

    /** Draw a section's tiles or tracks: its first rows, or all of them once unfolded. */
    _fill(s) {
        const el = this.root.querySelector(`[data-fav-section="${s.type}"]`), body = el?.querySelector('[data-fav-body]');
        if (!body) return;
        const most = this.open.has(s.type) ? Infinity : s.type === 'track' ? TRACKS_SHOWN : TILE_ROWS * this.columns(body);
        const shown = s.items.slice(0, most);
        if (s.type === 'track') {
            body.innerHTML = '';
            this.app._renderTable?.(shown.map((it) => it.track), body, { context: { key: 'collection:fav', kind: 'favorites', label: 'Favorites', route: { view: 'favorites' } } });
            this.app._ensureFilesPairData?.().then(() => this.app._refreshFilesCells?.()).catch(() => {});
        } else {
            body.innerHTML = shown.map((it) => favoriteTileHtml(it, { edit: canEdit() })).join('');
            this.pictures.watch(body);
        }
        el.querySelector('[data-fav-foot]').innerHTML = moreHtml(s.type, s.items.length - shown.length);
    }

    _click(e) {
        const more = e.target.closest?.('[data-fav-more]')?.dataset.favMore;
        if (more) {
            const s = this.sections.find((x) => x.type === more), body = this.root.querySelector(`[data-fav-section="${more}"] [data-fav-body]`);
            const at = body.children.length;
            this.open.add(more);
            this._fill(s);
            // The keyboard goes on from the first tile that came in.
            body.children[at]?.querySelector?.('a')?.focus({ preventScroll: true });
            return;
        }
        const id = e.target.closest?.('[data-fav-unstar]')?.dataset.favUnstar;
        if (id) this._unstar(this.sections.flatMap((s) => s.items).find((it) => it.id === id));
    }

    /** ★ on a tile: it goes, and Undo brings it back where it was. */
    async _unstar(item) {
        const { marks } = this.app;
        if (!item || !marks) return;
        const { type } = item, name = favoriteName({ type, name: item.name, artist: item.sub });
        const record = marks.records.find((r) => r.collection === STAR && itemKey(r.type, r.name) === itemKey(type, name));
        const off = () => marks.set(STAR, type, record?.name ?? name, false);
        try {
            await off();
            undoToast(`Unfavorited ${item.name}`, () => marks.restore(record), { redo: async () => { await off(); return { undo: () => marks.restore(record) }; } });
        } catch (err) { notSaved((...a) => this.app.showNotification?.(...a), err, () => this._unstar(item)); }
    }

    _starKey() { return this.app.marks.recordsIn(true).map((r) => itemKey(r.type, r.name)).sort().join('\n'); }

    /** A ☆ given or taken anywhere while the page is on screen. */
    marksChanged() { if (this.root?.isConnected && this.starred !== this._starKey()) this._draw(); }
}
