// An incremental run, worked out so that it leaves every list as a full run of the same library
// would. Pure: the last run's state in, the lists and pairs to write out.
//
// The last run left, for every entity, its signature and where its candidates were cut. An
// entity whose signature is another has changed, whatever wrote it. Then:
//   - a changed entity's list is scored afresh, and so is one whose chance baselines moved
//     (`remeasured`): from here on it counts as changed;
//   - every other list only meets the changed entities anew: each pair is scored, and kept or
//     dropped by the rules a full run keeps by;
//   - where that leaves room for a pair the list never stored, or moves its candidate cut, the
//     list is scored afresh too.
import { accumulate, reachOf, topNeighbours, keepTop, rowOf, restsOnGig, GIG_ROOMS } from './candidates.js';
import { blendScore, coversOf } from './blend.js';
import { contains } from './profiles.js';
import { signer, sameSignature } from './signature.js';
import { byStrength, drawOf } from './ties.js';
import { SIGNALS } from './signals/index.js';
import { encodeReasons } from './reasons.js';

/**
 * Past these an incremental run is no longer clearly cheaper than a full one, so a full run is made. Measured on 15,400
 * tracks: 1,535 changed entities took 112 s, 111 s of processor time and 1.8 GB; a full run 123 s, 385 s and 3.8 GB.
 */
export const INCREMENTAL_MAX = { touched: 1500, pairs: 100000, lists: 4500 };

/** Every entity's signature now: Map id → Uint32Array. */
export function signaturesOf({ index, postings }) {
  const sign = signer(index, postings), out = new Map();
  for (const p of index.entities.values()) out.set(p.id, sign(p));
  return out;
}

/** The ids whose signature is not the one `saved` holds: `{ changed (in the library), removed }`. */
export function changedSince(saved, signatures) {
  const changed = [], removed = [];
  for (const [id, sig] of signatures) { const was = saved.get(id); if (!was || !sameSignature(was.sig, sig)) changed.push(id); }
  for (const id of saved.keys()) if (!signatures.has(id)) removed.push(id);
  return { changed, removed };
}

/**
 * One list `a` holds, met with the changed entities' new pairs. `was`: its stored rows
 * ({ id, type, score }), strongest first; `news`: the pairs kept by score ({ id, type, score, tie, gig });
 * `held(a, b, score)`: the room of a pair whose score rests on a gig playlist they share, or null (candidates.js restsOnGig).
 * Returns the kept rows, or null when a pair the list never stored might belong in it.
 */
export function meet(a, was, news, changed, entities, cfg, held = () => null) {
  const rows = [], counts = new Map(), bounds = new Map();
  let ranked = 0, last = null;
  const extra = { own: 0, folder: 0 }, full = new Map();
  // A changed entity's draw then is not known now: as a bound it is taken for the strongest of its equals.
  const old = was.map((r) => ({ ...r, tie: changed.has(r.id) ? -1 : drawOf(a, entities.get(r.id)) })).sort(byStrength);
  for (const r of old) {
    const n = (counts.get(r.type) || 0) + 1, gig = changed.has(r.id) ? null : held(a, entities.get(r.id), r.score);
    // In the list by rank, or past that by a gig playlist, as keepTop filled it.
    if (ranked < cfg.k && n <= cfg.perTypeK) {
      counts.set(r.type, n);
      if (n === cfg.perTypeK) bounds.set(r.type, r);
      if (++ranked === cfg.k) last = r;
    } else {
      // Which room a changed entity's pair had then is not known now: it counts in both, so a room is never taken for less full than it was.
      for (const room of Object.keys(GIG_ROOMS)) if ((changed.has(r.id) || gig === room) && ++extra[room] === cfg[GIG_ROOMS[room]]) full.set(room, r);
    }
    if (!changed.has(r.id)) rows.push({ ...r, gig });
  }
  // What was left out of a full list, or of a full type, ranks below its last row: a stand-in for
  // the best it could be goes there, and if it would now be kept the list has to be scored.
  const standIn = (type, bound, gig = null) => rows.push({ id: '\uffff', type, score: bound.score, tie: bound.tie, gig, unknown: true });
  for (const [type, bound] of bounds) standIn(type, last && byStrength(last, bound) < 0 ? last : bound);
  if (last) for (const type of ['artist', 'label', 'tag', 'album', 'track']) if (!bounds.has(type)) standIn(type, last);
  // A gig playlists' room that was full: what it left out ranks below its last.
  for (const [room, bound] of full) standIn('track', bound, room);
  const kept = keepTop([...rows, ...news], cfg);
  return kept.some((r) => r.unknown) ? null : kept;
}

/**
 * @param {{ index, postings }} state   the library now (run.js prepare)
 * @param saved   Map id → { sig, cut, until }, the last run's, with `spent`: how many entities have
 *   changed since the last full run. A cut holds while `spent` is at most its `until`.
 * @param signatures   signaturesOf(state)
 * @param listOf   (id) → the rows it holds, strongest first
 * @param holdersOf   (ids) → the ids of the lists that hold any of them
 * @param remeasured   the unchanged entities to rescore for a chance baseline that moved (baselines.js heldBy)
 * @param pause   called between entities and lists, for whoever has other work waiting
 * @param limits   { touched, pairs, lists }: past any of them a full run costs less, and null is returned
 * @returns {null | { ids, removed, rows, patch: { targets, rows, drops }, reached }}   `ids` are the
 *   lists scored whole, `rows` theirs; `patch` the changed pairs of the others; `reached`
 *   [[id, cut, until]] and `spent` what to save beside the signatures.
 */
export function updateLists(state, { cfg, baselines, saved, signatures, changed: edited, removed, remeasured = [], listOf, holdersOf, limits, onProgress = () => {}, pause = () => {} }) {
  const { index, postings } = state, { entities } = index, changed = [...new Set([...edited, ...remeasured])], gone = [...changed, ...removed], moved = new Set(gone);
  if (gone.length > limits.touched) return null;
  const ctx = { index, cfg, baselines }, news = new Map(), whole = new Set(changed), reached = [];
  const others = (id) => entities.has(id) && !moved.has(id), spent = saved.spent + edited.length + removed.length;
  // The other lists' cuts hold until as many entities have come or gone as each had room for;
  // past that a cut is worked out again, and one that moved has its list scored whole.
  for (const [id, was] of saved) {
    if (spent <= was.until || !others(id)) continue;
    const { cut, room } = reachOf(id, index, postings, cfg.candidateCap);
    if (cut !== was.cut) whole.add(id); else reached.push([id, cut, spent + room]);
  }
  let pairs = 0;
  for (const id of changed) {
    pause();
    const b = entities.get(id), { acc, order } = postings, met = [];
    for (const j of accumulate(id, index, postings)) { met.push([j, acc[j]]); acc[j] = 0; }
    for (const [j, pre] of met) {
      const holder = order[j];
      if (moved.has(holder) || whole.has(holder) || pre < saved.get(holder).cut) continue;
      const a = entities.get(holder);
      if (contains(a, b)) continue;
      const score = blendScore(a, b, ctx, SIGNALS, (a._covers ||= coversOf(a)));
      if (score < cfg.minScore) continue;
      (news.get(holder) || news.set(holder, []).get(holder)).push({ id, type: b.type, score, tie: drawOf(a, b), gig: restsOnGig(a, b, score, ctx) });
    }
  }
  const patch = { targets: gone, rows: [], drops: [] };
  for (const holder of new Set([...news.keys(), ...holdersOf(gone).filter(others)])) {
    if (whole.has(holder)) continue;
    pause();
    const a = entities.get(holder), was = listOf(holder), kept = meet(a, was, news.get(holder) || [], moved, entities, cfg, (x, y, score) => restsOnGig(x, y, score, ctx));
    if (!kept) { whole.add(holder); if (whole.size > limits.lists) return null; continue; }
    const ids = new Set();
    for (const r of kept) {
      ids.add(r.id);
      if (!moved.has(r.id)) continue;
      const row = rowOf(a, entities.get(r.id), r, ctx);
      patch.rows.push({ entityId: holder, ...row, reasons: encodeReasons(row.reasons) });
    }
    for (const r of was) if (!moved.has(r.id) && !ids.has(r.id)) patch.drops.push([holder, r.id]);
    pairs += was.filter((r) => moved.has(r.id)).length;
    if (Math.max(pairs, patch.rows.length) > limits.pairs) return null;
  }
  if (whole.size > limits.lists) return null;
  const ids = [...whole], rows = [];
  ids.forEach((id, i) => {
    pause();
    for (const n of topNeighbours(id, index, postings, cfg, { baselines, onReach: (of, cut, room) => reached.push([of, cut, spent + room]) })) rows.push({ entityId: id, ...n, reasons: encodeReasons(n.reasons) });
    if ((i + 1) % cfg.progressEvery === 0) onProgress(i + 1, ids.length);
  });
  return { ids, removed, rows, patch, reached, spent };
}
