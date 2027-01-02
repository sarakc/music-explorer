// LabelGap — diffs the user's owned catalogue against Discogs label listings
// to surface releases they're missing on labels they already collect.

import { entityId } from './credits-graph.js';
import { readIdentity, readReleases, summarise } from './discogs-catalogue.js';
import { cachedRelease } from './discogs-section.js';
import { notOwned } from './library-ownership.js';
import { normaliseTitle } from './title-key.js';

export default class LabelGap {
    // Reads what the server's Discogs queue has stored (`queue.focus` asks for
    // what is missing); nothing here calls Discogs.
    // `ownership`: releases → a state each (library-ownership.js), asked again at every look, since the library grows.
    constructor({ database, queue, ownership }) {
        this.database = database;
        this.queue = queue;
        this.ownership = ownership;
        this._catalogueCache = new Map(); // labelName -> { rows, canonicalName, labelId }
    }

    topLabels(tracks, minOwned = 3) {
        const buckets = new Map();
        for (const t of tracks) {
            const label = (t.label || '').trim();
            if (!label) continue;
            const key = label.toLowerCase();
            let entry = buckets.get(key);
            if (!entry) {
                entry = { label, ownedCount: 0, ownedTitles: new Set(), ownedNormalised: new Set() };
                buckets.set(key, entry);
            }
            entry.ownedCount++;
            const album = (t.album || '').trim();
            if (album) entry.ownedTitles.add(album);
            const norm = normaliseTitle(album || t.title);
            if (norm) entry.ownedNormalised.add(norm);
        }
        return [...buckets.values()]
            .filter((b) => b.ownedCount >= minOwned)
            .sort((a, b) => b.ownedCount - a.ownedCount);
    }

    // → { labelName, discogsId, canonicalName, resolvedAt }; discogsId is null until the identity is confirmed.
    async resolveLabel(labelName) {
        if (!labelName) return null;
        const row = await readIdentity({ database: this.database, queue: this.queue, type: 'label', name: labelName });
        return { labelName, ...summarise(row, labelName) };
    }

    async getGap(labelName, owned, { refresh = false } = {}) {
        const base = (!refresh && this._catalogueCache.get(labelName)) || await this._catalogue(labelName, { refresh });
        const missing = notOwned(base.rows, await this.ownership(base.rows.map((r) => r.release)));
        return { ...base, owned: owned?.ownedTitles ? [...owned.ownedTitles] : [], missing, totalCatalog: base.rows.length, ownedCount: base.rows.length - missing.length };
    }

    /** The stored discography, newest first, with nothing said about what is owned. */
    async _catalogue(labelName, { refresh }) {
        const resolved = await this.resolveLabel(labelName);
        if (!resolved || !resolved.discogsId) {
            throw Object.assign(new Error(`No Discogs match for "${labelName}"`), { code: 'no-match' });
        }
        const identity = await this.database.getEntityIdentity(entityId('label', labelName));
        const catalogue = await readReleases({ database: this.database, queue: this.queue, type: 'label', name: labelName, row: identity, refresh });
        const rows = catalogue.map((r) => ({
            id: r.id,
            title: r.title,
            year: r.year,
            artist: r.artist,
            thumb: r.thumb,
            catno: r.catno,
            url: `https://www.discogs.com/release/${r.id}`,
            release: cachedRelease(r, { type: 'label', name: labelName }),
        })).sort((a, b) => (b.year || 0) - (a.year || 0));
        const base = { rows, canonicalName: resolved.canonicalName || labelName, labelId: resolved.discogsId };
        this._catalogueCache.set(labelName, base);
        return base;
    }

    clearCacheFor(labelName) {
        this._catalogueCache.delete(labelName);
    }
}

export { normaliseTitle };
