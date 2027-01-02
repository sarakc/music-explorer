// An exploration as the map draws it: the anchor, its members (explore/results.js, the same the
// table and Info have), its direct links, and the lines between them. Pure.
import { SHOW, shows } from './atlas-options.js';
import { GROUPS, mergeGroups } from '../explore/relations.js';
import { LAYER_NAMES, STEPS, drawnPlaces, limitOf } from '../explore/layers.js';
import { chooseMembers } from '../explore/results.js';

/** How many of the anchor's direct links (a track's artist, album and label) are drawn. */
export const DIRECT_MAX = 12;

/** The ids a focus links to: the server's, and the neighbours marked linked. */
export function linkedIdsOf(payload) {
    return new Set([...(payload?.linkedIds || []), ...(payload?.neighbours || []).filter((n) => n.linked).map((n) => n.id)]);
}

/**
 * The marks round a selection, by atlas index: `set` (the anchor among them), `edges` from it
 * ([from, to, 0]; `from` -1 for an anchor with no mark), `depth` (0 the anchor, 1 the rest), `of`
 * (index → its member record; a direct link's group is `direct`) and `cross`, the known links among
 * members. `kinds` (kind → bool) is the one rule for what may be a mark: the anchor, a member and a
 * direct link of a kind that is off are all left out, so nothing downstream (the layout, the lines,
 * the names, the targets, the camera) can hold one.
 */
export function selectionRing({ atlas, focus, members = [], linkedIds = new Set(), at = null, kinds = null }) {
    const drawn = (node) => Boolean(node) && (!kinds || kinds(node.type));
    const anchor = atlas.byId.get(focus.id), own = drawn(anchor) ? anchor.i : null;
    const set = new Set(), edges = [], depth = new Map(), of = new Map(), cross = [];
    if (own != null) { set.add(own); depth.set(own, 0); }
    // A pick of a kind that is off has no mark, so nothing to draw a line from: it brings nothing forward.
    if (kinds && !kinds(focus.type)) return { set, edges, depth, at, of, cross, shared: new Set() };
    const add = (id, record) => {
        const node = atlas.byId.get(id), i = drawn(node) ? node.i : null;
        if (i == null || set.has(i)) return false;
        set.add(i); depth.set(i, 1); of.set(i, record); edges.push([own ?? -1, i, 0]);
        return true;
    };
    for (const m of members) add(m.id, m);
    if (focus.type === 'track' || focus.type === 'album') {
        let n = 0;
        for (const id of linkedIds) {
            if (n >= DIRECT_MAX) break;
            const node = atlas.byId.get(id);
            if (node && add(id, { id, type: node.type, name: node.name, group: 'direct', strength: 0.6, reasons: [{ reason: 'direct' }] })) n++;
        }
    }
    const seen = new Set();
    for (const a of set) if (a !== own) for (const [b, score] of atlas.linksAll?.get(a) || []) {
        if (b === own || !set.has(b)) continue;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cross.push([Math.min(a, b), Math.max(a, b), score]);
    }
    return { set, edges, depth, at, of, cross, shared: new Set() };
}

/** Does Show draw this kind? */
export const drawnKind = (show) => (type) => shows(show, type);

/** The kind an id names (`artist:~x` → artist): what Show's switches are asked about. */
export const kindOfId = (id) => String(id).split(':')[0];

const NONE = Object.freeze([]);
/** The kind Show switches a type by: a release you don't own is an album. */
const showKind = (type) => (type === 'release' ? 'album' : type);

/**
 * What a pick connects to, in one reading: the header, the map's line, the ring and the camera all take it from here.
 * A relationship chooses the evidence (`layers`), the filter who may come (`passes(id)`), Show what may be drawn
 * (`shows(type)`), the map what has a place (`has(id)`), and only then Density and More how many of each relationship are drawn.
 * `mine(record)`: the pick's own albums and tracks, never a connection. `mapKinds`: the kinds this map has marks of (null: any).
 *
 *   members    the drawn, each pair once, a relationship at a time and strongest first
 *   eligible   everything drawn or left out by the number of places alone; `left` how many that is, `dense` when Density set it
 *   hidden     connections of kinds Show has off, and `hiddenKinds`, those kinds
 *   unplaced   connections with no mark on this map
 *   off        the relationships not switched on that have some: [{ key, count, partial }]
 *   partial    a relationship that is on has pages not read yet, so its counts are at least these
 *   wants      the relationships with a page to read for places still open; `limits` the places to read them for
 */
export function connectionSets({ evidence = null, layers = NONE, limits = {}, density, passes = () => true, shows = () => true, has = () => true, mine = () => false, mapKinds = null } = {}) {
    const on = GROUPS.filter((g) => layers.includes(g)), drawn = [], all = [], rest = [], hidden = new Set(), unplaced = new Set(), hiddenKinds = new Set(), places = { ...limits };
    let partial = false, dense = false;
    for (const key of GROUPS) {
        const page = evidence?.groups?.[key];
        if (!page) continue;
        const isOn = on.includes(key), more = page.next != null, limit = limitOf(limits, key), count = drawnPlaces(limit, density), fit = [];
        for (const m of page.items) {
            const type = kindOfId(m.id), kind = showKind(type);
            if (!passes(m.id) || mine(m)) continue;
            if (!shows(type)) { if (isOn && (!mapKinds || mapKinds.includes(kind))) { hidden.add(m.id); hiddenKinds.add(kind); } }
            else if (!has(m.id)) { if (isOn) unplaced.add(m.id); } else fit.push(m);
        }
        if (!isOn) { rest.push({ key, fit, partial: more }); continue; }
        if (count > limit) places[key] = count;
        partial ||= more;
        if (fit.length > count && limit === STEPS[0]) dense = true;
        drawn.push({ key, items: fit.slice(0, count) });
        all.push({ key, items: fit });
    }
    const members = mergeGroups(drawn), eligible = mergeGroups(all), held = new Set(eligible.map((m) => m.id));
    const off = rest.map(({ key, fit, partial: more }) => ({ key, count: fit.filter((m) => !held.has(m.id)).length, partial: more })).filter((o) => o.count);
    // The same rule the pages are read by (around-scope.js fill), so nothing is asked for that would not be read.
    const wants = evidence ? chooseMembers({ evidence, eligible: (id) => passes(id) && shows(kindOfId(id)), layers: on, limits: places }).wants.filter((g) => on.includes(g)) : [];
    return {
        on, members, eligible, left: eligible.length - members.length, dense, partial,
        hidden: hidden.size, hiddenKinds: (mapKinds || SHOW.map(([k]) => k)).filter((k) => hiddenKinds.has(k)), unplaced: unplaced.size, off, wants, limits: places,
    };
}

const KIND_WORD = Object.fromEntries(SHOW.map(([key, name]) => [key, name.toLowerCase()]));
const LAYER_WORD = Object.fromEntries(GROUPS.map((g) => [g, LAYER_NAMES[g].toLowerCase()]));
const oneOf = (word) => word.replace(/s$/, '');
const either = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);

/** Why a pick with nothing round it has nothing, in the relationships that are on. */
const nothing = (on) => (!on.length ? '' : on.length > 1 && on.includes('alike') ? 'No connections here.' : on[0] === 'alike' ? 'Nothing close enough yet.' : `No ${either(on.map((g) => LAYER_WORD[g]))} here.`);

/**
 * The map's line for a pick with nothing drawn round it (connectionSets): why. `{ text, add }`, `add` the kinds a button
 * may switch on (none: null); null once anything is drawn, or while it is still read. No hidden thing is named.
 */
export function connectionNote(sets, { loading = false } = {}) {
    if (!sets || loading || sets.members.length) return null;
    const { hidden, hiddenKinds, unplaced, on } = sets, parts = [];
    if (!hidden && !unplaced) parts.push(nothing(on));
    if (hidden) parts.push(hidden === 1 ? `1 more is ${/^[aeiou]/.test(hiddenKinds[0]) ? 'an' : 'a'} ${oneOf(KIND_WORD[hiddenKinds[0]])}.` : `${hidden} more are ${either(hiddenKinds.map((k) => KIND_WORD[k]))}.`);
    if (unplaced) parts.push(`${unplaced} not placed on the map yet.`);
    const text = parts.filter(Boolean).join(' ');
    return text ? { text, ...(hiddenKinds.length ? { add: hiddenKinds } : {}) } : null;
}
