import { paintPlaylistBars } from './playlist-bars.js';
import { tempoButtonHtml, mountTempoChart } from './tempo-chart.js';
// The playlists screen (docs/guide/gigs-and-playlists.md). Every playlist opens on Gigs:
// on the left the gigs, then the playlists without one (and, while a Rekordbox playlist is
// open, the imported Rekordbox tree); on the right the selection in the object-page layout
// with the sortable Tracks table or the gig map. Collection › Playlists is the index of every playlist: the Unified playlists
// and gigs, then the imported Rekordbox tree, each name opening its page on Gigs; the filter
// keeps the playlists holding a matching track.
// Rekordbox playlists are read-only and show what Rekordbox has (baselines);
// Unified ones are edited through unified-playlists.js, each edit with Undo.
import { ICONS } from './symbols.js';
import { listGigs, saveGig, ensureLaneIds } from './gigs.js';
import { dayText } from './dates.js';
import { lateLoading } from './page-fade.js';
import { PHONE } from './phone.js';
import { mountTrackSort } from './app/track-sort.js';
import { openGigMap, closeGigMap } from './gig-map.js';
import { filteredWith } from './search-draft.js';
import { coverMosaicHtml, mosaicCovers } from './cover-art.js';
import { isLocalPlayable } from './player.js';
import { copyLine, mountLeftOut } from './gig-copy.js';
import { askPlaylistName, workspaceApi, workspaceDialog, publishWorkspace } from './playlists-workspace.js';
import { carriesTracks, readTrackDrop } from './track-drag.js';
import PlaylistOrder, { orderAttrs, handleAttrs } from './playlist-order.js';
import { clearLine, onLowerHalf, showLine, Steps, trackLanding } from './track-order.js';
import { notSaved, undoToast } from './undo-toast.js';
import {
    choosePlaylistTarget, editPlaylistSelection, movedText, transferPlaylistSelection,
} from './playlist-bulk.js';
import {
    isStandalone, findLane, firstTargetLane, laneTrackIds, playlistList, sourceLine, rekordboxSourceLine,
    latestPublication, recordOrigin, inHandoff, orderGigs, createStandalone, renameRecord, renameLane, deleteRecord, deleteLane,
    moveToGig, copyToGig, moveLaneToGig, makeStandalone, addToLane, removeFromLane, reorderLane,
    addLaneToGig, setRecordDate, dropBetweenLanes,
} from './unified-playlists.js';
import { escapeHtml as esc } from './html.js';
import { supports } from './capabilities.js';
import { downloadKey, newRowHtml, playlistMenuItems, playlistMenuOf, rowMoreHtml, wirePlaylistRows } from './playlist-row-menu.js';
import { bring, takeOff } from './offline/music.js';
import { leadWidth, mountPageSuggested } from './suggested-tracks.js';
import { readWorkingGig, writeWorkingGig, validateWorkingGig, onWorkingGig, readCurrentGig, writeCurrentGig } from './current-gig.js';

/** What a Playlists route (`#/gigs…`) selects: `{ kind, id, lane? }` (`rb` a Rekordbox node), or `{}` for nothing. */
export const canMapGig = (route) => Boolean(!PHONE && route?.view === 'gigs' && route.id && route.kind !== 'rb');

export function selectionOf(route) {
    if (route?.view !== 'gigs' || !route?.id) return {};
    if (route.kind === 'rb') return { kind: 'rb', id: String(route.id) };
    return { kind: 'u', id: String(route.id), ...(route.graph && !PHONE ? { graph: true } : {}), ...(route.lane ? { lane: String(route.lane) } : {}) };
}
/** The route that opens `sel`; with nothing chosen, the list. */
export function routeFor(sel = {}) {
    if (sel.id && sel.kind === 'rb') return { view: 'gigs', kind: 'rb', id: String(sel.id) };
    if (sel.id) return { view: 'gigs', id: String(sel.id), ...(sel.graph ? { graph: true } : {}), ...(sel.lane ? { lane: String(sel.lane) } : {}) };
    return { view: 'gigs' };
}
/** Where `#/gigs` opens: the selection last open there while it still exists, else the first gig, else the first loose playlist. */
export function firstGigSelection(records, last = null) {
    const list = records || [];
    const kept = last?.id && last.kind !== 'rb' && list.find((r) => String(r.id) === String(last.id));
    if (kept) return { kind: 'u', id: String(kept.id), ...(last.lane && findLane(kept, last.lane) ? { lane: String(last.lane) } : {}) };
    const first = orderGigs(list).all[0] || list.find(isStandalone);
    return first ? { kind: 'u', id: String(first.id) } : null;
}

/** A list row's address: its page on Gigs. */
const href = (item) => {
    if (item.kind === 'rb') return `#/gigs/rb/${encodeURIComponent(item.id)}`;
    const lane = item.laneId && !item.folder ? `/${encodeURIComponent(item.laneId)}` : '';
    return `#/gigs/${encodeURIComponent(item.id)}${lane}`;
};
/** Is this list row the selected route? A gig by its record alone, a gig's playlist by its id, a standalone by either. */
export function isSelectedRow(item, route) {
    if (!route?.id || item.kind !== route.kind || String(item.id) !== String(route.id)) return false;
    if (item.folder) return !route.lane;
    if (item.kind === 'rb') return true;
    return route.lane ? String(item.laneId) === String(route.lane) : !item.inGig;
}

/**
 * The ids Collection shows for a playlist's tracks. Collection lists merged duplicates as one
 * row, under one of their ids (`_duplicateIds` names the others), so a playlist holding another
 * of them finds it under that row.
 */
export function collectionIds(ids, merged) {
    const rowOf = new Map();
    for (const t of merged || []) for (const dup of t?._duplicateIds || []) rowOf.set(String(dup), String(t.id));
    return [...new Set((ids || []).map((id) => rowOf.get(String(id)) || String(id)))];
}

/** A header whose every cover fails to load drops its art, like one with none. */
export function dropArtWhenNoneLoads(header) {
    const art = header?.querySelector('.op-art');
    if (!art) return;
    const failed = new Set();
    art.addEventListener('error', (e) => {
        failed.add(e.target);
        if (![...art.querySelectorAll('img')].every((img) => failed.has(img))) return;
        art.remove();
        header.classList.add('pl-no-art');
    }, true);
}

/** Track count and time: "12 tracks · 1 h 4 min". */
export function tracksMeta(tracks) {
    const secs = tracks.reduce((sum, t) => sum + (Number(t?.duration) > 0 ? Number(t.duration) : 0), 0);
    const n = `${tracks.length.toLocaleString()} track${tracks.length === 1 ? '' : 's'}`;
    if (!secs) return n;
    const mins = Math.round(secs / 60), h = Math.floor(mins / 60), m = mins % 60;
    return `${n} · ${h ? `${h} h ${m} min` : `${m} min`}`;
}

// A gig's BPM playlist has no row: it is the gig's tracks sorted by BPM, which is how the gig opens.
const listed = (items) => (items || []).filter((item) => !item.derived);

function rowHtml(item, route, expanded, depth = 0) {
    const selected = isSelectedRow(item, route);
    const key = `${item.kind}:${item.id}`;
    const lane = item.kind === 'u' && !item.folder && item.laneId;
    const drop = lane ? ` data-drop="${esc(item.id)}|${esc(item.laneId)}" data-lane="${esc(item.laneId)}"` : '';
    const open = item.folder && expanded.has(key);
    const caret = item.folder ? `<button type="button" class="pl-caret" data-toggle="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'} ${esc(item.name)}">›</button>` : '<span class="pl-caret-gap"></span>';
    const row = `<div class="pl-row${selected ? ' is-selected' : ''}" style="--depth:${depth}" data-row-kind="${esc(item.kind)}" data-row-id="${esc(item.id)}"${drop}${item.inGig ? handleAttrs(item.laneId) : ''}>${caret}<a class="pl-name" href="${href(item)}${route?.graph && item.kind === 'u' ? '?as=graph' : ''}"${selected ? ' aria-current="page"' : ''}>${esc(item.name)}</a>${item.kind === 'u' && item.folder && supports('edits') ? `<span class="pl-working-mark" data-working-mark="${esc(item.id)}" title="Current gig" hidden>Current</span>` : ''}<span class="pl-count">${item.kind === 'rb' && item.folder ? '' : item.count.toLocaleString()}</span>${rowMoreHtml(item.name, item.kind === 'rb' ? 'rb' : 'gig')}</div>`;
    const kids = listed(item.children);
    // An open gig's list ends in the row that makes a playlist in it.
    const inside = open ? kids.map((c) => rowHtml(c, route, expanded, depth + 1)).join('') + (item.kind === 'u' ? newRowHtml('playlist', { gig: item, depth: depth + 1 }) : '') : '';
    const children = inside ? `<ul>${inside}</ul>` : '';
    return `<li${item.inGig ? orderAttrs(item.id, item.laneId) : ''}>${row}${children}</li>`;
}

/** A gig's Use as current gig | Current gig; `_syncWorking` gives it its words. */
const workingButtonHtml = ({ id, name }) => `<button type="button" class="lp-action pl-working" aria-label="Use ${esc(name)} as current gig" data-working="${esc(id)}" data-name="${esc(name)}" hidden></button>`;

/** A gig's playlists as the tree's rows, for its page on a phone, where the tree isn't beside it; '' without any. */
export function gigPlaylistsHtml(list, route) {
    const gig = (list?.unified || []).find((item) => item.folder && String(item.id) === String(route?.id));
    if (!gig) return '';
    const rows = listed(gig.children).map((item) => rowHtml(item, route, new Set())).join('') + newRowHtml('playlist', { gig });
    return rows ? `<nav class="pl-gig-playlists" aria-label="Playlists in this gig"><ul class="pl-tree">${rows}</ul></nav>` : '';
}

/** The left pane. `list` is playlistList(); only the Rekordbox group folds. It lists the gigs,
 *  then the playlists without one, then the Rekordbox tree when `list.rekordbox` holds it.
 *  A library without Rekordbox (`rekordbox`, capabilities.js) has no Rekordbox group. */
export function listPaneHtml(list, { route, expanded = new Set(), collapsed = {}, rekordboxError = '', rekordbox = supports('rekordbox') } = {}) {
    const EMPTY = { gigs: 'No gigs yet', loose: '' };
    // Only Rekordbox folds. `add`: the row that makes one, last in its group.
    const group = (id, label, items, add = '') => {
        if (items == null) return '';
        const none = id in EMPTY ? EMPTY[id] : rekordboxError || 'Import a Rekordbox XML in Tools › Rekordbox';
        const rows = items.map((i) => rowHtml(i, route, expanded)).join('') + add;
        const body = (!items.length && none ? `<p class="pl-empty">${none}</p>` : '') + (rows ? `<ul class="pl-tree">${rows}</ul>` : '');
        if (id !== 'rekordbox') return `<section class="pl-group" data-group="${id}"><h3 class="pl-group-name">${label}</h3>${body}</section>`;
        return `<details class="pl-group" data-group="${id}"${collapsed[id] ? '' : ' open'}><summary class="pl-group-name">${label}</summary>${body}</details>`;
    };
    const all = list.unified || [];
    return `<div class="pl-head"><h2>Playlists</h2></div>${group('gigs', 'Gigs', all.filter((i) => i.folder), newRowHtml('gig'))}
        ${group('loose', 'On their own', all.filter((i) => !i.folder), newRowHtml('playlist'))}
        ${rekordbox && list.rekordbox ? group('rekordbox', 'Rekordbox', list.rekordbox) : ''}`;
}

/** What is open, by name: "NovHC › House"; '' with nothing open. */
export function openName(sel, records, nodes = []) {
    if (!sel?.id) return '';
    if (sel.kind === 'rb') { const n = (nodes || []).find((x) => String(x.id) === String(sel.id)); return n?.baseline?.name || n?.name || ''; }
    const rec = (records || []).find((r) => String(r.id) === String(sel.id)), lane = rec && sel.lane && !isStandalone(rec) ? findLane(rec, sel.lane) : null;
    return rec ? [rec.name, lane?.name].filter(Boolean).join(' › ') : '';
}

/** In a narrow window the list is this row while something is open, and the tracks follow it; a press unfolds the list (playlists.css). */
export const foldRowHtml = (name, unfolded = false) => (name ? `<button type="button" class="pl-fold" data-pl-fold aria-expanded="${unfolded}">${esc(name)}</button>` : '');

/** Folder keys that hold the selected route: its gig, or its Rekordbox ancestors. */
export function selectionFolders(route, nodes = []) {
    if (!route?.id) return [];
    if (route.kind === 'u') return [`u:${route.id}`];
    const byId = new Map((nodes || []).filter((n) => n?.baseline).map((n) => [String(n.id), n]));
    const out = [];
    let at = byId.get(String(route.id));
    for (let depth = 0; at?.baseline?.parent && depth < 64; depth += 1) {
        out.push(`rb:${at.baseline.parent}`);
        at = byId.get(String(at.baseline.parent));
    }
    if (byId.get(String(route.id))?.baseline.kind === 'folder') out.push(`rb:${route.id}`);
    return out;
}

/** Choose a gig in a small dialog; Move offers to withdraw a copy still in the XML. */
export async function chooseGig(records, { title, excludeId = null, withdrawable = false, notify = null } = {}) {
    const gigs = orderGigs(records).all.filter((g) => String(g.id) !== String(excludeId));
    if (!gigs.length) { notify?.('Make a gig first.', 'info'); return null; }
    const options = gigs.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.gigDate ? ` · ${esc(dayText(g.gigDate) || g.gigDate)}` : ''}</option>`).join('');
    const withdraw = withdrawable ? '<label><input type="checkbox" name="withdraw" checked> Also remove it from the Playlists folder</label>' : '';
    const input = await workspaceDialog(title, `<label>Gig<select name="gig">${options}</select></label>${withdraw}`, title.replace('…', ''));
    return input ? { gigId: input.get('gig'), gigName: gigs.find((g) => String(g.id) === input.get('gig'))?.name || 'gig', withdraw: input.has('withdraw') } : null;
}

async function withdrawLatest(publications, rec) {
    // The server takes a deleted gig's copies out itself, and Undo brings them back; what is left
    // is a copy from before its playlist moved into the gig.
    const kept = (publications || []).some((p) => p.auto && p.origin === recordOrigin(rec));
    const pub = latestPublication(kept ? publications.filter((p) => !p.origin?.startsWith('gig:')) : publications, rec);
    if (!pub || pub.withdrawn) return;
    const preview = await workspaceApi('publish/preview', { historyId: pub.id, withdraw: true });
    await workspaceApi('publish/commit', { token: preview.token, allowOmissions: true });
}

/**
 * Move or copy a playlist: one dialog for what were Move to gig…, Copy to gig… and Make standalone.
 * `noGig`: offer No gig (the playlist becomes its own; only a move does that). Null when cancelled.
 */
export async function chooseMoveOrCopy(records, { excludeId = null, noGig = false, withdrawable = false, notify = null } = {}) {
    const gigs = orderGigs(records).all.filter((g) => String(g.id) !== String(excludeId));
    if (!gigs.length && !noGig) { notify?.('Make a gig first.', 'info'); return null; }
    const options = gigs.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.gigDate ? ` · ${esc(dayText(g.gigDate) || g.gigDate)}` : ''}</option>`).join('')
        + (noGig ? '<option value="">No gig: its own playlist</option>' : '');
    const withdraw = withdrawable ? '<label><input type="checkbox" name="withdraw" checked> When moving, also remove it from the Playlists folder</label>' : '';
    const how = '<fieldset class="pl-move-how"><label><input type="radio" name="how" value="move" checked> Move</label><label><input type="radio" name="how" value="copy"> Copy</label></fieldset>';
    const input = await workspaceDialog('Move or copy…', `<label>To<select name="gig">${options}</select></label>${how}${withdraw}`, 'OK');
    if (!input) return null;
    const gigId = input.get('gig') || null;
    const mode = input.get('how') === 'copy' ? 'copy' : 'move';
    if (!gigId && mode === 'copy') { notify?.('A copy goes into a gig: pick one, or choose Move.', 'error'); return null; }
    return { mode, gigId, gigName: gigId ? gigs.find((g) => String(g.id) === gigId)?.name || 'gig' : '', withdraw: mode === 'move' && input.has('withdraw') };
}

/** Move a standalone playlist into a gig from anywhere (Gigs › Gigs uses this), with Undo. */
export async function moveStandaloneIntoGig(app, standaloneId, { onDone = null } = {}) {
    const db = app.integrationManager?.database;
    const [records, ws] = await Promise.all([listGigs(db), workspaceApi('workspace').catch(() => ({ publications: [] }))]);
    const rec = records.find((r) => String(r.id) === String(standaloneId));
    if (!rec) return null;
    const pick = await chooseGig(records, { title: 'Move to gig…', withdrawable: inHandoff(ws.publications, rec), notify: (m, t) => app.showNotification(m, t) });
    if (!pick) return null;
    try {
        if (pick.withdraw) await withdrawLatest(ws.publications, rec);
        const out = await moveToGig(db, rec.id, pick.gigId);
        undoToast(`Moved ${rec.name} to ${pick.gigName}`, out.undo, { redo: out.redo, onUndone: onDone });
        await onDone?.();
        return out;
    } catch (error) { app.showNotification(`Move to gig failed: ${error.message}`, 'error'); return null; }
}

/**
 * Rename where the name is: the name's button becomes a field; Enter or leaving it keeps the new
 * name, Esc keeps the old. Resolves to the name, or null when nothing changed.
 */
export function renameInPlace(button, current) {
    if (!button) return Promise.resolve(null);
    return new Promise((resolve) => {
        const field = button.ownerDocument.createElement('input');
        field.className = 'pl-name-field';
        field.value = current;
        field.setAttribute('aria-label', 'Name');
        let done = false;
        const finish = (keep) => {
            if (done) return;
            done = true;
            const name = field.value.trim();
            field.replaceWith(button);
            resolve(keep && name && name !== current ? name : null);
        };
        field.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
        });
        field.addEventListener('blur', () => finish(true));
        button.replaceWith(field);
        field.focus?.();
        field.select?.();
    });
}

/** A page's ⋯: `[id, label, checked = false]` rows (playlistMenuItems); '' for none. */
export function moreMenuHtml(rows) {
    if (!rows?.length) return '';
    return `<details class="pl-more"><summary class="lp-action" aria-label="More">⋯</summary><div class="pl-menu" role="menu">${rows.map(([id, label, checked = false]) => `<button type="button" role="${checked ? 'menuitemcheckbox' : 'menuitem'}"${checked ? ' aria-checked="true"' : ''} data-act="${esc(id)}">${esc(label)}</button>`).join('')}</div></details>`;
}

const readLocal = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
const writeLocal = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* a preference only */ } };

// The Rekordbox workspace takes seconds to read, so a drawn screen never waits for it twice.
const WORKSPACE_FRESH_MS = 30000;
// `unread`: nothing is known about Rekordbox yet, so nothing is said about it.
const emptyWorkspace = () => ({ nodes: [], publications: [], snapshots: [], unread: true });

export default class PlaylistsView {
    constructor({ app, phone = PHONE }) {
        this.app = app;
        this.phone = phone;
        // Folders opened and closed by hand. The open selection's own path (`_auto`) is kept apart:
        // it is never a choice, so leaving a gig folds it again.
        this.expanded = new Set();
        this.closed = new Set();
        this._auto = [];
        this._reveal = null;
        this.collapsed = readLocal('umm.playlistsGroups', {});
        this.generation = 0;
        this.steps = new Steps();
        this.order = new PlaylistOrder({ app, root: () => document.querySelector('#contentArea .pl-list'), draw: () => this.refresh() });
    }

    get db() { return this.app.integrationManager?.database; }

    /**
     * The Rekordbox workspace (its playlists, and what was published). Only an open Rekordbox
     * playlist waits for the first read; otherwise the screen draws from the last read, an older
     * read is made again in the background, and `_workspaceLanded` shows what changed.
     */
    async _workspace(wait) {
        const kept = this._ws;
        if (kept && !this._wsStale && Date.now() - kept.at < WORKSPACE_FRESH_MS) return kept.data;
        if (!this._wsRead) {
            this._wsStale = false;
            this._wsRedraw = false;
            this._wsRead = workspaceApi('workspace')
                .catch((error) => ({ error: error.message, nodes: [], publications: [], snapshots: [] }))
                .then(async (data) => {
                    const text = JSON.stringify(data);
                    const changed = this._ws?.text !== text;
                    this._ws = { data, text, at: Date.now() };
                    // Still pending while it draws again, so whoever awaits it sees the screen settled.
                    if (changed && this._wsRedraw) await this._workspaceLanded();
                    this._wsRead = null;
                    return data;
                });
        }
        if (!kept && wait) return this._wsRead;
        this._wsRedraw = true;
        return kept ? kept.data : emptyWorkspace();
    }

    /** A Gigs place's name when this screen already knows it from its last reads, else ''. Back
     *  and Recent name a place by it as it opens, before it is drawn. */
    knownName(route) {
        const sel = selectionOf(route);
        app._renderTabStrip?.('gigs');
        if (!sel.id) return '';
        if (sel.kind === 'rb') return (this._ws?.data?.nodes || []).find((n) => String(n.id) === sel.id)?.baseline?.name || '';
        const rec = (this.records || []).find((r) => String(r.id) === sel.id);
        const lane = rec && sel.lane ? findLane(rec, sel.lane) : null;
        return (lane && !isStandalone(rec) ? `${rec.name} › ${lane.name}` : rec?.name) || '';
    }

    /** The imported Rekordbox playlists as last read, `{ id, name }`, for search; with none read yet a read starts in the background. */
    keptRekordboxPlaylists() {
        if (!this._ws && !this._wsRead) this._workspace(false);
        return (this._ws?.data?.nodes || []).filter((n) => n.baseline && !n.missing && n.baseline.kind !== 'folder').map((n) => ({ id: String(n.id), name: n.baseline.name }));
    }

    /** A background read brought something new: the Rekordbox tree and the source lines, so the screen draws again. */
    _workspaceLanded() {
        if (this.app.currentView === 'gigs') return this.refresh();
        return undefined;
    }

    async render(contentArea, route = { view: 'gigs' }) {
        const app = this.app;
        // A redraw that starts before this one finishes (the workspace landing) draws this route.
        this.route = route;
        // The row last moved with the keyboard keeps it in the new drawing, if it has it still.
        const active = contentArea.contains(document.activeElement) ? document.activeElement.dataset.trackId : null;
        if (active && active === this._stepped) this._onRow = active;
        const sel = selectionOf(route);
        app._renderTabStrip?.('gigs');
        const rbOpen = sel.kind === 'rb';
        const generation = ++this.generation;
        const stale = () => generation !== this.generation || app.currentView !== 'gigs';
        document.getElementById('viewTitle').textContent = 'Playlists';
        document.getElementById('viewSubtitle').textContent = '';
        // `#/gigs` alone needs only the records to know which gig to open. A phone shows the list
        // there instead: an open playlist shows on its own, and the header's ‹ leads back (placeAbove).
        if (!sel.id && !PHONE) {
            const read = await listGigs(this.db).catch(() => null);
            if (stale()) return;
            if (!read) return this._unread(contentArea);
            const first = firstGigSelection(read, readCurrentGig());
            if (first) return this._open(first, { replace: true });
        }
        // A Rekordbox playlist opened before the workspace was ever read waits for it: "Loading…" after 200ms.
        const loaded = rbOpen && !this._ws ? lateLoading(contentArea, 'Loading…') : () => {};
        const [listedRecords, ws, all, raw] = await Promise.all([
            listGigs(this.db).catch(() => null),
            this._workspace(rbOpen),
            app._allTracks().catch(() => []),
            app._unfilteredTracksById?.().catch(() => null),
            app._membershipIndex?.().catch(() => null),
        ]).finally(loaded);
        if (stale()) return;
        // The workspace is here: Back and Recent can name the Rekordbox playlist before its tracks are read.
        if (rbOpen) app._describePlace?.();
        this.leave();
        // A list that could not be read is not an empty one, and nothing in it is gone.
        if (!listedRecords) return this._unread(contentArea);
        let records = listedRecords;
        if (supports('edits')) validateWorkingGig(records);
        // Last visited and current gig are independent.
        if (sel.id && !rbOpen) writeCurrentGig(sel, { from: 'gigs' });
        // An older gig's playlists get their ids, and its empty "BPM" playlist its derived flag, when it opens.
        const opened = sel.kind === 'u' ? records.find((r) => String(r.id) === String(sel.id)) : null;
        // A gig's playlist that is gone (deleted, or its making undone) opens its gig.
        if (opened && !isStandalone(opened) && sel.lane && !findLane(opened, sel.lane)) return this._open({ kind: 'u', id: sel.id }, { replace: true });
        if (opened && !isStandalone(opened)) {
            try {
                const next = await ensureLaneIds(this.db, opened) || opened;
                if (stale()) return;
                if (next !== opened) records = records.map((r) => (r === opened ? next : r));
            } catch (error) { console.warn('[gigs] could not bring the gig up to date:', error?.message || error); }
        }
        this.records = records; this.ws = ws; this.sel = sel;
        this._keepTracks(all, raw);
        const rekordbox = supports('rekordbox');
        const list = playlistList({ records, nodes: rekordbox ? ws.nodes : [], publications: ws.publications, legacyGigNames: ws.legacyGigNames || [], chip: rekordbox ? 'all' : 'unified' });
        this.list = list;
        // Until the workspace is first read, nothing is said about Rekordbox.
        if (ws.unread) list.rekordbox = null;
        const open = this._openFolders(sel, records, ws.nodes);
        const collapsed = this._reveal ? { ...this.collapsed, [this._reveal]: false } : this.collapsed;
        const previousList = contentArea.querySelector('.pl-list');
        const listScroll = previousList?.scrollTop || 0;
        // The same selection drawn again (an edit, an undo) stays where it was scrolled.
        const selKey = `${sel.kind || ''}:${sel.id || ''}:${sel.lane || ''}`;
        const scroller = contentArea.closest?.('.main-scroll') || null;
        const keepScroll = previousList && this._drawnKey === selKey && scroller ? scroller.scrollTop : null;
        // Another one opened folds a narrow window's list again.
        if (this._drawnKey !== selKey) this._unfolded = false;
        this._drawnKey = selKey;
        if (keepScroll == null) this._onRow = this._stepped = null;
        this._keepScroll = keepScroll;
        contentArea.innerHTML = `<div class="pl-view${this._unfolded ? ' is-unfolded' : ''}"${sel.id ? ' data-open' : ''}><nav class="pl-list" aria-label="Playlists">${foldRowHtml(openName(sel, records, ws.nodes), this._unfolded)}${listPaneHtml(list, { route: sel, expanded: open, collapsed, rekordboxError: ws.error ? 'Rekordbox playlists unavailable' : '' })}</nav><section class="pl-detail" data-pl-detail></section></div>`;
        contentArea.querySelector('.pl-list').scrollTop = listScroll;
        this._wireList(contentArea);
        paintPlaylistBars(contentArea.querySelector(".pl-list"), { records, app, stale });
        if (sel.graph && opened) {
            app._teardownTableVirtual?.();
            const rec = records.find((r) => String(r.id) === sel.id);
            const playlist = sel.lane ? findLane(rec, sel.lane) : isStandalone(rec) ? firstTargetLane(rec) : null;
            app._currentGigName = playlist && !isStandalone(rec) ? `${rec.name} › ${playlist.name}` : rec.name;
            await openGigMap(app, { rec, playlist, tracks: all, stale });
        } else {
            if (sel.graph) closeGigMap(app);
            await this._renderDetail(contentArea.querySelector('[data-pl-detail]'), sel, stale);
        }
        if (this._keepScroll != null && !stale()) scroller.scrollTop = this._keepScroll;
    }

    /** The tracks by id. Merged duplicates keep one id; a playlist may hold another member of the pair. */
    _keepTracks(all, raw) {
        this.byId = new Map([...(raw || new Map())].map(([id, t]) => [String(id), t]));
        for (const t of all || []) this.byId.set(String(t.id), t);
    }

    /** The playlists could not be read: say so, with a way to try again. */
    _unread(contentArea) {
        this._drawnKey = null;
        contentArea.innerHTML = '<div class="empty-state" role="alert"><p>Playlists unavailable</p><button type="button" class="btn btn-secondary btn-sm" data-retry>Retry</button></div>';
        contentArea.querySelector('[data-retry]').addEventListener('click', () => this.refresh());
    }

    /**
     * The folders to draw open: the selection's path and those opened by hand, less those closed by
     * hand. Arriving at another gig, or following a link to a playlist, shows its path again; a
     * redraw of the same selection changes nothing. A link to a Rekordbox playlist also
     * unfolds Rekordbox, for this visit only. With nothing selected (a phone's list) the last path stays open.
     */
    _openFolders(sel, records, nodes) {
        if (sel.id) {
            this._auto = selectionFolders(sel, nodes);
            const record = `${sel.kind}:${sel.id}:`;
            const entered = record + (sel.lane || '');
            if (entered !== this._entered) {
                if (sel.lane || !this._entered?.startsWith(record)) for (const key of this._auto) this.closed.delete(key);
                this._entered = entered;
                this._reveal = sel.kind === 'rb' ? 'rekordbox' : null;
            }
        }
        return new Set([...this._auto, ...this.expanded].filter((key) => !this.closed.has(key)));
    }

    /** Open a selection (`{ kind, id, lane? }`); with none, the list. */
    _open(sel, opts) {
        return this.app.navigate(routeFor({ graph: this.sel?.graph, ...sel }), opts);
    }

    refresh() {
        const area = document.getElementById('contentArea');
        const view = this.app.currentView;
        if (area && view === 'gigs') return this.render(area, this.app._route?.view === view ? this.app._route : this.route || { view });
    }

    leave() {
        this._stopWorking?.();
        this._stopWorking = null;
    }

    /** The current gig's mark in the list and the gig page's button, in `root`, as the choice stands now. */
    _syncWorking(root) {
        const id = readWorkingGig();
        for (const m of root.querySelectorAll('[data-working-mark]')) m.hidden = m.dataset.workingMark !== id;
        for (const b of root.querySelectorAll('[data-working]')) {
            const active = b.dataset.working === id;
            b.hidden = !active && !(this.sel.kind === 'u' && this.sel.id === b.dataset.working);
            b.textContent = active ? 'Current gig' : 'Use as current gig';
            b.setAttribute('aria-pressed', String(active));
            b.setAttribute('aria-label', active ? `Clear current gig ${b.dataset.name}` : `Use ${b.dataset.name} as current gig`);
            b.onclick = () => writeWorkingGig(readWorkingGig() === b.dataset.working ? null : b.dataset.working);
        }
        const own = playlistMenuItems('gig', { working: id != null && id === String(this.sel.id) }).find(([act]) => act === 'working');
        for (const b of root.querySelectorAll('.op-actions [data-act="working"]')) b.textContent = own[1];
    }

    _wireList(root) {
        const list = root.querySelector('.pl-list');
        list.querySelector('[data-pl-fold]')?.addEventListener('click', (e) => {
            this._unfolded = !this._unfolded;
            e.currentTarget.setAttribute('aria-expanded', String(this._unfolded));
            root.querySelector('.pl-view').classList.toggle('is-unfolded', this._unfolded);
        });
        if (supports('edits')) {
            this._stopWorking = onWorkingGig(() => this._syncWorking(root));
            this._syncWorking(root);
        }
        list.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
            const key = b.dataset.toggle;
            if (b.getAttribute('aria-expanded') === 'true') { this.expanded.delete(key); this.closed.add(key); } else { this.expanded.add(key); this.closed.delete(key); }
            this.refresh();
        }));
        // A browser also fires `toggle` for a group drawn open: only a change from what was drawn is a choice.
        list.querySelectorAll('details.pl-group').forEach((d) => {
            let was = d.hasAttribute('open');
            d.addEventListener('toggle', () => {
                const open = d.hasAttribute('open');
                if (open === was) return;
                was = open;
                if (this._reveal === d.dataset.group) this._reveal = null;
                this.collapsed[d.dataset.group] = !open;
                writeLocal('umm.playlistsGroups', this.collapsed);
            });
        });
        this._wireRows(list);
        if (!supports('edits')) return;
        this.order.wire(list);
        // Dropping rows on a Unified playlist adds them to it. From another playlist of the
        // same gig that is Copy, and Move with ⇧ held (gig membership spec, drag between playlists).
        list.querySelectorAll('[data-drop]').forEach((row) => {
            const [gigId, laneId] = row.dataset.drop.split('|');
            const between = (source) => Boolean(source?.laneId) && String(source.gigId) === gigId && String(source.laneId) !== laneId;
            const clear = () => { row.classList.remove('is-drop'); row.removeAttribute('data-drop-hint'); };
            row.addEventListener('dragover', (e) => {
                if (!carriesTracks(e)) return;
                e.preventDefault();
                const move = between(this._dragSource) && e.shiftKey;
                e.dataTransfer.dropEffect = move ? 'move' : 'copy';
                row.classList.add('is-drop');
                if (between(this._dragSource)) row.dataset.dropHint = move ? 'Move' : 'Copy';
            });
            row.addEventListener('dragleave', clear);
            row.addEventListener('drop', (e) => {
                clear();
                const drop = readTrackDrop(e);
                if (!drop) return;
                e.preventDefault();
                if (between(drop.source)) this._dropBetween(gigId, { trackIds: drop.ids, fromLaneId: drop.source.laneId, toLaneId: laneId, move: e.shiftKey });
                else this.add(gigId, laneId, drop.ids);
            });
        });
    }

    /** The New rows and right-click menus of the list, and of a gig's playlists on a phone's page. */
    _wireRows(root) {
        wirePlaylistRows(root, {
            phone: this.phone, sheets: this.app.sheets,
            at: (row) => {
                const name = row.querySelector('.pl-name')?.textContent || 'Playlist';
                if (row.dataset.rowKind === 'rb') return { on: 'rb', name };
                const target = this._rowTarget(row);
                return target && playlistMenuOf(target.rec, target.lane, { byId: this.byId });
            },
            run: (id, el) => {
                if (id === 'new-gig') return this.newGig();
                if (id === 'new-playlist-loose') return this.newPlaylist();
                if (el?.hasAttribute('data-new-playlist')) return this.newPlaylist(el.dataset.newPlaylist || null);
                if (id === 'copy-rb') return this._copyToUnified(el.dataset.rowId);
                const target = this._rowTarget(el);
                return target && this._detailAction(id, { ...target, host: el });
            },
        });
    }

    /**
     * A menu's action on a gig or playlist shown outside this section (the gig panel, the current gig's card):
     * the list's own, against the gigs as they are now. `field`: the name's element, for Rename.
     */
    async actOn(id, { gigId, laneId = null, field = null }) {
        // Only a whole gig can be in the Rekordbox handoff, which Delete has to know.
        const [records, ws] = await Promise.all([listGigs(this.db).catch(() => null), laneId ? this.ws : this._workspace(true)]);
        const rec = records?.find((r) => String(r.id) === String(gigId)), lane = rec && laneId ? findLane(rec, laneId) : null;
        if (!rec || (laneId && !lane)) return null;
        Object.assign(this, { records, ws });
        if (id === 'download' || id === 'undownload') this._keepTracks(await this.app._allTracks?.().catch(() => []), await this.app._unfilteredTracksById?.().catch(() => null));
        return this._detailAction(id, { rec, lane, field });
    }

    /** The record and playlist a Unified row stands for, as last read. */
    _rowTarget(row) {
        const rec = (this.records || []).find((r) => String(r.id) === row.dataset.rowId);
        if (!rec) return null;
        return { rec, lane: row.dataset.lane ? findLane(rec, row.dataset.lane) : isStandalone(rec) ? firstTargetLane(rec) : null };
    }

    // ── writes ──

    async _edit(label, run, { then = null } = {}) {
        try {
            const out = await run();
            if (!out) return null;
            undoToast(out.message || label, out.undo || null, { redo: out.redo, onUndone: () => this.refresh() });
            // Asked for from another section (the gig panel, the current gig's card), what is open there stays.
            if (then && this.app.currentView === 'gigs') await then(out); else await this.refresh();
            return out;
        } catch (error) {
            this.app.showNotification(`${label} failed: ${error.message}`, 'error');
            await this.refresh();
            return null;
        }
    }

    /** A drag from one of a gig's playlists onto another: one membership write, decided against the gig as saved. */
    _dropBetween(gigId, drop) {
        return this._edit(drop.move ? 'Move' : 'Copy', async () => dropBetweenLanes(this.db, gigId, drop));
    }

    add(gigId, laneId, ids) {
        return this._edit('Add to playlist', async () => {
            const out = await addToLane(this.db, gigId, laneId, ids);
            const name = out.lane?.name || 'playlist';
            const head = out.added.length ? `Added ${out.added.length} to ${name}` : `Already in ${name}`;
            return { ...out, message: out.skipped && out.added.length ? `${head} · ${out.skipped} already there` : head };
        });
    }

    /** A playlist on its own, or in the gig `gigId`; the dialog says which. It opens once made. */
    async newPlaylist(gigId = null) {
        const gig = gigId ? (this.records || []).find((r) => String(r.id) === String(gigId)) : null;
        const name = await askPlaylistName(gig ? gig.name : null);
        if (name == null) return;
        await this._edit('New playlist', async () => {
            const out = gig ? await addLaneToGig(this.db, gig.id, name) : await createStandalone(this.db, { name });
            return { ...out, message: gig ? `Made ${out.lane.name} in ${gig.name}` : `Made ${out.record.name}` };
        }, { then: (out) => this._open(gig ? { kind: 'u', id: gig.id, lane: out.laneId } : { kind: 'u', id: out.record.id }) });
    }

    /** The new gig opens; the current gig stays what it was, and is named so nobody wonders. */
    async newGig() {
        const gig = await this.app._gigView?.newGig();
        if (!gig) return;
        const working = (this.records || []).find((r) => String(r.id) === String(readWorkingGig()));
        this.app.showNotification?.(`Made ${gig.name}${working ? `. The current gig is still ${working.name}` : ''}`, 'success');
        this._open({ kind: 'u', id: gig.id });
    }

    _withdraw(rec) { this._wsStale = true; return withdrawLatest(this.ws?.publications, rec); }

    async _detailAction(action, sel) {
        const { rec, lane } = sel;
        const db = this.db;
        const standalone = isStandalone(rec);
        // From the list over a map the gig opens on its map, as its name does.
        if (action === 'open') return this.app.navigate(routeFor({ id: rec.id, graph: this.app.currentView === 'gigs' && this.sel?.graph }));
        if (action === 'publish') { await publishWorkspace(this.app, standalone ? 'standalone' : 'gig', rec.id, rec); this._wsStale = true; return this.refresh(); }
        if (action === 'order') { this.app._setPlaylistSort?.([]); return this.refresh(); }
        if (action === 'download' || action === 'undownload') {
            const tracks = laneTrackIds(rec, lane || { isBpmRoll: true }).map((id) => this.byId.get(String(id))).filter(isLocalPlayable);
            const who = downloadKey(rec, lane);
            await (action === 'download' ? bring(this.app, tracks, who) : takeOff(this.app, tracks, who));
            return this.refresh();
        }
        if (action === 'show-collection') {
            const shown = collectionIds(laneTrackIds(rec, lane || { isBpmRoll: true }), await this.app._allTracks?.().catch(() => null));
            this.app.filterEngine?.setIds(shown, lane && !standalone ? `${rec.name} › ${lane.name}` : rec.name);
            return this.app.navigate({ view: 'collection' });
        }
        if (action === 'import-rb') return this.app._onImportRekordboxXml?.(rec.id);
        if (action === 'duplicate') return this.app._gigView?._duplicateGig(rec.id);
        if (action === 'prune') return this.app._gigView?._pruneBrokenGigTracks(rec.id);
        if (action === 'add-tracks') return this.app._gigView?._openTrackPicker(rec.id, (rec.playlists || []).indexOf(lane));
        if (action === 'new-playlist') return this.newPlaylist(rec.id);
        if (action === 'working') return writeWorkingGig(String(readWorkingGig()) === String(rec.id) ? null : rec.id);
        if (action === 'set-date') {
            const input = await workspaceDialog('Set date', `<label>Gig date<input type="date" name="date" value="${esc(rec.gigDate || '')}"></label>`, 'Save');
            if (!input) return;
            const date = String(input.get('date') || '').trim();
            if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return this.app.showNotification('Use a date like 2026-11-06', 'error');
            if (date === (rec.gigDate || '')) return;
            return this._edit('Set date', async () => ({ ...(await setRecordDate(db, rec.id, date || null)), message: date ? `Date set to ${dayText(date) || date}` : 'Date cleared' }));
        }
        if (action === 'rename') {
            const current = lane && !standalone ? lane.name : rec.name;
            const name = await renameInPlace(sel.field || sel.host?.querySelector('.pl-name'), current);
            if (!name || name === current) return;
            return this._edit('Rename', async () => ({ ...(lane && !standalone ? await renameLane(db, rec.id, lane.id, name) : await renameRecord(db, rec.id, name)), message: 'Renamed' }));
        }
        if (action === 'move-copy') {
            const pick = await chooseMoveOrCopy(this.records, { excludeId: rec.id, noGig: !standalone, withdrawable: standalone && inHandoff(this.ws?.publications, rec), notify: (m, t) => this.app.showNotification(m, t) });
            if (!pick) return;
            if (!pick.gigId) return this._edit('Make standalone', async () => ({ ...(await makeStandalone(db, rec.id, lane.id)), message: `${lane.name} is now its own playlist` }));
            const move = pick.mode === 'move';
            const gigName = pick.gigName;
            return this._edit(move ? 'Move to gig' : 'Copy to gig', async () => {
                if (move && pick.withdraw) await this._withdraw(rec);
                const out = !move ? await copyToGig(db, { gigId: rec.id, laneId: lane?.id }, pick.gigId)
                    : standalone ? await moveToGig(db, rec.id, pick.gigId) : await moveLaneToGig(db, { gigId: rec.id, laneId: lane.id }, pick.gigId);
                return { ...out, message: `${move ? 'Moved' : 'Copied'} to ${gigName}` };
            }, { then: (out) => this._open({ kind: 'u', id: pick.gigId, lane: out.laneId }) });
        }
        if (action === 'delete') {
            const whole = standalone || !lane;
            // Before the workspace is first read, whether a copy was sent isn't known; it would stay in the XML under this name.
            if (whole && this.ws?.unread) this.ws = await this._workspace(true);
            const sent = whole && inHandoff(this.ws?.publications, rec);
            const what = whole ? (standalone ? 'playlist' : 'gig') : 'playlist';
            const note = sent ? '<p>Its copy is still in the XML handoff, so this also withdraws it from there. Rekordbox’s own library isn’t touched.</p>' : '';
            const input = await workspaceDialog(`Delete ${what}`, `<p>Delete ${esc(whole ? rec.name : lane.name)}?</p>${note}`, 'Delete');
            if (!input) return;
            return this._edit('Delete', async () => {
                if (sent) await this._withdraw(rec);
                const out = whole ? await deleteRecord(db, rec.id) : await deleteLane(db, rec.id, lane.id);
                return { ...out, message: `Deleted ${whole ? rec.name : lane.name}` };
            }, {
                // Deleted from the list while something else is open, what is open stays.
                then: () => (String(this.sel?.id) !== String(rec.id) || (!whole && String(this.sel.lane) !== String(lane.id)) ? this.refresh()
                    : this._open(whole ? this._fallbackSelection(rec.id) : { kind: 'u', id: rec.id }, { replace: true })),
            });
        }
    }

    /** What to show once a record is gone: the first gig left. */
    _fallbackSelection(goneId) {
        const left = this.records.filter((r) => String(r.id) !== String(goneId));
        writeCurrentGig(null, { from: 'gigs' });
        return firstGigSelection(left) || {};
    }

    _bulkSource(rec, lane) {
        return { gigId: String(rec.id), laneId: String(lane.id), revision: Number(rec.revision || 0) };
    }

    _clearBulkSelection() {
        this.app._selectedTrackIds = new Set();
        this.app._lastSelectedIdx = null;
    }

    async _bulkAction(rec, lane, action, ids) {
        try {
            const out = await editPlaylistSelection(this.db, this._bulkSource(rec, lane), action, ids);
            if (!out?.changed) return null;
            undoToast(out.message, out.undo || null, { redo: out.redo, onUndone: () => this.refresh() });
            await this.refresh();
            return out;
        } catch (error) {
            if (error.code === 'ESTALE') this._clearBulkSelection();
            this.app.showNotification(`Edit playlist failed: ${error.message}`, 'error');
            await this.refresh();
            return null;
        }
    }

    /** ⌥↑ or ⌥↓ on a row: its track, or the selection it is in, one place up or down. The keyboard stays on the row. */
    _step(rec, lane, step, ids, id, held) {
        return this.steps.add(async () => {
            try {
                const out = await editPlaylistSelection(this.db, { gigId: String(rec.id), laneId: String(lane.id), revision: null }, step, ids);
                if (!out.changed) return;
                undoToast(out.message, out.undo, { redo: out.redo, onUndone: () => this.refresh() });
                this._stepped = String(id);
            } catch (error) { notSaved((...note) => this.app.showNotification(...note), error, () => this._step(rec, lane, step, ids, id)); }
            this.refresh(); // the next step waits for the save, not for Suggested
        }, { held });
    }

    async _bulkTransfer(rec, lane, move, ids) {
        // A copy is an add from here: the same picker, with New playlist… and the current gig first.
        if (!move) return this.app._addToPlaylist?.(ids, { title: 'Copy to playlist', from: { gigId: rec.id, laneId: lane.id } });
        const target = await choosePlaylistTarget(this.records, this._bulkSource(rec, lane), { move, dialog: workspaceDialog, working: readWorkingGig() });
        if (!target) return null;
        const targetRecord = this.records.find((record) => String(record.id) === String(target.gigId));
        try {
            const out = await transferPlaylistSelection(
                this.db,
                this._bulkSource(rec, lane),
                { ...target, revision: Number(targetRecord?.revision || 0) },
                ids,
                { move },
            );
            if (!out) return null;
            if (out.partial) {
                this.app.showNotification(out.message, 'error');
                await this.refresh();
                return out;
            }
            undoToast(out.message, out.undo || null, { redo: out.redo, onUndone: () => this.refresh() });
            await this.refresh();
            return out;
        } catch (error) {
            if (error.code === 'ESTALE') this._clearBulkSelection();
            this.app.showNotification(`${move ? 'Move' : 'Copy'} failed: ${error.message}`, 'error');
            await this.refresh();
            return null;
        }
    }

    // ── the right pane ──

    _track(id) {
        return this.byId.get(String(id)) || { id: String(id), title: 'Missing track', artist: '', _synthetic: true, _dim: 'Not in Collection' };
    }

    /** A Rekordbox member as a row: its Collection track when bound, else the XML's own title and artist. */
    _memberTrack(m, i, nodeId) {
        const bound = m?.libraryTrackId && this.byId.get(String(m.libraryTrackId));
        if (bound) return bound;
        const path = m?.localPath || '';
        return {
            id: `rb:${nodeId}:${i}`, title: m?.name || m?.title || 'Unresolved track', artist: m?.artist || '', album: m?.album || '', bpm: m?.bpm || null,
            local_path: path, availability: path ? 'local' : '', _synthetic: true,
            _dim: path ? '' : 'Not in Collection · no local file',
        };
    }

    async _renderDetail(host, route, stale) {
        const app = this.app;
        if (!route.id) { host.innerHTML = '<div class="empty-state pl-empty-detail"><p>Choose a playlist.</p></div>'; return; }
        if (route.kind === 'u') {
            const rec = this.records.find((r) => String(r.id) === String(route.id));
            if (!rec) { host.innerHTML = '<div class="empty-state"><p>This playlist is gone.</p></div>'; return; }
            const lane = route.lane ? findLane(rec, route.lane) : isStandalone(rec) ? firstTargetLane(rec) : null;
            if (route.lane && !lane) { host.innerHTML = '<div class="empty-state"><p>This playlist is gone.</p></div>'; return; }
            const ids = laneTrackIds(rec, lane || { isBpmRoll: true });
            let tracks = ids.map((id) => this._track(id));
            if (!lane || lane.isBpmRoll) tracks = [...tracks].sort((a, b) => (Number(a.bpm) || Infinity) - (Number(b.bpm) || Infinity));
            const standalone = isStandalone(rec);
            const whole = !lane;                              // a gig: all its tracks, each once
            // A listening copy changes nothing: no edits, no suggestions to add.
            const edits = supports('edits');
            const editable = Boolean(lane && !lane.isBpmRoll) && edits; // one playlist that takes tracks
            const inOrder = () => editable && !(app._playlistSort || []).length;
            const name = lane && !standalone ? lane.name : rec.name;
            // Back, Recent and the title name the place after what it shows: a gig's playlist with its gig ("NovHC › Wonky").
            app._currentGigName = lane && !standalone ? `${rec.name} › ${lane.name}` : rec.name;
            const gigHref = `#/gigs/${encodeURIComponent(rec.id)}`;
            const dateText = rec.gigDate ? esc(dayText(rec.gigDate) || rec.gigDate) : '';
            const dateHtml = edits ? ` · <button type="button" class="pl-date" data-act="set-date" title="Set date">${dateText || 'Add date'}</button>` : dateText ? ` · ${dateText}` : '';
            const type = standalone ? 'Playlist'
                : whole ? `Gig${dateHtml}`
                    : `<a class="pl-type-link" href="${gigHref}">${esc(rec.name)}</a>`;
            // A gig's sound issues read beside its count; a failed read leaves the line out.
            let meta = [];
            if (whole) {
                await app._ensureSoundCheckData?.().catch(() => null);
                if (stale()) return;
                const issues = tracks.filter((t) => !t._synthetic && app._trackHasSoundIssue?.(t)).length;
                if (issues) meta = [`${issues} sound ${issues === 1 ? 'issue' : 'issues'}`];
            }
            // Rename is also the name itself, Set date the gig's date (`renamable`, `datable`), and Add tracks… is
            // named beside Publish. ⋯ is the menu the gig or playlist has everywhere; on a phone Publish is there alone.
            const publishes = (whole || standalone) && supports('rekordbox');
            const menu = () => playlistMenuOf(rec, lane, { byId: this.byId, page: true, inOrder: inOrder() });
            const more = playlistMenuItems(menu().on, menu());
            const plus = editable && !lane.isBpmRoll ? '<button type="button" class="lp-action" data-act="add-tracks" aria-label="Add tracks…">Add tracks…</button>' : '';
            const publish = publishes && !this.phone ? `<button type="button" class="lp-action lp-icon" data-act="publish" aria-label="Publish to Rekordbox…" title="Publish to Rekordbox…">${ICONS.publish}</button>` : '';
            const chart = whole && !PHONE ? tempoButtonHtml(tracks) : '';
            // A new gig is not the current gig until this says so.
            const working = whole && edits ? workingButtonHtml(rec) : '';
            const actions = `${plus}${working}${chart}${publish}${this._sortHost(tracks)}${moreMenuHtml(more)}`;
            // Suggested: around the playlist, or the whole gig (its BPM playlist is the gig too).
            const suggested = edits;
            this._paintDetail(host, {
                suggested,
                type, name, tracks, actions, meta,
                // A playlist has an order of its own, edited here or not; a whole gig's, and a BPM playlist's, is by BPM.
                ownOrder: Boolean(lane && !lane.isBpmRoll),
                // The list isn't beside a phone's gig page, so its playlists are here.
                lanes: whole && this.phone ? gigPlaylistsHtml(this.list, route) : '',
                renamable: (whole && edits) || editable,
                source: (whole || standalone) && !this.ws?.unread ? sourceLine(rec, this.ws?.publications) : '',
                sourceOf: whole || standalone ? rec.id : null,
                derived: lane?.isBpmRoll,
                context: { key: `playlist:u:${rec.id}${lane ? `:${lane.id}` : ''}`, kind: 'playlist', label: name, route: routeFor(route) },
                playlist: {
                    ordered: editable,
                    gigContents: !standalone,
                    removable: editable,
                    source: editable ? { gigId: String(rec.id), laneId: String(lane.id) } : null,
                    bulk: editable ? {
                        run: (action, ids) => this._bulkAction(rec, lane, action, ids),
                        step: (step, ids, id, held) => this._step(rec, lane, step, ids, id, held),
                        transfer: (move, ids) => this._bulkTransfer(rec, lane, move, ids),
                    } : null,
                },
            });
            host.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => { b.closest('details')?.removeAttribute('open'); this._detailAction(b.dataset.act, { rec, lane, host }); }));
            // The heading's right-click and long press open the same menu as its ⋯.
            wirePlaylistRows(host.querySelector('.op-header'), {
                phone: this.phone, sheets: app.sheets, rows: '.op-header', list: false,
                at: menu, run: (id) => this._detailAction(id, { rec, lane, host }),
            });
            if (whole && !standalone) mountLeftOut(host.querySelector('[data-left-out]'), rec.id, { onCopy: (copy) => {
                const line = host.querySelector('.pl-source');
                if (line) { line.textContent = copyLine(copy); line.hidden = false; }
            } });
            if (whole && !PHONE) mountTempoChart(host, tracks);
            if (whole && edits) this._syncWorking(host);
            const inGig = host.querySelector('.pl-gig-playlists');
            this._wireRows(inGig);
            paintPlaylistBars(inGig, { records: this.records, app, stale });
            if (editable) this._wireEditing(host, rec, lane);
            if (suggested) {
                await mountPageSuggested(host.querySelector('[data-suggested]'), {
                    app, byId: this.byId, gigContents: !standalone, stale, lead: () => leadWidth(app._vt?.columns),
                    members: laneTrackIds(rec, lane || { isBpmRoll: true }),
                    target: name,
                    searchCandidates: editable && !standalone ? async (query) => {
                        const { all } = await app._searchRows();
                        return filteredWith(app.filterEngine, all, { search: query });
                    } : null,
                    addTo: editable ? (ids) => this.add(rec.id, lane.id, ids) : async (ids) => {
                        if (!rec.playlists?.some((p) => !p.isBpmRoll)) {
                            await this._detailAction('new-playlist', { rec, lane, host });
                            return null;
                        }
                        const choice = await choosePlaylistTarget([rec], {}, {
                            dialog: (_, html) => workspaceDialog(`Add to ${rec.name}`, html, 'Add'),
                        });
                        return choice && !stale() ? this.add(rec.id, choice.laneId, ids) : null;
                    },
                    context: { key: `suggested:u:${rec.id}${lane ? `:${lane.id}` : ''}`, kind: 'playlist', label: `Suggested · ${name}`, route: routeFor(route) },
                });
            }
            return;
        }
        // A Rekordbox playlist or folder: read-only, as Rekordbox has it (no adding, removing,
        // renaming or reordering); Copy to Unified makes a playlist or gig of it.
        const node = (this.ws?.nodes || []).find((n) => String(n.id) === String(route.id) && n.baseline);
        if (!node) {
            app._currentGigName = '';
            host.innerHTML = `<div class="empty-state"><p>${this.ws?.unread || this.ws?.error ? 'Rekordbox playlists unavailable' : 'This Rekordbox playlist isn’t in the latest import.'}</p></div>`;
            return;
        }
        app._currentGigName = node.baseline.name;
        const snapshot = (this.ws.snapshots || []).find((s) => s.id === node.snapshotId);
        const folder = node.baseline.kind === 'folder';
        let tracks = [];
        if (!folder) {
            const read = lateLoading(host, 'Loading…');
            const detail = await workspaceApi(`node/${encodeURIComponent(node.id)}`).catch(() => null).finally(read);
            if (stale()) return;
            tracks = (detail?.baselineTracks || []).map((m, i) => this._memberTrack(m, i, node.id));
        }
        const children = folder ? (this.ws.nodes || []).filter((n) => n.baseline && !n.missing && String(n.baseline.parent) === String(node.id)).sort((a, b) => (a.baseline.position ?? 0) - (b.baseline.position ?? 0)) : [];
        const lanes = folder ? `<section class="lp-section"><ul class="pl-lanes">${children.map((c) => `<li><a href="${href({ kind: 'rb', id: c.id })}">${esc(c.baseline.name)}</a><span class="pl-count">${c.baseline.kind === 'folder' ? '' : c.baseline.memberCount}</span></li>`).join('')}</ul></section>` : '';
        const inOrder = !(app._playlistSort || []).length;
        this._paintDetail(host, {
            type: folder ? 'Rekordbox folder' : 'Rekordbox playlist', name: node.baseline.name, tracks, lanes,
            source: rekordboxSourceLine(snapshot?.importedAt),
            actions: `<button type="button" class="lp-action" data-rb="copy">Copy to Unified</button>${folder ? '' : this._sortHost(tracks)}${folder ? '' : moreMenuHtml([['order', 'Playlist order', inOrder]])}`,
            context: { key: `playlist:rb:${node.id}`, kind: 'playlist', label: node.baseline.name, route: routeFor(route) },
            playlist: folder ? null : { removable: false, source: null, ordered: true },
            showTable: !folder, ownOrder: true,
        });
        host.querySelector('[data-act="order"]')?.addEventListener('click', (e) => { e.currentTarget.closest('details')?.removeAttribute('open'); app._setPlaylistSort?.([]); this.refresh(); });
        host.querySelector('[data-rb="copy"]')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; this._copyToUnified(node.id); });
    }

    /** Copy to Unified: a Rekordbox playlist or folder as a playlist or gig of its own, which opens. */
    async _copyToUnified(nodeId) {
        try {
            const out = await workspaceApi(`node/${encodeURIComponent(nodeId)}/copy-to-unified`, { use: 'baseline' });
            const missed = out.unresolved ? ` · ${out.unresolved} not in Collection, left out` : '';
            // Undo deletes the copy; redo writes the same record back.
            let copy = null;
            const remove = async () => { copy = (await deleteRecord(this.db, out.record.id)).record; };
            const restore = async () => { await saveGig(this.db, { ...copy, revision: 0 }); return { undo: remove, redo: restore }; };
            undoToast(`Copied to Unified${missed}`, remove, { redo: restore, onUndone: () => this.refresh() });
            this._open({ kind: 'u', id: out.record.id });
        } catch (error) { this.app.showNotification(`Copy to Unified failed: ${error.message}`, 'error'); }
    }

    /** The sort symbol's place beside ⋯: on a phone alone, where the table has no headings. */
    _sortHost(tracks) { return this.phone && tracks.length ? '<span class="pl-sort" data-pl-sort></span>' : ''; }

    /** `type` is HTML (the line above the name: a word, or a link to the gig); the rest is text. */
    _paintDetail(host, { type, name, tracks, actions, lanes = '', source, sourceOf = null, meta = [], derived = false, context, playlist, showTable = true, suggested = false, renamable = false, ownOrder = false }) {
        const app = this.app;
        // With no cover there is no empty square: the name moves left.
        const owned = tracks.filter((t) => !t._synthetic);
        const art = mosaicCovers(owned, 4).length ? `<div class="op-art">${coverMosaicHtml(owned, { max: 4 })}</div>` : '';
        host.innerHTML = `<div class="label-page object-page pl-page">
            <header class="op-header${art ? '' : ' pl-no-art'}">
                ${art}
                <div class="op-head-body">
                    <div class="op-type">${type}</div>
                    <h1 class="op-name">${renamable ? `<button type="button" class="pl-name" data-act="rename" title="Rename">${esc(name)}</button>` : esc(name)}${derived ? ' <span class="pl-derived">derived</span>' : ''}</h1>
                    ${source || sourceOf != null ? `<p class="pl-source"${sourceOf != null ? ` data-pl-source="${esc(sourceOf)}"` : ''}${source ? '' : ' hidden'}>${esc(source || '')}</p>` : ''}
                    <p class="pl-meta">${esc([tracksMeta(tracks), ...meta].join(' · '))}</p>
                    <div class="op-actions" data-op-actions>${actions}</div>
                </div>
            </header>
            <div data-left-out></div>
            ${lanes}
            ${showTable ? '<section class="lp-section op-tracks"><div class="op-tracks-host"></div></section>' : ''}
            ${suggested ? '<section class="lp-section pl-suggested" data-suggested hidden></section>' : ''}
        </div>`;
        dropArtWhenNoneLoads(host.querySelector('.op-header'));
        const rows = tracks, playable = tracks.filter(isLocalPlayable);
        app.mountListPlay?.(host.querySelector('[data-op-actions]'), playable, context, { position: 'afterbegin' });
        const tableHost = host.querySelector('.op-tracks-host');
        if (tableHost && !tracks.length) tableHost.innerHTML = '<div class="empty-state"><h3>No tracks yet</h3></div>';
        // A heading's sort is the page's too: ⋯ › Playlist order is ticked only while it holds.
        const sortHost = host.querySelector('[data-pl-sort]');
        const sort = sortHost && mountTrackSort(app, sortHost, { playlist: true, own: ownOrder ? 'Playlist order' : undefined });
        const onSort = () => {
            sort?.sync();
            const item = host.querySelector('.op-header [data-act="order"]'), checked = !(app._playlistSort || []).length;
            item?.setAttribute('role', checked ? 'menuitemcheckbox' : 'menuitem');
            if (checked) item?.setAttribute('aria-checked', 'true'); else item?.removeAttribute('aria-checked');
        };
        if (tableHost && tracks.length && app._renderTable) app._renderTable(rows, tableHost, { context, playlist: playlist && { ...playlist, onSort } });
        const at = this._onRow ? (app._lastRenderedOrdered || []).findIndex((t) => String(t.id) === this._onRow) : -1;
        this._onRow = null;
        if (at >= 0) {
            const scroller = host.closest('.main-scroll');
            if (scroller && this._keepScroll != null) scroller.scrollTop = this._keepScroll;
            app._vt?.focusRow?.(at);
            this._keepScroll = null; // the row's place, not where the page was
        }
        // What a drag out of this table started from, for the list's Copy and Move.
        // A row dragged out of Suggested is from no playlist.
        host.ondragstart = (e) => { this._dragSource = e.target?.closest?.('[data-suggested]') || !playlist?.source ? null : { ...playlist.source, ids: readTrackDrop(e)?.ids || [] }; };
        host.ondragend = () => { this._dragSource = null; };
    }

    _wireEditing(host, rec, lane) {
        const db = this.db;
        host.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-pl-remove]');
            if (!btn) return;
            e.stopPropagation();
            const id = btn.dataset.plRemove;
            this._edit('Remove', async () => ({ ...(await removeFromLane(db, rec.id, lane.id, [id])), message: `Removed from ${lane.name}` }));
        }, true);
        // On the table's host: a heading's sort draws the table again, and its rows still drag.
        const body = host.querySelector('.op-tracks-host');
        if (!body) return;
        const inRows = (e) => Boolean(e.target.closest?.('tbody'));
        const own = (source) => Boolean(source) && String(source.gigId) === String(rec.id) && String(source.laneId) === String(lane.id);
        // Rows reorder only in playlist order, and only where that changes something: under a sort a row dropped
        // back onto the table does nothing. Rows of another list are added.
        const landing = (e, ids) => {
            const row = this.app._tablePlaylistInOrder ? e.target.closest?.('tr[data-track-id]') : null;
            if (!row) return null;
            const after = onLowerHalf(row, e.clientY), to = trackLanding(lane.trackIds, ids, row.dataset.trackId, after);
            return to && { ...to, row, after };
        };
        body.addEventListener('dragover', (e) => {
            clearLine(body);
            if (!inRows(e) || !carriesTracks(e)) return;
            if (own(this._dragSource)) {
                const at = landing(e, this._dragSource.ids);
                if (!at) return;
                e.dataTransfer.dropEffect = 'move';
                showLine(body, at.row, at.after);
            }
            e.preventDefault();
        });
        body.addEventListener('dragleave', (e) => { if (!body.contains(e.relatedTarget)) clearLine(body); });
        body.addEventListener('drop', (e) => {
            const drop = inRows(e) ? readTrackDrop(e) : null;
            clearLine(body);
            if (!drop) return;
            e.preventDefault();
            if (own(drop.source)) {
                const at = landing(e, drop.ids);
                if (at) this._edit('Reorder', async () => ({ ...(await reorderLane(db, rec.id, lane.id, drop.ids, at.beforeId)), message: movedText(drop.ids) }));
            }
            else this.add(rec.id, lane.id, drop.ids);
        });
    }
}
