// How the Import Wizard's sheet asks for what it shows. The sheet calls a backend
// (summary, sample, differs, tagsOf, playlists), each answering a Promise; the model
// (wizard-model.js) answers in this thread, or in a worker that holds the records.
import { NOT_READ_MIN } from './thresholds.js';
import { shapeOf } from './profile.js';

const WHAT = ['summary', 'sample', 'differs', 'tagsOf', 'playlists'];

/** A backend over a model in this thread. */
export function localBackend(model) {
  const out = {};
  for (const w of WHAT) out[w] = async (...args) => model[w](...args);
  return out;
}

/**
 * The worker's side: answers `{ type: 'wizard', reqId, what, args }` from a model with
 * `{ type: 'wizard-reply', reqId, value }` (or `error`). Returns true for a wizard message.
 */
export function answerWizard(model, msg, post) {
  if (msg?.type !== 'wizard') return false;
  try {
    if (!model || !WHAT.includes(msg.what)) throw new Error(`no answer for ${msg.what}`);
    post({ type: 'wizard-reply', reqId: msg.reqId, value: model[msg.what](...(msg.args ?? [])) });
  } catch (err) { post({ type: 'wizard-reply', reqId: msg.reqId, value: null, error: err?.message || String(err) }); }
  return true;
}

/**
 * The page's side over a worker: `{ backend, handle(msg) }`; `handle` takes the worker's
 * messages and returns true for a wizard reply.
 */
export function workerBackend(worker) {
  let next = 0;
  const waiting = new Map();
  const ask = (what) => (...args) => new Promise((resolve, reject) => {
    const reqId = next++;
    waiting.set(reqId, { resolve, reject });
    worker.postMessage({ type: 'wizard', reqId, what, args });
  });
  const backend = Object.fromEntries(WHAT.map((w) => [w, ask(w)]));
  const handle = (msg) => {
    if (msg?.type !== 'wizard-reply' || !waiting.has(msg.reqId)) return false;
    const { resolve, reject } = waiting.get(msg.reqId);
    waiting.delete(msg.reqId);
    if (msg.error) reject(new Error(msg.error)); else resolve(msg.value);
    return true;
  };
  return { backend, handle };
}

/**
 * What the sheet opens on, as plain data (it crosses from a worker):
 *   { fileName, format, tracks, shape, fields: [{ name, filledShare, isText }], playlistField,
 *     notReadMin, hasPlaylists, profile, from, marks, tagSources, keptWords, choices }
 * `marks` are the proposal's for its own profile; for a kept profile every target is
 * decided, but the ones whose field changed (`changes`) are a guess.
 */
export function wizardIntro({ fileName = '', source, measures, proposal, profile, from = 'proposal', changes = null, choices = {} }) {
  const fields = source.fields.map((name) => ({ name, filledShare: measures.fields[name]?.filledShare ?? 0, isText: Boolean(measures.fields[name]?.isText) }));
  let marks = { ...proposal.marks };
  if (from !== 'proposal') {
    marks = {};
    for (const [t, v] of Object.entries(profile.targets)) marks[t] = (Array.isArray(v) ? v.length : v) ? 'sure' : 'none';
    for (const t of changes?.unfit ?? []) marks[t] = 'guess';
    for (const [t, v] of Object.entries(profile.targets)) {
      for (const s of Array.isArray(v) ? v : v ? [v] : []) if ([].concat(s.from ?? [], s.sub ?? []).some((f) => changes?.lost?.includes(f))) marks[t] = 'guess';
    }
  }
  const inProfile = (s) => (profile.targets.tags ?? []).some((t) => t.from === s.from && t.read === s.read);
  return {
    fileName, format: source.format, tracks: source.records.length, shape: shapeOf(source), fields,
    playlistField: source.playlistField ?? null, notReadMin: NOT_READ_MIN, hasPlaylists: (source.playlists ?? []).length > 0,
    profile, from, marks,
    tagSources: (proposal.tagSources ?? []).filter((s) => !s.on && !inProfile(s)).map(({ on, ...s }) => s),
    keptWords: proposal.keptWords ?? [], gained: changes?.gained ?? [], choices,
  };
}
