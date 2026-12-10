// A musical key, however it is written, as one of the 24 names in key-compat.js
// (the first spelling it lists for that key). Takes Camelot (`8A`), Open Key (`1m`),
// short and long names (`Am`, `A minor`, `Amin`, `A♭ maj`) and ♯ ♭.
import { KEY_TO_CAMELOT } from '../key-compat.js';

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitchOf = (root, accidental) => (PITCH[root] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) + 12) % 12;

// "<pitch><m|M>" → first listed name; "<camelot>" → first listed name.
const BY_PITCH = new Map(), BY_CAMELOT = new Map();
for (const [name, camelot] of Object.entries(KEY_TO_CAMELOT)) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(name);
  const id = `${pitchOf(m[1], m[2])}${m[3] ? 'm' : 'M'}`;
  if (!BY_PITCH.has(id)) BY_PITCH.set(id, name);
  if (!BY_CAMELOT.has(camelot)) BY_CAMELOT.set(camelot, name);
}

const CAMELOT = /^0?(1[0-2]|[1-9])\s*([AB])$/i;
const OPEN_KEY = /^0?(1[0-2]|[1-9])\s*([dm])$/i;
const NAME = /^([A-Ga-g])\s*([#b]?)\s*(m|min|minor|M|maj|major)?$/;

/** keyName(text) => one of the 24 names, or '' when the text is no key it reads. */
export function keyName(text) {
  const s = String(text ?? '').trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/\s+/g, ' ');
  if (!s) return '';
  let m = CAMELOT.exec(s);
  if (m) return BY_CAMELOT.get(`${Number(m[1])}${m[2].toUpperCase()}`) ?? '';
  m = OPEN_KEY.exec(s);
  if (m) {
    const n = ((Number(m[1]) + 6) % 12) + 1;
    return BY_CAMELOT.get(`${n}${m[2].toLowerCase() === 'm' ? 'A' : 'B'}`) ?? '';
  }
  m = NAME.exec(s) ?? NAME.exec(s.replace(/^([A-Ga-g][#b]?)\s*(min|minor|maj|major)$/i, (_, r, q) => `${r}${q.toLowerCase()}`));
  if (!m) return '';
  const minor = m[3] === 'm' || m[3] === 'min' || m[3] === 'minor';
  return BY_PITCH.get(`${pitchOf(m[1].toUpperCase(), m[2])}${minor ? 'm' : 'M'}`) ?? '';
}
