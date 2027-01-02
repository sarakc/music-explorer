import { ownershipStates, notOwned } from './library-ownership.js';

const firstOf = (s) => String(s || '').split(',')[0].trim();

/** The cached releases not in the library now, each once and no masters; one that may be yours says so (`ownership`). */
export async function unownedCachedReleases(app, releases, { states = ownershipStates } = {}) {
    const seen = new Set();
    const rows = releases.filter((r) => {
        if (!r.id || !r.title || r.type === 'master' || seen.has(String(r.id))) return false;
        seen.add(String(r.id));
        return true;
    });
    return notOwned(rows, await states(app, rows.map((r) => r.release || { title: r.title, artist: r.artist, label: firstOf(r.label), discogsReleaseId: String(r.id) })));
}

/** The discographies the artist and label pages read this session. */
export function cachedGapReleases(app) {
    const releases = [];
    for (const [name, gap] of app.labelGap?._catalogueCache || []) {
        for (const row of gap.rows || []) releases.push({ ...row, label: gap.canonicalName || name });
    }
    for (const [name, gap] of app.artistGap?._catalogueCache || []) {
        for (const row of gap.rows || []) releases.push({ ...row, artist: row.artist || gap.canonicalName || name });
    }
    return releases;
}
