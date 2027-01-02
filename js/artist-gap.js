// ArtistGap — diffs owned tracks against a Discogs artist's full release
// catalogue to surface releases the user is missing for an artist they collect.
//
// Mirrors the shape and flow of label-gap.js so the Artist-page "Also by"
// section and the Label-page "Also on" section read as siblings. Both ask
// library-ownership.js what is owned, so no list has a rule of its own.

import { entityId } from './credits-graph.js';
import { readIdentity, readReleases, summarise } from './discogs-catalogue.js';
import { cachedRelease } from './discogs-section.js';
import { notOwned } from './library-ownership.js';

// Reads the identity, profile and discography the server's Discogs queue has
// stored; missing pieces are requested from the queue (`queue.focus`) and
// awaited. Nothing here calls Discogs.
export default class ArtistGap {
    // `ownership`: releases → a state each (library-ownership.js), asked again at every look, since the library grows.
    constructor({ database, queue, ownership }) {
        this.database = database;
        this.queue = queue;
        this.ownership = ownership;
        this._catalogueCache = new Map(); // artistName -> { rows, canonicalName, artistId }
    }

    /** Collect owned-release titles for a given artist into a lookup. */
    ownedForArtist(tracks, artistName) {
        const needle = (artistName || '').trim().toLowerCase();
        const entry = { ownedCount: 0, ownedTitles: new Set() };
        if (!needle) return entry;
        for (const t of tracks) {
            if ((t.artist || '').trim().toLowerCase() !== needle) continue;
            entry.ownedCount++;
            const album = (t.album || '').trim();
            if (album) entry.ownedTitles.add(album);
        }
        return entry;
    }

    // → { artistName, discogsId, canonicalName, resolvedAt }; discogsId is null until the identity is confirmed.
    async resolveArtist(artistName) {
        if (!artistName) return null;
        const row = await readIdentity({ database: this.database, queue: this.queue, type: 'artist', name: artistName });
        return { artistName, ...summarise(row, artistName) };
    }

    async getGap(artistName, owned, { refresh = false } = {}) {
        const base = (!refresh && this._catalogueCache.get(artistName)) || await this._catalogue(artistName, { refresh });
        const missing = notOwned(base.rows, await this.ownership(base.rows.map((r) => r.release)));
        return { ...base, owned: owned?.ownedTitles ? [...owned.ownedTitles] : [], missing, totalCatalog: base.rows.length, ownedCount: base.rows.length - missing.length };
    }

    /** The stored discography, newest first, with nothing said about what is owned. */
    async _catalogue(artistName, { refresh }) {
        const resolved = await this.resolveArtist(artistName);
        if (!resolved || !resolved.discogsId) {
            throw Object.assign(new Error(`No Discogs match for "${artistName}"`), { code: 'no-match' });
        }
        const identity = await this.database.getEntityIdentity(entityId('artist', artistName));
        const catalogue = await readReleases({ database: this.database, queue: this.queue, type: 'artist', name: artistName, row: identity, refresh });
        const rows = catalogue.map((r) => ({
            id: r.id,
            title: r.title,
            artist: r.artist,
            year: r.year,
            // Discogs artist-releases returns `role`, `label`, `type`. Keep label so
            // users can scan for the labels the artist released on.
            role: r.role,
            label: Array.isArray(r.label) ? r.label.join(', ') : r.label,
            thumb: r.thumb,
            type: r.type,
            mainRelease: r.mainRelease,
            url: `https://www.discogs.com/${r.type === 'master' ? 'master' : 'release'}/${r.id}`,
            release: cachedRelease(r, { type: 'artist', name: artistName }),
        })).sort((a, b) => (b.year || 0) - (a.year || 0));
        const base = { rows, canonicalName: resolved.canonicalName || artistName, artistId: resolved.discogsId };
        this._catalogueCache.set(artistName, base);
        return base;
    }

    clearCacheFor(artistName) {
        this._catalogueCache.delete(artistName);
    }

}
