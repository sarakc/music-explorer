// What the page asks the server for before any module has loaded: index.html's head script starts
// these requests as the page is read and keeps them in `window.ummAhead`, by address. The first
// read of an address here takes its answer; every later one asks the server as usual. So an open
// waits for one round trip, not one per setting, before the map's data is even asked for.
const KEY = 'ummAhead';

/** `fetch(url)`, or the answer the head script already asked for. A failed or refused one is asked for again. */
export async function fetchAhead(url, init, fetchImpl = globalThis.fetch) {
    const kept = globalThis[KEY]?.[url];
    if (kept && (init?.method ?? 'GET') === 'GET') {
        delete globalThis[KEY][url];
        const res = await kept.catch(() => null);
        if (res?.ok) return res;
    }
    return fetchImpl(url, init);
}

/** The app is open: an answer nobody took is dropped, so none is ever read late. */
export function dropAhead() { delete globalThis[KEY]; }
