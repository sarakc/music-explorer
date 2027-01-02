// Has something wanted arrived (docs/DECISIONS.md, U8)? A Shortlist item or a potential fit against the library's
// tracks. Worked out each time and stored nowhere: the notes stay as they were made. Pure.
//   'owned'      it is all here
//   'part'       some of it is ({ owned, total }; total null while its tracklist isn't known)
//   'uncertain'  "May be yours", by the one ownership rule (release-ownership.js) or a name that matches without its position
//   null         nothing of it is here
import { ownershipIndex, ownershipOf, titleId, trackRefs, releaseRefs } from './release-ownership.js';
import { libraryMatchIndex, ownsTrack, releaseProgress } from './shortlist-match.js';

/** The library as both matchers need it. Build once per set of tracks. */
export function arrivalIndex(tracks) {
    const at = new Map();
    const put = (key, t) => { if (key) (at.get(key) || at.set(key, new Set()).get(key)).add(t); };
    for (const t of tracks || []) {
        if (!t) continue;
        put(titleId(t.album || t.title), t); put(titleId(t.title), t);
        for (const ref of trackRefs(t, t.discogs_id)) put(ref, t);
    }
    return { at, match: libraryMatchIndex(tracks) };
}

const stateOf = (tracks, release) => { const ix = ownershipIndex(); for (const t of tracks) ix.add(t); return ownershipOf(ix, release); };

/** The library's tracks of an outside release: { state: 'owned' | 'uncertain' | null, tracks } (`tracks` only when owned). */
export function releaseTracks(release, { at }) {
    const near = [...new Set([titleId(release.title), ...releaseRefs(release)].flatMap((k) => [...(at.get(k) || [])]))];
    const state = near.length ? stateOf(near, release) : null;
    return { state, tracks: state === 'owned' ? near.filter((t) => stateOf([t], release) === 'owned') : [] };
}

const asRelease = (item) => ({ ...item, label: item.label || item.labelName || '', sources: item.sources || (item.url ? [{ source: 'bandcamp', url: item.url }] : []) });

/** Where a Shortlist item stands: { state, owned?, total? }. `stored`: its release's stored tracklist, when it has none itself. */
export function standing(item, index, stored = null) {
    if (item?.type === 'track') {
        if (ownsTrack(index.match, item)) return { state: 'owned' };
        return { state: ownsTrack(index.match, { artist: item.artist, title: item.title }) ? 'uncertain' : null };
    }
    const { loaded, total, owned } = releaseProgress(item, index.match, stored);
    if (loaded && owned) return { state: owned === total ? 'owned' : 'part', owned, total };
    const { state, tracks } = releaseTracks(asRelease(item), index);
    // Owned by its name, with a tracklist none of whose titles match: not for us to say.
    if (state === 'owned' && !loaded) return { state: 'part', owned: tracks.length, total: null };
    return { state: state ? 'uncertain' : null, ...(loaded ? { owned, total } : {}) };
}

/**
 * What can be added: per potential fit whose release is among `tracks`, the ones its playlist doesn't hold.
 * → { offers: [{ fit, gigId, playlistId, gig, playlist, tracks, held }], uncertain: [fit] }. A gone playlist has none.
 */
export function fitOffers(fits, gigs, index, { canon = String } = {}) {
    const offers = [], uncertain = [];
    for (const fit of fits || []) {
        const gig = (gigs || []).find((g) => String(g.id) === String(fit.gigId));
        const lane = gig?.playlists?.find((p) => String(p.id) === String(fit.playlistId) && !p.isBpmRoll);
        if (!lane) continue;
        const { state, tracks } = releaseTracks(fit.release, index);
        if (state === 'uncertain') uncertain.push(fit);
        if (!tracks.length) continue;
        const have = new Set((lane.trackIds || []).map(canon)), each = [...new Map(tracks.map((t) => [canon(t.id), t])).entries()];
        const left = each.filter(([id]) => !have.has(id)).map(([id, t]) => ({ ...t, id }));
        offers.push({ fit, gigId: String(gig.id), playlistId: String(lane.id), gig: gig.name || 'Untitled', playlist: lane.name, tracks: left, held: each.length - left.length });
    }
    return { offers, uncertain };
}
