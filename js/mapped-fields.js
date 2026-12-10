// Fields a profile read into Unified's form from something else (Import Wizard spec, Part 6 ›
// Writes): Comments when the tags came from anywhere but a plain Comments comma list, and a
// genre a reading rewrote. A write there would replace text the row does not hold, so the
// tag routes refuse it (`mapped-field`), Info shows the field read-only and Stash is absent.
// Rows imported under the Unified profile have neither. Shared by the server and the page.

export const MAPPED_FIELDS = Object.freeze(['comments', 'genre']);

/** The fields of `MAPPED_FIELDS` the row's `import.asWritten` names. */
export function mappedFields(track) {
    const written = track?.import?.asWritten;
    if (!written || typeof written !== 'object') return new Set();
    return new Set(MAPPED_FIELDS.filter((f) => Object.hasOwn(written, f)));
}

/** Whether `field` of the row may be written. */
export const writesField = (track, field) => !mappedFields(track).has(field);
