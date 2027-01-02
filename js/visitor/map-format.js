// A visitor's map as it is posted from the worker and kept in the browser:
//   VisitorMap = { format, engine, file: { name, size }, createdAt, stores, names,
//     neighbours: NeighbourTable, atlas: { meta, positions, subgenres },
//     likeness: LikenessTable | null, baselineRows, profile, choices, tuning? }
// `profile` is how the file was read (the import profile), `choices` the playlist
// choices scored with. `tuning` ({ weights, groupCaps, priorWeight }, only what differs from
// the shared defaults) is what Tune's Keep stored; absent, the map is scored under the defaults.
// The file's source records are kept beside the map, under their own key (visitor-store.js),
// so the map loads without them. `format` is this shape's version, `engine` the engine's: a
// map from another of either is dropped and the file opened again.
import { ENGINE_VERSION } from '../similarity/config.js';
import { packNeighbours, atlasOfRun, createMemoryStore } from '../similarity/memory-store.js';

export const MAP_FORMAT = 2;

/** The memory store over a map (`satellites`: id => value or Promise). */
export const storeOfMap = (map, satellites = () => null) =>
  createMemoryStore({ names: new Map(map.names), neighbours: map.neighbours, atlas: map.atlas, satellites });

/**
 * packMap(run, stores, file, { createdAt, profile, choices, layoutRun, tuning }) =>
 * VisitorMap, from fullRun's result. A Keep passes the next `layoutRun` and its `tuning`.
 */
export function packMap(run, stores, file, { createdAt = Date.now(), profile = null, choices = {}, layoutRun = 1, tuning = null } = {}) {
  const map = {
    format: MAP_FORMAT, engine: ENGINE_VERSION, file: { name: String(file?.name ?? ''), size: Number(file?.size) || 0 }, createdAt,
    stores, names: run.names, neighbours: packNeighbours(run.rows), atlas: atlasOfRun(run.atlas, { layoutRun, createdAt }),
    likeness: run.likeness ?? null, baselineRows: run.baselineRows, profile, choices,
    ...(tuning && Object.keys(tuning).length ? { tuning } : {}),
  };
  return map;
}

/** The typed arrays' buffers, to transfer a map instead of copying it. */
export function transferables(map) {
  const out = new Set();
  for (const part of [map.neighbours, map.likeness]) {
    if (!part) continue;
    for (const v of Object.values(part)) if (ArrayBuffer.isView(v)) out.add(v.buffer);
  }
  return [...out];
}
