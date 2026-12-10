// mapTrack over a whole read source: the rows, the playlist tree and a report of
// what was read, skipped and left out. A library with no usable track is a failure.
import { mapTrack } from './map-track.js';
import { checkProfile } from './profile.js';
import { ImportError } from './import-error.js';

const FILLED = { title: 'title', artist: 'artist', album: 'album', label: 'label', genre: 'genre', tags: 'tags', year: 'year', bpm: 'bpm', key: 'tonality', added: 'date_added', plays: 'play_count', lastPlayed: 'last_played', length: 'duration', path: 'local_path' };
const filled = (v) => (Array.isArray(v) ? v.length > 0 : v != null && v !== '');

/**
 * mapLibrary(source: { records, playlists }, profile, { keptWords }) =>
 *   { rows, refs, playlists, report: { tracks, rows, skipped: { noTitle, noArtist }, notes, filled, leftOut } }
 * `refs[i]` is the source record of `rows[i]`; playlist members are refs. `notes` counts
 * notes by `target:kind`; `filled` counts rows per target; `leftOut` lists the parts the
 * tag guard removed with their counts, most first. Throws ImportError 'no-tracks' when no
 * record has a title and an artist.
 */
export function mapLibrary(source, profile, opts = {}) {
  checkProfile(profile);
  const records = Array.isArray(source?.records) ? source.records : [];
  const rows = [], refs = [];
  const report = { tracks: records.length, rows: 0, skipped: { noTitle: 0, noArtist: 0 }, notes: {}, filled: {}, leftOut: [] };
  const leftOut = new Map();
  for (const record of records) {
    const { row, notes } = mapTrack(record, profile, opts);
    for (const n of notes) {
      const k = `${n.target}:${n.kind}`;
      report.notes[k] = (report.notes[k] ?? 0) + 1;
      if (n.kind === 'left-out') leftOut.set(n.value, (leftOut.get(n.value) ?? 0) + 1);
    }
    if (!row) {
      if (notes.some((n) => n.kind === 'no-title')) report.skipped.noTitle++;
      else report.skipped.noArtist++;
      continue;
    }
    rows.push(row); refs.push(record.ref);
    for (const [target, field] of Object.entries(FILLED)) if (filled(row[field])) report.filled[target] = (report.filled[target] ?? 0) + 1;
  }
  report.rows = rows.length;
  report.leftOut = [...leftOut].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  if (!rows.length) throw new ImportError('no-tracks', undefined, { details: report });
  return { rows, refs, playlists: source.playlists ?? [], report };
}
