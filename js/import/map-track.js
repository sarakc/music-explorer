// The row maker: one source record under a profile into a row in Unified's form
// (docs/CONVENTIONS.md). Pure and total: the same record and profile give the same
// row, and no record text makes it throw.
import { hashKey } from '../csv-importer.js';
import { checkProfile } from './profile.js';
import { keyName } from './keys.js';
import { readYear, readBpm, readCount, readLength, readDate, readPath, isBlank } from './read-values.js';
import { tagParts, passesGuard, splitList } from './read-tags.js';
import { readGenre } from './read-genre.js';
import { DEFAULT_KEPT_WORDS, keptWordOf, reservedChoice, renamedWord } from './kept-words.js';
import { norm, COMMENTS_NAMES } from './field-names.js';

const SOURCE_OF_KIND = { rekordbox: 'rekordbox', 'music-app': 'music-app', csv: 'csv' };

// A profile is validated before use; its JSON text is remembered so a changed profile is checked again.
const checked = new WeakMap();
function usable(profile) {
  const text = JSON.stringify(profile);
  if (checked.get(profile) !== text) { checkProfile(profile); checked.set(profile, text); }
  return profile;
}

const asText = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

/** The file's Comments field among a record's fields, matched by name. */
const commentsField = (values) => Object.keys(values).find((k) => COMMENTS_NAMES.includes(norm(k))) ?? null;

/** Trimmed, de-duplicated without case, first spelling kept. */
function unique(parts) {
  const seen = new Set(), out = [];
  for (const p of parts) { const k = p.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(p); } }
  return out;
}

function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * mapTrack(record: { ref, values }, profile, { keptWords, origins }) => { row | null, notes, origins? }
 * `row` is null when the record has no title or no artist. With `origins`, a Map from each
 * tag (without case) to the source parts (without case) it came from. Each note is
 * `{ target, kind, value? }`; kinds: unread, left-out, dropped, renamed, kept, kept-renamed,
 * undecided, to-tags, no-title, no-artist.
 */
export function mapTrack(record, profile, { keptWords = DEFAULT_KEPT_WORDS, origins: withOrigins = false } = {}) {
  const { targets, tagRules, shape } = usable(profile);
  const values = record && typeof record.values === 'object' && record.values ? record.values : {};
  const notes = [];
  const note = (target, kind, value) => notes.push(value === undefined ? { target, kind } : { target, kind, value });
  const raw = (field) => asText(values[field]);
  const pick = (t) => {
    for (const f of t?.from ?? []) { const v = raw(f); if (!isBlank(v)) return v; }
    return '';
  };
  const textOf = (name) => pick(targets[name]).trim();
  const scalar = (name, read) => {
    const written = pick(targets[name]);
    if (isBlank(written)) return null;
    const v = read(written);
    if (v == null) note(name, 'unread', written.trim());
    return v;
  };

  const title = textOf('title'), artist = textOf('artist'), album = textOf('album');
  if (!title) note('title', 'no-title');
  if (!artist) note('artist', 'no-artist');

  // Genre, and a list reading's other values.
  let genre = '', genreWritten = '', genreRest = [];
  const g = targets.genre;
  if (g) {
    genreWritten = pick(g).trim();
    const r = readGenre(genreWritten, g, g.read === 'two-fields' ? pick({ from: g.sub }) : '');
    genre = r.genre;
    if (r.rest.length) {
      if ((g.rest ?? 'tags') === 'tags') { genreRest = r.rest; for (const v of r.rest) note('genre', 'to-tags', v); } else for (const v of r.rest) note('genre', 'dropped', v);
    }
  }

  // Tags: every source's parts, then the guard, the profile's drops and renames, the kept words.
  const parts = [];
  for (const src of targets.tags ?? []) parts.push(...tagParts(raw(src.from), src));
  parts.push(...genreRest);
  const drop = new Set((tagRules.drop ?? []).map((t) => t.toLowerCase()));
  const keep = new Set((tagRules.keep ?? []).map((t) => t.toLowerCase()));
  const rename = new Map(Object.entries(tagRules.rename ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const tags = [];
  const origins = withOrigins ? new Map() : null;
  for (const part of parts) {
    if (!passesGuard(part) && !keep.has(part.toLowerCase())) { note('tags', 'left-out', part); continue; }
    if (drop.has(part.toLowerCase())) { note('tags', 'dropped', part); continue; }
    let tag = part;
    if (rename.has(tag.toLowerCase())) { tag = rename.get(tag.toLowerCase()).trim(); note('tags', 'renamed', part); }
    const word = keptWordOf(tag, keptWords);
    if (word) {
      const choice = reservedChoice(tagRules.reserved, word);
      if (choice === 'keep') note('tags', 'kept', tag);
      else { note('tags', choice ? 'kept-renamed' : 'undecided', tag); tag = renamedWord(tag); }
    }
    if (!tag) continue;
    tags.push(tag);
    if (origins) {
      const k = tag.toLowerCase();
      if (!origins.has(k)) origins.set(k, new Set());
      origins.get(k).add(part.toLowerCase());
    }
  }
  const tagList = unique(tags);

  // Comments: as written when the tags are that field read as a plain comma list.
  const cField = commentsField(values);
  const cWritten = cField ? raw(cField) : '';
  const sources = targets.tags ?? [];
  const plain = sources.length === 1 && sources[0].from === cField && sources[0].read === 'list'
    && sources[0].separators.length === 1 && sources[0].separators[0] === ',' && !genreRest.length
    && sameList(unique(splitList(cWritten, [','])), tagList);
  const comments = plain ? cWritten : tagList.join(', ');

  const keyWritten = pick(targets.key).trim();
  const tonality = keyName(keyWritten);
  if (keyWritten && !tonality) note('key', 'unread', keyWritten);
  const addedWritten = pick(targets.added).trim();
  const dateAdded = addedWritten ? readDate(addedWritten, targets.added.read ?? 'auto') ?? '' : '';
  if (addedWritten && !dateAdded) note('added', 'unread', addedWritten);
  const lastPlayed = scalar('lastPlayed', (s) => readDate(s, targets.lastPlayed?.read ?? 'auto')) ?? '';
  const localPath = scalar('path', readPath) ?? '';
  const sourceId = textOf('sourceId') || null;

  const asWritten = {};
  if (comments !== cWritten && !(comments === '' && isBlank(cWritten))) asWritten.comments = cWritten;
  // Two fields joined as `Genre: Subgenre` lose nothing, so they are not recorded.
  if (genre !== genreWritten && g?.read !== 'two-fields') asWritten.genre = genreWritten;
  if (tonality !== keyWritten) asWritten.tonality = keyWritten;
  if (dateAdded !== addedWritten) asWritten.date_added = addedWritten;

  const more = origins ? { origins } : {};
  if (!title || !artist) return { row: null, notes, ...more };
  const id = `rb_${hashKey(`${artist}|${title}|${album}`)}`;
  const kind = SOURCE_OF_KIND[shape.kind];
  const row = {
    id,
    recordingKey: id,
    title,
    artist,
    album,
    genre,
    year: scalar('year', readYear),
    duration: scalar('length', (s) => readLength(s, targets.length?.read ?? 'seconds')),
    platform: 'local',
    source: kind,
    availability: localPath ? 'local' : 'unknown',
    label: textOf('label'),
    bpm: scalar('bpm', readBpm),
    tonality,
    comments,
    tags: tagList,
    local_path: localPath,
    date_added: dateAdded,
    play_count: scalar('plays', readCount),
    last_played: lastPlayed,
    coverArt: localPath ? `local:${id}` : null,
    coverArt_source: localPath ? 'local' : null,
    rekordbox_xml_id: kind === 'rekordbox' ? sourceId : null,
    import_ref: kind === 'rekordbox' ? null : sourceId,
    import: { profile: profile.id, revision: profile.revision, ...(Object.keys(asWritten).length ? { asWritten } : {}) },
  };
  return { row, notes, ...more };
}
