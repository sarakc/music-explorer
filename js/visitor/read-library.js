// A visitor's library file, read by the import reader (web/js/import/): its source
// records, their measures and the proposed profile, or the profile kept for its shape
// in this browser. The format comes from the file's content, never its name.
import { readSource, detectFormat } from '../import/read-source.js';
import { measureSource } from '../import/measure.js';
import { proposeProfile } from '../import/propose.js';
import { validateProfile, shapeOf } from '../import/profile.js';
import { keptChanges, shapeKey } from '../import/kept-profile.js';
import { DEFAULT_KEPT_WORDS } from '../import/kept-words.js';
import { visitorStores } from './visitor-rows.js';
import { VisitorError } from './visitor-error.js';

export { detectFormat };

/**
 * More tracks than this is too large to map in a browser. Measured in Chrome on
 * synthetic libraries (server/scripts/visitor-synthetic.js, 8 cores, 3 shards): 30,000
 * tracks peak at 2.4 GB in the building worker (4.9 GB for the whole tab); 60,000 ran the
 * tab out of memory while scoring. The file's source records are held beside the map
 * (for Adjust reading…): for 30,000 synthetic Rekordbox tracks of 13 to 26 attributes
 * they take 17 to 25 MB of heap, and their copy to the page about 19 to 29 MB (Node's V8,
 * after GC). Against the peak above the limit stands; the peak was not measured again
 * in Chrome.
 */
export const MAX_TRACKS = 30_000;

/**
 * readFile(file: Blob, { onProgress, kept: keptRecord[], keptWords }) =>
 *   Promise<{ format, source, measures, proposal, profile, from: 'kept' | 'proposal', changes, settled }>
 * The profile kept for the file's shape when there is one, else the proposal's. Settled:
 * a kept profile with nothing changed, or a settled proposal. Throws ImportError
 * ('not-a-library', 'no-tracks', 'too-large', 'cut-short', 'encoding', 'failed').
 */
export async function readFile(file, { onProgress, kept = [], keptWords = DEFAULT_KEPT_WORDS } = {}) {
  const source = await readSource(file, { maxTracks: MAX_TRACKS, onProgress });
  const measures = measureSource(source);
  const proposal = proposeProfile(source, { keptWords, measures });
  const key = shapeKey(shapeOf(source));
  const record = kept.find((k) => k && shapeKey(k.profile?.shape) === key && !validateProfile(k.profile).length);
  if (record) {
    const changes = keptChanges(record, source, measures);
    return { format: source.format, source, measures, proposal, profile: record.profile, from: 'kept', changes, settled: !changes.any };
  }
  return { format: source.format, source, measures, proposal, profile: proposal.profile, from: 'proposal', changes: null, settled: proposal.settled };
}

/** Whether a profile can make rows: Title and Artist each have a source. */
export const hasTitleAndArtist = (profile) => Boolean(profile?.targets?.title?.from?.length && profile?.targets?.artist?.from?.length);

/**
 * readLibrary(file: Blob, { onProgress, kept, keptWords }) =>
 *   Promise<{ format, stores, skipped, report, ...readFile's }>
 * The file read under the profile readFile picks, guesses as proposed. Throws VisitorError
 * 'not-a-library' when no field reads as Title or Artist, and readFile's ImportErrors.
 */
export async function readLibrary(file, opts = {}) {
  const read = await readFile(file, opts);
  if (!hasTitleAndArtist(read.profile)) throw new VisitorError('not-a-library', 'No field reads as a title and an artist.');
  return { ...read, ...visitorStores(read.source, read.profile, { keptWords: opts.keptWords }) };
}
