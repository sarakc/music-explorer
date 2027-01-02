// Unified playlists: every playlist made in the app is a gig-store record. A
// playlist without a gig is a record with `standalone: true` and exactly one
// playlist named like the record; a gig is a folder of playlists. The helpers below
// move playlists between the two, keep `formerOrigins` so publications follow a
// playlist, and hand back an `undo` for every edit. Pure helpers come first;
// the async ones write through gigs.js (one record per request).
import { getGig, deleteGig, saveGig, setLaneMembership, gigsChanged } from './gigs.js';
import { laneDrop } from './gig-membership.js';
import { foldText } from './fold-text.js';
import { dayText } from './dates.js';
import { copyLine } from './gig-copy.js';

const str = (v) => String(v);
const uuid = () => crypto.randomUUID();
export const GIG_GONE = 'This gig no longer exists';

export const isStandalone = (rec) => Boolean(rec?.standalone);
export const recordOrigin = (rec) => `${isStandalone(rec) ? 'standalone' : 'gig'}:${rec.id}`;
/** Every publication origin that belongs to this record: its own, then the ones it absorbed. */
export const recordOrigins = (rec) => (rec ? [recordOrigin(rec), ...(Array.isArray(rec.formerOrigins) ? rec.formerOrigins : [])] : []);
const lanesOf = (rec) => (Array.isArray(rec?.playlists) ? rec.playlists : []);
export const findLane = (rec, laneId) => lanesOf(rec).find((lane) => str(lane?.id) === str(laneId)) || null;
/** The playlist a new add goes to by default: the first one that isn't derived. */
export const firstTargetLane = (rec) => lanesOf(rec).find((lane) => lane && !lane.isBpmRoll) || null;

export function standaloneRecord({ name, trackIds = [], now = Date.now() } = {}) {
    const clean = String(name || '').trim() || 'Untitled playlist';
    return { id: uuid(), name: clean, gigDate: null, standalone: true, createdAt: now, updatedAt: now, playlists: [{ id: uuid(), name: clean, trackIds: [...new Set(trackIds.map(str))] }] };
}

/** `name`, or `name 2`, `name 3`… when the gig already has a playlist called that (the publisher needs unique names in a folder). */
export function uniqueLaneName(gig, name) {
    const taken = new Set(lanesOf(gig).map((lane) => String(lane?.name ?? '').trim().toLowerCase()));
    const base = String(name || '').trim() || 'Untitled playlist';
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** `playlists` with `lane` placed before the derived BPM playlist, or last when there is none. */
export function insertBeforeBpm(playlists, lane) {
    const list = [...(playlists || [])];
    const at = list.findIndex((l) => l?.isBpmRoll);
    list.splice(at < 0 ? list.length : at, 0, lane);
    return list;
}

/** Move `moved` ids so they sit before `beforeId` (or at the end when it is null), keeping their order. */
export function reorderIds(ids, moved, beforeId = null) {
    const take = new Set((moved || []).map(str));
    const rest = (ids || []).map(str).filter((id) => !take.has(id));
    const block = (ids || []).map(str).filter((id) => take.has(id));
    // Dropped onto a row of the block itself: before the first row after it that stays.
    const all = (ids || []).map(str);
    const before = beforeId != null && take.has(str(beforeId)) ? all.slice(all.indexOf(str(beforeId)) + 1).find((id) => !take.has(id)) ?? null : beforeId;
    const at = before == null ? rest.length : rest.indexOf(str(before));
    rest.splice(at < 0 ? rest.length : at, 0, ...block);
    return rest;
}

// ── dates and ordering ──────────────────────────────────────────────────

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const recent = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);

/** Gigs (never standalones) as the picker and lists show them: upcoming soonest first, then undated most recently edited, then past newest first. */
export function orderGigs(records, today = localDay()) {
    const gigs = (records || []).filter((r) => r && !isStandalone(r));
    const upcoming = gigs.filter((g) => g.gigDate && g.gigDate >= today).sort((a, b) => a.gigDate.localeCompare(b.gigDate) || recent(a, b));
    const undated = gigs.filter((g) => !g.gigDate).sort(recent);
    const past = gigs.filter((g) => g.gigDate && g.gigDate < today).sort((a, b) => b.gigDate.localeCompare(a.gigDate) || recent(a, b));
    return { upcoming, undated, past, all: [...upcoming, ...undated, ...past] };
}

export const orderStandalones = (records) => (records || []).filter(isStandalone).sort(recent);

/** The gig panel's picker: the three gig groups, then standalone playlists in a last group. */
export function pickerGroups(records, today = localDay()) {
    const { upcoming, undated, past } = orderGigs(records, today);
    return [
        { key: 'upcoming', label: 'Upcoming', items: upcoming },
        { key: 'undated', label: 'No date', items: undated },
        { key: 'past', label: 'Past', items: past },
        { key: 'playlists', label: 'Playlists', items: orderStandalones(records) },
    ].filter((group) => group.items.length);
}

/**
 * The gig panel's first choice: the remembered Add to gig target (its first
 * remembered playlist that still exists and isn't derived, else the gig's first
 * non-derived playlist), otherwise the first gig in picker order.
 */
export function pickerDefault(records, stored, today = localDay()) {
    const list = records || [];
    const remembered = stored ? list.find((r) => str(r.id) === str(stored.gigId)) : null;
    if (remembered) {
        const lane = (stored.laneIds || []).map((id) => findLane(remembered, id)).find((l) => l && !l.isBpmRoll) || firstTargetLane(remembered);
        return { gigId: remembered.id, laneId: lane ? str(lane.id) : null };
    }
    const first = pickerGroups(list, today)[0]?.items[0];
    if (!first) return null;
    const lane = firstTargetLane(first);
    return { gigId: first.id, laneId: lane ? str(lane.id) : null };
}

/** What tells gigs of one name apart: Map of gig id → its date ("2" and on where that is the same too), only for a shared name. */
export function gigMarks(records) {
    const byName = new Map(), marks = new Map();
    for (const g of records || []) {
        if (isStandalone(g)) continue;
        const key = foldText(String(g.name || '').trim());
        if (byName.has(key)) byName.get(key).push(g); else byName.set(key, [g]);
    }
    for (const twins of byName.values()) {
        if (twins.length < 2) continue;
        const seen = new Map();
        for (const g of [...twins].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || str(a.id).localeCompare(str(b.id)))) {
            const day = dayText(g.gigDate) || 'No date', n = (seen.get(day) || 0) + 1;
            seen.set(day, n);
            marks.set(str(g.id), n > 1 ? `${day} · ${n}` : day);
        }
    }
    return marks;
}
/** A gig's name in a picker, its mark after it where another gig has the same one. */
export const markedName = (gig, marks) => (marks.get(str(gig.id)) ? `${gig.name} · ${marks.get(str(gig.id))}` : gig.name);

/** Add to playlist…: standalone playlists, then every non-derived gig playlist, as `{ gigId, laneId, label, group }`. */
export function playlistTargets(records, today = localDay()) {
    const out = orderStandalones(records).map((rec) => ({ gigId: rec.id, laneId: str(firstTargetLane(rec)?.id ?? ''), label: rec.name, group: 'Playlists' }));
    const marks = gigMarks(records);
    for (const gig of orderGigs(records, today).all) {
        for (const lane of lanesOf(gig)) if (lane && !lane.isBpmRoll) out.push({ gigId: gig.id, laneId: str(lane.id), label: lane.name, group: markedName(gig, marks) });
    }
    return out.filter((t) => t.laneId);
}

/** The current gig's playlists first (current-gig.js), the rest in their order. */
export function currentGigFirst(targets, gigId = null) {
    if (gigId == null) return targets;
    const mine = (t) => str(t.gigId) === str(gigId);
    return [...targets.filter(mine), ...targets.filter((t) => !mine(t))];
}

/** Tracks a playlist holds; the derived BPM playlist holds the union of the others. */
export function laneTrackIds(rec, lane) {
    if (!lane?.isBpmRoll) return (lane?.trackIds || []).map(str);
    return [...new Set(lanesOf(rec).filter((l) => l && !l.isBpmRoll).flatMap((l) => (l.trackIds || []).map(str)))];
}

// ── publications ────────────────────────────────────────────────────────

const committed = (p) => p && p.type !== 'publication-history' && p.state === 'committed';

/** The latest committed publication of this record (its origin or a former one); a gig's automatic copy before any made by hand. */
export function latestPublication(publications, rec) {
    const origins = new Set(recordOrigins(rec));
    const mine = (publications || []).filter((p) => committed(p) && origins.has(p.origin)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return mine.find((p) => p.auto && !p.withdrawn && p.origin === recordOrigin(rec)) || mine.at(-1) || null;
}

/** Is the record's latest publication still in the handoff XML? */
export function inHandoff(publications, rec) {
    const p = latestPublication(publications, rec);
    return Boolean(p && !p.withdrawn && p.delivery !== 'Withdrawn from XML');
}

const shortDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** The one source line under a Unified playlist's name. A playlist in a gig passes its gig. */
export function sourceLine(rec, publications) {
    const p = latestPublication(publications, rec);
    if (!p || p.withdrawn || p.delivery === 'Withdrawn from XML') return 'Unified · not in Rekordbox';
    if (p.auto) return copyLine(p);
    const base = {
        'Available in XML': `Sent to Rekordbox ${shortDate(p.createdAt)}`,
        'User reports imported': 'In Rekordbox',
        'Confirmed by later XML': 'In Rekordbox',
        'Differs from later XML': 'In Rekordbox · differs from what was sent',
    }[p.delivery] || 'Unified · not in Rekordbox';
    return (rec.updatedAt || 0) > (p.createdAt || 0) ? `${base} · changed since sent` : base;
}

export const rekordboxSourceLine = (importedAt) => (importedAt ? `From Rekordbox · imported ${shortDate(importedAt)}` : 'From Rekordbox');

/**
 * Rekordbox nodes to hide so a playlist sent from Unified doesn't show twice
 * after a re-import: a name matching the copy name of a Unified record's latest
 * publication or of any copy of it still in umm.xml, or (gigs sent by the earlier export flow) the exact gig name.
 * Descendants of a hidden folder are hidden with it.
 */
export function roundTripHiddenIds(nodes, records, publications, legacyGigNames = []) {
    const names = new Set(legacyGigNames.map(str));
    for (const rec of records || []) {
        const p = latestPublication(publications, rec);
        if (p?.tree?.name && !p.withdrawn) names.add(p.tree.name);
        const origins = new Set(recordOrigins(rec));
        for (const q of publications || []) if (q.active && q.tree?.name && origins.has(q.origin)) names.add(q.tree.name);
    }
    const hidden = new Set();
    const list = (nodes || []).filter((n) => n?.baseline);
    for (const n of list) if (names.has(n.baseline.name)) hidden.add(str(n.id));
    let grew = true;
    while (grew) {
        grew = false;
        for (const n of list) if (!hidden.has(str(n.id)) && n.baseline.parent && hidden.has(str(n.baseline.parent))) { hidden.add(str(n.id)); grew = true; }
    }
    return hidden;
}

// ── the Collection › Playlists list ─────────────────────────────────────

const matches = (name, q) => !q || foldText(name || '').includes(q);

/** The imported tree in Rekordbox's own order: baseline names, parents and positions; no missing, migrated or hidden nodes. */
export function rekordboxTree(nodes, hidden = new Set()) {
    const live = (nodes || []).filter((n) => n?.baseline && !n.missing && !n.migratedTo && !hidden.has(str(n.id)));
    const ids = new Set(live.map((n) => str(n.id)));
    const build = (parent, depth = 0) => (depth > 64 ? [] : live
        .filter((n) => (n.baseline.parent && ids.has(str(n.baseline.parent)) ? str(n.baseline.parent) : null) === parent)
        .sort((a, b) => (a.baseline.position ?? 0) - (b.baseline.position ?? 0))
        .map((n) => {
            const folder = n.baseline.kind === 'folder';
            const children = folder ? build(str(n.id), depth + 1) : [];
            const count = folder ? children.reduce((sum, c) => sum + c.count, 0) : n.baseline.memberCount || 0;
            return { kind: 'rb', id: str(n.id), name: n.baseline.name, folder, count, children };
        }));
    return build(null);
}

function pruneTree(items, q) {
    return items.flatMap((item) => {
        if (matches(item.name, q)) return [item];
        const children = pruneTree(item.children || [], q);
        return children.length ? [{ ...item, children }] : [];
    });
}

const gigItem = (gig) => {
    const lanes = lanesOf(gig).filter(Boolean).map((lane) => ({ kind: 'u', id: str(gig.id), laneId: str(lane.id), inGig: true, name: lane.name, derived: Boolean(lane.isBpmRoll), count: laneTrackIds(gig, lane).length }));
    const count = new Set(lanesOf(gig).filter((l) => l && !l.isBpmRoll).flatMap((l) => (l.trackIds || []).map(str))).size;
    return { kind: 'u', id: str(gig.id), name: gig.name, folder: true, gigDate: gig.gigDate || null, count, children: lanes };
};

/**
 * Both groups of Collection › Playlists. `chip` is all, unified or rekordbox;
 * `query` matches names (a folder stays when it or a child matches).
 */
export function playlistList({ records = [], nodes = [], publications = [], legacyGigNames = [], today = localDay(), chip = 'all', query = '' } = {}) {
    const q = foldText(String(query || '').trim());
    const standalones = orderStandalones(records).map((rec) => ({ kind: 'u', id: str(rec.id), laneId: str(firstTargetLane(rec)?.id ?? ''), name: rec.name, count: (firstTargetLane(rec)?.trackIds || []).length }));
    const gigs = orderGigs(records, today).all.map(gigItem);
    const unified = chip === 'rekordbox' ? null : [...standalones.filter((s) => matches(s.name, q)), ...pruneTree(gigs, q)];
    const hidden = roundTripHiddenIds(nodes, records, publications, legacyGigNames);
    const rekordbox = chip === 'unified' ? null : pruneTree(rekordboxTree(nodes, hidden), q);
    return { unified, rekordbox, hidden };
}

// ── writes (each returns an undo, and a redo that does the change again) ─
// A redo resolves to the change's new result, with its own undo and redo (undo-steps.js).

const laneCopy = (lane, gig, id = uuid()) => ({ id, name: uniqueLaneName(gig, lane.name), trackIds: [...(lane.trackIds || [])].map(str) });
const sameIds = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
const CHANGED = 'the playlist changed since';
/** A step is refused, not forced, once its playlist holds other tracks than the step left in it. */
function mustHold(rec, laneId, ids) {
    const lane = findLane(rec, laneId);
    if (lane && !sameIds((lane.trackIds || []).map(str), ids.map(str))) throw new Error(CHANGED);
}
const touch = (rec, patch) => ({ ...rec, ...patch, updatedAt: Date.now() });
async function mustGet(database, id, what = 'Playlist') {
    const rec = await getGig(database, id);
    if (!rec) throw new Error(`${what} not found`);
    return rec;
}
async function dropLane(database, gigId, laneId, holds = null) {
    const now = await getGig(database, gigId);
    if (now && holds) mustHold(now, laneId, holds);
    if (now) await saveGig(database, touch(now, { playlists: lanesOf(now).filter((l) => str(l.id) !== str(laneId)) }));
}

/** A change between two states: `undo` and `redo` go back and forth, each resolving to the pair. */
function backAndForth(result, back, again) {
    const pair = { undo: async () => { await back(); return pair; }, redo: async () => { await again(); return pair; } };
    return { ...result, ...pair };
}

/** `id` (a retry's) names a record that may have been saved already: then it is that one, not a second. */
export async function createStandalone(database, { name, trackIds = [], id = null } = {}) {
    const rec = (id && await getGig(database, id)) || await saveGig(database, { ...standaloneRecord({ name, trackIds }), ...(id ? { id } : {}) });
    const lane = firstTargetLane(rec);
    return backAndForth({ record: rec }, async () => {
        const now = await getGig(database, rec.id);
        if (now && lane) mustHold(now, lane.id, lane.trackIds);
        await deleteGig(database, rec.id);
    }, () => saveGig(database, { ...rec, revision: 0 }));
}

/** Rename a gig, or a standalone playlist together with its one playlist. */
export async function renameRecord(database, id, name) {
    const rec = await mustGet(database, id);
    const next = String(name || '').trim();
    if (!next || next === rec.name) return { record: rec, undo: null };
    const prior = rec.name;
    const patch = isStandalone(rec) ? { name: next, playlists: lanesOf(rec).map((l, i) => (i === 0 ? { ...l, name: next } : l)) } : { name: next };
    const saved = await saveGig(database, touch(rec, patch));
    return { record: saved, undo: () => renameRecord(database, id, prior), redo: () => renameRecord(database, id, next) };
}

export async function renameLane(database, gigId, laneId, name) {
    const gig = await mustGet(database, gigId);
    if (isStandalone(gig)) return renameRecord(database, gigId, name);
    const lane = findLane(gig, laneId);
    const next = String(name || '').trim();
    if (!lane || !next || next === lane.name) return { record: gig, undo: null };
    const prior = lane.name;
    const saved = await saveGig(database, touch(gig, { playlists: lanesOf(gig).map((l) => (l === lane ? { ...l, name: next } : l)) }));
    return { record: saved, undo: () => renameLane(database, gigId, laneId, prior), redo: () => renameLane(database, gigId, laneId, next) };
}

/** Delete a standalone playlist or a whole gig. Undo writes the record back. */
export async function deleteRecord(database, id) {
    const rec = await mustGet(database, id);
    await deleteGig(database, id);
    return backAndForth({ record: rec }, () => saveGig(database, { ...rec, revision: 0 }), () => deleteGig(database, id));
}

/** Remove one playlist from a gig; Undo puts it back where it was. */
export async function deleteLane(database, gigId, laneId) {
    const gig = await mustGet(database, gigId, 'Gig');
    const at = lanesOf(gig).findIndex((l) => str(l.id) === str(laneId));
    if (at < 0) throw new Error('Playlist not found');
    const lane = gig.playlists[at];
    const saved = await saveGig(database, touch(gig, { playlists: lanesOf(gig).filter((_, i) => i !== at) }));
    return {
        record: saved,
        undo: async () => {
            const now = await mustGet(database, gigId, 'Gig');
            const list = [...lanesOf(now)];
            list.splice(Math.min(at, list.length), 0, lane);
            await saveGig(database, touch(now, { playlists: list }));
        },
        redo: () => deleteLane(database, gigId, laneId),
    };
}

/** A new, empty playlist in a gig, before its BPM playlist. Undo takes it out again. */
export async function addLaneToGig(database, gigId, name) {
    const gig = await mustGet(database, gigId, 'Gig');
    const lane = { id: uuid(), name: uniqueLaneName(gig, name), trackIds: [] };
    const saved = await saveGig(database, touch(gig, { playlists: insertBeforeBpm(lanesOf(gig), lane) }));
    return backAndForth({ record: saved, laneId: lane.id, lane },
        () => dropLane(database, gigId, lane.id, lane.trackIds),
        async () => {
            const now = await mustGet(database, gigId, 'Gig');
            await saveGig(database, touch(now, { playlists: insertBeforeBpm(lanesOf(now), lane) }));
        });
}

/**
 * A new playlist in a gig that already holds `trackIds`, before its BPM playlist: one write, so a
 * failure never leaves an empty one. The same `laneId` sent again (a retry after an answer that
 * never came) finds the playlist it made. Undo takes the playlist out again.
 */
export async function createLaneWith(database, gigId, { name, trackIds = [], laneId = uuid() } = {}) {
    if (!String(name || '').trim()) throw new Error('Name the playlist');
    const gig = await mustGet(database, gigId, 'Gig');
    if (isStandalone(gig)) throw new Error('Choose a gig');
    const made = findLane(gig, laneId);
    const lane = made || { id: laneId, name: uniqueLaneName(gig, name), trackIds: [...new Set(trackIds.map(str))] };
    const saved = made ? gig : await saveGig(database, touch(gig, { playlists: insertBeforeBpm(lanesOf(gig), lane) }));
    return {
        record: saved, laneId: lane.id, lane,
        undo: () => dropLane(database, gigId, lane.id, lane.trackIds),
        redo: () => createLaneWith(database, gigId, { name: lane.name, trackIds: lane.trackIds, laneId: lane.id }),
    };
}

/**
 * The way back and forth for a membership write (`change`: trackIds, addLaneIds, removeLaneIds)
 * made on the gig `before`. Undo takes out only what the write added and puts back what it
 * removed where it was, so tracks that were there already stay, and so do later edits.
 */
export function membershipSteps(database, gigId, change, before) {
    const ids = [...new Set((change.trackIds || []).map(str))];
    const held = (id) => (findLane(before, id)?.trackIds || []).map(str);
    const added = new Map((change.addLaneIds || []).map((id) => { const had = new Set(held(id)); return [str(id), new Set(ids.filter((t) => !had.has(t)))]; }));
    const removed = new Map((change.removeLaneIds || []).map((id) => [str(id), held(id)]));
    const back = (lane) => {
        const drop = added.get(str(lane.id)), prior = removed.get(str(lane.id));
        const list = (lane.trackIds || []).map(str).filter((t) => !drop?.has(t));
        prior?.forEach((t, at) => { if (ids.includes(t) && !list.includes(t)) list.splice(Math.min(at, list.length), 0, t); });
        return drop || prior ? { ...lane, trackIds: list } : lane;
    };
    return {
        undo: async () => {
            const now = await mustGet(database, gigId, 'Gig');
            await saveGig(database, touch(now, { playlists: lanesOf(now).map(back) }));
        },
        redo: () => changeMembership(database, gigId, change),
    };
}

/** Put a selection into some of a gig's playlists and take it out of others, in one write. */
export async function changeMembership(database, gigId, change) {
    const before = await getGig(database, gigId);
    if (!before) { gigsChanged(); throw new Error(GIG_GONE); }
    const record = await setLaneMembership(database, gigId, change);
    if (!record) throw new Error(GIG_GONE);
    return { record, ...membershipSteps(database, gigId, change, before) };
}

/** Set or clear a gig's date (`YYYY-MM-DD` or null). Undo puts the old one back. */
export async function setRecordDate(database, id, gigDate) {
    const rec = await mustGet(database, id, 'Gig');
    const prior = rec.gigDate || null;
    const next = gigDate || null;
    const saved = await saveGig(database, touch(rec, { gigDate: next }));
    const write = async (value) => { const now = await mustGet(database, id, 'Gig'); await saveGig(database, touch(now, { gigDate: value })); };
    return backAndForth({ record: saved }, () => write(prior), () => write(next));
}

/**
 * Move to gig…: the standalone's playlist goes into the gig before its BPM playlist,
 * then the standalone is deleted. Gig first, so a failure in between leaves a
 * copy, never a loss. The gig takes over the standalone's publication origins.
 */
export async function moveToGig(database, standaloneId, gigId, { laneId: newId = uuid() } = {}) {
    const source = await mustGet(database, standaloneId);
    if (!isStandalone(source)) throw new Error('Only a playlist without a gig can move into one');
    const target = await mustGet(database, gigId, 'Gig');
    if (isStandalone(target)) throw new Error('Choose a gig');
    const lane = laneCopy(firstTargetLane(source) || { name: source.name, trackIds: [] }, target, newId);
    const before = new Set(target.formerOrigins || []);
    const added = recordOrigins(source).filter((o) => !before.has(o));
    const gig = await saveGig(database, touch(target, { playlists: insertBeforeBpm(target.playlists, lane), formerOrigins: [...before, ...added] }));
    await deleteGig(database, source.id);
    return {
        record: gig, laneId: lane.id,
        undo: async () => {
            const held = await getGig(database, gigId);
            if (held) mustHold(held, lane.id, lane.trackIds);
            await saveGig(database, { ...source, revision: 0 });
            const now = await getGig(database, gigId);
            if (now) await saveGig(database, touch(now, { playlists: lanesOf(now).filter((l) => str(l.id) !== str(lane.id)), formerOrigins: (now.formerOrigins || []).filter((o) => !added.includes(o)) }));
        },
        redo: () => moveToGig(database, standaloneId, gigId, { laneId: lane.id }),
    };
}

/** Copy to gig…: a copy of one playlist (a standalone's, or a gig playlist) goes into the gig; the original stays. */
export async function copyToGig(database, { gigId: sourceId, laneId = null }, gigId, { laneId: newId = uuid() } = {}) {
    const source = await mustGet(database, sourceId);
    const from = laneId ? findLane(source, laneId) : firstTargetLane(source);
    if (!from || from.isBpmRoll) throw new Error('Playlist not found');
    const target = await mustGet(database, gigId, 'Gig');
    if (isStandalone(target)) throw new Error('Choose a gig');
    const lane = laneCopy(from, target, newId);
    const gig = await saveGig(database, touch(target, { playlists: insertBeforeBpm(target.playlists, lane) }));
    // A redo makes the copy again with the same id, so later steps on it still find it.
    return { record: gig, laneId: lane.id, undo: () => dropLane(database, gigId, lane.id, lane.trackIds), redo: () => copyToGig(database, { gigId: sourceId, laneId }, gigId, { laneId: lane.id }) };
}

/** Move a playlist from one gig into another: copy in, then take it out of the source. */
export async function moveLaneToGig(database, { gigId: sourceId, laneId }, gigId, { laneId: newId = uuid() } = {}) {
    if (str(sourceId) === str(gigId)) throw new Error('Already in that gig');
    const copied = await copyToGig(database, { gigId: sourceId, laneId }, gigId, { laneId: newId });
    const removed = await deleteLane(database, sourceId, laneId);
    // The copy goes first: a copy changed since refuses the step before anything is written.
    return { record: copied.record, laneId: copied.laneId, undo: async () => { await copied.undo(); await removed.undo(); }, redo: () => moveLaneToGig(database, { gigId: sourceId, laneId }, gigId, { laneId: copied.laneId }) };
}

/** Make standalone: a standalone copy of a gig playlist. With `move`, the gig then drops the playlist. */
export async function makeStandalone(database, gigId, laneId, { move = false } = {}) {
    const gig = await mustGet(database, gigId, 'Gig');
    const lane = findLane(gig, laneId);
    if (!lane || lane.isBpmRoll) throw new Error('Playlist not found');
    const created = await createStandalone(database, { name: lane.name, trackIds: lane.trackIds || [] });
    const removed = move ? await deleteLane(database, gigId, laneId) : null;
    return { record: created.record, ...standaloneSteps(database, created, removed, gigId, laneId) };
}

/** Make standalone's way back and forth: the same standalone (its ids) comes and goes, and with a move the gig's playlist too. */
function standaloneSteps(database, created, removed, gigId, laneId) {
    return {
        undo: async () => { await created.undo(); if (removed) await removed.undo(); },
        redo: async () => {
            await created.redo();
            const again = removed ? await deleteLane(database, gigId, laneId) : null;
            return standaloneSteps(database, created, again, gigId, laneId);
        },
    };
}

/** Add tracks to one playlist; ones already in it are skipped and counted. */
export async function addToLane(database, gigId, laneId, trackIds) {
    const gig = await mustGet(database, gigId);
    const lane = findLane(gig, laneId);
    if (!lane) throw new Error('Playlist not found');
    if (lane.isBpmRoll) throw new Error('BPM playlists are derived; add tracks to another playlist');
    const ids = [...new Set((trackIds || []).filter((id) => id != null && id !== '').map(str))];
    const have = new Set((lane.trackIds || []).map(str));
    const added = ids.filter((id) => !have.has(id));
    const skipped = ids.length - added.length;
    if (!added.length) return { record: gig, lane, added, skipped, undo: null };
    const saved = await setLaneMembership(database, gigId, { trackIds: added, addLaneIds: [str(laneId)] });
    if (!saved) throw new Error('Playlist not found');
    return {
        record: saved, lane: findLane(saved, laneId), added, skipped,
        undo: () => setLaneMembership(database, gigId, { trackIds: added, removeLaneIds: [str(laneId)] }),
        redo: () => addToLane(database, gigId, laneId, added),
    };
}

/** Replace one playlist's tracks (remove, reorder). Undo restores the previous order. */
export async function setLaneTracks(database, gigId, laneId, trackIds, { holds = null } = {}) {
    const gig = await mustGet(database, gigId);
    const lane = findLane(gig, laneId);
    if (!lane || lane.isBpmRoll) throw new Error('Playlist not found');
    const prior = [...(lane.trackIds || [])].map(str);
    if (holds && !sameIds(prior, holds)) throw new Error(CHANGED);
    const saved = await saveGig(database, touch(gig, { playlists: lanesOf(gig).map((l) => (l === lane ? { ...l, trackIds: [...trackIds].map(str) } : l)) }));
    const after = [...trackIds].map(str);
    return { record: saved, undo: () => setLaneTracks(database, gigId, laneId, prior, { holds: after }), redo: () => setLaneTracks(database, gigId, laneId, after, { holds: prior }) };
}

export async function removeFromLane(database, gigId, laneId, trackIds) {
    const gig = await mustGet(database, gigId);
    const drop = new Set((trackIds || []).map(str));
    return setLaneTracks(database, gigId, laneId, (findLane(gig, laneId)?.trackIds || []).map(str).filter((id) => !drop.has(id)));
}

export async function reorderLane(database, gigId, laneId, moved, beforeId = null) {
    const gig = await mustGet(database, gigId);
    return setLaneTracks(database, gigId, laneId, reorderIds(findLane(gig, laneId)?.trackIds || [], moved, beforeId));
}

const ORDER_CHANGED = 'the gig’s playlists changed since';
const ordinary = (rec) => lanesOf(rec).filter((l) => l && !l.isBpmRoll);

/** Put a gig's playlists in the order `ids` (every one but BPM, which keeps its place). `holds`: the order this was decided on; another one refuses it. */
export async function setPlaylistOrder(database, gigId, ids, { holds = null } = {}) {
    const gig = await mustGet(database, gigId, 'Gig');
    const prior = ordinary(gig).map((l) => str(l.id)), next = ids.map(str);
    if (holds && !sameIds(prior, holds.map(str))) throw new Error(ORDER_CHANGED);
    // The same playlists, each once: an order never adds or loses one.
    if (new Set(next).size !== next.length || !sameIds([...prior].sort(), [...next].sort())) throw new Error(ORDER_CHANGED);
    if (sameIds(prior, next)) return { record: gig, undo: null };
    const queue = next.map((id) => findLane(gig, id));
    const saved = await saveGig(database, touch(gig, { playlists: lanesOf(gig).map((l) => (l && !l.isBpmRoll ? queue.shift() : l)) }));
    return { record: saved, undo: () => setPlaylistOrder(database, gigId, prior, { holds: next }), redo: () => setPlaylistOrder(database, gigId, next, { holds: prior }) };
}

/** Move one playlist of a gig before another of it (last when `beforeId` is null). */
export async function movePlaylist(database, gigId, laneId, beforeId = null, { holds = null } = {}) {
    const order = ordinary(await mustGet(database, gigId, 'Gig')).map((l) => str(l.id));
    if (![laneId, beforeId ?? laneId].every((id) => order.includes(str(id)))) throw new Error(ORDER_CHANGED);
    return setPlaylistOrder(database, gigId, reorderIds(order, [laneId], beforeId), { holds: holds || order });
}

/**
 * Drag between playlists of one gig, on the gig page and in the gig panel:
 * the rule is `laneDrop` (gig-membership.js), decided against the gig as the
 * server has it now. A copy or a ⇧ move is one membership write; a drop that
 * changes nothing writes nothing. Returns the decision with `record` and an
 * `undo` that puts both playlists back exactly as they were.
 */
export async function dropBetweenLanes(database, gigId, { trackIds, fromLaneId = null, toLaneId, move = false }) {
    const gig = await getGig(database, gigId);
    if (!gig) { gigsChanged(); throw new Error(GIG_GONE); }
    const drop = laneDrop(gig, { trackIds, fromLaneId, toLaneId, move });
    if (drop.action === 'reject') throw new Error(drop.message);
    if (!drop.write) return { ...drop, record: gig, undo: null };
    const touched = [...new Set([...drop.write.addLaneIds, ...drop.write.removeLaneIds])];
    const prior = new Map(touched.map((id) => [id, [...(findLane(gig, id)?.trackIds || [])].map(str)]));
    const saved = await setLaneMembership(database, gigId, drop.write);
    if (!saved) throw new Error(GIG_GONE);
    return {
        ...drop,
        record: saved,
        undo: async () => {
            const now = await mustGet(database, gigId, 'Gig');
            for (const id of touched) mustHold(now, id, findLane(saved, id)?.trackIds || []);
            await saveGig(database, touch(now, { playlists: lanesOf(now).map((l) => (prior.has(str(l.id)) ? { ...l, trackIds: prior.get(str(l.id)) } : l)) }));
        },
        redo: () => dropBetweenLanes(database, gigId, { trackIds, fromLaneId, toLaneId, move }),
    };
}
