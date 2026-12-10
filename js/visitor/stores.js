// The stores a visitor's library becomes: the shape the similarity engine reads
// from collection.db (`loadSources`), with only tracks and playlist nodes filled.

/** Every store `loadSources` returns, empty. */
export function emptyStores() {
  return {
    tracks: [], favorites: [], gigs: [], crates: [], playlists: [], shortlist: [], playEvents: [], creditsCache: [],
    resolveMap: [], identities: [], relationRows: [], artistDiscogsMap: [], rekordboxSessions: [], rbNodes: [],
    rbSnapshotTracks: new Map(), facts: null,
  };
}

/** A playlist or folder node in the shape `rekordboxGroups` reads. */
export const playlistNode = (id, name, kind, parent = null) => ({ id, name: String(name ?? '').trim(), kind, parent, locator: null, missing: false, members: [] });

/** Keeps only members that are kept tracks (each once), and parents that are nodes. */
export function finishStores(stores) {
  const ids = new Set(stores.tracks.map((t) => t.id));
  const nodeIds = new Set(stores.rbNodes.map((n) => n.id));
  for (const n of stores.rbNodes) {
    if (n.parent != null && !nodeIds.has(n.parent)) n.parent = null;
    const seen = new Set();
    n.members = n.members.filter((m) => ids.has(m.trackId) && !seen.has(m.trackId) && seen.add(m.trackId));
  }
  return stores;
}
