import { groupScore, sharedKeys } from './_cooccur.js';
import { defineSignal } from './_define.js';
import { evidence, idf } from '../math.js';
import { leastSure, MANUAL, UNKNOWN } from '../origin.js';
// Together in the same gig playlist, playlist, Rekordbox list, crate or Shortlist: an IDF
// cosine over the groups (a group's IDF by the tracks it holds, someone else's list at
// followedGroupWeight), times the evidence factor n / (n + cooccurK), where each shared
// group adds its weight over a 2-track group's to n.
const weightOf = (index) => (index._groupWeight ||= (g) => index.contexts.get(g)?.weight ?? 0);
// A gig playlist: a person put its tracks together for a night (U4), in Unified or in a Rekordbox
// gig folder (playlist-classifier.js). A gig's automatic BPM playlist, and any other list, crate or
// Shortlist, is not one.
const isGig = (index, c) => index.contexts.get(c)?.gig === true;
/** What the gig playlists two tracks are both in come to: each counts by its weight over a 2-track one's; 0 for none, or for anything but two tracks. */
function gigsShared(a, b, index) {
  if (a.type !== 'track' || b.type !== 'track' || !a.contexts.size || !b.contexts.size) return 0;
  const [small, large] = a.contexts.size <= b.contexts.size ? [a.contexts, b.contexts] : [b.contexts, a.contexts], most = idf(2, index.n);
  let n = 0;
  for (const c of small.keys()) if (large.has(c) && isGig(index, c)) n += Math.min(1, weightOf(index)(c) / most);
  return n;
}
/** Which room a pair held up by its gig playlists has in a list (candidates.js): `own` when Unified keeps one of them, `folder` when only Rekordbox does. */
export function gigRoom(a, b, index) {
  for (const c of a.contexts.keys()) if (b.contexts.has(c) && isGig(index, c) && index.contexts.get(c).origin === 'unified') return 'own';
  return 'folder';
}
export default defineSignal({
  id: 'curation', source: 'curation', defaultWeight: 2, group: 'together',
  covers: (p) => p.contexts.size > 0,
  sim: (a, b, { index, cfg }) => groupScore(a, b, 'contexts', weightOf(index), cfg.cooccurK ?? 1, idf(2, index.n)),
  // Two tracks in one gig playlist: the evidence of the gig playlists they share, whatever else
  // either is in. Two tracks only: what an artist's or a label's tracks share is not a pairing.
  floor(a, b, { index, cfg }) {
    const n = gigsShared(a, b, index);
    return n ? evidence(1, n, cfg.cooccurK ?? 1) : null;
  },
  explain(a, b, { index }) {
    const all = sharedKeys(a, b, 'contexts'), both = [...all.filter((c) => isGig(index, c)), ...all.filter((c) => !isGig(index, c))];
    return { together: both.length, contexts: both.slice(0, 3).map((c) => index.contexts.get(c)?.name ?? c) };
  },
  // Lists kept in Unified are a person's own; Rekordbox doesn't say which of its lists it fills by itself.
  origin: (a, b, { index }) => leastSure(sharedKeys(a, b, 'contexts').map((c) => (index.contexts.get(c)?.origin === 'unified' ? MANUAL : UNKNOWN))),
});
