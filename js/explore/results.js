// The one result calculation behind Map and Table (docs/guide/collection.md): what an exploration
// holds, from explicit input alone. It reads no canvas and no app state, so a cold table link, a
// mounted map and a reload agree. Drawing fewer marks never changes it. Pure.
//
//   eligible   the tracks that pass ownership, New, ☆, the filter and the query
//   anchor     what Around is set to ({ id, type, name }), or null for everything eligible
//   evidence   the anchor's connections in ranked groups (relations.js)
//   layers     the groups that are on; limits: how many places each group has
//   snapshot   In view: the ids listed when it was taken, or null
//   anyone     the tracks aren't here yet: every candidate is eligible, nothing is counted
import { buildEntityIndex } from '../entity-index.js';
import { trackNodeIds } from '../graph/atlas-lit.js';
import { itemNodeId } from '../graph-mirror.js';
import { subgraphTracks } from '../graph/subgraph.js';
import { GROUPS, mergeGroups } from './relations.js';
import { DEFAULT_LAYERS, limitOf } from './layers.js';

export const KIND_INDEX = { artist: 'artists', album: 'albums', label: 'labels', tag: 'tags' };

// The ids each list of eligible tracks gives, once per list.
const heldBy = new WeakMap();
/** The ids of everything with a track in `tracks`. */
export function idsHeldBy(tracks) {
    let ids = heldBy.get(tracks);
    if (!ids) {
        ids = new Set();
        for (const t of tracks) if (t) for (const id of trackNodeIds(t)) ids.add(id);
        heldBy.set(tracks, ids);
    }
    return ids;
}

/**
 * Who has a place in each group: its strongest eligible candidates, up to its limit. Every group
 * is filled whether or not it is on, so turning one off moves nothing into its places. `members`: what
 * the groups that are on give, each thing once (mergeGroups).
 * `wants`: the groups that could still fill from a further page.
 */
export function chooseMembers({ evidence, eligible = () => true, layers = DEFAULT_LAYERS, limits = {} } = {}) {
    const on = new Set(layers), groups = [], wants = [];
    for (const key of GROUPS) {
        const page = evidence?.groups?.[key];
        if (!page) continue;
        const limit = limitOf(limits, key), pass = page.items.filter((it) => eligible(it.id));
        const items = pass.slice(0, limit), complete = page.next == null;
        if (!complete && pass.length <= limit) wants.push(key);
        groups.push({ key, on: on.has(key), limit, items, rest: pass.slice(limit), total: page.total, complete, more: pass.length > limit || !complete });
    }
    return { groups, members: mergeGroups(groups.filter((g) => g.on)), wants };
}

/** What the explicit input gives: see the head of this file. */
export function selectResults({ kind = 'track', library = null, eligible = [], anchor = null, evidence = null, layers = DEFAULT_LAYERS, limits = {}, snapshot = null, anyone = false, state = 'ready' } = {}) {
    const held = idsHeldBy(eligible);
    const chosen = anchor && evidence ? chooseMembers({ evidence, eligible: (id) => anyone || held.has(id), layers, limits }) : { groups: [], members: [], wants: [] };
    let tracks = eligible, own = null;
    if (anchor) {
        // A tag is the tracks that carry it: its connections are drawn and named, and bring no rows.
        const nodes = anchor.type === 'tag' ? [anchor] : [anchor, ...chosen.members];
        tracks = subgraphTracks({ nodes, focusId: anchor.id, tracks: eligible });
        own = subgraphTracks({ nodes: [anchor], focusId: anchor.id, tracks });
    }
    let items = kind === 'track' ? null : buildEntityIndex(tracks, KIND_INDEX[kind], library ?? eligible).map((it) => ({ ...it, id: itemNodeId(it) }));
    if (snapshot) {
        if (items) {
            items = items.filter((it) => snapshot.has(it.id));
            const ids = new Set(items.map((it) => it.id)), type = kind;
            tracks = tracks.filter((t) => trackNodeIds(t).some((id) => id.startsWith(`${type}:`) && ids.has(id)));
        } else tracks = tracks.filter((t) => snapshot.has(`track:${t.id}`));
    }
    const ids = items ? items.map((it) => it.id) : tracks.map((t) => `track:${t.id}`);
    const primary = new Set(ids), context = new Set();
    if (anchor && !primary.has(anchor.id)) context.add(anchor.id);
    for (const m of chosen.members) if (!primary.has(m.id)) context.add(m.id);
    const pairs = new Map(chosen.members.map((m) => [m.id, m.reasons]));
    return {
        kind, ids, primary, items, tracks, trackIds: new Set(tracks.map((t) => String(t.id))), context, pairs,
        members: chosen.members, groups: chosen.groups, wants: chosen.wants,
        anchor: anchor ? { ...anchor, counted: own.length > 0, why: own.length ? null : library && subgraphTracks({ nodes: [anchor], focusId: anchor.id, tracks: library }).length ? 'filtered' : 'empty' } : null,
        counts: { primary: ids.length, tracks: tracks.length },
        coverage: { complete: chosen.groups.every((g) => g.complete), partial: Boolean(evidence?.partial) },
        state,
    };
}

/**
 * The marks that stand for a result's items, as `mark id → [result ids]`: an item's own mark, or for
 * an artist credit with none ("A & B") its first credited artist that has one. `unplaced`: the results
 * with no mark on this map.
 */
export function marksOf(result, has) {
    const marks = new Map(), unplaced = [];
    const add = (mark, id) => { if (marks.has(mark)) marks.get(mark).push(id); else marks.set(mark, [id]); };
    if (!result.items) for (const id of result.ids) { if (has(id)) add(id, id); else unplaced.push(id); }
    else for (const it of result.items) {
        const mark = itemNodeId(it, has);
        if (mark && has(mark)) add(mark, it.id); else unplaced.push(it.id);
    }
    return { marks, unplaced };
}

const whole = new WeakMap();
/** The result with no anchor, kept while the eligible tracks are the same list. */
export function wholeResult(input) {
    const key = `${input.kind}|${input.snapshot?.ref || ''}`;
    let kept = whole.get(input.eligible);
    if (!kept) whole.set(input.eligible, kept = new Map());
    if (!kept.has(key)) kept.set(key, selectResults({ ...input, anchor: null, evidence: null }));
    return kept.get(key);
}
