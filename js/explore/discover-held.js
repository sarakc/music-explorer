// Discover's one answer, held for its Map and Table (docs/guide/map-and-discover.md): switching
// between them asks nothing again. One seed at a time: an answer for a seed that was left is
// dropped. A failed refresh keeps the last answer, marked stale. In memory, for this tab.
let held = null;      // { key, payload, stale, askedAt }
let wanted = null;    // the seed on screen
let asking = null;    // { key, promise, gone }: Map and Table opening together share one request; `gone`, what was dismissed since it was asked

export const seedKey = (focus, ref) => `${focus || ''}|${ref || ''}`;
export const heldFor = (key) => (held?.key === key ? held : null);

// The answer without the releases whose source keys are in `gone`.
const without = (payload, gone) => (gone.size && payload?.outside
    ? { ...payload, outside: payload.outside.filter((n) => !(n.sources || []).some((s) => gone.has(`${s.source}:${s.id}`))) } : payload);

/** The answer for `key`: the held one, else `ask()`'s. `fresh` asks again. Null when the seed was left meanwhile. */
export async function answerFor(key, ask, { fresh = false, now = Date.now } = {}) {
    wanted = key;
    if (!fresh && held?.key === key) return held.payload;
    if (asking?.key !== key) {
        const mine = { key, at: now(), gone: new Set() };
        asking = mine;
        mine.promise = Promise.resolve().then(ask).then((payload) => without(payload, mine.gone)).finally(() => { if (asking === mine) asking = null; });
    }
    const { promise, at } = asking;
    try {
        const payload = await promise;
        if (wanted !== key) return null;
        if (payload && !payload.building) held = { key, payload, stale: false, askedAt: at };
        return payload;
    } catch (err) {
        if (wanted !== key) return null;
        if (held?.key !== key) throw err;
        held = { ...held, stale: true };
        return held.payload;
    }
}

/** What is yours changed: the next look asks again. */
export function forgetHeld() { held = null; }

/** Releases dismissed (music-database.js, wherever it was done): out of both views, and of an answer on its way. True when one was there. */
export function dropDismissed(keys) {
    const gone = new Set(keys || []), before = held?.payload?.outside?.length || 0;
    for (const k of gone) asking?.gone.add(k);
    if (!before || !gone.size) return false;
    held = { ...held, payload: without(held.payload, gone) };
    return held.payload.outside.length < before;
}

export const _resetHeld = () => { held = null; wanted = null; asking = null; }; // tests
