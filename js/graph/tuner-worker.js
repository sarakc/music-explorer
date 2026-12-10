// The atlas tuner's worker (module worker): holds the likeness table, re-blends it for each
// setting the panel sends and lays the map out again from its saved spots (tuner-math.js),
// so the main thread only swaps links and eases. One table, fetched once per run.
//   → { type: 'init', url, atlas: { ids, x, y, weight, type, links, crossLinks, steps: { refK, counts, layouts }, slack }, saved, layout, base?, baseLayout?, savedUrl? }
//     saved: the saved engine config; layout: the saved layout settings (layout-settings.js).
//     A visitor's map sends { table, baselines, coverage, run } in place of `url`, and no request is made.
//     From a render (the base): `url` is the render's table, `atlas` the render's map, `base` and
//     `baseLayout` its tuning's settings, and `savedUrl` the saved table, fetched once to rank the
//     saved first 8 for the overlap and let go.
//   ← { type: 'ready', head: { run, signals, coverage, nodes, share, overlap, empty } } | { type: 'error', message }
//     share: Float64Array, each table signal's share of the pull (likeness.js shareOf) under the
//     base's settings; overlap and empty: the base's readout against the saved map.
//   → { type: 'tune', seq, cfg, layout, upTo }  (cfg: the engine config to rank by; layout: the layout
//     settings to settle by; upTo: the map's step). A layout away from saved takes the full settle
//     (FULL_TICKS, from the saved settings' own full settle, worked out once).
//   ← { type: 'result', seq, x, y, links, crossLinks, top, topScore, k, layouts, share, overlap, empty, scale, ms }
//     scale: the layout edges' score scale under a changed score scale setting, else absent.
//     links / crossLinks: Float64Array of [a, b, score] triples; layouts: the step layouts that
//     came out clean, shallowest first, through the map's step; top / topScore: each node's
//     ranked list (atlas indices); share, overlap, empty: the readout against the saved settings.
//   → { type: 'why', req, id, others, cfg }  ← { type: 'why', req, why: { [other]: [signal, signal] } }
//     the two signals with the largest part in each pair under `cfg` (likeness.js whyOf)
//   ← { type: 'steps', seq, k, layout }  each deeper step that also came out clean, worked out after
//     the result, one per task, so a newer setting is never kept waiting for more than one.
import { compileBaselines } from '../similarity/baselines.js';
import { rankLikeness, shareOf, overlapOf, whyOf, SHARE_K } from '../similarity/likeness.js';
import { decodeLikeness } from '../similarity/likeness-wire.js';
import { ATLAS_DEFAULTS } from '../similarity/atlas-config.js';
import { indexMaps, remapRanked, atlasRanking, previewLinks, layoutEdges, settle, stepRadii, movedSteps, overlaps, TUNE_TICKS, FULL_TICKS } from './tuner-math.js';
import { mergeLayout, sameLayout } from '../similarity/layout-settings.js';

/** Each node's ranked list kept for the selection's neighbours: as many as a focus shows (bodies.js FOCUS_NEIGHBOURS) and crossLinks need. */
const RANK_K = Math.max(24, ATLAS_DEFAULTS.crossLinks);
/** Steps worked out with every result, at least: the map opens at the third (atlas-config.js openAt). */
const FIRST_STEPS = 3;

let state = null, latest = 0;

const flat = (triples) => { const out = new Float64Array(triples.length * 3); triples.forEach((t, i) => out.set(t, i * 3)); return out; };

/** The settle's inputs under layout settings `layout` for ranking `ranking`. */
function settleOf(ranking, layout, ticks) {
  const { maps, atlas, tag } = state, cfg = { ...ATLAS_DEFAULTS, ...layout };
  const edges = layoutEdges(ranking, maps, { saved: atlas.links, neighbours: cfg.neighbours, tag, tagPull: cfg.tagPull });
  return settle({ x: atlas.x, y: atlas.y, weight: atlas.weight, edges, cfg, ticks, tag });
}

/** The table and its head: fetched from `url` (the server's), or given (a visitor's map, which makes no request). */
export async function tableOf({ url, table, baselines, coverage, run = null }) {
  if (table) return { head: { run, coverage: coverage || {}, baselines }, table };
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return decodeLikeness(await res.arrayBuffer());
}

/** The saved map's first `SHARE_K` for each node of `table`, from the saved table at `url` (a render's base). */
async function savedRankedIn(table, url, saved) {
  const { head, table: own } = await tableOf({ url });
  return remapRanked(rankLikeness(own, compileBaselines(head.baselines), saved, SHARE_K), own.nodes, table.nodes);
}

async function init({ url, savedUrl, table: given, baselines: baselineRows, coverage, run, atlas, saved, layout, base: baseCfg = saved, baseLayout = layout }) {
  const { head, table } = await tableOf({ url, table: given, baselines: baselineRows, coverage, run });
  const baselines = compileBaselines(head.baselines);
  const maps = indexMaps(table.nodes, atlas.ids);
  const radius = stepRadii(atlas.weight, atlas.type, atlas.steps.refK);
  const tag = Uint8Array.from(atlas.type || [], (t) => (t === 'tag' ? 1 : 0));
  state = { table, baselines, maps, atlas, radius, tag, layout: mergeLayout(baseLayout), base: null, baseFull: null, at: new Map(table.nodes.map((id, i) => [id, i])) };
  // The base's own settle (the saved settings', or a render's tuning's): every preview moves each node by its difference from this.
  const ranked = rankLikeness(table, baselines, baseCfg, RANK_K);
  state.savedRanked = savedUrl ? await savedRankedIn(table, savedUrl, saved) : ranked;
  state.baseRanking = atlasRanking(ranked, maps);
  state.base = settleOf(state.baseRanking, state.layout, TUNE_TICKS);
  const { overlap, empty } = overlapOf(ranked, state.savedRanked, SHARE_K);
  return { run: head.run, signals: table.signals, coverage: head.coverage, nodes: table.nodes.length, share: shareOf(table, baselines, baseCfg, ranked, SHARE_K), overlap, empty };
}

function tune({ seq, cfg, layout, upTo }) {
  latest = seq;
  const { table, baselines, maps, atlas, radius } = state, ms = {};
  const tuned = mergeLayout(layout), full = !sameLayout(tuned, state.layout);
  let t = performance.now();
  const ranked = rankLikeness(table, baselines, cfg, RANK_K);
  const ranking = atlasRanking(ranked, maps);
  ms.rank = performance.now() - t; t = performance.now();
  const share = shareOf(table, baselines, cfg, ranked, SHARE_K), { overlap, empty } = overlapOf(ranked, state.savedRanked, SHARE_K);
  ms.share = performance.now() - t; t = performance.now();
  const links = previewLinks(ranking, maps, { saved: atlas });
  // A changed layout moves the whole map: the full settle, against the base's own.
  if (full && !state.baseFull) state.baseFull = settleOf(state.baseRanking, state.layout, FULL_TICKS);
  const base = full ? state.baseFull : state.base;
  const moved = settleOf(ranking, tuned, full ? FULL_TICKS : TUNE_TICKS);
  ms.settle = performance.now() - t; t = performance.now();
  const n = atlas.x.length, x = new Float64Array(n), y = new Float64Array(n), dx = new Float64Array(n), dy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    dx[i] = moved.x[i] - base.x[i]; dy[i] = moved.y[i] - base.y[i];
    x[i] = atlas.x[i] + dx[i]; y[i] = atlas.y[i] + dy[i];
  }
  // Shallowest first, each kept only if nothing in it overlaps: through the map's step now, the rest after.
  const layouts = [], all = atlas.steps.layouts, step = (k) => {
    const [next] = movedSteps([all[k]], dx, dy, radius, { slack: atlas.slack });
    return overlaps(next, radius, { slack: atlas.slack }).length ? null : next;
  };
  for (let k = 0; k < Math.min(all.length, Math.max(FIRST_STEPS, (upTo ?? 0) + 1)); k++) { const next = step(k); if (!next) break; layouts.push(next); }
  ms.steps = performance.now() - t;
  if (layouts.length < all.length && layouts.length >= Math.min(all.length, FIRST_STEPS)) deeper(seq, layouts.length, step);
  const out = { type: 'result', seq, x, y, links: flat(links.links), crossLinks: flat(links.crossLinks), k: ranking.k, top: ranking.top, topScore: ranking.score, topCount: ranking.count, layouts, share, overlap, empty, ms,
    ...(tuned.scoreQuantile !== state.layout.scoreQuantile ? { scale: moved.scale } : {}) };
  return [out, [x.buffer, share.buffer, y.buffer, out.links.buffer, out.crossLinks.buffer, ranking.top.buffer, ranking.score.buffer, ranking.count.buffer, ...layouts.map((l) => l.buffer)]];
}

// The deeper steps, one per task, while no newer setting has come in; each posted as it comes out clean.
function deeper(seq, from, step) {
  const next = (k) => setTimeout(() => {
    if (seq !== latest || !state) return;
    const layout = step(k);
    if (!layout) return;
    self.postMessage({ type: 'steps', seq, k, layout }, [layout.buffer]);
    if (k + 1 < state.atlas.steps.layouts.length) next(k + 1);
  }, 0);
  next(from);
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') self.postMessage({ type: 'ready', head: await init(msg) });
    else if (msg.type === 'tune' && state) { const [out, transfer] = tune(msg); self.postMessage(out, transfer); }
    else if (msg.type === 'why' && state) {
      const a = state.at.get(msg.id), why = {};
      for (const other of msg.others || []) { const b = state.at.get(other); why[other] = a == null || b == null ? [] : whyOf(state.table, state.baselines, msg.cfg, a, b); }
      self.postMessage({ type: 'why', req: msg.req, why });
    }
  } catch (err) {
    self.postMessage({ type: 'error', seq: msg.seq ?? null, message: err?.message || String(err) });
  }
};
