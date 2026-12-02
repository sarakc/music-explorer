// Label names that are not labels. Files from download sites and DJ pools carry the site's
// address in their label tag ("www.example.com", "example.net / other.org"); such a name is
// not a label on the map, in a likeness or in a published snapshot, unless Discogs confirms a
// label of that name. The track keeps its tag.

const ADDRESS = /(?:https?:\/\/|\bwww\.)|\b[a-z0-9][a-z0-9-]+\.(?:com|net|org|info|biz|club|co\.uk|de|ru|fr|nl|it|es|pl|ws|cc|to|me|fm|tv|io)\b/i;

/** Does a label tag read as a web address rather than a label's name? */
export const isAddressLabel = (name) => ADDRESS.test(String(name ?? ''));

/**
 * The label a track counts under: its tag, or none when the tag is an address. `isKnown(name)`
 * says a name is a label after all (one confirmed on Discogs, such as a label that is named
 * for its own site), and is kept.
 */
export const labelOf = (name, isKnown = null) => {
    const label = String(name ?? '').trim();
    return isAddressLabel(label) && !isKnown?.(label) ? '' : label;
};
