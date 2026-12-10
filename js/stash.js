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

// Exploreme: music held apart until it is sorted, marked by the install's own word in
// Comments (setting `exploreme_tag`), matched as a whole word in any letter case. With no
// word set no track is an Exploreme track. The page sets it at boot (`setExploremeWord`).
let exploremeWord = null;
let exploremeRe = null;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sets the install's word; anything but a non-blank string clears it. */
export function setExploremeWord(word) {
    exploremeWord = typeof word === 'string' && word.trim() ? word.trim() : null;
    exploremeRe = exploremeWord ? new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRe(exploremeWord)}(?![\\p{L}\\p{N}_])`, 'iu') : null;
}

/** The install's Exploreme word, or null. */
export const exploremeTag = () => exploremeWord;

export const isExploremeTrack = (t) => !!(exploremeRe && t && typeof t.comments === 'string' && exploremeRe.test(t.comments));

export const withoutStashed = (tracks) => (tracks || []).filter((t) => !isStashedTrack(t));

/**
 * Collection's rows. `includeStashed` (the pinned Stashed filter) keeps only the
 * stashed rows; otherwise stashed rows go, and exploreme rows go unless
 * `includeExploreme`.
 */
export function collectionTracks(rawTracks, { includeExploreme = false, includeStashed = false } = {}) {
    const all = rawTracks || [];
    if (includeStashed) return all.filter(isStashedTrack);
    return all.filter((t) => !isStashedTrack(t) && (includeExploreme || !isExploremeTrack(t)));
}

/** The Exploreme view's rows: exploreme and not stashed. */
export const exploremeTracks = (rawTracks) => (rawTracks || []).filter((t) => isExploremeTrack(t) && !isStashedTrack(t));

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
