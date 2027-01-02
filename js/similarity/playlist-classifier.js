// Decides which outside playlists (Rekordbox, Apple Music, Spotify) count as curation
// groups. Pure: facts and groups in, a verdict per group out. Rule order: override,
// size, folder, restating, duplicate. Past the settings that name lists and folders, a list is
// judged by the tracks it holds, never by its name, but for a gig's BPM list (below). Unified groups count and win duplicates;
// one that holds exactly the tracks of another is the same group kept twice, and counts once.
// A counted Rekordbox list under a gig folder (`gigFolders`, less `notGigFolders`) is a gig
// playlist (U4): `detail.gig` is its name with its gig's. The gig's automatic list, named BPM as
// Unified names its own or holding what the gig's other lists hold together, is `detail.automatic`.

const FALLBACK = {
  maxGroupTracks: 1000, minGroupTracks: 2, restateShare: 0.9, restateFolderShare: 0.8,
  bpmWindowPct: 3, duplicateJaccard: 0.9,
};
const FIELDS = ['tag', 'genre word', 'label', 'artist', 'month'];

const isBpm = (name) => /(^|[^\p{L}\p{N}])bpm([^\p{L}\p{N}]|$)/iu.test(name || '');
const startsWith = (path, prefix) => prefix.length <= path.length && prefix.every((p, i) => path[i] === p);

// Count tracks per value for one field. Tag/genre word are sets; the rest single values.
function valuesOf(f, field) {
  if (field === 'tag') return f.tags;
  if (field === 'genre word') return f.genreWords;
  const v = field === 'label' ? f.label : field === 'artist' ? f.artist : f.month;
  return v == null || v === '' ? [] : [v];
}
function countValues(trackIds, facts, field) {
  const counts = new Map();
  for (const id of trackIds) {
    const f = facts.get(id);
    if (!f) continue;
    for (const v of valuesOf(f, field)) counts.set(v, (counts.get(v) || 0) + 1);
  }
  return counts;
}
const sortedBpms = (trackIds, facts) => {
  const out = [];
  for (const id of trackIds) { const b = facts.get(id)?.bpm; if (typeof b === 'number' && b > 0) out.push(b); }
  return out.sort((a, b) => a - b);
};
const lowerBound = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; } return lo; };
const upperBound = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; } return hi; };
const inWindow = (arr, t, pct) => upperBound(arr, t * (1 + pct / 100)) - lowerBound(arr, t * (1 - pct / 100));

/** classifyGroups(groups, facts, cfg) -> Map<groupId, { state, detail }> */
export function classifyGroups(groups, facts, cfg = {}) {
  const c = { ...FALLBACK, ...Object.fromEntries(Object.entries(cfg || {}).filter(([, v]) => v !== undefined)) };
  const excludedFolders = new Set(c.excludedPlaylistFolders || []);
  const topLevel = new Set(c.excludedTopLevel || []);
  const gigFolders = new Set(c.gigFolders || []), notGigFolders = new Set(c.notGigFolders || []);
  const included = new Set(c.includedPlaylists || []);
  const excluded = new Set(c.excludedPlaylists || []);
  const out = new Map();

  // Folder tracks and their per-field counts, cached per folder path.
  const folderCache = new Map();
  const folderStats = (folder) => {
    const key = JSON.stringify(folder);
    let st = folderCache.get(key);
    if (st) return st;
    let tracks;
    if (folder.length === 0) tracks = facts.keys();
    else {
      const set = new Set();
      for (const g of groups) if (startsWith(g.folder || [], folder)) for (const id of g.trackIds) set.add(id);
      tracks = set;
    }
    st = { tracks, counts: new Map(), bpms: null };
    st.tracks = [...tracks];
    folderCache.set(key, st);
    return st;
  };
  const folderCounts = (st, field) => {
    if (!st.counts.has(field)) st.counts.set(field, countValues(st.tracks, facts, field));
    return st.counts.get(field);
  };

  // The field the list restates, or null.
  const restated = (g) => {
    const n = g.trackIds.size;
    if (n === 0) return null;
    // The nearest folder holding more than this list: a list alone in its folder is that
    // folder, so it is judged against the folder above (at the root, the library).
    let path = g.folder || [], st = folderStats(path);
    while (path.length && st.tracks.length <= n) { path = path.slice(0, -1); st = folderStats(path); }
    for (const field of FIELDS) {
      const own = countValues(g.trackIds, facts, field);
      const folder = folderCounts(st, field);
      for (const [value, k] of own) {
        if (k / n >= c.restateShare && k / (folder.get(value) || k) >= c.restateFolderShare) return { field, value };
      }
    }
    const own = sortedBpms(g.trackIds, facts);
    if (own.length) {
      st.bpms ||= sortedBpms(st.tracks, facts);
      for (const t of new Set(own)) {
        const k = inWindow(own, t, c.bpmWindowPct);
        if (k / n >= c.restateShare && k / Math.max(inWindow(st.bpms, t, c.bpmWindowPct), k) >= c.restateFolderShare) {
          return { field: 'bpm', value: t };
        }
      }
    }
    return null;
  };

  // What a Rekordbox list is to a gig: { gig: name } put together by hand, { automatic: true }, or nothing.
  const underGig = (g) => g.origin === 'rekordbox' && (g.folder || []).some((p) => gigFolders.has(p)) && !g.folder.some((p) => notGigFolders.has(p));
  const inGigs = gigFolders.size ? groups.filter(underGig) : [];
  const byHand = inGigs.filter((g) => !isBpm(g.name) && !g.folder.some(isBpm)), handMade = new Set(byHand);
  const holdsItsGig = (g) => {
    const others = byHand.filter((x) => x !== g && x.trackIds.size && startsWith(x.folder, g.folder));
    if (others.length < 2) return false;
    const all = new Set(others.flatMap((x) => [...x.trackIds]));
    let both = 0;
    for (const id of g.trackIds) if (all.has(id)) both++;
    return both / (all.size + g.trackIds.size - both) >= c.duplicateJaccard;
  };
  const gigDetail = new Map(inGigs.map((g) => [g.id, handMade.has(g) && !holdsItsGig(g) ? { gig: `${g.folder.at(-1)} › ${g.name}` } : { automatic: true }]));

  const survivors = [];
  for (const g of groups) {
    if (g.origin === 'unified') { out.set(g.id, { state: 'counted', detail: {} }); survivors.push(g); continue; }
    const folder = g.folder || [];
    if (included.has(g.locator)) { out.set(g.id, { state: 'counted', detail: { by: 'setting', ...gigDetail.get(g.id) } }); survivors.push(g); continue; }
    if (excluded.has(g.locator)) { out.set(g.id, { state: 'folder', detail: { by: 'setting' } }); continue; }
    const n = g.trackIds.size;
    if (n < c.minGroupTracks || n > c.maxGroupTracks) { out.set(g.id, { state: 'size', detail: { size: n } }); continue; }
    const bad = folder.find((p) => excludedFolders.has(p)) ?? (folder.length ? (topLevel.has(folder[0]) ? folder[0] : undefined)
      : (topLevel.has(g.name) ? g.name : undefined));
    if (bad !== undefined) { out.set(g.id, { state: 'folder', detail: { folder: bad } }); continue; }
    const r = restated(g);
    if (r) { out.set(g.id, { state: 'restates', detail: r }); continue; }
    survivors.push(g);
  }

  // Duplicates: unified and included groups are kept first, then the rest by locator.
  const rank = (g) => (g.origin === 'unified' ? 0 : included.has(g.locator) ? 1 : 2);
  const ordered = [...survivors].sort((a, b) => rank(a) - rank(b) || String(a.locator).localeCompare(String(b.locator)));
  const kept = [], byTrack = new Map(), sameTracks = new Map();
  const keep = (g) => {
    kept.push(g);
    for (const id of g.trackIds) { if (!byTrack.has(id)) byTrack.set(id, []); byTrack.get(id).push(g); }
  };
  // Every track of a gig, as Rekordbox holds its BPM playlist: known by what it holds, never
  // by its name. A gig of one playlist is that playlist.
  const gigs = new Map();
  for (const g of groups) if (g.gig) (gigs.get(g.gig.id) || gigs.set(g.gig.id, { name: g.gig.name, lists: [] }).get(g.gig.id)).lists.push(g);
  let unified = true;
  for (const g of ordered) {
    let dupOf = null;
    if (g.origin === 'unified') {
      const key = JSON.stringify([...g.trackIds].sort());
      dupOf = sameTracks.get(key) ?? null;
      if (!dupOf) sameTracks.set(key, g);
    } else if (unified) {
      unified = false;
      for (const [id, { name, lists }] of [...gigs].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (lists.length > 1) keep({ id: `gig:${id}`, union: name, trackIds: new Set(lists.flatMap((l) => [...l.trackIds])) });
      }
    }
    if (rank(g) === 2) {
      const seen = new Map();
      for (const id of g.trackIds) for (const k of byTrack.get(id) || []) seen.set(k, (seen.get(k) || 0) + 1);
      for (const [k, inter] of seen) {
        const union = g.trackIds.size + k.trackIds.size - inter;
        if (union > 0 && inter / union >= c.duplicateJaccard && (!dupOf || kept.indexOf(k) < kept.indexOf(dupOf))) dupOf = k;
      }
    }
    if (dupOf) {
      out.set(g.id, { state: 'duplicate', detail: { of: dupOf.id, ...(dupOf.union != null ? { union: dupOf.union } : {}) } });
      // The list kept in its place holds a gig playlist's tracks, so it is one.
      const gig = gigDetail.get(g.id)?.gig, of = out.get(dupOf.id);
      if (gig && of && !dupOf.gig && !of.detail.gig) { const { automatic, ...rest } = of.detail; out.set(dupOf.id, { state: of.state, detail: { ...rest, gig } }); }
      continue;
    }
    keep(g);
    if (!out.has(g.id)) out.set(g.id, { state: 'counted', detail: { ...gigDetail.get(g.id) } });
  }
  return out;
}
