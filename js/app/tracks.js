// The app's tracks: Rekordbox's merged with Bandcamp's and the other sources, cached until
// something changes them. Mixed into the app by app.js (mixin.js).
import { forgetHeld } from '../explore/discover-held.js';
import { setAlbumTracks } from '../album-identity.js';
import { ownedNames } from '../facts-view.js';
import { VIEWER } from '../viewer-profile.js';
import { loadCapabilities } from '../capabilities.js';

// Conservative normaliser for the dedup matcher. Strips diacritics, leading "the ",
// parentheticals, and "feat." so "The Blessed Madonna (feat. Fred)" ~= "Blessed Madonna".
export const normalizeForMatch = (s) => {
    if (!s) return '';
    return s
        .toString()
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\s*[\(\[][^)\]]*[\)\]]/g, '')
        .replace(/\s+feat(?:uring|\.)?\s.*$/i, '')
        .replace(/^the\s+/, '')
        .replace(/\s+/g, ' ')
        .trim();
};

// null return = unmatcheable (missing required field). Callers must not cluster on null.
export const buildBandcampKey = (t) => {
    const artist = normalizeForMatch(t.artist);
    if (!artist) return null;
    // Album-purchase heuristic: explicit item_type, or album exists and matches title.
    const titleNorm = normalizeForMatch(t.title);
    const albumNorm = normalizeForMatch(t.album);
    const isAlbum = t.item_type === 'album' || (albumNorm && albumNorm === titleNorm);
    if (isAlbum) {
        if (!albumNorm) return null;
        return { mode: 'album', key: `bc-alb|${artist}|${albumNorm}` };
    }
    if (!titleNorm) return null;
    return { mode: 'track', key: `bc-trk|${artist}|${titleNorm}` };
};

export const buildRbAlbumKey = (t) => {
    const artist = normalizeForMatch(t.artist);
    const album = normalizeForMatch(t.album);
    if (!artist || !album) return null;
    return `bc-alb|${artist}|${album}`;
};

export const buildRbTrackKey = (t) => {
    const artist = normalizeForMatch(t.artist);
    const title = normalizeForMatch(t.title);
    if (!artist || !title) return null;
    return `bc-trk|${artist}|${title}`;
};

// RB↔RB tier. Duration is unreliable (CSV imports set it to 0) so we stay with
// (artist, title) only — still conservative because both must be non-empty.
export const buildRbRbKey = (t) => {
    const artist = normalizeForMatch(t.artist);
    const title = normalizeForMatch(t.title);
    if (!artist || !title) return null;
    return `rb-rb|${artist}|${title}`;
};

export class TracksPart {
    // One track load at a time: callers that ask while it is under way share it, and a
    // load the cache was dropped during is not kept. The library's rows (Bandcamp's
    // included, for gigs) and the app's (without them when Settings excludes them) come
    // from that one load.
    async _rawTracks() {
        if (this._tracksCache) return this._tracksCache;
        const load = this._tracksLoad ||= this._unfilteredTracks().then(async (all) => (
            (await this.integrationManager.database.getSetting('bandcamp_exclude_from_library')) ? all.filter((t) => t.source !== 'bandcamp') : all));
        try {
            const tracks = await load;
            if (this._tracksLoad === load) {
                this._tracksCache = tracks;
                setAlbumTracks(tracks);
                // The names the library owns, worked out once per load while nothing else runs, not in Info's first draw.
                const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 200));
                idle(() => { if (this._tracksCache === tracks) ownedNames(tracks); });
            }
            return tracks;
        } finally {
            if (this._tracksLoad === load) this._tracksLoad = null;
        }
    }

    async _unfilteredTracks() {
        if (this._tracksAll) return this._tracksAll;
        const load = this._tracksAllLoad ||= this.integrationManager.database.getTracks();
        try {
            const tracks = await load;
            if (this._tracksAllLoad === load) this._tracksAll = tracks;
            return tracks;
        } finally {
            if (this._tracksAllLoad === load) this._tracksAllLoad = null;
        }
    }

    _dropTracks() {
        this._tracksCache = null;
        forgetHeld(); // Discover leaves out what is yours
        this._tracksLoad = null;
        this._tracksAll = null;
        this._tracksAllLoad = null;
    }

    // View-facing track list with Bandcamp/Rekordbox duplicates merged to a single primary.
    // Collection, Explore, and Discover all funnel through here.
    async _allTracks() {
        if (this._mergedCache) return this._mergedCache;
        const { merged, clusters } = this._computeMerge(await this._rawTracks());
        this._mergedCache = merged;
        this._dedupClusters = clusters;
        return merged;
    }

    _computeMerge(rawTracks) {
        const rbTracks = rawTracks.filter((t) => t.source === 'rekordbox');
        const bcTracks = rawTracks.filter((t) => t.source === 'bandcamp');
        const others = rawTracks.filter((t) => t.source !== 'rekordbox' && t.source !== 'bandcamp');

        // Index RB tracks by (artist, album) and (artist, title) for BC matching.
        const rbByAlbum = new Map();
        const rbByTitle = new Map();
        for (const t of rbTracks) {
            const ak = buildRbAlbumKey(t);
            if (ak) {
                if (!rbByAlbum.has(ak)) rbByAlbum.set(ak, []);
                rbByAlbum.get(ak).push(t);
            }
            const tk = buildRbTrackKey(t);
            if (tk) {
                if (!rbByTitle.has(tk)) rbByTitle.set(tk, []);
                rbByTitle.get(tk).push(t);
            }
        }

        // Clusters keyed by a stable id. Each cluster has { primary, siblings, kind }.
        const clusters = new Map();
        const rbClusterId = new Map(); // rb track id → cluster id
        const hiddenIds = new Set();

        // Tier 1: RB ↔ RB. Collapse same-(artist,title) RB rows into one primary.
        const rbRbGroups = new Map();
        for (const t of rbTracks) {
            const k = buildRbRbKey(t);
            if (!k) continue;
            if (!rbRbGroups.has(k)) rbRbGroups.set(k, []);
            rbRbGroups.get(k).push(t);
        }
        for (const [k, group] of rbRbGroups) {
            if (group.length < 2) {
                rbClusterId.set(group[0].id, null);
                continue;
            }
            const primary = group[0];
            const siblings = group.slice(1);
            const cid = `rbrb|${k}`;
            clusters.set(cid, { id: cid, kind: 'rb-rb', primary, siblings });
            for (const s of siblings) hiddenIds.add(s.id);
            for (const t of group) rbClusterId.set(t.id, cid);
        }

        // Tier 2 + 3: Bandcamp attaches to RB. Album keys match all RB rows for that album;
        // track keys match at most one RB row.
        for (const bc of bcTracks) {
            const info = buildBandcampKey(bc);
            if (!info) continue;
            const matches = info.mode === 'album'
                ? (rbByAlbum.get(info.key) || [])
                : (rbByTitle.get(info.key) || []);
            if (matches.length === 0) continue;

            // Prefer attaching to an existing cluster (e.g. the rb-rb primary). Otherwise
            // create a fresh rb-bc cluster on the first RB match.
            const primaryRb = matches[0];
            let cid = rbClusterId.get(primaryRb.id);
            if (!cid) {
                cid = `rbbc|${primaryRb.id}`;
                clusters.set(cid, { id: cid, kind: 'rb-bc', primary: primaryRb, siblings: [] });
                rbClusterId.set(primaryRb.id, cid);
            } else {
                const c = clusters.get(cid);
                if (c && c.kind === 'rb-rb') c.kind = 'rb-bc+rb';
            }
            clusters.get(cid).siblings.push(bc);
            hiddenIds.add(bc.id);
        }

        // Stamp merge metadata on primaries, build the output list.
        const merged = [];
        for (const t of others) merged.push(t);
        for (const t of bcTracks) if (!hiddenIds.has(t.id)) merged.push(t);
        for (const t of rbTracks) {
            if (hiddenIds.has(t.id)) continue;
            const cid = rbClusterId.get(t.id);
            const cluster = cid ? clusters.get(cid) : null;
            if (cluster && cluster.siblings.some((s) => s.source === 'bandcamp')) {
                const bcSibling = cluster.siblings.find((s) => s.source === 'bandcamp' && s.bandcamp_url);
                const stamped = {
                    ...t,
                    _alsoOn: ['bandcamp'],
                    _bandcampUrl: bcSibling?.bandcamp_url || null,
                    _duplicateIds: cluster.siblings.map((s) => s.id),
                };
                merged.push(stamped);
            } else if (cluster && cluster.siblings.length) {
                merged.push({ ...t, _duplicateIds: cluster.siblings.map((s) => s.id) });
            } else {
                merged.push(t);
            }
        }

        return { merged, clusters };
    }

    _invalidateTracks() {
        this._dropTracks();
        this._mergedCache = null;
        this._dedupClusters = null;
        this._refreshStaged();
        // An import can change what the library supports (its first tracks, Rekordbox, subgenres).
        if (!VIEWER) {
            clearTimeout(this._capsTimer);
            this._capsTimer = setTimeout(() => { loadCapabilities().catch(() => {}); }, 1_000);
        }
    }
}
