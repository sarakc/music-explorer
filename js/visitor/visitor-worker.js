// The visitor's map, worked out off the main thread. Modes:
//   build: { type: 'build', file, wizard, kept?, tuning? } → progress ({ type: 'progress', step: 'reading' |
//     'scoring' | 'layout', done, total }), then, for a file that is not settled while the
//     wizard can be drawn, { type: 'proposal', intro } and the wizard's questions
//     ({ type: 'wizard', … } → { type: 'wizard-reply', … }) until { type: 'use-profile', profile,
//     choices }; then { type: 'tracks', count, parts } once mapped, and { type: 'built', map,
//     source, kept } (the map's typed arrays transferred) or { type: 'error', code, message }
//     (a VisitorError's or ImportError's code, else 'failed'). The profiles kept by shape
//     come from this browser's storage unless `kept` is given. `tuning` is Tune's kept tuning,
//     scored under and stored in the map.
//   adjust: { type: 'adjust', source, profile, choices, file, tuning? } → { type: 'proposal', intro }
//     over the stored source records, then as build from 'use-profile' (the tuning kept).
//   serve: { type: 'serve', stores, baselineRows, choices, tuning? } → { type: 'ready' }; then
//     { type: 'ask', reqId, what: 'satellites' | 'why' | 'coverage', args } → { type: 'reply', reqId, value }.
//     coverage: { signals } → each signal's share of the map nodes it covers (Tune's thin rule).
//     keep: { tuning, atlas, file, createdAt, profile } → { type: 'progress', reqId, step,
//     done, total }…, then the map rescored under the tuning (Tune's Keep, visitor tune spec
//     Part 4), its typed arrays transferred. tuning: { tuning } → true, and `why` answers under
//     it from then on (asked once the kept map is stored).
//   shard: a build's scoring is spread over shard workers of this same module
//     (sharded-run.js), past SHARD_MIN tracks with more than one core to spare.
// Everything stays in this browser: the worker makes no request.
import { readFile, hasTitleAndArtist } from './read-library.js';
import { visitorStores, visitorNodeId } from './visitor-rows.js';
import { packMap, transferables, stepsInput } from './map-format.js';
import { measureSource } from '../import/measure.js';
import { proposeProfile } from '../import/propose.js';
import { keptRecord } from '../import/kept-profile.js';
import { createWizardModel } from '../import/wizard-model.js';
import { answerWizard, wizardIntro } from '../import/wizard-backend.js';
import { fullRun, prepare, why, satellites } from '../similarity/run.js';
import { computeBaselines, compileBaselines } from '../similarity/baselines.js';
import { SHARED_DEFAULTS, mergeConfigOver } from '../similarity/config.js';
import { computeSteps } from '../similarity/atlas-steps.js';
import { coverageOf } from '../similarity/likeness.js';
import { shardedRun, shardHandler } from './sharded-run.js';
import { VisitorError } from './visitor-error.js';
import { loadKept as loadKeptProfiles } from './visitor-store.js';

/** A library this size or larger is scored across shard workers. */
export const SHARD_MIN = 3_000;

/** The playlist choices a visitor's map keeps (the wizard's Playlists tab). */
export const CHOICE_KEYS = Object.freeze(['excludedPlaylistFolders', 'excludedPlaylists', 'includedPlaylists']);
const choicesOf = (c) => Object.fromEntries(CHOICE_KEYS.filter((k) => Array.isArray(c?.[k]) && c[k].length).map((k) => [k, c[k].map(String)]));
/**
 * The engine's config for a visitor's map: the shared defaults, the map's playlist choices and
 * Tune's kept tuning ({ weights, groupCaps, priorWeight }).
 */
export const visitorConfig = (choices = {}, tuning = null) => mergeConfigOver(SHARED_DEFAULTS, { ...choicesOf(choices), ...(tuning || {}) });
const tuningOf = (t) => (t && Object.keys(t).length ? t : null);
/** The map's nodes (artists, labels and tags): the likeness table's. */
const mapNodes = (state) => { const types = new Set(state.atlas.types), out = []; for (const p of state.index.entities.values()) if (types.has(p.type)) out.push(p.id); return out; };
const clock = () => globalThis.performance.now();
/** Shards for a build: a core is left for the page, and at most 3, like the server. */
export const shardCount = (cores = globalThis.navigator?.hardwareConcurrency) => Math.max(1, Math.min((Number(cores) || 1) - 1, 3));
const spawnShard = () => new Worker(new URL('./visitor-worker.js', import.meta.url), { type: 'module' });
const codeOf = (err) => (err?.name === 'VisitorError' || err?.name === 'ImportError' ? err.code : 'failed');

/**
 * The worker's message handler, posting with `post(message, transfer)`. `run`
 * stands in for the run in tests; `parts` and `spawn` set the shards; `loadKept` reads
 * the kept profiles.
 */
export function createHandler(post, { run = null, parts = shardCount(), spawn = spawnShard, loadKept = loadKeptProfiles } = {}) {
  let served = null;
  let pending = null; // { source, measures, file, model } while the wizard is open
  const shard = shardHandler(post, post);
  const fail = (err) => post({ type: 'error', code: codeOf(err), message: err?.message || String(err) });

  async function score(source, measures, profile, choices, file, tuning = null) {
    if (!hasTitleAndArtist(profile)) throw new VisitorError('not-a-library', 'No field reads as a title and an artist.');
    const { stores, skipped } = visitorStores(source, profile);
    if (skipped) console.info(`[visitor] ${skipped} rows skipped (no title or no artist).`);
    const count = stores.tracks.length;
    const sharded = !run && parts > 1 && count >= SHARD_MIN;
    post({ type: 'tracks', count, parts: sharded ? parts : 1 });
    post({ type: 'progress', step: 'scoring', done: 0, total: 0 });
    const cfg = visitorConfig(choices, tuning);
    const options = {
      likeness: true, now: clock,
      onProgress: (done, total) => post({ type: 'progress', step: 'scoring', done, total }),
      onStep: () => post({ type: 'progress', step: 'layout', done: 0, total: 0 }),
    };
    const result = run ? run(stores, cfg, options)
      : sharded ? await shardedRun(stores, cfg, { ...options, parts, spawn })
        : fullRun(stores, cfg, options);
    if (result.atlas?.error) throw new Error(`layout failed: ${result.atlas.error}`);
    const map = packMap(result, stores, file, (store) => computeSteps(stepsInput(store)), { profile, choices: choicesOf(choices), tuning: tuningOf(tuning) });
    post({ type: 'built', map, source, kept: keptRecord(profile, measures) }, transferables(map));
  }

  const modelOf = (source) => createWizardModel(source, { locator: (n) => visitorNodeId(source.format, n.id) });

  async function build(file, { kept = null, wizard = true, tuning = null } = {}) {
    pending = null;
    try {
      if (!kept) kept = await loadKept().catch(() => []);
      const read = await readFile(file, { kept, onProgress: (done, total) => post({ type: 'progress', step: 'reading', done, total }) });
      if (read.settled || !wizard) { await score(read.source, read.measures, read.profile, {}, file, tuning); return; }
      pending = { source: read.source, measures: read.measures, file, tuning, model: modelOf(read.source) };
      post({ type: 'proposal', intro: wizardIntro({ fileName: file?.name ?? '', ...read }) });
    } catch (err) { fail(err); }
  }

  function adjust({ source, profile, choices = {}, file, tuning = null }) {
    try {
      const measures = measureSource(source);
      const proposal = proposeProfile(source, { measures });
      pending = { source, measures, file, tuning, model: modelOf(source) };
      post({ type: 'proposal', intro: wizardIntro({ fileName: file?.name ?? '', source, measures, proposal, profile, from: 'map', choices }) });
    } catch (err) { fail(err); }
  }

  async function importWith(profile, choices) {
    if (!pending) { fail(new Error('no file is open')); return; }
    const { source, measures, file, tuning } = pending;
    pending = null;
    try { await score(source, measures, profile, choices, file, tuning); } catch (err) { fail(err); }
  }

  function serve(stores, baselineRows, choices, tuning = null) {
    const cfg = visitorConfig(choices, tuning);
    const state = prepare(stores, cfg);
    const rows = baselineRows ?? computeBaselines(state.index, cfg);
    served = { stores, state, cfg, choices: choicesOf(choices), baselineRows: rows, baselines: compileBaselines(rows) };
    post({ type: 'ready' });
  }
  // Tune's Keep: the build again from its scoring step, under the tuning, on the index and
  // baselines this worker holds (weights change neither), laid out warm with the hues held.
  async function keep({ reqId, args = {} }) {
    try {
      if (!served) throw new Error('not serving');
      const { tuning = null, atlas = null, file = null, createdAt, profile = null } = args;
      const cfg = visitorConfig(served.choices, tuning), { stores, state } = served;
      const sharded = !run && parts > 1 && (stores.tracks?.length || 0) >= SHARD_MIN;
      const options = {
        likeness: true, now: clock, state, baselineRows: served.baselineRows,
        previous: { positions: new Map((atlas?.positions || []).map((p) => [p.id, p])), version: atlas?.meta?.layoutVersion ?? null },
        hues: (atlas?.subgenres || []).map((g) => [g.name, g.hue]),
        onProgress: (done, total) => post({ type: 'progress', reqId, step: 'scoring', done, total }),
        onStep: () => post({ type: 'progress', reqId, step: 'layout', done: 0, total: 0 }),
      };
      const result = run ? run(stores, cfg, options)
        : sharded ? await shardedRun(stores, cfg, { ...options, parts, spawn })
          : fullRun(stores, cfg, options);
      if (result.atlas?.error) throw new Error(`layout failed: ${result.atlas.error}`);
      const map = packMap(result, stores, file, (store) => computeSteps(stepsInput(store)), { createdAt, layoutRun: (atlas?.meta?.layoutRun ?? 1) + 1, tuning: tuningOf(tuning), profile, choices: served.choices });
      post({ type: 'reply', reqId, value: map }, transferables(map));
    } catch (err) { post({ type: 'reply', reqId, value: null, error: err?.message || String(err) }); }
  }
  function ask({ reqId, what, args = {} }) {
    if (what === 'keep') return keep({ reqId, args });
    let value = null;
    try {
      if (!served) throw new Error('not serving');
      if (what === 'satellites') value = satellites(served.state, args.id);
      else if (what === 'why') value = why(served.state, args.a, args.b, served.cfg, served.baselines);
      else if (what === 'tuning') { served.cfg = visitorConfig(served.choices, args.tuning); value = true; }
      else if (what === 'coverage') value = coverageOf(served.state.index, mapNodes(served.state), args.signals || []);
      else throw new Error(`unknown question: ${what}`);
      post({ type: 'reply', reqId, value });
    } catch (err) { post({ type: 'reply', reqId, value: null, error: err?.message || String(err) }); }
  }
  return async (msg) => {
    if (msg?.type === 'build') return build(msg.file, msg);
    if (msg?.type === 'adjust') return adjust(msg);
    if (msg?.type === 'use-profile') return importWith(msg.profile, msg.choices);
    if (msg?.type === 'wizard') return answerWizard(pending?.model, msg, post);
    if (msg?.type === 'serve') return serve(msg.stores, msg.baselineRows, msg.choices, msg.tuning);
    if (msg?.type === 'ask') return ask(msg);
    if (msg?.type === 'shard' || msg?.type === 'shard-score' || msg?.type === 'shard-likeness') return shard(msg);
  };
}

// In a worker, `self` posts back to the page.
const scope = globalThis.self;
if (scope && typeof scope.postMessage === 'function' && typeof globalThis.document === 'undefined') {
  const handle = createHandler((m, transfer) => scope.postMessage(m, transfer || []));
  scope.onmessage = (e) => handle(e.data);
}
