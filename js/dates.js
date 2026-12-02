// One way to write a day everywhere: "5 Nov 2026", and "5 Nov 2026, 21:09" with a time.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');

/** [year, month 1–12, day] of a "YYYY-MM-DD…" string as written (no time zone), or of a time in local time. */
function partsOf(value) {
    if (typeof value === 'string') {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(value.trim());
        if (m && !/T\d/.test(value)) return [Number(m[1]), Number(m[2]), Number(m[3])];
    }
    if (value == null || value === '') return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}

/** "5 Nov 2026" from a date string, a time in ms or a Date; '' when there is none. */
export function dayText(value) {
    const p = partsOf(value);
    if (!p || p[1] < 1 || p[1] > 12 || p[2] < 1) return '';
    return `${p[2]} ${MONTHS[p[1] - 1]} ${p[0]}`;
}

/** "5 Nov 2026, 21:09" (local time) from a time in ms, an ISO time or a Date; '' when there is none. */
export function dayTimeText(value) {
    if (value == null || value === '') return '';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${dayText(d)}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
