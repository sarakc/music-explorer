// What this library and this Mac support (any-library spec, Part 5). In the app the answer
// is the server's (GET /api/capabilities), read at boot and again after an import or a
// settings change; in the viewer and on a visitor's map it comes from the profile and the
// loaded tracks, with no request. In the app a name not yet known reads as supported, so
// nothing blinks out while the answer loads; the viewer hides the app's surfaces anyway.
import { VIEWER } from './viewer-profile.js';
import { setExploremeWord } from './stash.js';

const GENRE_PARENT = /\S\s*:\s*\S/;
let caps = null;
const listeners = new Set();

/** Whether `name` (rekordbox, playback, genreParents, exploreme, tagging, listen, inbox, tagWrites) is supported. */
export function supports(name) {
    if (!caps) return !VIEWER;
    return caps.supports?.[name] !== false;
}

/** The whole answer: { tracks, supports, states, words, mac }, or null before the first. */
export const capabilitiesNow = () => caps;

/** Called with the answer each time it changes; returns the unsubscribe. */
export function onCapabilities(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function set(next) {
    caps = next;
    setExploremeWord(next?.words?.exploreme ?? null);
    const root = globalThis.document?.documentElement;
    if (root) {
        // `html[data-lacks~="playback"]` hides what a capability that is off leaves out.
        root.dataset.lacks = Object.entries(next?.supports || {}).filter(([, on]) => !on).map(([k]) => k).join(' ');
    }
    for (const fn of listeners) { try { fn(caps); } catch (err) { console.error('[capabilities]', err); } }
    return caps;
}

/** The viewer's answer: what a published snapshot or a visitor's file holds. */
export function viewerCapabilities(tracks = [], { rekordbox = false } = {}) {
    return {
        tracks: tracks.length,
        supports: {
            rekordbox, playback: false, genreParents: tracks.some((t) => typeof t?.genre === 'string' && GENRE_PARENT.test(t.genre)),
            exploreme: false, tagging: false, listen: false, inbox: false, tagWrites: false,
        },
        states: {}, words: { exploreme: null }, mac: null,
    };
}

/** Reads the answer again (the app) or works it out from `tracks` (the viewer). */
export async function loadCapabilities({ fetchImpl = globalThis.fetch?.bind(globalThis), tracks = null, rekordbox = false, refresh = false } = {}) {
    if (VIEWER) return set(viewerCapabilities(tracks || [], { rekordbox }));
    try {
        const res = await fetchImpl(`/api/capabilities${refresh ? '?refresh' : ''}`);
        if (!res.ok) throw new Error(`capabilities ${res.status}`);
        return set(await res.json());
    } catch (err) {
        console.warn('[capabilities] unavailable:', err.message);
        return caps;
    }
}

// Pages a library leaves out when it lacks what they need.
const VIEW_NEEDS = { rekordbox: 'rekordbox', tagging: 'tagging', exploreme: 'exploreme' };

/** The views this library leaves out: no tab, no search entry, and their address opens home. */
export const lackedViews = () => Object.entries(VIEW_NEEDS).filter(([, cap]) => !supports(cap)).map(([view]) => view);

/** Whether a route opens a page this library leaves out. */
export function lacksRoute(route = {}) {
    if (VIEW_NEEDS[route.view] && !supports(VIEW_NEEDS[route.view])) return true;
    return Boolean(route.exploreme) && !supports('exploreme');
}

/** For tests and the setup switches: take an answer as it is. */
export const setCapabilities = (next) => set(next);
