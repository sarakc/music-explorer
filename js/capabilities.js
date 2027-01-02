// What this library and this Mac support (any-library spec, Part 5). In the app the answer
// is the server's (GET /api/capabilities), read at boot and again after an import or a
// settings change; in the viewer and on a visitor's map it comes from the profile and the
// loaded tracks, with no request. In the app a name not yet known reads as supported, so
// nothing blinks out while the answer loads; the viewer hides the app's surfaces anyway.
import { VIEWER, VIEWER_LACKS, visitorHides } from './viewer-profile.js';
import { fetchAhead } from './boot-ahead.js';
import { setExploremeWord } from './stash.js';
import { SECTIONS } from './sections.js';

const GENRE_PARENT = /\S\s*:\s*\S/;
let caps = null;
const listeners = new Set();

/** Whether `name` (edits, rekordbox, playback, genreParents, exploreme, tagging, listen, inbox, tagWrites) is supported. */
export function supports(name) {
    if (!caps) return !VIEWER;
    return caps.supports?.[name] !== false;
}

/**
 * Whether anything may be changed here: not in the viewer, and not on a listening copy
 * (`edits` off; docs/guide/listening-copy.md). Every control that writes asks this.
 */
export const canEdit = () => !VIEWER && supports('edits');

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
            rekordbox, edits: false, playback: false, genreParents: tracks.some((t) => typeof t?.genre === 'string' && GENRE_PARENT.test(t.genre)),
            // New: a published row carries `is_new` (its Comments never publish).
            exploreme: tracks.some((t) => t?.is_new === true), tagging: false, listen: false, inbox: false, tagWrites: false,
        },
        states: {}, words: { exploreme: null }, mac: null,
    };
}

// A first read that fails is asked again after these waits; until an answer comes every name
// reads as supported, so browsing stays open and the server refuses what it must.
const RETRY_MS = [2_000, 10_000, 30_000];
let retries = 0;

/** Reads the answer again (the app) or works it out from `tracks` (the viewer). */
export async function loadCapabilities({ fetchImpl = fetchAhead, tracks = null, rekordbox = false, refresh = false, schedule = globalThis.setTimeout } = {}) {
    if (VIEWER) return set(viewerCapabilities(tracks || [], { rekordbox }));
    try {
        const res = await fetchImpl(`/api/capabilities${refresh ? '?refresh' : ''}`);
        if (!res.ok) throw new Error(`capabilities ${res.status}`);
        retries = 0;
        return set(await res.json());
    } catch (err) {
        console.warn('[capabilities] unavailable:', err.message);
        // Only while nothing is known: a failed refresh keeps the last answer.
        if (!caps && retries < RETRY_MS.length) {
            const timer = schedule(() => loadCapabilities({ fetchImpl, schedule }), RETRY_MS[retries++]);
            timer?.unref?.();
        }
        return caps;
    }
}

// Pages a library leaves out when it lacks what they need.
// A listening copy (`edits` off) has no Tools, Map sources or Storage.
const VIEW_NEEDS = {
    rekordbox: 'rekordbox', tagging: 'tagging', exploreme: 'exploreme',
    fields: 'edits', formatting: 'edits', identities: 'edits', paths: 'edits', 'sound-check': 'edits',
    duplicates: 'edits', similarity: 'edits', storage: 'edits',
};

/** The views this library leaves out: no tab, no search entry, and their address opens home. */
export const lackedViews = () => Object.entries(VIEW_NEEDS).filter(([, cap]) => !supports(cap)).map(([view]) => view).concat(VIEWER ? VIEWER_LACKS : [], visitorHides('discover') ? ['discover'] : []);

/** Sections every view of which this library leaves out (Tools, on a listening copy). */
export const lackedSections = () => {
    const lacked = new Set(lackedViews());
    return Object.entries(SECTIONS).filter(([, def]) => def.views.every(([view]) => lacked.has(view))).map(([id]) => id);
};

/** The capability a route's page needs and this library lacks (`tagging`, `rekordbox`, `edits`…), or null when it opens. */
export function routeNeed(route = {}) {
    const need = VIEW_NEEDS[route.view];
    if (need && !supports(need)) return need;
    // A Rekordbox playlist's page on Gigs.
    return route.view === 'gigs' && route.kind === 'rb' && !supports('rekordbox') ? 'rekordbox' : null;
}

/** Whether a route opens a page this library leaves out. */
export const lacksRoute = (route = {}) => routeNeed(route) !== null;

/** For tests and the setup switches: take an answer as it is. */
export const setCapabilities = (next) => { retries = 0; return set(next); };
