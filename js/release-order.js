// Release order, the Tracks table's own: the newest release first, each release's tracks as its
// tracklist has them. The library stores no track number, but most files are named by one
// ("08 Rocket", "1-05 …", "Artist - Album - 02 Title"), so the number is read from there. Pure.
import { albumIdOf } from './album-identity.js';

const trim = (v) => String(v ?? '').trim();
const fileName = (t) => trim(t?.local_path || t?.localPath || t?.path || t?.file).split('/').pop().replace(/\.[a-z0-9]{2,4}$/i, '');
/** Is the number the file is named by the title's own ("7 Rings", "808 State")? Not when it is padded ("07 …") or comes before the title ("16 16 rimes"). */
const inTitle = (n, name, title) => n[0] !== '0' && title.startsWith(`${n} `) && !/^\s*-/.test(title.slice(n.length)) && !name.includes(`${n} ${n} `);

/**
 * Where a track sits on its release, as one number that sorts (disc or side × 1000 + track), or
 * null when nothing says. A published row carries its own (`position`); it has no file name.
 */
export function trackPosition(t) {
    if (Number.isFinite(t?.position)) return t.position;
    const name = fileName(t), title = trim(t?.title);
    let m = /^(\d{1,2})-(\d{1,3})(?=[\s._-])/.exec(name);
    if (m) return Number(m[1]) * 1000 + Number(m[2]);
    m = /^([A-H])(\d{1,2})(?=[\s._-])/.exec(name);
    if (m) return (m[1].charCodeAt(0) - 64) * 1000 + Number(m[2]);
    m = /^(\d{1,3})(?=[\s._-])/.exec(name) || / - (\d{2})(?= \S)/.exec(name);
    if (m && !inTitle(m[1], name, title)) return 1000 + Number(m[1]);
    // A Discogs release's tracks, imported one by one, are numbered in their ids.
    m = /^discogs_.+_track_(\d+)(?:\.(\d+))?/.exec(trim(t?.id));
    return m ? 1000 + Number(m[1]) + (Number(m[2]) || 0) / 100 : null;
}

const words = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const yearOf = (t) => { const y = Number(t?.year); return y > 1000 && y < 10000 ? y : 0; };

/**
 * A copy of `tracks` in release order. A release is as new as its newest track's year; those with
 * no year go last. Within a year releases go by artist, then name, and a track on no release
 * stands as its own. On a release, tracks nothing numbers follow the numbered ones, by title.
 */
export function releaseOrder(tracks) {
    const releases = new Map(), rows = [];
    for (const t of tracks || []) {
        const id = albumIdOf(t) || `track:${t?.id}`;
        let r = releases.get(id);
        if (!r) releases.set(id, r = { id, year: 0, artist: trim(t?.artist), name: trim(t?.album) || trim(t?.title) });
        r.year = Math.max(r.year, yearOf(t));
        rows.push({ t, r, at: trackPosition(t) ?? Infinity });
    }
    // Releases are ranked once, so the rows compare numbers.
    [...releases.values()]
        .sort((a, b) => b.year - a.year || words.compare(a.artist, b.artist) || words.compare(a.name, b.name) || (a.id < b.id ? -1 : 1))
        .forEach((r, i) => { r.rank = i; });
    return rows
        .sort((a, b) => a.r.rank - b.r.rank || (a.at === b.at ? 0 : a.at - b.at) || words.compare(trim(a.t?.title), trim(b.t?.title)))
        .map((row) => row.t);
}
