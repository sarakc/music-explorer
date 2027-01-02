// Discover › Shortlist: releases and tracks you mean to buy. Added from the
// release panel, New Releases rows and the gap rows on artist and label pages;
// a row says when its music arrives (arrived.js) and stays until Remove or
// Remove owned. Not a Discogs write path.
//
// This module owns the item adapters and the view; ids and ownership matching
// are in shortlist-match.js. Storage is the server's `shortlist` store.

import { ICONS, iconAct } from './symbols.js';
import { linkIcon } from './site-links.js';
import { makeShortlistId, makeTrackItemId, tracklistOf } from './shortlist-match.js';
import { arrivalIndex, standing } from './arrived.js';
import { undoToast } from './undo-toast.js';
import { dbGet } from './db-client.js';
import { buildRoute } from './router.js';
import { panelView } from './detail-panel.js';
import { escapeHtml } from './html.js';
import { mountSortMenu } from './sort-menu.js';

// Fired on window when a shortlist add or a dismiss happens outside the list showing it.
export const RELEASES_CHANGED = 'umm:releases-changed';

/** The list's sorts, the first as it opens. */
export const SHORTLIST_SORTS = Object.freeze([
    { value: 'added', label: 'Added', first: 'desc' }, { value: 'artist', label: 'Artist', first: 'asc' },
    { value: 'title', label: 'Title', first: 'asc' }, { value: 'year', label: 'Year', first: 'desc' },
]);
const SORT_KEY = 'umm.shortlistSort';

/** `{ sort, dir }` from what is kept ("year", or "year:asc" when reversed). */
export function shortlistSort(kept) {
    const [sort, dir] = String(kept || '').split(':'), known = SHORTLIST_SORTS.find((s) => s.value === sort) || SHORTLIST_SORTS[0];
    return { sort: known.value, dir: known.value === sort && (dir === 'asc' || dir === 'desc') ? dir : known.first };
}

/** The items sorted: one without an artist, title or year goes last either way, ties newest added first. */
export function sortShortlist(items, { sort = 'added', dir = 'desc' } = {}) {
    const sign = dir === 'desc' ? -1 : 1, added = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
    const of = { added: (i) => i.addedAt || 0, artist: (i) => (i.artist || '').trim(), title: (i) => (i.title || '').trim(), year: (i) => Number(i.year) || '' }[sort];
    return [...items].sort((a, b) => {
        const x = of(a), y = of(b);
        if ((x === '') !== (y === '')) return x === '' ? 1 : -1;
        return sign * (typeof x === 'string' ? x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true }) : x - y) || added(a, b);
    });
}

// Ids and ownership matching live in shortlist-match.js.
export { makeShortlistId, makeTrackItemId, normaliseKey } from './shortlist-match.js';

/** Adapt a Label/Artist-page gap row (shape from web/js/label-gap.js) into a
 *  shortlist item. `sourceTag` is the full provenance string, e.g.
 *  `label-gap:Warp` or `artist-page:Autechre`. */
export function shortlistItemFromGap(row, sourceTag, extras = {}) {
    if (!row) return null;
    const discogsReleaseId = row.id != null ? Number(row.id) : undefined;
    const artist = row.artist || '';
    const title = row.title || '';
    const id = makeShortlistId({ discogsReleaseId, artist, title });
    return {
        id,
        type: 'release',
        artist,
        title,
        year: row.year || undefined,
        catno: row.catno || undefined,
        labelName: extras.labelName || row.label || undefined,
        discogsReleaseId,
        thumb: row.thumb || undefined,
        source: sourceTag,
        addedAt: Date.now(),
    };
}

/** A release row (New Releases, the release panel) as a shortlist item; keeps its tracklist when the source gave one. */
export function shortlistItemFromRelease(release, sourceTag) {
    if (!release?.title) return null;
    const discogsReleaseId = release.discogsReleaseId != null && release.discogsReleaseId !== '' ? Number(release.discogsReleaseId) : undefined;
    const artist = release.artist || '';
    const title = release.title || '';
    const item = {
        id: makeShortlistId({ discogsReleaseId, artist, title }),
        type: 'release', artist, title,
        year: release.year || undefined,
        labelName: release.label || release.labelName || undefined,
        discogsReleaseId,
        thumb: release.cover || release.thumb || undefined,
        source: sourceTag,
        addedAt: Date.now(),
    };
    const url = (release.sources || []).find((s) => s.source !== 'discogs' && s.url)?.url;
    if (url) item.url = url;
    if (Array.isArray(release.tracklist) && release.tracklist.length) item.tracklist = release.tracklist.map(({ position = null, title: t, artist: a }) => ({ position, title: t, ...(a ? { artist: a } : {}) }));
    return item;
}

/** One track from a release's tracklist as a shortlist item. */
export function shortlistItemFromTrack(release, track, sourceTag) {
    if (!track?.title) return null;
    const discogsReleaseId = release?.discogsReleaseId != null && release.discogsReleaseId !== '' ? Number(release.discogsReleaseId) : undefined;
    const artist = track.artist || release?.artist || '';
    const position = track.position || undefined;
    return {
        id: makeTrackItemId({ discogsReleaseId, position, artist, title: track.title }),
        type: 'track', artist, title: track.title, position,
        discogsReleaseId,
        releaseTitle: release?.title || undefined,
        labelName: release?.label || release?.labelName || undefined,
        thumb: release?.cover || release?.thumb || undefined,
        source: sourceTag,
        addedAt: Date.now(),
    };
}

/**
 * Write an item; a release with no tracklist asks the Discogs queue for it at
 * priority 1 (until then its row can't say it is all here). Returns the stored record.
 */
export async function addShortlistItem(app, item) {
    const db = app?.integrationManager?.database;
    if (!db || !item) throw new Error('Shortlist unavailable');
    const rec = await db.addToShortlist(item);
    if (item.type === 'release' && !item.tracklist && item.discogsReleaseId) app.discogsQueue?.focus?.({ visible: [`release:discogs:${item.discogsReleaseId}`] });
    return rec;
}

// ── Discover › Shortlist ──────────────────────────────────────────────────

/** "In library", "May be yours", "3 of 8 owned", "Tracklist not loaded", or "Track" for a track item. `at`: its standing (arrived.js). */
export function progressText(item, at) {
    if (at?.state === 'owned') return 'In library';
    if (at?.state === 'uncertain') return 'May be yours';
    if (item?.type === 'track') return item.position ? `Track ${item.position}` : 'Track';
    if (at?.total == null) return at?.owned ? `${at.owned} owned · tracklist not loaded` : 'Tracklist not loaded';
    return `${at.owned} of ${at.total} owned`;
}

/** Where Open goes for an item: Discogs, else the page it came from. */
export function itemLink(item) {
    if (item?.discogsReleaseId) return { label: 'Open on Discogs', href: `https://www.discogs.com/release/${Number(item.discogsReleaseId)}` };
    if (item?.url) return { label: /bandcamp\.com/.test(item.url) ? 'Open on Bandcamp' : 'Open', href: item.url };
    return null;
}

/** The release panel payload for a row, or null when it names no release. */
export function panelReleaseFor(item) {
    if (!item) return null;
    if (item.type !== 'track') return item;
    if (!item.discogsReleaseId && !item.releaseTitle) return null;
    return { title: item.releaseTitle || item.title, artist: item.artist, discogsReleaseId: item.discogsReleaseId, labelName: item.labelName, thumb: item.thumb, url: item.url };
}

export function shortlistRowHtml(item, at) {
    const cover = item.thumb
        ? `<img class="nr-cover" src="${escapeHtml(item.thumb)}" alt="" loading="lazy" decoding="async">`
        : '<span class="nr-cover nr-cover--empty" aria-hidden="true"></span>';
    const meta = [item.artist, item.type === 'track' ? item.releaseTitle : null, item.labelName].filter(Boolean).map(escapeHtml).join(' · ');
    const link = itemLink(item);
    const show = item.discogsReleaseId ? buildRoute({ view: 'discover', focus: `release:discogs:${Number(item.discogsReleaseId)}` }) : null;
    return `<li class="nr-row sl-row" data-sl-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="${escapeHtml(`${item.artist || ''} ${item.title || ''}`.trim())}">
        ${cover}
        <span class="nr-main"><span class="nr-title">${escapeHtml(item.title || 'Untitled')}</span><span class="nr-meta">${meta}</span></span>
        <span class="sl-progress${at?.state ? ' is-partial' : ''}">${escapeHtml(progressText(item, at))}</span>
        <span class="nr-actions">
            ${link ? iconAct('a', `href="${escapeHtml(link.href)}" target="_blank" rel="noopener"`, escapeHtml(link.label), linkIcon(link.href)) : ''}
            ${show ? iconAct('a', `href="${escapeHtml(show)}"`, 'Show in Discover', ICONS.compass) : ''}
            ${iconAct('button', 'type="button" data-sl-remove', 'Remove', ICONS.dismiss)}
        </span>
    </li>`;
}

const RELOAD_MS = 1500;

export default class ShortlistView {
    constructor({ app }) {
        this.app = app;
        this.generation = 0;
        this.unsubscribe = null;
        this.timer = null;
    }

    teardown() {
        this.generation++;
        this.unsubscribe?.();
        this.unsubscribe = null;
        clearTimeout(this.timer);
        this.timer = null;
    }

    async render() {
        this.teardown();
        const generation = this.generation;
        const contentArea = document.getElementById('contentArea');
        if (!contentArea) return;
        const live = () => generation === this.generation && contentArea.isConnected;
        document.getElementById('viewTitle').textContent = 'Discover';
        document.getElementById('viewSubtitle').textContent = '';
        await this._paint(contentArea, live);
        if (!live()) return;
        const repaint = () => {
            if (this.timer || !live()) return;
            this.timer = setTimeout(() => { this.timer = null; if (live()) this._paint(contentArea, live); }, RELOAD_MS);
        };
        const offQueue = this.app.discogsQueue?.onJobDone?.((job) => { if (job?.kind === 'release') repaint(); });
        window.addEventListener(RELEASES_CHANGED, repaint);
        this.unsubscribe = () => { offQueue?.(); window.removeEventListener(RELEASES_CHANGED, repaint); };
    }

    async _paint(contentArea, live) {
        const app = this.app;
        const db = app.integrationManager?.database;
        if (!db) { contentArea.innerHTML = '<div class="empty-state"><p>Database unavailable.</p></div>'; return; }
        const [listed, tracks] = await Promise.all([db.listShortlist(), app._allTracks?.() ?? []]);
        if (!live()) return;
        if (!listed.length) {
            contentArea.innerHTML = '<div class="nr-view"><p class="nr-empty">Nothing on the shortlist yet.</p></div>';
            return;
        }
        let kept = null;
        try { kept = globalThis.localStorage?.getItem(SORT_KEY); } catch (_) { /* ephemeral */ }
        const by = shortlistSort(kept), items = sortShortlist(listed, by);
        const index = arrivalIndex(tracks);
        const stored = new Map(await Promise.all(items
            .filter((i) => i.type !== 'track' && !tracklistOf(i.tracklist) && i.discogsReleaseId)
            .map(async (i) => [i.id, await dbGet('release_credits', String(i.discogsReleaseId)).catch(() => null)])));
        if (!live()) return;
        const at = new Map(items.map((i) => [i.id, standing(i, index, stored.get(i.id)?.tracklist)]));
        // Releases still without a tracklist ask the queue for one.
        const missing = items.filter((i) => i.type !== 'track' && i.discogsReleaseId && at.get(i.id).total == null);
        if (missing.length) app.discogsQueue?.focus?.({ visible: missing.map((i) => `release:discogs:${Number(i.discogsReleaseId)}`) });
        const owned = items.filter((i) => at.get(i.id).state === 'owned');
        const scroller = contentArea.closest?.('.main-scroll');
        const top = scroller?.scrollTop || 0;
        contentArea.innerHTML = `<div class="nr-view shortlist-view">
            <div class="sl-head"><span class="nr-status">${items.length} ${items.length === 1 ? 'item' : 'items'}</span><span data-sl-sort></span>${owned.length ? `<button type="button" class="nr-act" data-sl-clear>Remove ${owned.length} owned</button>` : ''}<button type="button" class="nr-act" data-sl-export>Export CSV</button></div>
            <ul class="nr-list">${items.map((i) => shortlistRowHtml(i, at.get(i.id))).join('')}</ul>
        </div>`;
        if (scroller) scroller.scrollTop = top;
        this._wire(contentArea, items, live, owned);
        mountSortMenu(contentArea.querySelector('[data-sl-sort]'), { items: SHORTLIST_SORTS, value: by.sort, dir: by.dir, onPick: async (sort, dir) => {
            try { globalThis.localStorage?.setItem(SORT_KEY, `${sort}:${dir}`); } catch (_) { /* ephemeral */ }
            if (scroller) scroller.scrollTop = 0;
            await this._paint(contentArea, live);
            if (live()) contentArea.querySelector('[data-sl-sort] button')?.focus?.({ preventScroll: true });
        } });
    }

    _wire(root, items, live, owned = []) {
        const app = this.app;
        const byId = new Map(items.map((i) => [i.id, i]));
        root.querySelector('[data-sl-export]')?.addEventListener('click', () => this._exportCsv(items));
        root.querySelector('[data-sl-clear]')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            const db = app.integrationManager.database, again = () => { if (live()) this._paint(root, live); };
            const off = async () => { for (const i of owned) await db.removeFromShortlist(i.id); };
            try { await off(); undoToast(`Removed ${owned.length} owned from the Shortlist`, async () => { for (const i of owned) await db.addToShortlist(i); }, { redo: off, onUndone: again }); }
            catch (err) { app.showNotification?.(`Not removed: ${err?.message || err}`, 'error'); }
            again();
        });
        root.querySelectorAll('.sl-row').forEach((el) => {
            const item = byId.get(el.dataset.slId);
            if (!item) return;
            const openPanel = () => {
                const release = panelReleaseFor(item);
                if (release && panelView('release')) app.panel?.show('release', { release }, { trigger: el });
            };
            el.addEventListener('click', (e) => { if (!e.target.closest('a, button')) openPanel(); });
            el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) openPanel(); });
            el.querySelector('[data-sl-remove]')?.addEventListener('click', async () => {
                try {
                    await app.integrationManager.database.removeFromShortlist(item.id);
                    if (live()) this._paint(root, live);
                } catch (err) { app.showNotification?.(`Not removed: ${err?.message || err}`, 'error'); }
            });
        });
    }

    _exportCsv(items) {
        const cols = ['type', 'artist', 'title', 'releaseTitle', 'position', 'year', 'catno', 'labelName', 'discogsReleaseId', 'source', 'addedAt'];
        const esc = (v) => {
            if (v == null) return '';
            const s = String(v).replace(/"/g, '""');
            return /[",\n]/.test(s) ? `"${s}"` : s;
        };
        const lines = [cols.join(',')];
        for (const it of items) {
            lines.push(cols.map((c) => (c === 'addedAt' ? esc(new Date(it.addedAt || 0).toISOString()) : esc(it[c]))).join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `shortlist-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
}
