// The readings of single values: year, BPM, plays, length, dates and paths. Each
// takes the text as written and returns Unified's form, or null when it reads nothing.

export const isBlank = (v) => v == null || String(v).trim() === '';

/** A four-digit year, alone or leading or ending a date; 0 is none. */
export function readYear(text) {
  const s = String(text ?? '').trim();
  const m = /^(\d{4})(?!\d)/.exec(s) ?? /(?<!\d)(\d{4})$/.exec(s);
  const y = m ? Number(m[1]) : NaN;
  return y >= 1000 ? y : null;
}

/** A number above 0 with `.` or `,` decimals, decimals kept; 0 is none. */
export function readBpm(text) {
  const s = String(text ?? '').trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return n > 0 ? n : null;
}

/** An integer of zero or more. */
export function readCount(text) {
  const s = String(text ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** Length in seconds from `seconds`, `ms` or `m:ss` (also `h:mm:ss`). */
export function readLength(text, reading = 'seconds') {
  const s = String(text ?? '').trim();
  if (reading === 'm:ss') {
    const m = /^(?:(\d+):)?(\d+):([0-5]\d)(?:[.,]\d+)?$/.exec(s);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
  }
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  const seconds = reading === 'ms' ? Math.round(n / 1000) : n;
  return seconds > 0 ? seconds : null;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function ymd(y, m, d) {
  if (!(y >= 1000 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= DAYS[m - 1])) return null;
  if (m === 2 && d === 29 && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const NUMERIC = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const UNIX = /^\d{9,10}$|^\d{12,13}$/;
const MONTH_FIRST = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;
const DAY_FIRST = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i;
/** 1–12 for an English month name or its first three letters or more (`Sept`), else 0. */
const month = (name) => {
  const n = name.toLowerCase();
  return n.length < 3 ? 0 : MONTHS.findIndex((full) => full.startsWith(n)) + 1;
};

function readIso(s) {
  let m = ISO_DAY.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = ISO_TIME.exec(s);
  if (m && ymd(+m[1], +m[2], +m[3]) && +m[4] < 24 && +m[5] < 60 && (m[6] == null || +m[6] < 60)) return s;
  return null;
}

function readNamed(s) {
  let m = MONTH_FIRST.exec(s);
  if (m) return ymd(+m[3], month(m[1]), +m[2]);
  m = DAY_FIRST.exec(s);
  return m ? ymd(+m[3], month(m[2]), +m[1]) : null;
}

function readUnix(s) {
  if (!UNIX.test(s)) return null;
  const ms = s.length >= 12 ? Number(s) : Number(s) * 1000;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? d.toISOString().replace('.000Z', 'Z') : null;
}

/** The shape of a date as written: 'iso', 'numeric', 'named', 'unix' or ''. */
export function dateShape(text) {
  const s = String(text ?? '').trim();
  if (readIso(s)) return 'iso';
  if (NUMERIC.test(s)) return 'numeric';
  if (readNamed(s)) return 'named';
  if (UNIX.test(s)) return 'unix';
  return '';
}

/** The two leading numbers of a numeric date, or null. */
export function numericDateParts(text) {
  const m = NUMERIC.exec(String(text ?? '').trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * A date as `YYYY-MM-DD` or, when the text holds a time, a full ISO time.
 * `auto` takes ISO, month names and Unix times; `dmy` and `mdy` also take numeric
 * dates in that order; `iso` and `unix` take only their own.
 */
export function readDate(text, reading = 'auto') {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (reading === 'unix') return readUnix(s);
  const iso = readIso(s);
  if (iso || reading === 'iso') return iso;
  if (reading === 'dmy' || reading === 'mdy') {
    const m = NUMERIC.exec(s);
    if (m) return reading === 'dmy' ? ymd(+m[3], +m[2], +m[1]) : ymd(+m[3], +m[1], +m[2]);
  }
  return readNamed(s) ?? readUnix(s);
}

/** True when the text is a path or file URL: a drive or `/` root, a UNC share, or `file://`. */
export const looksLikePath = (text) => /^(?:file:\/\/|\/(?!\/)|[A-Za-z]:[\\/]|\\\\)/i.test(String(text ?? '').trim());

/** An absolute local path from `file://` (with or without `localhost`, percent-encoded), a drive letter or a plain path. */
export function readPath(text) {
  let s = String(text ?? '').trim();
  if (!s) return null;
  const url = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(s);
  if (url) {
    s = url[1];
    try { s = decodeURIComponent(s); } catch { /* kept undecoded */ }
    if (/^\/[A-Za-z]:[\\/]/.test(s)) s = s.slice(1);
  }
  return looksLikePath(s) && !/^file:/i.test(s) ? s : null;
}
