// Queue panel — the non-modal list that opens above the dock from its queue
// button.
//
// The panel owns no queue state. It renders whatever the player publishes
// through `subscribe()` and sends every edit back through the player's public
// methods, so persistence, the 409 rebase and other tabs all stay in one place.
// `queuePanelSections()` and `queuePanelHtml()` are pure so tests can cover
// them without a DOM.

import { coverArtUrl, hasCoverArt } from './cover-art.js';
import { formatPlayerTime, PLAYER_ICONS, repeatButtonHtml, paintRepeat } from './player.js';
import { ACTION_ICONS } from './action-icons.js';
import * as Q from './play-queue.js';
import { escapeHtml as esc } from './html.js';
import { localRect, viewSize } from './phone.js';
import { isNarrowed, rowContext, rowInUse, clearAllChoice } from './queue-sources.js';
import { QueueSourceData } from './queue-source-data.js';
import { undoToast, undoSteps } from './undo-toast.js';

export const CONTEXT_PAGE = 50;

const count = (n) => Number(n || 0).toLocaleString('en');


// Other devices: a laptop and a phone.
const DEVICES = '<svg viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="2" y="2.5" width="11" height="8" rx="1"/><path d="M0.8 13h13.4"/><rect x="14.5" y="5.5" width="4.7" height="8.3" rx="1"/></svg>';
const HANDLE = '<svg viewBox="0 0 10 16" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg>';

/**
 * What the panel shows, in order. Rows carry a stable `key` so focus survives
 * a repaint. History is newest first.
 */
export function queuePanelSections(queue, { trackFor = () => null, contextLimit = CONTEXT_PAGE } = {}) {
    const row = (section, key, trackId, extra = {}) => ({ section, key, trackId, track: trackFor(trackId), ...extra });
    const current = queue.current;
    const upNext = queue.upNext.map((e, index) => row('up', `up:${e.entryId}`, e.trackId, { entryId: e.entryId, index }));
    const context = queue.context;
    const contextRows = Q.upcoming(queue, contextLimit).map((e) => row('ctx', `ctx:${e.position}`, e.trackId, { position: e.position }));
    const history = [...queue.history].reverse().map((e, i) => row('hist', `hist:${e.entryId}:${i}`, e.trackId));
    return {
        empty: !current && !upNext.length && !contextRows.length,
        now: current ? row('now', `now:${current.entryId}`, current.trackId) : null,
        upNext,
        context: context ? {
            label: context.label || 'list',
            route: context.route || null,
            rows: contextRows,
            remaining: Math.max(0, Q.upcomingCount(queue) - contextRows.length),
            repeats: queue.repeat === 'all',
        } : null,
        history,
        ended: Boolean(current) && !Q.hasNext(queue),
        // What the queue draws from: its heading names it under Up next ("Then from") or alone ("Next from").
        source: current || upNext.length || context ? {
            heading: upNext.length ? 'Then from' : 'Next from',
            label: context ? context.label || 'List' : 'None',
            count: context ? context.trackIds.length : 0,
            shuffle: Boolean(queue.shuffle && context),
        } : null,
        canClearAll: upNext.length > 0 || isNarrowed(context),
    };
}

/**
 * Selection after a click or key on an Up next row. `order` is the Up next
 * entry ids; `mode` is 'one' (click), 'toggle' (Cmd/Ctrl-click, Space) or
 * 'range' (Shift-click, Shift+arrow, from the anchor).
 */
export function selectRows({ order, selected, anchor, id, mode }) {
    if (mode === 'toggle') {
        const next = new Set(selected);
        if (next.has(id)) next.delete(id); else next.add(id);
        return { selected: next, anchor: id };
    }
    const from = order.indexOf(anchor);
    const to = order.indexOf(id);
    if (mode !== 'range' || from < 0) return { selected: new Set([id]), anchor: id };
    return { selected: new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)), anchor };
}

/**
 * Where a dragged block lands, as `moveEntries`' toIndex. `selected` is the
 * block's Up next indices, ascending; `over` is the row under the pointer and
 * `after` whether the pointer is on its lower half. -1 means a drop inside
 * the block, which does nothing.
 */
export function blockDropIndex(selected, over, after) {
    if (selected.includes(over)) return -1;
    const slot = over + (after ? 1 : 0);
    return slot - selected.filter((i) => i < slot).length;
}

function rowHtml(r, { focusKey, selected }) {
    const t = r.track || {};
    // Queue rows use their whole content as the selection target. Navigation
    // stays in the row menu so title/artist text cannot swallow Shift-click.
    const title = `<span class="queue-title">${esc(t.title || 'Unknown track')}</span>`;
    const artist = t.artist
        ? `<span class="queue-artist">${esc(t.artist)}</span>`
        : '<span class="queue-artist"></span>';
    const art = hasCoverArt(t)
        ? `<span class="queue-art" aria-hidden="true"><img src="${esc(coverArtUrl(t))}" alt="" loading="lazy"></span>`
        : '<span class="queue-art" aria-hidden="true"></span>';
    const handle = r.section === 'up' ? `<span class="queue-handle" data-queue-handle aria-hidden="true" title="Drag to reorder">${HANDLE}</span>` : '<span></span>';
    const isNow = r.section === 'now';
    const isSelected = Boolean(r.entryId && selected.has(r.entryId));
    const attrs = [
        'class="queue-row' + (isNow ? ' is-current' : '') + (isSelected ? ' is-selected' : '') + '"',
        `data-key="${esc(r.key)}"`,
        `data-section="${r.section}"`,
        `data-track-id="${esc(r.trackId)}"`,
        r.entryId ? `data-entry-id="${esc(r.entryId)}"` : '',
        r.index != null ? `data-index="${r.index}"` : '',
        r.position != null ? `data-position="${r.position}"` : '',
        `tabindex="${r.key === focusKey ? 0 : -1}"`,
        isNow ? 'aria-current="true"' : '',
    ].filter(Boolean).join(' ');
    const duration = Number(t.duration) > 0 ? formatPlayerTime(t.duration) : '';
    return `<li ${attrs}>${handle}${art}<span class="queue-copy">${isSelected ? '<span class="queue-sr">Selected, </span>' : ''}${title}${artist}</span>`
        + `<span class="queue-duration">${duration}</span>`
        + `<button type="button" class="queue-menu-btn" data-queue-menu aria-label="More for ${esc(t.title || 'track')}" aria-haspopup="menu" aria-expanded="false" tabindex="-1">⋯</button></li>`;
}

function bulkBarHtml(upNext, selected, focusKey) {
    const count = upNext.filter((r) => selected.has(r.entryId)).length;
    if (!count) return '';
    const focused = upNext.find((r) => r.key === focusKey);
    const canMove = Boolean(focused && !selected.has(focused.entryId));
    return `<div class="queue-bulk" role="toolbar" aria-label="Selected tracks">
        <button type="button" class="queue-text-btn" data-queue-action="bulk-top">Move to top</button>
        <button type="button" class="queue-text-btn" data-queue-action="bulk-move" title="Move before the focused track"${canMove ? '' : ' disabled'}>Move…</button>
        <button type="button" class="queue-text-btn" data-queue-action="bulk-remove">Remove (${count})</button>
        <button type="button" class="queue-text-btn" data-queue-action="bulk-clear">Clear selection</button>
    </div>`;
}

/** Now playing, which stays put above the rest while it scrolls. */
export function queueNowHtml(sections, { focusKey = '', selected = new Set() } = {}) {
    if (!sections.now) return '';
    return `<section class="queue-section" aria-labelledby="queueNowHead">
            <div class="queue-section-head"><span id="queueNowHead">Now playing</span></div>
            <ul class="queue-list">${rowHtml(sections.now, { focusKey, selected })}</ul>
            ${sections.ended ? '<div class="queue-end">End of queue</div>' : ''}
        </section>`;
}

/** The source's heading: Then from or Next from, its name as the menu's button, shuffle and its count. */
function sourceHeadHtml(source) {
    const meta = `${source.shuffle ? PLAYER_ICONS.shuffle : ''}${count(source.count)}`;
    return `<div class="queue-from-head">
            <span class="queue-from-pre" id="queueFromHead">${source.heading}</span>
            <button type="button" class="queue-from-pick" data-queue-action="source" aria-haspopup="menu" aria-expanded="false" aria-labelledby="queueFromHead queueFromName"><span class="queue-from-name" id="queueFromName">${esc(source.label)}</span><span class="queue-from-caret" aria-hidden="true"></span></button>
            ${source.count ? `<span class="queue-from-meta" title="${source.shuffle ? 'Shuffled, ' : ''}${count(source.count)} tracks">${meta}</span>` : ''}
        </div>`;
}

/**
 * The scrolling part: Up next, then the source with its rows on its own ground, then Recently
 * played. `focusKey` is the row that keeps tabindex 0; `selected` holds the selected Up next ids.
 */
export function queuePanelHtml(sections, { historyOpen = false, focusKey = '', selected = new Set() } = {}) {
    if (sections.empty && !sections.history.length) return '<div class="queue-empty">Queue is empty</div>';
    const rows = (list) => list.map((r) => rowHtml(r, { focusKey, selected })).join('');
    const parts = [];
    if (sections.upNext.length) {
        parts.push(`<section class="queue-section queue-up" aria-labelledby="queueUpHead">
            <div class="queue-section-head"><span id="queueUpHead">Up next</span><button type="button" class="queue-text-btn" data-queue-action="clear">Clear</button></div>
            ${bulkBarHtml(sections.upNext, selected, focusKey)}
            <ul class="queue-list" data-queue-list="up" aria-describedby="queueReorderHelp">${rows(sections.upNext)}</ul>
            <span id="queueReorderHelp" class="queue-sr">Space or Shift selects. Alt+Up and Alt+Down move.</span>
        </section>`);
    }
    if (sections.source) {
        const ctx = sections.context;
        parts.push(sourceHeadHtml(sections.source));
        parts.push(`<section class="queue-from" aria-labelledby="queueFromHead">
            <ul class="queue-list">${ctx ? rows(ctx.rows) : ''}</ul>
            ${ctx?.remaining ? `<div class="queue-more"><button type="button" class="queue-text-btn" data-queue-action="more">Show more</button></div>` : ''}
        </section>`);
    }
    if (sections.history.length) {
        parts.push(`<section class="queue-section queue-history">
            <button type="button" class="queue-disclosure" data-queue-action="history" aria-expanded="${historyOpen}">Recently played</button>
            ${historyOpen ? `<ul class="queue-list">${rows(sections.history)}</ul>` : ''}
        </section>`);
    }
    return parts.join('');
}

/**
 * A menu's markup. Items: [action, label] pairs, or { action, label, kind, count, checked } rows,
 * { head } (a small heading) and { sep: true }.
 */
export function menuHtml(items) {
    const radio = items.some((it) => it && !Array.isArray(it) && 'checked' in it);
    return items.map((it) => {
        if (Array.isArray(it)) it = { action: it[0], label: it[1] };
        if (it.head) return `<li role="presentation" class="queue-menu-head">${esc(it.head)}</li>`;
        if (it.sep) return '<li role="separator" class="queue-menu-sep"></li>';
        const role = radio ? `menuitemradio" aria-checked="${Boolean(it.checked)}` : 'menuitem';
        const tick = radio ? `<span class="queue-menu-tick" aria-hidden="true"></span>` : '';
        const kind = it.kind ? `<span class="queue-menu-kind">${esc(it.kind)}</span>` : '';
        const n = it.count != null ? `<span class="queue-menu-count">${count(it.count)}</span>` : '';
        return `<li role="none"><button type="button" role="${role}" data-menu-action="${esc(it.action)}" tabindex="-1"${it.checked ? ' class="is-on"' : ''}>${tick}<span class="queue-menu-name">${esc(it.label)}</span>${kind}${n}</button></li>`;
    }).join('');
}

/** The source menu's items: the rows with a line before Clear all's choices. */
export function sourceMenuItems(rows) {
    const at = rows.findIndex((r) => r.base);
    return rows.flatMap((r, i) => [
        ...(i === at && i > 0 ? [{ sep: true }] : []),
        { action: `src:${i}`, label: r.label, kind: r.kind, count: r.trackIds.length, checked: r.inUse },
    ]);
}

/**
 * The Devices menu: each other device by name, with the track it has up (`trackFor` names it),
 * the playing ones first as the server sends them.
 */
export function deviceMenuItems(devices, trackFor = () => null) {
    return devices.map((d, i) => {
        const track = trackFor(d.trackId);
        return { action: `dev:${i}`, label: d.name, kind: track?.title || '' };
    });
}

/** Menu items for a row, as [action, label]. */
export function rowMenuItems(section) {
    return [
        ['play-next', 'Play next'],
        ...(section === 'up' ? [['remove', 'Remove']] : []),
        ['open-track', 'Open track'],
        ['open-artist', 'Open artist'],
    ].filter(([action]) => !(section === 'now' && action === 'play-next'));
}

/** `q` toggles the panel everywhere; Shift+Q adds the current targets. */
export function queueKeyAction({ shiftKey = false, targets = 0, hasCurrent = false }) {
    if (shiftKey) return targets > 0 ? 'queue' : 'none';
    return hasCurrent ? 'toggle' : 'none';
}

export default class QueuePanel {
    /**
     * @param {Object} o
     * @param {HTMLElement} o.host   The dock host; the panel is appended to it.
     * @param {Object} o.player      LocalAudioPlayer.
     * @param {Object} o.app         For navigate() and _addToPlaylist().
     */
    constructor({ host, player, app }) {
        this.host = host;
        this.player = player;
        this.app = app;
        this.open = false;
        this.contextLimit = CONTEXT_PAGE;
        this.historyOpen = false;
        this.focusKey = '';
        this._contextId = null;
        this._drag = null;
        this.selected = new Set();
        this._anchor = null;

        this.el = document.createElement('aside');
        this.el.className = 'queue-panel';
        this.el.id = 'queuePanel';
        this.el.setAttribute('role', 'region');
        this.el.setAttribute('aria-label', 'Queue');
        this.el.hidden = true;
        this.el.innerHTML = `
            <header class="queue-panel-head">
                <h2>Queue</h2>
                <button type="button" class="queue-text-btn" data-queue-action="clear-all" aria-haspopup="menu" aria-expanded="false">Clear all</button>
                <button type="button" class="queue-icon-btn" data-queue-action="devices" aria-label="Other devices" aria-haspopup="menu" aria-expanded="false" title="Other devices" hidden>${DEVICES}</button>
                ${repeatButtonHtml()}
                <button type="button" class="queue-icon-btn" data-queue-action="to-playlist" aria-label="Add queue to playlist…" title="Add queue to playlist…">${ACTION_ICONS.playlist}</button>
                <button type="button" class="queue-icon-btn" data-queue-action="close" aria-label="Close queue" title="Close">×</button>
            </header>
            <div class="queue-now"></div>
            <div class="queue-panel-body"></div>
            <div class="queue-sr" aria-live="polite" data-queue-live></div>`;
        this.nowEl = this.el.querySelector('.queue-now');
        this.body = this.el.querySelector('.queue-panel-body');
        this.sources = new QueueSourceData({ app });
        this.live = this.el.querySelector('[data-queue-live]');
        this.host.appendChild(this.el);
        this.button = this.host.querySelector('[data-player-action="queue"]');
        this.button?.setAttribute('aria-controls', 'queuePanel');

        player.onQueueButton = () => this.toggle();
        this._syncButton();
        this._unsubscribe = player.subscribe(() => {
            this._syncButton();
            if (!this.open) return;
            if (this.host.hidden) this.close({ restoreFocus: false });
            else this.render();
        });
        this._wire();
    }

    toggle() { return this.open ? this.close() : this.show(); }

    /** The queue button names the queue's source in its title. */
    _syncButton() {
        paintRepeat(this.el?.querySelector('[data-queue-action="repeat"]'), this.player.queue?.repeat);
        const button = this.button, context = this.player.queue?.context;
        if (!button) return;
        const title = context ? `Queue: next from ${context.label || 'List'}` : 'Queue';
        button.title = title;
        if (button.hasAttribute('data-hint')) button.setAttribute('data-hint', title);
    }

    /** `focus: false`: shown as part of something else (a phone's Now playing), which keeps the focus. */
    show({ focus = true } = {}) {
        this.onShow?.();
        this.open = true;
        this.el.hidden = false;
        this.button?.setAttribute('aria-expanded', 'true');
        this.button?.setAttribute('aria-pressed', 'true');
        this.onOpenChange?.();
        this.render();
        void this._findDevices();
        if (!focus) return;
        const target = this.body.querySelector('.queue-row[tabindex="0"]') || this.body.querySelector('.queue-row');
        (target || this.el.querySelector('[data-queue-action="close"]'))?.focus();
    }

    close({ restoreFocus = true } = {}) {
        this._closeMenu();
        this._menuToken = null;
        this.open = false;
        this.el.hidden = true;
        this.onOpenChange?.();
        this.button?.setAttribute('aria-expanded', 'false');
        this.button?.setAttribute('aria-pressed', 'false');
        if (restoreFocus) this.button?.focus();
    }

    render() {
        const queue = this.player.queue;
        // A new list resets paging; the same list keeps "Show more".
        const contextId = queue.context?.id || null;
        if (contextId !== this._contextId) { this._contextId = contextId; this.contextLimit = CONTEXT_PAGE; }
        const sections = queuePanelSections(queue, { trackFor: (id) => this.player.trackFor(id), contextLimit: this.contextLimit });
        this._sections = sections;
        const hadFocus = this.el.contains(document.activeElement) && document.activeElement?.classList?.contains('queue-row');
        const keys = [sections.now, ...sections.upNext, ...(sections.context?.rows || []), ...(this.historyOpen ? sections.history : [])]
            .filter(Boolean).map((r) => r.key);
        if (!keys.includes(this.focusKey)) this.focusKey = keys[0] || '';
        const live = new Set(queue.upNext.map((e) => e.entryId));
        for (const id of this.selected) if (!live.has(id)) this.selected.delete(id);
        const scroll = this.body.scrollTop;
        const menuAnchor = this._menu ? this._anchorSelector(this._menu.anchor) : null;
        this.nowEl.innerHTML = queueNowHtml(sections, { focusKey: this.focusKey, selected: this.selected });
        this.nowEl.hidden = !sections.now;
        this.body.innerHTML = queuePanelHtml({ ...sections, now: null }, { historyOpen: this.historyOpen, focusKey: this.focusKey, selected: this.selected });
        this.body.scrollTop = scroll;
        const toPlaylist = this.el.querySelector('[data-queue-action="to-playlist"]');
        if (toPlaylist) toPlaylist.hidden = sections.empty || !this.app?._addToPlaylist;
        const clearAll = this.el.querySelector('[data-queue-action="clear-all"]');
        if (clearAll) { clearAll.disabled = !sections.canClearAll; clearAll.hidden = sections.empty && !sections.history.length; }
        for (const img of this.el.querySelectorAll('.queue-art img')) img.addEventListener('error', () => img.remove(), { once: true });
        // An open menu stays open across a repaint, on its button drawn again; with the button gone it closes.
        if (this._menu && !this._menu.anchor.isConnected) {
            const anchor = menuAnchor && this.el.querySelector(menuAnchor);
            if (anchor) { this._menu.anchor = anchor; anchor.setAttribute('aria-expanded', 'true'); } else this._closeMenu();
        }
        if (hadFocus) this._focusRow(this.focusKey);
    }

    /** A selector that finds a menu's button again after a repaint. */
    _anchorSelector(anchor) {
        const action = anchor.dataset?.queueAction;
        if (action) return `[data-queue-action="${action}"]`;
        const key = anchor.closest?.('.queue-row')?.dataset.key;
        return key ? `.queue-row[data-key="${CSS.escape(key)}"] [data-queue-menu]` : null;
    }

    _row(key) { return key ? this.el.querySelector(`.queue-row[data-key="${CSS.escape(key)}"]`) : null; }

    _focusRow(key) {
        const row = this._row(key);
        if (!row) return;
        for (const r of this.el.querySelectorAll('.queue-row[tabindex="0"]')) r.tabIndex = -1;
        row.tabIndex = 0;
        this.focusKey = key;
        row.focus();
    }

    _announce(message) {
        this.live.textContent = '';
        // A fresh text node after clearing makes screen readers repeat an identical message.
        setTimeout(() => { this.live.textContent = message; }, 30);
    }

    // ---- Selection (Up next only) --------------------------------------------------

    _upNextIds() { return this.player.queue.upNext.map((e) => e.entryId); }

    /** Selected entry ids in queue order. */
    _selectedIds() { return this._upNextIds().filter((id) => this.selected.has(id)); }

    _select(entryId, mode) {
        const out = selectRows({ order: this._upNextIds(), selected: this.selected, anchor: this._anchor, id: entryId, mode });
        this.selected = out.selected;
        this._anchor = out.anchor;
        this.render();
    }

    _clearSelection() {
        this.selected = new Set();
        this._anchor = null;
        this.render();
    }

    _movedMessage(count, to) {
        return count > 1 ? `Moved ${count} tracks to position ${to + 1}` : `Moved to position ${to + 1}`;
    }

    _moveBlock(ids, to) {
        if (!this.player.moveEntries(ids, to)) return;
        this._focusRow(this.focusKey);
        this._announce(this._movedMessage(ids.length, Math.max(0, Math.min(this.player.queue.upNext.length - ids.length, to))));
    }

    // Alt+Up/Down on a selected row moves the block one place.
    _moveSelection(delta) {
        const ids = this._selectedIds();
        const first = this.player.queue.upNext.findIndex((e) => this.selected.has(e.entryId));
        if (first < 0) return;
        this._moveBlock(ids, Math.max(0, first + delta));
    }

    _removeSelection() {
        const ids = this._selectedIds();
        if (!ids.length) return;
        const previous = this.player.queue.upNext;
        const rows = [...this.body.querySelectorAll('.queue-row')];
        const lastSelected = rows.findLastIndex((r) => this.selected.has(r.dataset.entryId));
        const neighbour = rows.slice(lastSelected + 1).find((r) => !this.selected.has(r.dataset.entryId))
            || rows.slice(0, lastSelected).reverse().find((r) => !this.selected.has(r.dataset.entryId));
        this.focusKey = neighbour?.dataset.key || '';
        this.selected = new Set();
        this._anchor = null;
        if (!this.player.removeEntries(ids)) return;
        this._focusRow(this.focusKey);
        const message = ids.length === 1 ? 'Removed from queue' : `Removed ${ids.length} tracks`;
        this._announce(message);
        this._upNextStep(message, previous, ids);
    }

    _clearUpNext() {
        const previous = this.player.queue.upNext;
        this.selected = new Set();
        this._anchor = null;
        if (!this.player.clearUpNext()) return;
        this._announce('Up next cleared');
        this._upNextStep('Up next cleared', previous, previous.map((e) => e.entryId));
    }

    // A queue step's later notes stay away while the panel shows its result.
    _quiet() { return this.open && !this.el.hidden; }

    /** Rows gone from Up next: the note's Undo and ⌘Z put them back (restoreUpNext), ⌘⇧Z removes them again. */
    _upNextStep(message, previousUpNext, entryIds, { note = true } = {}) {
        const step = {
            undo: () => this.player.restoreUpNext(previousUpNext),
            redo: () => this.player.removeEntries(entryIds),
            ids: previousUpNext.length, quiet: () => this._quiet(),
        };
        if (note) undoToast(message, step.undo, step);
        else undoSteps.record({ label: message, ...step });
    }

    // ---- What the queue draws from ---------------------------------------------------

    /** A source picked from the menu: the playing track carries on; only what comes after it changes. */
    _pickSource(row) {
        const before = this.player.queue.context;
        this.player.remember(row.tracks || []);
        if (!this.player.replaceContext(rowContext(row))) return;
        const after = this.player.queue.context;
        this._announce(`Next from ${row.label}`);
        undoSteps.record({
            label: `Next from ${row.label}`,
            undo: () => this.player.useContext(before),
            redo: () => this.player.useContext(after),
            ids: (before?.trackIds.length || 0) + (after?.trackIds.length || 0), quiet: () => this._quiet(),
        });
    }

    /** Clear all: Up next empties and the source goes back to `row` (Collection, or Collection · filtered). */
    _clearAll(row) {
        const queue = this.player.queue;
        const previous = queue.upNext, before = queue.context;
        const context = row && !rowInUse(row, before) ? rowContext(row) : null;
        this.player.remember(row?.tracks || []);
        this.selected = new Set();
        this._anchor = null;
        if (!this.player.clearAll(context)) return;
        const after = this.player.queue.context;
        const entryIds = previous.map((e) => e.entryId);
        this._announce('Queue cleared');
        undoToast('Queue cleared', () => this.player.restoreQueue({ upNext: previous, context: before }), {
            redo: () => this.player.clearAll(null, { entryIds, context: after }),
            ids: previous.length + (before?.trackIds.length || 0) + (after?.trackIds.length || 0),
            quiet: () => this._quiet(),
        });
    }

    async _openSourceMenu(anchor) {
        const track = this.player.currentTrack;
        const context = this.player.queue.context;
        const token = (this._menuToken = Symbol('menu'));
        const open = (rows) => {
            if (this._menuToken !== token) return;
            const focused = this._menu?.anchor === anchor ? this.el.ownerDocument.activeElement?.dataset?.menuAction : null;
            this._openMenu(anchor, sourceMenuItems(rows), (pick) => this._pickSource(rows[Number(pick.slice(4))]), { wide: true, focus: focused });
        };
        try {
            open(await this.sources.rows({ track, context }));
            // Around the track needs the map; its row joins the list when it arrives.
            const withAround = await this.sources.rows({ track, context, around: true });
            if (this._menu?.anchor === anchor) open(withAround);
        } catch (err) {
            console.warn('[queue] sources unavailable', err?.message || err);
        }
    }

    // ---- Other devices ----------------------------------------------------------------

    /** The devices button shows while another device has a track up. */
    async _findDevices() {
        const button = this.el.querySelector('[data-queue-action="devices"]');
        let devices = [];
        try { devices = (await this.player.store?.devices?.()) || []; } catch (err) { console.warn('[queue] devices unavailable', err?.message || err); }
        this._devices = devices;
        if (button) button.hidden = !devices.length;
        return devices;
    }

    async _openDevicesMenu(anchor) {
        const devices = await this._findDevices();
        if (!devices.length) return;
        this._openMenu(anchor, deviceMenuItems(devices, (id) => this.player.trackFor(id)), (pick) => this._takeFrom(devices[Number(pick.slice(4))]), { wide: true });
    }

    /** Play here what another device has up, from where it is now; ⌘Z puts this device's queue back. */
    async _takeFrom(device) {
        if (!device) return;
        let saved;
        try { saved = await this.player.store.load(device.device); } catch (err) {
            console.warn('[queue] that device\'s queue is unavailable', err?.message || err);
            return;
        }
        const before = this.player.takeQueue(saved, { positionSec: device.positionSec });
        if (!before) return;
        const after = this.player.queue;
        const label = `From ${device.name}`;
        this._announce(label);
        undoSteps.record({
            label,
            undo: () => this.player.putQueue(before),
            redo: () => this.player.putQueue(after, { play: true }),
            ids: Q.queueTrackIds(before).length + Q.queueTrackIds(after).length, quiet: () => this._quiet(),
        });
    }

    async _clearAllPressed(anchor) {
        let bases;
        try { bases = await this.sources.bases(); } catch (err) { console.warn('[queue] sources unavailable', err?.message || err); bases = []; }
        const choice = clearAllChoice(bases);
        if (!choice.ask) { this._clearAll(choice.row); return; }
        const items = [{ head: 'Back to' }, ...choice.rows.map((r, i) => ({ action: `base:${i}`, label: r.label, count: r.trackIds.length, checked: rowInUse(r, this.player.queue.context) }))];
        this._openMenu(anchor, items, (pick) => this._clearAll(choice.rows[Number(pick.slice(5))]));
    }

    // ---- Row actions -------------------------------------------------------------

    _activate(row) {
        const { section, entryId, position } = row.dataset;
        if (section === 'up') this.player.jumpToUpNext(entryId);
        else if (section === 'ctx') this.player.jumpToContextPosition(Number(position));
        else if (section === 'now') this.player.toggle();
    }

    _move(row, delta) {
        if (row.dataset.section !== 'up') return;
        const from = Number(row.dataset.index);
        const to = Math.max(0, Math.min(this.player.queue.upNext.length - 1, from + delta));
        if (to === from) return;
        this.focusKey = row.dataset.key;
        this.player.moveEntry(from, to);
        this._focusRow(this.focusKey);
        this._announce(`Moved to position ${to + 1}`);
    }

    _runRowAction(action, row) {
        const { section, entryId, trackId } = row.dataset;
        const track = this.player.trackFor(trackId);
        switch (action) {
            case 'play-next':
                if (section === 'up') this.player.moveToFront(entryId);
                else if (track) this.player.playNext([track]);
                this._announce('Playing next');
                break;
            case 'remove': {
                const rows = [...this.body.querySelectorAll('.queue-row')];
                const neighbour = rows[rows.indexOf(row) + 1] || rows[rows.indexOf(row) - 1];
                this.focusKey = neighbour?.dataset.key || '';
                const previous = this.player.queue.upNext;
                if (!this.player.removeEntry(entryId)) break;
                this._focusRow(this.focusKey);
                this._announce('Removed from queue');
                this._upNextStep('Removed from queue', previous, [entryId], { note: false });
                break;
            }
            case 'open-track':
                this.app?.navigate?.({ view: 'track', id: trackId });
                break;
            case 'open-artist':
                if (track?.artist) this.app?.navigate?.({ view: 'artist', name: track.artist });
                break;
            default:
        }
    }

    // ---- Menus -------------------------------------------------------------------

    /**
     * A menu under `anchor` (menuHtml's items). `wide` spans the panel, for the source menu: with no
     * room under its button the list scrolls the heading to the top first, so the menu never covers
     * Up next. `focus` is the item to focus (a menu drawn again keeps its place).
     */
    _openMenu(anchor, items, onPick, { wide = false, focus = null } = {}) {
        this._closeMenu();
        const menu = document.createElement('ul');
        menu.className = `queue-menu${wide ? ' is-wide' : ''}`;
        menu.setAttribute('role', 'menu');
        menu.innerHTML = menuHtml(items);
        this.el.appendChild(menu);
        // In the panel's own px.
        const place = () => {
            const box = localRect(anchor.getBoundingClientRect(), this.el.getBoundingClientRect());
            if (!wide) menu.style.right = `${Math.max(8, this.el.clientWidth - box.x1)}px`;
            menu.style.top = `${box.y1 + 4}px`;
            return box;
        };
        let box = place();
        const room = () => this.el.clientHeight - box.y1 - 8;
        if (wide && menu.offsetHeight > room() && anchor.closest('.queue-panel-body')) {
            const head = anchor.closest('.queue-from-head');
            const body = this.body;
            body.scrollTop += localRect(head.getBoundingClientRect(), body.getBoundingClientRect()).y0;
            box = place();
            if (menu.offsetHeight > room()) { menu.style.maxHeight = `${Math.max(120, room())}px`; menu.style.overflowY = 'auto'; }
        } else if (!wide) {
            const bottom = anchor.getBoundingClientRect().bottom;
            if (bottom + menu.offsetHeight + 8 > viewSize().h) menu.style.top = `${Math.max(8, box.y0 - menu.offsetHeight - 4)}px`;
        }
        anchor.setAttribute('aria-expanded', 'true');
        this._menu = { el: menu, anchor, onPick };
        const buttons = [...menu.querySelectorAll('button')];
        (buttons.find((b) => b.dataset.menuAction === focus) || buttons.find((b) => b.classList.contains('is-on')) || buttons[0])?.focus();
    }

    _closeMenu({ restoreFocus = false } = {}) {
        if (!this._menu) return;
        const { el, anchor } = this._menu;
        this._menu = null;
        el.remove();
        anchor.setAttribute('aria-expanded', 'false');
        if (restoreFocus) (anchor.closest('.queue-row') || anchor).focus();
    }

    _menuKey(event) {
        const buttons = [...this._menu.el.querySelectorAll('button')];
        const i = buttons.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            buttons[(i + step + buttons.length) % buttons.length]?.focus();
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            buttons[event.key === 'Home' ? 0 : buttons.length - 1]?.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            this._closeMenu({ restoreFocus: true });
        } else if (event.key === 'Tab') {
            this._closeMenu();
        }
    }

    // ---- Wiring --------------------------------------------------------------------

    _wire() {
        this.el.addEventListener('click', (event) => {
            const menuItem = event.target.closest('[data-menu-action]');
            if (menuItem && this._menu) {
                const { onPick } = this._menu;
                this._closeMenu({ restoreFocus: true });
                onPick(menuItem.dataset.menuAction);
                return;
            }
            if (this._menu && !event.target.closest('.queue-menu')) {
                const { anchor } = this._menu;
                this._closeMenu();
                this._menuToken = null;
                // The menu's own button closes it.
                if (anchor.contains(event.target)) { anchor.focus(); return; }
            }
            const menuBtn = event.target.closest('[data-queue-menu]');
            if (menuBtn) {
                const row = menuBtn.closest('.queue-row');
                this._openMenu(menuBtn, rowMenuItems(row.dataset.section), (action) => this._runRowAction(action, row));
                return;
            }
            const action = event.target.closest('[data-queue-action]')?.dataset.queueAction;
            if (action) { event.preventDefault(); this._panelAction(action, event.target.closest('[data-queue-action]')); return; }
            const row = event.target.closest('.queue-row');
            if (!row) return;
            this._focusRow(row.dataset.key);
            if (row.dataset.section !== 'up' || event.target.closest('button, [data-queue-handle]')) return;
            this._select(row.dataset.entryId, event.shiftKey ? 'range' : (event.metaKey || event.ctrlKey) ? 'toggle' : 'one');
            this._focusRow(row.dataset.key);
        });
        this.el.addEventListener('dblclick', (event) => {
            const row = event.target.closest('.queue-row');
            if (row && !event.target.closest('a, button')) this._activate(row);
        });
        this.el.addEventListener('keydown', (event) => {
            if (this._menu) { this._menuKey(event); event.stopPropagation(); return; }
            const row = event.target.closest?.('.queue-row');
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (this.selected.size) { this._clearSelection(); this._focusRow(this.focusKey); } else this.close();
                return;
            }
            if (!row || event.target !== row) return;
            const isUp = row.dataset.section === 'up';
            const inSelection = isUp && this.selected.has(row.dataset.entryId);
            if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault();
                event.stopPropagation();
                if (inSelection) this._moveSelection(event.key === 'ArrowUp' ? -1 : 1);
                else this._move(row, event.key === 'ArrowUp' ? -1 : 1);
                return;
            }
            if (event.shiftKey && isUp && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault();
                event.stopPropagation();
                const rows = [...this.body.querySelectorAll('.queue-row[data-section="up"]')];
                const target = rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
                if (!target) return;
                if (!this._anchor || !this.selected.size) { this.selected = new Set([row.dataset.entryId]); this._anchor = row.dataset.entryId; }
                this.focusKey = target.dataset.key;
                this._select(target.dataset.entryId, 'range');
                this._focusRow(target.dataset.key);
                return;
            }
            if (event.key === ' ' && isUp) {
                event.preventDefault();
                event.stopPropagation();
                this._select(row.dataset.entryId, 'toggle');
                this._focusRow(row.dataset.key);
                return;
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                event.stopPropagation();
                const rows = [...this.body.querySelectorAll('.queue-row')];
                const i = rows.indexOf(row);
                const target = event.key === 'Home' ? rows[0]
                    : event.key === 'End' ? rows[rows.length - 1]
                        : rows[i + (event.key === 'ArrowDown' ? 1 : -1)];
                if (target) this._focusRow(target.dataset.key);
                return;
            }
            if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                this._activate(row);
            } else if (event.key === 'Delete' || event.key === 'Backspace') {
                if (!isUp) return;
                event.preventDefault();
                event.stopPropagation();
                if (inSelection) this._removeSelection();
                else this._runRowAction('remove', row);
            } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                event.stopPropagation();
                row.querySelector('[data-queue-menu]')?.click();
            }
        });
        this._wireDrag();
    }

    _panelAction(action, target) {
        switch (action) {
            case 'close': this.close(); break;
            case 'clear': this._clearUpNext(); break;
            case 'clear-all': this._clearAllPressed(target); break;
            case 'source': this._openSourceMenu(target); break;
            case 'bulk-top': this._moveBlock(this._selectedIds(), 0); break;
            case 'bulk-move': {
                const upNext = this.player.queue.upNext;
                const over = upNext.findIndex((e) => `up:${e.entryId}` === this.focusKey);
                const indices = upNext.flatMap((e, i) => (this.selected.has(e.entryId) ? [i] : []));
                const to = over < 0 ? -1 : blockDropIndex(indices, over, false);
                if (to >= 0) this._moveBlock(this._selectedIds(), to);
                break;
            }
            case 'bulk-remove': this._removeSelection(); break;
            case 'bulk-clear': this._clearSelection(); this._focusRow(this.focusKey); break;
            case 'more': this.contextLimit += CONTEXT_PAGE; this.render(); break;
            case 'history': this.historyOpen = !this.historyOpen; this.render(); break;
            case 'devices': this._openDevicesMenu(target); break;
            case 'to-playlist': this.app?._addToPlaylist?.(Q.queueTrackIds(this.player.queue)); break;
            case 'repeat': this.player.cycleRepeat?.(); break;
            default:
        }
    }

    // Drag by the handle, within Up next only. The row becomes draggable only
    // while the pointer is down on its handle, so text selection and link
    // clicks elsewhere in the row keep working.
    _wireDrag() {
        const clearMarks = () => {
            for (const r of this.body.querySelectorAll('.is-drop-before, .is-drop-after, .is-dragging')) {
                r.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging');
            }
        };
        this.body.addEventListener('pointerdown', (event) => {
            const handle = event.target.closest('[data-queue-handle]');
            if (handle) handle.closest('.queue-row').draggable = true;
        });
        this.body.addEventListener('pointerup', (event) => {
            const row = event.target.closest('.queue-row');
            if (row) row.draggable = false;
        });
        this.body.addEventListener('dragstart', (event) => {
            const row = event.target.closest?.('.queue-row[data-section="up"]');
            if (!row?.draggable) { event.preventDefault(); return; }
            // A selected row carries the whole selection; an unselected one
            // moves alone and leaves the selection as it is.
            const upNext = this.player.queue.upNext;
            const ids = this.selected.has(row.dataset.entryId) ? this._selectedIds() : [row.dataset.entryId];
            const wanted = new Set(ids);
            this._drag = { ids, indices: upNext.flatMap((e, i) => (wanted.has(e.entryId) ? [i] : [])) };
            this.focusKey = row.dataset.key;
            for (const r of this.body.querySelectorAll('.queue-row[data-section="up"]')) {
                if (wanted.has(r.dataset.entryId)) r.classList.add('is-dragging');
            }
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', row.dataset.key);
        });
        const dropAt = (event) => {
            const row = event.target.closest('.queue-row[data-section="up"]');
            if (!row) return null;
            const box = row.getBoundingClientRect();
            const after = event.clientY > box.top + box.height / 2;
            return { row, after, to: blockDropIndex(this._drag.indices, Number(row.dataset.index), after) };
        };
        this.body.addEventListener('dragover', (event) => {
            if (!this._drag) return;
            const at = dropAt(event);
            if (!at) return;
            event.preventDefault();
            for (const r of this.body.querySelectorAll('.is-drop-before, .is-drop-after')) r.classList.remove('is-drop-before', 'is-drop-after');
            event.dataTransfer.dropEffect = at.to < 0 ? 'none' : 'move';
            if (at.to >= 0) at.row.classList.add(at.after ? 'is-drop-after' : 'is-drop-before');
        });
        this.body.addEventListener('drop', (event) => {
            if (!this._drag) return;
            const at = dropAt(event);
            if (!at) return;
            event.preventDefault();
            const { ids } = this._drag;
            this._drag = null;
            clearMarks();
            if (at.to >= 0) this._moveBlock(ids, at.to);
        });
        this.body.addEventListener('dragend', (event) => {
            this._drag = null;
            clearMarks();
            const row = event.target.closest?.('.queue-row');
            if (row) row.draggable = false;
        });
    }
}
