// The one fold every search compares with: lower case, accents off, so "bjork" finds Björk
// (the search field and `q:`, Go, the facet picker, the index's first rows, playlist names).
// Pure, shared by the app and the viewer.

const NON_ASCII = /[^\u0000-\u007f]/;
const ACCENTS = /[̀-ͯ]/g;

/** Lower case with combining accents taken off (NFD); plain ASCII skips the normalize. */
export const foldText = (s) => {
    const text = String(s ?? '');
    return (NON_ASCII.test(text) ? text.normalize('NFD').replace(ACCENTS, '') : text).toLowerCase();
};

/** The typed words, folded: "Das EFX  check it out" is ["das", "efx", "check", "it", "out"]. */
export const searchTerms = (s) => foldText(s).split(/\s+/).filter(Boolean);
