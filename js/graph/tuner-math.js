// The atlas tuner's work from a ranking (likeness.js rankLikeness) to the map: the preview's
// links, the layout edges and the warm settle, all in atlas indices
// (the order of GET /api/atlas's nodes). Pure: the tuner worker runs it, and tests do.
//
// The settle is differential: the map starts at its saved spots, and two short settles from
// them, one over the saved settings' edges and one over the tuned edges, give each node's move
// as the difference between the two. What both settles would do anyway (the saved map is
// never quite at rest) cancels, so the saved settings move nothing, a small change moves
// little, and the result depends only on the settings, never on the order of the drags.
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from '../vendor/d3-force/index.js';
import { ATLAS_DEFAULTS } from '../similarity/atlas-config.js';
import { collisionRadius, shownScore, scoreScale, lcg } from '../similarity/atlas-layout.js';

/** Settle ticks per result: about 0.6 s at 6,000 nodes, inside the 1.5 s from a change to the end of its ease. */
export const TUNE_TICKS = 20;
/**
 * Settle ticks when the layout settings differ from saved (the full settle): they move the whole
 * map, so it settles longer, both from the saved settings and from the tuned ones.
 */
export const FULL_TICKS = 100;

/** Each table node's atlas index (-1 when the atlas lacks it), and each atlas node's table index (-1). */
export function indexMaps(tableNodes, atlasIds) {
  const at = new Map(atlasIds.map((id, i) => [id, i]));
  const toAtlas = Int32Array.from(tableNodes, (id) => at.get(id) ?? -1);
  const toTable = new Int32Array(atlasIds.length).fill(-1);
  toAtlas.forEach((a, t) => { if (a >= 0) toTable[a] = t; });
  return { toAtlas, toTable };
}

/**
 * A ranking over one table's nodes (`from`, ids) in another's (`to`): the saved map's ranking in
 * a render's table, for the readout's overlap. A node or neighbour the other table lacks drops out.
 */
export function remapRanked(ranked, from, to) {
  const at = new Map(to.map((id, i) => [id, i])), { k } = ranked, n = to.length;
  const top = new Int32Array(n * k).fill(-1), score = new Float64Array(n * k), count = new Uint8Array(n);
  for (let f = 0; f < from.length; f++) {
    const i = at.get(from[f]);
    if (i == null) continue;
    let got = 0;
    for (let r = 0; r < ranked.count[f]; r++) {
      const j = at.get(from[ranked.top[f * k + r]]);
      if (j == null) continue;
      top[i * k + got] = j; score[i * k + got] = ranked.score[f * k + r]; got++;
    }
    count[i] = got;
  }
  return { k, top, score, count };
}

/**
 * Each atlas node's ranked list in atlas indices: `top` n·k (−1 past `count`), `score` n·k.
 * Atlas nodes outside the table have none.
 */
export function atlasRanking(ranked, { toAtlas, toTable }) {
  const { k } = ranked, n = toTable.length;
  const top = new Int32Array(n * k).fill(-1), score = new Float64Array(n * k), count = new Uint8Array(n);
  for (let a = 0; a < n; a++) {
    const t = toTable[a];
    if (t < 0) continue;
    let got = 0;
    for (let r = 0; r < ranked.count[t]; r++) {
      const b = toAtlas[ranked.top[t * k + r]];
      if (b < 0) continue;
      top[a * k + got] = b; score[a * k + got] = ranked.score[t * k + r]; got++;
    }
    count[a] = got;
  }
  return { k, top, score, count };
}

/**
 * The preview's links as GET /api/atlas builds them (bodies.js atlasBody): each node's first
 * `links` ranked neighbours, then the rest up to `cross` as crossLinks, one per pair, the first
 * seen in node order kept. A node outside the table keeps its saved links (`saved`: { links,
 * crossLinks } as [a, b, score] triples), and so does any saved pair with an end outside it.
 * Returns { links, crossLinks } as triples.
 */
export function previewLinks(ranking, { toTable }, { links = ATLAS_DEFAULTS.links, cross = ATLAS_DEFAULTS.crossLinks, saved = { links: [], crossLinks: [] } } = {}) {
  const { k, top, score, count } = ranking, n = toTable.length, seen = new Set(), out = { links: [], crossLinks: [] };
  const outside = (a, b) => toTable[a] < 0 || toTable[b] < 0;
  const add = (list, a, b, s) => { const key = a < b ? a * n + b : b * n + a; if (seen.has(key)) return; seen.add(key); list.push([a, b, s]); };
  for (const l of saved.links) if (outside(l[0], l[1])) add(out.links, l[0], l[1], l[2]);
  for (const l of saved.crossLinks) if (outside(l[0], l[1])) add(out.crossLinks, l[0], l[1], l[2]);
  for (const [list, from, to] of [[out.links, 0, links], [out.crossLinks, links, cross]]) {
    for (let a = 0; a < n; a++) {
      for (let r = from; r < Math.min(to, count[a], k); r++) add(list, a, top[a * k + r], Math.round(score[a * k + r] * 1000) / 1000);
    }
  }
  return out;
}

/**
 * The layout's edges as atlasEdges gives them (atlas-layout.js): each node's top `neighbours`,
 * one edge per pair with the higher score, as { source, target, score } by atlas index, plus the
 * saved links with an end outside the table (they keep pulling as before). With `tagPull` 0 an
 * edge with a tag at either end (`tag[i]` set) is left out, as layoutAtlas leaves it.
 */
export function layoutEdges(ranking, { toTable }, { neighbours = ATLAS_DEFAULTS.neighbours, saved = [], tag = null, tagPull = 1 } = {}) {
  const { k, top, score, count } = ranking, n = toTable.length, best = new Map();
  const put = (a, b, s) => {
    if (tag && tagPull <= 0 && (tag[a] || tag[b])) return;
    const key = a < b ? a * n + b : b * n + a; if ((best.get(key) ?? -1) < s) best.set(key, s);
  };
  for (let a = 0; a < n; a++) for (let r = 0; r < Math.min(neighbours, count[a]); r++) put(a, top[a * k + r], score[a * k + r]);
  for (const [a, b, s] of saved) if (toTable[a] < 0 || toTable[b] < 0) put(a, b, s);
  return [...best].sort((x, y) => x[0] - y[0]).map(([key, s]) => ({ source: Math.floor(key / n), target: key % n, score: s }));
}

/**
 * A short warm settle from (`x`, `y`) over `edges`, with the full layout's forces (layoutAtlas)
 * under `cfg` (ATLAS_DEFAULTS with the layout settings over them): link pull by score (an edge
 * touching a tag, `tag[i]` set, times `cfg.tagPull`), charge, collisions and the wide pull to the
 * middle, from `cfg.warmAlpha`. Seeded, so the same input always gives the same spots.
 * Returns { x, y } (Float64Array) and the edges' score scale.
 */
export function settle({ x, y, weight, edges, cfg = ATLAS_DEFAULTS, ticks = TUNE_TICKS, tag = null }) {
  const nodes = Array.from(x, (_, i) => ({ index: i, x: x[i], y: y[i], weight: weight[i] }));
  const degree = new Uint16Array(x.length);
  for (const e of edges) { degree[e.source]++; degree[e.target]++; }
  const scale = scoreScale(edges.map((e) => e.score), cfg.scoreQuantile);
  const pull = cfg.tagPull ?? 1, pullOf = (l) => (tag && pull < 1 && (tag[l.source.index] || tag[l.target.index]) ? pull : 1);
  const sim = forceSimulation(nodes)
    .randomSource(lcg(cfg.seed))
    .velocityDecay(cfg.velocityDecay)
    .alpha(cfg.warmAlpha)
    .alphaDecay(1 - Math.pow(0.001, 1 / cfg.ticks))
    .force('link', forceLink(edges.map((e) => ({ ...e }))).distance(cfg.linkDistance)
      .strength((l) => pullOf(l) * shownScore(l.score, scale) / Math.min(degree[l.source.index] || 1, degree[l.target.index] || 1)))
    .force('charge', forceManyBody().strength(cfg.charge).theta(cfg.theta).distanceMax(cfg.chargeDistanceMax))
    .force('collide', forceCollide((d) => collisionRadius(d.weight, cfg)).iterations(cfg.collideIterations))
    .force('x', forceX(0).strength(cfg.gravity / (cfg.aspect || 1)))
    .force('y', forceY(0).strength(cfg.gravity * (cfg.aspect || 1)))
    .stop();
  sim.tick(ticks);
  return { x: Float64Array.from(nodes, (d) => d.x), y: Float64Array.from(nodes, (d) => d.y), scale };
}
