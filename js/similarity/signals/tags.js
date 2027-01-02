import { vectorSignal } from './_vector.js';
import { ACCEPTED, UNKNOWN } from '../origin.js';
// Confirmed when every track behind every shared tag had it accepted from a suggestion.
function origin(a, b) {
  if (!a.acceptedTags || !b.acceptedTags) return UNKNOWN;
  for (const [k, n] of a.tags) if (b.tags.has(k) && (a.acceptedTags.get(k) !== n || b.acceptedTags.get(k) !== b.tags.get(k))) return UNKNOWN;
  return ACCEPTED;
}
// Excluded tags (REPLACE ME, exploreme, …) never reach the profile.
export default vectorSignal({ id: 'tags', source: 'library', defaultWeight: 3, feature: 'tags', origin });
