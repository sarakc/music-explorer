// The keys titles and names are compared by, shared by the page and the server. Letters and
// digits of every script count (坂道, Кино); case, accents and punctuation do not. A text with no
// letter or digit has no key (''): an empty key matches nothing and merges nothing.
const FORMAT_SUFFIX = /\s*\b(ep|lp|mlp|12"?|10"?|7"?|single|album|remixes?|rmx|vinyl|cd|digital)\b\s*$/i;
const REMIX_MARKER = /\b(?:remix|edit|mix|rework|bootleg|vip|dub|version)\b/i;
// Accents, enclosing marks and emoji variation selectors. Marks that belong to a letter of another
// script (Japanese voicing, Thai vowels) stay.
export const ACCENTS = /[\u0300-\u036f\u20d0-\u20ff\ufe00-\ufe0f]/g;

export const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(ACCENTS, '');
export const words = (s) => s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** An artist's or label's name, without Discogs' " (2)" or "*" or a leading "the ". */
export const normaliseArtist = (s) => words(fold(s).replace(/\s+\(\d+\)$/, '').replace(/\*$/, '').replace(/^the\s+/, ''));

/**
 * A release title: format suffixes, parentheticals and a leading "the " go, so "Some Title EP" is
 * "some title". A remix or mix parenthetical stays: a remix is another release than the original.
 */
export function normaliseTitle(s) {
    if (!s) return '';
    let out = fold(s).replace(/\s*[\(\[]([^)\]]*)[\)\]]/g, (match, inner) => (REMIX_MARKER.test(inner) ? match : ' '));
    for (let i = 0; i < 2; i++) out = out.replace(FORMAT_SUFFIX, '');
    return words(out.replace(/^the\s+/, ''));
}

// Everything but a–z, digits and other scripts' letters. Other Latin letters (ø) go too, as they
// always have in stored keys, so a stored key of a Latin name is still found.
const NOT_STORED = /(?:(?![a-z0-9])(?:[^\p{L}\p{M}\p{Nd}]|\p{Script=Latin}))+/gu;
/** Folded text as a stored lookup key's half (`release_resolve_map`). */
export const storedWords = (s) => s.replace(NOT_STORED, ' ').trim();
/** Are both halves of an `artist|album` key there? */
export const wholeKey = (key) => /^[^|]+\|[^|]+$/.test(String(key || ''));
