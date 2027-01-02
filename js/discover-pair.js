// Collection and Discover as a pair (docs/guide/map-and-discover.md): the first crossing keeps the
// Collection place it left (its address and state), and Discover's place is kept as it moves. The
// switch goes back to exactly that origin, and from an unchanged origin it opens Discover where it
// was; another centre, kind or filter starts a new pair. Kept for this tab. Pure, but for the storage.
const KEY = 'umm.pair';
const store = (s) => (s === undefined ? globalThis.sessionStorage : s);

export function readPair(storage) {
    try { const p = JSON.parse(store(storage)?.getItem(KEY) || 'null'); return p?.origin ? p : null; } catch (_) { return null; }
}
export function writePair(pair, storage) {
    try { if (pair) store(storage)?.setItem(KEY, JSON.stringify(pair)); else store(storage)?.removeItem(KEY); } catch (_) { /* full: the pair lives for this step */ }
    return pair;
}

/** Table and Map are one origin: its address without how it is shown. */
export const originKey = (address) => String(address || '').replace(/([?&])as=graph(&|$)/, (_, a, b) => (b ? a : '')).replace(/[?&]$/, '');

/** Crossing to Discover from `origin`: { pair, resume }, `resume` the Discover address to open again, or null for a new pair. */
export function crossOut(pair, { origin, state = null }) {
    const same = pair && originKey(pair.origin) === originKey(origin);
    return { pair: { origin, state, discover: same ? pair.discover || null : null }, resume: same ? pair.discover || null : null };
}

/** Discover moved: its place is where the switch opens it again. */
export const discoverAt = (pair, address) => (pair && pair.discover !== address ? { ...pair, discover: address } : pair);
