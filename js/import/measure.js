// What each source field holds, over every record: the share filled, the distinct
// values, the share of values of each shape, the tag-list measure per separator,
// and the fields it copies. A field is text when most of its values are no number,
// date, path, key or true/false. These numbers are what the proposal is made from.
import { keyName } from './keys.js';
import { dateShape, looksLikePath } from './read-values.js';
import { hasMyTags, hasHashtag, tagListStats } from './read-tags.js';
import { COPY_SHARE, TAG_SEPARATORS, TEXT_MAX_OTHER } from './thresholds.js';

const NUMBER = /^[-+]?\d+(?:[.,]\d+)?$/;
const INTEGER = /^\d+$/;
const YEAR = /^\d{4}$/;
const CLOCK = /^(?:\d+:)?\d+:[0-5]\d(?:[.,]\d+)?$/;
const BOOLEAN = /^(?:true|false)$/i;

/** The text of `field` on every record, '' where absent. */
export const fieldValues = (source, field) => source.records.map((r) => {
  const v = r?.values?.[field];
  return typeof v === 'string' ? v : v == null ? '' : String(v);
});

function measureField(values) {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  const n = filled.length;
  const counts = { number: 0, integer: 0, year: 0, key: 0, date: 0, iso: 0, numeric: 0, named: 0, unix: 0, path: 0, clock: 0, boolean: 0, myTags: 0, hashtags: 0, other: 0 };
  for (const v of filled) {
    const num = NUMBER.test(v), shape = dateShape(v), key = !!keyName(v), path = looksLikePath(v), bool = BOOLEAN.test(v);
    if (num) counts.number++;
    if (INTEGER.test(v)) counts.integer++;
    if (YEAR.test(v)) counts.year++;
    if (key) counts.key++;
    if (shape) { counts.date++; counts[shape]++; }
    if (path) counts.path++;
    if (CLOCK.test(v)) counts.clock++;
    if (bool) counts.boolean++;
    if (hasMyTags(v)) counts.myTags++;
    if (hasHashtag(v)) counts.hashtags++;
    if (num || shape || key || path || bool) counts.other++;
  }
  const shares = Object.fromEntries(Object.entries(counts).map(([k, c]) => [k, n ? c / n : 0]));
  const tagList = {};
  const isText = n > 0 && shares.other < TEXT_MAX_OTHER;
  if (isText) for (const sep of TAG_SEPARATORS) tagList[sep] = tagListStats(filled, [sep]);
  return {
    filled: n, filledShare: values.length ? n / values.length : 0, distinct: new Set(filled.map((v) => v.toLowerCase())).size,
    shares, isText, tagList, copyOf: [],
  };
}

/** True when `a` equals `b`, trimmed and without case, on COPY_SHARE of the rows where both are filled. */
function copies(a, b) {
  let both = 0, same = 0;
  for (let i = 0; i < a.length; i++) {
    if (!a[i] || !b[i]) continue;
    both++;
    if (a[i] === b[i]) same++;
  }
  return both > 0 && same / both >= COPY_SHARE;
}

/**
 * measureSource(source: { fields, records }) => { records, fields: { [name]: measure } }
 * A measure: { filled, filledShare, distinct, shares: { number, integer, year, key, date, iso,
 * numeric, named, unix, path, clock, boolean, myTags, hashtags, other }, isText, tagList: { [sep]: stats },
 * copyOf: field[] }. Shares are of the filled values; copies are tested among text fields.
 */
export function measureSource(source) {
  const fields = {};
  const folded = {};
  for (const f of source.fields) {
    const values = fieldValues(source, f);
    fields[f] = measureField(values);
    if (fields[f].isText) folded[f] = values.map((v) => v.trim().toLowerCase());
  }
  const text = Object.keys(folded);
  for (const a of text) for (const b of text) if (a !== b && copies(folded[a], folded[b])) fields[a].copyOf.push(b);
  return { records: source.records.length, fields };
}
