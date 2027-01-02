// The profile: the mapping for one shape of file, as JSON. Validated on load, on
// save and before every use; unknown keys are refused and readings are a closed list.
import { ImportError } from './import-error.js';
import { CSV_DELIMITERS, GENRE_SEPARATORS, GENRE_LIST_SEPARATORS, TAG_SEPARATORS } from './thresholds.js';

export const PROFILE_FORMAT = 1;
export const KINDS = ['rekordbox', 'music-app', 'csv'];
export const ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be'];
/** Every target, in the order the wizard lists them. */
export const TARGETS = ['title', 'artist', 'album', 'label', 'genre', 'tags', 'year', 'bpm', 'key', 'added', 'plays', 'lastPlayed', 'length', 'path', 'sourceId'];
export const TAG_READINGS = ['list', 'my-tags', 'list-outside-my-tags', 'hashtags'];
export const GENRE_READINGS = ['genre-subgenre', 'two-fields', 'flat', 'list'];
export const DATE_READINGS = ['auto', 'iso', 'dmy', 'mdy', 'unix'];
export const LENGTH_READINGS = ['seconds', 'ms', 'm:ss'];
export const KEPT_WORD_CHOICES = ['keep', 'rename'];
/** Targets read from `from` alone, with the readings each may name. */
const SIMPLE = { title: null, artist: null, album: null, label: null, year: null, bpm: null, key: null, plays: null, path: null, sourceId: null, added: DATE_READINGS, lastPlayed: DATE_READINGS, length: LENGTH_READINGS };

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isName = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;

function keysOnly(v, allowed, path, errors) {
  for (const k of Object.keys(v)) if (!allowed.includes(k)) errors.push(`${path}.${k}: unknown key`);
}

function fromList(v, path, errors) {
  if (!Array.isArray(v) || !v.length || !v.every(isName)) errors.push(`${path}: a list of field names`);
}

function listOf(v, allowed, path, errors) {
  if (!Array.isArray(v) || !v.length || !v.every((s) => allowed.includes(s)) || new Set(v).size !== v.length) {
    errors.push(`${path}: one or more of ${allowed.map((s) => JSON.stringify(s)).join(' ')}`);
  }
}

function checkTarget(name, t, errors) {
  const path = `targets.${name}`;
  if (t === null) return;
  if (name === 'tags') {
    if (!Array.isArray(t)) { errors.push(`${path}: a list of sources`); return; }
    t.forEach((src, i) => {
      const p = `${path}[${i}]`;
      if (!isObj(src)) { errors.push(`${p}: an object`); return; }
      keysOnly(src, ['from', 'read', 'separators'], p, errors);
      if (!isName(src.from)) errors.push(`${p}.from: a field name`);
      if (!TAG_READINGS.includes(src.read)) errors.push(`${p}.read: one of ${TAG_READINGS.join(', ')}`);
      const separated = src.read === 'list' || src.read === 'list-outside-my-tags';
      if (separated) listOf(src.separators, TAG_SEPARATORS, `${p}.separators`, errors);
      else if ('separators' in src) errors.push(`${p}.separators: only for list readings`);
    });
    return;
  }
  if (!isObj(t)) { errors.push(`${path}: an object or null`); return; }
  if (name === 'genre') {
    keysOnly(t, ['from', 'read', 'separator', 'sub', 'rest'], path, errors);
    fromList(t.from, `${path}.from`, errors);
    if (!GENRE_READINGS.includes(t.read)) { errors.push(`${path}.read: one of ${GENRE_READINGS.join(', ')}`); return; }
    const seps = t.read === 'genre-subgenre' ? GENRE_SEPARATORS : t.read === 'list' ? GENRE_LIST_SEPARATORS : null;
    if (seps) { if ('separator' in t && !seps.includes(t.separator)) errors.push(`${path}.separator: one of ${seps.map((s) => JSON.stringify(s)).join(' ')}`); } else if ('separator' in t) errors.push(`${path}.separator: not for ${t.read}`);
    if (t.read === 'two-fields') fromList(t.sub, `${path}.sub`, errors);
    else if ('sub' in t) errors.push(`${path}.sub: only for two-fields`);
    if (t.read === 'list') { if ('rest' in t && t.rest !== 'tags' && t.rest !== 'drop') errors.push(`${path}.rest: tags or drop`); } else if ('rest' in t) errors.push(`${path}.rest: only for list`);
    return;
  }
  const readings = SIMPLE[name];
  keysOnly(t, readings ? ['from', 'read'] : ['from'], path, errors);
  fromList(t.from, `${path}.from`, errors);
  if (readings && 'read' in t && !readings.includes(t.read)) errors.push(`${path}.read: one of ${readings.join(', ')}`);
}

function checkTagRules(r, errors) {
  if (!isObj(r)) { errors.push('tagRules: an object'); return; }
  keysOnly(r, ['drop', 'rename', 'reserved', 'keep'], 'tagRules', errors);
  if (!Array.isArray(r.drop) || !r.drop.every(isName)) errors.push('tagRules.drop: a list of tags');
  if ('keep' in r && (!Array.isArray(r.keep) || !r.keep.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 1000))) errors.push('tagRules.keep: a list of parts');
  if (!isObj(r.rename) || !Object.entries(r.rename).every(([k, v]) => isName(k) && isName(v))) errors.push('tagRules.rename: tag → tag');
  if (!isObj(r.reserved) || !Object.entries(r.reserved).every(([k, v]) => isName(k) && KEPT_WORD_CHOICES.includes(v))) errors.push('tagRules.reserved: word → keep or rename');
}

/** validateProfile(p) => string[]: what is wrong, empty when the profile is valid. */
export function validateProfile(p) {
  const errors = [];
  if (!isObj(p)) return ['profile: an object'];
  keysOnly(p, ['format', 'id', 'name', 'revision', 'shape', 'csv', 'targets', 'tagRules'], 'profile', errors);
  if (p.format !== PROFILE_FORMAT) errors.push(`format: ${PROFILE_FORMAT}`);
  if (!isName(p.id)) errors.push('id: a name');
  if (!isName(p.name)) errors.push('name: a name');
  if (!Number.isInteger(p.revision) || p.revision < 1) errors.push('revision: an integer from 1');
  if (!isObj(p.shape)) errors.push('shape: an object');
  else {
    keysOnly(p.shape, ['kind', 'fields'], 'shape', errors);
    if (!KINDS.includes(p.shape.kind)) errors.push(`shape.kind: one of ${KINDS.join(', ')}`);
    if (typeof p.shape.fields !== 'string' || !/^[0-9a-f]{8}$/.test(p.shape.fields)) errors.push('shape.fields: a field hash');
  }
  if (p.shape?.kind === 'csv') {
    if (!isObj(p.csv)) errors.push('csv: an object for a CSV');
    else {
      keysOnly(p.csv, ['delimiter', 'encoding', 'headerRow'], 'csv', errors);
      if (!CSV_DELIMITERS.includes(p.csv.delimiter)) errors.push('csv.delimiter: comma, tab or semicolon');
      if (!ENCODINGS.includes(p.csv.encoding)) errors.push(`csv.encoding: one of ${ENCODINGS.join(', ')}`);
      if (!Number.isInteger(p.csv.headerRow) || p.csv.headerRow < 0) errors.push('csv.headerRow: an integer from 0');
    }
  } else if (p.csv !== null) errors.push('csv: null except for a CSV');
  if (!isObj(p.targets)) errors.push('targets: an object');
  else {
    keysOnly(p.targets, TARGETS, 'targets', errors);
    for (const t of TARGETS) if (t in p.targets) checkTarget(t, p.targets[t], errors);
  }
  checkTagRules(p.tagRules, errors);
  return errors;
}

/** checkProfile(p) => p; throws ImportError 'bad-profile' listing what is wrong. */
export function checkProfile(p) {
  const errors = validateProfile(p);
  if (errors.length) throw new ImportError('bad-profile', `This profile could not be read: ${errors.join('; ')}`, { details: errors });
  return p;
}

/** parseProfile(text) => profile: a loaded profile file, validated. */
export function parseProfile(text) {
  let p;
  try { p = JSON.parse(String(text)); } catch { throw new ImportError('bad-profile', 'This profile is not JSON.'); }
  return checkProfile(p);
}

/** serializeProfile(p) => string: the profile as a file, validated first. */
export const serializeProfile = (p) => `${JSON.stringify(checkProfile(p), null, 2)}\n`;

/** An 8-hex FNV-1a hash of the sorted source field names: a profile's `shape.fields`. */
export function fieldsHash(fields) {
  const s = [...new Set(fields)].sort().join('\n');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The shape of a read source: `{ kind, fields }`. */
export const shapeOf = (source) => ({ kind: source.format, fields: fieldsHash(source.fields) });
