// Which source field feeds a target by its name: the fixed names of Rekordbox and
// Music.app, and the CSV header names recognised without help (kept without case,
// spaces or punctuation). Shared by the proposal and the Unified profile.
import { SHAPE_AGREE, TEXT_MAX_OTHER } from './thresholds.js';

/** A field name without case, spaces or punctuation. */
export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Fixed names per format; the first present wins, the rest stay as fallbacks in `from`. */
export const FIXED_NAMES = {
  rekordbox: {
    title: ['Name'], artist: ['Artist'], album: ['Album'], label: ['Label'], genre: ['Genre'], year: ['Year'],
    bpm: ['AverageBpm', 'BPM'], key: ['Tonality'], added: ['DateAdded'], plays: ['PlayCount'],
    lastPlayed: ['DateLastPlayed', 'LastPlayed'], length: ['TotalTime'], path: ['Location'], sourceId: ['TrackID'],
  },
  'music-app': {
    title: ['Name'], artist: ['Artist'], album: ['Album'], label: ['Label'], genre: ['Genre'], year: ['Year'],
    bpm: ['BPM'], key: ['Tonality'], added: ['Date Added'], plays: ['Play Count'],
    lastPlayed: ['Play Date UTC'], length: ['Total Time'], path: ['Location'], sourceId: ['Persistent ID'],
  },
};
const FIXED_LENGTH = { rekordbox: 'seconds', 'music-app': 'ms' };

/** CSV header names per target, normalised. */
export const HEADER_NAMES = {
  title: ['trackname', 'name', 'title', 'tracktitle', 'song', 'songname', 'songtitle'],
  artist: ['artist', 'artistname', 'artistnames', 'artists', 'trackartist'],
  album: ['album', 'albumname', 'albumtitle', 'release', 'releasename'],
  label: ['label', 'labelname'],
  genre: ['genre', 'genres', 'maingenre'],
  year: ['year', 'releaseyear', 'releasedate'],
  bpm: ['bpm', 'tempo', 'averagebpm'],
  key: ['key', 'musicalkey', 'tonality', 'initialkey', 'camelot', 'camelotkey'],
  added: ['dateadded', 'added', 'addedat', 'addeddate', 'addedon'],
  plays: ['playcount', 'plays', 'timesplayed'],
  lastPlayed: ['lastplayed', 'datelastplayed', 'lastplayedat', 'playdate', 'playdateutc'],
  length: ['duration', 'length', 'time', 'totaltime', 'durationms', 'lengthms'],
  path: ['location', 'file', 'filepath', 'path', 'fullpath', 'filelocation'],
  sourceId: ['id', 'trackid', 'persistentid', 'uid', 'trackuid'],
};
/** Columns that read as a tag source by name. */
export const TAG_COLUMN_NAMES = ['tags', 'tag', 'mytags', 'keywords', 'hashtags'];
/** A filled column of one of these names makes Genre `two-fields`. */
export const SUBGENRE_NAMES = ['subgenre', 'style', 'styles'];
/** Label from one of these when no field is named for it. */
export const LABEL_FALLBACK_NAMES = ['publisher', 'recordlabel'];
/** The file's Comments field. */
export const COMMENTS_NAMES = ['comments', 'comment'];
/** Fields that describe the file or name people, never tags. */
export const NOT_TAG_NAMES = [
  'kind', 'colour', 'color', 'composer', 'remixer', 'mix', 'albumartist', 'sortname', 'sortartist', 'sortalbum',
  'sortalbumartist', 'sortcomposer', 'filetype', 'format', 'encoder', 'bitrate', 'samplerate', 'size', 'rating',
  'tracktype', 'discnumber', 'tracknumber', 'disccount', 'trackcount', 'artworkcount', 'work', 'movementname',
  'conductor', 'lyricist', 'publisher', 'recordlabel', 'isrc', 'url', 'website',
];

/** Does a column's measure agree with the target's shape? An empty column has nothing against it. */
export function shapeAgrees(target, m) {
  if (!m || !m.filled) return true;
  const s = m.shares;
  switch (target) {
    case 'year': return s.year + s.date >= SHAPE_AGREE;
    case 'bpm': return s.number >= SHAPE_AGREE;
    case 'key': return s.key >= SHAPE_AGREE;
    case 'added': case 'lastPlayed': return s.date >= SHAPE_AGREE;
    case 'plays': return s.integer >= SHAPE_AGREE;
    case 'length': return s.number + s.clock >= SHAPE_AGREE;
    case 'path': return s.path >= SHAPE_AGREE;
    case 'sourceId': return m.distinct === m.filled;
    default: return s.number < TEXT_MAX_OTHER;
  }
}

function lengthReading(field, m) {
  const n = norm(field);
  if (n.endsWith('ms')) return 'ms';
  return m && m.filled && m.shares.clock >= SHAPE_AGREE ? 'm:ss' : 'seconds';
}

/**
 * namedTargets(source: { format, fields }, measures?) => { targets, marks, taken }
 * Targets fed by name alone (no genre reading, no tags). Fixed names are sure. A CSV
 * column is sure when its shape agrees and a guess when not; two columns for one target
 * give the fuller, as a guess. Without measures the first column is taken.
 */
export function namedTargets(source, measures = null) {
  const targets = {}, marks = {}, taken = new Set();
  const present = new Set(source.fields);
  const fixed = FIXED_NAMES[source.format];
  for (const t of Object.keys(HEADER_NAMES)) {
    let from = [], mark = 'none', field = null;
    if (fixed) {
      from = fixed[t].filter((f) => present.has(f));
      if (from.length) mark = 'sure';
      field = from[0];
    } else {
      const cols = source.fields.filter((f) => !taken.has(f) && HEADER_NAMES[t].includes(norm(f)) && f !== source.playlistField);
      if (cols.length) {
        const fill = (f) => measures?.fields?.[f]?.filled ?? 0;
        field = cols.length === 1 || !measures ? cols[0] : cols.reduce((a, b) => (fill(b) > fill(a) ? b : a));
        from = [field];
        mark = cols.length > 1 ? 'guess' : shapeAgrees(t, measures?.fields?.[field]) ? 'sure' : 'guess';
      }
    }
    if (!from.length) { targets[t] = null; marks[t] = 'none'; continue; }
    from.forEach((f) => taken.add(f));
    const target = { from };
    if (t === 'added' || t === 'lastPlayed') target.read = 'auto';
    if (t === 'length') target.read = fixed ? FIXED_LENGTH[source.format] : lengthReading(field, measures?.fields?.[field]);
    targets[t] = target;
    marks[t] = mark;
  }
  return { targets, marks, taken };
}

/** A filled subgenre column not yet taken, or null. */
export const subgenreField = (source, taken, measures = null) => source.fields.find((f) => !taken.has(f)
  && SUBGENRE_NAMES.includes(norm(f)) && (!measures || measures.fields[f]?.filled > 0)) ?? null;

/** The file's Comments field, or null. */
export const commentsFieldOf = (source) => source.fields.find((f) => COMMENTS_NAMES.includes(norm(f))) ?? null;
