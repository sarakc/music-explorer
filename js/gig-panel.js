// Collection's current gig, independent of the last page visited. The follow
// view shows an entity's appearances without changing the working preference.
import { wireMenuKeys } from './menu-keys.js';
import { listGigs, onGigsChanged } from './gigs.js';
import { readWorkingGig, writeWorkingGig, onWorkingGig, validateWorkingGig } from './current-gig.js';
import { dayText } from './dates.js';
import { writeGigTarget, copyFilterResultsToGig } from './track-actions.js';
import { carriesTracks, readTrackDrop, TRACKS_MIME } from './track-drag.js';
import { clearLine, onLowerHalf, showLine, stepOf, Steps, trackLanding } from './track-order.js';
import PlaylistOrder, { orderAttrs, handleAttrs } from './playlist-order.js';
import { laneDrop, laneMembership, membershipLabel, membershipMarkHtml } from './gig-membership.js';
import { followModel } from './gig-follow.js';
import { notSaved, undoToast } from './undo-toast.js';
import { isLocalPlayable } from './player.js';
import { mountLeftOut } from './gig-copy.js';
import { askPlaylistName } from './playlists-workspace.js';
import { newRowHtml, playlistMenuOf, rowMoreHtml, wirePlaylistRows } from './playlist-row-menu.js';
import { infoPress } from './title-press.js';
import { supports } from './capabilities.js';
import {
    choosePlaylistTarget, editPlaylistSelection, movedText, playlistBulkActionsHtml, playlistRowActions,
    transferPlaylistSelection, wirePlaylistBulkActions,
} from './playlist-bulk.js';
import {
    pickerGroups, findLane, firstTargetLane, laneTrackIds, isStandalone,
    addLaneToGig, addToLane, removeFromLane, reorderLane, dropBetweenLanes, localDay, playlistTargets,
} from './unified-playlists.js';
import { escapeHtml as esc } from './html.js';
import { soundStatusMarkerHtml } from './sound-check-status.js';
import { suggestionsFor, pickSuggestions, filterKeep, panelRowsHtml, toggleWhy, headHtml, isFolded, setFolded, whyNot, PANEL_ROWS, LOADING, EMPTY, NONE, NONE_IN_FILTER } from './suggested-tracks.js';

const STORAGE_KEY = 'umm.gigPanel';
const RETRY_MS = 2000;
const clock = (secs) => { const s = Math.round(Number(secs) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
const minutes = (secs) => { const m = Math.round(secs / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

export function readPanelState(storage = globalThis.localStorage) {
    try {
        const s = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
        // `follow` starts on when nothing is stored; a stored state without it (a gig already chosen) is off.
        if (!s || typeof s !== 'object') return { gigId: null, targetLaneId: null, follow: true };
        return { gigId: s.gigId || null, targetLaneId: s.targetLaneId || null, follow: s.follow === true };
    } catch (_) { return { gigId: null, targetLaneId: null, follow: true }; }
}

/** Which gig the panel shows and which playlist is the target. The derived BPM playlist is never the target. */
export function panelModel(records, state) {
    const gig = records?.find(r => !r.standalone && String(r.id) === state?.gigId);
    const laneId = state?.targetLaneId;
    if (!gig) return { gig: null, targetLaneId: null };
    const lane = findLane(gig, laneId);
    return { gig, targetLaneId: lane && !lane.isBpmRoll ? String(lane.id) : String(firstTargetLane(gig)?.id ?? '') || null };
}

/**
 * The picker's options, grouped, the chosen gig selected. On an entity page
 * (`page`) the entity is the first entry, above the groups, and is the selected
 * one while the panel follows the page.
 */
export function pickerOptionsHtml(records, gigId, today = localDay(), { page = null, following = false } = {}) {
    const button = (id, label, active, attr = '') => `<button type="button" data-gp-choice="${esc(id)}" aria-pressed="${active}" ${attr}>${label}</button>`;
    const first = page ? button('', esc(page.name), following, 'data-gp-page') : '';
    return first + button('', 'No gig', !following && !gigId)
        + pickerGroups(records.filter(r => !r.standalone), today).map(group =>
            `<div class="gp-group">${esc(group.label)}</div>` + group.items.map(r => button(r.id,
                esc(r.name) + (r.gigDate ? `<span class="gp-date"> · ${esc(dayText(r.gigDate) || r.gigDate)}</span>` : ''),
                !following && String(r.id) === String(gigId))).join('')).join('');
}

/** One press: a playlist and the tracks it was for. */
const saveKey = (laneId, ids) => `${laneId}|${ids.join()}`;

export default class GigPanel {
    constructor({ app, slot, storage = globalThis.localStorage, suggestions = suggestionsFor }) {
        this.app = app; this.slot = slot; this.storage = storage; this.suggestions = suggestions;
        this.state = readPanelState(storage);
        const current = readWorkingGig(storage);
        if (current !== this.state.gigId) this.state = { ...this.state, gigId: current, targetLaneId: null };
        this.offWorking = onWorkingGig(id => {
            if (id === this.state.gigId || id !== readWorkingGig(storage)) return;
            this._setWorking(id);
            if (this.pane) this.load();
        });
        this.records = [];
        this.expanded = new Set();
        this.byId = new Map();
        this.selection = { ids: [], focusedId: null };
        this.page = null;
        this.playlistSelections = new Map();
        this.steps = new Steps();
        // A read while a move is being saved would draw the order before it; the last move draws when it is done.
        this.order = new PlaylistOrder({ app, root: () => this.pane, draw: () => { clearTimeout(this._reload); return this.load(); } });
        this.offGigs = onGigsChanged(() => { if (this.pane) this._reloadSoon(); });
        this.offSlot = this.slot.onChange(() => this._loadSuggested());
    }

    get db() { return this.app.integrationManager?.database; }
    /** Open = the Gigs tab is what the expanded slot shows (only in Collection). */
    isOpen() { return this.slot.shows('gig'); }

    /** The page entry is showing: the panel lists where the page's entity is used and takes no edits. */
    get following() { return Boolean(this.state.follow && this.page); }

    /** The app says which entity the current page is about (null on any other page). */
    setPage(entity) {
        const key = (e) => (e ? `${e.type}\n${e.name}\n${e.artist || ''}` : '');
        if (key(entity) === key(this.page)) return;
        const was = this.following;
        this.page = entity || null;
        if (!this.pane || !this._loaded) return;
        // On a gig only the picker's first entry changes; the building panel is left as it is.
        if (!was && !this.following && this.gig) {
            const picker = this.pane.querySelector('.gp-heading .pl-menu');
            if (picker) picker.innerHTML = pickerOptionsHtml(this.records, this.gig?.id, undefined, { page: this.page });
            return;
        }
        this.render();
    }

    _save() { try { this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.state)); } catch (_) { /* a preference only */ } }

    _pane() {
        if (this.pane) return this.pane;
        this.pane = this.slot.paneFor('gig', { className: 'gig-panel' });
        this.pane.setAttribute('aria-label', 'Gigs');
        this._wire(this.pane);
        return this.pane;
    }

    /** `g`: show the panel, or collapse it when it is what shows, as `i` does Info. Only where the slot has it. */
    toggle({ trigger = null, focus = true } = {}) {
        if (!this.slot.has('gig')) return false;
        if (this.slot.shows('gig')) { this.slot.collapse(); return true; }
        this.open({ trigger, focus });
        return true;
    }

    async open({ trigger = null, focus = true } = {}) {
        this._pane();
        this.slot.open('gig', { trigger });
        await this.load();
        if (focus) this.pane.querySelector('.gp-picker, .gp-start button')?.focus({ preventScroll: true });
    }

    /** The current gig's card: the panel on that gig, not on the page it may be following. */
    showWorking({ trigger = null } = {}) {
        this.state = { ...this.state, follow: false };
        this._save();
        return this.open({ trigger });
    }

    /** The Go list: Show gig panel, from anywhere (it opens on Collection). */
    async show() {
        if (this.slot.section !== 'collection') await this.app.navigate({ view: 'collection' });
        return this.open();
    }

    commands() { return [{ label: 'Show gig panel', source: 'Gig', run: () => this.show() }]; }

    _reloadSoon() { clearTimeout(this._reload); this._reload = setTimeout(() => { if (!this.order.busy) this.load(); }, 120); }

    /** The gigs could not be read (a busy server): what is shown stays, and they are asked for again, less and less often, until they are. */
    _retryLoad() {
        clearTimeout(this._reload);
        this._failed = (this._failed || 0) + 1;
        this._reload = setTimeout(() => this.load(), Math.min(RETRY_MS * 2 ** (this._failed - 1), 30_000));
        this._reload.unref?.();
    }

    async load() {
        this._pane();
        const token = this.loading = {};
        const [records, all, merged] = await Promise.all([listGigs(this.db).catch(() => null), this.app._unfilteredTracksById?.().catch(() => null), this.app._allTracks?.().catch(() => null), this.app._ensureSoundCheckData?.().catch(() => null)]);
        if (token !== this.loading) return;
        if (!records) { this._retryLoad(); return; }
        this._failed = 0;
        validateWorkingGig(records, this.storage);
        if (token !== this.loading) return;
        this.duplicates = new Map();
        for (const track of merged || []) for (const id of track._duplicateIds || []) this.duplicates.set(String(id), String(track.id));
        this.records = records;
        this.byId = new Map([...(all || new Map())].map(([id, t]) => [String(id), t]));
        for (const t of this.app._tracksCache || []) if (!this.byId.has(String(t.id))) this.byId.set(String(t.id), t);
        const model = panelModel(records, this.state);
        this.gig = model.gig;
        this.membershipGig = this.gig && { ...this.gig, playlists: this.gig.playlists.map(lane => ({ ...lane,
            trackIds: [...new Set((lane.trackIds || []).map(id => this._canonical(id)))],
        })) };
        if (model.gig && (String(model.gig.id) !== String(this.state.gigId) || model.targetLaneId !== this.state.targetLaneId)) {
            this.state = { ...this.state, gigId: String(model.gig.id), targetLaneId: model.targetLaneId };
            this._save();
        }
        this._loaded = true;
        this.render();
        this.onDestinations?.();
    }

    _track(id) { return this.byId.get(String(id)) || { id: String(id), title: 'Missing track', artist: '' }; }

    _playlistSelection(playlist, trackIds = []) {
        const key = `${this.gig.id}:${playlist.id}`;
        const state = this.playlistSelections.get(key) || { ids: new Set(), last: null };
        const valid = new Set(trackIds.map(String));
        state.ids = new Set([...state.ids].filter((id) => valid.has(String(id))).map(String));
        if (state.last != null && (state.last < 0 || state.last >= trackIds.length)) state.last = null;
        this.playlistSelections.set(key, state);
        return state;
    }

    render() {
        const pane = this._pane();
        const following = this.following;
        const gig = following ? null : this.gig;
        // The slot's tab and strip mark are named after what the panel shows: the page it follows, else its gig.
        this.slot.setName?.('gig', following ? this.page.name : gig?.name || 'Choose gig');
        const title = following ? this.page.name : gig?.name || 'Choose gig';
        // A gig's name opens its page; ⌄ beside it picks another. With no gig of its own the name is the picker.
        const head = `<div class="gp-head">${gig ? `<a class="gp-name" href="#/gigs/${encodeURIComponent(gig.id)}" title="Open ${esc(title)}">${esc(title)}</a>` : ''}<details class="pl-more gp-heading"><summary class="gp-picker"${gig ? ' aria-label="Choose another gig" title="Choose another gig">' : `>${esc(title)} `}⌄</summary>
            <div class="pl-menu">${pickerOptionsHtml(this.records, gig?.id, undefined, { page: this.page, following })}</div></details>
            ${gig ? `${rowMoreHtml(gig.name || 'Untitled')}` : ''}</div>
            ${gig?.gigDate ? `<span class="gp-date">${esc(dayText(gig.gigDate) || gig.gigDate)}</span>` : ''}`;
        if (!gig) {
            const choices = pickerOptionsHtml(this.records, null, undefined, { page: this.page });
            const fresh = `<ul class="pl-tree gp-new">${newRowHtml('gig')}</ul>`;
            pane.innerHTML = `${following ? head + this._followHtml() + fresh : `<div class="gp-start">${choices}${fresh}</div>`}<div class="gp-foot" hidden></div>`;
            this.refreshFoot();
            return;
        }
        const lanes = (gig.playlists || []).map((lane) => {
            const id = String(lane.id);
            const ids = laneTrackIds(gig, lane);
            const tracks = ids.map((t) => this._track(t));
            const secs = tracks.reduce((s, t) => s + (Number(t.duration) || 0), 0);
            const derived = Boolean(lane.isBpmRoll);
            const target = id === this.state.targetLaneId;
            const open = this.expanded.has(id);
            const ordered = derived ? [...tracks].sort((a, b) => (Number(a.bpm) || Infinity) - (Number(b.bpm) || Infinity)) : tracks;
            const selected = derived ? null : this._playlistSelection(lane, ids);
            const rows = open ? `<ol class="gp-tracks">${ordered.map((t, index) => `<li class="gp-track${selected?.ids.has(String(t.id)) ? ' row-selected' : ''}" data-track-id="${esc(t.id)}" data-track-idx="${index}"${derived ? '' : ` draggable="true" tabindex="0" aria-selected="${selected?.ids.has(String(t.id)) ? 'true' : 'false'}"`}>
                <span class="gp-t-title">${this._mark(t)}${esc(t.title || 'Untitled')}</span><span class="gp-t-artist">${esc(t.artist || '')}</span><span class="gp-t-num">${t.bpm ? Math.round(Number(t.bpm)) : ''}</span><span class="gp-t-num">${esc(t.tonality || t.key || '')}</span><span class="gp-t-num">${clock(t.duration)}</span>${derived ? '' : `<button type="button" class="gp-x" data-gp-remove="${esc(t.id)}" aria-label="Remove ${esc(t.title || 'track')}">×</button>`}<button type="button" class="row-menu-btn" data-row-menu aria-label="More">⋯</button></li>`).join('') || '<li class="gp-none">Empty</li>'}</ol>` : '';
            const selectedCount = selected?.ids.size || 0;
            const bulk = open && !derived ? `<div class="selection-bar gp-playlist-selection" data-gp-playlist-selection${selectedCount ? '' : ' hidden'}><span class="selection-count" data-gp-selection-count role="status">${selectedCount} selected</span><div class="selection-bar-actions">${playlistBulkActionsHtml({ allowTransfer: this._canTransfer(id) })}<button type="button" class="selection-clear-btn" data-gp-selection-clear>Clear</button></div></div>` : '';
            return `<section class="gp-lane${target ? ' is-target' : ''}${derived ? ' is-derived' : ''}" data-lane="${esc(id)}"${derived ? '' : ` data-gp-drop${orderAttrs(gig.id, lane.id)}`}>
                <div class="gp-lane-head"${derived ? '' : handleAttrs(lane.id)}><button type="button" class="gp-caret" data-gp-expand="${esc(id)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} tracks">›</button><button type="button" class="gp-lane-name" ${derived ? 'disabled' : `data-gp-target="${esc(id)}" aria-pressed="${target}"`} title="${derived ? 'Derived from the other playlists' : target ? 'Target' : 'Make this the target'}">${esc(lane.name)}</button>${derived ? '<span class="pl-derived">derived</span>' : ''}<span class="gp-lane-meta">${ids.length}${secs ? ` · ${minutes(secs)}` : ''}</span><span class="gp-mark-slot"></span>${derived ? '' : rowMoreHtml(lane.name, 'playlist')}</div>
                ${bulk}
                ${rows}${target ? '<div class="gp-suggested" data-gp-suggested hidden></div>' : ''}
            </section>`;
        }).join('');
        // The row the keyboard is on keeps it in the new drawing, wherever its track is now.
        const at = pane.ownerDocument.activeElement?.closest?.('.gp-track[tabindex]'), on = at && pane.contains(at) ? [at.closest('[data-lane]').dataset.lane, at.dataset.trackId] : null;
        pane.innerHTML = `${head}<div data-left-out></div><div class="gp-picked" hidden></div><div class="gp-lanes">${lanes || '<p class="gp-empty">No playlists in this gig yet.</p>'}</div><ul class="pl-tree gp-new">${newRowHtml('playlist', { gig })}${newRowHtml('gig')}</ul><div class="gp-foot" hidden></div>`;
        mountLeftOut(pane.querySelector('[data-left-out]'), gig.id);
        this._paintPicked();
        this._wireBulkSections();
        if (on) this._trackRow(...on)?.focus({ preventScroll: true });
        this.refreshFoot();
        this._loadSuggested();
    }

    _trackRow(laneId, id) {
        const lane = [...this.pane.querySelectorAll('.gp-lane[data-lane]')].find((el) => el.dataset.lane === String(laneId));
        return [...(lane?.querySelectorAll('.gp-track[tabindex]') || [])].find((row) => row.dataset.trackId === String(id)) || null;
    }

    // ── Suggested ──

    /** The playlist Suggested is for: the target, while the panel is building a gig. */
    _suggestedLane() {
        if (this.following || !this.gig) return null;
        const lane = findLane(this.gig, this.state.targetLaneId);
        return lane && !lane.isBpmRoll ? lane : null;
    }

    /** Asks for the target as it stands, once, and only while the panel is open and the section unfolded. */
    async _loadSuggested() {
        const lane = this._suggestedLane();
        const members = lane ? laneTrackIds(this.gig, lane) : [];
        const key = lane ? `${this.gig.id}:${lane.id}` : null, asked = `${key}|${members.join()}`;
        if (this._sugKey !== key) { this._sugKey = key; this._sug = this._sugAsked = null; }
        if (!members.length || !this.isOpen() || isFolded('panel', this.storage)) return;
        if (this._sugAsked === asked) return;
        this._sugAsked = asked;
        let ranked = null, why = '';
        try { ranked = await this.suggestions(members, []); } catch (error) { why = whyNot(error); }
        if (this._sugAsked !== asked) return;
        if (!ranked) this._sugAsked = null; // asked again at the next draw
        this._sug = { ranked, why };
        this._paintSuggested();
    }

    /** Draw Suggested from the last answer, narrowed by the filter in Collection, less what the target now
     *  holds. With no rows it says why, in the page's words. */
    _paintSuggested() {
        const host = this.pane?.querySelector('[data-gp-suggested]');
        if (!host) return;
        const lane = this._suggestedLane();
        host.hidden = !lane;
        this._sugShown = [];
        if (!lane) { host.innerHTML = ''; return; }
        const folded = isFolded('panel', this.storage), head = headHtml({ folded, cls: 'gp-sug-head' });
        if (folded) { host.innerHTML = head; return; }
        const say = (words) => { host.innerHTML = `${head}<p class="gp-empty" role="status">${words}</p>`; };
        const members = laneTrackIds(this.gig, lane), sug = this._sugKey === `${this.gig.id}:${lane.id}` ? this._sug : null;
        if (!members.length) return say(EMPTY);
        if (!sug?.ranked) return say(sug ? sug.why : LOADING);
        const keep = this.slot.section === 'collection'
            ? filterKeep(this.app.filterEngine, sug.ranked.map((r) => this.byId.get(String(r.id))).filter(Boolean)) : null;
        const { tracks, nearOf, whyOf, narrowed } = pickSuggestions(sug.ranked, this.byId, { members, rowOf: (id) => this._canonical(id), keep, limit: PANEL_ROWS });
        if (!tracks.length) return say(narrowed ? NONE_IN_FILTER : NONE);
        this._sugShown = tracks;
        this._sugWhy = whyOf;
        host.innerHTML = head + panelRowsHtml(tracks, { nearOf, whyOf, byId: this.byId, target: lane.name, mark: (t) => this._mark(t) });
    }

    /** A track's Sound Check mark, a link to it on the Sound Check tab; nothing when clean. */
    _mark(t) {
        return t ? soundStatusMarkerHtml(this.app._soundStatusFor?.(t), { trackId: t.id }) : '';
    }

    /** Following the page: the gigs and playlists that hold the entity's tracks. A name opens that gig with that playlist as target. */
    _followHtml() {
        const model = followModel(this.records, [...this.byId.values()], this.page);
        if (!model.length) return '<p class="gp-empty">Not in any gig</p>';
        const go = (g, p) => `data-gp-go="${esc(g.gigId)}" data-gp-go-playlist="${esc(p.laneId)}"`;
        const rows = (p) => `<ol class="gp-tracks">${p.tracks.map((t) => `<li class="gp-track" data-track-id="${esc(t.id)}"><span class="gp-t-title">${this._mark(t)}${esc(t.title || 'Untitled')}</span><span class="gp-t-artist">${esc(t.artist || '')}</span><span class="gp-t-num">${t.bpm ? Math.round(Number(t.bpm)) : ''}</span><span class="gp-t-num">${esc(t.tonality || t.key || '')}</span><span class="gp-t-num">${clock(t.duration)}</span></li>`).join('')}</ol>`;
        return `<div class="gp-lanes gp-follow">${model.map((g) => `<section class="gp-follow-gig">
                <button type="button" class="gp-follow-name" ${go(g, g.playlists[0])}>${esc(g.name)}</button>
                ${g.standalone ? rows(g.playlists[0]) : g.playlists.map((p) => `<section class="gp-lane"><div class="gp-lane-head"><button type="button" class="gp-lane-name" ${go(g, p)}>${esc(p.name)}</button></div>${rows(p)}</section>`).join('')}
            </section>`).join('')}</div>`;
    }

    _setWorking(gigId, targetLaneId = null) {
        if (!gigId) this.slot.closeGig();
        this.state = { gigId, targetLaneId, follow: false };
        this.gig = null;
        this.expanded.clear();
        this._save();
        this.onDestinations?.();
    }

    _chooseGig(gigId, targetLaneId = null) {
        if (this.records.some(r => r.standalone && String(r.id) === gigId)) {
            return this.app.navigate?.({ view: 'gigs', id: gigId });
        }
        this._setWorking(gigId || null, targetLaneId);
        writeWorkingGig(gigId || null, this.storage);
        return this.load();
    }

    destroy() {
        this.loading = null;
        clearTimeout(this._reload);
        this.offWorking();
        this.offGigs();
        this.offSlot();
        this.pane?.ownerDocument.removeEventListener('pointerdown', this.outside, true);
    }

    _wireBulkSections() {
        for (const section of this.pane.querySelectorAll('.gp-lane:not(.is-derived)[data-lane]')) {
            const playlist = findLane(this.gig, section.dataset.lane);
            const rows = [...section.querySelectorAll('.gp-track[data-track-id]')];
            const state = this._playlistSelection(playlist, rows.map((row) => row.dataset.trackId));
            const bar = section.querySelector('[data-gp-playlist-selection]');
            const sync = () => {
                for (const row of rows) {
                    const on = state.ids.has(String(row.dataset.trackId));
                    row.classList.toggle('row-selected', on); row.setAttribute('aria-selected', String(on));
                }
                const count = bar?.querySelector('[data-gp-selection-count]'); if (count) count.textContent = `${state.ids.size} selected`;
                if (state.ids.size) bar?.removeAttribute('hidden'); else bar?.setAttribute('hidden', '');
            };
            const select = (row, { shift = false, toggle = false } = {}) => {
                const index = rows.indexOf(row); if (index < 0) return;
                const id = String(row.dataset.trackId);
                if (shift && state.last != null) {
                    const [lo, hi] = index < state.last ? [index, state.last] : [state.last, index];
                    const add = !state.ids.has(id);
                    for (let i = lo; i <= hi; i += 1) { const at = String(rows[i].dataset.trackId); if (add) state.ids.add(at); else state.ids.delete(at); }
                } else if (toggle) {
                    if (state.ids.has(id)) state.ids.delete(id); else state.ids.add(id);
                    state.last = index;
                } else { state.ids = new Set([id]); state.last = index; }
                sync();
            };
            section.querySelector('[data-gp-selection-clear]')?.addEventListener('click', () => { state.ids.clear(); state.last = null; sync(); });
            section.querySelector('.gp-tracks')?.addEventListener('click', (event) => {
                const row = event.target.closest('.gp-track[data-track-id]'); if (!row) return;
                if (event.target.closest('button,a,input')) return;
                select(row, { shift: event.shiftKey, toggle: event.metaKey || event.ctrlKey });
            });
            section.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && state.ids.size) { event.preventDefault(); event.stopPropagation(); state.ids.clear(); state.last = null; sync(); return; }
                const row = event.target.closest('.gp-track[data-track-id]'); if (!row || event.target !== row) return;
                const index = rows.indexOf(row), step = stepOf(event);
                if (step) { event.preventDefault(); this._step(playlist, step, row.dataset.trackId, event.repeat); return; }
                if (event.key === ' ') { event.preventDefault(); select(row, { shift: event.shiftKey, toggle: true }); }
                else if (event.shiftKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
                    event.preventDefault(); const next = Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
                    select(rows[next], { shift: true }); rows[next]?.focus();
                }
            });
            wirePlaylistBulkActions(bar, {
                ids: () => [...state.ids],
                run: (action, ids) => this._bulkAction(playlist, action, ids),
                transfer: (move, ids) => this._bulkTransfer(playlist, move, ids),
            });
        }
    }

    /** What a right-click on a playlist's row is for: the whole selection when the row is in it, in the playlist's order; else the row alone. */
    _menuIds(playlist, id) {
        const all = playlist ? laneTrackIds(this.gig, playlist).map(String) : [], picked = playlist ? this._playlistSelection(playlist, all).ids : new Set();
        return picked.size > 1 && picked.has(String(id)) ? all.filter((x) => picked.has(x)) : [id];
    }

    /** Is there another playlist to copy or move this one's tracks to? */
    _canTransfer(laneId) { return playlistTargets(this.records).some((item) => String(item.gigId) !== String(this.gig.id) || String(item.laneId) !== String(laneId)); }

    _bulkSource(playlist) { return { gigId: String(this.gig.id), laneId: String(playlist.id), revision: Number(this.gig.revision || 0) }; }

    async _bulkAction(playlist, action, ids) {
        const key = `${this.gig.id}:${playlist.id}`;
        try {
            const out = await editPlaylistSelection(this.db, this._bulkSource(playlist), action, ids);
            if (out?.changed) undoToast(out.message, out.undo, { redo: out.redo, onUndone: () => this.load() });
        } catch (error) {
            if (error.code === 'ESTALE') this.playlistSelections.delete(key);
            this.app.showNotification?.(`Edit playlist failed: ${error.message}`, 'error');
        }
        await this.load();
    }

    /** ⌥↑ or ⌥↓ on a track's row: the track, or the selection it is in, one place up or down. */
    _step(playlist, step, id, held) {
        const gigId = String(this.gig.id), ids = this._menuIds(playlist, id);
        return this.steps.add(async () => {
            try {
                const out = await editPlaylistSelection(this.db, { gigId, laneId: String(playlist.id), revision: null }, step, ids);
                if (!out.changed) return;
                undoToast(out.message, out.undo, { redo: out.redo, onUndone: () => this.load() });
            } catch (error) { notSaved((...note) => this.app.showNotification?.(...note), error, () => this._step(playlist, step, id)); }
            await this.load();
            const row = this._trackRow(playlist.id, id), picked = this.playlistSelections.get(`${gigId}:${playlist.id}`);
            row?.scrollIntoView?.({ block: 'nearest' });
            // ⇧ stretches the selection from where the track is now.
            if (row && picked?.last != null) picked.last = Number(row.dataset.trackIdx);
        }, { held });
    }

    async _bulkTransfer(playlist, move, ids) {
        const source = this._bulkSource(playlist);
        // A copy is an add from here: the same picker, with New playlist… and the current gig first.
        if (!move) {
            if (await this.app._addToPlaylist?.(ids, { title: 'Copy to playlist', from: source })) await this.load();
            return;
        }
        const target = await choosePlaylistTarget(this.records, source, { move, dialog: workspaceDialog, working: readWorkingGig() });
        if (!target) return;
        const targetRecord = this.records.find((record) => String(record.id) === String(target.gigId));
        const key = `${this.gig.id}:${playlist.id}`;
        try {
            const out = await transferPlaylistSelection(this.db, source, { ...target, revision: Number(targetRecord?.revision || 0) }, ids, { move });
            if (out?.partial) this.app.showNotification?.(out.message, 'error');
            else if (out) undoToast(out.message, out.undo || null, { redo: out.redo, onUndone: () => this.load() });
        } catch (error) {
            if (error.code === 'ESTALE') this.playlistSelections.delete(key);
            this.app.showNotification?.(`${move ? 'Move' : 'Copy'} failed: ${error.message}`, 'error');
        }
        await this.load();
    }

    _canonical(id) { return this.duplicates?.get(String(id)) || String(id); }

    setSelection(ids = [], focusedId = null) {
        this.selection = { ids: [...ids].map(String), focusedId };
        this.saved = null;
        this._paintPicked();
        this.onDestinations?.();
    }

    setPicked(id) {
        if (this.picked === id) return;
        this.picked = id;
        this.saved = null;
        if (!this.selection.ids.length) { this._paintPicked(); this.onDestinations?.(); }
    }

    _pickedIds() {
        const ids = this.selection.ids.length ? this.selection.ids : this.picked == null ? [] : [this.picked];
        return this.addable(ids);
    }

    /** The tracks of `ids` a playlist can hold, each once: not a Rekordbox row that is no track of the collection. */
    addable(ids) { return [...new Set(ids.map(String).filter(id => !id.startsWith('rb:')).map(id => this._canonical(id)))]; }

    /** The current gig, and how its playlists stand to the selected tracks (working-strip.js); null without one. */
    destinations() {
        if (!this.gig || !this.membershipGig) return null;
        const ids = this._pickedIds();
        return {
            gig: this.gig, count: ids.length,
            title: ids.length === 1 ? this._track(ids[0]).title || 'Untitled' : `${ids.length} tracks`,
            lanes: laneMembership(this.membershipGig, ids).map((lane, i) => ({ ...lane, ...this._saveState(lane.laneId, ids), size: laneTrackIds(this.membershipGig, this.membershipGig.playlists[i]).length })),
        };
    }

    /** Is this playlist's + or ✓ being saved for these tracks, or was it just now? */
    _saveState(laneId, ids) { const key = saveKey(laneId, ids); return { saving: Boolean(this.saving?.has(key)), saved: this.saved === key }; }

    /**
     * A playlist's + or ✓ pressed: it shows that at once, and its new state once the server holds it. Presses are saved in
     * turn, each with the tracks picked at the time; a second one on the same playlist waits for the first to be seen.
     */
    press(laneId, { anywhere = false } = {}) {
        const ids = this._pickedIds(), key = saveKey(laneId, ids), saving = this.saving ||= new Set();
        if (!ids.length || saving.has(key)) return Promise.resolve(null);
        const show = () => { this._paintPicked(); this.onDestinations?.(); };
        saving.add(key); this.saved = null; show();
        const run = async () => {
            let out = null;
            try { out = await this.addSelection(laneId, { anywhere, ids }); await this.load(); return out; }
            finally { saving.delete(key); if (out && saveKey(laneId, this._pickedIds()) === key) this.saved = key; show(); }
        };
        return (this._turn = (this._turn || Promise.resolve()).then(run, run));
    }

    /** Where an edit went: the gig is named too while the panel isn't what shows it. */
    _where(lane) { return `${(this.following || !this.isOpen()) && this.gig?.name ? `${this.gig.name} › ` : ''}${lane?.name || 'playlist'}`; }

    _paintPicked() {
        if (!this.pane || !this.gig || this.following) return;
        const ids = this._pickedIds();
        const title = ids.length === 1 ? this._track(ids[0]).title || 'Untitled' : `${ids.length} tracks`;
        const line = this.pane.querySelector('.gp-picked');
        line.hidden = !ids.length;
        line.textContent = ids.length ? title : '';
        const memberships = laneMembership(this.membershipGig, ids);
        for (const section of this.pane.querySelectorAll('.gp-lane[data-lane]')) {
            const slot = section.querySelector('.gp-mark-slot');
            const member = memberships.find(m => m.laneId === section.dataset.lane);
            if (!ids.length || !member || member.isBpmRoll) { slot.innerHTML = ''; continue; }
            const { state, laneId } = member, { saving, saved } = this._saveState(laneId, ids);
            const held = slot.contains(this.pane.ownerDocument.activeElement);
            const label = membershipLabel(member, { count: ids.length, title });
            slot.innerHTML = `<button type="button" class="gp-mark${saving ? ' is-saving' : saved ? ' is-saved' : ''}"${saving ? ' aria-busy="true"' : ''} data-gp-add="${esc(laneId)}" aria-pressed="${state === 'some' ? 'mixed' : state === 'all'}" aria-label="${esc(label)}" title="${esc(label)}">${membershipMarkHtml(state, { saving })}</button>`;
            if (held) slot.firstElementChild.focus({ preventScroll: true });
        }
    }

    /** `anywhere`: from the strip, also while the panel follows a page. */
    addSelection(laneId, { anywhere = false, ids = this._pickedIds() } = {}) {
        const lane = findLane(this.gig, laneId);
        if (!ids.length || !lane || lane.isBpmRoll || (this.following && !anywhere)) return null;
        const present = new Set(lane.trackIds.map(id => this._canonical(id)));
        const missing = ids.filter(id => !present.has(id));
        if (missing.length) return this.add(laneId, missing, ids.length - missing.length);
        const selected = new Set(ids);
        const remove = lane.trackIds.filter(id => selected.has(this._canonical(id)));
        return this._edit(() => removeFromLane(this.db, this.gig.id, laneId, remove), `Removed from ${this._where(lane)}`);
    }

    /** The line under the playlists, shown while a filter is active. The app says which tracks match. */
    refreshFoot() {
        // The filter changed (or may have): Suggested narrows with it.
        this._paintSuggested();
        const foot = this.pane?.querySelector('.gp-foot');
        if (!foot) return;
        const tracks = this.app._filterResultTracks?.() || null;
        foot.hidden = !tracks?.length;
        foot.innerHTML = foot.hidden ? '' : `<button type="button" data-gp-filter-results>Add the ${tracks.length.toLocaleString()} filtered tracks…</button><button type="button" data-gp-filter-playlist>… to playlist…</button>`;
    }

    /** Copy the filtered tracks once, to a gig playlist or to a playlist. */
    async addFiltered(kind) {
        const matching = this.app._filterResultTracks?.() || [];
        if (!matching.length) return null;
        const tracks = this.app._sortLikeTable ? this.app._sortLikeTable(matching) : matching;
        try {
            if (kind === 'gig') return await copyFilterResultsToGig(this.app, tracks);
            const ids = tracks.map((t) => t.id);
            return await this.app._addToPlaylist?.(ids, { title: 'Add filter results to playlist', name: 'Filter results', note: `Copies all ${ids.length.toLocaleString()} matches once. Later filter changes won’t change the playlist.` });
        } catch (error) {
            this.app.showNotification?.(`Could not add the filtered tracks: ${error.message}`, 'error');
            return null;
        }
    }

    _wire(pane) {
        this.outside = event => {
            const details = pane.querySelector('.gp-heading[open]');
            if (details && !details.contains(event.target)) details.open = false;
        };
        pane.ownerDocument.addEventListener('pointerdown', this.outside, true);
        pane.addEventListener('toggle', e => {
            if (!e.target.matches('.gp-heading[open]')) return;
            const menu = e.target.querySelector('.pl-menu');
            if (!menu.dataset.wired) { wireMenuKeys(menu); menu.dataset.wired = '1'; }
            else menu.querySelector('button')?.focus();
        }, true);
        pane.addEventListener('keydown', e => {
            const details = e.target.closest('.gp-heading[open]');
            if (details && e.key === 'Escape') {
                e.stopPropagation();
                details.open = false;
                details.querySelector('summary').focus();
            }
        });
        pane.addEventListener('click', async (e) => {
            const choice = e.target.closest('[data-gp-choice]');
            if (choice) {
                const menu = choice.closest('details');
                if (menu) menu.open = false;
                if (choice.hasAttribute('data-gp-page')) {
                    this.state.follow = true;
                    this._save();
                    await this.load();
                } else await this._chooseGig(choice.dataset.gpChoice);
                pane.querySelector('.gp-picker')?.focus();
                return;
            }
            const t = e.target.closest('[data-gp-go],[data-gp-expand],[data-gp-target],[data-gp-remove],[data-gp-add],[data-gp-filter-results],[data-gp-filter-playlist]');
            if (!t) return;
            if (t.dataset.gpGo) return this._chooseGig(t.dataset.gpGo, t.dataset.gpGoPlaylist);
            if (t.dataset.gpAdd) return this.press(t.dataset.gpAdd);
            if (t.hasAttribute('data-gp-filter-results')) return this.addFiltered('gig');
            if (t.hasAttribute('data-gp-filter-playlist')) return this.addFiltered('playlist');
            if (t.dataset.gpExpand) { const id = t.dataset.gpExpand; if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id); return this.render(); }
            if (t.dataset.gpTarget) { this.state = { ...this.state, targetLaneId: t.dataset.gpTarget }; this._save(); return this.render(); }
            if (t.dataset.gpRemove) {
                const laneId = t.closest('[data-lane]').dataset.lane;
                const lane = findLane(this.gig, laneId);
                return this._edit(() => removeFromLane(this.db, this.gig.id, laneId, [t.dataset.gpRemove]), `Removed from ${lane?.name || 'playlist'}`);
            }
        });
        // A row's right-click: the track actions, and its playlist's, for every selected track when the row is one of them.
        pane.addEventListener('contextmenu', (e) => {
            const row = e.target.closest('.gp-track[data-track-id]');
            if (!row) return;
            e.preventDefault();
            // The follow view is read-only, and a derived (BPM) playlist is rebuilt, not edited.
            const laneId = row.closest('[data-lane]')?.dataset.lane;
            const editable = !this.following && laneId && !row.closest('.gp-lane')?.classList.contains('is-derived');
            const playlist = editable ? findLane(this.gig, laneId) : null, id = row.dataset.trackId;
            const ids = this._menuIds(playlist, id);
            const extra = playlist ? playlistRowActions({
                run: (action, picked) => this._bulkAction(playlist, action, picked),
                transfer: (move, picked) => this._bulkTransfer(playlist, move, picked), allowTransfer: this._canTransfer(laneId),
            }, ids, { copy: true }) : [];
            this.app._openRowContextMenu?.({ trackIds: ids, x: e.clientX, y: e.clientY, source: this.gig?.name || 'Gigs', extra });
        });
        // The gig's and each playlist's own: the menus they have everywhere. BPM is made from the others and has none.
        const laneOf = (head) => findLane(this.gig, head.closest('[data-lane]')?.dataset.lane);
        wirePlaylistRows(pane, {
            rows: '.gp-head, .gp-lane-head', list: false,
            at: (head) => {
                if (this.following || !this.gig) return null;
                const lane = laneOf(head);
                return lane ? (lane.isBpmRoll ? null : playlistMenuOf(this.gig, lane)) : head.matches('.gp-head') ? playlistMenuOf(this.gig, null, { byId: this.byId, working: true }) : null;
            },
            run: (id, head) => (head.matches('[data-new-gig]') ? this._newGig() : head.matches('[data-new-playlist]') ? this._newPlaylist()
                : this.app._playlistAction?.(id, { gigId: this.gig.id, laneId: laneOf(head)?.id, field: head.querySelector('.gp-lane-name, .gp-name') })),
        });
        this.order.wire(pane);
        pane.addEventListener('dblclick', (e) => {
            const row = e.target.closest('.gp-track');
            if (!row || this.following || e.target.closest('a,button,input')) return;
            const lane = findLane(this.gig, row.closest('[data-lane]').dataset.lane);
            const tracks = [...row.parentElement.querySelectorAll('.gp-track')].map((li) => this._track(li.dataset.trackId));
            const playable = tracks.filter(isLocalPlayable);
            const track = this._track(row.dataset.trackId);
            this.app.playLocalTrack?.(isLocalPlayable(track) ? track : playable[0], playable, { key: `playlist:u:${this.gig.id}:${lane?.id}`, kind: 'playlist', label: lane?.name || this.gig.name, route: { view: 'gigs', id: String(this.gig.id), ...(lane && !isStandalone(this.gig) ? { lane: String(lane.id) } : {}) } });
        });
        // Suggested: its word folds it, + adds to the target, a double-click plays, a row drags
        // like any track row (from no playlist), and right-click opens the track's menu.
        pane.addEventListener('click', (e) => {
            if (e.target.closest('[data-sug-fold]')) { setFolded('panel', !isFolded('panel', this.storage), this.storage); this._paintSuggested(); this._loadSuggested(); pane.querySelector('[data-sug-fold]')?.focus({ preventScroll: true }); return; }
            const why = e.target.closest('[data-sug-why]');
            if (why) { toggleWhy(why.closest('.gp-sug-row'), this._sugWhy?.get(why.dataset.sugWhy), this.byId); return; }
            const add = e.target.closest('[data-sug-add]');
            if (add && this.state.targetLaneId) { add.disabled = true; this.add(this.state.targetLaneId, [add.dataset.sugAdd]); }
        });
        // A plain click on a row that can't be selected (Suggested's, BPM's) shows its track in Info.
        // A playlist's own row is only selected, or Info would take the panel's place while picking.
        pane.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.target.closest('a, button, input')) return;
            const row = e.target.closest('.gp-track[data-track-id]:not([aria-selected]), .gp-sug-row[data-track-id]');
            if (row) infoPress(e, { showing: this.slot.shows('details'), plays: supports('playback'), open: () => this.app._showTrackInfo?.(row.dataset.trackId) });
        });
        pane.addEventListener('dblclick', (e) => {
            const row = e.target.closest('.gp-sug-row');
            if (!row || e.target.closest('a,button')) return;
            const shown = this._sugShown || [];
            const track = shown.find((t) => String(t.id) === row.dataset.trackId);
            const lane = this._suggestedLane();
            if (track) this.app.playLocalTrack?.(track, shown.filter(isLocalPlayable), { key: `suggested:u:${this.gig.id}:${lane?.id}`, kind: 'playlist', label: `Suggested · ${lane?.name || this.gig.name}`, route: { view: 'gigs', id: String(this.gig.id), ...(lane && !isStandalone(this.gig) ? { lane: String(lane.id) } : {}) } });
        });
        pane.addEventListener('contextmenu', (e) => {
            const row = e.target.closest('.gp-sug-row');
            if (!row) return;
            e.preventDefault();
            this.app._openRowContextMenu?.({ trackIds: [row.dataset.trackId], x: e.clientX, y: e.clientY, source: 'Suggested' });
        });
        pane.addEventListener('dragstart', (e) => {
            const row = e.target.closest?.('.gp-sug-row');
            if (!row || !e.dataTransfer) return;
            e.dataTransfer.setData(TRACKS_MIME, JSON.stringify({ ids: [row.dataset.trackId], source: null }));
            e.dataTransfer.setData('text/plain', row.dataset.trackId);
            e.dataTransfer.effectAllowed = 'copyMove';
        });
        // A track dragged from one of this gig's playlists: kept here because a
        // drag's data can't be read until the drop, and the indicator needs it.
        this._drag = null;
        const clearDrop = () => {
            clearLine(pane);
            pane.querySelectorAll('.is-drop').forEach((x) => { x.classList.remove('is-drop'); x.querySelector('[data-drop-hint]')?.removeAttribute('data-drop-hint'); });
        };
        // Within its own playlist: the row under the pointer, which half of it, and where that puts what is dragged.
        // Under the last row is still that row; anywhere else in the playlist is no place.
        const landing = (e, lane, ids) => {
            const row = e.target.closest?.('.gp-track') || e.target.closest?.('.gp-tracks')?.querySelector('.gp-track:last-child');
            if (!row) return null;
            const after = onLowerHalf(row, e.clientY), to = trackLanding(laneTrackIds(this.gig, findLane(this.gig, lane.dataset.lane)), ids, row.dataset.trackId, after);
            return to && { ...to, row, after };
        };
        pane.addEventListener('dragstart', (e) => {
            const row = e.target.closest('.gp-track[draggable="true"]');
            if (!row || !e.dataTransfer) return;
            const source = { gigId: String(this.gig.id), laneId: row.closest('[data-lane]').dataset.lane, panel: true };
            // A selected row takes the whole selection with it, as in every table, in the playlist's order.
            const picked = this.playlistSelections.get(`${this.gig.id}:${source.laneId}`)?.ids;
            const ids = picked?.has(row.dataset.trackId) ? [...row.parentElement.querySelectorAll('.gp-track')].map((r) => r.dataset.trackId).filter((id) => picked.has(id)) : [row.dataset.trackId];
            this._drag = { ...source, ids };
            e.dataTransfer.setData(TRACKS_MIME, JSON.stringify({ ids, source }));
            e.dataTransfer.effectAllowed = 'copyMove';
        });
        pane.addEventListener('dragend', () => { this._drag = null; clearDrop(); });
        const laneAt = (e) => e.target.closest?.('[data-gp-drop]');
        pane.addEventListener('dragover', (e) => {
            const lane = laneAt(e);
            if (!lane || !carriesTracks(e)) return;
            const own = this._drag && this.gig && String(this._drag.gigId) === String(this.gig.id)
                ? laneDrop(this.gig, { trackIds: this._drag.ids, fromLaneId: this._drag.laneId, toLaneId: lane.dataset.lane, move: e.shiftKey })
                : null;
            if (own?.action === 'reject') return;
            if (own?.action === 'reorder') {
                const at = landing(e, lane, this._drag.ids);
                clearDrop();
                if (!at) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                showLine(pane, at.row, at.after);
                return;
            }
            clearLine(pane);
            e.preventDefault();
            e.dataTransfer.dropEffect = own?.action === 'move' ? 'move' : 'copy';
            pane.querySelectorAll('.is-drop').forEach((x) => x !== lane && x.classList.remove('is-drop'));
            lane.classList.add('is-drop');
            const head = lane.querySelector('.gp-lane-head');
            if (own?.hint) head?.setAttribute('data-drop-hint', own.hint); else head?.removeAttribute('data-drop-hint');
        });
        pane.addEventListener('dragleave', (e) => { if (!pane.contains(e.relatedTarget)) clearDrop(); });
        pane.addEventListener('drop', (e) => {
            const lane = laneAt(e);
            clearDrop();
            const drop = readTrackDrop(e);
            if (!lane || !drop || !this.gig) return;
            e.preventDefault();
            this.onDrop(lane.dataset.lane, drop, { shift: e.shiftKey, at: landing(e, lane, drop.ids) });
        });
    }

    /**
     * A drop on a playlist: rows from Collection add; a track from this gig
     * follows `laneDrop`, the gig page's rule: another playlist copies (⇧
     * moves), its own playlist puts it `at` its landing, and the BPM playlist refuses.
     */
    onDrop(laneId, { ids, source }, { shift = false, at = null } = {}) {
        const gig = this.gig;
        if (!gig) return null;
        const fromThisGig = Boolean(source?.panel) && String(source.gigId) === String(gig.id);
        const drop = laneDrop(gig, { trackIds: ids, fromLaneId: fromThisGig ? source.laneId : null, toLaneId: laneId, move: shift });
        if (drop.action === 'reject') return null;
        if (drop.action === 'reorder') {
            return at ? this._edit(() => reorderLane(this.db, gig.id, laneId, ids, at.beforeId), movedText(ids)) : null;
        }
        if (fromThisGig) return this._edit(() => dropBetweenLanes(this.db, gig.id, { trackIds: ids, fromLaneId: source.laneId, toLaneId: laneId, move: shift }));
        return this.add(laneId, ids);
    }

    /** Is there a current gig with a playlist to add to? Read first if the panel hasn't been yet. */
    async canAdd() {
        if (!this._loaded) await this.load();
        return Boolean(this.gig && this.state.targetLaneId);
    }

    /** `⌘G`, and `⇧G` and Add to gig while the panel is open. */
    addToTarget(ids) {
        if (!this.state.targetLaneId || !this.gig) { this.app.showNotification?.('Choose a playlist in the gig panel first.', 'info'); return null; }
        return this.add(this.state.targetLaneId, ids);
    }

    /** `held`: how many more were picked that the playlist has already. */
    add(laneId, ids, held = 0) {
        const lane = findLane(this.gig, laneId);
        writeGigTarget(this.storage, { gigId: this.gig.id, laneIds: [String(laneId)] });
        return this._edit(async () => {
            const out = await addToLane(this.db, this.gig.id, laneId, ids);
            const where = this._where(lane);
            const head = out.added.length ? `Added ${out.added.length} to ${where}` : `Already in ${where}`;
            const skipped = out.skipped + held;
            return { ...out, message: skipped && out.added.length ? `${head} · ${skipped} already there` : head };
        });
    }

    async _edit(run, message = '') {
        try {
            const out = await run();
            // Playlists draws the counts and tracks that changed; it keeps its place.
            const redraw = () => (this.app._route?.view === 'gigs' ? this.app._playlistsView?.refresh() : undefined);
            undoToast(out?.message || message, out?.undo || null, { redo: out?.redo, onUndone: redraw });
            await redraw();
            return out;
        } catch (error) {
            notSaved((...note) => this.app.showNotification?.(...note), error, async () => { await this._edit(run, message); await this.load(); });
            await this.load();
            return null;
        }
    }

    async _newGig() {
        const gig = await this.app._gigView?.newGig();
        if (gig) await this._chooseGig(gig.id);
    }

    /** A playlist in the current gig. */
    async _newPlaylist() {
        const { id, name: gigName } = this.gig;
        const name = await askPlaylistName(gigName);
        if (name == null) return;
        await this._edit(() => addLaneToGig(this.db, id, name), 'Playlist created');
        await this.load();
    }
}
