// A track's tags are its comma-separated Comments. One order everywhere: every
// writer of Comments builds the value with `serializeCommentTags`, so tags are
// always alphabetical (docs/guide/tools-and-tagging.md).
// Pure, shared by the browser and the server.

/** Comments split on commas, trimmed, empties dropped, a repeat in another case dropped (the first kept). */
export function parseCommentTags(value) {
    const seen = new Set();
    const tags = [];
    for (const raw of String(value ?? '').split(',')) {
        const tag = raw.trim();
        if (!tag) continue;
        const key = tag.toLocaleLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
    }
    return tags;
}

/** Alphabetical, case-insensitive, with a case-sensitive tie-break. */
export function sortCommentTags(tags) {
    return [...tags]
        .map((tag, index) => ({ tag, index }))
        .sort((a, b) => (
            a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' })
            || a.tag.localeCompare(b.tag)
            || a.index - b.index
        ))
        .map(({ tag }) => tag);
}

/** The Comments value for a list of tags: parsed, sorted, joined with `, `. */
export function serializeCommentTags(tags) {
    return sortCommentTags(parseCommentTags((tags || []).join(','))).join(', ');
}
