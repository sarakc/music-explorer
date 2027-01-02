// Tune's backend over a visitor's own map (visitor tune spec, Parts 2, 3 and 5): the same panel
// as the app's (graph/tuner.js), answered from the stored map and the serving worker. The
// likeness table, its baselines and the coverage go to the tuner worker in `init`; nothing is
// fetched. No named tunings, no Render, no Layout; only the signals and caps the table has.
import { SHARED_DEFAULTS, mergeConfigOver } from '../similarity/config.js';
import { SIGNALS } from '../similarity/signals/index.js';
import { replaceMap } from './visitor-store.js';

const STORAGE = 'Browser storage is unavailable.';
const same = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 1e-9;

/**
 * What Keep stores: the panel's effective settings where they differ from the defaults' (a muted
 * signal is 0), as { weights, groupCaps, priorWeight }; {} at the defaults.
 */
export function tuningOf(effective, defaults) {
  const out = {};
  for (const [id, w] of Object.entries(effective.weights || {})) if (!same(w, defaults.weights?.[id])) (out.weights ||= {})[id] = w;
  for (const [g, c] of Object.entries(effective.groupCaps || {})) if (!same(c, defaults.groupCaps?.[g])) (out.groupCaps ||= {})[g] = c;
  if (!same(effective.priorWeight, defaults.priorWeight)) out.priorWeight = effective.priorWeight;
  return out;
}

/** Keep's progress as the readout's state word. */
export const keepWord = ({ step, done, total }) => (step === 'layout' ? 'laying out' : total ? `scoring · ${done.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}` : 'scoring');

/** The Blend caps a table's signals reach: an engine group holding one of them. */
export function capsOf(signals) {
  const have = new Set(signals);
  return [...new Set(SIGNALS.filter((sig) => have.has(sig.id) && sig.group).map((sig) => sig.group))];
}

/** Does this map hold a table Tune can work on? */
export const tunableMap = (map) => Boolean(map?.likeness?.nodes?.length && map.likeness.signals?.length && map.baselineRows);

/**
 * visitorTune({ source, ask, save }) => a Tune backend (tune-server.js has the shape), or null when
 * the map has no table. `source` is the visitor source (its `map`, `replace`); `ask(what, args,
 * { onProgress, onError })` the serving worker; `save(map)` stores a kept map (replaceMap).
 */
export function visitorTune({ source, ask, save = replaceMap }) {
  if (!tunableMap(source?.map)) return null;
  const signals = [...source.map.likeness.signals];
  let coverage = null, coverageFor = null;
  const coverageOfMap = (map) => {
    if (coverageFor !== map) { coverageFor = map; coverage = Promise.resolve(ask('coverage', { signals: map.likeness.signals })).then((c) => c || {}); }
    return coverage;
  };
  return {
    named: false, layout: false, view: false, signals, caps: capsOf(signals),
    probe: async () => tunableMap(source.map),
    async config() {
      const config = mergeConfigOver(SHARED_DEFAULTS, source.map.tuning || {});
      return { config, defaults: mergeConfigOver(SHARED_DEFAULTS, {}), layout: null, layoutDefaults: null };
    },
    tunings: async () => [],
    async source() {
      const map = source.map;
      return { table: map.likeness, baselines: map.baselineRows, coverage: await coverageOfMap(map), run: map.atlas?.meta?.layoutRun ?? null };
    },
    /**
     * Keep: the serving worker rescores under the tuning; the map is stored whole, then answered
     * from, and the view takes it. Defaults kept stores no tuning. A failure leaves the stored map.
     */
    async keep({ effective, defaults }, { status, saved, reload }) {
      const map = source.map, tuning = tuningOf(effective, defaults);
      let failure = null;
      status('scoring');
      const next = await ask('keep', { tuning, atlas: map.atlas, file: map.file, createdAt: map.createdAt, profile: map.profile ?? null }, { onProgress: (m) => status(keepWord(m)), onError: (e) => { failure = e; } });
      if (!next) throw new Error(failure || 'Keep failed');
      if (!(await save(next))) throw new Error(STORAGE);
      await ask('tuning', { tuning: next.tuning ?? null });
      source.replace(next);
      saved({ config: mergeConfigOver(SHARED_DEFAULTS, next.tuning || {}), layout: null });
      await reload();
    },
  };
}
