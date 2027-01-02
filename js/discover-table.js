// Discover's Table (#/discover?tab=table, docs/guide/map-and-discover.md): the rows its map draws, as
// a list. Releases show title, artist, year, how they connect, where they were found and what you can
// do; artists and labels show how many of the releases here are theirs, and open to them. The rows
// and the filter's part in them are explore/discover-results.js; the answer is held for both views
// (explore/discover-held.js), so switching asks nothing again.
import { AtlasData } from './graph/atlas-data.js';
import { ATLAS } from './graph/atlas-config.js';
import { whyLine } from './graph/atlas-view.js';
import { releaseFromNode, NOTHING_NEAR } from './graph/outside.js';
import { DISCOVER_KINDS, foundLine, kindLabel, releasesFor, sortRows, sourceLine } from './explore/discover-results.js';
import { heldFor, seedKey } from './explore/discover-held.js';
import { isOwnRelease } from './discover-panel.js';
import { SOURCE_NAMES, openTarget } from './discover-new.js';
import { normaliseRelease } from './panel-release.js';
import { shortlistItemFromRelease, addShortlistItem, RELEASES_CHANGED } from './shortlist.js';
import { nextTableSort, normalizeSort, secondSortMark } from './collection-columns.js';
import { shortlistButtonHtml, markShortlisted } from './action-icons.js';
import { previewKind } from './preview.js';
import { linkIcon } from './site-links.js';
import { ICONS, iconAct } from './symbols.js';
import { escapeHtml as esc } from './html.js';
import { canEdit } from './capabilities.js';
import { NO_LINK, linkParams } from './link-words.js';
import { VIEWER } from './viewer-profile.js';

const COLUMNS = {
    release: [['name', 'Title'], ['artist', 'Artist'], ['year', 'Year'], ['strength', 'Connection'], [null, 'Source'], [null, '']],
    artist: [['name', 'Artist'], ['releases', 'Releases'], ['strength', 'Connection'], [null, 'Source'], [null, '']],
    label: [['name', 'Label'], ['releases', 'Releases'], ['strength', 'Connection'], [null, 'Source'], [null, '']],
};
// The sort for each kind, kept in this browser; [] is the strongest connection first.
const SORT_KEY = 'umm.discoverSort', FIRST_DIR = { year: 'desc', releases: 'desc' };
const savedSorts = (storage) => { try { return JSON.parse(storage?.getItem(SORT_KEY) || 'null') || {}; } catch (_) { return {}; } };
export const readSort = (kind, storage = globalThis.localStorage) => normalizeSort(savedSorts(storage)[kind], COLUMNS[kind].map(([key]) => key).filter((key) => key && key !== 'strength'));
/** The sort after a press on a heading, as every table's (nextTableSort). Connection is the list's own order, and breaks every tie already. */
export function pressSort(kind, key, { shift = false, storage = globalThis.localStorage } = {}) {
    const was = readSort(kind, storage);
    const sorts = key === 'strength' ? (shift ? was : []) : nextTableSort(was, key, { shift, firstDir: FIRST_DIR });
    try { storage?.setItem(SORT_KEY, JSON.stringify({ ...savedSorts(storage), [kind]: sorts })); } catch (_) { /* a preference only */ }
    return sorts;
}
const NAMES = { ...SOURCE_NAMES, musicbrainz: 'MusicBrainz', djsets: 'DJ sets' };

/** How a row connects to the seed, or to the favorite it gathered round. */
export function connectionText(row, { seed = null, anchors = [] } = {}) {
    if (seed && isOwnRelease(row, seed)) return `${seed.type === 'label' ? 'On' : 'By'} ${seed.name}`;
    const why = whyLine(row.reasons), anchor = seed ? null : anchors.find((a) => a.id === row.anchor);
    return [anchor && `Near ${anchor.name}`, why].filter(Boolean).join(' · ') || (seed?.name ? `Near ${seed.name}` : '');
}

const sourceMarks = (row) => [...new Set(row.sources.map((s) => s.source))].map((s) => `<span class="nr-src nr-src--${esc(s)}" title="${esc(NAMES[s] || s)}">${esc((NAMES[s] || s).charAt(0))}</span>`).join('');

/** What a row offers: Preview, Shortlist, Open at its source, Show on map; an artist or label also Discover from here. */
function actionsHtml(row, { listed, discogs, playingKey, failed, saving }) {
    const release = row.type === 'release' ? normaliseRelease(releaseFromNode(row)) : null, out = [];
    if (release && !VIEWER) {
        const on = playingKey === row.id;
        if (previewKind(release, { discogs })) out.push(iconAct('button', 'type="button" data-dt-play', on ? 'Stop preview' : 'Preview', on ? '❚❚' : '▶'));
        out.push(failed.has(row.id) ? '<button type="button" class="nr-act dt-retry" data-dt-shortlist title="Shortlist not saved">Retry</button>'
            : shortlistButtonHtml(`data-dt-shortlist${saving.has(row.id) ? ' disabled' : ''}`, listed.has(shortlistItemFromRelease(release, '')?.id)));
    }
    const open = openTarget(release || row);
    if (open) out.push(iconAct('a', `href="${esc(open.href)}" target="_blank" rel="noopener"`, esc(open.label), linkIcon(open.href)));
    if (!release && row.discogsId) out.push(iconAct('button', 'type="button" data-dt-seed', 'Discover from here', ICONS.compass));
    out.push(iconAct('button', 'type="button" data-dt-map', 'Show on map', ICONS.layers));
    return out.join('');
}

function rowHtml(row, ctx, { nested = false } = {}) {
    const release = row.type === 'release', own = release ? [] : ctx.releasesOf(row), open = ctx.open.has(row.id);
    const name = `<button type="button" class="dt-name" data-dt-open>${esc(row.name)}</button>${row.uncertain ? '<span class="dt-maybe">May be yours</span>' : ''}`;
    const twist = own.length ? `<button type="button" class="dt-count" data-dt-expand aria-expanded="${open}">${own.length}</button>` : '<span class="dt-none">0</span>';
    const cells = release ? `<td class="dt-artist">${esc(row.artist || '')}</td><td class="dt-year">${row.year || ''}</td>` : `<td class="dt-year">${twist}</td>`;
    const html = `<tr class="dt-row${nested ? ' is-nested' : ''}${ctx.playingKey === row.id ? ' is-playing' : ''}" data-dt="${esc(row.id)}">
        <td class="dt-title">${name}<div class="dt-video" data-dt-video></div></td>${cells}
        <td class="dt-why">${esc(connectionText(row, ctx))}</td><td class="dt-src">${sourceMarks(row)}</td><td class="dt-acts">${actionsHtml(row, ctx)}</td></tr>`;
    // Its releases, in the same columns: the artist's place holds their year.
    return html + (open ? own.map((r) => `<tr class="dt-row is-nested" data-dt="${esc(r.id)}"><td class="dt-title"><button type="button" class="dt-name" data-dt-open>${esc(r.name)}</button><div class="dt-video" data-dt-video></div></td>
        <td class="dt-year">${r.year || ''}</td><td class="dt-why">${esc(connectionText(r, ctx))}</td><td class="dt-src">${sourceMarks(r)}</td><td class="dt-acts">${actionsHtml(r, ctx)}</td></tr>`).join('') : '');
}

/** The whole table's page. `ctx`: what the rows need beside the result. */
export function discoverTableHtml(result, ctx) {
    const { kind } = result, { sorts = [], snapshot, from = null, counts = {} } = ctx, [first, second] = sorts, by = first?.key || 'strength';
    const seed = snapshot.seed, near = seed ? `Near <b>${esc(seed.name)}</b>${snapshot.seededFrom && snapshot.seededFrom !== 'track' ? ` <span class="dt-from">the track’s ${esc(snapshot.seededFrom)}</span>` : ''}` : 'Near your favorites';
    const kinds = DISCOVER_KINDS.map((k) => `<button type="button" class="dt-kind${k === kind ? ' is-on' : ''}" data-dt-kind="${k}" aria-pressed="${k === kind}">${esc(kindLabel(k, k === kind ? from : null))} <span class="n">${(counts[k] || 0).toLocaleString('en-US')}</span></button>`).join('');
    const sources = result.sources.map((s) => `<li>${esc(sourceLine(s))}${s.state === 'failed' && s.key !== 'discogs' && canEdit() ? ` <button type="button" class="btn-link" data-dt-retry="${esc(s.key)}">Retry</button>` : ''}</li>`).join('');
    const head = `<div class="dt-head">${snapshot.noSeed ? '' : `<span class="dt-near">${near}</span>`}<span class="dt-kinds" role="group" aria-label="Kind">${kinds}</span>${sources ? `<details class="dt-sources"${ctx.sourcesOpen ? ' open' : ''}><summary role="status">${esc(result.coverage.pending || result.coverage.failed || result.stale ? foundLine(result) : 'Sources')}</summary><ul>${sources}</ul></details>` : ''}</div>`;
    if (snapshot.noSeed) return `<div class="dt">${head}<p class="dt-empty">Nothing links this track to a release, artist or label elsewhere. <button type="button" class="btn-link" data-dt-pick>Choose where to start</button></p></div>`;
    if (!result.rows.length) {
        // "Nothing" only once every source that is on has answered; till then the sources say where they stand.
        const other = DISCOVER_KINDS.find(k => k !== kind && counts[k] > 0);
        if (other) {
            const n = counts[other], what = n === 1 ? other : kindLabel(other).toLowerCase();
            return `<div class="dt">${head}<p class="dt-empty">No ${kindLabel(kind).toLowerCase()} here yet. <button type="button" class="btn-link" data-dt-kind="${other}">Show ${n.toLocaleString('en-US')} ${what}</button></p></div>`;
        }
        const words = result.total ? 'No matches' : result.coverage.complete ? NOTHING_NEAR : seed || snapshot.anchors.length ? '' : 'Star an artist or label to start.';
        return `<div class="dt">${head}${words ? `<p class="dt-empty">${esc(words)}</p>` : ''}</div>`;
    }
    const cols = COLUMNS[kind].map(([key, label]) => (key
        ? `<th scope="col" class="dt-h-${key}"${by === key ? ` aria-sort="${first?.dir === 'desc' ? 'descending' : 'ascending'}"` : ''}><button type="button" data-dt-sort="${key}">${label}${first?.key === key ? (first.dir === 'desc' ? ' ↓' : ' ↑') : ''}${secondSortMark(second, key)}</button></th>`
        : `<th scope="col" class="dt-h-${label ? 'src' : 'acts'}">${label || '<span class="sr-only">Actions</span>'}</th>`)).join('');
    const rows = sortRows(result.rows, { sorts, count: (r) => ctx.releasesOf(r).length });
    return `<div class="dt">${head}<table class="dt-table is-${kind}"><thead><tr>${cols}</tr></thead><tbody>${rows.map((r) => rowHtml(r, ctx)).join('')}</tbody></table></div>`;
}

export default class DiscoverTableView {
    constructor({ app, data = new AtlasData() }) {
        this.app = app; this.data = data;
        this.generation = 0; this.open = new Set(); this.failed = new Set(); this.saving = new Set(); this.listed = new Set();
    }

    teardown() {
        this.generation++;
        clearTimeout(this._poll); clearTimeout(this._soon);
        this._off?.(); this._off = null;
        if (this.app.preview?.frame && this.area?.contains(this.app.preview.frame)) this.app.preview.stop();
    }

    async render(area, route) {
        this.teardown();
        const app = this.app, generation = this.generation, live = () => generation === this.generation && area.isConnected;
        const key = seedKey(route?.focus, route?.ref);
        if (this.key !== key) { this.open.clear(); this.failed.clear(); }
        Object.assign(this, { area, route, key, live });
        document.getElementById('viewTitle').textContent = 'Discover';
        if (!heldFor(key)) area.innerHTML = '<div class="loading">Loading...</div>';
        this._header();
        try { if (!await this._ask()) return; } catch (err) { if (live()) this._failed(err); return; }
        if (!live()) return;
        this.listed = new Set((VIEWER ? [] : await app.integrationManager?.database?.listShortlist?.().catch(() => []) || []).map((i) => String(i.id)));
        await app._allTracks?.();
        if (!live()) return;
        this._paint(); this._wire();
        this._follow();
    }

    /** The held answer, or the server's; `fresh` asks again. */
    _ask({ fresh = false } = {}) {
        const { focus, ref } = this.route || {};
        return focus ? this.data.focus(focus, { mode: 'discover', ref, fresh, isAlive: this.live }) : this.data.discover({ per: ATLAS.hoodSteps[0].outside + ATLAS.outsideMore, fresh, isAlive: this.live });
    }

    _failed(err) {
        const gone = err?.status === 404;
        this.area.innerHTML = `<div class="dt"><p class="dt-empty">${gone ? 'Not in your library.' : 'Discover could not be loaded.'} <button type="button" class="btn-link" ${gone ? 'data-dt-pick>Choose where to start' : 'data-dt-again>Retry'}</button></p></div>`;
        this._wire();
    }

    /** Sources still working: asked again while they do, and when a job for something here lands. */
    _follow() {
        clearTimeout(this._poll);
        const snapshot = this.app.discoverSnapshot(this.route), held = heldFor(this.key);
        if (snapshot?.sources.some((s) => s.state === 'loading')) this._poll = setTimeout(() => this.refresh(), ATLAS.sourcesPollMs);
        if (this._off) return;
        const missing = held?.payload?.discogs?.missing || [];
        const visible = (snapshot?.rows || []).filter((r) => /^release:discogs:\d+$/.test(r.id)).slice(0, 20).map((r) => r.id);
        if (canEdit() && (missing.length || visible.length)) this.app.discogsQueue?.focus?.({ focus: [this.route?.focus, ...missing].filter(Boolean), visible });
        const watch = new Set([this.route?.focus, snapshot?.seed?.id, ...missing, ...visible]);
        const offQueue = this.app.discogsQueue?.onJobDone?.((job) => { if ((job?.entityIds || []).some((id) => watch.has(id))) this._refreshSoon(); });
        const onChanged = (e) => {
            if (e.detail?.dismissed) this._paint(); // already out of the held answer
            else this._relist();
        };
        const offPreview = this.app.preview?.onChange?.(() => this._paint());
        window.addEventListener(RELEASES_CHANGED, onChanged);
        this._off = () => { offQueue?.(); offPreview?.(); window.removeEventListener(RELEASES_CHANGED, onChanged); };
    }

    _refreshSoon() { clearTimeout(this._soon); this._soon = setTimeout(() => this.refresh(), ATLAS.discogsRefreshMs); }

    async refresh() {
        const live = this.live;
        try { if (!await this._ask({ fresh: true })) return; } catch (_) { /* the held rows stay */ }
        if (!live()) return;
        this._paint(); this._follow();
    }

    async _relist() {
        const live = this.live, items = await this.app.integrationManager?.database?.listShortlist?.().catch(() => null);
        if (!items || !live()) return;
        this.listed = new Set(items.map((i) => String(i.id)));
        this._paint();
    }

    _header() {
        const app = this.app, tracks = app._tracksCache || [];
        app._renderCollectionHeader('discover', { allTracks: tracks, options: tracks.length ? app.filterEngine.getNarrowedOptions(tracks) : {}, subtitle: '', ...app._discoverHeader() });
    }

    _paint() {
        const app = this.app, snapshot = app.discoverSnapshot(this.route);
        if (!snapshot || !this.live()) return;
        this._header();
        // A YouTube preview lives in its row: the rows stay while it plays.
        if (app.preview?.frame && this.area.contains(app.preview.frame)) return;
        const result = app.discoverResult({ snapshot }), kind = result.kind;
        const focused = this.area.contains(document.activeElement) ? document.activeElement : null;
        const row = focused?.closest('[data-dt]')?.dataset.dt, what = focused && [...focused.attributes].map((a) => a.name).find((n) => n.startsWith('data-dt-'));
        this.byId = new Map(snapshot.rows.map((r) => [r.id, r]));
        const mine = new Map();
        this.area.dataset.view = 'discover';
        this.area.innerHTML = discoverTableHtml(result, {
            snapshot, seed: snapshot.seed, anchors: snapshot.anchors, sorts: readSort(kind), from: app._discoverFrom(),
            counts: Object.fromEntries(DISCOVER_KINDS.map((k) => [k, app.discoverResult({ kind: k, snapshot }).rows.length])),
            releasesOf: (r) => { if (!mine.has(r.id)) mine.set(r.id, releasesFor(snapshot, r)); return mine.get(r.id); },
            open: this.open, listed: this.listed, failed: this.failed, saving: this.saving,
            discogs: Boolean(app.backendServices?.discogs), playingKey: app.preview?.state?.key || null, sourcesOpen: Boolean(this.sourcesOpen),
        });
        if (what) (row ? this.area.querySelector(`[data-dt="${CSS.escape(row)}"] [${what}]`) : this.area.querySelector(`[${what}="${CSS.escape(focused.getAttribute(what))}"]`))?.focus({ preventScroll: true });
    }

    _wire() {
        if (this._wired === this.area) return;
        this._wired = this.area;
        this.area.addEventListener('click', (e) => { if (this.live?.() && e.target.closest('.dt')) this._click(e); });
        this.area.addEventListener('toggle', (e) => { if (e.target.matches?.('.dt-sources')) this.sourcesOpen = e.target.open; }, true);
    }

    async _click(e) {
        const at = (name) => e.target.closest(`[data-dt-${name}]`), app = this.app;
        const kind = at('kind')?.dataset.dtKind;
        if (kind) return kind === app._discoverKind(this.route) ? undefined : app.navigate({ ...app._route, of: kind });
        if (at('pick')) return app.goList?.focus();
        if (at('again')) return this.render(this.area, this.route);
        const sort = at('sort')?.dataset.dtSort;
        if (sort) {
            pressSort(app._discoverKind(this.route), sort, { shift: e.shiftKey });
            return this._paint();
        }
        const retry = at('retry');
        if (retry) {
            retry.disabled = true;
            try { await fetch('/api/atlas/sources/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: retry.dataset.dtRetry, focus: this.route?.focus || null }) }); } catch (_) { /* its line stays */ }
            return this.refresh();
        }
        const el = e.target.closest('[data-dt]'), row = el && this.byId?.get(el.dataset.dt);
        if (!row) return undefined;
        if (at('expand')) { if (!this.open.delete(row.id)) this.open.add(row.id); return this._paint(); }
        const release = row.type === 'release' ? normaliseRelease(releaseFromNode(row)) : null;
        if (at('play')) {
            const p = app.preview;
            if (p?.isPlaying(row.id)) return p.stop();
            return p?.play(release, { key: row.id, host: el.querySelector('[data-dt-video]') });
        }
        if (at('shortlist')) return this._save(row, release);
        if (at('map')) { app._discoverPick = row.id; return app.navigate({ ...app._route, tab: undefined }); }
        if (at('seed')) return app.navigate({ ...app._route, focus: row.id, ref: `discogs:${row.type}:${row.discogsId}`, of: undefined, ...NO_LINK, ...linkParams(row.link, this.app.discoverSnapshot()?.seed?.id || row.near?.[0]) });
        if (!at('open')) return undefined;
        if (release) return app.panel?.show('release', { release }, { trigger: e.target.closest('button') });
        return app.panel?.show('outside', { node: row, context: this.app.discoverSnapshot()?.seed || null }, {
            focus: false, onFocusEntity: (x) => app.navigate({ ...app._route, focus: x.id, ref: undefined, ...NO_LINK }),
            onRelease: (r) => app.panel.show('release', { release: r }, { focus: false }),
        });
    }

    /** Shortlist: one write at a time a row; it says Retry when the server refused, and stays said wherever you go next. */
    async _save(row, release) {
        if (this.saving.has(row.id)) return;
        const item = shortlistItemFromRelease(release, 'discover-table');
        this.saving.add(row.id); this.failed.delete(row.id); this._paint();
        try {
            const kept = await addShortlistItem(this.app, item);
            this.listed.add(String(kept?.id ?? item.id));
        } catch (err) { this.failed.add(row.id); this.app.showNotification?.(`Shortlist not saved: ${err?.message || err}`, 'error'); }
        this.saving.delete(row.id);
        const btn = this.area?.querySelector(`[data-dt="${CSS.escape(row.id)}"] [data-dt-shortlist]`);
        if (this.app.preview?.frame && btn && !this.failed.has(row.id)) markShortlisted(btn);
        this._paint();
    }
}
