// The likeness table on the wire (GET /api/similarity/likeness): one binary body, so
// the browser reads it into typed arrays without parsing millions of numbers.
//   'ULK1' | u32 header bytes | header JSON (UTF-8), padded to 4 | offsets u32 × (n + 1)
//   | cand u32 × m | s u8 × m · signals
// The header holds what likeness.js's table needs besides its arrays (`signals`, `nodes`)
// and whatever else the caller puts in it (the run, coverage, baselines). Little-endian,
// as typed arrays are on every platform the app runs on. Pure.

const MAGIC = 'ULK1';

/** `head` (JSON-able, with `signals` and `nodes`) and the table's three arrays (any byte views) as one Uint8Array. */
export function encodeLikeness(head, { offsets, cand, s }) {
  const n = head.nodes.length, m = cand.byteLength / 4;
  const json = new TextEncoder().encode(JSON.stringify({ ...head, n, m }));
  const pad = (4 - (json.length % 4)) % 4, start = 8 + json.length + pad;
  const out = new Uint8Array(start + offsets.byteLength + cand.byteLength + s.byteLength);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  const view = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let at = start;
  for (const a of [offsets, cand, s]) { out.set(view(a), at); at += a.byteLength; }
  if ((n + 1) * 4 !== offsets.byteLength) throw new Error('likeness offsets do not match its nodes');
  return out;
}

/** An ArrayBuffer from encodeLikeness → { head, table: { signals, nodes, offsets, cand, s } }; the arrays view `buffer`. */
export function decodeLikeness(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) throw new Error('not a likeness table');
  const length = new DataView(buffer).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length)));
  const { n, m, signals, nodes } = head;
  let at = 8 + length + ((4 - (length % 4)) % 4);
  const offsets = new Uint32Array(buffer, at, n + 1); at += offsets.byteLength;
  const cand = new Uint32Array(buffer, at, m); at += cand.byteLength;
  const s = new Uint8Array(buffer, at, m * signals.length);
  return { head, table: { signals, nodes, offsets, cand, s } };
}
