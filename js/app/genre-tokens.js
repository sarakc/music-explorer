// A track's genre and subgenre as tokens: the genre field is "Genre: Subgenre".

/** Primary genre = everything left of the first colon, as one value.
 *  Returns a single-element array (or empty) so existing for-of / .includes
 *  consumers don't have to change shape. */
const _genreTokenCache = new WeakMap();

export const primaryGenreTokensTrack = (t) => {
    if (!t || typeof t !== 'object') return [];
    const cached = _genreTokenCache.get(t);
    if (cached) return cached;
    const genre = (t.genre || '').trim();
    const colonIdx = genre.indexOf(':');
    const primary = colonIdx < 0 ? genre : genre.slice(0, colonIdx).trim();
    const tokens = primary ? [primary] : [];
    _genreTokenCache.set(t, tokens);
    return tokens;
};

/** Subgenre = everything right of the first colon, as one value. */
export const subgenreTokensTrack = (t) => {
    const genre = (t.genre || '').trim();
    const colonIdx = genre.indexOf(':');
    if (colonIdx < 0) return [];
    const sub = genre.slice(colonIdx + 1).trim();
    return sub ? [sub] : [];
};
