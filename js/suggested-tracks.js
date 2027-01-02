// Suggested: the tracks you own that go with a playlist's tracks as they are now, in each of the
// directions it takes, under the gig panel's playlists (for the target) and after a playlist on the Gigs screen
// (docs/guide/gigs-and-playlists.md#suggested). The server ranks them
// (`POST /api/similarity/suggest`, server/lib/similarity/suggest.js); here they are narrowed
// by Collection's filter, spread to two per artist and cut to the rows shown, the strongest fits
// first and a few further afield last. Each row says why, with the playlist's own tracks.
import { spreadArtists } from './graph/subgraph.js';
import { escapeHtml as esc } from './html.js';
import { normalizeSort, nextTableSort, secondSortMark, sortComparator, playlistLinkRoute } from './collection-columns.js';
import { wireTrackDrag } from './track-drag.js';
import { isLocalPlayable } from './player.js';
import { supports } from './capabilities.js';
import { infoPress, titlePress } from './title-press.js';
import { openEntity, opensElsewhere, readEntityLink } from './entity-links.js';
import { PHONE } from './phone.js';
import { COLUMN_BY_KEY } from './app/columns.js';
import { fitGigTitle } from './app/table.js';
import { ICONS } from './symbols.js';
import { membershipMarkHtml } from './gig-membership.js';
import { reasonLine } from './graph/reason-words.js';

export const PANEL_ROWS = 10;
export const PAGE_ROWS = 20;
export const PER_ARTIST = 2;
/** The share of the rows kept, at the end, for tracks linked by something other than a genre or tags. */
export const FAR_SHARE = 0.2;
export const UNAVAILABLE = 'Suggestions unavailable';
export const NOT_READY = 'Suggestions are still being worked out';
export const LOADING = 'Loading suggestions…';
export const NONE = 'No suggestions';
export const NONE_IN_FILTER = 'No suggestions in this filter';
export const EMPTY = 'Add a track to get suggestions';
/** Why a request brought no list: the similarity run that ranks them hasn't finished, or it failed. */
export const whyNot = (error) => (error?.notReady ? NOT_READY : UNAVAILABLE);
const FOLD_KEY = 'umm.suggestedFold';
const SORT_KEY = 'umm.suggestedSort';
const KEEP = 8; // answers kept, one per playlist lately shown

const str = (v) => String(v);

/**
 * The ranked list for `members` (track ids), `[{ id, score, near }]`, from the server; the same
 * members and exclusions share one request while it is kept. A failed request is not kept.
 */
export function createSuggestionSource({ fetchImpl = (...a) => globalThis.fetch(...a), keep = KEEP } = {}) {
    const kept = new Map();
    return function suggestionsFor(members = [], exclude = []) {
        const m = [...new Set(members.map(str))].sort(), x = [...new Set(exclude.map(str))].sort();
        if (!m.length) return Promise.resolve([]);
        const key = `${m.join('\n')}\u0000${x.join('\n')}`;
        if (kept.has(key)) { const hit = kept.get(key); kept.delete(key); kept.set(key, hit); return hit; }
        const read = (async () => {
            const res = await fetchImpl('/api/similarity/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ members: m, exclude: x }) });
            if (!res.ok) throw new Error(`suggest ${res.status}`);
            const body = await res.json();
            const list = Array.isArray(body?.suggestions) ? body.suggestions : [];
            // Nothing yet, with no finished run to say so: not kept, so it is asked again.
            if (!list.length && body?.ready === false) throw Object.assign(new Error('suggest not ready'), { notReady: true });
            return list;
        })();
        kept.set(key, read);
        while (kept.size > keep) kept.delete(kept.keys().next().value);
        read.catch(() => { if (kept.get(key) === read) kept.delete(key); });
        return read;
    };
}

/** The app's one source. */
export const suggestionsFor = createSuggestionSource();

// The artist and title as written, but for case, accents and spacing: a remix's name keeps it apart.
const nameOf = (t) => {
    const [artist, title] = [t?.artist, t?.title].map((v) => str(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim());
    return artist && title ? `${artist}\n${title}` : null;
};
/** Collection's row for each other copy it merges into one: Map id -> the row's id. */
function mergedRows(byId) {
    const rows = new Map();
    for (const t of byId?.values() || []) for (const id of t?._duplicateIds || []) rows.set(str(id), str(t.id));
    return rows;
}
/**
 * A test that passes a track once, and never one of `members`. The library can hold a song more than once under
 * different ids, and the server knows ids alone: a copy is the same row in Collection (`rowOf`), or the same artist and title.
 */
function freshTracks(members, byId, rowOf) {
    const merged = rowOf ? null : mergedRows(byId), row = rowOf || ((id) => merged.get(str(id)) || str(id));
    const rows = new Set(members.map((id) => str(row(id)))), names = new Set(members.map((id) => nameOf(byId?.get(str(id)))).filter(Boolean));
    return (t) => {
        const id = str(row(t.id)), name = nameOf(t);
        if (rows.has(id) || (name && names.has(name))) return false;
        rows.add(id);
        if (name) names.add(name);
        return true;
    };
}

/**
 * The rows to show from a ranked list for a playlist's `members` (ids): the tracks known here, none that the
 * playlist holds in any copy and no song twice, those `keep` passes (the filter), at most PER_ARTIST by one artist (the first ones, so the closest), then `limit`. The last
 * FAR_SHARE of the rows go to the best tracks marked `far` (suggest.js), unless the rows above
 * hold as many already or there are none.
 * Returns `{ tracks, nearOf: Map id -> [member ids], whyOf: Map id -> its answer, narrowed }`, `narrowed`
 * when the filter left some out.
 */
export function pickSuggestions(ranked, byId, { members = [], rowOf = null, keep = null, limit = PAGE_ROWS } = {}) {
    const nearOf = new Map(), whyOf = new Map();
    const known = [], fresh = freshTracks(members, byId, rowOf);
    let narrowed = false;
    for (const r of ranked || []) {
        const t = byId?.get(str(r?.id));
        if (!t || !fresh(t)) continue;
        if (keep && !keep(t)) { narrowed = true; continue; }
        nearOf.set(str(t.id), Array.isArray(r.near) ? r.near.map(str) : []);
        whyOf.set(str(t.id), r);
        known.push(t);
    }
    const spread = spreadArtists(known, { cap: PER_ARTIST }), far = (t) => whyOf.get(str(t.id)).far === true;
    const rows = spread.slice(0, limit), further = spread.slice(limit).filter(far);
    let want = Math.floor(limit * FAR_SHARE) - rows.filter(far).length;
    // Each takes the place of the lowest row whose own closest track another row is near too, so no theme loses its only one.
    const nears = (t) => nearOf.get(str(t.id)), last = [];
    for (let i = rows.length - 1; i > 0 && want > 0 && further.length; i--) {
        if (far(rows[i]) || !rows.some((r, j) => j !== i && nears(r).includes(nears(rows[i])[0]))) continue;
        rows.splice(i, 1);
        last.push(further.shift());
        want--;
    }
    return { tracks: [...rows, ...last], nearOf, whyOf, narrowed };
}

/** A row's hover hint: the playlist's tracks it is closest to, "Near A · B · C". */
export function nearHint(near, byId) {
    const names = (near || []).slice(0, 3).map((id) => byId?.get(str(id))?.title).filter(Boolean);
    return names.length ? `Near ${names.join(' · ')}` : '';
}

/**
 * Why a track is suggested, from its answer `s`: each of the playlist's tracks it rests on with what the
 * two share, and then what it is to the library. '' when nothing readable is known.
 */
export function whyHtml(s, byId) {
    const lines = (s?.why || []).map(({ id, reasons }) => ({ title: byId?.get(str(id))?.title, words: (reasons || []).map(reasonLine).filter(Boolean) })).filter((l) => l.title && l.words.length);
    if (!lines.length) return '';
    const fact = s.favorite ? 'A favorite' : s.unused ? 'In no gig or playlist in Unified' : '';
    return `<ul>${lines.map((l) => `<li><span class="sug-why-with">${esc(l.title)}</span>${l.words.map((w) => `<span>${esc(w)}</span>`).join('')}</li>`).join('')}</ul>${fact ? `<p>${fact}</p>` : ''}`;
}
const whyButton = (t, s, byId) => (whyHtml(s, byId) ? `<button type="button" class="sug-why" data-sug-why="${esc(t.id)}" aria-expanded="false" aria-label="Why ${esc(t.title || 'this track')}?">${ICONS.links}</button>` : '');

/** Open or close a row's Why under it: `row` a table's or the panel's, `s` its answer. Opening one closes the other. */
export function toggleWhy(row, s, byId) {
    const button = row?.querySelector('[data-sug-why]'), next = row?.nextElementSibling, open = next?.classList.contains('sug-why-row');
    const box = row?.closest('.sug-table, .gp-sug-rows');
    for (const el of box?.querySelectorAll('.sug-why-row') || []) { el.previousElementSibling?.querySelector('[data-sug-why]')?.setAttribute('aria-expanded', 'false'); el.remove(); }
    const html = open ? '' : whyHtml(s, byId);
    if (!html) return false;
    const doc = row.ownerDocument, table = row.localName === 'tr', el = doc.createElement(table ? 'tr' : 'li');
    el.className = 'sug-why-row';
    el.innerHTML = table ? `<td colspan="${row.children.length}"><div class="sug-why-box" role="status">${html}</div></td>` : `<div class="sug-why-box" role="status">${html}</div>`;
    row.after(el);
    button?.setAttribute('aria-expanded', 'true');
    return true;
}

/** The filter's narrowing as a test on a track, or null when no filter is on (Collection only). */
export function filterKeep(engine, candidates) {
    if (!engine?.hasActiveFilters?.()) return null;
    const hit = new Set((engine.applyFilters(candidates || []) || []).map((t) => str(t.id)));
    return (t) => hit.has(str(t.id));
}

const readJson = (storage, key, fallback) => { try { return JSON.parse(storage?.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
const writeJson = (storage, key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch (_) { /* a preference only */ } };
/** Is the section folded, in the gig panel (`panel`) or on the Gigs screen (`page`)? */
export const isFolded = (where, storage = globalThis.localStorage) => readJson(storage, FOLD_KEY, {})?.[where] === true;
export function setFolded(where, folded, storage = globalThis.localStorage) {
    writeJson(storage, FOLD_KEY, { ...readJson(storage, FOLD_KEY, {}), [where]: Boolean(folded) });
}
/** The Gigs screen's sort of Suggested; [] is best fit first. */
export const readSort = (storage = globalThis.localStorage) => normalizeSort(readJson(storage, SORT_KEY, []));
export const writeSort = (sorts, storage = globalThis.localStorage) => writeJson(storage, SORT_KEY, normalizeSort(sorts));

/** The heading: its word folds the section, as Info's section words do. `extra` follows the word. */
export function headHtml({ folded = false, cls = 'sug-head', extra = '' } = {}) {
    return `<h2 class="${cls}"><button type="button" class="sug-word${folded ? ' off' : ''}" data-sug-fold aria-expanded="${!folded}">Suggested</button>${extra}</h2>`;
}

// ── the gig panel's rows ──

/** The panel's rows: title · artist on one line, BPM at the right, why, and + for the target. */
export function panelRowsHtml(tracks, { nearOf = new Map(), whyOf = new Map(), byId = null, target = '', mark = () => '' } = {}) {
    return `<ol class="gp-sug-rows">${(tracks || []).map((t) => {
        const hint = nearHint(nearOf.get(str(t.id)), byId);
        return `<li class="gp-sug-row" draggable="true" data-track-id="${esc(t.id)}"${hint ? ` title="${esc(hint)}"` : ''}><span class="gp-sug-name">${mark(t)}<span class="gp-t-title">${esc(t.title || 'Untitled')}</span>${t.artist ? ` <span class="gp-t-artist">· ${esc(t.artist)}</span>` : ''}</span><span class="gp-t-num">${t.bpm ? Math.round(Number(t.bpm)) : ''}</span>${whyButton(t, whyOf.get(str(t.id)), byId) || '<span></span>'}<button type="button" class="gp-sug-add" data-sug-add="${esc(t.id)}" aria-label="Add to ${esc(target || 'the target')}">${membershipMarkHtml('none')}</button></li>`;
    }).join('')}</ol>`;
}

// ── the Gigs screen's table ──

/** The width of what stands before a table's data (its ☆, its own order's #), px: + and why take it between them. */
const LEAD_WIDTH = 44;
export function leadWidth(columns) {
    const first = (columns || []).findIndex(({ key }) => !key.startsWith('__'));
    return first > 0 ? columns.slice(0, first).reduce((sum, c) => sum + (c.width || 0), 0) : LEAD_WIDTH;
}

const addCol = (target) => ({ key: '__add', width: LEAD_WIDTH / 2, sortable: false, cell: (t) => `<td class="col-sug-add"><button type="button" class="sug-add" data-sug-add="${esc(t.id)}" aria-label="Add to ${esc(target || 'the playlist')}">${membershipMarkHtml('none')}</button></td>` });
const whyCol = (whyOf, byId) => ({ key: '__why', width: LEAD_WIDTH / 2, sortable: false, cell: (t) => `<td class="col-sug-add">${whyButton(t, whyOf().get(str(t.id)), byId)}</td>` });
const menuCol = { key: '__menu', width: 44, sortable: false, cell: () => '<td class="col-menu"><button type="button" class="row-menu-btn" data-row-menu aria-label="More">⋯</button></td>' };

export function tableColumns(dataColumns, { gigContents = false, target = '', phone = PHONE, whyOf = null, byId = null } = {}) {
    const data = gigContents ? dataColumns.filter(({ key }) => key !== 'gigs' && key !== '__dots') : dataColumns;
    // On a Mac the data columns run past the window: + and why lead the row, always in reach. A phone has why in ⋯.
    return phone ? [...data, addCol(target), menuCol] : [addCol(target), ...(whyOf ? [whyCol(whyOf, byId)] : []), ...data];
}

/** The table: best fit first, or sorted by `sorts` like any table. */
export function tableHtml(tracks, { columns, sorts = [], app = null, nearOf = new Map(), byId = null, widths = {} } = {}) {
    const [primary, second] = normalizeSort(sorts);
    const rows = primary ? [...tracks].sort(sortComparator(sorts, COLUMN_BY_KEY)) : tracks;
    const cls = (key) => (primary?.key === key ? `sort-${primary.dir}` : second?.key === key ? 'two' : '');
    const col = columns.map((c) => { const w = widths[c.key] ?? c.width; return `<col data-col="${c.key}"${w ? ` style="width:${w}px"` : ''}>`; }).join('');
    const head = columns.map((c) => (c.sortable === false || c.key.startsWith('__')
        ? `<th data-col="${c.key}" class="col-nosort"><span class="col-header-label">${c.label || ''}</span></th>`
        : `<th tabindex="0" data-col="${c.key}" class="${cls(c.key)}" aria-sort="${primary?.key === c.key ? (primary.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><span class="col-header-label">${c.label}</span>${secondSortMark(second, c.key)}</th>`)).join('');
    const body = rows.map((t, i) => {
        const hint = nearHint(nearOf.get(str(t.id)), byId);
        const cells = columns.map((c) => c.cell(t, app, i).replace(/^<td/, `<td data-col="${c.key}"`)).join('');
        return `<tr class="library-table-row" draggable="true" data-row-idx="${i}" data-track-id="${esc(t.id)}"${hint ? ` title="${esc(hint)}"` : ''}>${cells}</tr>`;
    }).join('');
    return { html: `<div class="library-table-wrapper sug-table"><table class="library-table track-table"><colgroup>${col}</colgroup><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`, rows };
}

// The search's rows. A merged Collection row may represent a different copy from the one held by the playlist;
// a copy Collection lists on its own can still be found and added.
function candidates(rows, held) {
    const seen = new Set(held);
    return rows.filter((row) => {
        const ids = [row.id, ...(row._duplicateIds || [])].map(str);
        if (ids.some((id) => seen.has(id))) return false;
        ids.forEach((id) => seen.add(id));
        return true;
    });
}

// One gig's Suggested is on screen at a time: the last one's resize listener goes first.
let dropResize = null;

/** Keep the search field mounted through sorts, fold changes and late similarity answers. */
export async function mountPageSuggested(host, {
    app, members = [], byId, gigContents = false, searchCandidates = null, addTo = null, target = '',
    context = null, lead = () => LEAD_WIDTH, stale = () => false, source = suggestionsFor, storage = globalThis.localStorage,
}) {
    if (!host) return null;
    host.hidden = true;
    if (!members.length && !gigContents) return null;
    const held = new Set(members.map(str));
    const columns = tableColumns(app?._orderedColumns?.() || [], { gigContents, target, byId, whyOf: () => (query ? new Map() : whyOf) });
    const field = gigContents && searchCandidates ? '<input type="search" class="sug-search" placeholder="Search Collection" aria-label="Search Collection">' : '';
    const label = gigContents && target ? `<span class="sug-target">for ${esc(target)}</span>` : '';
    host.classList.toggle('is-gig-contents', gigContents);
    host.innerHTML = headHtml({ cls: 'lp-section-title sug-head', extra: label + field + '<span class="sug-sort"></span>' }) + '<div class="sug-results"></div>';
    const results = host.querySelector('.sug-results');
    const word = host.querySelector('.sug-word');
    const input = host.querySelector('.sug-search');
    const obsolete = () => stale() || !host.isConnected || !host.contains(results);
    // Title takes the same share here as in the gig's own table above.
    const fit = () => { if (gigContents) fitGigTitle(results.querySelector('.sug-table'), columns, app?._colWidths || {}); };
    dropResize?.();
    dropResize = null;
    if (gigContents) {
        const resized = () => fit();
        globalThis.window?.addEventListener?.('resize', resized);
        dropResize = () => globalThis.window?.removeEventListener?.('resize', resized);
    }
    let tracks = [], nearOf = new Map(), whyOf = new Map(), shown = [], message = members.length ? LOADING : EMPTY;
    let query = '', matches = [], searchMessage = '', generation = 0;
    const pending = new Set();
    const paint = () => {
        const folded = isFolded('page', storage);
        const sorts = readSort(storage);
        const rows = query ? matches : tracks;
        const menu = `<details class="pl-more sug-more"><summary class="lp-action" aria-label="More">⋯</summary><div class="pl-menu" role="menu"><button type="button" role="menuitemcheckbox"${sorts.length ? '' : ' aria-checked="true"'} data-sug-closest>Best fit first</button></div></details>`;
        word.textContent = query ? 'Search results' : 'Suggested';
        word.setAttribute('aria-expanded', String(!folded));
        word.classList.toggle('off', folded);
        if (input) input.hidden = folded;
        host.querySelector('.sug-sort').innerHTML = folded || !rows.length || query ? '' : menu;
        host.classList.toggle('is-folded', folded);
        // Its columns stand under the table's above, whatever that one leads with.
        const own = columns.filter((c) => c.key === '__add' || c.key === '__why');
        if (!PHONE) for (const c of own) c.width = lead() / own.length;
        host.style.setProperty('--sug-lead', `${lead()}px`);
        const table = tableHtml(rows, { columns, sorts, app, nearOf: query ? new Map() : nearOf, byId, widths: app?._colWidths || {} });
        shown = table.rows;
        results.innerHTML = folded ? '' : rows.length ? table.html : `<p role="status" class="sug-unavailable">${query ? searchMessage : message}</p>`;
        fit();
        const tbody = results.querySelector('tbody');
        if (tbody) wireTrackDrag(tbody, { idsFor: (id) => [str(id)] });
        for (const button of results.querySelectorAll('[data-sug-add]')) button.disabled = pending.has(button.dataset.sugAdd);
    };
    if (input) input.oninput = async () => {
        const at = ++generation;
        query = input.value.trim();
        matches = [];
        searchMessage = 'Searching…';
        paint();
        if (!query) return;
        try {
            const rows = await searchCandidates(query);
            if (at !== generation || obsolete()) return;
            matches = candidates(rows, held).slice(0, 8);
            searchMessage = 'No matches';
        } catch {
            if (at !== generation || obsolete()) return;
            searchMessage = 'Search unavailable';
        }
        paint();
    };
    const addTrack = async (button) => {
        const id = button.dataset.sugAdd;
        if (pending.has(id) || obsolete()) return;
        pending.add(id);
        button.disabled = true;
        try { await addTo?.([id]); }
        catch { app?.showNotification?.('Could not add track.', 'error'); }
        finally {
            pending.delete(id);
            if (!obsolete()) {
                for (const b of results.querySelectorAll('[data-sug-add]')) if (b.dataset.sugAdd === id) b.disabled = false;
            }
        }
    };
    const play = (id) => {
        const track = shown.find((t) => str(t.id) === str(id));
        if (track) app?.playLocalTrack?.(track, shown.filter(isLocalPlayable), context);
    };
    // As every table's headings: up, down, then back to best fit; with Shift, the second sort.
    const sortBy = (th, shift) => { writeSort(nextTableSort(readSort(storage), th.dataset.col, { shift }), storage); paint(); };
    host.onclick = (e) => {
        const t = e.target;
        if (t.closest('[data-sug-fold]')) { setFolded('page', !isFolded('page', storage), storage); return paint(); }
        if (t.closest('[data-sug-closest]')) { writeSort([], storage); return paint(); }
        const why = t.closest('[data-sug-why]');
        if (why) { e.preventDefault(); return toggleWhy(why.closest('tr'), whyOf.get(str(why.dataset.sugWhy)), byId); }
        const add = t.closest('[data-sug-add]');
        if (add) { e.preventDefault(); if (e.detail > 1) return; return addTrack(add); }
        const th = t.closest('th[data-col]');
        if (th && !th.classList.contains('col-nosort')) return sortBy(th, e.shiftKey);
        if (opensElsewhere(e) && t.closest('a[href^="#/"]')) return undefined;
        const ent = readEntityLink(t);
        if (ent) {
            e.preventDefault();
            const track = ent.type === 'track' ? shown.find((x) => str(x.id) === str(ent.name)) : null;
            if (!track) return openEntity(app, ent);
            return titlePress(e, { id: track.id, plays: supports('playback') && isLocalPlayable(track), open: () => openEntity(app, ent), play: () => play(track.id) });
        }
        const pl = t.closest('[data-playlist-gig]');
        if (pl) { e.preventDefault(); return app?.navigate?.(playlistLinkRoute(pl.dataset.playlistGig, pl.dataset.playlistLane)); }
        const lab = t.closest('.cell-label-link');
        if (lab?.dataset.label) { e.preventDefault(); return app?.navigate?.({ view: 'label', name: lab.dataset.label }); }
        const art = t.closest('.cell-artist-link');
        if (art?.dataset.artist) { e.preventDefault(); return app?.navigate?.({ view: 'artist', name: art.dataset.artist }); }
        // A row: its track in Info.
        const row = t.closest('tr[data-track-id]');
        if (row && !t.closest('a, button, input')) {
            const track = shown.find((x) => str(x.id) === row.dataset.trackId);
            return infoPress(e, { showing: PHONE || app?.rightSlot?.shows?.('details'), plays: supports('playback') && isLocalPlayable(track), open: () => app?._showTrackInfo?.(row.dataset.trackId) });
        }
        return undefined;
    };
    host.ondblclick = (e) => {
        if (e.target.closest('a, button, input')) return;
        const row = e.target.closest('tr[data-track-id]');
        if (row) { e.preventDefault(); play(row.dataset.trackId); }
    };
    host.oncontextmenu = (e) => {
        const row = e.target.closest('tr[data-track-id]');
        if (!row || e.target.closest('a, button, input, select')) return;
        e.preventDefault();
        const track = shown.find((t) => str(t.id) === row.dataset.trackId) || null;
        const said = query ? null : whyOf.get(row.dataset.trackId);
        const extra = whyHtml(said, byId) ? [{ id: 'why', label: 'Why suggested', run: () => { if (row.isConnected && !row.nextElementSibling?.classList.contains('sug-why-row')) toggleWhy(row, said, byId); row.nextElementSibling?.scrollIntoView?.({ block: 'nearest' }); } }] : [];
        app?._openRowContextMenu?.({ trackIds: [row.dataset.trackId], x: e.clientX, y: e.clientY, source: 'Suggested', track, extra });
    };
    host.onkeydown = (e) => {
        const th = e.target.closest?.('th[data-col]');
        if (th && e.target === th && !th.classList.contains('col-nosort') && ['Enter', ' '].includes(e.key)) { e.preventDefault(); sortBy(th, e.shiftKey); host.querySelector(`th[data-col="${th.dataset.col}"]`)?.focus(); }
    };
    if (gigContents) { paint(); host.hidden = false; }
    let ranked, why = UNAVAILABLE;
    try { ranked = members.length ? await source(members, []) : []; } catch (error) { ranked = null; why = whyNot(error); }
    if (obsolete()) return null;
    if (ranked) {
        ({ tracks, nearOf, whyOf } = pickSuggestions(ranked, byId, { members, limit: PAGE_ROWS }));
        if (!tracks.length && !gigContents) return null;
        message = members.length ? NONE : EMPTY;
    } else message = why;
    if (!query) paint();
    host.hidden = false;
    return ranked ? { tracks, nearOf } : null;
}
