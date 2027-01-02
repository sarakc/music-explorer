// Connections, the one list in Info of what a thing connects to (docs/guide/info.md): a row of the
// kinds' lines, each its switch, then every name once with the reason beside it. Around set, it is
// the centre's list, led by what ties the thing in Info to it; else the thing's own. It reads the
// same result the map and the table do (around-scope.js), so every member is here by name.
import { nameHtml } from './info-items.js';
import { escapeHtml as esc } from './html.js';
import { buildingText } from './graph/atlas-data.js';
import { LAYER_NAMES, STEPS, lastLayer, nextStep } from './explore/layers.js';
import { LIST_ORDER, evidenceOf, kindsOf, mergeGroups } from './explore/relations.js';
import { chooseMembers } from './explore/results.js';
import { lineSample } from './graph/connection-lines.js';
import { originWord, reasonLine } from './graph/reason-words.js';

/** Names a press on More adds to each group once it has all its places on the map. */
export const LIST_PAGE = 24;
const plural = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

/** What a reason is called before its words: its group, or nothing for a likeness that rests first on shared lists, which says nothing about sound (U4). */
export const reasonName = (r) => (r?.reason === 'alike' && r.features?.[0]?.signal === 'curation' ? '' : LAYER_NAMES[r?.reason] || '');

/** One recorded or scored reason in words. */
export function reasonWordsOf(r) {
    if (r?.reason === 'made') return r.count > 1 ? `${r.title ? `${r.title} · ` : ''}${plural(r.count, 'track')}` : r.title || plural(1, 'track');
    if (r?.reason === 'label') return r.label || '';
    if (r?.reason === 'tags') return r.count > 1 ? `${r.tag} · ${plural(r.count, 'tag')}` : r.tag || '';
    return (r?.features || []).map(reasonLine).filter(Boolean).slice(0, 2).join(', ');
}

/**
 * The one list: `{ kinds, rows, total, more, failed }`. `kinds`: each group with anything in it, in LIST_ORDER, with its
 * `state` (failed | reading | more | end) and `total`; `rows`: what those that are on show, their places and the names listed past
 * them (`listed`), each thing once; `total`: how many they hold together (`counts`, relations.js countKinds); `more`: the groups with names left.
 */
export function connectionList(groups = [], { listed = {}, failed = new Set(), reading = new Set(), counts = null } = {}) {
    const last = STEPS[STEPS.length - 1];
    const kinds = LIST_ORDER.map((key) => groups.find((g) => g.key === key)).filter(Boolean).map((g) => {
        const shown = [...g.items, ...(g.limit >= last ? g.rest.slice(0, listed[g.key] || 0) : [])], left = g.items.length + g.rest.length - shown.length;
        const state = failed.has(g.key) ? 'failed' : reading.has(g.key) ? 'reading' : left > 0 || !g.complete ? 'more' : 'end';
        return { key: g.key, on: g.on, shown, state, limit: g.limit, complete: g.complete, held: [...g.items, ...g.rest], total: g.complete ? g.items.length + g.rest.length : g.total };
    }).filter((g) => g.shown.length || g.state !== 'end');
    const on = kinds.filter((g) => g.on), rows = mergeGroups(on.map((g) => ({ key: g.key, items: g.shown }))), seen = new Set(rows.map((m) => m.id));
    const held = new Set(on.flatMap((g) => g.held.map((m) => m.id)));
    // Read to their ends, they are counted; else by the server's count of each set, or what is known of their overlap.
    const total = on.every((g) => g.complete) ? held.size
        : counts ? Object.entries(counts).reduce((n, [set, c]) => n + (on.some((g) => set.split(',').includes(g.key)) ? c : 0), 0)
            : on.reduce((n, g) => n + g.total - g.held.length, held.size);
    const more = on.filter((g) => g.state === 'more' && (!g.complete || g.held.some((m) => !seen.has(m.id)))).map((g) => g.key);
    return { kinds, rows, total: Math.max(total, rows.length), more, listing: more.every((key) => groups.find((g) => g.key === key).limit >= last), failed: on.filter((g) => g.state === 'failed').map((g) => g.key) };
}

const OWN = { artist: 'By', label: 'On', album: 'On', tag: 'Tagged' };
/**
 * How a row of the table ties to the centre, from what is already read: `{ id, text }`, `id` the
 * member it comes through (null when it is the centre's own), or null. `ids`: the row's own id first,
 * then what it belongs to (a track's artists, album, label and tags).
 */
export function rowTie({ ids = [], centre, groups = [], evidence = null } = {}) {
    if (!ids.length || !centre || ids[0] === centre.id) return null;
    const placed = mergeGroups(groups.filter((g) => g.on));
    const read = [...placed, ...mergeGroups(groups.map((g) => ({ key: g.key, items: [...g.items, ...g.rest] }))), ...Object.values(evidence?.groups || {}).flatMap((g) => g.items)];
    const why = (m) => { const r = m.reasons?.find((x) => x.reason === m.group) || m.reasons?.[0]; return r ? [reasonName(r), reasonWordsOf(r)].filter(Boolean).join(': ') : ''; };
    const itself = read.find((m) => m.id === ids[0]);
    if (itself) return { id: itself.id, text: why(itself) };
    if (ids.includes(centre.id)) return { id: null, text: `${OWN[centre.type || centre.id.split(':')[0]] || 'With'} ${centre.name}` };
    const has = new Set(ids), via = placed.find((m) => has.has(m.id));
    return via ? { id: via.id, text: [via.name, why(via)].filter(Boolean).join(' · ') } : null;
}

const rowHtml = (m, { colour = null, group = '' } = {}) => {
    const lead = m.reasons?.find((r) => r.reason === group) || m.reasons?.[0], why = lead ? reasonWordsOf(lead) : '';
    const all = (m.reasons || []).map((r) => `${[reasonName(r), reasonWordsOf(r)].filter(Boolean).join(': ')}${originWord(r) ? ` (${originWord(r)})` : ''}`).join('\n');
    return `<li class="cn-row"${group ? ` data-cn-group="${group}"` : ''}>${nameHtml({ id: m.id, type: m.type, name: m.name, colour, owned: m.owned !== false, attrs: `data-cn="${esc(m.id)}"${m.owned === false ? ' data-cn-outside' : ''}${all ? ` title="${esc(all)}"` : ''}` })}${why ? `<span class="cn-why">${esc(why)}</span>` : ''}</li>`;
};

/** One kind's line: its switch where there is one. Its name and count are said on hover, on focus and to a screen reader. */
function kindHtml(g, { on, switches }) {
    const name = `${LAYER_NAMES[g.key]} · ${g.total.toLocaleString()}`, line = lineSample(g.key), busy = g.state === 'reading' ? ' aria-busy="true"' : '';
    if (!switches) return `<span class="cn-kind${g.on ? '' : ' is-off'}" role="img" aria-label="${name}${g.on ? '' : ' · Off'}" title="${name}${g.on ? '' : ' · Off'}"${busy}>${line}</span>`;
    const stays = lastLayer(on, g.key);
    return `<button type="button" class="cn-kind" data-cn-layer="${g.key}" aria-pressed="${g.on}" aria-label="${name}" title="${name}${stays ? ' · One connection stays on' : ''}"${stays ? ' aria-disabled="true"' : ''}${busy}>${line}</button>`;
}

/**
 * The section's inside. `subject`: the thing in Info; `centre`: the one the list is of; `tie`: the
 * reasons between them; `list` from connectionList; `state` loading | failed | ready;
 * `outside`: music not owned, on Discover; `unplaced`: results with no mark on this map.
 */
export function connectionsHtml({ subject, centre = subject, tie = [], list = connectionList(), state = 'ready', building = null, switches = true, outside = [], unplaced = [], colourOf = () => null } = {}) {
    const away = centre && subject && centre.id !== subject.id;
    const withRow = away && tie.length ? `<div class="cn-with"><h4>With ${esc(centre.name)}</h4><ul>${tie.map((r) => `<li>${lineSample(r.reason)}<span>${esc([reasonName(r), reasonWordsOf(r)].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul></div>` : '';
    const head = `<h4 class="cn-title">${away && centre.name ? `Connections of ${esc(centre.name)}` : 'Connections'}</h4>`;
    if (state === 'loading') return `${withRow}${head}<p class="cn-state" role="status">${building == null ? 'Loading' : esc(buildingText(building))}</p>`;
    if (state === 'failed') return `${withRow}${head}<p class="cn-state" role="status">Unavailable <button type="button" class="cn-act" data-cn-retry>Retry</button></p>`;
    const { kinds, rows, total, more, listing, failed } = list, on = kinds.filter((g) => g.on).map((g) => g.key);
    const n = total > rows.length ? `${rows.length.toLocaleString()} of ${total.toLocaleString()}` : rows.length.toLocaleString();
    const main = !kinds.length ? '' : `<div class="cn-kinds">${kinds.map((g) => kindHtml(g, { on, switches })).join('')}<span class="cn-n">${n}</span></div>`
        + (rows.length ? `<ul class="cn-list">${rows.map((m) => rowHtml(m, { colour: colourOf(m), group: m.group || kindsOf(m)[0] })).join('')}</ul>` : '')
        + (failed.length ? `<p class="cn-state" role="status">${failed.map((key) => LAYER_NAMES[key]).join(', ')} unavailable <button type="button" class="cn-act" data-cn-page>Retry</button></p>` : '')
        // While it reads, the button stays where it was pressed: the lines say what is loading.
        + (more.length || kinds.some((g) => g.state === 'reading') ? `<button type="button" class="cn-act" data-cn-more>${listing ? 'List more' : 'More'}</button>` : '');
    const plain = (label, items, key) => (items.length ? `<section class="cn-group" data-cn-group="${key}"><div class="cn-head"><span class="cn-label">${label}</span><span class="cn-n">${items.length}</span></div><ul>${items.map((m) => rowHtml(m, { colour: m.colour || colourOf(m) })).join('')}</ul></section>` : '');
    const others = plain('Not in Collection', outside, 'outside') + plain('Not on the map', unplaced, 'unplaced');
    if (!main && !others) return withRow;
    return `${withRow}${head}${main}${others}`;
}

/**
 * The list, mounted in `mount` and drawn again as Around, the filter or a page changes. `source`:
 *   centre()          { id, type, name } the list is of
 *   load(c, limits)   { state, result, evidence, kept } (around-scope.js), or null when it moved on
 *   page(kept, key)   reads a group's next page
 *   setLayer, widen   the address's choices; widen(keys) returns false where there is no Around to widen
 *   follow, hint      a name pressed; a name under the pointer or the keys (null: none)
 *   outside, unplaced further names, read as it draws
 *   around            is a centre set in the address
 * Returns { render, refresh, mark(id), preview(row) }: `mark` lights the row of the mark under the pointer;
 * `preview` ({ name, ids } or null) also says in the heading how a table's row ties to the centre.
 */
export function mountConnections(mount, { subject, source, colourOf = () => null, focusFirst = false }) {
    const own = { limits: {}, listed: {} }, failed = new Set(), reading = new Set();
    let out = null, state = 'loading', building = null, asked = 0, marked = null, pointed = null, tie = [];
    const doc = mount.ownerDocument, live = () => mount.isConnected;
    const names = () => [...mount.querySelectorAll('[data-cn]')];
    const centre = () => source.centre() || subject;
    const listNow = () => connectionList(out?.result.groups, { listed: own.listed, failed, reading, counts: out?.evidence.counts });
    const render = () => {
        if (!live()) return;
        const active = mount.contains(doc.activeElement) ? doc.activeElement.dataset : null;
        const at = active && ['cn', 'cnLayer', 'cnMore', 'cnPage'].find((k) => active[k] != null), was = at && active[at], c = { ...centre() };
        c.name ||= out?.payload?.focus?.name || '';
        const all = out ? Object.values(out.evidence.groups).flatMap((g) => g.items) : [];
        const html = connectionsHtml({
            subject, centre: c, tie: c.id === subject.id ? [] : all.find((m) => m.id === subject.id)?.reasons || tie, state, building, colourOf, switches: Boolean(source.setLayer),
            list: listNow(),
            outside: source.outside?.() || [], unplaced: state === 'ready' ? source.unplaced?.() || [] : [],
        });
        mount.innerHTML = html ? `<section class="dp-section cn" data-connections-list>${html}</section>` : '';
        if (pointed) preview(pointed); else if (marked) mark(marked);
        if (!at) return;
        const attr = { cn: 'data-cn', cnLayer: 'data-cn-layer', cnMore: 'data-cn-more', cnPage: 'data-cn-page' }[at], foot = at === 'cnMore' || at === 'cnPage';
        const back = [...mount.querySelectorAll(`[${attr}]`)].find((el) => el.getAttribute(attr) === was)
            || (foot ? mount.querySelector('[data-cn-page]') || mount.querySelector('[data-cn-more]') || [...mount.querySelectorAll('.cn-list [data-cn]')].pop() : names()[0]);
        back?.focus?.({ preventScroll: true });
    };
    const refresh = async () => {
        const n = ++asked, c = centre();
        const next = await source.load(c, own.limits, { isAlive: () => n === asked && live(), onBuilding: (pct) => { if (n === asked && !out) { building = pct; render(); } } });
        if (!next || n !== asked || !live()) return;
        failed.clear();
        state = next.state === 'resolved' ? 'ready' : next.state === 'missing' ? 'ready' : 'failed';
        out = next.state === 'resolved' ? next : null;
        render();
        if (out && c.id !== subject.id && !Object.values(out.evidence.groups).some((g) => g.items.some((m) => m.id === subject.id))) {
            Promise.resolve(source.why?.(c)).then((why) => { if (n === asked && why?.length) { tie = why; render(); } });
        }
        if (focusFirst) { focusFirst = false; names()[0]?.focus({ preventScroll: true }); }
    };
    /** More of every kind that is on and has names left: the next step for those with one, else a page of names for each. */
    const more = async () => {
        if (!out || reading.size) return;
        const { more: keys } = listNow(), limitOf = (key) => out.result.groups.find((g) => g.key === key).limit;
        const steps = keys.filter((key) => nextStep(limitOf(key)));
        if (!steps.length) return read(keys);
        if (source.widen?.(steps)) return;
        own.limits = { ...own.limits, ...Object.fromEntries(steps.map((key) => [key, nextStep(limitOf(key))])) };
        await refresh();
    };
    /** Read on until each group's page is full of names the filter lets through, or it ends. One that fails keeps what it has, and is named. */
    const read = async (keys) => {
        if (!out || reading.size || !keys.length) return;
        const want = (key) => (own.listed[key] || 0) + LIST_PAGE;
        for (const key of keys) { failed.delete(key); reading.add(key); }
        render();
        try {
            for (;;) {
                const open = keys.filter((key) => { const g = out.result.groups.find((x) => x.key === key); return !failed.has(key) && !g.complete && g.rest.length < want(key); });
                if (!open.length) break;
                await Promise.all(open.map((key) => Promise.resolve(source.page(out, key)).catch(() => failed.add(key))));
                const next = await source.load(centre(), own.limits, { isAlive: live, onBuilding: () => {} });
                if (next?.state !== 'resolved') return;
                out = next;
            }
            own.listed = { ...own.listed, ...Object.fromEntries(keys.filter((key) => !failed.has(key)).map((key) => [key, want(key)])) };
        } finally { reading.clear(); render(); }
    };
    const mark = (id) => {
        marked = id;
        for (const el of names()) el.classList.toggle('hot', Boolean(id) && el.dataset.cn === id);
    };
    // The heading's own line says it, so nothing below moves.
    const preview = (row) => {
        pointed = row;
        const c = { ...centre() };
        c.name ||= out?.payload?.focus?.name || '';
        const found = row && out ? rowTie({ ids: row.ids, centre: c, groups: out.result.groups, evidence: out.evidence }) : null;
        mark(found?.id || row?.ids[0] || null);
        const title = mount.querySelector('.cn-title');
        if (!title) return;
        const said = source.around?.() && found?.text || '';
        if (said) { title.dataset.was ??= title.textContent; title.textContent = said; title.title = `${row.name}: ${said}`; }
        else if (title.dataset.was != null) { title.textContent = title.dataset.was; delete title.dataset.was; title.removeAttribute('title'); }
        title.classList.toggle('is-preview', Boolean(said));
    };
    const nameAt = (e) => e.target.closest?.('[data-cn]');
    mount.addEventListener('click', (e) => {
        const d = e.target.closest?.('button')?.dataset;
        if (!d) return;
        if (d.cn) { source.hint?.(null); source.follow({ id: d.cn, outside: Object.hasOwn(d, 'cnOutside'), keyboard: e.detail === 0 }); }
        else if (d.cnLayer) source.setLayer(d.cnLayer, e.target.closest('[aria-pressed]').getAttribute('aria-pressed') !== 'true');
        else if (d.cnMore != null) more();
        else if (d.cnPage != null) read(listNow().failed);
        else if (Object.hasOwn(d, 'cnRetry')) { state = 'loading'; render(); refresh(); }
    });
    const point = (e) => source.hint?.(nameAt(e)?.dataset.cn || null);
    for (const t of ['pointerover', 'pointerdown', 'focusin']) mount.addEventListener(t, point);
    for (const t of ['pointerleave', 'pointercancel', 'focusout']) mount.addEventListener(t, () => source.hint?.(null));
    mount.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], el = nameAt(e);
        if (!step || !el) return;
        e.preventDefault(); e.stopPropagation();
        const list = names();
        list[Math.max(0, Math.min(list.length - 1, list.indexOf(el) + step))]?.focus();
    });
    render(); // Loading, at once
    refresh();
    return { render, refresh, mark, preview };
}

/** The list from neighbours alone, where nothing serves recorded connections: Similar, with no pages. */
export function fromNeighbours(subject, neighbours, limits = {}) {
    const evidence = evidenceOf({ neighbours });
    return { state: 'resolved', evidence, result: chooseMembers({ evidence, limits }) };
}
