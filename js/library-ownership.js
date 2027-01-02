// Which of these releases are already in the library, for search, Info and the artist and label
// pages: the same rule and evidence as Discover and New Releases (release-ownership.js), asked of
// the server, which also knows the releases it resolved. The viewer has no server: it reads its
// own tracks. When the server can't answer, the page's tracks do, and what they can't tell is left
// "not in your library", as before.
import { ownershipIndex, ownershipOf } from './release-ownership.js';
import { VIEWER } from './viewer-profile.js';

const held = new WeakMap(); // a load of tracks → its index
export function indexOf(tracks) {
    if (!held.has(tracks)) { const ix = ownershipIndex(); for (const t of tracks) if (t) ix.add(t); held.set(tracks, ix); }
    return held.get(tracks);
}

const asked = ({ title, artist, artists, label, discogsReleaseId, sources }) => ({ title, artist, artists, label, discogsReleaseId, sources: (sources || []).map(({ source, id, url }) => ({ source, id, url })) });

/** One 'owned' | 'uncertain' | null per release ({ title, artist, artists?, label, discogsReleaseId, sources? }), in order. */
export async function ownershipStates(app, releases, { viewer = VIEWER, fetchImpl = globalThis.fetch } = {}) {
    if (!releases.length) return [];
    if (!viewer) {
        try {
            const res = await fetchImpl('/api/releases/ownership', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ releases: releases.map(asked) }) });
            const { states } = res.ok ? await res.json() : {};
            if (Array.isArray(states) && states.length === releases.length) return states;
        } catch (_) { /* the page's own tracks answer */ }
    }
    const index = indexOf((await app?._rawTracks?.()) || app?._tracksCache || []);
    return releases.map((r) => ownershipOf(index, r));
}

/** `rows` without the owned ones; one that may be yours carries `ownership: 'uncertain'`. */
export const notOwned = (rows, states) => rows.flatMap((r, i) => (states[i] === 'owned' ? [] : [states[i] === 'uncertain' ? { ...r, ownership: 'uncertain' } : r]));
