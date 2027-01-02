// A gig changed in two places (docs/guide/offline.md#changes): what a device did without the server, put onto
// what the server holds now. Pure; the page and the server use the same rules.
//
// `base` is the gig as the device had it, `mine` as it left it, `theirs` as the server has it. What only one side
// changed is taken from that side. What both changed, each its own way, is named and nothing is decided: Sara does.

const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sorted(v[k])])) : v ?? null);
// The record's own bookkeeping: never a change anyone made.
const OWN = new Set(['id', 'revision', 'createdAt', 'updatedAt', 'lastMutationKey', 'playlists']);
const ids = (list) => (list || []).map((p) => String(p?.id ?? ''));
const WORDS = { name: 'name', gigDate: 'date', hideFromRekordbox: 'Rekordbox', standalone: 'where it stands' };

/** Is `b` what `a` says, bookkeeping aside? */
export function sameGig(a, b) {
    if (!a || !b) return a === b || (!a && !b);
    const plain = (g) => ({ ...Object.fromEntries(Object.entries(g).filter(([k]) => !OWN.has(k))), playlists: g.playlists || [] });
    return same(plain(a), plain(b));
}

/** One value: { value }, and `both` when each side changed it its own way (theirs stands in then). */
function one(base, mine, theirs) {
    if (same(mine, theirs) || same(mine, base)) return { value: theirs };
    if (same(theirs, base)) return { value: mine };
    return { value: theirs, both: true };
}

/** Every key of an object but `skip`, merged; for what both changed, `clash(key)` says whether mine is taken. */
function fields(base, mine, theirs, skip, clash) {
    const out = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine), ...Object.keys(base)])) {
        if (skip.has(key)) continue;
        const r = one(base[key], mine[key], theirs[key]);
        const value = r.both && clash(key) ? mine[key] : r.value;
        if (value !== undefined) out[key] = value;
    }
    return out;
}

function playlists(base, mine, theirs, clash) {
    const b = base || [], m = mine || [], t = theirs || [];
    // Without ids there is nothing to tell playlists apart by: the list is one value.
    if ([b, m, t].some((l) => ids(l).some((id) => !id))) {
        const r = one(b, m, t);
        return r.both && clash('its playlists') ? m : r.value;
    }
    const by = (l) => new Map(l.map((p) => [String(p.id), p])), B = by(b), M = by(m), T = by(t), merged = new Map();
    for (const id of new Set([...T.keys(), ...M.keys(), ...B.keys()])) {
        const was = B.get(id), my = M.get(id), its = T.get(id);
        if (!my && !its) continue;
        if (!was) { merged.set(id, my && its && !same(my, its) && clash(its.name || 'a playlist') ? my : its || my); continue; }
        if (!my || !its) {
            // Taken away on one side: gone, unless the other had changed it.
            const left = my || its;
            if (!same(left, was) && clash(was.name || 'a playlist') === Boolean(my)) merged.set(id, left);
            continue;
        }
        // The BPM playlist is worked out from the others: what it holds is no one's change.
        merged.set(id, its.isBpmRoll ? its : fields(was, my, its, new Set(), () => clash(was.name || 'a playlist')));
    }
    // The order: whichever side moved playlists about; new ones go before the BPM playlist.
    const both = (l) => ids(l).filter((id) => B.has(id) && M.has(id) && T.has(id));
    const order = one(both(b), both(m), both(t));
    const mineMoved = order.both ? clash('the order of its playlists') : !same(both(m), both(b));
    const lead = mineMoved ? ids(m) : ids(t), other = mineMoved ? ids(t) : ids(m);
    const list = [...lead, ...other.filter((id) => !lead.includes(id))].filter((id) => merged.has(id)).map((id) => merged.get(id));
    return [...list.filter((p) => !p.isBpmRoll), ...list.filter((p) => p.isBpmRoll)];
}

/**
 * → { gig, both: [what each side changed its own way] }. With anything in `both`, `gig` is null, unless `prefer`
 * ('mine' or 'theirs') says whose stands there; what only one side changed is in it either way. Null too when it
 * is deleted and stays so.
 */
export function mergeGig(base, mine, theirs, { prefer = null } = {}) {
    if (sameGig(mine, theirs)) return { gig: theirs, both: [] };
    if (sameGig(base, theirs)) return { gig: mine, both: [] };
    if (!theirs) return { gig: prefer === 'mine' ? mine : null, both: ['deleted in Unified'] };
    if (!base) return { gig: prefer === 'mine' ? mine : prefer === 'theirs' ? theirs : null, both: ['the whole gig'] };
    const both = [], clash = (what) => { if (!both.includes(what)) both.push(what); return prefer === 'mine'; };
    const top = fields(base, mine, theirs, OWN, (key) => clash(WORDS[key] || key));
    const list = playlists(base.playlists, mine.playlists, theirs.playlists, clash);
    return { gig: both.length && !prefer ? null : { ...top, id: theirs.id, createdAt: theirs.createdAt, playlists: list }, both };
}

/** What one side did to `base`, for the review: [{ name, added: [track ids], removed: [ids], moved, words }]. */
export function gigDiff(base, side) {
    if (!side) return [{ name: base?.name || '', words: 'deleted' }];
    const out = [], was = new Map((base?.playlists || []).map((p) => [String(p.id), p]));
    for (const [key, word] of Object.entries(WORDS)) if (!same(base?.[key], side[key])) out.push({ name: word, words: key === 'name' || key === 'gigDate' ? `${base?.[key] || 'none'} → ${side[key] || 'none'}` : 'changed' });
    for (const p of side.playlists || []) {
        const old = was.get(String(p.id)); was.delete(String(p.id));
        if (p.isBpmRoll) continue;
        const now = (p.trackIds || []).map(String), then = (old?.trackIds || []).map(String), a = new Set(then), b = new Set(now);
        const added = now.filter((id) => !a.has(id)), removed = then.filter((id) => !b.has(id));
        const words = !old ? 'new playlist' : old.name !== p.name ? `was ${old.name}` : '';
        const moved = !added.length && !removed.length && !same(now, then);
        if (words || added.length || removed.length || moved) out.push({ name: p.name, added, removed, moved, words });
    }
    for (const p of was.values()) out.push({ name: p.name, words: 'playlist deleted' });
    return out;
}

/** Tracks into and out of a gig's playlists. Throws with `code` ELANE or EBPMROLL; the gig given is not touched. */
export function withMembership(gig, { trackIds = [], addLaneIds = [], removeLaneIds = [] }) {
    const refuse = (message, code) => Object.assign(new Error(message), { code });
    const wanted = [...new Set(trackIds.map(String))];
    const list = (gig.playlists || []).map((p) => ({ ...p, trackIds: [...(p.trackIds || [])] }));
    const byId = new Map(list.filter((p) => p.id).map((p) => [String(p.id), p]));
    for (const id of [...addLaneIds, ...removeLaneIds]) if (!byId.has(String(id))) throw refuse(`unknown playlist ${id}`, 'ELANE');
    for (const id of addLaneIds) {
        const p = byId.get(String(id));
        if (p.isBpmRoll) throw refuse('BPM playlists are derived; add tracks to another playlist', 'EBPMROLL');
        const have = new Set(p.trackIds.map(String));
        for (const t of wanted) if (!have.has(t)) { p.trackIds.push(t); have.add(t); }
    }
    const drop = new Set(wanted);
    for (const id of removeLaneIds) { const p = byId.get(String(id)); p.trackIds = p.trackIds.filter((t) => !drop.has(String(t))); }
    return { ...gig, playlists: list };
}
