// Why two things in the library connect (docs/guide/map-and-discover.md, Connections). Three
// recorded reasons read from the tracks, and the similarity engine's neighbours. Pure: the
// server builds the index once per library revision (server/lib/atlas-evidence.js) and serves
// it in pages with GET /api/atlas/focus.
//   made   artists credited on the same tracks, most shared tracks first
//   label  artists on a label of at most SMALL_LABEL credited artists, the smaller roster first
//   alike  the engine's neighbours that aren't direct links, by score
//   tags   the same kind of thing sharing distinct tags, most first, then the rarest tag
import { entityId } from '../credits-graph.js';
import { albumIdOf } from '../album-identity.js';
import { tagsOf } from '../entity-index.js';
import { ACCEPTED, INFERRED, UNKNOWN } from '../similarity/origin.js';

export const GROUPS = Object.freeze(['made', 'label', 'alike', 'tags']);
/** The order a list of connections takes, and which reason comes first for a thing with several. */
export const LIST_ORDER = Object.freeze(['alike', 'made', 'label', 'tags']);
export const SMALL_LABEL = 40;
export const EVIDENCE_PAGE = 48;

const put = (map, key, make) => { let v = map.get(key); if (v === undefined) map.set(key, v = make()); return v; };
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const FEATURED = /[([\s](?:feat\.?|ft\.?|featuring)\s+([^()[\]]+)/gi;
const REMIXED = /[([]\s*([^()[\]]+?)['’]?s?\s+(?:remix|rmx|rework|re-?edit|refix|edit|dub)\b[^()[\]]*[)\]]/gi;

/**
 * The artists a title itself credits, "(feat. Erykah Badu)" and "(Four Tet Remix)": only names
 * `isArtist` knows, as written, so "(Extended Edit)" credits no one.
 */
export function titleCredits(title, splitCredit, isArtist) {
    const text = String(title ?? ''), out = [];
    for (const re of [FEATURED, REMIXED]) for (const [, names] of text.matchAll(re)) {
        if (isArtist(names)) out.push(names.trim());
        else for (const name of splitCredit(names.trim())) if (isArtist(name)) out.push(name);
    }
    return out;
}

/**
 * The library's recorded relations: who is credited on each track (`splitCredit` of its artist,
 * its title's features and remixers, and the remixers `remixersOf` records), who is on each label (`labelOf`), and each thing's tags.
 * `accepted(trackId, tag)`: the tag was accepted from a suggestion (where it came from, origin.js).
 */
export function buildRelations({ tracks = [], splitCredit, remixersOf = () => [], labelOf = (t) => t.label, accepted = () => false } = {}) {
    const artists = new Map(), labels = new Map(), tags = new Map(), holders = new Map();
    const tagNames = new Map(), credits = new Map(), known = new Set();
    const loose = new Set(), vouched = new Set(); // `thing\ttag` pairs: some track not from an accepted suggestion, some track so
    const suggested = new Set(); // tags accepted from a suggestion anywhere
    for (const t of tracks || []) if (t?.id != null) for (const name of tagsOf(t)) if (accepted(t.id, name)) suggested.add(entityId('tag', name));
    for (const t of tracks || []) {
        if (t?.id == null) continue;
        const names = splitCredit(String(t.artist ?? '').trim());
        credits.set(t, names);
        for (const name of names) known.add(entityId('artist', name));
    }
    const isArtist = (name) => known.has(entityId('artist', name));
    for (const t of tracks || []) {
        if (t?.id == null) continue;
        const row = { id: String(t.id), title: String(t.title ?? '').trim(), artists: [] };
        const credited = new Map();
        for (const name of [...credits.get(t), ...titleCredits(t.title, splitCredit, isArtist), ...remixersOf(t)]) {
            const id = entityId('artist', name);
            if (id && !credited.has(id)) credited.set(id, name);
        }
        const whole = entityId('artist', t.artist);
        for (const [id, name] of credited) { row.artists.push(id); put(artists, id, () => ({ id, name, tracks: [], labels: new Set() })).tracks.push(row); }
        // A credit of several artists is a thing of its own on the map: its makers are its collaborators.
        if (whole && !credited.has(whole) && credited.size) put(artists, whole, () => ({ id: whole, name: String(t.artist).trim(), tracks: [], labels: new Set(), whole: true })).tracks.push(row);
        const labelName = labelOf(t), labelId = entityId('label', labelName);
        if (labelId && credited.size) {
            const label = put(labels, labelId, () => ({ id: labelId, name: String(labelName).trim(), artists: new Set() }));
            for (const id of credited.keys()) { label.artists.add(id); artists.get(id).labels.add(labelId); }
            if (whole && artists.get(whole)?.whole) artists.get(whole).labels.add(labelId);
        }
        const own = tagsOf(t).map((name) => [entityId('tag', name), String(name).trim()]).filter(([id]) => id);
        if (!own.length) continue;
        const things = [`track:${t.id}`, t.album ? albumIdOf(t) : null, labelId, ...credited.keys()].filter(Boolean);
        for (const [id, name] of own) {
            if (!tagNames.has(id)) tagNames.set(id, name);
            const on = put(holders, id, () => new Set());
            for (const thing of things) { on.add(thing); put(tags, thing, () => new Set()).add(id); }
            if (whole) put(tags, whole, () => new Set()).add(id);
            if (suggested.has(id)) for (const thing of whole ? [...things, whole] : things) (accepted(t.id, name) ? vouched : loose).add(`${thing}\t${id}`);
        }
    }
    return { artists, labels, tags, holders, tagNames, isAccepted: (thing, id) => vouched.has(`${thing}\t${id}`) && !loose.has(`${thing}\t${id}`) };
}

/** The recorded relations of one thing: `{ made, label, tags }`, each ranked, ties by id (`tags: false`: none read). */
export function relationsOf(index, id, { smallLabel = SMALL_LABEL, tags: withTags = true } = {}) {
    const type = String(id).split(':')[0], me = index.artists.get(id);
    const made = new Map(), label = new Map(), tags = new Map();
    if (me) {
        const wholes = new Set();
        for (const row of me.tracks) {
            for (const other of row.artists) {
                if (other === id) continue;
                const hit = put(made, other, () => ({ id: other, name: index.artists.get(other)?.name || '', count: 0, title: row.title, trackId: row.id }));
                hit.count++;
            }
            if (me.whole) for (const other of row.artists) wholes.add(other);
        }
        for (const labelId of me.labels) {
            const on = index.labels.get(labelId), roster = on.artists.size;
            if (roster > smallLabel) continue;
            for (const other of on.artists) {
                if (other === id || wholes.has(other)) continue;
                const hit = put(label, other, () => ({ id: other, name: index.artists.get(other)?.name || '', count: 0, roster: Infinity, label: '', labelId: null }));
                hit.count++;
                if (roster < hit.roster || (roster === hit.roster && labelId < hit.labelId)) Object.assign(hit, { roster, label: on.name, labelId });
            }
        }
    }
    if (withTags && type !== 'tag') {
        for (const tagId of index.tags.get(id) || []) {
            const on = index.holders.get(tagId);
            for (const other of on) {
                if (other === id || !other.startsWith(`${type}:`)) continue;
                const hit = put(tags, other, () => ({ id: other, count: 0, tag: '', tagId: null, spread: Infinity, accepted: true }));
                hit.count++;
                hit.accepted &&= Boolean(index.isAccepted?.(id, tagId) && index.isAccepted(other, tagId));
                if (on.size < hit.spread || (on.size === hit.spread && tagId < hit.tagId)) Object.assign(hit, { spread: on.size, tag: index.tagNames.get(tagId), tagId });
            }
        }
    }
    return {
        made: [...made.values()].sort((a, b) => b.count - a.count || byId(a, b)),
        label: [...label.values()].sort((a, b) => a.roster - b.roster || b.count - a.count || byId(a, b)),
        tags: [...tags.values()].sort((a, b) => b.count - a.count || a.spread - b.spread || byId(a, b)),
    };
}

/** The fewest tracks an artist needs for a recorded line of its own on the whole map. */
export const LINKED_FROM = 3;

/**
 * Each artist's strongest collaborator and strongest label mate, for the faint lines of the whole
 * map: `[id, id, group]`, artists of LINKED_FROM tracks or more, only ids `has` knows.
 */
export function strongestLinks(index, has = () => true) {
    const out = [];
    for (const [id, me] of index.artists) {
        if (me.tracks.length < LINKED_FROM || !has(id)) continue;
        const { made, label } = relationsOf(index, id, { tags: false });
        for (const [group, list] of [['made', made], ['label', label]]) {
            const first = list.find((r) => has(r.id));
            if (first) out.push([id, first.id, group]);
        }
    }
    return out;
}

/** Every group a pair belongs to, in LIST_ORDER; an older answer's, without `kinds`, from its reasons. */
export const kindsOf = (record) => record?.kinds || LIST_ORDER.filter((g) => g === record?.group || (record?.reasons || []).some((r) => r.reason === g));

// How strong one reason makes a connection, 0–1: the weight of its line.
const STRENGTH = {
    made: (r) => Math.min(1, 0.4 + r.count * 0.12),
    label: (r) => Math.max(0.2, 1 - r.roster / 50),
    alike: (r) => r.score,
    tags: (r) => Math.min(1, 0.15 + r.count * 0.08),
};
const strengthOf = (reason) => Math.round(STRENGTH[reason.reason](reason) * 1000) / 1000;

/** A record as connection `key` has it: that reason's strength. */
function wearing(record, key) {
    const reason = record.reasons?.find((r) => r.reason === key), strength = reason ? strengthOf(reason) : NaN;
    return { ...record, group: key, strength: Number.isFinite(strength) ? strength : record.strength };
}

/**
 * Several groups (`{ key, items }`) as one list, in LIST_ORDER: each thing once, under the first of them it belongs
 * to. What a group gives itself comes first, in its order; then what only a later group gave, strongest first.
 */
export function mergeGroups(groups = []) {
    const given = LIST_ORDER.map((key) => groups.find((g) => g.key === key)).filter(Boolean);
    const own = new Map(given.map((g) => [g.key, []])), brought = new Map(given.map((g) => [g.key, []])), seen = new Set();
    for (const g of given) for (const m of g.items) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        const kinds = kindsOf(m), first = given.find((x) => x === g || kinds.includes(x.key)).key;
        if (first === g.key) own.get(first).push(m); else brought.get(first).push(wearing(m, first));
    }
    return given.flatMap((g) => [...own.get(g.key), ...brought.get(g.key).sort((a, b) => b.strength - a.strength || byId(a, b))]);
}

/** How many things each set of groups holds, as `{ 'alike,made': 5 }`: what several groups hold together is counted from it, without reading them whole. */
export function countKinds(groups) {
    const counts = {}, seen = new Set();
    for (const g of GROUPS) for (const m of groups[g] || []) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        const key = kindsOf(m).join();
        counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
}

/**
 * Every connection of one thing, by group: a thing is in every group that has it, with all
 * its reasons and, in `kinds`, the groups it belongs to. Each reason says where it came from
 * (`origin`, ../similarity/origin.js): the likeness is the engine's own inference, its `features`
 * each with theirs; a file's artist and label fields don't say. `neighbours` are the engine's rows, strongest first; `linked` the ids of its direct
 * links (its own albums, its label), which stay out of the groups, as tags do: they describe a
 * thing and hold too much to be one of its places. `head(id)` is `{ type, name }`, or null for an
 * id the map doesn't have.
 */
export function groupEvidence({ relations = null, neighbours = [], linked = new Set(), head = () => null } = {}) {
    const lists = {
        made: (relations?.made || []).map((r) => ({ id: r.id, name: r.name, reason: { reason: 'made', count: r.count, title: r.title, trackId: r.trackId, ...UNKNOWN } })),
        label: (relations?.label || []).map((r) => ({ id: r.id, name: r.name, reason: { reason: 'label', count: r.count, label: r.label, labelId: r.labelId, roster: r.roster, ...UNKNOWN } })),
        alike: neighbours.filter((n) => n.type !== 'tag' && !n.linked && !linked.has(n.id))
            .map((n) => ({ id: n.id, name: n.name, reason: { reason: 'alike', score: n.score, features: n.reasons || [], ...INFERRED } })),
        tags: (relations?.tags || []).map((r) => ({ id: r.id, reason: { reason: 'tags', count: r.count, tag: r.tag, tagId: r.tagId, ...(r.accepted ? ACCEPTED : UNKNOWN) } })),
    };
    const reasons = new Map();
    for (const g of LIST_ORDER) for (const it of lists[g]) put(reasons, it.id, () => []).push(it.reason);
    const out = {};
    for (const g of GROUPS) {
        const items = [];
        for (const it of lists[g]) {
            const h = head(it.id);
            if (!h) continue;
            items.push({ id: it.id, type: h.type || it.id.split(':')[0], name: h.name || it.name || '', group: g, rank: items.length + 1, strength: strengthOf(it.reason), reasons: reasons.get(it.id), kinds: kindsOf({ reasons: reasons.get(it.id) }) });
        }
        out[g] = items;
    }
    return out;
}

/** The groups with another Similar (`alike`, its records): the recorded reasons stay, and each thing in both names both. */
export function withAlike(groups, alike) {
    const now = new Map(alike.map((m) => [m.id, m])), was = new Map();
    for (const g of GROUPS) if (g !== 'alike') for (const m of groups[g]?.items || []) if (!was.has(m.id)) was.set(m.id, m);
    const join = (m) => {
        const reasons = [...(now.get(m.id)?.reasons || []), ...(was.get(m.id)?.reasons || []).filter((r) => r.reason !== 'alike')];
        return { ...m, reasons, kinds: kindsOf({ reasons }) };
    };
    const out = {};
    for (const g of GROUPS) if (groups[g]) out[g] = { ...groups[g], items: groups[g].items.map(join) };
    return { ...out, alike: evidencePage(alike.map(join), 0, Infinity) };
}

/** One page of a group: `{ items, total, next }`; `next` is null at its end. */
export function evidencePage(items = [], after = 0, size = EVIDENCE_PAGE) {
    const from = Math.max(0, after), end = from + size;
    return { items: items.slice(from, end), total: items.length, next: end < items.length ? end : null };
}

/**
 * A focus payload's groups. One without typed evidence (the published viewer's, or the atlas's
 * own links while the server answers) has its neighbours as the Similar group alone.
 */
export function evidenceOf(payload) {
    if (payload?.evidence?.groups) return payload.evidence;
    const linked = new Set(payload?.linkedIds || []);
    const groups = groupEvidence({ neighbours: (payload?.neighbours || []).map((n) => ({ ...n, score: n.score ?? 0.5 })), linked, head: (id) => ({ type: id.split(':')[0] }) });
    return { version: 1, partial: true, groups: { alike: evidencePage(groups.alike, 0, Infinity) } };
}
