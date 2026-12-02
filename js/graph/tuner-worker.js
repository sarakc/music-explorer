// The atlas tuner's worker (module worker): holds the likeness table, re-blends it for each
// setting the panel sends and lays the map out again from its saved spots (tuner-math.js),
// so the main thread only swaps links and eases. One table, fetched once per run.
//   → { type: 'init', url, atlas: { ids, x, y, weight, type, links, crossLinks, steps: { refK, counts, layouts }, slack }, saved }
//   ← { type: 'ready', head: { run, signals, coverage } } | { type: 'error', message }
//   → { type: 'tune', seq, cfg, upTo }  (cfg: the engine config to rank by; upTo: the map's step)
//   ← { type: 'result', seq, x, y, links, crossLinks, top, topScore, k, layouts, ms }
//     links / crossLinks: Float64Array of [a, b, score] triples; layouts: the step layouts that
//     came out clean, shallowest first, through the map's step; top / topScore: each node's
//     ranked list (atlas indices).
//   ← { type: 'steps', seq, k, layout }  each deeper step that also came out clean, worked out after
//     the result, one per task, so a newer setting is never kept waiting for more than one.
import { compileBaselines } from '../similarity/baselines.js';
import { rankLikeness } from '../similarity/likeness.js';
import { decodeLikeness } from '../similarity/likeness-wire.js';
import { ATLAS_DEFAULTS } from '../similarity/atlas-config.js';
import { indexMaps, atlasRanking, previewLinks, layoutEdges, settle, stepRadii, movedSteps, overlaps } from './tuner-math.js';

/** Each node's ranked list kept for the selection's neighbours: as many as a focus shows (bodies.js FOCUS_NEIGHBOURS) and crossLinks need. */
const RANK_K = Math.max(24, ATLAS_DEFAULTS.crossLinks);
/** Steps worked out with every result, at least: the map opens at the third (atlas-config.js openAt). */
const FIRST_STEPS = 3;

let state = null, latest = 0;

const flat = (triples) => { const out = new Float64Array(triples.length * 3); triples.forEach((t, i) => out.set(t, i * 3)); return out; };

async function init({ url, atlas, saved }) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { head, table } = decodeLikeness(await res.arrayBuffer());
  const baselines = compileBaselines(head.baselines);
  const maps = indexMaps(table.nodes, atlas.ids);
  const radius = stepRadii(atlas.weight, atlas.type, atlas.steps.refK);
  state = { table, baselines, maps, atlas, radius, base: null };
  // The saved settings' own settle: every preview moves each node by its difference from this.
  const ranking = atlasRanking(rankLikeness(table, baselines, saved, RANK_K), maps);
  state.base = settle({ x: atlas.x, y: atlas.y, weight: atlas.weight, edges: layoutEdges(ranking, maps, { saved: atlas.links }) });
  return { run: head.run, signals: head.signals, coverage: head.coverage, nodes: table.nodes.length };
}

function tune({ seq, cfg, upTo }) {
  latest = seq;
  const { table, baselines, maps, atlas, radius, base } = state, ms = {};
  let t = performance.now();
  const ranking = atlasRanking(rankLikeness(table, baselines, cfg, RANK_K), maps);
  ms.rank = performance.now() - t; t = performance.now();
  const links = previewLinks(ranking, maps, { saved: atlas });
  const moved = settle({ x: atlas.x, y: atlas.y, weight: atlas.weight, edges: layoutEdges(ranking, maps, { saved: atlas.links }) });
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
  const out = { type: 'result', seq, x, y, links: flat(links.links), crossLinks: flat(links.crossLinks), k: ranking.k, top: ranking.top, topScore: ranking.score, topCount: ranking.count, layouts, ms };
  return [out, [x.buffer, y.buffer, out.links.buffer, out.crossLinks.buffer, ranking.top.buffer, ranking.score.buffer, ranking.count.buffer, ...layouts.map((l) => l.buffer)]];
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
  } catch (err) {
    self.postMessage({ type: 'error', seq: msg.seq ?? null, message: err?.message || String(err) });
  }
};
