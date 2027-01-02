// Candidate retrieval through inverted indexes, so no entity is scored
// against all others. Keys: shared tag, label, split artist, credited person,
// curation context, Discogs relation or fact link, city, cocited article,
// Wikipedia category, genre × BPM bin. Pure. Postings hold integer entity positions and the
// pre-score accumulates in a typed array: this runs once per entity.
import { idf } from './math.js';
import { gigRoom } from './signals/curation.js';
import { blend, blendScore, coversOf, leastOf } from './blend.js';
import { linked, contains } from './profiles.js';
import { SIGNALS } from './signals/index.js';
import { byStrength, drawOf } from './ties.js';

// The pre-score is counted in whole units, so it adds up the same in any order, and cut
// between levels a quarter of an IDF point apart: candidates of one level stay or go together.
const UNIT = 1024, LEVEL = UNIT / 4;

export function keysOf(p) {
  if (p._keys) return p._keys;
  const keys = new Set();
  for (const k of p.tags.keys()) keys.add(`tag:${k}`);
  for (const k of p.labels.keys()) keys.add(`label:${k}`);
  for (const k of p.artists.keys()) keys.add(`artist:${k}`);
  for (const k of p.people) keys.add(`person:${k}`);
  for (const c of p.contexts.keys()) keys.add(`ctx:${c}`);
  // Relations and fact links (samples, members, Wikipedia links): each end posts both ids,
  // so linked pairs and pairs linked to the same entity meet.
  if (p.relations?.length || p.factLinks) {
    keys.add(`rel:${p.id}`);
    for (const r of p.relations || []) keys.add(`rel:${r.other}`);
    for (const id of p.factLinks || []) keys.add(`rel:${id}`);
  }
  if (p.place?.city) keys.add(`city:${p.place.city}`);
  for (const q of p.cocite?.keys() || []) keys.add(`wq:${q}`);
  for (const c of p.categories?.keys() || []) keys.add(`cat:${c}`);
  for (const g of p.genres.keys()) for (const bin of p.bpm.keys()) keys.add(`gb:${g}|${bin}`);
  return (p._keys = [...keys]);
}

export function buildPostings(index) {
  const order = [...index.entities.keys()], lists = new Map();
  order.forEach((id, i) => {
    for (const key of keysOf(index.entities.get(id))) {
      let list = lists.get(key);
      if (!list) lists.set(key, (list = []));
      list.push(i);
    }
  });
  const postings = new Map([...lists].map(([k, v]) => [k, Int32Array.from(v)]));
  postings.order = order;
  postings.position = new Map(order.map((id, i) => [id, i]));
  postings.acc = new Float64Array(order.length);
  return postings;
}

/**
 * Where a capped pre-score is cut: the level at which `cap` candidates are reached, kept whole,
 * so nothing but the evidence says which of several equals is scored. `room` is how many
 * candidates may come and go before the cut could be another.
 */
function cutAt(touched, acc, cap) {
  if (touched.length <= cap) return { cut: 0, room: cap - touched.length };
  const levels = new Map();
  for (const j of touched) { const v = Math.floor(acc[j] / LEVEL); levels.set(v, (levels.get(v) || 0) + 1); }
  let n = 0;
  for (const v of [...levels.keys()].sort((x, y) => y - x)) {
    const above = n;
    if ((n += levels.get(v)) >= cap) return { cut: v * LEVEL, room: Math.min(cap - 1 - above, n - cap) };
  }
  return { cut: 0, room: 0 };
}

/** A candidate key's part in the pre-score, in whole units. */
export const postingWeight = (postings, key) => Math.round(idf(postings.get(key)?.length ?? 0, postings.order.length) * UNIT);

/**
 * The pre-score of every entity sharing a key with `id`, left in `postings.acc` for the caller to
 * read and clear; returns the positions it touched.
 */
export function accumulate(id, index, postings) {
  const p = index.entities.get(id), self = postings.position.get(id), touched = [], { acc } = postings;
  if (!p || self === undefined) return touched;
  for (const key of keysOf(p)) {
    const list = postings.get(key);
    if (!list) continue;
    const w = postingWeight(postings, key);
    for (let i = 0; i < list.length; i++) {
      const j = list[i];
      if (j === self) continue;
      if (acc[j] === 0) touched.push(j);
      acc[j] += w;
    }
  }
  return touched;
}

/** `id`'s candidates (`ids`), with the `cut` its pre-scores were held to and that cut's `room`. */
export function reachOf(id, index, postings, cap) {
  const { acc, order } = postings, touched = accumulate(id, index, postings), { cut, room } = cutAt(touched, acc, cap), ids = [];
  for (const j of touched) { if (acc[j] >= cut) ids.push(order[j]); acc[j] = 0; }
  return { ids, cut, room };
}

/** Entities sharing at least one key with `id`: all of them, or past `cap` those with the strongest pre-scores. */
export const candidatesFor = (id, index, postings, cap) => reachOf(id, index, postings, cap).ids;

/** The rooms a list has past its ranks for pairs whose score rests on a gig playlist, and how many each holds. */
export const GIG_ROOMS = { own: 'gigK', folder: 'gigFolderK' };
/** The room (GIG_ROOMS) of a pair whose `score` rests on the gig playlist its two tracks share (blend.js floor); null when it doesn't. */
export const restsOnGig = (a, b, score, ctx, signals = SIGNALS) => { const least = leastOf(a, b, ctx, signals); return least > 0 && score <= least ? gigRoom(a, b, ctx.index) : null; };

/**
 * The kept part of `rows` ({ type, score, tie, id, gig }), strongest first: at most `k`, at most
 * `perTypeK` of a type, and past those the strongest whose score rests on a gig playlist, as many
 * as their room (`gig`) holds, which take no other's place.
 */
export function keepTop(rows, cfg) {
  const perType = new Map(), out = [];
  const extra = { own: 0, folder: 0 };
  let ranked = 0;
  for (const row of rows.sort(byStrength)) {
    const n = perType.get(row.type) || 0;
    if (ranked < cfg.k && n < cfg.perTypeK) { perType.set(row.type, n + 1); ranked++; } else if (row.gig && extra[row.gig] < cfg[GIG_ROOMS[row.gig]]) extra[row.gig]++; else continue;
    out.push(row);
  }
  return out;
}

/**
 * The stored neighbour rows for one entity: minScore, k, at most perTypeK per
 * type and past those the pairs a gig playlist holds up, none it holds or is held by. `baselines` is the run's compiled table
 * (baselines.js); null scores every signal against a baseline of 0. `likeness`
 * (likeness.js likenessCollector) is handed every candidate scored for a map node, and
 * `onReach(id, cut, room)` where its candidates were cut (reachOf).
 */
export function topNeighbours(id, index, postings, cfg, { signals = SIGNALS, baselines = null, likeness = null, onReach = null } = {}) {
  const a = index.entities.get(id);
  if (!a) return [];
  const ctx = { index, cfg, baselines }, scored = [], aCovers = coversOf(a, signals);
  const every = likeness?.wants(a) ? [] : null;
  const reach = reachOf(id, index, postings, cfg.candidateCap);
  onReach?.(id, reach.cut, reach.room);
  for (const otherId of reach.ids) {
    const b = index.entities.get(otherId);
    if (contains(a, b)) continue;
    const score = blendScore(a, b, ctx, signals, aCovers);
    every?.push({ id: otherId, b, score });
    if (score >= cfg.minScore) scored.push({ id: otherId, type: b.type, score, tie: drawOf(a, b), gig: restsOnGig(a, b, score, ctx, signals), b });
  }
  if (every) likeness.add(a, every);
  // Only kept rows pay for their readable reasons.
  return keepTop(scored, cfg).map((row) => rowOf(a, row.b, row, ctx, signals));
}

/** A kept pair as it is stored: `b` beside `a`, with its reasons. */
export const rowOf = (a, b, { score, tie }, ctx, signals = SIGNALS) =>
  ({ id: b.id, type: b.type, score, tie, linked: linked(a, b, ctx.index), reasons: blend(a, b, ctx, signals, { explain: false }).reasons });
