// Tags: the readings that take parts out of a field, the one guard every part
// passes, and the tag-list measure (short, clean, reuse) the proposal decides by.
import {
  TAG_MAX_CHARS, TAG_MAX_WORDS, TAG_BLOCKED, TAG_SHORT_MIN, TAG_CLEAN_MIN, TAG_REUSE_SURE, TAG_REUSE_GUESS, TAG_REUSE_TRACKS,
} from './thresholds.js';

const MY_TAGS = /\/\*([\s\S]*?)\*\//;
const HASHTAG = /(?:^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/u;
const HASHTAGS = new RegExp(HASHTAG.source, 'gu');

/** Splits on any of `separators`; parts trimmed, empty parts gone. */
export function splitList(text, separators = [',']) {
  let parts = [String(text ?? '')];
  for (const sep of separators) parts = parts.flatMap((p) => p.split(sep));
  return parts.map((p) => p.trim()).filter(Boolean);
}

export const hasMyTags = (text) => MY_TAGS.test(String(text ?? ''));
export const hasHashtag = (text) => HASHTAG.test(String(text ?? ''));
/** The field with its My Tags block taken out. */
export const outsideMyTags = (text) => String(text ?? '').replace(MY_TAGS, ' ');

/**
 * tagParts(text, { read, separators }) => string[]: the parts one tag source gives.
 * `list`, `my-tags` (the `/* A / B *\/` block split on `/`), `list-outside-my-tags`, `hashtags`.
 */
export function tagParts(text, { read = 'list', separators = [','] } = {}) {
  const s = String(text ?? '');
  if (read === 'my-tags') { const m = MY_TAGS.exec(s); return m ? splitList(m[1], ['/']) : []; }
  if (read === 'list-outside-my-tags') return splitList(outsideMyTags(s), separators);
  if (read === 'hashtags') return [...s.matchAll(HASHTAGS)].map((m) => m[1]);
  return splitList(s, separators);
}

const blocked = (s) => { const l = s.toLowerCase(); return TAG_BLOCKED.some((b) => l.includes(b)); };
/** A part within the length and word limits. */
export const isShortPart = (p) => p.length <= TAG_MAX_CHARS && p.split(/\s+/).filter(Boolean).length <= TAG_MAX_WORDS;
/** The guard every tag passes: short, and holding no address, `@` or "purchased". */
export const passesGuard = (p) => isShortPart(p) && !blocked(p);

/**
 * tagListStats(values: string[], separators, read = 'list') => { short, clean, reuse, parts, values }
 * over the filled values: `short` the share of parts within the limits, `clean` the share of
 * values with nothing blocked, `reuse` the share of parts whose text (without case) is on at
 * least TAG_REUSE_TRACKS values.
 */
export function tagListStats(values, separators = [','], read = 'list') {
  const filled = values.filter((v) => String(v ?? '').trim());
  const perValue = filled.map((v) => tagParts(v, { read, separators }));
  const tracks = new Map();
  for (const parts of perValue) for (const k of new Set(parts.map((p) => p.toLowerCase()))) tracks.set(k, (tracks.get(k) ?? 0) + 1);
  let parts = 0, short = 0, reused = 0, clean = 0;
  perValue.forEach((ps, i) => {
    if (!blocked(read === 'list-outside-my-tags' ? outsideMyTags(filled[i]) : filled[i])) clean++;
    for (const p of ps) { parts++; if (isShortPart(p)) short++; if (tracks.get(p.toLowerCase()) >= TAG_REUSE_TRACKS) reused++; }
  });
  const share = (n, d) => (d ? n / d : 0);
  return { short: share(short, parts), clean: share(clean, filled.length), reuse: share(reused, parts), parts, values: filled.length };
}

/** 'sure', 'guess' or 'none' for tag-list stats. */
export function classifyTagList({ short, clean, reuse, parts }) {
  if (!parts || short < TAG_SHORT_MIN || clean < TAG_CLEAN_MIN) return 'none';
  if (reuse >= TAG_REUSE_SURE) return 'sure';
  return reuse >= TAG_REUSE_GUESS ? 'guess' : 'none';
}
