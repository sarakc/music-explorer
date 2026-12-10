// Which album a track is on. Pure but for the page's one registry (setAlbumTracks).
//
// An album is its artist and its title, except that tracks of one title whose files share
// a folder are one album whatever their artists (a compilation, or an album with "feat."
// tracks). Such an album is named after its host: the folder's parent when it names one of
// its credited artists (Music.app filed albums under their album artist), else an artist
// credited on more than half its tracks, else none: a compilation, "Various Artists", which
// albumArtistId hangs off no artist. Ids keep the `album:~<name>|<title>` shape. The rule
// only joins: an album that is one album by artist and title stays whole, and same-titled
// albums in different folders stay apart. Spec: docs/guide/similarity.md.
import { entityId, entityKey } from './credits-graph.js';
import { splitArtist, hasSeparator } from './artist-credits.js';

const trim = (v) => String(v ?? '').trim();
const folderOf = (t) => {
    const p = trim(t?.local_path || t?.localPath);
    const at = p.lastIndexOf('/');
    return at > 0 ? p.slice(0, at) : '';
};
const lastPart = (path) => path.slice(path.lastIndexOf('/') + 1);
const parentOf = (folder) => { const at = folder.lastIndexOf('/'); return at > 0 ? lastPart(folder.slice(0, at)) : ''; };
const commonest = (counts) => [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))[0]?.[0] ?? '';
const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);

/** What a compilation is named after: no artist (albumArtistId reads it as none). */
export const COMPILATION = 'Various Artists';

/**
 * Track id → the name its album is named after (its host, or "Various Artists"), for the
 * tracks of joined albums only (a track on an album of one artist is left out: its own
 * artist names its album).
 */
export function albumOwners(tracks) {
    const parent = new Map();
    const find = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); parent.set(x, r); return r; };
    const node = (x) => { if (!parent.has(x)) parent.set(x, x); return x; };
    const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb < ra ? ra : rb, rb < ra ? rb : ra); };
    const keyOf = new Map(), byFolder = new Map();
    for (const t of tracks || []) {
        if (t?.id == null) continue;
        const artist = entityKey(t.artist), title = entityKey(t.album);
        if (!artist || !title) continue;
        const key = node(`${artist}|${title}`);
        keyOf.set(String(t.id), key);
        const folder = folderOf(t);
        if (!folder) continue;
        const spot = `${folder}\u0000${title}`;
        if (byFolder.has(spot)) join(byFolder.get(spot), key); else byFolder.set(spot, key);
    }
    // Credits read as the engine reads them: a whole credit with no separator is an artist.
    const known = new Set();
    for (const t of tracks || []) { const a = trim(t?.artist); if (a && !hasSeparator(a)) known.add(entityKey(a)); }
    const isKnown = (part) => known.has(entityKey(part));
    // Per joined album (a group with 2+ track artists): its credited artists by tracks, their
    // first spellings, and its folders and their parents.
    const artistsOf = new Map();
    for (const [, key] of keyOf) { const root = find(key); (artistsOf.get(root) || artistsOf.set(root, new Set()).get(root)).add(key); }
    const groups = new Map();
    for (const t of tracks || []) {
        const key = keyOf.get(String(t?.id));
        if (!key || artistsOf.get(find(key)).size < 2) continue;
        const root = find(key);
        const g = groups.get(root) || groups.set(root, { names: new Map(), spell: new Map(), parents: new Map(), folders: new Map(), n: 0, title: entityKey(t.album) }).get(root);
        g.n++;
        const credited = new Set();
        for (const name of splitArtist(t.artist, isKnown)) {
            const k = entityKey(name);
            if (k && !g.spell.has(k)) g.spell.set(k, name);
            if (k) credited.add(k);
        }
        for (const k of credited) bump(g.names, k);
        const folder = folderOf(t);
        if (folder) { bump(g.folders, folder); bump(g.parents, parentOf(folder)); }
    }
    const ownerOf = new Map(), compilations = [];
    for (const [root, g] of groups) {
        const parent = entityKey(commonest(g.parents));
        const [top, n] = [...g.names].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0] || ['', 0];
        const host = parent && g.names.has(parent) ? parent : n * 2 > g.n ? top : null;
        if (host) ownerOf.set(root, g.spell.get(host));
        else compilations.push({ root, g, folder: commonest(g.folders) });
    }
    // Compilations of one title stay apart: Music.app's own Compilations folder first, then by folder.
    const inCompilations = (c) => entityKey(parentOf(c.folder)) === 'compilations';
    compilations.sort((a, b) => Number(inCompilations(b)) - Number(inCompilations(a)) || (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
    const taken = new Set();
    for (const c of compilations) {
        const free = (name) => !taken.has(`${entityKey(name)}|${c.g.title}`);
        let name = COMPILATION;
        if (!free(name) && parentOf(c.folder)) name = `${COMPILATION} (${parentOf(c.folder)})`;
        for (let i = 2; !free(name); i++) name = `${COMPILATION} (${i})`;
        taken.add(`${entityKey(name)}|${c.g.title}`);
        ownerOf.set(c.root, name);
    }
    const out = new Map();
    for (const [id, key] of keyOf) {
        const owner = ownerOf.get(find(key));
        if (owner) out.set(id, owner);
    }
    return out;
}

let current = new Map();
/** The page's library: every album id the page makes reads it. */
export function setAlbumTracks(tracks) { current = albumOwners(tracks); }

/** The artist a track's album is named after: its joined album's, else its own. */
export const albumArtistOf = (t, owners = current) => owners.get(String(t?.id)) ?? trim(t?.artist);

/** A track's album id, or null without an artist or album. */
export function albumIdOf(t, owners = current) {
    const artist = albumArtistOf(t, owners), album = trim(t?.album);
    return artist && album ? entityId('album', `${artist}|${album}`) : null;
}
