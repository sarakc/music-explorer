// The playlists screen, in two places (docs/guide/gigs-and-playlists.md).
// Collection › Playlists: on the left the Unified playlists and gigs, then the imported
// Rekordbox tree. Gigs: on the left the gigs, then the playlists without one. On the right,
// the same in both: the selection in the object-page layout with the Tracks table, sorted
// like any table, and in a gig a row of dots for each track's playlists.
// Rekordbox playlists are read-only and show what Rekordbox has (baselines);
// Unified ones are edited through unified-playlists.js, each edit with Undo.
// In Collection the filter applies too: the list keeps the playlists holding
// a matching track, and inside one the other tracks are dimmed and not played.
import { listGigs, createGig, seedDefaultGigLanes, saveGig, ensureLaneIds } from './gigs.js';
import { dayText } from './dates.js';
import { PHONE } from './phone.js';
import { dotLanes, dotMembership, dotToggle, litDotsCss } from './playlist-dots.js';
import { coverMosaicHtml } from './cover-art.js';
import { isLocalPlayable } from './player.js';
import { workspaceApi, workspaceDialog, publishWorkspace } from './playlists-workspace.js';
import { carriesTracks, readTrackDrop } from './track-drag.js';
import { undoToast } from './undo-toast.js';
import { serializeFilter } from './router.js';
import {
    choosePlaylistTarget, editPlaylistSelection, transferPlaylistSelection,
} from './playlist-bulk.js';
import {
    isStandalone, findLane, firstTargetLane, laneTrackIds, playlistList, sourceLine, rekordboxSourceLine,
    latestPublication, inHandoff, orderGigs, createStandalone, renameRecord, renameLane, deleteRecord, deleteLane,
    moveToGig, copyToGig, moveLaneToGig, makeStandalone, addToLane, removeFromLane, reorderLane,
    addLaneToGig, setRecordDate, dropBetweenLanes, reorderIds,
} from './unified-playlists.js';
import { escapeHtml as esc } from './html.js';
import { supports } from './capabilities.js';

const LAST_KEYS = { playlists: 'umm.playlistsLast', gigs: 'umm.gigsLast' };
const CHIPS = [['all', 'All'], ['unified', 'Unified'], ['rekordbox', 'Rekordbox']];

const DIM = 'Not in the filter';

/** Which screen a route is on: Gigs (gigs and the playlists without one) or Collection › Playlists. */
export const scopeOf = (route) => (route?.view === 'gigs' ? 'gigs' : 'playlists');
/** What a route selects, on either screen: `{ kind, id, lane? }`, or `{}` for nothing. */
export function selectionOf(route) {
    if (!route?.id) return {};
    return { kind: scopeOf(route) === 'gigs' ? 'u' : route.kind, id: route.id, ...(route.lane ? { lane: route.lane } : {}) };
}
/** The route that selects `sel` on a screen; Collection's keeps its filter. */
export function routeFor(scope, sel = {}, filter = null) {
    if (scope !== 'gigs') return { view: 'playlists', ...sel, ...(filter ? { filter } : {}) };
    return { view: 'gigs', ...(sel.id ? { id: sel.id, ...(sel.lane ? { lane: sel.lane } : {}) } : {}) };
}
/** Where `#/gigs` opens: the selection last open there while it still exists, else the first gig, else the first loose playlist. */
export function firstGigSelection(records, last = null) {
    const list = records || [];
    const kept = last?.id && list.find((r) => String(r.id) === String(last.id));
    if (kept) return { kind: 'u', id: String(kept.id), ...(last.lane && findLane(kept, last.lane) ? { lane: String(last.lane) } : {}) };
    const first = orderGigs(list).all[0] || list.find(isStandalone);
    return first ? { kind: 'u', id: String(first.id) } : null;
}

const href = (item, scope = 'playlists') => {
    const lane = item.kind === 'u' && item.laneId && !item.folder ? `/${encodeURIComponent(item.laneId)}` : '';
    return scope === 'gigs' ? `#/gigs/${encodeURIComponent(item.id)}${lane}` : `#/playlists/${item.kind}/${encodeURIComponent(item.id)}${lane}`;
};
/** Is this list row the selected route? A gig by its record alone, a gig's playlist by its id, a standalone by either. */
export function isSelectedRow(item, route) {
    if (!route?.id || item.kind !== route.kind || String(item.id) !== String(route.id)) return false;
    if (item.folder) return !route.lane;
    if (item.kind === 'rb') return true;
    return route.lane ? String(item.laneId) === String(route.lane) : !item.inGig;
}

/** Track count and time: "12 tracks · 1 h 4 min". */
export function tracksMeta(tracks) {
    const secs = tracks.reduce((sum, t) => sum + (Number(t?.duration) > 0 ? Number(t.duration) : 0), 0);
    const n = `${tracks.length.toLocaleString()} track${tracks.length === 1 ? '' : 's'}`;
    if (!secs) return n;
    const h = Math.floor(secs / 3600), m = Math.round((secs % 3600) / 60);
    return `${n} · ${h ? `${h} h ${m} min` : `${m} min`}`;
}

// A gig's BPM playlist has no row: it is the gig's tracks sorted by BPM, which is how the gig opens.
const listed = (items) => (items || []).filter((item) => !item.derived);

function rowHtml(item, route, expanded, depth = 0, suffix = '', scope = 'playlists') {
    const selected = isSelectedRow(item, route);
    const key = `${item.kind}:${item.id}`;
    const lane = item.kind === 'u' && !item.folder && item.laneId;
    const drop = lane ? ` data-drop="${esc(item.id)}|${esc(item.laneId)}" data-lane="${esc(item.laneId)}"` : '';
    const open = item.folder && expanded.has(key);
    const caret = item.folder ? `<button type="button" class="pl-caret" data-toggle="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'} ${esc(item.name)}">›</button>` : '<span class="pl-caret-gap"></span>';
    const row = `<div class="pl-row${selected ? ' is-selected' : ''}" style="--depth:${depth}"${drop}>${caret}<a class="pl-name" href="${href(item, scope)}${esc(suffix)}"${selected ? ' aria-current="page"' : ''}>${esc(item.name)}</a><span class="pl-count">${item.kind === 'rb' && item.folder ? '' : item.count.toLocaleString()}</span></div>`;
    const kids = listed(item.children);
    const children = open && kids.length ? `<ul>${kids.map((c) => rowHtml(c, route, expanded, depth + 1, suffix, scope)).join('')}</ul>` : '';
    return `<li>${row}${children}</li>`;
}

/** The left pane. `list` is playlistList(); groups collapse independently.
 *  `suffix` (`?f=…`) keeps the Collection filter on each playlist's link.
 *  `scope` gigs lists the gigs, then the playlists without one, and no Rekordbox; nor does
 *  a library without Rekordbox (`rekordbox`, capabilities.js), which has no chips either. */
export function listPaneHtml(list, { route, expanded = new Set(), chip = 'all', query = '', collapsed = {}, rekordboxError = '', filtered = false, suffix = '', scope = 'playlists', rekordbox = supports('rekordbox') } = {}) {
    const EMPTY = { unified: 'No playlists yet', gigs: 'No gigs yet', loose: '' };
    const group = (id, label, items, actions = '') => {
        if (items == null) return '';
        const none = query || filtered ? 'No matches' : id in EMPTY ? EMPTY[id] : rekordboxError || 'Import a Rekordbox XML in Tools › Rekordbox';
        const body = items.length ? `<ul class="pl-tree">${items.map((i) => rowHtml(i, route, expanded, 0, suffix, scope)).join('')}</ul>` : none ? `<p class="pl-empty">${none}</p>` : '';
        return `<details class="pl-group" data-group="${id}"${collapsed[id] ? '' : ' open'}><summary>${label}</summary>${actions}${body}</details>`;
    };
    const newGig = '<button type="button" class="link-chip chip-sm" data-new-gig>New gig</button>';
    const newPlaylist = '<button type="button" class="link-chip chip-sm" data-new-playlist>New playlist</button>';
    if (scope === 'gigs') {
        const all = list.unified || [];
        return `${group('gigs', 'Gigs', all.filter((i) => i.folder), `<div class="pl-group-actions">${newGig}</div>`)}
        ${group('loose', 'Playlists', all.filter((i) => !i.folder), `<div class="pl-group-actions">${newPlaylist}</div>`)}`;
    }
    const unified = group('unified', 'Unified', list.unified, `<div class="pl-group-actions">${newPlaylist}${newGig}</div>`);
    if (!rekordbox) return unified;
    const chips = CHIPS.map(([id, label]) => `<button type="button" class="pl-chip${chip === id ? ' is-on' : ''}" data-chip="${id}" aria-pressed="${chip === id}">${label}</button>`).join('');
    return `<div class="pl-tools"><div class="pl-chips" role="group" aria-label="Show">${chips}</div></div>
        ${unified}
        ${group('rekordbox', 'Rekordbox', list.rekordbox)}`;
}

/** The list while a filter is active: a playlist stays when `holds` says it
 *  has a matching track; a gig or folder stays while any of its playlists does. */
export function keepMatching(items, holds) {
    return (items || []).flatMap((item) => {
        if (!item.folder) return holds(item) ? [item] : [];
        const children = keepMatching(item.children, holds);
        return children.length ? [{ ...item, children }] : [];
    });
}

/** Rows for the open playlist: tracks outside the filter are dimmed copies
 *  (the cached track objects are never touched); Play takes the matching ones. */
export function filteredRows(tracks, matchIds) {
    if (!matchIds) return { rows: tracks, playable: tracks.filter(isLocalPlayable) };
    const hit = (t) => matchIds.has(String(t.id));
    return {
        rows: tracks.map((t) => (hit(t) ? t : { ...t, _dim: t._dim || DIM })),
        playable: tracks.filter((t) => hit(t) && isLocalPlayable(t)),
    };
}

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

const allFolderKeys = (list) => {
    const out = [];
    const walk = (items) => { for (const i of items || []) if (i.folder) { out.push(`${i.kind}:${i.id}`); walk(i.children); } };
    walk(list.unified); walk(list.rekordbox);
    return out;
};

/** Choose a gig in a small dialog; Move offers to withdraw a copy still in the XML. */
export async function chooseGig(records, { title, excludeId = null, withdrawable = false, notify = null } = {}) {
    const gigs = orderGigs(records).all.filter((g) => String(g.id) !== String(excludeId));
    if (!gigs.length) { notify?.('Make a gig first.', 'info'); return null; }
    const options = gigs.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.gigDate ? ` · ${esc(g.gigDate)}` : ''}</option>`).join('');
    const withdraw = withdrawable ? '<label><input type="checkbox" name="withdraw" checked> Also remove it from the Playlists folder</label>' : '';
    const input = await workspaceDialog(title, `<label>Gig<select name="gig">${options}</select></label>${withdraw}`, title.replace('…', ''));
    return input ? { gigId: input.get('gig'), gigName: gigs.find((g) => String(g.id) === input.get('gig'))?.name || 'gig', withdraw: input.has('withdraw') } : null;
}

async function withdrawLatest(publications, rec) {
    const pub = latestPublication(publications, rec);
    if (!pub) return;
    const preview = await workspaceApi('publish/preview', { historyId: pub.id, withdraw: true });
    await workspaceApi('publish/commit', { token: preview.token, allowOmissions: true });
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

/** The ⋯ menu: `[id, label, shown = true, checked = false]` rows; '' when none show. */
export function moreMenuHtml(items) {
    const rows = (items || []).filter(([, , on = true]) => on);
    if (!rows.length) return '';
    return `<details class="pl-more"><summary class="lp-action" aria-label="More">⋯</summary><div class="pl-menu" role="menu">${rows.map(([id, label, , checked = false]) => `<button type="button" role="${checked ? 'menuitemcheckbox' : 'menuitem'}"${checked ? ' aria-checked="true"' : ''} data-act="${esc(id)}">${esc(label)}</button>`).join('')}</div></details>`;
}

const readLocal = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
const cssEscape = (value) => String(value).replace(/["\\]/g, '\\$&');
const writeLocal = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* a preference only */ } };

// The Rekordbox workspace takes seconds to read, so a drawn screen never waits for it twice.
const WORKSPACE_FRESH_MS = 30000;
// `unread`: nothing is known about Rekordbox yet, so nothing is said about it.
const emptyWorkspace = () => ({ nodes: [], publications: [], snapshots: [], unread: true });

export default class PlaylistsView {
    constructor({ app }) {
        this.app = app;
        this.expanded = new Set();
        this.closed = new Set();
        this.chip = 'all';
        this.collapsed = readLocal('umm.playlistsGroups', {});
        this.generation = 0;
    }

    get db() { return this.app.integrationManager?.database; }

    /**
     * The Rekordbox workspace (its playlists, and what was published). The first draw of
     * Collection › Playlists waits for it. After that, and always on Gigs, the screen draws
     * from the last read; an older read is made again in the background and `_workspaceLanded`
     * shows what changed.
     */
    async _workspace(wait) {
        const kept = this._ws;
        if (kept && !this._wsStale && Date.now() - kept.at < WORKSPACE_FRESH_MS) return kept.data;
        if (!this._wsRead) {
            this._wsStale = false;
            this._wsRedraw = false;
            this._wsRead = workspaceApi('workspace')
                .catch((error) => ({ error: error.message, nodes: [], publications: [], snapshots: [] }))
                .then((data) => {
                    const text = JSON.stringify(data);
                    const changed = this._ws?.text !== text;
                    this._ws = { data, text, at: Date.now() };
                    this._wsRead = null;
                    if (changed && this._wsRedraw) this._workspaceLanded(data);
                    return data;
                });
        }
        if (!kept && wait) return this._wsRead;
        this._wsRedraw = true;
        return kept ? kept.data : emptyWorkspace();
    }

    /** A background read brought something new: Gigs shows only its source line; Playlists lists it, so it draws again. */
    _workspaceLanded(data) {
        const view = this.app.currentView;
        if (view === 'playlists') return this.refresh();
        if (view !== 'gigs') return undefined;
        this.ws = data;
        const line = document.querySelector('#contentArea [data-pl-source]');
        const rec = line && (this.records || []).find((r) => String(r.id) === line.dataset.plSource);
        if (!rec) return undefined;
        line.textContent = sourceLine(rec, data.publications) || '';
        line.hidden = !line.textContent;
        return undefined;
    }

    async render(contentArea, route = { view: 'playlists' }) {
        const app = this.app;
        const scope = scopeOf(route);
        const gigsScope = scope === 'gigs';
        this.scope = scope;
        const sel = selectionOf(route);
        if (!gigsScope) {
            if (!sel.id) {
                const last = readLocal(LAST_KEYS.playlists, null);
                if (last?.kind && last.id) return this._open(last, { replace: true });
            } else writeLocal(LAST_KEYS.playlists, sel);
        }
        const generation = ++this.generation;
        const stale = () => generation !== this.generation || app.currentView !== (gigsScope ? 'gigs' : 'playlists');
        document.getElementById('viewTitle').textContent = gigsScope ? 'Gigs' : 'Collection';
        document.getElementById('viewSubtitle').textContent = '';
        // A `saved:` link resolves its rules first, as on Tracks. Gigs has no filter.
        if (!gigsScope) await app._prepareRulesPass?.();
        const engine = gigsScope ? null : app.filterEngine;
        // The search field's text filters playlists by name; the rest of the filter keeps those holding a matching track.
        this.query = engine?.state?.search || '';
        const filtering = !!engine?.hasActiveFiltersExcept?.('search');
        // `#/gigs` alone needs only the records to know which gig to open.
        if (gigsScope && !sel.id) {
            const first = firstGigSelection(await listGigs(this.db).catch(() => []), readLocal(LAST_KEYS.gigs, null));
            if (stale()) return;
            if (first) return this._open(first, { replace: true });
        }
        const [listedRecords, ws, all, raw] = await Promise.all([
            listGigs(this.db).catch(() => []),
            this._workspace(!gigsScope),
            app._allTracks().catch(() => []),
            app._unfilteredTracksById?.().catch(() => null),
            app._membershipIndex?.().catch(() => null),
        ]);
        if (stale()) return;
        let records = listedRecords;
        if (gigsScope && sel.id) writeLocal(LAST_KEYS.gigs, sel);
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
        this.records = records; this.ws = ws; this.route = route; this.sel = sel;
        // Merged duplicates keep one id; a playlist may hold another member of the pair.
        this.byId = new Map([...(raw || new Map())].map(([id, t]) => [String(id), t]));
        for (const t of all || []) this.byId.set(String(t.id), t);
        this.matchIds = filtering ? new Set(engine.applyFiltersExcept([...this.byId.values()], 'search').map((t) => String(t.id))) : null;
        const unifiedOnly = gigsScope || !supports('rekordbox');
        let list = playlistList({ records, nodes: unifiedOnly ? [] : ws.nodes, publications: ws.publications, legacyGigNames: ws.legacyGigNames || [], chip: unifiedOnly ? 'unified' : this.chip, query: this.query });
        if (this.matchIds) {
            const rbMembers = list.rekordbox ? await this._rekordboxMembers(ws) : new Map();
            if (stale()) return;
            const byRecord = new Map(records.map((r) => [String(r.id), r]));
            const hit = (ids) => (ids || []).some((id) => this.matchIds.has(String(id)));
            const holds = (item) => {
                if (item.kind === 'rb') return !rbMembers || hit(rbMembers.get(String(item.id)));
                const rec = byRecord.get(String(item.id));
                return Boolean(rec) && hit(laneTrackIds(rec, findLane(rec, item.laneId)));
            };
            list = { ...list, unified: list.unified && keepMatching(list.unified, holds), rekordbox: list.rekordbox && keepMatching(list.rekordbox, holds) };
        }
        const tracks = all || [];
        if (!gigsScope) {
            app._renderCollectionHeader?.('playlists', {
                allTracks: tracks,
                filtered: this.matchIds ? tracks.filter((t) => this.matchIds.has(String(t.id))) : tracks,
                options: engine?.getNarrowedOptions?.(tracks) || {},
                unit: 'tracks',
            });
        }
        const f = serializeFilter(engine?.state);
        this.suffix = f ? `?f=${f}` : '';
        // The selection's folders open themselves unless they were closed by hand; a search opens every match.
        for (const key of selectionFolders(sel, ws.nodes)) if (!this.closed.has(key)) this.expanded.add(key);
        const open = this.query ? new Set([...this.expanded, ...allFolderKeys(list)]) : this.expanded;
        const previousList = contentArea.querySelector('.pl-list');
        const listScroll = previousList?.scrollTop || 0;
        // The same selection drawn again (an edit, an undo) stays where it was scrolled.
        const selKey = `${scope}:${sel.kind || ''}:${sel.id || ''}:${sel.lane || ''}`;
        const scroller = contentArea.closest?.('.main-scroll') || null;
        const keepScroll = previousList && this._drawnKey === selKey && scroller ? scroller.scrollTop : null;
        this._drawnKey = selKey;
        contentArea.innerHTML = `<div class="pl-view" data-scope="${scope}"><style data-pl-lit></style><nav class="pl-list" aria-label="${gigsScope ? 'Gigs' : 'Playlists'}">${listPaneHtml(list, { route: sel, expanded: open, chip: this.chip, query: this.query, collapsed: this.collapsed, rekordboxError: ws.error ? 'Rekordbox playlists unavailable' : '', filtered: !!this.matchIds, suffix: this.suffix, scope })}</nav><section class="pl-detail" data-pl-detail></section></div>`;
        contentArea.querySelector('.pl-list').scrollTop = listScroll;
        this._wireList(contentArea);
        await this._renderDetail(contentArea.querySelector('[data-pl-detail]'), sel, stale);
        if (keepScroll != null && !stale()) scroller.scrollTop = keepScroll;
    }

    /** Open a selection (`{ kind, id, lane? }`) on the screen in view; Collection's keeps its filter in the hash. */
    _open(sel, opts) {
        return this.app.navigate(routeFor(this.scope, sel, this.app.filterEngine?.state), opts);
    }

    /** Library track ids in each imported Rekordbox playlist, one read per import.
     *  Null when unreadable: the Rekordbox group then shows unfiltered, never empty. */
    async _rekordboxMembers(ws) {
        const key = (ws?.snapshots || []).map((snap) => snap.id).join('|');
        if (this._rbMembers?.key !== key) {
            const read = workspaceApi('members').then((d) => new Map(Object.entries(d?.members || {}))).catch(() => { this._rbMembers = null; return null; });
            this._rbMembers = { key, read };
        }
        return this._rbMembers.read;
    }

    refresh() {
        const area = document.getElementById('contentArea');
        const view = this.app.currentView;
        if (area && (view === 'playlists' || view === 'gigs')) return this.render(area, this.app._route?.view === view ? this.app._route : { view });
    }

    _wireList(root) {
        const list = root.querySelector('.pl-list');
        list.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => { this.chip = b.dataset.chip; this.refresh(); }));
        list.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
            const key = b.dataset.toggle;
            if (b.getAttribute('aria-expanded') === 'true') { this.expanded.delete(key); this.closed.add(key); } else { this.expanded.add(key); this.closed.delete(key); }
            this.refresh();
        }));
        list.querySelectorAll('details.pl-group').forEach((d) => d.addEventListener('toggle', () => { this.collapsed[d.dataset.group] = !d.open; writeLocal('umm.playlistsGroups', this.collapsed); }));
        list.querySelector('[data-new-playlist]')?.addEventListener('click', () => this.newPlaylist());
        list.querySelector('[data-new-gig]')?.addEventListener('click', () => this.newGig());
        // Dropping rows on a Unified playlist adds them to it. From another playlist of the
        // same gig that is Copy, and Move with ⇧ held (gig membership spec, drag between playlists).
        const lit = root.querySelector('style[data-pl-lit]');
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
            // A playlist's row marks its dots in the table.
            row.addEventListener('mouseenter', () => { if (lit) lit.textContent = litDotsCss(row.dataset.lane); });
            row.addEventListener('mouseleave', () => { if (lit) lit.textContent = ''; });
        });
    }

    // ── writes ──

    async _edit(label, run, { then = null } = {}) {
        try {
            const out = await run();
            if (!out) return null;
            undoToast(out.message || label, out.undo || null, { redo: out.redo, onUndone: () => this.refresh() });
            if (then) await then(out); else await this.refresh();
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

    /** A dot clicked: the tracks go into, or come out of, that playlist of the gig. */
    _toggleDot(rec, { ids, laneId, on }) {
        const name = findLane(rec, laneId)?.name || 'playlist';
        const n = ids.length > 1 ? `${ids.length} ` : '';
        return this._edit(on ? 'Add to playlist' : 'Remove', async () => {
            const out = on ? await addToLane(this.db, rec.id, laneId, ids) : await removeFromLane(this.db, rec.id, laneId, ids);
            return { ...out, message: on ? `Added ${n}to ${name}` : `Removed ${n}from ${name}` };
        });
    }

    add(gigId, laneId, ids) {
        return this._edit('Add to playlist', async () => {
            const out = await addToLane(this.db, gigId, laneId, ids);
            const name = out.lane?.name || 'playlist';
            const head = out.added.length ? `Added ${out.added.length} to ${name}` : `Already in ${name}`;
            return { ...out, message: out.skipped && out.added.length ? `${head} · ${out.skipped} already there` : head };
        });
    }

    async newPlaylist() {
        const input = await workspaceDialog('New playlist', '<label>Name<input name="name" required autofocus></label>', 'Create');
        if (!input) return;
        await this._edit('New playlist', async () => {
            const out = await createStandalone(this.db, { name: input.get('name') });
            return { ...out, message: `Made ${out.record.name}` };
        }, { then: (out) => this._open({ kind: 'u', id: out.record.id }) });
    }

    async newGig() {
        const values = await this.app._gigView?._openCreateGigModal?.();
        if (!values) return;
        try {
            const gig = await createGig(this.db, values);
            await seedDefaultGigLanes(this.db, gig.id);
            this._open({ kind: 'u', id: gig.id });
        } catch (error) { this.app.showNotification(`Could not make the gig: ${error.message}`, 'error'); }
    }

    _pickGig(title, opts = {}) { return chooseGig(this.records, { title, ...opts, notify: (m, t) => this.app.showNotification(m, t) }); }

    _withdraw(rec) { this._wsStale = true; return withdrawLatest(this.ws?.publications, rec); }

    async _detailAction(action, sel) {
        const { rec, lane } = sel;
        const db = this.db;
        const standalone = isStandalone(rec);
        if (action === 'publish') { await publishWorkspace(this.app, standalone ? 'standalone' : 'gig', rec.id, rec); this._wsStale = true; return this.refresh(); }
        if (action === 'order') { this.app._setPlaylistSort?.([]); return this.refresh(); }
        if (action === 'show-collection') {
            this.app.filterEngine?.setIds(laneTrackIds(rec, lane || { isBpmRoll: true }), lane && !standalone ? `${rec.name} › ${lane.name}` : rec.name);
            return this.app.navigate({ view: 'collection' });
        }
        if (action === 'import-rb') return this.app._onImportRekordboxXml?.(rec.id);
        if (action === 'duplicate') return this.app._gigView?._duplicateGig(rec.id);
        if (action === 'prune') return this.app._gigView?._pruneBrokenGigTracks(rec.id);
        if (action === 'add-tracks') return this.app._gigView?._openTrackPicker(rec.id, (rec.playlists || []).indexOf(lane));
        if (action === 'new-playlist') {
            const input = await workspaceDialog('New playlist', '<label>Name<input name="name" required autofocus></label>', 'Create');
            if (!input) return;
            return this._edit('New playlist', async () => {
                const out = await addLaneToGig(db, rec.id, input.get('name'));
                return { ...out, message: `Made ${out.lane.name}` };
            }, { then: (out) => this._open({ kind: 'u', id: rec.id, lane: out.laneId }) });
        }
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
            const input = await workspaceDialog('Rename', `<label>Name<input name="name" required value="${esc(current)}"></label>`, 'Rename');
            if (!input) return;
            return this._edit('Rename', async () => ({ ...(lane && !standalone ? await renameLane(db, rec.id, lane.id, input.get('name')) : await renameRecord(db, rec.id, input.get('name'))), message: 'Renamed' }));
        }
        if (action === 'standalone') {
            return this._edit('Make standalone', async () => ({ ...(await makeStandalone(db, rec.id, lane.id)), message: `${lane.name} is now its own playlist` }));
        }
        if (action === 'move' || action === 'copy') {
            const move = action === 'move';
            const pick = await this._pickGig(move ? 'Move to gig…' : 'Copy to gig…', { excludeId: rec.id, withdrawable: move && standalone && inHandoff(this.ws?.publications, rec) });
            if (!pick) return;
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
            const sent = whole && inHandoff(this.ws?.publications, rec);
            const what = whole ? (standalone ? 'playlist' : 'gig') : 'playlist';
            const note = sent ? '<p>Its copy is still in the XML handoff, so this also withdraws it from there. Rekordbox’s own library isn’t touched.</p>' : '';
            const input = await workspaceDialog(`Delete ${what}`, `<p>Delete ${esc(whole ? rec.name : lane.name)}?</p>${note}`, 'Delete');
            if (!input) return;
            return this._edit('Delete', async () => {
                if (sent) await this._withdraw(rec);
                const out = whole ? await deleteRecord(db, rec.id) : await deleteLane(db, rec.id, lane.id);
                return { ...out, message: `Deleted ${whole ? rec.name : lane.name}` };
            }, { then: () => this._open(whole ? this._fallbackSelection(rec.id) : { kind: 'u', id: rec.id }, { replace: true }) });
        }
    }

    /** What to show once a record is gone: on Gigs the first gig left, in Collection any other record. */
    _fallbackSelection(goneId) {
        const left = this.records.filter((r) => String(r.id) !== String(goneId));
        try { localStorage.removeItem(LAST_KEYS[this.scope]); } catch (_) { /* preference only */ }
        if (this.scope === 'gigs') return firstGigSelection(left) || {};
        return left[0] ? { kind: 'u', id: left[0].id } : {};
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

    async _bulkTransfer(rec, lane, move, ids) {
        const target = await choosePlaylistTarget(this.records, this._bulkSource(rec, lane), { move, dialog: workspaceDialog });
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
            if (lane?.isBpmRoll) tracks = [...tracks].sort((a, b) => (Number(a.bpm) || Infinity) - (Number(b.bpm) || Infinity));
            const standalone = isStandalone(rec);
            const whole = !lane;                              // a gig: all its tracks, each once
            const editable = Boolean(lane && !lane.isBpmRoll); // one playlist that takes tracks
            const inOrder = editable && !(app._playlistSort || []).length;
            const name = lane && !standalone ? lane.name : rec.name;
            if (!standalone) app._currentGigName = name;
            const gigHref = `${this.scope === 'gigs' ? '#/gigs/' : '#/playlists/u/'}${encodeURIComponent(rec.id)}${esc(this.suffix || '')}`;
            const type = standalone ? 'Playlist'
                : whole ? `Gig${rec.gigDate ? ` · ${esc(dayText(rec.gigDate) || rec.gigDate)}` : ''}`
                    : `<a class="pl-type-link" href="${gigHref}">${esc(rec.name)}</a>`;
            // A gig's sound issues read beside its count; a failed read leaves the line out.
            let chips = [];
            if (whole) {
                await app._ensureSoundCheckData?.().catch(() => null);
                if (stale()) return;
                const issues = tracks.filter((t) => !t._synthetic && app._trackHasSoundIssue?.(t)).length;
                if (issues) chips = [`${issues} sound ${issues === 1 ? 'issue' : 'issues'}`];
            }
            const more = (whole ? [
                ['new-playlist', 'New playlist'], ['rename', 'Rename'], ['set-date', 'Set date'], ['show-collection', 'Show in Collection'],
                ['import-rb', 'Update from Rekordbox', supports('rekordbox')], ['duplicate', 'Duplicate'], ['prune', 'Prune broken tracks'], ['delete', 'Delete'],
            ] : [
                ['add-tracks', 'Add tracks…', editable],
                ['rename', 'Rename', editable],
                ['order', 'Playlist order', editable, inOrder],
                ['standalone', 'Make standalone', editable && !standalone],
                ['move', 'Move to gig…', editable],
                ['copy', 'Copy to gig…', editable],
                ['publish', 'Publish gig to Rekordbox…', !standalone && supports('rekordbox')],
                ['delete', 'Delete', editable],
            ]).filter(([, , on = true]) => on);
            const publish = (whole || standalone) && supports('rekordbox') ? '<button type="button" class="lp-action" data-act="publish">Publish to Rekordbox…</button>' : '';
            const actions = `${publish}${moreMenuHtml(more)}`;
            const dots = standalone ? null : { lanes: dotLanes(rec), held: dotMembership(rec), interactive: !PHONE };
            this._paintDetail(host, {
                type, name, tracks, actions, chips,
                source: (whole || standalone) && !this.ws?.unread ? sourceLine(rec, this.ws?.publications) : '',
                sourceOf: whole || standalone ? rec.id : null,
                derived: lane?.isBpmRoll,
                context: { key: `playlist:u:${rec.id}${lane ? `:${lane.id}` : ''}`, kind: 'playlist', label: name, route: routeFor(this.scope, route) },
                playlist: {
                    // A gig playlist's own dot takes a track out; only a playlist without a gig keeps ×.
                    removable: editable && standalone,
                    ordered: editable,
                    dots,
                    source: editable ? { gigId: String(rec.id), laneId: String(lane.id) } : null,
                    bulk: editable ? {
                        run: (action, ids) => this._bulkAction(rec, lane, action, ids),
                        transfer: (move, ids) => this._bulkTransfer(rec, lane, move, ids),
                    } : null,
                },
            });
            host.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => { b.closest('details')?.removeAttribute('open'); this._detailAction(b.dataset.act, { rec, lane }); }));
            if (editable) this._wireEditing(host, rec, lane);
            if (dots?.interactive) this._wireDots(host, rec, dots.held);
            return;
        }
        const node = (this.ws?.nodes || []).find((n) => String(n.id) === String(route.id) && n.baseline);
        if (!node) { host.innerHTML = '<div class="empty-state"><p>This Rekordbox playlist isn’t in the latest import.</p></div>'; return; }
        const snapshot = (this.ws.snapshots || []).find((s) => s.id === node.snapshotId);
        const folder = node.baseline.kind === 'folder';
        let tracks = [];
        if (!folder) {
            const detail = await workspaceApi(`node/${encodeURIComponent(node.id)}`).catch(() => null);
            if (stale()) return;
            tracks = (detail?.baselineTracks || []).map((m, i) => this._memberTrack(m, i, node.id));
        }
        const children = folder ? (this.ws.nodes || []).filter((n) => n.baseline && !n.missing && String(n.baseline.parent) === String(node.id)).sort((a, b) => (a.baseline.position ?? 0) - (b.baseline.position ?? 0)) : [];
        const lanes = folder ? `<section class="lp-section"><ul class="pl-lanes">${children.map((c) => `<li><a href="#/playlists/rb/${encodeURIComponent(c.id)}${esc(this.suffix || '')}">${esc(c.baseline.name)}</a><span class="pl-count">${c.baseline.kind === 'folder' ? '' : c.baseline.memberCount}</span></li>`).join('')}</ul></section>` : '';
        const inOrder = !(app._playlistSort || []).length;
        this._paintDetail(host, {
            type: folder ? 'Rekordbox folder' : 'Rekordbox playlist', name: node.baseline.name, tracks, lanes,
            source: rekordboxSourceLine(snapshot?.importedAt),
            actions: `<button type="button" class="lp-action" data-rb="copy">Copy to Unified</button><button type="button" class="lp-action" data-rb="open">Open in Tools › Rekordbox</button>${folder ? '' : moreMenuHtml([['order', 'Playlist order', true, inOrder]])}`,
            context: { key: `playlist:rb:${node.id}`, kind: 'playlist', label: node.baseline.name, route: routeFor('playlists', route) },
            playlist: folder ? null : { removable: false, source: null, ordered: true },
            showTable: !folder,
        });
        host.querySelector('[data-act="order"]')?.addEventListener('click', (e) => { e.currentTarget.closest('details')?.removeAttribute('open'); app._setPlaylistSort?.([]); this.refresh(); });
        host.querySelector('[data-rb="open"]')?.addEventListener('click', () => app.navigate({ view: 'rekordbox', node: node.id }));
        host.querySelector('[data-rb="copy"]')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            try {
                const out = await workspaceApi(`node/${encodeURIComponent(node.id)}/copy-to-unified`, { use: 'baseline' });
                const missed = out.unresolved ? ` · ${out.unresolved} not in Collection, left out` : '';
                // Undo deletes the copy; redo writes the same record back.
                let copy = null;
                const remove = async () => { copy = (await deleteRecord(this.db, out.record.id)).record; };
                const restore = async () => { await saveGig(this.db, { ...copy, revision: 0 }); return { undo: remove, redo: restore }; };
                undoToast(`Copied to Unified${missed}`, remove, { redo: restore, onUndone: () => this.refresh() });
                this._open({ kind: 'u', id: out.record.id });
            } catch (error) { app.showNotification(`Copy to Unified failed: ${error.message}`, 'error'); }
        });
    }

    /** `type` is HTML (the line above the name: a word, or a link to the gig); the rest is text. */
    _paintDetail(host, { type, name, tracks, actions, lanes = '', source, sourceOf = null, chips = [], derived = false, context, playlist, showTable = true }) {
        const app = this.app;
        host.innerHTML = `<div class="label-page object-page pl-page">
            <header class="op-header">
                <div class="op-art">${coverMosaicHtml(tracks.filter((t) => !t._synthetic), { max: 4 })}</div>
                <div class="op-head-body">
                    <div class="op-type">${type}</div>
                    <h1 class="op-name">${esc(name)}${derived ? ' <span class="pl-derived">derived</span>' : ''}</h1>
                    ${source || sourceOf != null ? `<p class="pl-source"${sourceOf != null ? ` data-pl-source="${esc(sourceOf)}"` : ''}${source ? '' : ' hidden'}>${esc(source || '')}</p>` : ''}
                    <div class="op-chips"><span class="op-chip">${esc(tracksMeta(tracks))}</span>${chips.map((c) => `<span class="op-chip">${esc(c)}</span>`).join('')}</div>
                    <div class="op-actions" data-op-actions>${actions}</div>
                </div>
            </header>
            ${lanes}
            ${showTable ? '<section class="lp-section op-tracks"><div class="op-tracks-host"></div></section>' : ''}
        </div>`;
        const { rows, playable } = filteredRows(tracks, this.matchIds);
        app.mountListPlay?.(host.querySelector('[data-op-actions]'), playable, context, { position: 'afterbegin' });
        const tableHost = host.querySelector('.op-tracks-host');
        if (tableHost && !tracks.length) tableHost.innerHTML = '<div class="empty-state"><h3>No tracks yet</h3></div>';
        else if (tableHost && app._renderTable) app._renderTable(rows, tableHost, { context, playlist });
        // What a drag out of this table started from, for the list's Copy and Move.
        host.ondragstart = () => { this._dragSource = playlist?.source || null; };
        host.ondragend = () => { this._dragSource = null; };
    }

    /** Dots: a click toggles that playlist for the row, or for the selection the row is in. */
    _wireDots(host, rec, held) {
        const view = host.closest('.pl-view');
        const mark = (laneId) => view?.querySelectorAll('.pl-row[data-lane]').forEach((row) => row.classList.toggle('is-dot', laneId != null && row.dataset.lane === laneId));
        host.addEventListener('click', (e) => {
            const dot = e.target.closest?.('button[data-dot]');
            if (!dot || !host.contains(dot)) return;
            e.preventDefault();
            e.stopPropagation();
            const trackId = dot.closest('[data-dots-track]')?.dataset.dotsTrack;
            if (trackId == null) return;
            const change = dotToggle({ trackId, laneId: dot.dataset.dot, held, selected: [...(this.app._selectedTrackIds || [])] });
            // Shown at once; the write's redraw confirms it, or puts it back when the write fails.
            const changing = new Set(change.ids);
            host.querySelectorAll(`button[data-dot="${cssEscape(change.laneId)}"]`).forEach((other) => {
                if (!changing.has(other.closest('[data-dots-track]')?.dataset.dotsTrack)) return;
                other.classList.toggle('is-on', change.on);
                other.setAttribute('aria-pressed', String(change.on));
            });
            // What the dots hold follows the click at once, so a second quick click toggles back;
            // the writes run one after another, each reading the gig as the one before left it.
            for (const id of change.ids) {
                const lanes = held.get(String(id)) || held.set(String(id), new Set()).get(String(id));
                if (change.on) lanes.add(change.laneId); else lanes.delete(change.laneId);
            }
            this._dotWrites = (this._dotWrites || Promise.resolve()).then(() => this._toggleDot(rec, change));
        }, true);
        // A second quick click on a dot is a second toggle, never the row's play.
        host.addEventListener('dblclick', (e) => { if (e.target.closest?.('[data-dot]')) e.stopPropagation(); }, true);
        host.addEventListener('mouseover', (e) => mark(e.target.closest?.('[data-dot]')?.dataset.dot ?? null));
        host.addEventListener('mouseleave', () => mark(null));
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
        const body = host.querySelector('.library-table tbody');
        if (!body) return;
        const rowAt = (e) => e.target.closest?.('tr[data-track-id]');
        const ownDrag = () => this._dragSource && String(this._dragSource.gigId) === String(rec.id) && String(this._dragSource.laneId) === String(lane.id);
        body.addEventListener('dragover', (e) => {
            if (!carriesTracks(e) || (ownDrag() && !this.app._tablePlaylistInOrder)) return;
            e.preventDefault();
            body.querySelectorAll('.is-drop-before').forEach((r) => r.classList.remove('is-drop-before'));
            if (ownDrag()) rowAt(e)?.classList.add('is-drop-before');
        });
        body.addEventListener('dragleave', (e) => { if (!body.contains(e.relatedTarget)) body.querySelectorAll('.is-drop-before').forEach((r) => r.classList.remove('is-drop-before')); });
        body.addEventListener('drop', (e) => {
            const drop = readTrackDrop(e);
            body.querySelectorAll('.is-drop-before').forEach((r) => r.classList.remove('is-drop-before'));
            if (!drop) return;
            e.preventDefault();
            const before = rowAt(e)?.dataset.trackId || null;
            const same = drop.source && String(drop.source.gigId) === String(rec.id) && String(drop.source.laneId) === String(lane.id);
            // Rows reorder only in playlist order; under a sort a drop back onto the table does nothing.
            // A drop that leaves the order as it is (a row back onto itself) writes nothing.
            const order = (lane.trackIds || []).map(String);
            if (same && reorderIds(order, drop.ids, before).join('\u0000') === order.join('\u0000')) return;
            if (same) { if (this.app._tablePlaylistInOrder) this._edit('Reorder', async () => ({ ...(await reorderLane(db, rec.id, lane.id, drop.ids, before)), message: 'Moved' })); }
            else this.add(rec.id, lane.id, drop.ids);
        });
    }
}
