// Stash: "do not play". A whole `stash` token in a track's comma-separated
// Comments takes it out of Collection and out of play. Pure, shared by the
// browser and the server (server/lib/ummXml.js).
import { serializeCommentTags } from './comment-tags.js';

export const STASH_TOKEN = 'stash';

const tokens = (comments) => String(comments ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export function isStashedTrack(track) {
    if (!track || typeof track.comments !== 'string') return false;
    return tokens(track.comments).some((t) => same(t, STASH_TOKEN));
}

// New (identifiers say Exploreme): music not yet sorted, marked by the install's own word in
// Comments (setting `exploreme_tag`), matched as a whole word in any letter case. With no
// word set no track is New. The page sets it at boot (`setExploremeWord`); new-tracks.js
// holds Show › New.
let exploremeWord = null;
let exploremeRe = null;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (word) => new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRe(word)}(?![\\p{L}\\p{N}_])`, 'iu');

/** Sets the install's word; anything but a non-blank string clears it. */
export function setExploremeWord(word) {
    exploremeWord = typeof word === 'string' && word.trim() ? word.trim() : null;
    exploremeRe = exploremeWord ? wordRe(exploremeWord) : null;
}

/** The install's New word, or null. */
export const exploremeTag = () => exploremeWord;

export const isExploremeTrack = (t) => !!(exploremeRe && t && typeof t.comments === 'string' && exploremeRe.test(t.comments));

/** Whether `comments` hold `word` as a whole word (the server's export, with no page state). */
export const commentsHold = (comments, word) => typeof comments === 'string' && typeof word === 'string' && word.trim() !== '' && wordRe(word.trim()).test(comments);

export const withoutStashed = (tracks) => (tracks || []).filter((t) => !isStashedTrack(t));

/**
 * Collection's rows: the stashed ones under the pinned Stashed filter (`includeStashed`),
 * else every row but the stashed. Show › New narrows them further (new-tracks.js).
 */
export function collectionTracks(rawTracks, { includeStashed = false } = {}) {
    const all = rawTracks || [];
    if (includeStashed) return all.filter(isStashedTrack);
    return all.filter((t) => !isStashedTrack(t));
}


/**
 * Comments with `token` added (`on`) or every whole copy of it removed, in tag
 * order (comment-tags.js). The other tokens keep their spelling. Adding a token
 * already there returns the input unchanged.
 */
export function withCommentToken(comments, token, on) {
    const list = tokens(comments);
    const has = list.some((t) => same(t, token));
    if (on) return has ? String(comments) : serializeCommentTags([...list, token]);
    return serializeCommentTags(list.filter((t) => !same(t, token)));
}
