// What the Import Wizard shows, worked out from a read source and a profile: the
// result on one track, the tags and genres the profile gives, the parts left out, the
// words Unified keeps, and the playlists the map would count. Pure; it runs where the
// source records are (a visitor's worker, or the page), and the sheet asks it through
// a backend (wizard-backend.js).
import { mapTrack } from './map-track.js';
import { mapLibrary } from './map-library.js';
import { tagParts, passesGuard } from './read-tags.js';
import { readGenre } from './read-genre.js';
import { isBlank } from './read-values.js';
import { DEFAULT_KEPT_WORDS, keptWordOf, reservedChoice } from './kept-words.js';
import { buildIndex } from '../similarity/profiles.js';
import { SHARED_DEFAULTS, mergeConfigOver } from '../similarity/config.js';

const asText = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
/** The first source field of a target with a value on this record, and that value. */
function written(record, t) {
  for (const f of t?.from ?? []) { const v = asText(record.values?.[f]); if (!isBlank(v)) return { field: f, text: v }; }
  return { field: null, text: '' };
}

const clock = (secs) => { const s = Math.round(secs); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** A target's result on a row, as the wizard shows it. */
function shown(target, row) {
  switch (target) {
    case 'title': case 'artist': case 'album': case 'label': return row.title != null ? row[target] ?? '' : '';
    case 'genre': return row.genre ?? '';
    case 'year': case 'bpm': return row[target] == null ? '' : String(row[target]);
    case 'key': return row.tonality ?? '';
    case 'added': return row.date_added ?? '';
    case 'plays': return row.play_count == null ? '' : String(row.play_count);
    case 'lastPlayed': return row.last_played ?? '';
    case 'length': return row.duration == null ? '' : clock(row.duration);
    case 'path': return row.local_path ?? '';
    case 'sourceId': return row.rekordbox_xml_id ?? row.import_ref ?? '';
    default: return '';
  }
}

/** Whether the reading changes what is written (numbers compared as numbers). */
function changes(target, text, result) {
  const t = text.trim();
  if (!t) return false;
  if (target === 'year' || target === 'bpm' || target === 'plays') return Number(t.replace(',', '.')) !== Number(result) || result === '';
  if (target === 'length') return result === '';
  return t !== result;
}

const SIMPLE = ['title', 'artist', 'album', 'label', 'year', 'bpm', 'key', 'added', 'plays', 'lastPlayed', 'length', 'path', 'sourceId'];

/** A profile with only `tags` sources (no genre rest), for one source's own parts. */
const onlyTags = (profile, sources) => ({ ...profile, targets: { ...profile.targets, genre: null, tags: sources } });

/**
 * createWizardModel(source, { keptWords, locator }) => model
 * `locator(node)` names a playlist node the way the host's stores do, so a choice on the
 * Playlists tab lands in `excludedPlaylists` / `includedPlaylists` under that name.
 */
export function createWizardModel(source, { keptWords = DEFAULT_KEPT_WORDS, locator = (n) => String(n.id) } = {}) {
  const records = source.records ?? [];
  const opts = { keptWords };
  let cached = { key: '', value: null };

  function sample(index, profile) {
    const n = records.length;
    const i = n ? ((Math.trunc(index) % n) + n) % n : 0;
    const record = records[i] ?? { ref: '', values: {} };
    const { row, notes } = mapTrack(record, profile, opts);
    const full = row ?? {};
    const targets = {};
    for (const t of SIMPLE) {
      const w = written(record, profile.targets[t]);
      const result = row ? shown(t, full) : t === 'title' || t === 'artist' ? w.text.trim() : '';
      targets[t] = { written: w.text, field: w.field, shown: result, differs: changes(t, w.text, result) };
    }
    const g = profile.targets.genre;
    const gw = written(record, g);
    const gr = g ? readGenre(gw.text.trim(), g, g.read === 'two-fields' ? written(record, { from: g.sub }).text : '') : { genre: '', rest: [] };
    targets.genre = { written: gw.text, field: gw.field, shown: gr.genre, rest: gr.rest, restTo: g?.rest ?? 'tags', differs: Boolean(gw.text.trim()) && (gr.genre !== gw.text.trim() || gr.rest.length > 0) };
    const tagSources = (profile.targets.tags ?? []).map((src) => {
      const one = mapTrack(record, onlyTags(profile, [src]), opts).row?.tags ?? [];
      return { written: asText(record.values?.[src.from]), tags: one };
    });
    return { index: i, count: n, ref: record.ref, targets, tagSources, tags: row?.tags ?? [], skipped: !row, notes };
  }

  /** The next track after `from` (wrapping) where `target`'s reading changes what is written, or -1. */
  function differs(target, profile, from = 0) {
    const n = records.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      const s = sample(i, profile);
      if (target === 'tags' ? s.tagSources.some((t) => t.written.trim() && t.tags.join(', ') !== t.written.trim()) : s.targets[target]?.differs) return i;
    }
    return -1;
  }

  /** Everything the Tags and Genres tabs list for a profile. */
  function summary(profile) {
    const key = JSON.stringify(profile);
    if (cached.key === key) return cached.value;
    const tags = new Map(), genres = new Map(), kept = new Map(), leftOut = new Map(), droppedSeen = new Map();
    let rows = 0, skipped = 0;
    const drop = new Set((profile.tagRules.drop ?? []).map((t) => t.toLowerCase()));
    for (const record of records) {
      const { row, notes, origins } = mapTrack(record, profile, { ...opts, origins: true });
      const keptHere = new Set();
      for (const n of notes) {
        if (n.target !== 'tags') continue;
        if (n.kind === 'left-out') leftOut.set(n.value, (leftOut.get(n.value) ?? 0) + 1);
        if (n.kind === 'dropped' && drop.has(n.value.toLowerCase())) droppedSeen.set(n.value.toLowerCase(), droppedSeen.get(n.value.toLowerCase()) ?? n.value);
        if (n.kind === 'kept' || n.kind === 'kept-renamed' || n.kind === 'undecided') {
          const w = keptWordOf(n.value, keptWords);
          if (w && !keptHere.has(w)) { keptHere.add(w); kept.set(w, (kept.get(w) ?? 0) + 1); }
        }
      }
      if (!row) { skipped++; continue; }
      rows++;
      for (const t of row.tags) {
        const k = t.toLowerCase();
        const e = tags.get(k) ?? tags.set(k, { name: t, count: 0, from: new Set() }).get(k);
        e.count++;
        for (const o of origins.get(k) ?? []) e.from.add(o);
      }
      if (row.genre) {
        const at = row.genre.indexOf(':');
        const parent = (at === -1 ? row.genre : row.genre.slice(0, at)).trim(), sub = at === -1 ? '' : row.genre.slice(at + 1).trim();
        const gk = parent.toLowerCase();
        const ge = genres.get(gk) ?? genres.set(gk, { name: parent, count: 0, subs: new Map() }).get(gk);
        ge.count++;
        if (sub) { const sk = sub.toLowerCase(); const se = ge.subs.get(sk) ?? ge.subs.set(sk, { name: sub, count: 0 }).get(sk); se.count++; }
      }
    }
    const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name);
    const value = {
      tracks: records.length, rows, skipped,
      tags: [...tags.values()].map((t) => ({ name: t.name, count: t.count, from: [...t.from] })).sort(byCount),
      dropped: (profile.tagRules.drop ?? []).map((t) => droppedSeen.get(t.toLowerCase()) ?? t),
      leftOut: [...leftOut].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
      kept: [...kept].map(([word, tracks]) => ({ word, tracks, choice: reservedChoice(profile.tagRules.reserved, word) })),
      genres: [...genres.values()].map((g) => ({ name: g.name, count: g.count, subs: [...g.subs.values()].sort(byCount) })).sort(byCount),
    };
    cached = { key, value };
    return value;
  }

  /** The tags one candidate source would give (before the profile's drops), most used first. */
  function tagsOf(src, limit = 24) {
    const counts = new Map();
    for (const record of records) {
      const seen = new Set();
      for (const p of tagParts(asText(record.values?.[src.from]), src)) {
        const k = p.toLowerCase();
        if (!passesGuard(p) || seen.has(k)) continue;
        seen.add(k);
        const e = counts.get(k) ?? counts.set(k, { name: p, count: 0 }).get(k);
        e.count++;
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
  }

  /**
   * The file's playlist tree, each list with whether it counts toward the map under the
   * profile and the playlist choices (`excludedPlaylistFolders`, `excludedPlaylists`,
   * `includedPlaylists`), and why not.
   */
  function playlists(profile, choices = {}) {
    const nodes = source.playlists ?? [];
    if (!nodes.length) return [];
    let rows = [], refs = [];
    try { ({ rows, refs } = mapLibrary(source, profile, opts)); } catch { /* no rows: every list is empty */ }
    const tracks = rows.map((r, i) => ({ ...r, id: `r${refs[i]}` }));
    const rbNodes = nodes.map((n) => ({ id: n.id, name: n.name, kind: n.kind, parent: n.parent, locator: locator(n), missing: false, members: (n.members ?? []).map((ref) => ({ trackId: `r${ref}` })) }));
    const cfg = mergeConfigOver(SHARED_DEFAULTS, choices);
    const report = new Map(buildIndex({ tracks, rbNodes, rbSnapshotTracks: new Map() }, cfg).groupsReport.map((g) => [g.id, g]));
    const names = new Map(nodes.map((n) => [`rb:${n.id}`, n.name]));
    const folders = new Set(cfg.excludedPlaylistFolders);
    return nodes.map((n) => {
      const base = { id: n.id, locator: locator(n), name: n.name, kind: n.kind, parent: n.parent };
      if (n.kind === 'folder') return { ...base, on: !folders.has(n.name), state: folders.has(n.name) ? 'off' : 'on' };
      const g = report.get(`rb:${n.id}`);
      const state = g?.state ?? 'size';
      const detail = g?.detail ?? {};
      return { ...base, size: g?.size ?? 0, on: state === 'counted', state, by: detail.by ?? null, detail: { ...detail, ...(detail.of ? { ofName: names.get(detail.of) ?? '' } : {}) }, max: cfg.maxGroupTracks, min: cfg.minGroupTracks ?? 2 };
    });
  }

  return { count: records.length, sample, differs, summary, tagsOf, playlists };
}
