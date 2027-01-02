// Pure track rules shared by Tools (Fields and Formatting) in the
// browser and on the server. No DOM, no app state.
import { serializeCommentTags } from './comment-tags.js';

/** Local tracks are the only ones Tools looks at. */
export const isLocalTrack = (t) => !!t && t.availability === 'local';

/** Split `Primary: Sub1, Sub2`. `multiPrimary` is a comma or slash before the colon. */
export function parseGenre(raw) {
    if (!raw || typeof raw !== 'string') return { primary: '', subs: [], multiPrimary: false };
    const s = raw.trim();
    if (!s) return { primary: '', subs: [], multiPrimary: false };
    const colon = s.indexOf(':');
    if (colon < 0) return { primary: s, subs: [], multiPrimary: false };
    const pre = s.slice(0, colon).trim();
    const post = s.slice(colon + 1).trim();
    const subs = post ? post.split(',').map((x) => x.trim()).filter(Boolean) : [];
    return { primary: pre, subs, multiPrimary: /[,/]/.test(pre) };
}

/** `Primary: Sub` with `sub` appended after the existing subgenres, in their order. */
export function genreWithSubgenre(genre, sub) {
    const g = parseGenre(genre);
    const add = String(sub ?? '').trim();
    if (!g.primary || !add) return String(genre ?? '');
    const subs = g.subs.some((s) => s.toLowerCase() === add.toLowerCase()) ? g.subs : [...g.subs, add];
    return `${g.primary}: ${subs.join(', ')}`;
}

/** The track as it will be once its pending diffs are written. */
export function effectiveTrack(track, diffs = []) {
    if (!track) return track;
    const out = { ...track };
    for (const d of diffs) {
        if (d && String(d.trackId) === String(track.id) && d.field) out[d.field] = d.proposedValue;
    }
    return out;
}

const blank = (v) => v == null || String(v).trim() === '';

export const MISSING_FIELDS = ['label', 'title', 'artist', 'genre', 'subgenre', 'bpm', 'year'];

const GENRE_PARENT = /\S\s*:\s*\S/;
/** Whether any genre in `tracks` is written `Parent: Sub` (the `genreParents` capability). */
export const hasGenreParents = (tracks) => (tracks || []).some((t) => typeof t?.genre === 'string' && GENRE_PARENT.test(t.genre));

/** Genres that say nothing: `unknown` in every library, plus the library's `placeholderGenres`. */
export const NO_GENRE_WORDS = Object.freeze(['unknown']);

/** Whether a genre is none: empty, or its primary one of `placeholders` (lower case) or `unknown`. */
export function isNoGenre(genre, placeholders = []) {
    const primary = parseGenre(String(genre ?? '')).primary.toLowerCase();
    return !primary || NO_GENRE_WORDS.includes(primary) || placeholders.includes(primary);
}

/** The missing fields for one (effective) track, in the tool's order. A library whose genres
 *  have no parents (`subgenre: false`) misses no subgenre; a placeholder genre is no genre. */
export function missingFields(t, { subgenre = true, placeholders = [] } = {}) {
    const out = [];
    if (blank(t.label)) out.push('label');
    if (blank(t.title)) out.push('title');
    if (blank(t.artist)) out.push('artist');
    if (isNoGenre(t.genre, placeholders)) out.push('genre');
    else if (subgenre && !parseGenre(t.genre).subs.length) out.push('subgenre');
    if (!(Number(t.bpm) > 0)) out.push('bpm');
    if (blank(t.year)) out.push('year');
    return out;
}

export const validBpm = (v) => {
    const n = Number(String(v ?? '').trim());
    return String(v ?? '').trim() !== '' && Number.isFinite(n) && n >= 40 && n <= 250;
};

export const validYear = (v, now = new Date()) => {
    const s = String(v ?? '').trim();
    return /^\d{4}$/.test(s) && Number(s) >= 1900 && Number(s) <= now.getFullYear() + 1;
};

// ── Formatting rules ────────────────────────────────────────────────────
// Whitespace, separators, URLs and control characters only. No rule removes
// bracketed text, version names or years.

function scanGenreGrammar(t) {
    const raw = t.genre;
    if (!raw || typeof raw !== 'string') return [];
    const g = parseGenre(raw);
    if (!g.multiPrimary) return [];
    const pre = g.primary.split(/[,/]/).map((x) => x.trim()).filter(Boolean);
    if (pre.length < 2) return [];
    const [primary, ...rest] = pre;
    const subs = [...rest, ...g.subs];
    const after = subs.length ? `${primary}: ${subs.join(', ')}` : primary;
    return after === raw ? [] : [{ field: 'genre', before: raw, after }];
}

function scanEmptySeparator(t) {
    const raw = t.genre;
    if (!raw || typeof raw !== 'string' || raw.indexOf(':') < 0) return [];
    const s = raw.trim();
    const colon = s.indexOf(':');
    const pre = s.slice(0, colon).trim();
    const post = s.slice(colon + 1).trim();
    if (pre && post) return [];
    const after = pre || post;
    return after === raw ? [] : [{ field: 'genre', before: raw, after }];
}

const JUNK_FIELDS = ['title', 'artist', 'album', 'label', 'genre', 'comments'];
const URL_RE = /(?:https?:\/\/\S+|www\.\S+)/gi;
// Control characters except tab, line feed and carriage return.
const NON_PRINTABLE_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

export function scrubText(raw) {
    if (typeof raw !== 'string') return raw;
    return raw.replace(URL_RE, '').replace(NON_PRINTABLE_RE, '').replace(/\s+/g, ' ').trim();
}

function scanJunk(t) {
    const out = [];
    for (const field of JUNK_FIELDS) {
        const before = t[field];
        if (typeof before !== 'string' || !before) continue;
        let after = scrubText(before);
        // A URL removed from Comments must not leave a dangling separator.
        if (field === 'comments') after = after.replace(/^[,\s]+|[,\s]+$/g, '').replace(/,(?:\s*,)+/g, ',');
        if (after !== before) out.push({ field, before, after });
    }
    return out;
}

// ── Spellings (docs/guide/tools-and-tagging.md) ──
// Spellings of one value differ only by case, spacing or Unicode form; a label's also by
// a company word at its end (`Warp`, `Warp Records`). The one on more local tracks is
// proposed for the others; a tie at the top proposes nothing certain, only each top
// spelling at half confidence.

export const SPELLING_FIELDS = ['artist', 'label'];
const TIE = 0.5;

/** A value as counted: spaces collapsed, trimmed. */
export const spellingOf = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** What the spellings of one value share. */
export const spellingKey = (v) => spellingOf(v).normalize('NFC').toLowerCase();
/** Words a label's name may end with or not and stay the same label. */
const LABEL_SUFFIXES = new Set(['records', 'recordings', 'recording', 'company', 'co', 'ltd', 'limited', 'inc', 'llc']);
/** What the spellings of one label share: its key without the company words at its end (never all of it). */
export const labelKey = (v) => {
    const words = spellingKey(v).split(' ');
    while (words.length > 1 && LABEL_SUFFIXES.has(words.at(-1).replace(/[.,]+$/, ''))) words.pop();
    return words.join(' ').replace(/,+$/, '');
};
const keyFor = (field, v) => (field === 'label' ? labelKey(v) : spellingKey(v));
const rawTags = (comments) => String(comments ?? '').split(',').map(spellingOf).filter(Boolean);

/**
 * Per field (`artist`, `label`, `tags`): key → the spellings at the top, most tracks first.
 * Only keys with more than one spelling are kept. A spelling counts once per track.
 */
export function spellingIndex(tracks) {
    const counts = { artist: new Map(), label: new Map(), tags: new Map() };
    const add = (field, values) => {
        for (const s of new Set(values)) {
            if (!s) continue;
            const key = keyFor(field, s);
            if (!counts[field].has(key)) counts[field].set(key, new Map());
            const m = counts[field].get(key);
            m.set(s, (m.get(s) || 0) + 1);
        }
    };
    for (const t of tracks || []) {
        for (const f of SPELLING_FIELDS) add(f, [spellingOf(t[f])]);
        add('tags', rawTags(t.comments));
    }
    const out = {};
    for (const [field, byKey] of Object.entries(counts)) {
        out[field] = new Map();
        for (const [key, m] of byKey) {
            if (m.size < 2) continue;
            const best = Math.max(...m.values());
            const top = [...m].filter(([, n]) => n === best).map(([s]) => s).sort();
            out[field].set(key, { top, counts: Object.fromEntries(m) });
        }
    }
    return out;
}

/** The spelling a value should take: `{ to }` when one spelling leads, `{ tie }` (the others at the top) when not; null when it is fine. */
function spellingFor(index, field, value) {
    const s = spellingOf(value);
    const entry = s && index?.[field]?.get(keyFor(field, s));
    if (!entry) return null;
    if (entry.top.length === 1) return entry.top[0] === s ? null : { to: entry.top[0] };
    const tie = entry.top.filter((x) => x !== s);
    return tie.length ? { tie } : null;
}

function scanSpelling(t, ctx) {
    const index = ctx?.spellings;
    if (!index) return [];
    const out = [];
    for (const field of SPELLING_FIELDS) {
        const raw = t[field];
        const fix = spellingFor(index, field, raw);
        if (!fix) continue;
        const before = spellingOf(raw);
        if (fix.to) out.push({ field, before, after: fix.to });
        else out.push({ field, before, options: fix.tie.map((value) => ({ value, confidence: TIE })) });
    }
    const tags = rawTags(t.comments);
    if (!tags.length) return out;
    // Tags: every tag with a leading spelling is renamed at once; a tie offers its spellings when nothing else changes.
    const pairs = [];
    let tied = null;
    for (const tag of tags) {
        const fix = spellingFor(index, 'tags', tag);
        if (fix?.to) { if (!pairs.some(([b]) => b === tag)) pairs.push([tag, fix.to]); }
        else if (fix?.tie && !tied) tied = { tag, tie: fix.tie };
    }
    const rename = (map) => serializeCommentTags(tags.map((x) => map.get(x) ?? x));
    if (pairs.length) {
        out.push({ field: 'comments', before: t.comments, after: rename(new Map(pairs)), pairs });
    } else if (tied) {
        out.push({ field: 'comments', before: t.comments, options: tied.tie.map((value) => ({ value: rename(new Map([[tied.tag, value]])), pairs: [[tied.tag, value]], confidence: TIE })) });
    }
    return out;
}

/** Comments whose tags are not as the one tag order writes them. */
function scanTagOrder(t) {
    const raw = t.comments;
    if (typeof raw !== 'string' || !raw.trim()) return [];
    const after = serializeCommentTags([raw]);
    return after === raw ? [] : [{ field: 'comments', before: raw, after }];
}

export const FORMATTING_RULES = [
    { id: 'genre-grammar', label: 'Genre grammar', scan: scanGenreGrammar },
    { id: 'empty-separator', label: 'Empty separator', scan: scanEmptySeparator },
    { id: 'spelling', label: 'Spelling', scan: scanSpelling },
    { id: 'junk-scrub', label: 'Whitespace', scan: scanJunk },
    { id: 'tag-order', label: 'Tag order', scan: scanTagOrder },
];

/**
 * One fix per field; an earlier rule wins, and later rules see its result. A fix with
 * `options` (a spelling tie) has no single value: later rules leave its field alone.
 * `ctx.spellings` is `spellingIndex` over the local tracks; without it Spelling finds nothing.
 */
export function formattingFixes(track, ctx = {}) {
    const fixes = [];
    let t = track;
    for (const rule of FORMATTING_RULES) {
        for (const f of rule.scan(t, ctx)) {
            const prior = fixes.find((x) => x.field === f.field);
            if (prior?.options) continue;
            if (prior) { prior.after = f.after; if (f.pairs) prior.pairs = f.pairs; }
            else fixes.push({ rule: rule.id, ...f });
            if (!f.options) t = { ...t, [f.field]: f.after };
        }
    }
    return fixes.filter((f) => f.options || f.after !== f.before);
}

/** Sound Check's one replacement token. `REPLACEME` and `REPLACE ME` in any case are its aliases. */
export const REPLACE_ME = 'REPLACE ME';
const REPLACE_ME_ALIAS = /^replace\s*me$/i;

/** Is a Comments tag the replacement token or an alias of it (never a substring such as `REPLACEMENT`)? */
export const isReplaceMe = (tag) => REPLACE_ME_ALIAS.test(String(tag ?? '').trim());

/** Comments with the replacement token: every alias removed, then one canonical token added, in the one tag order. */
export function withReplaceMe(comments) {
    const tags = String(comments ?? '').split(',').filter((t) => !isReplaceMe(t));
    return serializeCommentTags([...tags, REPLACE_ME]);
}
