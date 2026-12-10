// A Music.app (or iTunes) Library.xml plist as source records: each entry of the
// Tracks dict, its keys and their text as written (numbers and dates as text, true
// and false as words; ref: its Track ID), read as it streams. Playlists skip the
// library itself (Master) and distinguished kinds (Music, Podcasts, …); folders keep
// their place but not their own items.

const SCALARS = new Set(['key', 'string', 'integer', 'real', 'date', 'data']);

/** Text as written for a track's value; containers inside a track are not fields. */
const asText = (v) => (typeof v === 'string' ? v : typeof v === 'boolean' ? String(v) : null);

/** readMusicApp(events) => Promise<{ format: 'music-app', fields, records, playlists }> */
export async function readMusicApp(events) {
  const records = [], fields = [], fieldSet = new Set(), playlists = [], refs = new Set();
  const onTrack = (t, key) => {
    const values = {};
    for (const [k, v] of Object.entries(t)) {
      const s = asText(v);
      if (s == null) continue;
      values[k] = s;
      if (!fieldSet.has(k)) { fieldSet.add(k); fields.push(k); }
    }
    const id = (values['Track ID'] ?? key ?? '').trim();
    const ref = id && !refs.has(id) ? id : `#${records.length + 1}`;
    refs.add(ref);
    records.push({ ref, values });
  };
  const pending = [];
  const onPlaylist = (p) => {
    if (p.Master === 'true' || p['Distinguished Kind'] != null) return;
    const id = p['Playlist Persistent ID'] ?? p['Playlist ID'];
    const node = { id: `pl-${id}`, name: String(p.Name ?? '').trim(), kind: p.Folder === 'true' ? 'folder' : 'playlist',
      parent: p['Parent Persistent ID'] != null ? `pl-${p['Parent Persistent ID']}` : null, members: [] };
    if (node.kind === 'playlist') for (const item of p['Playlist Items'] || []) if (item?.['Track ID'] != null) pending.push([node, item['Track ID'].trim()]);
    playlists.push(node);
  };

  // Open containers: { kind: 'dict', value, key, role } or { kind: 'array', value, role }. The
  // role marks the top-level Tracks dict and Playlists array, whose entries are handed on.
  const stack = [];
  let scalarName = '', buf = '';
  const place = (value) => {
    const parent = stack.at(-1);
    if (!parent) return;
    if (parent.role === 'tracks') { if (value && typeof value === 'object') onTrack(value, parent.key); parent.key = null; return; }
    if (parent.role === 'playlists') { if (value && typeof value === 'object' && !Array.isArray(value)) onPlaylist(value); return; }
    if (parent.kind === 'array') parent.value.push(value);
    else if (parent.key != null) { parent.value[parent.key] = value; parent.key = null; }
  };
  const roleFor = () => {
    const parent = stack.at(-1);
    if (stack.length !== 1 || parent.kind !== 'dict') return '';
    return parent.key === 'Tracks' ? 'tracks' : parent.key === 'Playlists' ? 'playlists' : '';
  };
  for await (const e of events) {
    if (e.type === 'text') { if (scalarName) buf += e.text; continue; }
    const { name } = e;
    if (e.type === 'open') {
      if (name === 'dict' || name === 'array') {
        const frame = { kind: name, value: name === 'dict' ? {} : [], key: null, role: roleFor() };
        if (e.selfClosing) place(frame.value); else stack.push(frame);
      } else if (name === 'true' || name === 'false') place(name);
      else if (SCALARS.has(name)) {
        if (!e.selfClosing) { scalarName = name; buf = ''; } else if (name === 'key') { if (stack.at(-1)) stack.at(-1).key = ''; } else place('');
      }
      continue;
    }
    if (name === 'dict' || name === 'array') {
      const frame = stack.pop();
      if (frame) place(frame.value);
    } else if (name === scalarName) {
      if (name === 'key') { if (stack.at(-1)) stack.at(-1).key = buf; } else place(name === 'data' ? buf.replace(/\s+/g, '') : buf);
      scalarName = ''; buf = '';
    }
  }
  const seen = new Map();
  for (const [node, ref] of pending) {
    if (!seen.has(node)) seen.set(node, new Set());
    if (refs.has(ref) && !seen.get(node).has(ref)) { seen.get(node).add(ref); node.members.push(ref); }
  }
  return { format: 'music-app', fields, records, playlists };
}
