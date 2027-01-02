// The four lines of a connection, one definition for the map, Map settings, a pressed line's summary and
// the symbols in Info's Connections (docs/STYLE.md, The map's lines and names). Pure; told apart without colour.

/** Each line's dashes at one pixel wide with round caps (a 0.1 dash is a dot); none is solid. What isn't here (a direct link) is solid too. */
const DASHES = Object.freeze({ made: [], label: [5, 4.5], alike: [0.1, 4], tags: [6, 4, 0.1, 4] });
/** Past this width the dashes grow with the line: weight says strength, and a heavy line's gaps would close. */
const GROWS = 0.65;

/** The dashes of connection `key` on a line `width` px wide, for setLineDash and `stroke-dasharray`. */
export function dashOf(key, width = 1) {
    const by = Math.max(1, width * GROWS);
    return (DASHES[key] || []).map((n) => (n < 1 ? n : n * by));
}

/** A connection's line as the map draws it. */
export const lineSample = (key) => {
    const dash = dashOf(key).join(' ');
    return `<svg class="line-sample" viewBox="0 0 26 8" width="26" height="8" aria-hidden="true"><path d="M1 4h24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`;
};
