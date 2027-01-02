// Work kept per set of tracks: the filter lists, the table's marked rows. A set is the same
// when it holds the same track objects in the same order and none was written in place since
// (`rowsEdited`: a write from Info updates its row without a reload). Pure: no DOM.

let edits = 0;

/** A track was written in place: work kept for any set is done again. */
export const rowsEdited = () => { edits++; };

const sameRows = (a, b) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

/**
 * `compute(rows, key)` kept for the last `slots` sets of rows, each under its `key` (what else the
 * result depends on, as a string). Anything but an array is worked out every time.
 */
export function keptForRows(compute, { slots = 3 } = {}) {
    let kept = [];
    return (rows, key = '') => {
        if (!Array.isArray(rows)) return compute(rows, key);
        kept = kept.filter((k) => k.edits === edits);
        const hit = kept.find((k) => k.key === key && sameRows(k.rows, rows));
        if (hit) return hit.value;
        const value = compute(rows, key);
        kept.unshift({ rows: rows.slice(), key, edits, value });
        kept.length = Math.min(kept.length, slots);
        return value;
    };
}
