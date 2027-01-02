// A library import against the rows already kept: which row each incoming row is,
// and what of it the import may change. Pure; the page's imports and the server's
// library import (server/lib/libraryImport.js) both plan through it.
//
//   Identity — an incoming row is matched to an existing record by, in order:
//     1. the same source id: `rekordbox_xml_id`, or `import_ref` from the same
//        `source`; else the same `local_path` (exact, then NFC and any case) — so
//        retags and relocations keep the id that gigs, favorites and staged tag
//        diffs point at;
//     2. the importer's metadata-hash id when nobody else owns it, or when
//        its owner has no path binding yet (legacy records);
//     3. otherwise the hash is owned by a *different file* with the same
//        tags: the row gets `<hash>_<pathHash>` and `alternateOf: <owner>`,
//        so an MP3 and its FLAC are linked, not collapsed into one row.
//
//   Merge — the source owns what it exports (tags, bpm, path, play counts…);
//   Unified owns everything else. A field is Unified's when the existing record
//   carries a `<field>_source` stamp the importer didn't write itself
//   (enrichment: discogs-release/discogs-auto/musicbrainz/…; cleanup;
//   manual-batch), or when the importer simply doesn't emit it
//   (discogs_*, musicbrainz_*, energy, alternateOf, …). Empty source values
//   never blank an existing value, so importing the same file twice is a no-op,
//   except for the fields a newer profile revision reads differently (`replacing`).
import { hashKey } from '../csv-importer.js';

const isEmptyValue = (v) => v == null || v === '' || v === 0 || (Array.isArray(v) && v.length === 0);

// Fields that share provenance: a manual `tags` edit rewrites `comments` too
// (tag-editor.js), so protecting one must protect the other.
const PROVENANCE_COMPANIONS = { tags: ['comments'] };

function ummOwnedFields(existing, incoming) {
    const owned = new Set();
    for (const [key, stamp] of Object.entries(existing)) {
        if (!key.endsWith('_source') || !stamp || stamp === incoming[key]) continue;
        const field = key.slice(0, -'_source'.length);
        for (const f of [field, ...(PROVENANCE_COMPANIONS[field] || [])]) {
            owned.add(f);
            owned.add(`${f}_source`);
        }
    }
    return owned;
}

/**
 * Pure merge of one imported row into its existing record (or a fresh copy when there is
 * none). Never changes `id`. A field in `replace` takes the incoming value even when it is
 * empty, unless Unified owns it.
 */
export function mergeImportedTrack(existing, incoming, replace = null) {
    if (!existing) return { ...incoming };
    const merged = { ...existing };
    const owned = ummOwnedFields(existing, incoming);
    for (const [field, value] of Object.entries(incoming)) {
        if (field === 'id' || owned.has(field)) continue;
        if (isEmptyValue(value) && !replace?.has(field)) continue;
        merged[field] = value;
    }
    return merged;
}

const trackPath = (t) => t?.local_path || t?.path || '';
// The same file named in another case or Unicode form (NFC/NFD).
const foldPath = (p) => p.normalize('NFC').toLowerCase();
// `import_ref` is the file's own id only within its kind of file.
const refKey = (t) => (t?.import_ref != null && t.import_ref !== '' ? `${t.source ?? ''}\0${t.import_ref}` : null);

// Lookup tables over the current library, kept current with `add()` so rows
// within one import batch see each other (two same-tagged files in one CSV).
export function buildImportIndex(tracks = []) {
    const byId = new Map();
    const byPath = new Map();
    const byPathLower = new Map();
    const bySourceId = new Map();
    const byImportRef = new Map();
    const index = {
        byId, byPath, byPathLower, bySourceId, byImportRef,
        add(track) {
            byId.set(track.id, track);
            const p = trackPath(track);
            if (p) { byPath.set(p, track); byPathLower.set(foldPath(p), track); }
            if (track.rekordbox_xml_id) bySourceId.set(String(track.rekordbox_xml_id), track);
            const ref = refKey(track);
            if (ref) byImportRef.set(ref, track);
        },
    };
    for (const t of tracks) index.add(t);
    return index;
}

// → { id, existing, alternateOf } for one incoming row. See rules above.
export function resolveImportIdentity(incoming, index) {
    const path = trackPath(incoming);
    const ref = refKey(incoming);
    const bound = (incoming.rekordbox_xml_id && index.bySourceId.get(String(incoming.rekordbox_xml_id)))
        || (ref && index.byImportRef?.get(ref))
        || (path && (index.byPath.get(path) || index.byPathLower.get(foldPath(path))))
        || null;
    if (bound) return { id: bound.id, existing: bound, alternateOf: bound.alternateOf ?? null };

    const owner = index.byId.get(incoming.id) || null;
    if (!owner || !path || !trackPath(owner)) {
        return { id: incoming.id, existing: owner, alternateOf: owner?.alternateOf ?? null };
    }

    const id = `${incoming.id}_${hashKey(path)}`;
    return { id, existing: index.byId.get(id) || null, alternateOf: owner.alternateOf || owner.id };
}

/**
 * Resolve + merge a whole import batch against the current library. Returns the records to
 * write, in input order. `replacing(existing, incoming)` names the fields of one existing row
 * that the import replaces even with an empty value (a newer profile revision's), or null.
 */
export function planImportUpsert(existingTracks, incomingTracks, { replacing = null } = {}) {
    const index = buildImportIndex(existingTracks);
    return incomingTracks.map((track) => {
        const { id, existing, alternateOf } = resolveImportIdentity(track, index);
        const bound = { ...track, id, alternateOf };
        // The cover-art sentinel names the record it belongs to.
        if (track.coverArt === `local:${track.id}`) bound.coverArt = `local:${id}`;
        const merged = mergeImportedTrack(existing, bound, existing && replacing ? replacing(existing, bound) : null);
        index.add(merged);
        return merged;
    });
}
