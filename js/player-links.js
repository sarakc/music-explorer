// The player bar's ways to the playing track (docs/guide/navigation-and-phone.md,
// Part 3, and docs/guide/listening.md): the cover and `p` pick it out in the view that is up (a
// look at its node on Collection's map, the selection on Discover's, its row in a table), move
// the view to it and open Info on it (its page where there is no slot); a right-click or a
// long-press on the cover or the names opens its menu; on the Mac the cover and the names drag as
// the track's row does (track-drag.js); and Info, and a look or selection that
// is the track, follow the music afterwards.
// Nothing here changes what is playing or queued.

import { wireTrackDrag } from './track-drag.js';

// What the track is dragged by: not the source, the marks or ⋯, which are buttons of their own.
const DRAG_FROM = '[data-player-cover], .local-player-title, .local-player-artist';
const LONG_PRESS_MS = 500;
const PRESS_SLOP = 8; // px a finger may drift during a long-press

/** What a press on the cover does: `show` in Info, `close` the slot, the track's `page`, or nothing. */
export function coverAction({ playing, slot, infoShowsPlaying }) {
    if (!playing) return null;
    if (!slot) return 'page';
    return infoShowsPlaying ? 'close' : 'show';
}

/** Does Info move to the track that just started? Only after the cover, while Info shows, and
 *  never while it holds keyboard focus or unsaved tag edits. */
export function followWanted({ following, infoShowing, focusInInfo, edits }) {
    return Boolean(following && infoShowing && !focusInInfo && !edits);
}

export class PlayerLinks {
    constructor({ app, doc = globalThis.document } = {}) {
        this.app = app;
        this.doc = doc;
        this.following = false;
        this.idle = Promise.resolve();
        this._own = false;       // Info is being shown by the cover or the follow
        this._expect = null;     // a track the graph's own follow is about to show
        this._last = this._playingId();
        // Anything else that takes Info ends the following.
        app.panel?.onShown?.((kind, payload) => {
            if (this._own) return;
            const id = kind === 'track' && payload?.track?.id != null ? String(payload.track.id) : null;
            if (id && id === this._expect) { this._expect = null; return; }
            this.following = false;
        });
        app.audioPlayer?.subscribe?.(() => this._played());
    }

    _playing() { return this.app.audioPlayer?.currentTrack || null; }
    _playingId() { const t = this._playing(); return t?.id != null ? String(t.id) : null; }
    /** The playing track as a drag carries it: none for a Rekordbox row that is no track of the collection. */
    _dragIds() { const t = this._playing(), id = this._playingId(); return !id || t._synthetic || id.startsWith('rb:') ? [] : [id]; }
    _hasSlot() { const slot = this.app.rightSlot; return Boolean(slot) && !slot.view.hidden; }
    _infoTrackId() {
        const panel = this.app.panel, top = panel?.history?.[panel.history.length - 1];
        return panel?.kind === 'track' && top?.kind === 'track' && top.track?.id != null ? String(top.track.id) : null;
    }
    _infoShows(id) { const slot = this.app.rightSlot; return Boolean(id) && Boolean(slot?.reads ? slot.reads('details') : slot?.shows('details')) && this._infoTrackId() === id; }

    /** Wire the bar: the cover, and the menu on the cover and the names. */
    mount(host) {
        const cover = host?.querySelector('[data-player-cover]');
        this.cover = cover || null;
        if (!host) return;
        cover?.addEventListener('click', () => { this.idle = this.coverPressed(); });
        for (const type of ['pointerenter', 'focus']) cover?.addEventListener(type, () => this.syncHint());
        const area = host.querySelector('.local-player-track');
        area?.addEventListener('contextmenu', (e) => {
            if (!this._playingId()) return;
            e.preventDefault();
            this.openMenu(e.clientX || 0, e.clientY || 0);
        });
        // The bar's ⋯ on the Mac opens the same menu (a phone's is in Now playing, now-playing.js).
        const more = host.querySelector('[data-player-action="menu"]');
        if (more && !this.doc?.documentElement?.classList.contains('is-phone')) more.addEventListener('click', () => { const r = more.getBoundingClientRect(); this.openMenu(r.right, r.top - 16, { above: true }); });
        if (area && !this.doc?.documentElement?.classList.contains('is-phone')) {
            area.querySelectorAll(DRAG_FROM).forEach((el) => el.setAttribute('draggable', 'true'));
            wireTrackDrag(area, { from: DRAG_FROM, idsFor: () => this._dragIds() });
        }
        // Touch has no right-click everywhere: a long-press on the same area.
        let press = null;
        const cancel = () => { if (press) clearTimeout(press.timer); press = null; };
        area?.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'touch') return;
            cancel();
            press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { const at = press; press = null; if (at && this._playingId()) { this._pressed = true; this.openMenu(at.x, at.y); } }, LONG_PRESS_MS) };
        });
        area?.addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) cancel(); });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) area?.addEventListener(type, cancel);
        // The click that ends a long-press belongs to the menu, not to the cover or a name.
        area?.addEventListener('click', (e) => { if (this._pressed) { this._pressed = false; e.preventDefault(); e.stopPropagation(); } }, true);
        this.syncHint();
    }

    /** The cover's hint says where it goes: Info, or the track's page where there is no slot. */
    syncHint() {
        if (!this.cover) return;
        const text = this._hasSlot() ? 'Info' : 'Track page';
        this.cover.setAttribute('data-hint', text);
        this.cover.setAttribute('aria-label', text);
    }

    openMenu(x, y, { above = false } = {}) {
        const id = this._playingId();
        if (id) this.app._openRowContextMenu?.({ trackIds: [id], x, y, source: 'Player', ...(above ? { above } : {}) });
    }

    /** `p`: what the cover does. False with nothing playing, so the key passes on. */
    press() {
        if (!this._playingId()) return false;
        this.idle = this.coverPressed();
        return true;
    }

    async coverPressed() {
        const id = this._playingId();
        const action = coverAction({ playing: Boolean(id), slot: this._hasSlot(), infoShowsPlaying: this._infoShows(id) });
        if (action === 'page') return this.app.navigate({ view: 'track', id });
        if (action === 'close') { this.following = false; this.app.rightSlot.collapse(); return undefined; }
        if (action === 'show') return this.show({ ask: true });
        return undefined;
    }

    /**
     * The playing track: the selection in the view that is up, and in Info, which then follows the
     * music. A table whose filter hides it keeps its selection. `ask` checks unsaved edits on the
     * track Info is leaving. `select` false (Info following the music) leaves the selection alone.
     */
    async show({ ask = false, select = true } = {}) {
        const track = this._playing(), panel = this.app.panel, app = this.app;
        if (!track || !panel) return;
        const id = String(track.id);
        const from = this._infoTrackId();
        if (ask && from && from !== id && !(await panel.canLeave(from, track.id))) return;
        if (select) app.rightSlot?.open?.('details', { raise: true });
        const atlas = app._atlasView;
        this._own = true;
        try {
            if (!select) {
                // On a graph the map stays where it is: Info offers Focus here, as a peek does.
                const node = `track:${id}`;
                const onFocusHere = atlas?._active && app._route?.focus !== node ? () => atlas.focusOn(node) : null;
                await panel.open(track, this.cover, { focus: false, onFocusHere });
                app._infoFocusedId = undefined;
            } else if (atlas?._active) await this._selectOnGraph(atlas, id);
            else if (this.focusRow() !== 'table' || this._infoTrackId() !== id) {
                // No table row took Info: it opens on the track, and the next selection takes it back.
                await panel.open(track, this.cover, { focus: false });
                app._infoFocusedId = undefined;
            }
        } finally { this._own = false; }
        // A phone's sheet that was away came in at its line with the track: the cover asked for Info itself.
        if (select && app.rightSlot?.phone) app.rightSlot.open('details', { raise: true });
        this.following = true;
    }

    /** On Collection's map a look at the track's node, the camera on it and Info open on it; on Discover's it becomes the selection. */
    async _selectOnGraph(atlas, id) {
        const node = `track:${id}`;
        // The cover follows the music again: the map's look moves with each next track until the map is touched.
        if (!atlas.discover) { this._expect = id; atlas.withMusic = true; atlas.peekAt({ id: node }, { info: true, glide: true }); return; }
        if (this.app._route?.focus === node && atlas.focus?.id === node) { atlas.showInfo?.(); return; }
        // Info opens with the selection (wantPanel), as the track's own: the following stays.
        this._expect = id;
        atlas.wantPanel = true;
        await atlas.focusOn(node);
    }

    /** Off a graph: the playing track's row in the tracks table on screen is selected (as the map
     *  selects it), takes focus and is scrolled to ('table'), or a row that lists it elsewhere (a gig
     *  playlist) takes focus ('row'). False when nothing here lists it. */
    focusRow() {
        const id = this._playingId(), app = this.app;
        if (!id) return false;
        if (this.doc.querySelector('.library-table-wrapper') && app._vt?.focusRow) {
            const idx = (app._lastRenderedOrdered || []).findIndex((t) => String(t.id) === id);
            if (idx < 0) return false;
            // The table keeps keyboard focus on its selected row through redraws.
            app._selectedTrackIds = new Set([app._lastRenderedOrdered[idx].id]);
            app._vt.focusRow(idx);
            app._syncSelectionDom?.();
            app._selectionToSlot?.();
            return 'table';
        }
        const area = this.doc.getElementById('contentArea');
        const row = area && [...area.querySelectorAll('[data-track-id]')].find((el) => el.getAttribute('data-track-id') === id);
        if (!row) return false;
        row.scrollIntoView?.({ block: 'center' });
        row.focus?.({ preventScroll: true });
        return 'row';
    }

    /** Is the table's selection the one track `id`? */
    _tableSelects(id) {
        const ids = this.app._selectedTrackIds;
        return Boolean(ids && ids.size === 1 && String([...ids][0]) === id && this.doc.querySelector('.library-table-wrapper'));
    }

    /** The player changed: when another track started, Info follows it. */
    _played() {
        const from = this._last, to = this._playingId();
        this._last = to;
        if (!to || from === to) return;
        const panel = this.app.panel;
        const wanted = followWanted({
            following: this.following, infoShowing: Boolean(this.app.rightSlot?.shows('details')),
            focusInInfo: Boolean(panel?.host?.contains?.(this.doc.activeElement)), edits: Boolean(panel?.hasEdits?.(this._infoTrackId())),
        });
        if (!wanted) return;
        // A map whose look (Discover: selection) is the track that just played moves it, and Info with it.
        const map = this.app._atlasView?._active ? this.app._atlasView : null;
        if (map && from && (map.discover ? this.app._route?.focus : map.peek?.id) === `track:${from}`) { this._expect = to; return; }
        // A table whose selection is that track selects the new one's row (no step: a table's selection is none), and Info follows it.
        if (!this.app._atlasView?._active && from && this._tableSelects(from)) {
            this._expect = to;
            this._own = true;
            let moved;
            try { moved = this.focusRow() === 'table'; } finally { this._own = false; }
            if (moved) return;
        }
        this.idle = this.show({ select: false });
    }
}
