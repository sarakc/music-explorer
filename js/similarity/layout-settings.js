// The layout settings Tune can change (atlas tuner spec, phase 3: the layout group): their
// ranges, validation and merge over ATLAS_DEFAULTS. Saved by Keep in `settings` › `atlas_config`,
// outside the similarity config hash: a change never rescores, and the next full run's layout
// reads it. Shared by the server (validation, the scheduler) and the tuner.
import { ATLAS_DEFAULTS } from './atlas-config.js';
import { configHash } from './config.js';

/** Each setting's range and step. `charge` is negative; Tune shows it as Spacing, its size. */
export const LAYOUT_RANGES = Object.freeze({
  linkDistance: Object.freeze({ min: 4, max: 72, step: 1 }),
  charge: Object.freeze({ min: -72, max: 0, step: 1 }),
  gravity: Object.freeze({ min: 0, max: 0.06, step: 0.001 }),
  neighbours: Object.freeze({ min: 4, max: 16, step: 1, integer: true }),
  scoreQuantile: Object.freeze({ min: 0.5, max: 1, step: 0.01 }),
  tagPull: Object.freeze({ min: 0, max: 1, step: 0.05 }),
});
export const LAYOUT_KEYS = Object.freeze(Object.keys(LAYOUT_RANGES));

/** The settings' defaults: ATLAS_DEFAULTS' values. */
export const LAYOUT_DEFAULTS = Object.freeze(Object.fromEntries(LAYOUT_KEYS.map((k) => [k, ATLAS_DEFAULTS[k]])));

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Layout overrides as stored or sent: { ok, errors, value } with only known keys in range.
 * Unknown keys are refused; null or undefined is no overrides.
 */
export function validateLayout(obj) {
  const errors = [], value = {};
  if (obj == null) return { ok: true, errors, value };
  if (!isObject(obj)) return { ok: false, errors: ['layout must be an object'], value };
  for (const [key, v] of Object.entries(obj)) {
    const r = LAYOUT_RANGES[key];
    if (!r) { errors.push(`unknown layout setting: ${key}`); continue; }
    if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max) errors.push(`${key} must be a number from ${r.min} to ${r.max}`);
    else if (r.integer && !Number.isInteger(v)) errors.push(`${key} must be a whole number`);
    else value[key] = v;
  }
  return { ok: !errors.length, errors, value };
}

/** The six settings in effect under `overrides` (stored values that no longer validate are dropped). */
export function mergeLayout(overrides) {
  return { ...LAYOUT_DEFAULTS, ...(isObject(overrides) ? validateLayout(overrides).value : {}) };
}

/** Do two layouts agree on every setting (missing ones read as the defaults)? */
export function sameLayout(a, b) {
  return LAYOUT_KEYS.every((k) => Math.abs((a?.[k] ?? LAYOUT_DEFAULTS[k]) - (b?.[k] ?? LAYOUT_DEFAULTS[k])) < 1e-9);
}

/** Is a node id a tag's (`tag:…`)? Tag pull acts on the layout edges that touch one. */
export const isTagId = (id) => String(id).startsWith('tag:');

/**
 * The pull on a layout edge between `a` and `b` (tags or not) under tag pull `pull`: 1 when
 * neither is a tag, else `pull`. At 0 the edge is not laid out at all.
 */
export const edgePull = (aIsTag, bIsTag, pull = 1) => (aIsTag || bIsTag ? pull : 1);

/**
 * Edges ({ a, b, score } by id) as tag pull leaves them for the step order: an edge touching a
 * tag has its score times `pull`, and at 0 it goes.
 */
export function tagPulled(edges, pull = 1) {
  if (pull >= 1) return edges;
  const out = [];
  for (const e of edges) {
    const p = edgePull(isTagId(e.a), isTagId(e.b), pull);
    if (p <= 0) continue;
    out.push(p === 1 ? e : { ...e, score: e.score * p });
  }
  return out;
}

/**
 * What a render was made under: the config hash of `cfg`, and with a layout away from the
 * defaults its settings too, so a render goes stale when either changes (and one from before
 * the layout group, under the defaults, keeps its hash).
 */
export function renderHash(cfg, layout) {
  const hash = configHash(cfg);
  if (sameLayout(layout, LAYOUT_DEFAULTS)) return hash;
  return `${hash}.${LAYOUT_KEYS.map((k) => layout?.[k] ?? LAYOUT_DEFAULTS[k]).join(',')}`;
}
