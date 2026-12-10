// A kept profile against a new file of its shape (Import Wizard, Part 4 › A kept
// profile): what changed since it was kept. A file with no change reads under it
// with no proposal; any change opens the wizard on that row.
import { shapeOf } from './profile.js';
import { shapeAgrees } from './field-names.js';
/** The key a profile is kept under: its shape, as `kind:fields`. */
export const shapeKey = (shape) => `${shape?.kind ?? ''}:${shape?.fields ?? ''}`;

/** The source fields that hold a value on at least one record. */
export const filledFields = (measures) => Object.entries(measures?.fields ?? {}).filter(([, m]) => m.filled > 0).map(([f]) => f);

/** Every source field a profile reads. */
export function fieldsRead(profile) {
  const read = new Set();
  for (const t of Object.values(profile?.targets ?? {})) {
    for (const s of Array.isArray(t) ? t : t ? [t] : []) for (const f of [].concat(s.from ?? [], s.sub ?? [])) read.add(f);
  }
  return read;
}

// Targets whose reading has a shape a field can stop holding.
const SHAPED = ['year', 'bpm', 'key', 'added', 'lastPlayed', 'plays', 'length', 'path'];

/** The shaped targets whose field holds the target's shape under `measures`. */
export function fittingTargets(profile, measures) {
  return SHAPED.filter((t) => {
    const f = profile?.targets?.[t]?.from?.[0];
    return f && measures?.fields?.[f]?.filled > 0 && shapeAgrees(t, measures.fields[f]);
  });
}

/** What is kept for a shape: the profile, the fields filled and the targets that fit when it was kept. */
export const keptRecord = (profile, measures) => ({ key: shapeKey(profile.shape), profile, filled: filledFields(measures), fits: fittingTargets(profile, measures) });

/**
 * keptChanges({ profile, filled, fits }, source, measures) => { gained: field[], lost: field[], unfit: target[], any }
 * `gained`: fields filled now, empty when the profile was kept, and read by nothing;
 * `lost`: fields the profile reads that were filled then and are empty now; `unfit`:
 * targets whose field held the target's shape then and no longer does (a key column
 * that is no longer key notation). A profile for another shape has every field lost.
 */
export function keptChanges(kept, source, measures) {
  const { profile } = kept;
  const read = fieldsRead(profile);
  const now = new Set(filledFields(measures));
  if (shapeKey(profile.shape) !== shapeKey(shapeOf(source))) return { gained: [], lost: [...read], unfit: [], any: true };
  const before = new Set(kept.filled ?? [...now]);
  const gained = [...now].filter((f) => !before.has(f) && !read.has(f) && f !== source.playlistField);
  const lost = [...read].filter((f) => !now.has(f) && before.has(f));
  const fitNow = new Set(fittingTargets(profile, measures));
  const unfit = (kept.fits ?? []).filter((t) => SHAPED.includes(t) && !fitNow.has(t));
  return { gained, lost, unfit, any: gained.length + lost.length + unfit.length > 0 };
}
