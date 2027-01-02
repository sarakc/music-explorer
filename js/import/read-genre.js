// Genre readings into Unified's `Genre: Subgenre` (or `Genre` alone).
// `genre-subgenre` with `:`, Unified's own separator, and `flat` keep the text as written.
import { splitList } from './read-tags.js';

/**
 * readGenre(text, { read, separator, rest }, subText) => { genre, rest: string[] }
 * `rest` holds a `list` reading's other values (for tags, or to drop).
 */
export function readGenre(text, spec = {}, subText = '') {
  const s = String(text ?? '').trim();
  const read = spec.read ?? 'flat';
  if (read === 'two-fields') {
    const sub = String(subText ?? '').trim();
    return { genre: s && sub ? `${s}: ${sub}` : s || sub, rest: [] };
  }
  if (read === 'genre-subgenre') {
    const sep = spec.separator ?? ':';
    const at = s.indexOf(sep);
    if (sep === ':' || at === -1) return { genre: s, rest: [] };
    const left = s.slice(0, at).trim(), right = s.slice(at + sep.length).trim();
    return { genre: left && right ? `${left}: ${right}` : left || right, rest: [] };
  }
  if (read === 'list') {
    const [first = '', ...others] = splitList(s, [spec.separator ?? ',']);
    return { genre: first, rest: others };
  }
  return { genre: s, rest: [] };
}
