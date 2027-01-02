// How an artist or label you don't own is connected to what it was reached from, in a few words: "Remixed DDS", "On DDS".
// A link is { kind, id, name }: the mark is <kind> the thing `id` names. Pure, for the server, the panel and the address.

/** Strongest first; the words are those of "Why near" and the relation chips. */
const WORDS = {
    person: 'Same person as', alias: 'Alias of', member: 'Member of', group: 'Group with', sublabel: 'Sublabel of', parent: 'Parent of',
    remix: 'Remixed', credit: 'Credited with', on: 'On', label: 'Label of', subgroup: 'Subgroup with', collaboration: 'Collaboration with',
    ownership: 'Label ownership with', reissue: 'Reissues with', djsets: 'Played with',
};
export const LINK_KINDS = Object.freeze(Object.keys(WORDS));

/** "Alias of" for a link the words are known for; '' for none. */
export const linkWords = (link) => (link?.id && link.name && Object.hasOwn(WORDS, link.kind) ? WORDS[link.kind] : '');

/** The stronger of two links: the one to `to` (what is in focus), then by kind. */
export function strongerLink(a, b, to = null) {
    if (!linkWords(a) || !linkWords(b)) return linkWords(a) ? a : linkWords(b) ? b : null;
    const at = (l) => (l.id === to ? 0 : 100) + LINK_KINDS.indexOf(l.kind);
    return at(b) < at(a) ? b : a;
}

/** The address of a mark's link: its kind, what it is to, and that thing's name; `near`, what it was found around, where that is another. */
export const linkParams = (link, near = null) => ({ ...(linkWords(link) ? { rel: link.kind, from: link.id, named: link.name } : {}), ...(near && near !== link?.id ? { near } : {}) });
/** What an address says the mark was found around: the one its "Why near" is about. */
export const nearOf = (route) => route?.near || linkOf(route)?.id || null;
/** A place's route without one. */
export const NO_LINK = Object.freeze({ rel: undefined, from: undefined, named: undefined, near: undefined });
/** The link an address carries, or null. */
export function linkOf(route) {
    const link = route?.rel ? { kind: route.rel, id: route.from, name: route.named } : null;
    return linkWords(link) ? link : null;
}
