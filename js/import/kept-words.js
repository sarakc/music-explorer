// Words that mean something in Unified's tag list. `stash` hides a track and
// `REPLACE ME` is Sound Check's mark; an install may name one more word (its own
// setting), passed in by the caller. A word matches a whole tag, without case or spaces.

export const DEFAULT_KEPT_WORDS = Object.freeze(['stash', 'REPLACE ME']);

/** How a kept word is compared: without case or spaces. */
export const keptWordKey = (w) => String(w ?? '').toLowerCase().replace(/\s+/g, '');

/** The default words plus an install's own (null or '' adds none). */
export function keptWordsWith(installWord) {
  const w = String(installWord ?? '').trim();
  return w && !DEFAULT_KEPT_WORDS.some((d) => keptWordKey(d) === keptWordKey(w)) ? [...DEFAULT_KEPT_WORDS, w] : [...DEFAULT_KEPT_WORDS];
}

/** The kept word `tag` is, or null. */
export function keptWordOf(tag, keptWords = DEFAULT_KEPT_WORDS) {
  const k = keptWordKey(tag);
  return k ? keptWords.find((w) => keptWordKey(w) === k) ?? null : null;
}

/** A profile's choice for `word` ('keep' or 'rename'), or null when undecided. */
export function reservedChoice(reserved, word) {
  const k = keptWordKey(word);
  for (const [w, choice] of Object.entries(reserved || {})) if (keptWordKey(w) === k) return choice;
  return null;
}

/** What Rename turns a kept word into. */
export const renamedWord = (tag) => `${tag} (imported)`;
