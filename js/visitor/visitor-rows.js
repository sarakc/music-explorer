// A read library file under a profile into the engine's stores: the import reader's
// rows (mapLibrary) trimmed to the fields a visitor's map serves, with ids from the
// file's own refs (`rb-<TrackID>`, `am-<Track ID>`, `csv-<line>`), so a change in how
// a field is read never changes a track's id. Playlist members follow the refs.
import { mapLibrary } from '../import/map-library.js';
import { emptyStores, finishStores, playlistNode } from './stores.js';

/** The row fields a visitor's track keeps: the viewer's public track fields, and plays. */
export const VISITOR_FIELDS = Object.freeze(['title', 'artist', 'album', 'label', 'genre', 'year', 'bpm', 'tonality', 'tags', 'play_count', 'duration', 'date_added']);

const PREFIX = { rekordbox: 'rb', 'music-app': 'am', csv: 'csv' };

/** A track's id from its record's ref (`#n`, a record with no usable id of its own, becomes `row-n`). */
export function visitorTrackId(format, ref) {
  const r = String(ref ?? '');
  return `${PREFIX[format] ?? 'v'}-${r.startsWith('#') ? `row-${r.slice(1)}` : r}`;
}

/** A playlist node's id from the reader's (`n3` → `rb-node-3`, `pl-X` → `am-pl-X`, `p2` → `csv-pl-2`). */
export function visitorNodeId(format, id) {
  const s = String(id ?? '');
  if (format === 'rekordbox') return `rb-node-${s.replace(/^n/, '')}`;
  if (format === 'csv') return `csv-pl-${s.replace(/^p/, '')}`;
  return `${PREFIX[format] ?? 'v'}-${s}`;
}

/** One mapped row as a visitor's track. */
export function visitorTrack(row, id) {
  const out = { id };
  for (const f of VISITOR_FIELDS) out[f] = row[f] ?? null;
  out.source = 'visitor';
  return out;
}

/**
 * visitorStores(source, profile, { keptWords }) => { stores, skipped, report }
 * Throws ImportError 'no-tracks' when no record has a title and an artist.
 */
export function visitorStores(source, profile, opts = {}) {
  const { rows, refs, report } = mapLibrary(source, profile, opts);
  const stores = emptyStores();
  const idOf = new Map();
  rows.forEach((row, i) => {
    const id = visitorTrackId(source.format, refs[i]);
    idOf.set(refs[i], id);
    stores.tracks.push(visitorTrack(row, id));
  });
  for (const p of source.playlists ?? []) {
    const node = playlistNode(visitorNodeId(source.format, p.id), p.name, p.kind, p.parent != null ? visitorNodeId(source.format, p.parent) : null);
    for (const ref of p.members ?? []) if (idOf.has(ref)) node.members.push({ trackId: idOf.get(ref) });
    stores.rbNodes.push(node);
  }
  return { stores: finishStores(stores), skipped: report.skipped.noTitle + report.skipped.noArtist, report };
}
