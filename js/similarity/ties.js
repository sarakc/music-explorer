// How equal scores are settled, and the order the chance baselines draw entities in. Pure.
//
// Neither may depend on a track's id, on spelling or on the order records are read, so every
// entity has a `lot`: a number hashed from what its tracks are (added date, year, tempo, key,
// length), summed over the tracks it holds. A pair's draw mixes both lots, so equal
// scores are shared out over the library instead of always going to the same few entities.
// Ids decide only between two entities whose tracks agree on all of those facts.

/** One step of a 32-bit hash (murmur3's mixer), the same on every platform. */
export function mix(h, x) {
  let k = Math.imul(x | 0, 0xcc9e2d51);
  k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
  h ^= k;
  return (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
}
/** Spreads a hash's bits, as an unsigned 32-bit number. */
export function settle(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export function hashText(text, h = 0) {
  for (let i = 0; i < text.length; i++) h = mix(h, text.charCodeAt(i));
  return mix(h, text.length);
}

/** A track's lot, from its own facts alone: an edit to anything else never moves it. */
export const trackLot = ({ added = '', year = null, bpm = null, key = null, length = null }) =>
  settle(hashText([added, year ?? '', bpm ?? '', key ?? '', length ?? ''].join('|')));

/** The draw between `a` and `b`: the same from either side. */
export const drawOf = (a, b) => settle(mix(mix(0, a.lot ^ b.lot), (a.lot + b.lot) | 0));

// Scores are sums of floats, so the order they were added in can move the last bits.
const SCALE = 1e9;
/** Strongest first; equal scores by their draw (`tie`), then by id. For rows `{ id, score, tie }`. */
export function byStrength(x, y) {
  return Math.round(y.score * SCALE) - Math.round(x.score * SCALE) || (x.tie ?? 0) - (y.tie ?? 0) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
}
