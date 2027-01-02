/**
 * Pure builders for the Collection page header: the tab controls, the filter
 * band and the filter line. No `document` access.
 */
import { escapeHtml } from './html.js';
import { ICONS } from './symbols.js';
import { facetButtonHtml } from './facet-picker.js';
import { addedFace, todayIso } from './added-window.js';

export { addedPreset, addedFace } from './added-window.js';
import { serializeFilter, yearRangeText } from './router.js';
import { scopeFor } from './header-profiles.js';
import { supports } from './capabilities.js';
import { IN_VIEW_GLYPH } from './graph/in-view.js';

export { scopeFor };

export const COLLECTION_VIEWS = ['collection', 'artists', 'albums', 'labels', 'tags'];

/** The band's controls in its order. `more` ones sit behind More unless they hold a value. */
export const FILTER_CONTROLS = [
    { key: 'genres', label: 'Genre' }, { key: 'subgenres', label: 'Subgenre' }, { key: 'tags', label: 'Tag' },
    { key: 'years', label: 'Year' }, { key: 'bpm', label: 'BPM' }, { key: 'dateAdded', label: 'Added' },
    { key: 'artists', label: 'Artist', more: true }, { key: 'albums', label: 'Album', more: true },
    { key: 'labels', label: 'Label', more: true }, { key: 'keys', label: 'Key', more: true },
    { key: 'camelot', label: 'Camelot', more: true }, { key: 'sources', label: 'Source', more: true },
];

const FACET_KEYS = ['genres', 'subgenres', 'artists', 'albums', 'labels', 'tags', 'sources', 'years', 'keys'];

/** The filter state a routed view opens with. Moving among the five Collection
 *  views with the same `f` keeps the live state object, so its session fields
 *  (the saved filter it came from) survive a tab switch. A `saved:<id>` link
 *  is the same filter when the live state holds that saved filter's rules.
 *  Any other filter, an unreadable link, or another scope opens the route's
 *  own, keeping the frozen id list. */
export function routeFilterState(route, { activeScope, state, empty }) {
    const scope = route.filterScope || scopeFor(route.view);
    const asked = route.filter || null;
    const sameSaved = asked?.savedRules
        ? !!state?.rules && state.crateId === asked.savedRules && (asked.search || '') === (state.search || '')
        : serializeFilter(asked) === serializeFilter(state);
    const same = !!state && scope === activeScope && !asked?.invalidFilter && sameSaved;
    if (same) return { scope, state };
    const base = asked || empty();
    return { scope, state: { ...base, ids: state?.ids ?? null } };
}

function hasValue(key, state) {
    if (key === 'camelot') return !!state.camelotCompatible;
    if (key === 'bpm') return !!state.bpmRange;
    if (key === 'dateAdded') return !!state.dateAddedRange;
    if (key === 'years') return !!state.yearRange || !!state.years?.length;
    return !!state[key]?.length;
}

/** The band's controls; Subgenre only where a genre is written `Parent: Sub` (capabilities.js). */
export function visibleControls() {
    return FILTER_CONTROLS.map((c) => c.key).filter((k) => k !== 'subgenres' || supports('genreParents'));
}

export function activeConditionCount(state = {}) {
    let n = 0;
    for (const k of FACET_KEYS) n += state[k]?.length || 0;
    if (state.bpmRange) n += 1;
    if (state.yearRange) n += 1;
    if (state.camelotCompatible) n += 1;
    if (state.dateAddedRange) n += 1;
    if (state.matchMode === 'any') n += 1;
    return n;
}

/** How many of what a view shows, said once in it: "4,326 artists", "1 label". */
export function countText(n, unit = 'tracks') {
    return `${Number(n).toLocaleString('en-US')} ${n === 1 ? unit.replace(/s$/, '') : unit}`;
}

/** The tab controls: a view's own (`before` and `after`) either side of Filter, which
 *  on the Mac is the place card's (`place: false`). */
export function controlsHtml({ filterCount, bandOpen, before = '', after = '', viewSwitch = '', place = true }) {
    return '<div class="tab-controls">'
        + viewSwitch
        + before
        + (place ? placeControlsHtml({ filterCount, bandOpen }) : '')
        + after
        + '</div>';
}

/** Filter, with the count of what it holds (Favorites counts as one). */
export function placeControlsHtml({ filterCount, bandOpen }) {
    const on = bandOpen || filterCount ? ' on' : '';
    const badge = filterCount > 0 ? ` <span class="n">${filterCount}</span>` : '';
    return `<button type="button" class="ctl${on}" data-filter-toggle aria-expanded="${bandOpen ? 'true' : 'false'}" aria-label="Filter" title="Filter">${ICONS.filter}${badge}</button>`;
}

/** The band's Favorites: one press while one favourites collection is in use; with more
 *  (`menu`) it opens a menu of them. `label` is the face while on (★, ★♥…). */
export function favoritesHtml({ on = false, label = '★', menu = false }, escapeHtml) {
    const face = on ? `Favorites <b>${escapeHtml(label)}</b>` : 'Favorites';
    const aria = menu ? 'aria-haspopup="true"' : `aria-pressed="${on}"`;
    return `<button type="button" class="filter-select facet-btn${on ? ' set' : ''}" data-fav-only ${aria} title="Favorites (*)">${face}</button>`;
}

/** The band's chips: the saved filters, then the pinned ones. */
export function savedChips(crates, { activeCrateId = null, modified = false } = {}) {
    return [...(crates || [])]
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.createdAt || 0) - (b.createdAt || 0))
        .map((c) => {
            const on = c.id === activeCrateId;
            return { id: c.id, name: c.name, on, modified: on && !!modified };
        });
}

/** A small histogram of `values`, 20 buckets (BPM and Year). It starts at the 1st percentile,
 *  so a few stray low values do not squeeze the rest into one bar. */
export function sparklineSvg(span) {
    if (!span || !span.values || span.values.length === 0) return '';
    const buckets = 20;
    const sorted = [...span.values].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.01)];
    const width = Math.max(1, span.max - lo);
    const counts = new Array(buckets).fill(0);
    for (const v of sorted) if (v >= lo) counts[Math.min(buckets - 1, Math.floor(((v - lo) / width) * buckets))]++;
    let peak = 1;
    for (const c of counts) if (c > peak) peak = c;
    const w = 80, h = 18, bw = w / buckets;
    const bars = counts.map((c, i) => {
        const bh = (c / peak) * h;
        return `<rect x="${(i * bw).toFixed(2)}" y="${(h - bh).toFixed(2)}" width="${(bw - 0.5).toFixed(2)}" height="${bh.toFixed(2)}"/>`;
    }).join('');
    return `<svg class="filter-bpm-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${bars}</svg>`;
}

/** A range pair's inputs: what the filter holds, or a draft that could not be read ({ min, max, error }), with its reason. */
function rangeHtml({ name, cls, label = '', set, range, draft, words, spark, escapeHtml }) {
    const v = draft || range || {}, bad = Boolean(draft?.error);
    const input = (end, word, place) => `<input type="text" inputmode="numeric" data-${name}-${end} placeholder="${place}" value="${escapeHtml(String(v[end] ?? ''))}" aria-label="${word}"${bad ? ` aria-invalid="true" aria-describedby="${name}Error"` : ''}>`;
    return `<span class="${cls}${set ? ' set' : ''}${bad ? ' is-invalid' : ''}">${label ? `${label} ` : ''}${input('min', words[0], words[2])} – ${input('max', words[1], words[3])}${spark}</span>`
        + (bad ? `<span class="field-error" id="${name}Error" role="alert">${escapeHtml(draft.error)}</span>` : '');
}

function controlHtml(key, { options, state, escapeHtml, today, drafts = {} }) {
    const def = FILTER_CONTROLS.find((c) => c.key === key);
    const label = escapeHtml(def.label);
    if (key === 'bpm') {
        return rangeHtml({ name: 'bpm', cls: 'filter-bpm', set: state.bpmRange, range: state.bpmRange, draft: drafts.bpm, words: ['BPM min', 'BPM max', 'BPM', 'BPM'], spark: sparklineSvg(options?.bpm), escapeHtml });
    }
    if (key === 'years') {
        return rangeHtml({ name: 'year', cls: 'filter-bpm filter-year', label, set: state.yearRange, range: state.yearRange, draft: drafts.year, words: ['Year from', 'Year to', 'from', 'to'], spark: sparklineSvg(options?.yearSpan), escapeHtml });
    }
    if (key === 'camelot') {
        const cls = state.camelotCompatible ? 'filter-select set' : 'filter-select';
        return `<label class="${cls}"><input type="checkbox" data-camelot${state.camelotCompatible ? ' checked' : ''}> ${label}</label>`;
    }
    if (key === 'dateAdded') {
        const face = addedFace(state.dateAddedRange, today);
        return `<button type="button" class="filter-select facet-btn${face ? ' set' : ''}" data-added-btn aria-haspopup="dialog" aria-expanded="false">${label}${face ? ` <b>${escapeHtml(face)}</b>` : ''}</button>`;
    }
    return facetButtonHtml({ cat: key, label: def.label, active: state[key] || [], escapeHtml });
}

/** The band's Year inputs as { min, max } (an empty end is open, reversed ends swap), null when both
 *  are empty, undefined when one isn't four digits. */
export function yearInputRange(minText, maxText) {
    const ends = [minText, maxText].map((t) => String(t ?? '').trim());
    if (!ends[0] && !ends[1]) return null;
    if (ends.some((t) => t && !/^\d{4}$/.test(t))) return undefined;
    let [min, max] = ends.map((t) => (t ? Number(t) : null));
    if (min != null && max != null && min > max) [min, max] = [max, min];
    return { min, max };
}

/** The band's BPM inputs as { range } (either end may be open; null clears) or { error }. */
export function bpmInputRange(minText, maxText) {
    const ends = [minText, maxText].map((t) => String(t ?? '').trim());
    if (!ends[0] && !ends[1]) return { range: null };
    if (ends.some((t) => t && !/^\d+(\.\d+)?$/.test(t))) return { error: 'BPM is a number' };
    let [min, max] = ends.map((t) => (t ? Number(t) : null));
    if (min != null && max != null && min > max) [min, max] = [max, min];
    return { range: { min, max } };
}

/** The band's controls in order: the main row (a `more` control with a value included), then
 *  with `more` open the rest. Returns { main, rest }: `rest` is what More reveals. */
/** Focus moving from `target` to `next` in the band: 'year' or 'bpm' when it leaves that range's
 *  pair of inputs (From → To stays inside, so nothing commits and repaints under the click). */
export function rangeLeft(target, next) {
    const pair = target?.closest?.('.filter-bpm');
    if (!pair || !target.matches?.('input')) return null;
    if (next && pair.contains(next)) return null;
    return pair.classList.contains('filter-year') ? 'year' : 'bpm';
}

export function bandRows(controls, state = {}, keep = null) {
    const main = [], rest = [];
    for (const key of controls) {
        const def = FILTER_CONTROLS.find((c) => c.key === key);
        if (!def) continue;
        (def.more && key !== keep && !hasValue(key, state) ? rest : main).push(key);
    }
    return { main, rest };
}

/** `saved` draws the Saved row and `rules` the Rules button (the viewer has neither); `more`
 *  opens the controls behind More (one that holds a value shows without it); `drafts` ({ bpm, year }) are
 *  ranges typed and not readable, each with its reason; `keep` (an open picker's facet) stays in the main row;
 *  `count` (tracks matching) leads the foot; `fav` ({ on, label, menu }) leads the filter row. */
export function bandHtml({ chips = [], hasFilter, controls = [], options, state = {}, rulesMode, rulesSummary = '', saved = true, rules = true, more = false, keep = null, count = null, unit = 'tracks', today = todayIso(), fav = null, drafts = {}, escapeHtml }) {
    const activeCrate = chips.some((c) => c.on);
    const chipHtml = chips.map((c) => {
        let h = `<button type="button" class="chip-s${c.on ? ' on' : ''}" data-crate-id="${escapeHtml(c.id)}">${escapeHtml(c.name)}</button>`;
        if (c.on && c.modified) h += '<button type="button" class="chip-s" data-update-crate>Update</button><button type="button" class="chip-s" data-save-crate>Save as new</button>' + `<button type="button" class="chip-s" data-crate-id="${escapeHtml(c.id)}">Revert</button>`;
        return h;
    }).join('');
    const save = hasFilter && !activeCrate ? '<button type="button" class="chip-s" data-save-crate>+ Save current</button>' : '';
    const { main, rest } = bandRows(controls, state, keep);
    const shown = more ? [...main, ...rest] : main;
    const moreBtn = rest.length ? `<button type="button" class="band-more" data-band-more aria-expanded="${more}">${more ? 'Less' : 'More'}</button>` : '';
    const favHtml = fav ? favoritesHtml(fav, escapeHtml) : '';
    const filterRow = rulesMode
        ? `<div class="row filter-rules">${favHtml}<span>${escapeHtml(rulesSummary)}</span><button type="button" class="chip-s" data-clear-rules>Clear</button></div>`
        : `<div class="row">${favHtml}${shown.map((k) => controlHtml(k, { options, state, escapeHtml, today, drafts })).join('')}${moreBtn}</div>`;
    const countHtml = Number.isFinite(count) ? `<span class="band-count">${Number(count).toLocaleString('en-US')} ${escapeHtml(unit)}</span>` : '';
    return '<div class="filter-band">'
        + (saved ? '<span class="band-label">Saved</span>' + `<div class="row">${chipHtml}${save}</div>` : '')
        + '<span class="band-label">Filter</span>'
        + filterRow
        + `<div class="band-foot">${countHtml}${rules ? '<button type="button" data-edit-rules>Rules</button>' : ''}</div>`
        + '</div>';
}

/** `lead` puts conditions first (☆, never folded), `extra` appends conditions the filter state does not hold (rules, a
 *  frozen id list, the health and sound-issue narrowings) as `{ cat, value, label }`.
 *  `swatches` (on the graph) maps a lower-case subgenre value to its colour. */
export function filterLineModel(state = {}, { crateName = '', modified = false, labels = {}, max = 6, lead = [], extra = [], swatches = null, around = null, inView = null } = {}) {
    const pills = lead.map((e) => ({ cat: e.cat, value: String(e.value ?? ''), label: String(e.label) }));
    if (state.search) pills.push({ cat: 'search', value: String(state.search), label: `“${state.search}”` });
    for (const { key } of FILTER_CONTROLS) {
        if (!FACET_KEYS.includes(key)) continue;
        for (const v of state[key] || []) {
            const pill = { cat: key, value: String(v), label: String(v) };
            const swatch = key === 'subgenres' ? swatches?.get(String(v).toLowerCase()) : null;
            if (swatch) pill.swatch = swatch;
            pills.push(pill);
        }
    }
    if (state.bpmRange) {
        const { min, max: hi } = state.bpmRange;
        const has = (n) => n !== undefined && n !== null && n !== '';
        const text = has(min) && has(hi) ? `${min}–${hi}` : has(min) ? `${min}+` : `to ${hi}`;
        pills.push({ cat: 'bpm', value: `${has(min) ? min : ''}-${has(hi) ? hi : ''}`, label: `BPM ${text}` });
    }
    if (state.yearRange) {
        const { min, max: hi } = state.yearRange;
        pills.push({ cat: 'yearRange', value: `${min ?? ''}-${hi ?? ''}`, label: `Year ${yearRangeText(state.yearRange)}` });
    }
    if (state.camelotCompatible) pills.push({ cat: 'camelot', value: '1', label: 'Camelot' });
    if (state.dateAddedRange?.window) {
        pills.push({ cat: 'dateAdded', value: state.dateAddedRange.window, label: `Added ${addedFace(state.dateAddedRange)}` });
    } else if (state.dateAddedRange) {
        const { from, to } = state.dateAddedRange;
        const text = from && to ? `${from} – ${to}` : from ? `from ${from}` : `to ${to}`;
        pills.push({ cat: 'dateAdded', value: `${from || ''}..${to || ''}`, label: `Added ${text}` });
    }
    if (state.matchMode === 'any') pills.push({ cat: 'match', value: 'any', label: 'Match any' });
    for (const e of extra) pills.push({ cat: e.cat, value: String(e.value ?? ''), label: String(e.label) });
    const catLabels = { ...Object.fromEntries(FILTER_CONTROLS.map((c) => [c.key, c.label])), ...labels };
    let shown = pills.map((p) => ({ ...p, catLabel: catLabels[p.cat] }));
    let overflow = 0;
    if (shown.length > max) {
        overflow = shown.length - (max - 1);
        shown = shown.slice(0, max - 1);
    }
    // The subgraph's pill leads, then what's in view: they are the map's, not Filter's conditions, and never in the overflow.
    if (inView) shown.unshift({ cat: 'inview', value: String(inView.count ?? ''), label: inView.count == null ? 'In view unavailable' : `In view · ${Number(inView.count).toLocaleString()}` });
    if (around?.id) shown.unshift({ cat: 'around', value: String(around.id), label: String(around.name || '') });
    return { saved: crateName || '', modified: !!modified && !!crateName, pills: shown, overflow };
}

/**
 * A token in the place card (STYLE.md, Controls): a condition on what the map shows that is not one
 * of Filter's, drawn as the item's shape in its colour (or the token's symbol), its words, then ×.
 * Its name is one button, × another. `around`: "Around <name>" for the subgraph's centre.
 */
export function placeTokenHtml({ token, value, glyph = '', words, nameAttrs = '', nameTitle = '', leaveAttrs = '', leaveLabel = '' }, { escapeHtml }) {
    return `<span class="place-token" data-token="${escapeHtml(token)}" data-token-value="${escapeHtml(value)}"><button type="button" class="place-token-name" ${nameAttrs}${nameTitle ? ` title="${escapeHtml(nameTitle)}"` : ''}>${glyph}<span class="place-token-words">${words}</span></button><button type="button" class="place-token-x" ${leaveAttrs} aria-label="${escapeHtml(leaveLabel)}" title="${escapeHtml(leaveLabel)}">×</button></span>`;
}

/** What's in view (graph/in-view.js): a viewfinder and the count of rows. Its name shows the map, × clears it. */
export function inViewTokenHtml(inView, { escapeHtml }) {
    if (!inView) return '';
    const words = inView.count == null ? 'In view unavailable' : `In view · <b>${escapeHtml(Number(inView.count).toLocaleString())}</b>`;
    return placeTokenHtml({ token: 'inview', value: String(inView.count ?? ''), glyph: IN_VIEW_GLYPH, words, nameAttrs: 'data-inview-show', nameTitle: 'Show on map', leaveAttrs: 'data-inview-leave', leaveLabel: 'Show all matches' }, { escapeHtml });
}

/** What New Releases is narrowed to: the artist's or label's shape and name. Its name opens its page, × shows every new release. */
export function onlyTokenHtml(only, { escapeHtml, glyph = '' }) {
    if (!only?.id) return '';
    return placeTokenHtml({ token: 'only', value: String(only.id), glyph, words: `<b>${escapeHtml(String(only.name || ''))}</b>`, nameAttrs: 'data-only-show', nameTitle: 'Open page', leaveAttrs: 'data-only-leave', leaveLabel: 'Show every new release' }, { escapeHtml });
}

/** The subgraph's token: Around <name>, the centre's shape in its map colour. */
export function aroundTokenHtml(around, { escapeHtml, glyph = '' }) {
    if (!around?.id) return '';
    return placeTokenHtml({ token: 'around', value: String(around.id), glyph, words: `Around <b>${escapeHtml(String(around.name || ''))}</b>${around.context ? ' <span class="place-token-note">not in results</span>' : ''}`, nameAttrs: 'data-around-show', nameTitle: 'Show on map', leaveAttrs: 'data-around-leave', leaveLabel: 'Leave the subgraph' }, { escapeHtml });
}

/**
 * The line under the header, in one order wherever it shows: Around, In view, the saved filter, the
 * text and the facets (the last ones folded into +N), how many results, Clear, then the trail. `way`
 * ({ label, count }), with nothing left: the one condition to let go of.
 */
export function placeLineHtml(model, { escapeHtml, tokens = '', count = null, unit = 'tracks', trail = '', way = null, notes = [] }) {
    const line = filterLineHtml(model, { escapeHtml });
    if (!tokens && !line && !trail) return '';
    const n = count == null || !(tokens || line) ? '' : `<span class="line-count" role="status">${escapeHtml(countText(count, unit))}</span>${way ? `<button type="button" class="way-back" data-way-back>Without ${escapeHtml(way.label)} · ${Number(way.count).toLocaleString('en-US')}</button>` : ''}`;
    // What the filter couldn't do here (Discover): each part left alone, and the rows it can't judge.
    const said = notes.map((x) => `<span class="line-note">${x.text ? escapeHtml(x.text) : ''}${x.button ? `<button type="button" class="way-back" ${x.data || ''}>${escapeHtml(x.button)}</button>` : ''}</span>`).join('');
    const inner = line.replace(/^<div class="filter-line">|<\/div>$/g, '');
    const cut = inner.lastIndexOf('<button type="button" class="clear"');
    const conditions = cut < 0 ? inner : inner.slice(0, cut), clear = cut < 0 ? '' : inner.slice(cut);
    return (tokens || line ? `<div class="filter-line">${tokens}${conditions}${n}${said}${clear}</div>` : '') + trail;
}

export function filterLineHtml(model, { escapeHtml }) {
    if (!model.pills.length && !model.saved) return '';
    const saved = model.saved
        ? `<span class="saved">${escapeHtml(model.saved)}${model.modified ? ' · modified' : ''}</span>` : '';
    const pills = model.pills.map((p) => {
        // Around <name>: a press on the name shows the subgraph on the map, × leaves it.
        if (p.cat === 'around') return `<span class="filter-pill filter-around" data-pill-cat="around" data-pill-value="${escapeHtml(p.value)}"><button type="button" class="around-name" data-around-show title="Show on map"><b>Around</b> ${escapeHtml(p.label)}</button><button type="button" class="x" data-around-leave aria-label="Leave the subgraph">×</button></span>`;
        // What's in view: the same pill, a viewfinder and the count of rows.
        if (p.cat === 'inview') return `<span class="filter-pill filter-around filter-inview" data-pill-cat="inview" data-pill-value="${escapeHtml(p.value)}"><button type="button" class="around-name" data-inview-show title="Show on map">${IN_VIEW_GLYPH}${escapeHtml(p.label)}</button><button type="button" class="x" data-inview-leave aria-label="Show all">×</button></span>`;
        const isFacet = FACET_KEYS.includes(p.cat);
        const swatch = p.swatch ? `<span class="pill-swatch" style="background:${escapeHtml(p.swatch)}"></span>` : '';
        const inner = isFacet
            ? `${swatch}<b>${escapeHtml(p.catLabel || p.cat)}</b> ${escapeHtml(p.label)}`
            : `<b>${escapeHtml(p.label)}</b>`;
        return `<button type="button" class="filter-pill" data-pill-cat="${p.cat}" data-pill-value="${escapeHtml(p.value)}">${inner} <span class="x">×</span></button>`;
    }).join('');
    const more = model.overflow ? `<button type="button" class="filter-pill" data-pill-more>+${model.overflow}</button>` : '';
    // Clear clears the filter and leaves the subgraph: the pill alone has none.
    const alone = !model.saved && !model.overflow && model.pills.every((p) => p.cat === 'around' || p.cat === 'inview');
    return `<div class="filter-line">${saved}${pills}${more}${alone ? '' : '<button type="button" class="clear" data-clear-filters>Clear filters</button>'}</div>`;
}

/** Whether two filter states select the same tracks: a saved filter against
 *  the live one. Missing facets read as empty, so a filter saved before a
 *  facet existed, or read back through the hash, is not "modified". Facet
 *  order does not matter; session fields (crateId, savedRules) are ignored. */
export function sameFilter(a, b) {
    if (!a || !b) return a === b;
    const list = (s, k) => (Array.isArray(s[k]) ? s[k].map(String).sort() : []);
    for (const k of FACET_KEYS) {
        const x = list(a, k);
        const y = list(b, k);
        if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
    }
    const range = (r) => (r ? [r.min, r.max, r.from || null, r.to || null, r.window || null].map((v) => v ?? null).join('|') : '');
    if (range(a.bpmRange) !== range(b.bpmRange) || range(a.dateAddedRange) !== range(b.dateAddedRange)) return false;
    if (range(a.yearRange) !== range(b.yearRange)) return false;
    if (!!a.camelotCompatible !== !!b.camelotCompatible) return false;
    if ((a.search || '') !== (b.search || '')) return false;
    if ((a.matchMode === 'any') !== (b.matchMode === 'any')) return false;
    if (JSON.stringify(a.ids || null) !== JSON.stringify(b.ids || null)) return false;
    return JSON.stringify(a.rules || null) === JSON.stringify(b.rules || null);
}

/** What Esc closes first: the search field while it has focus (its text, then the field),
 *  then on a header view the Listen sheet, a saved filter's menu, a band picker, the filter band, the
 *  expanded slot, the selection, then the search. */
export function escapeTarget({ fieldFocused, sheetOpen, crateMenuOpen, pickerOpen, bandOpen, slotExpanded, hasSelection, hasAround } = {}) {
    if (fieldFocused) return 'field';
    if (sheetOpen) return 'sheet';
    if (crateMenuOpen) return 'crate-menu';
    if (pickerOpen) return 'picker';
    if (bandOpen) return 'band';
    if (slotExpanded) return 'slot';
    if (hasSelection) return 'selection';
    if (hasAround) return 'around';
    return null;
}

/** The table's empty state. `clearable` (a header view, where the filter is
 *  the page's) adds Clear; playlists and entity pages show the heading alone. */
export function emptyTableHtml({ clearable, state = {}, favorites = false }) {
    const extra = [];
    if (state.rules) extra.push({ cat: 'rules', label: 'Rules' });
    if (favorites) extra.push({ cat: 'favorites', label: 'Favorites' });
    const { pills } = filterLineModel(state, { extra, max: Infinity });
    const choices = pills.map(({ cat, label, value }) =>
        `<button class="chip-s" type="button" data-remove-filter="${escapeHtml(cat)}" data-value="${escapeHtml(value)}" aria-label="Remove ${escapeHtml(label)}">${escapeHtml(label)} ×</button>`).join(' ');

    return clearable
        ? `<div class="empty-state"><h3>No matching tracks</h3>${choices ? `<p>Remove a filter to broaden the results</p><p>${choices}</p>` : ''}<button type="button" class="btn-link" data-clear-filters>Clear filters</button></div>`
        : '<div class="empty-state"><h3>No matching tracks</h3></div>';
}
