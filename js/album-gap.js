// AlbumGap — resolves an (artist, album) pair to a Discogs release and
// diffs its tracklist against the tracks the user owns from that album. Mirrors
// artist-gap.js / label-gap.js so the Album-page tracklist section reads
// as a sibling of "Also by" and "Also on".
//
// Shares the title normaliser with label-gap so dedup collapses the same
// way across all three surfaces.

import { normaliseTitle } from './label-gap.js';
import { fold, storedWords, wholeKey } from './title-key.js';
import { VIEWER } from './viewer-profile.js';

const MAP_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days — release IDs are stable.

// The key of an (artist, album) pair in the `release_resolve_map` store. Not normaliseTitle, which
// also strips "the " and format suffixes and would put two albums on one key.
function resolveKey(artist, album) {
    return `${storedWords(fold(artist))}|${storedWords(fold(album))}`;
}

/**
 * Stored resolve rows as a Map of resolveKey → `valueOf(row)` (rows it answers null for are left
 * out). A row stored while keys held only a–z and digits is found by its own artist and album:
 * its key lost the rest, and another album's may read the same. Half a key matches nothing.
 */
export function resolvedByKey(rows, valueOf) {
    const out = new Map(), older = [];
    for (const row of rows || []) {
        const value = row?.key ? valueOf(row) : null;
        if (value == null) continue;
        const own = resolveKey(row.artist, row.album);
        const key = /[^\x00-\x7f]/.test(own) && wholeKey(own) ? own : row.key;
        if (!wholeKey(key)) continue;
        if (key === row.key) out.set(key, value); else older.push([key, value]);
    }
    for (const [key, value] of older) if (!out.has(key)) out.set(key, value);
    return out;
}

export default class AlbumGap {
    constructor({ database }) {
        this.database = database;
        // (artist|album) -> resolved release summary + tracklist + diff.
        // Keyed separately from the IDB cache so in-session hits skip both the
        // server round-trip AND the IDB read.
        this._gapCache = new Map();
    }

    _cacheKey(artistName, albumName) {
        return `${(artistName || '').toLowerCase()}::${(albumName || '').toLowerCase()}`;
    }

    /** Resolve (artist, album) to a Discogs release_id.
     *
     *  Uses the existing `/api/discogs/release/resolve` endpoint. Caches the
     *  answer in the shared `release_resolve_map` IDB store (v9) so later
     *  sessions don't re-hit the network. Returns { releaseId, confidence,
     *  title, year, thumb } or null on no match. */
    async resolveAlbum(artistName, albumName) {
        if (!artistName || !albumName) return null;
        const key = resolveKey(artistName, albumName);
        if (this.database) {
            const cached = await this.database.getResolveMap(key);
            // A snapshot's answers never go stale: the viewer can't ask Discogs again.
            if (cached && (VIEWER || Date.now() - (cached.resolvedAt || 0) < MAP_TTL)) {
                if (!cached.releaseId) return null;
                return {
                    releaseId: cached.releaseId,
                    confidence: cached.confidence || 0,
                    title: cached.title || '',
                    year: cached.year || null,
                    thumb: cached.thumb || '',
                };
            }
        }

        // The viewer cannot search Discogs: an album the snapshot did not resolve is a limit of the snapshot.
        if (VIEWER) throw Object.assign(new Error('Not in the snapshot'), { code: 'snapshot' });

        const params = new URLSearchParams({ artist: artistName, album: albumName });
        const res = await fetch(`/api/discogs/release/resolve?${params.toString()}`);
        if (!res.ok) {
            const err = new Error(`album resolve failed (${res.status})`);
            err.code = res.status === 429 ? 'rate-limit' : 'fetch';
            throw err;
        }
        const data = await res.json();
        const match = data.match;
        if (this.database && !VIEWER) {
            await this.database.setResolveMap({
                key,
                artist: artistName,
                album: albumName,
                releaseId: match?.release_id || null,
                confidence: match?.confidence || 0,
                title: match?.title || '',
                year: match?.year || null,
                thumb: match?.thumb || '',
                resolvedAt: Date.now(),
            });
        }
        if (!match) return null;
        return {
            releaseId: match.release_id,
            confidence: match.confidence || 0,
            title: match.title || '',
            year: match.year || null,
            thumb: match.thumb || '',
        };
    }

    /** Diff the Discogs tracklist for (artist, album) against the tracks the user
     *  owns from that album.
     *
     *  `ownedTracks` should be the pre-filtered array of unified-track records
     *  for this album; AlbumPage does the filtering at state-compute time.
     *
     *  Returns { release, tracklist: [{position, title, type, artists, owned}…],
     *  totalCount, ownedCount } or throws a coded error ('no-match' | 'rate-limit' | 'fetch' | 'snapshot'). */
    async getGap(artistName, albumName, ownedTracks, { refresh = false } = {}) {
        const ck = this._cacheKey(artistName, albumName);
        if (!refresh && this._gapCache.has(ck)) return this._gapCache.get(ck);

        const resolved = await this.resolveAlbum(artistName, albumName);
        if (!resolved || !resolved.releaseId) {
            throw Object.assign(new Error(`No Discogs match for "${albumName}"`), { code: 'no-match' });
        }
        const res = await fetch(`/api/discogs/release/${resolved.releaseId}${refresh ? '?refresh=1' : ''}`);
        if (!res.ok) {
            const err = new Error(`fetch failed (${res.status})`);
            err.code = res.status === 429 ? 'rate-limit' : 'fetch';
            throw err;
        }
        const data = await res.json();
        const release = data.release || {};
        const rawTracklist = Array.isArray(release.tracklist) ? release.tracklist : [];

        // Build a normalised lookup from the owned tracks on this album. Keyed
        // on title (albums rarely collide by track title once artist+album
        // are already scoped).
        const ownedByNorm = new Map();
        for (const t of (ownedTracks || [])) {
            const norm = normaliseTitle(t.title);
            if (!norm) continue;
            if (!ownedByNorm.has(norm)) ownedByNorm.set(norm, t);
        }

        const tracklist = rawTracklist.map((t) => {
            const norm = normaliseTitle(t.title);
            const ownedMatch = norm ? ownedByNorm.get(norm) : null;
            return {
                position: t.position || '',
                type: t.type || 'track',
                title: t.title || '',
                duration: t.duration || '',
                artists: t.artists || '',
                owned: !!ownedMatch,
                ownedTrack: ownedMatch || null,
            };
        });

        const trackRows = tracklist.filter((t) => t.type === 'track' || !t.type);
        const ownedCount = trackRows.filter((t) => t.owned).length;
        const totalCount = trackRows.length;

        const gap = {
            release,
            tracklist,
            totalCount,
            ownedCount,
            resolved,
        };
        this._gapCache.set(ck, gap);
        return gap;
    }

    clearCacheFor(artistName, albumName) {
        this._gapCache.delete(this._cacheKey(artistName, albumName));
    }
}

export { resolveKey };
