// How a CSV is laid out: its delimiter and its header row. Records come from the
// visitor's RFC 4180 reader.
import { csvRecords } from './csv-records.js';
import { CSV_DELIMITERS, CSV_SAMPLE_RECORDS, HEADER_MIN_WIDTH, HEADER_TEXT_SHARE } from './thresholds.js';

const blank = (r) => r.every((f) => !f.trim());
const NUMBER = /^[-+]?\d+(?:[.,]\d+)?$/;

/** The most frequent record width among `records`, and the share of records that have it. */
function steadiness(records) {
  const counts = new Map();
  for (const r of records) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
  let width = 0, n = 0;
  for (const [w, c] of counts) if (c > n || (c === n && w > width)) { width = w; n = c; }
  return { width, share: records.length ? n / records.length : 0 };
}

/** The first non-blank records of `text` under `delimiter`, at most CSV_SAMPLE_RECORDS. */
function sample(text, delimiter) {
  // Enough text for the sample: records may span lines inside quotes, so take generously.
  let end = 0, lines = 0;
  while (lines < CSV_SAMPLE_RECORDS * 4 && end !== -1 && end < text.length) { end = text.indexOf('\n', end + 1); lines++; }
  const head = end === -1 ? text : text.slice(0, end);
  return csvRecords(head, delimiter).filter((r) => !blank(r)).slice(0, CSV_SAMPLE_RECORDS);
}

/**
 * chooseDelimiter(text) => ',' | '\t' | ';' | null: the one of comma, tab and semicolon
 * that gives the steadiest column count (two columns or more) over the first records;
 * a tie goes to the wider count, then to the order of CSV_DELIMITERS. Null when none
 * gives two columns.
 */
export function chooseDelimiter(text) {
  let best = null;
  for (const d of CSV_DELIMITERS) {
    const s = steadiness(sample(text, d));
    if (s.width < 2) continue;
    if (!best || s.share > best.share || (s.share === best.share && s.width > best.width)) best = { d, ...s };
  }
  return best?.d ?? null;
}

/** A record is a header when it is about as wide as the file's records and its cells are mostly unique text. */
function isHeader(record, width) {
  if (record.length < Math.max(2, width * HEADER_MIN_WIDTH)) return false;
  const seen = new Set();
  let good = 0;
  for (const cell of record) {
    const c = cell.trim(), key = c.toLowerCase();
    if (c && !NUMBER.test(c) && !seen.has(key)) good++;
    seen.add(key);
  }
  return good / record.length >= HEADER_TEXT_SHARE;
}

/** findHeaderRow(records) => index of the header among `records`, or -1. Looks at the first CSV_SAMPLE_RECORDS. */
export function findHeaderRow(records) {
  const firsts = records.slice(0, CSV_SAMPLE_RECORDS);
  const { width } = steadiness(firsts.filter((r) => !blank(r)));
  return firsts.findIndex((r) => isHeader(r, width));
}
