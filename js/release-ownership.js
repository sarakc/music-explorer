// Is a release from outside the library already owned? The one rule, for Discover and New Releases
// (server/lib/discover-candidates.js) and for search, Info and the artist and label pages
// (library-ownership.js). Pure; each side rebuilds its index after the library changes.
//
//   'owned'      its title is an owned album's, by the same artist or on the same label; or it has an
//                owned album's Discogs, Bandcamp or MusicBrainz id and that album's title
//   'uncertain'  "May be yours": an owned title that shares one credited artist, an owned track's title
//                by the same artist, or an owned album's id under another title (some library ids are
//                wrong, so an id alone hides nothing)
//   null         not owned
// A track with no album counts as a release of its own title.
import { normaliseArtist, normaliseTitle } from './title-key.js';
import { splitArtist } from './artist-credits.js';

/** `a|artist|title` or `l|label|title` from a normalised title; null when a half has no key. */
export const ownedKey = (kind, who, title) => {
  const name = normaliseArtist(who);
  return name && title ? `${kind}|${name}|${title}` : null;
};

/** A Bandcamp release page's address without scheme, query, case or a closing slash; null for anything but a page. */
export function bandcampAddress(url) {
  const m = /^(?:https?:)?\/\/(?:www\.)?([^/?#]+)(\/[^?#]*)/i.exec(String(url || '').trim());
  const path = m?.[2].replace(/\/+$/, '');
  return path ? `${m[1]}${path}`.toLowerCase() : null;
}

const refs = ({ discogs, bandcamp, musicbrainz }) => [
  ...(/^\d+$/.test(String(discogs ?? '')) ? [`discogs:${discogs}`] : []),
  ...(bandcampAddress(bandcamp) ? [`bandcamp:${bandcampAddress(bandcamp)}`] : []),
  ...(musicbrainz ? [`musicbrainz:${String(musicbrainz).toLowerCase()}`] : []),
];
/** The release ids a library track carries (`rid`: its Discogs release, stored or resolved). */
export const trackRefs = (t, rid) => refs({ discogs: rid, bandcamp: t.bandcamp_url, musicbrainz: t.musicbrainz_release_id });
/** The ids an outside release carries: its own Discogs id and one per source. */
export function releaseRefs(r) {
  const out = refs({ discogs: r?.discogsReleaseId });
  for (const s of r?.sources || []) out.push(...refs({ [s.source]: s.source === 'bandcamp' ? s.url || s.id : s.id }));
  return [...new Set(out)];
}

// Two titles are one when their keys are; titles with no letter or digit, when they are written alike.
export const titleId = (s) => normaliseTitle(s) || String(s ?? '').trim().toLowerCase();

/**
 * What the library holds, one `add(track, rid)` at a time (`rid`: its Discogs release, stored or resolved):
 * `owned` Set of ownedKey, `songs` Set of ownedKey of track titles, `byRef` Map ref → Set of titleId, and
 * `titles` Map title → Set of artists, worked out when first asked for.
 */
export function ownershipIndex() {
  const owned = new Set(), songs = new Set(), byRef = new Map(), credits = new Map();
  let titles = null;
  return {
    owned, songs, byRef,
    add(t, rid = t?.discogs_id) {
      const name = t.album || t.title, title = normaliseTitle(name);
      for (const key of [ownedKey('a', t.artist, title), ownedKey('l', t.label, title)]) if (key) owned.add(key);
      const song = ownedKey('a', t.artist, normaliseTitle(t.title));
      if (song) songs.add(song);
      if (title && t.artist) { (credits.get(title) || credits.set(title, new Set()).get(title)).add(t.artist); titles = null; }
      for (const ref of trackRefs(t, rid)) (byRef.get(ref) || byRef.set(ref, new Set()).get(ref)).add(titleId(name));
    },
    get titles() {
      return (titles ||= new Map([...credits].map(([title, names]) => [title,
        new Set([...names].flatMap((n) => [n, ...splitArtist(String(n).trim(), () => false)]).map(normaliseArtist).filter(Boolean))])));
    },
  };
}

const CREDITS = /\s*(?:,|&|\+|\/|\bx\b|\band\b|\bvs\b\.?|\bfeat\b\.?|\bft\.)\s*/i;
const creditParts = (s) => [...new Set([s, ...String(s || '').split(CREDITS)].map(normaliseArtist).filter(Boolean))];

/**
 * `library`: an ownershipIndex.
 * `release`: { title, artist, label, discogsReleaseId, sources, artists }. `artists`: other names it is known
 * to be by, such as the artist whose discography lists it under an alias.
 */
export function ownershipOf({ owned, songs, titles, byRef }, release) {
  const name = release.title || release.name, title = normaliseTitle(name), by = [release.artist, ...(release.artists || [])];
  if (by.some((who) => owned.has(ownedKey('a', who, title))) || owned.has(ownedKey('l', release.label, title))) return 'owned';
  const held = releaseRefs(release).map((ref) => byRef.get(ref)).filter(Boolean);
  if (held.some((names) => names.has(titleId(name)))) return 'owned';
  if (held.length || by.some((who) => songs.has(ownedKey('a', who, title)))) return 'uncertain';
  const holders = title ? titles.get(title) : null;
  return holders && creditParts(release.artist).some((p) => holders.has(p)) ? 'uncertain' : null;
}
