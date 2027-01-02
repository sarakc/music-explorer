// A gig's playlists in the order Sara gives them (docs/DECISIONS.md, U7): a playlist's row is dragged among its
// gig's, or moved one place with ⌥↑ and ⌥↓, in the Playlists list and the gig panel. Display order only, and the one
// order every place shows, as the gig's record holds it. The BPM playlist keeps its place. Not on a phone, where a
// held row opens its menu. The browser's own drag events, listened for once on the list.
import { escapeHtml as esc } from './html.js';
import { canEdit } from './capabilities.js';
import { PHONE } from './phone.js';
import { notSaved, undoToast } from './undo-toast.js';
import { listGigs } from './gigs.js';
import { movePlaylist, reorderIds } from './unified-playlists.js';

export const PLAYLIST_MIME = 'application/x-umm-playlist';

/** What a drag holds, kept here because its data can't be read before the drop: { gigId, laneId }. */
let held = null;

const may = (laneId) => canEdit() && !PHONE && Boolean(laneId) && laneId !== 'undefined';
/** For a playlist's whole block (its row, and its tracks where they show): what is moved. '' where nothing may be. */
export const orderAttrs = (gigId, laneId) => (may(laneId) ? ` data-order="${esc(laneId)}" data-order-gig="${esc(gigId)}"` : '');
/** For the row in it: what is taken hold of. */
export const handleAttrs = (laneId) => (may(laneId) ? ' draggable="true" data-order-handle' : '');

const idOf = (block) => block.dataset.order;
const blocksIn = (list) => [...list.children].filter((el) => el.dataset.order);
const MARKS = ['is-order-before', 'is-order-after'];
const clearLine = (root) => root.querySelectorAll(MARKS.map((c) => `.${c}`).join()).forEach((el) => el.classList.remove(...MARKS));

/** Put a list's playlists in the order `ids`, each in a place one of them had; whatever else is in the list stays. */
export function arrange(list, ids) {
    const byId = new Map(blocksIn(list).map((b) => [idOf(b), b]));
    const next = ids.map((id) => byId.get(id)).filter(Boolean);
    const want = [...list.children].map((el) => (el.dataset.order ? next.shift() || el : el));
    const active = list.ownerDocument.activeElement;
    want.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null); });
    // A moved element loses the focus it held.
    if (active && active !== list.ownerDocument.activeElement && list.contains(active)) active.focus({ preventScroll: true });
}

/** Where a drop at `y` over `block` puts `laneId`: { before: the block it lands before, or null for last, last }, or null where nothing would change. */
export function landing(block, laneId, y) {
    const blocks = blocksIn(block.parentElement), from = blocks.findIndex((b) => idOf(b) === laneId);
    const r = block.getBoundingClientRect(), at = blocks.indexOf(block) + (y > r.top + r.height / 2 ? 1 : 0);
    return from < 0 || at === from || at === from + 1 ? null : { before: blocks[at] || null, last: blocks.at(-1) };
}

export default class PlaylistOrder {
    /** `root()`: where the playlists are drawn now. `draw()`: draw them again from what is saved. */
    constructor({ app, root, draw }) {
        Object.assign(this, { app, root, draw, waiting: 0, round: 0, turn: Promise.resolve() });
    }

    get db() { return this.app.integrationManager?.database; }
    /** Is a move still being saved? What is drawn is ahead of the server until it is. */
    get busy() { return this.waiting > 0; }

    wire(root) {
        if (!canEdit() || PHONE) return;
        // Only over a playlist of the same gig, and only where the drop would move it.
        const target = (e) => {
            if (!held || ![...(e.dataTransfer?.types || [])].includes(PLAYLIST_MIME)) return null;
            const block = e.target.closest?.('[data-order]');
            return block && block.dataset.orderGig === held.gigId ? landing(block, held.laneId, e.clientY) : null;
        };
        root.addEventListener('dragstart', (e) => {
            held = null;
            const handle = e.target.closest?.('[data-order-handle]'), block = handle?.closest('[data-order]');
            if (!block || !e.dataTransfer) return;
            // A name being typed is selected, not carried.
            if (handle.querySelector('input')) { e.preventDefault(); return; }
            held = { gigId: block.dataset.orderGig, laneId: idOf(block) };
            // The name is a link, which would otherwise be what is carried.
            e.dataTransfer.clearData();
            e.dataTransfer.setData(PLAYLIST_MIME, JSON.stringify(held));
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setDragImage?.(handle, 12, 12);
        });
        root.addEventListener('dragover', (e) => {
            const at = target(e);
            clearLine(root);
            if (!at) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            (at.before || at.last).classList.add(at.before ? MARKS[0] : MARKS[1]);
        });
        root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) clearLine(root); });
        root.addEventListener('dragend', () => { held = null; clearLine(root); });
        root.addEventListener('drop', (e) => {
            const at = target(e), laneId = held?.laneId;
            clearLine(root);
            if (!at) return;
            e.preventDefault();
            held = null;
            this.move(e.target.closest('[data-order]').dataset.orderGig, laneId, at.before ? idOf(at.before) : null);
        });
        root.addEventListener('keydown', (e) => {
            if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
            const block = e.target.matches?.('input') ? null : e.target.closest?.('[data-order-handle]')?.closest('[data-order]');
            if (!block) return;
            e.preventDefault();
            const blocks = blocksIn(block.parentElement), at = blocks.indexOf(block), to = at + (e.key === 'ArrowUp' ? -1 : 1);
            if (!blocks[to]) return;
            const before = to < at ? blocks[to] : blocks[to + 1];
            this.move(block.dataset.orderGig, idOf(block), before ? idOf(before) : null, { focus: true });
        });
    }

    _block(laneId) { return [...(this.root()?.querySelectorAll('[data-order]') || [])].find((b) => idOf(b) === laneId) || null; }

    /**
     * Put a playlist before `beforeId` (last when null). The row moves at once and the save follows, in turn with any
     * before it; one that fails puts the rows back, drops those waiting behind it, and can be tried again.
     */
    move(gigId, laneId, beforeId, { focus = false } = {}) {
        const block = this._block(laneId), list = block?.parentElement;
        if (!block) return Promise.resolve(null);
        const shown = blocksIn(list).map(idOf), round = this.round;
        const name = block.querySelector('.pl-name, .gp-lane-name')?.textContent || 'playlist';
        arrange(list, reorderIds(shown, [laneId], beforeId));
        this.waiting += 1;
        const run = async () => {
            let out = null, error = null;
            try { if (round === this.round) out = await movePlaylist(this.db, gigId, laneId, beforeId, { holds: shown }); } catch (e) { error = e; }
            this.waiting -= 1;
            if (out?.undo) {
                undoToast(`Moved ${name}`, out.undo, { redo: out.redo, onUndone: () => (this.app._route?.view === 'gigs' ? this.app._playlistsView?.refresh() : undefined) });
            }
            if (error) {
                this.round += 1;
                if (list.isConnected) arrange(list, shown);
                notSaved((...note) => this.app.showNotification?.(...note), error, () => this.move(gigId, laneId, beforeId, { focus }));
                // Someone else's change shows; with no server there is nothing newer, so what is drawn stays.
                if (!await listGigs(this.db).catch(() => null)) return null;
            }
            if (this.busy) return out;
            await this.draw();
            const doc = this.root()?.ownerDocument;
            if (focus && (!doc.activeElement || doc.activeElement === doc.body)) this._block(laneId)?.querySelector('.pl-name, .gp-lane-name')?.focus({ preventScroll: true });
            return out;
        };
        return (this.turn = this.turn.then(run, run));
    }
}
