// What scoring reads of an entity, and where its evidence came from, as numbers to compare. Pure.
//
// Two entities whose signatures are what they were score as they did, against the same chance
// baselines: a signature covers every input of every signal, each value's rarity included, the
// candidate keys and what the pair rules read (tracks held, album, credits graph), and the names
// its reasons show. So an
// incremental run finds what an edit changed by comparing signatures with the last run's, and
// needs nothing else of the library as it was.
import { mix, settle, hashText } from './ties.js';
import { postingWeight, keysOf } from './candidates.js';
import { weightOf, nameOf } from './signals/_vector.js';
import { rarity, step } from './math.js';

const FIELDS = ['self', 'tags', 'genre', 'artists', 'labels', 'bpm', 'keys', 'year', 'contexts', 'sessions', 'people', 'relations', 'place', 'era', 'samples', 'members', 'wikiLinks', 'cocite', 'categories', 'reach', 'origins', 'names'];
export const FIELD_COUNT = FIELDS.length;
const AT = Object.fromEntries(FIELDS.map((f, i) => [f, i]));
/** The fields each sampled signal reads: when they are all as they were, so are its chance baselines. */
const READS = { tags: ['tags'], genre: ['genre'], artist: ['artists'], label: ['labels'], bpm: ['bpm'], key: ['keys'], year: ['year'], curation: ['contexts'], plays: ['sessions'],
  credits: ['people', 'artists'], place: ['place'], era: ['era'], 'wiki-cocite': ['cocite'], 'wiki-categories': ['categories'] };

const text = new Map();
const hashed = (s) => { let h = text.get(s); if (h === undefined) text.set(s, (h = hashText(s))); return h; };
const real = new Float64Array(1), words = new Int32Array(real.buffer);
const number = (h, x) => { real[0] = x ?? -1; return mix(mix(h, words[0]), words[1]); };

/** `signer(index, postings)(p) → Uint32Array(FIELD_COUNT)`. */
export function signer(index, postings) {
  text.clear();
  const placeRarity = (level, k) => rarity(index.factDf?.[level]?.get(k) ?? 2, index.factN?.place ?? 0);
  const person = (k) => mix(hashed(k), hashed(index.personNames?.get(k) ?? k));
  const circle = new Map(); // a person's co-credited people, by name
  const circleOf = (k) => {
    let h = circle.get(k);
    if (h === undefined) { h = 0; for (const n of index.people.get(k) || []) h = (h + settle(person(n))) | 0; circle.set(k, h); }
    return h;
  };
  return (p) => {
    const out = new Uint32Array(FIELD_COUNT);
    // Sums, so the order a map was filled in never shows.
    const add = (field, h) => { out[AT[field]] = (out[AT[field]] + settle(h)) >>> 0; };
    const values = (field, map, salt, w) => { for (const [k, v] of map || []) add(field, number(number(mix(hashed(String(k)), salt), v), w(k))); };
    const ids = (field, set, salt) => { for (const k of set || []) add(field, mix(hashed(String(k)), salt)); };
    add('self', mix(mix(hashed(p.type), p.lot), hashed(p.albumId || '')));
    ids('self', p.trackIds, 1);
    values('tags', p.tags, 1, weightOf('tags', index));
    values('genre', p.genreWords, 1, weightOf('genreWords', index));
    values('genre', p.parents, 2, weightOf('parents', index));
    values('artists', p.artists, 1, weightOf('artists', index));
    values('labels', p.labels, 1, weightOf('labels', index));
    values('bpm', p.bpm, 1, (bin) => rarity(index.bpmDf?.get(bin) || 0, index.bpmN));
    values('keys', p.keys, 1, () => 1);
    if (p.year != null) add('year', number(1, p.year));
    values('contexts', p.contexts, 1, (g) => index.contexts.get(g)?.weight ?? 0);
    values('sessions', p.sessions, 1, (s) => index.sessions.get(s)?.weight ?? 0);
    for (const k of p.people) add('people', mix(person(k), circleOf(k)));
    for (const r of p.relations || []) {
      add('relations', mix(mix(hashed(r.other), hashed(r.kind)), hashed(r.dir)));
      add('origins', mix(mix(hashed(r.other), hashed(r.kind)), hashed(`${r.origin.origin} ${r.origin.confirms}`)));
    }
    values('origins', p.acceptedTags, 1, () => 1);
    if (p.place) for (const level of ['city', 'region', 'country', 'code']) if (p.place[level]) add('place', number(mix(hashed(level), hashed(String(p.place[level]))), level === 'code' ? 1 : placeRarity(level, p.place[level])));
    if (p.era) add('era', hashed(JSON.stringify([p.era.begin, p.era.end, p.era.open])));
    for (const [id, c] of p.sampleLinks || []) add('samples', mix(hashed(id), hashed(`${c.samples},${c.sampledBy},${c.covers},${c.coveredBy}`)));
    ids('members', p.memberOf, 1); ids('members', p.memberList, 2);
    ids('wikiLinks', p.wikiOut, 1); ids('wikiLinks', p.wikiIn, 2);
    values('cocite', p.cocite, 1, weightOf('cocite', index));
    values('categories', p.categories, 1, weightOf('categories', index));
    // As the reasons spell them (signals' `explain`).
    const named = (key, name) => add('names', mix(hashed(String(key)), hashed(String(name))));
    named('', p.name);
    for (const feature of ['tags', 'labels', 'artists', 'genreWords', 'parents', 'cocite', 'categories']) for (const k of p[feature]?.keys() || []) named(k, nameOf(feature, k, index));
    for (const g of p.contexts.keys()) { const c = index.contexts.get(g); named(g, `${c?.name} ${c?.origin} ${c?.gig === true}`); }
    for (const [level, name] of Object.entries(p.place?.names || {})) named(level, name);
    for (const key of keysOf(p)) add('reach', mix(hashed(key), postingWeight(postings, key)));
    return out;
  };
}

/** What every pair reads of the library as a whole: when it moves, so does every score. */
export const wholeOf = (index) => `${step(index.n)}`;

export const sameSignature = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Which chance baselines may have moved, given each changed entity's `[type, was, is]` (signatures,
 * either may be null): `(signal, typeA, typeB) → boolean`, true where the signal reads something
 * that changed in an entity of either type.
 */
export function baselinesMoved(changes) {
  const moved = new Set(), at = (sig, f) => sig?.[AT[f]] ?? 0;
  for (const [type, was, is] of changes) for (const [signal, fields] of Object.entries(READS)) {
    const key = `${signal}|${type}`;
    if (moved.has(key)) continue;
    // An entity that came, went or drew another lot has another place in the sample of every signal it carries.
    const other = !was || !is || at(was, 'self') !== at(is, 'self');
    if (fields.some((f) => at(was, f) !== at(is, f) || (other && (at(was, f) || at(is, f))))) moved.add(key);
  }
  return (signal, a, b) => moved.has(`${signal}|${a}`) || moved.has(`${signal}|${b}`);
}
