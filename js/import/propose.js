// The proposal: from the measures of a read file, a profile and how sure each
// target is (sure, guess, none). Steps in order, each leaving out fields already
// taken: fixed names, CSV headers, genre, tags, label, numeric dates, kept words.
import { measureSource, fieldValues } from './measure.js';
import { namedTargets, subgenreField, norm, NOT_TAG_NAMES, LABEL_FALLBACK_NAMES, TAG_COLUMN_NAMES } from './field-names.js';
import { tagListStats, classifyTagList, outsideMyTags } from './read-tags.js';
import { numericDateParts } from './read-values.js';
import { fieldsHash } from './profile.js';
import { mapTrack } from './map-track.js';
import { DEFAULT_KEPT_WORDS, keptWordOf } from './kept-words.js';
import { unifiedProfile, orderTargets, UNIFIED_ID } from './unified-profile.js';
import {
  TAG_SEPARATORS, MY_TAGS_SHARE, HASHTAG_SHARE, GENRE_SEPARATORS, GENRE_SUB_SHARE, GENRE_LEFT_MAX, GENRE_LEFT_COVER,
  GENRE_LIST_SHARE, GENRE_LIST_SEPARATORS, NOT_READ_MIN,
} from './thresholds.js';

const FORMAT_NAME = { rekordbox: 'Rekordbox', 'music-app': 'Music.app', csv: 'CSV' };
const DEFAULT_CSV = { delimiter: ',', encoding: 'utf-8', headerRow: 0 };

/** Step 3: the genre reading for one field's values, with its mark. */
export function proposeGenre(values) {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (!filled.length) return { read: 'flat', mark: 'sure' };
  for (const sep of GENRE_SEPARATORS) {
    const holding = filled.filter((v) => v.includes(sep));
    if (holding.length / filled.length < GENRE_SUB_SHARE) continue;
    const lefts = new Map(), rights = new Set();
    for (const v of holding) {
      const at = v.indexOf(sep), l = v.slice(0, at).trim().toLowerCase();
      lefts.set(l, (lefts.get(l) ?? 0) + 1);
      rights.add(v.slice(at + sep.length).trim().toLowerCase());
    }
    const top = [...lefts.values()].sort((a, b) => b - a).slice(0, GENRE_LEFT_MAX).reduce((a, b) => a + b, 0);
    if (top / holding.length >= GENRE_LEFT_COVER && rights.size > lefts.size) return { read: 'genre-subgenre', separator: sep, mark: 'sure' };
  }
  let best = null;
  for (const sep of GENRE_LIST_SEPARATORS) {
    const share = filled.filter((v) => v.includes(sep)).length / filled.length;
    if (share >= GENRE_LIST_SHARE && (!best || share > best.share)) best = { sep, share };
  }
  if (best) return { read: 'list', separator: best.sep, rest: 'tags', mark: 'guess' };
  return { read: 'flat', mark: 'sure' };
}

/** The best separators for a tag list over `values`, and the mark: highest reuse among those that pass, `,` on a tie, a second only when it raises reuse. */
export function proposeSeparators(values, read = 'list') {
  let best = null;
  for (const sep of TAG_SEPARATORS) {
    const stats = tagListStats(values, [sep], read);
    if (classifyTagList(stats) !== 'none' && (!best || stats.reuse > best.stats.reuse)) best = { separators: [sep], stats };
  }
  if (!best) return null;
  let second = null;
  for (const sep of TAG_SEPARATORS) {
    if (sep === best.separators[0]) continue;
    const stats = tagListStats(values, [best.separators[0], sep], read);
    if (classifyTagList(stats) !== 'none' && stats.reuse > (second ?? best).stats.reuse) second = { separators: [best.separators[0], sep], stats };
  }
  const pick = second ?? best;
  return { separators: pick.separators, stats: pick.stats, mark: classifyTagList(pick.stats) };
}

/** Step 4: the tag sources one field gives, each with its mark. */
function tagSourcesFor(field, m, values) {
  const filled = values.filter((v) => v.trim());
  if (m.shares.myTags >= MY_TAGS_SHARE) {
    const out = [{ from: field, read: 'my-tags', mark: 'sure' }];
    const rest = filled.map(outsideMyTags).filter((v) => v.trim());
    const list = rest.length ? proposeSeparators(rest) : null;
    if (list) out.push({ from: field, read: 'list-outside-my-tags', separators: list.separators, mark: list.mark });
    return out;
  }
  if (m.shares.hashtags >= HASHTAG_SHARE) return [{ from: field, read: 'hashtags', mark: 'sure' }];
  const list = proposeSeparators(filled);
  return list ? [{ from: field, read: 'list', separators: list.separators, mark: list.mark }] : [];
}

/** The tag separator found in the most values, `,` when none is. */
function mostUsed(values) {
  let best = ',', n = 0;
  for (const sep of TAG_SEPARATORS) {
    const c = values.filter((v) => v.includes(sep)).length;
    if (c > n) { best = sep; n = c; }
  }
  return best;
}

/** Step 6: `dmy` when a first number is above 12, `mdy` when a second is; with neither (or both), `dmy` as a guess. */
export function proposeNumericDate(values) {
  let first = false, second = false, any = false;
  for (const v of values) {
    const p = numericDateParts(v);
    if (!p) continue;
    any = true;
    if (p[0] > 12) first = true;
    if (p[1] > 12) second = true;
  }
  if (!any) return null;
  if (first && !second) return { read: 'dmy', mark: 'sure' };
  if (second && !first) return { read: 'mdy', mark: 'sure' };
  return { read: 'dmy', mark: 'guess' };
}

const sameTargets = (a, b) => {
  // `flat` and `genre-subgenre` on `:` both keep the genre as written.
  const genre = (g) => (g && g.read === 'flat' ? { from: g.from, read: 'genre-subgenre', separator: ':' } : g);
  return JSON.stringify({ ...a, genre: genre(a.genre) }) === JSON.stringify({ ...b, genre: genre(b.genre) });
};

function profileName(format, sources) {
  const parts = [];
  for (const s of sources) {
    const p = s.read === 'my-tags' ? 'My Tags' : s.read === 'hashtags' ? `${s.from} hashtags` : s.read === 'list' ? s.from : null;
    if (p && !parts.includes(p)) parts.push(p);
  }
  return [FORMAT_NAME[format], ...parts].join(' · ');
}

/**
 * proposeProfile(source, { keptWords, measures }) => {
 *   profile, marks: { [target]: 'sure' | 'guess' | 'none' },
 *   tagSources: { from, read, separators?, mark, on }[], keptWords: { word, tracks, choice, decided }[],
 *   notRead: { field, filledShare }[], unified, settled, measures }
 * Sure tag sources are on (in the profile); guess sources are listed, off. When the proposal is
 * Unified's own reading of the file, it is the Unified profile and its kept words are Keep;
 * otherwise each kept word found is proposed Rename and left undecided.
 */
export function proposeProfile(source, { keptWords = DEFAULT_KEPT_WORDS, measures = measureSource(source) } = {}) {
  // Steps 1 and 2: names.
  const { targets, marks, taken } = namedTargets(source, measures);
  if (source.playlistField) taken.add(source.playlistField);

  // Step 3: genre.
  if (targets.genre) {
    const sub = subgenreField(source, taken, measures);
    if (sub) { targets.genre = { from: targets.genre.from, read: 'two-fields', sub: [sub] }; taken.add(sub); } else {
      const { mark, ...reading } = proposeGenre(fieldValues(source, targets.genre.from[0]));
      targets.genre = { from: targets.genre.from, ...reading };
      if (marks.genre === 'sure') marks.genre = mark;
    }
  }

  // Step 4: tags, from every text field not yet taken that copies no other field.
  const tagSources = [];
  for (const f of source.fields) {
    const m = measures.fields[f];
    const n = norm(f);
    if (taken.has(f) || !m?.isText || m.copyOf.length || (NOT_TAG_NAMES.includes(n) && !TAG_COLUMN_NAMES.includes(n))) continue;
    const found = tagSourcesFor(f, m, fieldValues(source, f));
    // A column named for tags is a tag source even when it fails the list test: a guess.
    if (!found.length && TAG_COLUMN_NAMES.includes(n)) found.push({ from: f, read: 'list', separators: [mostUsed(fieldValues(source, f))], mark: 'guess' });
    for (const s of found) tagSources.push({ ...s, on: s.mark === 'sure' });
  }
  for (const s of tagSources) if (s.on) taken.add(s.from);
  targets.tags = tagSources.filter((s) => s.on).map(({ mark, on, ...s }) => s);
  marks.tags = tagSources.some((s) => s.on) ? 'sure' : tagSources.length ? 'guess' : 'none';

  // Step 5: label, when none is named.
  if (!targets.label) {
    const f = source.fields.find((x) => !taken.has(x) && LABEL_FALLBACK_NAMES.includes(norm(x))
      && measures.fields[x]?.filled && !measures.fields[x].copyOf.some((c) => taken.has(c)));
    if (f) { targets.label = { from: [f] }; marks.label = 'sure'; taken.add(f); }
  }

  // Step 6: numeric dates.
  for (const t of ['added', 'lastPlayed']) {
    if (!targets[t]) continue;
    const d = proposeNumericDate(fieldValues(source, targets[t].from[0]));
    if (!d) continue;
    targets[t] = { ...targets[t], read: d.read };
    if (d.mark === 'guess') marks[t] = 'guess';
  }

  let profile = {
    format: 1,
    id: `prf_${fieldsHash(source.fields)}`,
    name: profileName(source.format, targets.tags),
    revision: 1,
    shape: { kind: source.format, fields: fieldsHash(source.fields) },
    csv: source.format === 'csv' ? { ...DEFAULT_CSV, ...(source.csv ?? {}) } : null,
    targets: orderTargets(targets),
    tagRules: { drop: [], rename: {}, reserved: {} },
  };
  const unified = unifiedProfile(source, { keptWords, measures });
  const isUnified = sameTargets(profile.targets, unified.targets);
  if (isUnified) profile = unified;

  // Step 7: the words Unified keeps, in the tags this profile gives.
  const found = new Map();
  for (const r of source.records) {
    const seen = new Set();
    for (const n of mapTrack(r, profile, { keptWords }).notes) {
      if (n.target !== 'tags' || !['kept', 'undecided'].includes(n.kind)) continue;
      const w = keptWordOf(n.value, keptWords);
      if (w && !seen.has(w)) { seen.add(w); found.set(w, (found.get(w) ?? 0) + 1); }
    }
  }
  const kept = [...found].map(([word, tracks]) => ({ word, tracks, choice: isUnified ? 'keep' : 'rename', decided: isUnified }));

  const read = new Set();
  for (const t of Object.values(profile.targets)) {
    for (const s of Array.isArray(t) ? t : t ? [t] : []) for (const f of [].concat(s.from ?? [], s.sub ?? [])) read.add(f);
  }
  const notRead = source.fields
    .filter((f) => !read.has(f) && f !== source.playlistField && (measures.fields[f]?.filledShare ?? 0) >= NOT_READ_MIN)
    .map((f) => ({ field: f, filledShare: measures.fields[f].filledShare }));

  const settled = marks.title === 'sure' && marks.artist === 'sure' && !Object.values(marks).includes('guess') && kept.every((k) => k.decided);
  return { profile, marks, tagSources, keptWords: kept, notRead, unified: isUnified && profile.id === UNIFIED_ID, settled, measures };
}
