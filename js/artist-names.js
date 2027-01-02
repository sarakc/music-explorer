// One artist under several names (Sara, 2026-12-31): the Discogs real name and name variations of a library artist
// with a confirmed Discogs identity are that artist. An alias is another identity, unless it is one of those names.
// Pure, for the browser and the server.
import { entityKey } from './credits-graph.js';

/** The setting that keeps a name apart from an artist: [{ entityId, nameKey }], `nameKey` from `foldName`. */
export const NOT_SAME = 'artist_not_same';

/** A name as it is compared: Discogs' " (2)" and "*" gone, case and width folded, a hyphen a space. */
export const foldName = (name) => entityKey(String(name ?? '').replace(/\s+\(\d+\)$/, '').replace(/\*$/, '').replace(/[\u2010-\u2015-]+/g, ' '));

const isLibrary = (row) => row?.entityId && row.type === 'artist' && row.source !== 'discogs-relation';
const artistRef = (row) => (row.resolution === 'confirmed' ? (row.refs || []).find((r) => r?.type === 'artist' && r.id != null) : null);

/**
 * { owners: Map name → Set of library artists it is a real name or variation of, tagged: Map name → Set of library
 *   artists so tagged, aliases: Map Discogs ref → the library artist it is another entry of }.
 * An alias entry counts when its name is one of the artist's own, no other library artist has that name and no
 * library artist is confirmed to it.
 */
export function artistNames(identities, relationRows, notSame = []) {
    const owners = new Map(), tagged = new Map(), aliases = new Map(), confirmed = new Set(), mine = [];
    const add = (map, key, id) => { if (key) (map.get(key) || map.set(key, new Set()).get(key)).add(id); };
    const apart = new Set((Array.isArray(notSame) ? notSame : []).map((x) => `${x?.entityId}|${foldName(x?.nameKey)}`));
    const rows = new Map((relationRows || []).map((r) => [r?.ref, r]));
    for (const row of identities || []) {
        if (!isLibrary(row)) continue;
        add(tagged, foldName(row.name || row.entityId.replace(/^artist:~?/, '')), row.entityId);
        const ref = artistRef(row);
        if (!ref) continue;
        confirmed.add(`discogs:artist:${ref.id}`);
        const found = rows.get(`discogs:artist:${ref.id}`);
        if (!found) continue;
        mine.push([row.entityId, found]);
        for (const name of [found.realname, ...(found.relations?.namevariations || [])]) {
            const key = foldName(name);
            if (!apart.has(`${row.entityId}|${key}`)) add(owners, key, row.entityId);
        }
    }
    const only = (key, id) => owners.get(key)?.size === 1 && owners.get(key).has(id) && [...(tagged.get(key) || [])].every((x) => x === id);
    for (const [id, row] of mine) {
        for (const x of row.relations?.aliases || []) {
            const ref = `discogs:artist:${x?.id}`;
            if (x?.id != null && !confirmed.has(ref) && only(foldName(x.name), id)) aliases.set(ref, id);
        }
    }
    return { owners, tagged, aliases };
}
