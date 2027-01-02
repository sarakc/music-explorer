// What Tune › Neighborhood and Tune › Display save: how a new exploration starts and how the map is
// drawn. Kept in `settings` › `atlas_view` and, optionally, in a named tuning (`view`), outside the
// similarity config hash: none of it changes a score, a rank or a result id. Shared by the server
// (validation) and the pages. Pure.
import { GROUPS } from './relations.js';
import { STEPS, DEFAULT_LAYERS } from './layers.js';
import { DENSITY, DENSITIES, validDensity } from '../graph/density.js';

export const VIEW_VERSION = 1;
export const NAME_LEVELS = Object.freeze(['sparse', 'standard', 'full']);
export const VIEW_DEFAULTS = Object.freeze({
    neighborhood: Object.freeze({ places: STEPS[0], layers: DEFAULT_LAYERS }),
    display: Object.freeze({ density: DENSITY, links: 100, names: 'standard' }),
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const CHECKS = {
    neighborhood: {
        places: [(v) => STEPS.includes(v), `must be ${STEPS.slice(0, -1).join(', ')} or ${STEPS.at(-1)}`],
        layers: [(v) => Array.isArray(v) && v.every((g) => GROUPS.includes(g)), `must be a list of ${GROUPS.join(', ')}`],
    },
    display: {
        density: [validDensity, `must be a whole number from 1 to ${DENSITIES}`],
        links: [(v) => Number.isInteger(v) && v >= 0 && v <= 100, 'must be a whole number from 0 to 100'],
        names: [(v) => NAME_LEVELS.includes(v), `must be ${NAME_LEVELS.slice(0, -1).join(', ')} or ${NAME_LEVELS.at(-1)}`],
    },
};
/** Reasons in their one order, each once, so the same choice is always the same list. */
const tidy = (key, v) => (key === 'layers' ? GROUPS.filter((g) => v.includes(g)) : v);

/**
 * View settings as stored or sent: { ok, errors, value } with only known, valid fields in `value`.
 * Every field is optional; an unknown field or another version is refused. Null is none.
 */
export function validateView(obj) {
    const errors = [], value = {};
    if (obj == null) return { ok: true, errors, value };
    if (!isObject(obj)) return { ok: false, errors: ['view must be an object'], value };
    for (const [part, fields] of Object.entries(obj)) {
        if (part === 'version') { if (fields !== VIEW_VERSION) errors.push(`view version must be ${VIEW_VERSION}`); continue; }
        if (!Object.hasOwn(CHECKS, part)) { errors.push(`unknown view setting: ${part}`); continue; }
        if (!isObject(fields)) { errors.push(`${part} must be an object`); continue; }
        for (const [key, v] of Object.entries(fields)) {
            if (!Object.hasOwn(CHECKS[part], key)) { errors.push(`unknown ${part} setting: ${key}`); continue; }
            const [valid, says] = CHECKS[part][key];
            if (valid(v)) (value[part] ||= {})[key] = tidy(key, v);
            else errors.push(`${part}.${key} ${says}`);
        }
    }
    return { ok: !errors.length, errors, value };
}

/** The settings in effect: the defaults under each of `parts` in turn (what no longer validates is dropped). */
export function mergeView(...parts) {
    const out = { neighborhood: { ...VIEW_DEFAULTS.neighborhood }, display: { ...VIEW_DEFAULTS.display } };
    for (const p of parts) { const { value } = validateView(p); Object.assign(out.neighborhood, value.neighborhood); Object.assign(out.display, value.display); }
    return out;
}

/** The fields of `values` that differ from `saved`, or null. */
export function changedView(values, saved) {
    const a = mergeView(values), b = mergeView(saved);
    let out = null;
    for (const part of Object.keys(a)) for (const [k, v] of Object.entries(a[part])) if (String(v) !== String(b[part][k])) ((out ||= {})[part] ||= {})[k] = v;
    return out;
}
export const sameView = (a, b) => !changedView(a, b);

/** `patch` over what is stored, as it is stored. */
export const storedView = (stored, patch) => {
    const a = validateView(stored).value, b = validateView(patch).value;
    return { version: VIEW_VERSION, neighborhood: { ...a.neighborhood, ...b.neighborhood }, display: { ...a.display, ...b.display } };
};
