// Every number and fixed list the reader, the measures and the proposal decide by.
// Change one only with the fixtures under web/test/fixtures/import/ and the
// proposal table their test prints.

/** Bytes looked at to tell text from a binary file and to find a byte-order mark. */
export const SNIFF_BYTES = 4096;
/** Share of NUL bytes in the sniffed head above which the file is UTF-16 without its mark (when they sit on one parity) or binary. */
export const NUL_SHARE_UTF16 = 0.2;
/** Share of the NULs that must sit on even or on odd offsets for UTF-16 without a mark. */
export const NUL_PARITY_UTF16 = 0.9;
/** Share of control bytes (not tab, CR, LF, FF) in the sniffed head above which the file is binary. */
export const CONTROL_SHARE_BINARY = 0.05;

/** CSV delimiters tried, in order of preference on a tie. */
export const CSV_DELIMITERS = [',', '\t', ';'];
/** Records read to choose the delimiter and find the header. */
export const CSV_SAMPLE_RECORDS = 50;
/** A header record has at least this share of the usual column count. */
export const HEADER_MIN_WIDTH = 0.8;
/** ...and at least this share of its cells are filled, not numbers, and unique. */
export const HEADER_TEXT_SHARE = 0.8;

/** A tag part longer than this, or with more words, is left out. */
export const TAG_MAX_CHARS = 30;
export const TAG_MAX_WORDS = 3;
/** A value holding any of these (without case) is no tag. */
export const TAG_BLOCKED = ['://', 'www.', '@', 'purchased'];
/** Separators a tag list is tested with, in order of preference on a tie. */
export const TAG_SEPARATORS = [',', ';', '/', '|'];
/** Tag list: least share of short parts, of clean values, and of reused parts for sure and for a guess. */
export const TAG_SHORT_MIN = 0.9;
export const TAG_CLEAN_MIN = 0.95;
export const TAG_REUSE_SURE = 0.7;
export const TAG_REUSE_GUESS = 0.4;
/** A part is reused when its text, without case, is on at least this many tracks. */
export const TAG_REUSE_TRACKS = 3;
/** Least share of filled values holding a My Tags block for `my-tags` to be proposed. */
export const MY_TAGS_SHARE = 0.05;
/** Least share of filled values holding a `#word` for `hashtags` to be proposed. */
export const HASHTAG_SHARE = 0.5;

/** A field is a copy of another when equal, trimmed and without case, on this share of the rows where both are filled. */
export const COPY_SHARE = 0.9;
/** A field is text when less than this share of its values are numbers, dates, paths or keys. */
export const TEXT_MAX_OTHER = 0.5;
/** A named CSV column is sure when at least this share of its filled values has the target's shape. */
export const SHAPE_AGREE = 0.8;
/** A source field filled on at least this share of records and feeding nothing is "Not read". */
export const NOT_READ_MIN = 0.01;

/** Genre separators for `genre-subgenre`, tried in order. */
export const GENRE_SEPARATORS = [':', ' - ', ' / ', ' > '];
/** `genre-subgenre` needs this share of filled values holding the separator... */
export const GENRE_SUB_SHARE = 0.2;
/** ...at most this many distinct left sides covering this share of those values... */
export const GENRE_LEFT_MAX = 20;
export const GENRE_LEFT_COVER = 0.8;
/** ...and more distinct right sides than left. A genre `list` needs this share of values that split. */
export const GENRE_LIST_SHARE = 0.1;
export const GENRE_LIST_SEPARATORS = [';', ',', '/', '|'];
