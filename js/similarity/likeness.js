// The likeness table, the atlas tuner's data: for each map node (artists, labels
// and tags) its strongest candidates among map nodes, and every signal's likeness
// `s` for each pair, so re-weighting re-ranks without rescoring. Built only when a
// run asks for it: the server's full runs (collected while scoring) and visitor maps.
//   LikenessTable = { signals: string[], nodes: string[], offsets: Uint32Array,
//     cand: Uint32Array, s: Uint8Array }
// Node `i`'s candidates are `offsets[i]..offsets[i+1]`, strongest first by the
// run's score; `cand` indexes `nodes`. `s` holds `signals.length` bytes per
// candidate: `s` quantised to 0–254, or 255 where the signal doesn't cover the pair.
// `signals` are only the ones that cover some map node.
import { SIGNALS } from './signals/index.js';
import { blendScore, coversOf, signalLikeness } from './blend.js';
import { candidatesFor } from './candidates.js';
import { contains } from './profiles.js';
import { typeIndex, TYPES, alignedTables } from './baselines.js';
import { ATLAS_DEFAULTS } from './atlas-config.js';

/**
 * Candidates kept per node: the fewest for which the current weights still re-rank to
 * every stored neighbour on 15,000 synthetic tracks (30 missed 7 of 76,462; 40 to 200 none).
 */
export const LIKENESS_KEEP = 40;
const NONE = 255, STEPS = 254;

/**
 * Collects the likeness table while a run scores (candidates.js topNeighbours calls `add` with
 * every candidate it scored for a map node), so the table costs no second pass over the
 * candidates. `table()` gives what buildLikeness gives for the nodes added; the others have none.
 */
export function likenessCollector(index, cfg, baselines, { keep = LIKENESS_KEEP, types = ATLAS_DEFAULTS.types } = {}) {
  const want = new Set(types), nodes = [];
  for (const p of index.entities.values()) if (want.has(p.type)) nodes.push(p.id);
  const at = new Map(nodes.map((id, i) => [id, i]));
  const signals = SIGNALS.filter((sig) => nodes.some((id) => sig.covers(index.entities.get(id))));
  const ctx = { index, cfg, baselines }, S = signals.length, s = new Float64Array(S), rows = new Map();
  return {
    /** Is `a` a map node? Only then does `add` keep anything. */
    wants: (a) => at.has(a.id),
    /** `scored`: [{ id, b, score }], every candidate of `a` scored, but those it holds or is held by. */
    add(a, scored) {
      const i = at.get(a.id);
      if (i === undefined) return;
      const list = [];
      for (const r of scored) { const j = at.get(r.id); if (j !== undefined) list.push({ j, b: r.b, score: r.score }); }
      list.sort((x, y) => y.score - x.score || x.j - y.j);
      const top = list.length > keep ? list.slice(0, keep) : list, aCovers = coversOf(a, signals);
      const cand = new Uint32Array(top.length), bytes = new Uint8Array(top.length * S);
      top.forEach(({ j, b }, n) => {
        signalLikeness(a, b, ctx, signals, s, aCovers);
        cand[n] = j;
        for (let k = 0; k < S; k++) bytes[n * S + k] = s[k] < 0 ? NONE : Math.round(Math.min(1, Math.max(0, s[k])) * STEPS);
      });
      rows.set(i, { cand, s: bytes });
    },
    table() {
      const offsets = new Uint32Array(nodes.length + 1);
      for (let i = 0; i < nodes.length; i++) offsets[i + 1] = offsets[i] + (rows.get(i)?.cand.length || 0);
      const cand = new Uint32Array(offsets[nodes.length]), out = new Uint8Array(cand.length * S);
      for (const [i, r] of rows) { cand.set(r.cand, offsets[i]); out.set(r.s, offsets[i] * S); }
      return { signals: signals.map((sig) => sig.id), nodes, offsets, cand, s: out };
    },
  };
}

/**
 * buildLikeness(state, cfg, baselines, { keep, part, parts }) => LikenessTable, in a pass of
 * its own. With `parts`, only nodes `part`, `part + parts`, … get candidates (the others none),
 * so shards can build it in parts that mergeLikeness puts back together.
 */
export function buildLikeness(state, cfg, baselines, { keep = LIKENESS_KEEP, part = 0, parts = 1 } = {}) {
  const { index, postings } = state, ctx = { index, cfg, baselines };
  const collector = likenessCollector(index, cfg, baselines, { keep, types: state.atlas?.types ?? ATLAS_DEFAULTS.types });
  let i = 0;
  for (const a of index.entities.values()) {
    if (!collector.wants(a)) continue;
    if (i++ % parts !== part) continue;
    const scored = [], aAll = coversOf(a);
    for (const otherId of candidatesFor(a.id, index, postings, cfg.candidateCap)) {
      const b = index.entities.get(otherId);
      if (contains(a, b)) continue;
      scored.push({ id: otherId, b, score: blendScore(a, b, ctx, SIGNALS, aAll) });
    }
    collector.add(a, scored);
  }
  return collector.table();
}

/**
 * Tables built in parts over the same nodes (buildLikeness's `parts`, or collectors that each
 * saw some of the nodes), as one: each node's candidates from the part that has them.
 */
export function mergeLikeness(tables) {
  const { signals, nodes } = tables[0], S = signals.length, n = nodes.length;
  const from = new Array(n).fill(tables[0]), offsets = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) {
    for (const t of tables) if (t.offsets[i + 1] > t.offsets[i]) { from[i] = t; break; }
    offsets[i + 1] = offsets[i] + from[i].offsets[i + 1] - from[i].offsets[i];
  }
  const cand = new Uint32Array(offsets[n]), s = new Uint8Array(cand.length * S);
  for (let i = 0; i < n; i++) {
    const t = from[i], a = t.offsets[i], b = t.offsets[i + 1];
    cand.set(t.cand.subarray(a, b), offsets[i]);
    s.set(t.s.subarray(a * S, b * S), offsets[i] * S);
  }
  return { signals, nodes, offsets, cand, s };
}

const liftOf = (s, base) => {
  if (!(base < 1)) return 0;
  const lift = (s - base) / (1 - base);
  return lift < -1 ? -1 : lift;
};
const typeOf = (id) => id.slice(0, id.indexOf(':'));

// What a table's ranking needs besides the weights, worked out once per table and baselines:
// the signals, each node's type and rank by id (the tie-break), and every lift by
// (type pair, signal, byte) so the hot loop only multiplies and adds.
const prepared = new WeakMap();
function prepare(table, baselines) {
  const memo = prepared.get(table);
  if (memo && memo.baselines === baselines) return memo;
  const signals = table.signals.map((id) => SIGNALS.find((sig) => sig.id === id));
  const S = signals.length, T = TYPES.length, n = table.nodes.length;
  const tables = baselines ? alignedTables(baselines, signals) : null;
  const groups = [...new Set(signals.map((sig) => sig?.group).filter(Boolean))];
  const groupOf = Int8Array.from(signals, (sig) => (sig?.group ? groups.indexOf(sig.group) : -1));
  const nodeType = Int8Array.from(table.nodes, (id) => typeIndex(typeOf(id)));
  const byId = table.nodes.map((id, i) => i).sort((x, y) => (table.nodes[x] < table.nodes[y] ? -1 : 1));
  const idRank = new Uint32Array(n);
  byId.forEach((i, r) => { idRank[i] = r; });
  // lift[((cell + 1) * S + k) * 256 + q]; cell -1 (a type outside TYPES) reads every baseline as 0.
  const lift = new Float64Array((T * T + 1) * S * 256);
  for (let cell = -1; cell < T * T; cell++) for (let k = 0; k < S; k++) {
    const base = cell < 0 || !tables || tables[k] === null ? 0 : tables[k][cell], at = ((cell + 1) * S + k) * 256;
    for (let q = 0; q < NONE; q++) lift[at + q] = liftOf(q / STEPS, base);
  }
  let widest = 0;
  for (let i = 0; i < n; i++) widest = Math.max(widest, table.offsets[i + 1] - table.offsets[i]);
  const out = { baselines, signals, S, T, groups, groupOf, nodeType, idRank, lift, widest };
  prepared.set(table, out);
  return out;
}

/**
 * rankLikeness(table, baselines, cfg, k) => { k, count: Uint8Array(n), top: Int32Array(n·k),
 * score: Float64Array(n·k) }: node `i`'s top `count[i]` (at most `k`) as node indices and scores
 * at `i·k`, among its stored candidates under `cfg`'s weights, at or above `cfg.minScore`, at
 * most `cfg.perTypeK` of a type, the way blend.js scores a pair. Allocation-light: the tuner's
 * hot path.
 */
export function rankLikeness(table, baselines, cfg, k = cfg.k) {
  const { S, T, groups, groupOf, nodeType, idRank, lift, widest } = prepare(table, baselines);
  const signals = table.signals, n = table.nodes.length, G = groups.length;
  const weight = Float64Array.from(signals, (id) => cfg.weights[id] ?? SIGNALS.find((sig) => sig.id === id)?.defaultWeight ?? 0);
  const cap = Float64Array.from(groups, (g) => (cfg.groupCaps?.[g] != null ? cfg.groupCaps[g] : Infinity));
  const gw = new Float64Array(G), gwl = new Float64Array(G);
  const top = new Int32Array(n * k).fill(-1), score = new Float64Array(n * k), count = new Uint8Array(n);
  const bufJ = new Int32Array(widest), bufS = new Float64Array(widest), perType = new Uint16Array(T);
  const { offsets, cand, s } = table, prior = cfg.priorWeight, minScore = cfg.minScore, perTypeK = cfg.perTypeK;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const ta = nodeType[i];
    for (let c = offsets[i]; c < offsets[i + 1]; c++) {
      const j = cand[c], tb = nodeType[j], cell = ta >= 0 && tb >= 0 ? ta * T + tb : -1, row = (cell + 1) * S;
      gw.fill(0); gwl.fill(0);
      let sumW = 0, sumWL = 0;
      for (let q = 0; q < S; q++) {
        const v = s[c * S + q];
        if (v === NONE) continue;
        const w = weight[q], wl = w * lift[(row + q) * 256 + v], g = groupOf[q];
        if (g >= 0) { gw[g] += w; gwl[g] += wl; } else { sumW += w; sumWL += wl; }
      }
      for (let g = 0; g < G; g++) {
        const f = gw[g] > cap[g] ? cap[g] / gw[g] : 1;
        sumW += f * gw[g]; sumWL += f * gwl[g];
      }
      const den = sumW + prior, sc = den > 0 ? Math.min(1, Math.max(0, sumWL / den)) : 0;
      if (sc < minScore) continue;
      // Into the buffer, strongest first, then by id (a node has at most `keep` candidates).
      let at = m++;
      while (at > 0 && (bufS[at - 1] < sc || (bufS[at - 1] === sc && idRank[bufJ[at - 1]] > idRank[j]))) { bufS[at] = bufS[at - 1]; bufJ[at] = bufJ[at - 1]; at--; }
      bufS[at] = sc; bufJ[at] = j;
    }
    perType.fill(0);
    let got = 0;
    for (let r = 0; r < m && got < k; r++) {
      const t = nodeType[bufJ[r]];
      if (t >= 0) { if (perType[t] >= perTypeK) continue; perType[t]++; }
      top[i * k + got] = bufJ[r]; score[i * k + got] = bufS[r]; got++;
    }
    count[i] = got;
  }
  return { k, count, top, score };
}

/**
 * coverageOf(index, nodeIds, signalIds) => { [signal]: share of the nodes it covers }: what Tune's
 * thin rule reads, worked out from the engine's index (the server's worker, a visitor's serving
 * worker). An unknown signal covers nothing.
 */
export function coverageOf(index, nodeIds, signalIds) {
  const nodes = nodeIds.map((id) => index.entities.get(id)).filter(Boolean), total = nodes.length || 1;
  return Object.fromEntries(signalIds.map((id) => {
    const sig = SIGNALS.find((x) => x.id === id);
    return [id, sig ? nodes.filter((p) => sig.covers(p)).length / total : 0];
  }));
}

/** The neighbours a share is taken over: the layout's own (atlas-config.js `neighbours`). */
export const SHARE_K = ATLAS_DEFAULTS.neighbours;

/**
 * shareOf(table, baselines, cfg, ranked, k) => Float64Array(signals): each table signal's share
 * of the pull between every node and its first `k` ranked neighbours (`ranked` from rankLikeness
 * under the same `cfg`). A signal's part in a pair is max(0, f × w × lift): its weight, its lift
 * over chance and its group cap's factor, as rankLikeness reads them. Shares sum to 1, or are all
 * 0 when nothing pulls. Prior and the caps have none.
 */
export function shareOf(table, baselines, cfg, ranked, k = SHARE_K) {
  const { S, T, groups, groupOf, nodeType, lift } = prepare(table, baselines);
  const n = table.nodes.length, G = groups.length, { offsets, cand, s } = table;
  const weight = Float64Array.from(table.signals, (id) => cfg.weights[id] ?? SIGNALS.find((sig) => sig.id === id)?.defaultWeight ?? 0);
  const cap = Float64Array.from(groups, (g) => (cfg.groupCaps?.[g] != null ? cfg.groupCaps[g] : Infinity));
  const sum = new Float64Array(S), gw = new Float64Array(G), part = new Float64Array(S), mark = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const got = Math.min(k, ranked.count[i]);
    if (!got) continue;
    for (let r = 0; r < got; r++) mark[ranked.top[i * ranked.k + r]] = i;
    const ta = nodeType[i];
    for (let c = offsets[i]; c < offsets[i + 1]; c++) {
      const j = cand[c];
      if (mark[j] !== i) continue;
      const tb = nodeType[j], row = ((ta >= 0 && tb >= 0 ? ta * T + tb : -1) + 1) * S;
      gw.fill(0);
      for (let q = 0; q < S; q++) {
        const v = s[c * S + q];
        if (v === NONE) { part[q] = 0; continue; }
        part[q] = weight[q] * lift[(row + q) * 256 + v];
        if (groupOf[q] >= 0) gw[groupOf[q]] += weight[q];
      }
      for (let q = 0; q < S; q++) {
        if (!(part[q] > 0)) continue;
        const g = groupOf[q];
        sum[q] += g >= 0 && gw[g] > cap[g] ? (cap[g] / gw[g]) * part[q] : part[q];
      }
    }
  }
  let total = 0;
  for (let q = 0; q < S; q++) total += sum[q];
  if (total > 0) for (let q = 0; q < S; q++) sum[q] /= total;
  return sum;
}

/**
 * The map on screen against the saved one: `overlap`, the mean over table nodes of the Jaccard
 * overlap between each node's first `k` ranked neighbours and its first `k` in `saved` (two
 * empty lists agree), and `empty`, the nodes whose ranked list is empty.
 */
export function overlapOf(ranked, saved, k = SHARE_K) {
  const n = ranked.count.length, mark = new Int32Array(n).fill(-1);
  let sum = 0, empty = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.min(k, saved.count[i]), b = Math.min(k, ranked.count[i]);
    if (!ranked.count[i]) empty++;
    for (let r = 0; r < a; r++) mark[saved.top[i * saved.k + r]] = i;
    let both = 0;
    for (let r = 0; r < b; r++) if (mark[ranked.top[i * ranked.k + r]] === i) both++;
    const union = a + b - both;
    sum += union ? both / union : 1;
  }
  return { overlap: n ? sum / n : 1, empty };
}

/** The `two` signals with the largest part in the pair (table indices `i`, `j`) under `cfg`, strongest first: their ids. */
export function whyOf(table, baselines, cfg, i, j, two = 2) {
  const { S, T, groups, groupOf, nodeType, lift } = prepare(table, baselines);
  const weight = Float64Array.from(table.signals, (id) => cfg.weights[id] ?? SIGNALS.find((sig) => sig.id === id)?.defaultWeight ?? 0);
  const cap = groups.map((g) => (cfg.groupCaps?.[g] != null ? cfg.groupCaps[g] : Infinity));
  const { offsets, cand, s } = table;
  for (let c = offsets[i]; c < offsets[i + 1]; c++) {
    if (cand[c] !== j) continue;
    const ta = nodeType[i], tb = nodeType[j], row = ((ta >= 0 && tb >= 0 ? ta * T + tb : -1) + 1) * S;
    const gw = new Float64Array(groups.length), part = new Float64Array(S);
    for (let q = 0; q < S; q++) {
      const v = s[c * S + q];
      if (v === NONE) continue;
      part[q] = weight[q] * lift[(row + q) * 256 + v];
      if (groupOf[q] >= 0) gw[groupOf[q]] += weight[q];
    }
    const out = [];
    for (let q = 0; q < S; q++) {
      const g = groupOf[q], p = g >= 0 && gw[g] > cap[g] ? (cap[g] / gw[g]) * part[q] : part[q];
      if (p > 0) out.push([table.signals[q], p]);
    }
    return out.sort((a, b) => b[1] - a[1]).slice(0, two).map(([id]) => id);
  }
  return [];
}

/**
 * reblend(table, baselines, cfg) => Map<nodeId, { id, score }[]>: each node's top
 * `cfg.k` among map nodes under `cfg`'s weights, from the table alone (at or above
 * `cfg.minScore`, at most `cfg.perTypeK` of a type), the way blend.js scores a pair.
 */
export function reblend(table, baselines, cfg) {
  const { k, count, top, score } = rankLikeness(table, baselines, cfg, cfg.k), out = new Map();
  table.nodes.forEach((id, i) => {
    const list = [];
    for (let r = 0; r < count[i]; r++) list.push({ id: table.nodes[top[i * k + r]], score: score[i * k + r] });
    out.set(id, list);
  });
  return out;
}
