// Chance baselines for the blend (graph signals spec › Blend). Pure.
//
// For each signal and each unordered pair of entity types, the mean score over
// a seeded random sample of pairs that both carry the signal: what two
// unrelated entities score by chance. Worked out once per full run and stored
// with its neighbours; the same library always gives the same baselines, whatever
// its ids, its spelling or the order it is read in (ties.js `lot`).
// Relation signals (`relation: true`) count only when the relation exists, so
// their baseline is 0 and they are not sampled.
import { SIGNALS } from './signals/index.js';
import { mix, settle } from './ties.js';

export const TYPES = Object.freeze(['artist', 'label', 'tag', 'album', 'track']);
// A Discover release (not owned) compares as an album.
const TYPE_INDEX = new Map([...TYPES.map((t, i) => [t, i]), ['release', TYPES.indexOf('album')]]);
const N = TYPES.length;
export const BASELINE_PAIRS = 50_000;
export const BASELINE_SEED = 0x5eed;
/**
 * Baselines are read to the nearest step, so that one edit seldom moves any. When one does move,
 * every pair of its types that carries the signal does with it (`heldBy`). An edit moves the mean of a cell
 * by about one part in the entities on its smaller side, so the step goes by that count `n`:
 * coarse where a few hundred make the mean, fine over thousands of tracks, where 0.02 would lift
 * unrelated pairs.
 */
export const baselineStep = (n) => (n < 1500 ? 0.02 : 0.005);

/** The position of an entity type in a compiled table, or -1 for a type outside TYPES. */
export const typeIndex = (type) => TYPE_INDEX.get(type) ?? -1;

// mulberry32: small, fast and the same on every platform. The 32 random bits at state `t`.
function bitsAt(t) {
  let x = Math.imul(t ^ (t >>> 15), 1 | t);
  x = ((x + Math.imul(x ^ (x >>> 7), 61 | x)) | 0) ^ x;
  return (x ^ (x >>> 14)) >>> 0;
}
export function seededRandom(seed) {
  let t = seed | 0;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    return bitsAt(t) / 4294967296;
  };
}

// A seed per (signal, type pair), so adding a signal or a type never shifts the others' samples.
function cellSeed(seed, signal, ta, tb) {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (const ch of `${signal}|${ta}|${tb}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h;
}

/**
 * A type's covered entities as a table of slots, a power of two wide, each entity in the slot
 * its lot names (the first of two in one slot has it; entities with one lot get a slot each, in
 * id order) and the rest empty. A draw is a slot, and an empty one is drawn again: every entity
 * in the table is as likely as any other, and an entity that comes, goes or changes moves its own
 * draws alone. A small type gets a wider table, so that nearly all of it is in.
 */
function slotsOf(list) {
  const slots = new Array(2 ** (Math.ceil(Math.log2(list.length)) + (list.length < 1024 ? 3 : 1))).fill(null);
  let filled = 0, last = null, twin = 0;
  for (const p of [...list].sort((x, y) => x.lot - y.lot || (x.id < y.id ? -1 : 1))) {
    twin = last?.lot === p.lot ? twin + 1 : 0;
    last = p;
    const at = settle(mix(p.lot, twin)) & (slots.length - 1);
    if (!slots[at]) { slots[at] = p; filled++; }
  }
  // `taken` says which slots hold an entity; `shift` turns 32 random bits into a slot.
  return { slots, taken: Uint8Array.from(slots, (p) => (p ? 1 : 0)), shift: 32 - Math.log2(slots.length), filled: filled / slots.length };
}

/**
 * Draws a slot of `SA` and one of `SB` from `seededRandom`'s sequence until both hold an entity and
 * the two differ: `at` gets the slots and `at.t` is where the sequence stands. Returns the draws it
 * took, or 0 once `most` are spent. Most draws of a sparse table hit an empty slot, so this loop is
 * kept apart, on integers alone: inline among the signals' own functions it ran up to ten times slower.
 */
function drawPair(at, SA, SB, most) {
  const { taken: ta, shift: sa, slots: A } = SA, { taken: tb, shift: sb, slots: B } = SB;
  let t = at.t | 0;
  for (let draw = 1; draw <= most; draw++) {
    t = (t + 0x6d2b79f5) | 0;
    const i = bitsAt(t) >>> sa;
    t = (t + 0x6d2b79f5) | 0;
    if (!ta[i]) continue;
    const j = bitsAt(t) >>> sb;
    if (!tb[j] || A[i] === B[j]) continue;
    at.t = t; at.i = i; at.j = j;
    return draw;
  }
  return 0;
}

const simOf = (sig, a, b, ctx) => {
  if (sig.sim) return sig.sim(a, b, ctx);
  const r = sig.score(a, b, ctx);
  return r === null ? null : r.score;
};

/**
 * [{ signal, a, b, baseline, pairs }] for every non-relation signal and every
 * unordered type pair (a ≤ b in TYPES order) where both sides have covered
 * entities. `pairs` is how many pairs scored (s ≠ null): every pair of the cell when there are
 * no more than `pairs`, else a sample of that many. Each cell
 * (signal × type pair) has its own seed, so `part` of `parts` (the cells
 * numbered part, part + parts, …) can run on separate threads and
 * mergeBaselines of the parts equals the whole. `only(signal, a, b)` picks the cells to work out;
 * `onCell()` is called before each.
 */
export function computeBaselines(index, cfg, signals = SIGNALS, { pairs = BASELINE_PAIRS, seed = BASELINE_SEED, part = 0, parts = 1, step = baselineStep, only = null, onCell = () => {} } = {}) {
  const ctx = { index, cfg, baselines: null };
  const byType = TYPES.map(() => []);
  for (const p of index.entities.values()) { const t = typeIndex(p.type); if (t >= 0) byType[t].push(p); }
  const rows = [];
  let cellNo = -1;
  for (const sig of signals) {
    if (sig.relation) continue;
    let covered = null;
    const tables = [];
    for (let ta = 0; ta < N; ta++) for (let tb = ta; tb < N; tb++) {
      if (++cellNo % parts !== part || (only && !only(sig.id, TYPES[ta], TYPES[tb]))) continue;
      onCell();
      covered ||= byType.map((list) => list.filter((p) => sig.covers(p)));
      const A = covered[ta], B = covered[tb];
      if (!A.length || !B.length || (ta === tb && A.length < 2)) continue;
      let n = 0, sum = 0;
      if ((ta === tb ? (A.length * (A.length - 1)) / 2 : A.length * B.length) <= pairs) {
        for (let i = 0; i < A.length; i++) for (let j = ta === tb ? i + 1 : 0; j < B.length; j++) {
          const s = simOf(sig, A[i], B[j], ctx);
          if (s !== null) { sum += s; n++; }
        }
      } else {
        const SA = (tables[ta] ||= slotsOf(A)), SB = (tables[tb] ||= slotsOf(B)), at = { t: cellSeed(seed, sig.id, ta, tb), i: 0, j: 0 };
        // A signal that never applies to this type pair (null) gives up after `pairs` tries.
        let left = Math.ceil((8 * pairs) / (SA.filled * SB.filled));
        for (let tries = 0; n < pairs && tries < 2 * pairs;) {
          const drawn = drawPair(at, SA, SB, left);
          if (!drawn) break;
          left -= drawn;
          tries++;
          const s = simOf(sig, SA.slots[at.i], SB.slots[at.j], ctx);
          if (s === null) { if (n === 0 && tries >= pairs) break; continue; }
          sum += s; n++;
        }
      }
      if (!n) continue;
      // A step below 1, where a signal says nothing, unless every pair is wholly alike.
      const mean = sum / n, by = typeof step === 'function' ? step(Math.min(A.length, B.length)) : step;
      const baseline = mean < 1 ? Math.min(Math.round(mean / by) * by, 1 - by) : 1;
      rows.push({ signal: sig.id, a: TYPES[ta], b: TYPES[tb], baseline, pairs: n });
    }
  }
  return rows;
}

/**
 * The ids to rescore when the baselines of `cells` ([{ signal, a, b }]) have moved: for each, the
 * entities of the type fewer carry the signal in. Every pair a cell counts in has one of them.
 */
export function heldBy(cells, index, signals = SIGNALS) {
  const out = new Set(), byId = new Map(signals.map((s) => [s.id, s]));
  for (const { signal, a, b } of cells) {
    const sides = new Map([[typeIndex(a), []], [typeIndex(b), []]]), sig = byId.get(signal);
    for (const p of index.entities.values()) if (sides.has(typeIndex(p.type)) && sig.covers(p)) sides.get(typeIndex(p.type)).push(p.id);
    for (const id of [...sides.values()].reduce((x, y) => (y.length < x.length ? y : x))) out.add(id);
  }
  return out;
}

/** The parts' rows as one list, in the order a single computeBaselines returns them. */
export function mergeBaselines(parts, signals = SIGNALS) {
  const order = new Map(signals.map((s, i) => [s.id, i]));
  const key = (r) => [order.get(r.signal) ?? signals.length, typeIndex(r.a), typeIndex(r.b)];
  return parts.flat().sort((x, y) => {
    const kx = key(x), ky = key(y);
    return kx[0] - ky[0] || kx[1] - ky[1] || kx[2] - ky[2];
  });
}

/**
 * Rows → the blend's lookup: per signal id a Float64Array(N·N), symmetric, 0
 * where nothing was sampled. Null for no rows (before any baselines exist).
 */
export function compileBaselines(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const byId = new Map();
  for (const r of rows) {
    const ta = typeIndex(r.a), tb = typeIndex(r.b);
    if (ta < 0 || tb < 0 || !Number.isFinite(r.baseline)) continue;
    if (!byId.has(r.signal)) byId.set(r.signal, new Float64Array(N * N));
    const table = byId.get(r.signal);
    table[ta * N + tb] = r.baseline;
    table[tb * N + ta] = r.baseline;
  }
  return { byId, aligned: new WeakMap() };
}

/**
 * The compiled tables lined up with a signal list (null for a relation signal
 * or one never sampled), cached per list: the hot path then indexes an array
 * instead of looking each signal up by id.
 */
export function alignedTables(compiled, signals) {
  let list = compiled.aligned.get(signals);
  if (!list) {
    list = signals.map((sig) => (sig.relation ? null : compiled.byId.get(sig.id) ?? null));
    compiled.aligned.set(signals, list);
  }
  return list;
}
