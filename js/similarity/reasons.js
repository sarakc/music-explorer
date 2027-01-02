// Stored reasons: `[[signal, s, detail, origin, confirms], …]` with `s` to 3 places, about a
// third smaller than the `{ signal, s, detail, origin }` objects the blend returns; what the end
// of a row lacks is left off, and an origin left off is unknown (origin.js).
// Reading takes either form, so a file written before the change still reads.
const round3 = (v) => Math.round(v * 1000) / 1000;

function encode({ signal, s, detail, origin, confirms }) {
  const row = [signal, round3(s)];
  if (detail !== undefined) row.push(detail);
  if (!origin || origin === 'unknown') return row;
  if (detail === undefined) row.push(null);
  row.push(origin);
  if (confirms) row.push(confirms);
  return row;
}

export const encodeReasons = (reasons) => JSON.stringify((reasons || []).map(encode));

export function decodeReasons(text) {
  const list = typeof text === 'string' ? JSON.parse(text) : text || [];
  return list.map((r) => {
    if (!Array.isArray(r)) return { ...r, origin: r.origin ?? 'unknown' };
    const [signal, s, detail, origin = 'unknown', confirms] = r;
    return { signal, s, ...(detail == null ? {} : { detail }), origin, ...(confirms ? { confirms } : {}) };
  });
}
