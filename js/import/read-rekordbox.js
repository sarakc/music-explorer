// A Rekordbox XML export as source records: each COLLECTION TRACK's attributes as
// written (ref: its TrackID), and the PLAYLISTS tree (Type="0" folders, Type="1"
// playlists; members by TrackID or, KeyType="1", by Location). The ROOT node is no node.

/** readRekordbox(events) => Promise<{ format: 'rekordbox', fields, records, playlists }> */
export async function readRekordbox(events) {
  const records = [], fields = [], fieldSet = new Set(), playlists = [];
  const refByLocation = new Map(), refs = new Set();
  let section = '', depth = 0, sectionDepth = 0, nodeCount = 0;
  const stack = []; // open NODEs: a node, or null for ROOT
  const pending = []; // [node, key, byLocation] resolved once every track is read
  for await (const e of events) {
    if (e.type === 'text') continue;
    if (e.type === 'close') {
      depth--;
      if (e.name === section && depth === sectionDepth) section = '';
      else if (section === 'PLAYLISTS' && e.name === 'NODE') stack.pop();
      continue;
    }
    if (!e.selfClosing) depth++;
    const a = e.attrs;
    if (!section && (e.name === 'COLLECTION' || e.name === 'PLAYLISTS')) {
      if (!e.selfClosing) { section = e.name; sectionDepth = depth - 1; }
      continue;
    }
    if (section === 'COLLECTION' && e.name === 'TRACK' && depth - (e.selfClosing ? 0 : 1) === sectionDepth + 1) {
      for (const k of Object.keys(a)) if (!fieldSet.has(k)) { fieldSet.add(k); fields.push(k); }
      const ref = a.TrackID != null && a.TrackID !== '' && !refs.has(a.TrackID) ? a.TrackID : `#${records.length + 1}`;
      refs.add(ref);
      records.push({ ref, values: { ...a } });
      if (a.Location && !refByLocation.has(a.Location)) refByLocation.set(a.Location, ref);
      continue;
    }
    if (section !== 'PLAYLISTS') continue;
    if (e.name === 'NODE') {
      let node = null;
      if (stack.length) {
        const parent = stack.findLast((n) => n) ?? null;
        node = { id: `n${++nodeCount}`, name: (a.Name ?? '').trim(), kind: a.Type === '1' ? 'playlist' : 'folder', parent: parent?.id ?? null, members: [] };
        node.byLocation = a.KeyType === '1';
        playlists.push(node);
      }
      if (!e.selfClosing) stack.push(node);
    } else if (e.name === 'TRACK') {
      const node = stack.at(-1);
      if (node?.kind === 'playlist' && a.Key != null) pending.push([node, a.Key]);
    }
  }
  const seen = new Map();
  for (const [node, key] of pending) {
    const ref = node.byLocation ? refByLocation.get(key) : refs.has(key) ? key : null;
    if (!seen.has(node)) seen.set(node, new Set());
    if (ref != null && !seen.get(node).has(ref)) { seen.get(node).add(ref); node.members.push(ref); }
  }
  for (const n of playlists) delete n.byLocation;
  return { format: 'rekordbox', fields, records, playlists };
}
