// The queue's source as the play bar names it (docs/guide/listening.md): after the artist, in
// the album's place on the Mac, when the queue plays from something narrower than the whole
// collection; a press goes to its address. Pure.

/** The whole collection's key: the Collection table's start with no filter, and the menu's Collection. */
export const WHOLE_KEY = 'collection';

/** Is the source anything other than the whole collection? (The queue button's dot.) */
export const isNarrowed = (context) => Boolean(context) && context.key !== WHOLE_KEY;

const trim = (v) => String(v ?? '').trim();

/**
 * What the bar names: the source's label and address, when the source is narrower than the whole
 * collection, has an address, and its label is not the artist or album already on the bar. Null
 * for the whole collection, while the current track came from Up next, or with nothing playing.
 */
export function barSource(context, { track = null, upNext = false } = {}) {
    if (!track || upNext || !isNarrowed(context) || !context.route) return null;
    const label = trim(context.label);
    if (!label) return null;
    const same = (v) => trim(v).toLowerCase() === label.toLowerCase();
    if (same(track.artist) || same(track.album)) return null;
    return { label, route: context.route };
}
