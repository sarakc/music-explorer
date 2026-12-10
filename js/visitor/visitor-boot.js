// A `?src=yours` page's source: the stored map, answered in this browser, with a
// worker serving what needs the engine's index (satellites, why). Null when no
// map is stored (the page then boots the snapshot and opens the sheet).
import { loadMap } from './visitor-store.js';
import { createVisitorSource } from './visitor-source.js';
import { visitorTune } from './visitor-tune.js';

const spawnWorker = () => new Worker(new URL('./visitor-worker.js', import.meta.url), { type: 'module' });

/**
 * `ask(what, args, { onProgress })` over a worker in serve mode; replies are matched by reqId.
 * It resolves the value, or null; `onProgress` hears a long question's progress (Keep's), and
 * `onError` its failure's message.
 */
export function serveAsk(worker, map) {
  let next = 0;
  const waiting = new Map();
  worker.onmessage = (e) => {
    const msg = e.data;
    const wait = waiting.get(msg?.reqId);
    if (!wait) return;
    if (msg.type === 'progress') { wait.onProgress?.(msg); return; }
    if (msg.type !== 'reply') return;
    if (msg.error) wait.onError?.(msg.error);
    wait.done(msg.value ?? null);
    waiting.delete(msg.reqId);
  };
  worker.onerror = (e) => {
    console.error('[visitor] the map worker failed:', e?.message || e);
    for (const wait of waiting.values()) { wait.onError?.(e?.message || 'The map worker stopped.'); wait.done(null); }
    waiting.clear();
  };
  worker.postMessage({ type: 'serve', stores: map.stores, baselineRows: map.baselineRows, choices: map.choices ?? {}, tuning: map.tuning ?? null });
  return (what, args, { onProgress, onError } = {}) => new Promise((done) => {
    const reqId = next++;
    waiting.set(reqId, { done, onProgress, onError });
    worker.postMessage({ type: 'ask', reqId, what, args });
  });
}

/** openVisitorSource() => Promise<source | null>; the source's `tune` is Tune's backend (null without a table). */
export async function openVisitorSource({ load = loadMap, spawn = spawnWorker } = {}) {
  const map = await load();
  if (!map) return null;
  const ask = serveAsk(spawn(), map);
  const source = createVisitorSource({ map, ask });
  source.tune = visitorTune({ source, ask });
  return source;
}
