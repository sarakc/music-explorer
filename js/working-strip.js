// The current gig beside what is being browsed (docs/DECISIONS.md, U5 to U7): its name and its
// playlists, each with a + that puts the selected tracks in, or a ✓ that takes them out, as in the gig
// panel. On the Mac it is a card of its own at the lower left, opposite Info, away while the
// gig panel shows the same; on a phone a line above the player that unfolds. It reads and edits through the gig
// panel (gig-panel.js), so there is one way to write, one Undo and one rule for BPM, which is
// counted here and never pressed. With no current gig there is no strip. In Discover its playlists mark
// the outside release in Info as a potential fit instead (gig-fits.js): nothing there is a track to add.
// Its name and its playlists have the menus they have in the Playlists list (playlist-row-menu.js). A playlist
// with nothing to add is `aria-disabled`: a disabled button takes no right-click. On the Mac, Info open folds the card to
// its name alone; a press unfolds it there until Info closes, and neither touches the fold she keeps.
import { ICONS } from './symbols.js';
import { canEdit } from './capabilities.js';
import { escapeHtml as esc } from './html.js';
import GigFits from './gig-fits.js';
import { carriesTracks, readTrackDrop } from './track-drag.js';
import { membershipLabel, membershipMarkHtml } from './gig-membership.js';
import { playlistMenuOf, rowMoreHtml, wirePlaylistRows } from './playlist-row-menu.js';
import { TAB_ICONS } from './right-slot.js';

const FOLD = 'umm.workingStrip';
// Every section with a track table (Favorites, Listen and the pages are Collection's). In Tools no track can be picked.
const SECTIONS = ['collection', 'gigs', 'discover'];
const CHEVRON = '<svg class="kind-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The head's ways into the gig: its page, the gig panel where the section has one (`panel`), and its menu. */
export function openHtml(gig, { panel = false } = {}) {
    const page = `<a class="ws-other" data-key="page" href="#/gigs/${encodeURIComponent(gig.id)}" aria-label="Open gig" title="Open gig">${ICONS.open}</a>`;
    return page + (panel ? `<button type="button" class="ws-other" data-key="panel" data-ws-panel aria-label="Open gig panel" title="Open gig panel">${TAB_ICONS.gig}</button>` : '') + rowMoreHtml(gig.name || 'Untitled', 'gig', 'ws-other');
}

/** The strip's inside. `at`: the gig panel's `destinations()`; `tools`: the head's symbols after +; `bare`: the head is its name alone. */
export function stripHtml(at, { folded = false, bare = false, tools = '' } = {}) {
    const { gig, lanes, title, count } = at;
    const lane = (l) => {
        const n = `<span class="ws-n">${l.size}</span>`;
        if (l.isBpmRoll) return `<span class="ws-lane is-bpm" title="Every track of the other playlists, once">${esc(l.name)}${n}</span>`;
        const label = count ? membershipLabel(l, { count, title }) : `${l.name}: select a track to add it`;
        const mark = count ? membershipMarkHtml(l.state, l) : '<span class="mb-mark"></span>'; // its place is kept, so no name moves
        return `<button type="button" class="ws-lane${l.saving ? ' is-saving' : l.saved ? ' is-saved' : ''}"${l.saving ? ' aria-busy="true"' : ''} data-hint="${count ? esc(label) : 'off'}" data-ws-lane="${esc(l.laneId)}" aria-pressed="${l.state === 'some' ? 'mixed' : l.state === 'all'}" aria-label="${esc(label)}"${count ? '' : ' aria-disabled="true"'}>${mark}<span class="ws-name">${esc(l.name)}</span>${n}</button>`;
    };
    const none = lanes.some((l) => !l.isBpmRoll) ? '' : '<span class="ws-none">No playlists yet</span>';
    const other = count ? `Add ${title} to another playlist…` : 'Select a track to add it';
    return `<div class="ws-head"><button type="button" class="ws-fold" data-ws-fold aria-expanded="${!folded}" title="Current gig" data-hint="off"><span class="ws-gig">${esc(gig.name || 'Untitled')}</span>${CHEVRON}</button>${bare ? '' : `
        <button type="button" class="ws-other" data-ws-other aria-label="${esc(other)}" title="${esc(other)}"${count ? '' : ' disabled'}>${ICONS.plus}</button>${tools}`}</div>
        ${folded ? '' : `<div class="ws-lanes" role="group" aria-label="${esc(gig.name || 'Current gig')}">${none}${lanes.map(lane).join('')}</div>`}`;
}

export default class WorkingStrip {
    constructor({ app, panel, slot, storage = globalThis.localStorage, doc = globalThis.document }) {
        Object.assign(this, { app, panel, slot, storage, doc });
        let saved = null;
        try { saved = storage?.getItem(FOLD); } catch (_) { /* a preference only */ }
        // Unfolded on the Mac, where there is room; a line on a phone, where the tracks come first.
        this.folded = saved == null ? slot.phone : saved === 'folded';
        this.besideInfo = this.unfolded = false; // `unfolded`: beside Info, by a press
        this.fits = app.gigFits = new GigFits({ app, panel, onChange: () => this.render() });
        this.offSlot = slot.onChange(() => this.render());
        panel.onDestinations = () => { this.fits.load(); this.render(); };
    }

    _ensure() {
        if (this.el) return this.el;
        const el = this.el = this.doc.createElement('section');
        el.className = 'working-strip';
        el.setAttribute('aria-label', 'Current gig');
        el.hidden = true;
        if (this.slot.phone) this.doc.getElementById('localPlayerHost').before(el);
        else (this.doc.querySelector('.app-container') || this.doc.body).append(el);
        el.addEventListener('click', (e) => {
            if (this.fits.press(e.target)) return;
            const t = e.target.closest('[data-ws-fold],[data-ws-lane],[data-ws-other],[data-ws-panel]');
            if (!t || t.disabled || t.getAttribute('aria-disabled') === 'true') return;
            if (t.hasAttribute('data-ws-fold')) this.toggle();
            else if (t.hasAttribute('data-ws-other')) this.app._addToPlaylist?.(this.panel._pickedIds());
            else if (t.hasAttribute('data-ws-panel')) this.panel.showWorking({ trigger: t });
            else this.press(t.dataset.wsLane);
        });
        const idOf = (row) => row.dataset.wsLane || row.dataset.fitLane || null;
        wirePlaylistRows(el, {
            rows: '.ws-head,[data-ws-lane],[data-fit-lane]', list: false, phone: this.slot.phone, sheets: this.app.sheets,
            at: (row) => {
                const { gig, byId } = this.panel, id = idOf(row), lane = id && gig?.playlists.find((p) => String(p.id) === id);
                return !gig || (id && !lane) ? null : playlistMenuOf(gig, lane || null, { byId, working: true });
            },
            run: (id, row) => this.app._playlistAction?.(id, { gigId: this.panel.gig?.id, laneId: idOf(row), field: idOf(row) ? row : row.querySelector('[data-ws-fold]') }),
        });
        // Rows dropped on a playlist are copied to it: the place they come from keeps them.
        const laneAt = (e) => e.target.closest?.('[data-ws-lane]');
        const clear = () => el.querySelector('.is-drop')?.classList.remove('is-drop');
        el.addEventListener('dragover', (e) => {
            clear();
            const lane = laneAt(e);
            if (!lane || !carriesTracks(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            lane.classList.add('is-drop');
        });
        el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) clear(); });
        el.addEventListener('drop', (e) => {
            clear();
            const lane = laneAt(e), drop = readTrackDrop(e);
            if (!lane || !drop) return;
            e.preventDefault();
            this.panel.add(lane.dataset.wsLane, this.panel.addable(drop.ids));
        });
        // What stands above the strip (a phone's sheets, the queue, a table's last rows) clears it.
        if (globalThis.ResizeObserver) new ResizeObserver(() => this._measure()).observe(el);
        return el;
    }

    _measure() { this.doc.documentElement.style.setProperty('--strip-h', `${this.el.hidden ? 0 : this.el.offsetHeight}px`); }

    fold(folded) {
        this.folded = folded;
        try { this.storage?.setItem(FOLD, folded ? 'folded' : 'open'); } catch (_) { /* a preference only */ }
        this.render();
    }

    /** Its name pressed: beside Info it unfolds until Info closes, else the fold is kept. */
    toggle() {
        if (!this.besideInfo) { this.fold(!this.folded); return; }
        this.unfolded = !this.unfolded;
        this.render();
    }

    /** Is the card beside an open Info? The queue only borrows Info's place, so what was unfolded there stays so. */
    _syncInfo() {
        this.besideInfo = !this.slot.phone && this.slot.shows('details');
        if (!this.besideInfo && !this.slot.madeWay) this.unfolded = false;
    }

    press(laneId) { return this.panel.press(laneId, { anywhere: true }); }

    render() {
        this._syncInfo();
        const at = canEdit() ? this.panel.destinations() : null;
        if (!at && !this.el) return;
        const el = this._ensure();
        const hidden = !at || !SECTIONS.includes(this.slot.section) || this.slot.shows('gig');
        const bare = this.besideInfo && !this.unfolded, folded = this.besideInfo ? bare : this.folded;
        const tools = hidden || bare ? '' : openHtml(at.gig, { panel: this.slot.has('gig') });
        const html = hidden ? '' : this.slot.section === 'discover' ? this.fits.html({ folded, tools }) : stripHtml(at, { folded, bare, tools });
        if (el.hidden !== hidden) el.hidden = hidden;
        if (html !== this._drawn) {
            const active = el.contains(this.doc.activeElement) ? this.doc.activeElement : null;
            const key = active?.dataset.wsLane || active?.dataset.key;
            const top = el.querySelector('.ws-lanes')?.scrollTop || 0;
            el.innerHTML = this._drawn = html;
            const lanes = el.querySelector('.ws-lanes');
            if (lanes) lanes.scrollTop = top;
            if (active) ((key && [...el.querySelectorAll('[data-ws-lane],[data-key]')].find((b) => (b.dataset.wsLane || b.dataset.key) === key)) || el.querySelector('[data-ws-fold]'))?.focus({ preventScroll: true });
        }
        this._measure();
    }
}
