// Where a reason's evidence came from. Pure.
//   manual     a person put it there: their own playlist, their pick of an identity
//   confirmed  a person approved a suggestion; `confirms` keeps the origin of what they approved
//   inferred   the app worked it out: the engine's likeness, an identity settled from owned releases or an exact name
//   automatic  recorded without anyone choosing it: Discogs, MusicBrainz and wiki records, the play log
//   rejected   a suggestion a person turned down. It is no evidence, so no reason carries it
//   unknown    nothing says: a field in a file, a Rekordbox list; also what an absent origin means
// Origin never reaches a score.
export const ORIGINS = Object.freeze(['manual', 'confirmed', 'inferred', 'automatic', 'rejected', 'unknown']);

export const UNKNOWN = Object.freeze({ origin: 'unknown' });
export const MANUAL = Object.freeze({ origin: 'manual' });
export const INFERRED = Object.freeze({ origin: 'inferred' });
export const AUTOMATIC = Object.freeze({ origin: 'automatic' });
export const confirmed = (of = UNKNOWN) => ({ origin: 'confirmed', confirms: of.confirms ?? of.origin });
export const ACCEPTED = Object.freeze(confirmed(INFERRED));

const LEAST_SURE_FIRST = ['unknown', 'inferred', 'automatic', 'confirmed', 'manual'];
const sureness = (o) => Math.max(0, LEAST_SURE_FIRST.indexOf(o?.origin));

/** The origin of a reason that rests on several facts: the least sure of theirs, so it never claims more than it holds. */
export function leastSure(origins) {
  let out = null;
  for (const o of origins) if (!out || sureness(o) < sureness(out)) out = o;
  return out && sureness(out) ? out : UNKNOWN;
}

/** The origin of a Discogs identity (`entity_identity`), by who settled it. */
export function identityOrigin(row) {
  if (row?.source === 'manual') return row.evidence ? ACCEPTED : MANUAL; // a pick on one settled from owned releases keeps their `evidence`
  if (row?.source === 'owned-release' || row?.source === 'exact-name') return INFERRED;
  if (row?.source === 'discogs-relation') return AUTOMATIC;
  return UNKNOWN;
}

/** `(trackId, tagKey) → boolean`: the tag is on the track because a person accepted the suggestion of it (`tool_feedback` rows). */
export function acceptedTags(rows, keyOf) {
  const held = new Set();
  for (const r of rows || []) if (r?.kind === 'tags' && r.verdict === 'accepted') held.add(`${r.track_id}\t${keyOf(r.value)}`);
  return (trackId, key) => held.size > 0 && held.has(`${trackId}\t${key}`);
}
