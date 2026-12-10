// The Unified profile: Unified's own conventions, the profile that changes nothing.
// Comments is a plain comma list of tags, Genre reads `Genre: Subgenre` (or a Genre
// and a Subgenre column joined that way), keys are read into the short names, and the
// words Unified keeps mean what they say.
import { namedTargets, subgenreField, commentsFieldOf } from './field-names.js';
import { fieldsHash, TARGETS } from './profile.js';
import { DEFAULT_KEPT_WORDS } from './kept-words.js';

export const UNIFIED_ID = 'unified';
export const UNIFIED_NAME = 'Unified';
const DEFAULT_CSV = { delimiter: ',', encoding: 'utf-8', headerRow: 0 };

/** Targets in the order of TARGETS, every key present (null for none, [] for no tags). */
export const orderTargets = (targets) => Object.fromEntries(TARGETS.map((t) => [t, targets[t] ?? (t === 'tags' ? [] : null)]));

/**
 * unifiedProfile(source: { format, fields, csv?, playlistField? }, { keptWords, measures }) => profile
 * The Unified profile for this shape of file. Every one of `keptWords` (default `stash` and
 * `REPLACE ME`; the caller adds the install's own word) is Keep. With `measures`, an empty
 * subgenre column is not read.
 */
export function unifiedProfile(source, { keptWords = DEFAULT_KEPT_WORDS, measures = null } = {}) {
  const { targets, taken } = namedTargets(source, measures);
  const sub = subgenreField(source, taken, measures);
  if (targets.genre) {
    targets.genre = sub
      ? { from: targets.genre.from, read: 'two-fields', sub: [sub] }
      : { from: targets.genre.from, read: 'genre-subgenre', separator: ':' };
  }
  const comments = commentsFieldOf(source);
  targets.tags = comments && !taken.has(comments) ? [{ from: comments, read: 'list', separators: [','] }] : [];
  return {
    format: 1,
    id: UNIFIED_ID,
    name: UNIFIED_NAME,
    revision: 1,
    shape: { kind: source.format, fields: fieldsHash(source.fields) },
    csv: source.format === 'csv' ? { ...DEFAULT_CSV, ...(source.csv ?? {}) } : null,
    targets: orderTargets(targets),
    tagRules: { drop: [], rename: {}, reserved: Object.fromEntries(keptWords.map((w) => [w, 'keep'])) },
  };
}
