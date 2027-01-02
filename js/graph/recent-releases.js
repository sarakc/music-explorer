// Recent releases on Discover's map (Map settings, on to start: U2): what New Releases lists under This week and
// This month, in its own order, each beside the artist or label of yours it came from. A highlight only: the marks
// already on the map stay where they are and these find room round them. A release the map draws already takes the
// dot in place. Only a day or a month counts as recent: a release known by its year alone is left out. No DOM.
import { ATLAS } from './atlas-config.js';
import { hash01 } from './atlas-geometry.js';
import { placeAmong } from './outside.js';

const KEY = 'umm.atlasRecent';
const local = (storage) => (storage === undefined ? globalThis.localStorage : storage);
const RECENT_DAYS = 31, DAY = 86400000;

/** Are recent releases shown? This browser's choice. */
export function readRecent(storage) { try { return local(storage)?.getItem(KEY) !== '0'; } catch (_) { return true; } }
export function writeRecent(on, storage) {
    try { if (on) local(storage)?.removeItem(KEY); else local(storage)?.setItem(KEY, '0'); } catch (_) { /* a preference only */ }
    return Boolean(on);
}

/** Out within New Releases' This week and This month, by a date known to the day or the month. */
export function isRecent(release, now = Date.now()) {
    if (!release?.date) return false;
    const [y, m, d] = String(release.date).split('-').map(Number), today = new Date(now);
    if (!d || release.datePrecision === 'month') return y === today.getUTCFullYear() && m - 1 === today.getUTCMonth();
    const age = now - Date.UTC(y, m - 1, d);
    return age >= 0 && age < RECENT_DAYS * DAY;
}

/** Every key a release goes by: its own, and one per source. */
export const releaseKeys = (r) => [r?.id || r?.key, ...(r?.sources || []).map((s) => `release:${s.source}:${s.id}`), ...(r?.discogsReleaseId ? [`release:discogs:${r.discogsReleaseId}`] : [])].filter(Boolean);

/**
 * New Releases' answer as outside nodes: This week, then This month, not owned, from an artist or label
 * `drawn` on the map, `max` in all and `per` for one of them, so a busy label never fills it.
 */
export function recentNodes(data, { drawn = () => true, max = ATLAS.recentMax, per = ATLAS.recentPer } = {}) {
    const out = [], counts = new Map();
    for (const key of ['week', 'month']) for (const r of (data?.groups || []).find((g) => g.key === key)?.releases || []) {
        if (out.length >= max) return out;
        if (r.owned || r.ownership === 'owned' || !r.date) continue;
        const from = (r.entityIds || []).find(drawn);
        if (!from || (counts.get(from) || 0) >= per) continue;
        counts.set(from, (counts.get(from) || 0) + 1);
        out.push({
            id: r.key, type: 'release', name: r.title, title: r.title, artist: r.artist || '', label: r.label || '', year: r.year, date: r.date, datePrecision: r.datePrecision,
            ...(r.cover ? { cover: r.cover } : {}), ...(r.format ? { format: r.format } : {}), ...(r.discogsReleaseId ? { discogsReleaseId: r.discogsReleaseId } : {}),
            ...(r.ownership ? { ownership: r.ownership } : {}), sources: r.sources || [], source: from, near: [from], reasons: [], score: 0.5,
        });
    }
    return out;
}

/** Each beside what it came from (`at(id)` → { x, y, r }), clear of every wall ({ x, y, r }): only these move. → the nodes with px, py. */
export function placeRecent(nodes, at, walls, r) {
    const spots = [];
    for (const n of nodes) {
        const from = at(n.near[0]);
        if (!from) continue;
        const a = hash01(n.id) * Math.PI * 2, d = from.r + r * 2;
        spots.push({ ...n, x: from.x + Math.cos(a) * d, y: from.y + Math.sin(a) * d });
    }
    return placeAmong(spots, walls, r).map((p, i) => ({ ...spots[i], px: p.x, py: p.y }));
}
