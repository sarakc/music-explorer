// Which reasons an exploration follows and how many places each has: its defaults, and how the
// address carries a choice (`on=`, `more=`), left out while it is the default. One or several are
// followed at a time: the map, the table and Info read them from `layersOf`. Pure.
import { GROUPS } from './relations.js';

export const STEPS = Object.freeze([6, 12, 24]);
export const DEFAULT_LAYERS = Object.freeze(['alike']);
/** Not a kind of connection: what the pick itself holds, its albums and tracks. Drawn only when it is asked for (`on=own`). */
export const OWN = 'own';
const CHOICES = Object.freeze([...GROUPS, OWN]);
/** The connections of the whole map's faint lines, with nothing chosen. */
const AT_REST = Object.freeze(['made', 'label', 'alike']);
export const LAYER_NAMES = Object.freeze({ made: 'Collaborations', label: 'Shared labels', alike: 'Similar', tags: 'Shared tags' });

// The starting choices, which Tune › Neighborhood saves; an address's own win.
let start = { places: STEPS[0], layers: DEFAULT_LAYERS };
export const startingLayers = () => start;
/** Take the saved starting choices; anything invalid keeps the built-in one. */
export function setStartingLayers({ places, layers } = {}) {
    start = { places: STEPS.includes(places) ? places : STEPS[0], layers: Array.isArray(layers) ? GROUPS.filter((g) => layers.includes(g)) : DEFAULT_LAYERS };
    return start;
}

/**
 * The one relationship a list of them comes to, as a list of one (or none): what was switched on beside
 * the starting choice, else Similar, else the first. An older address or saved choice may name several.
 */
export function oneLayer(layers) {
    const list = CHOICES.filter((g) => (layers || []).includes(g));
    if (list.length < 2) return list;
    const asked = list.filter((g) => g !== 'alike' && !start.layers.includes(g));
    return [asked.at(-1) ?? (list.includes('alike') ? 'alike' : list[0])];
}
/** Is `key` the one relationship on that switching off would only bring back? Its switch stays on. */
export const lastLayer = (layers, key) => layers?.length === 1 && layers[0] === key && layersOf({ layers: switchLayer(layers, key, false) }).join() === key;

// How many of a pick's connections the map draws at each Density step, while the choice of places is the first.
const DRAWN = Object.freeze([3, 4, 5, 6, 6, 6, 12]);
/** A pick's marks at a Density step, of `limit` places: more places, saved or asked for with More, all draw. The result never changes. */
export const drawnPlaces = (limit, density) => (limit > STEPS[0] ? limit : DRAWN[density - 1] ?? STEPS[0]);

export const limitOf = (limits, key) => (STEPS.includes(limits?.[key]) ? limits[key] : start.places);
/** The next step More gives a group, or null at the last. */
export const nextStep = (limit) => STEPS[STEPS.indexOf(limit) + 1] ?? null;

/** `on=`: the groups that are on, or undefined for the default. None on is the default: a map with nothing to say why it is empty helps no one. */
export function layersParam(layers) {
    if (!Array.isArray(layers)) return undefined;
    const list = CHOICES.filter((g) => layers.includes(g));
    return list.join() === oneLayer(start.layers).join() ? undefined : list.join(',') || undefined;
}
export function parseLayers(value) {
    if (value == null) return undefined;
    const list = CHOICES.filter((g) => String(value).split(',').includes(g));
    return list.length ? list : undefined;
}

/** `more=made.12,alike.24`: the groups with more places than they start with. */
export function limitsParam(limits) {
    const parts = GROUPS.filter((g) => STEPS.includes(limits?.[g]) && limits[g] !== start.places).map((g) => `${g}.${limits[g]}`);
    return parts.length ? parts.join(',') : undefined;
}
export function parseLimits(value) {
    const out = {};
    for (const part of String(value || '').split(',')) {
        const [g, n] = part.split('.');
        if (GROUPS.includes(g) && STEPS.includes(Number(n))) out[g] = Number(n);
    }
    return Object.keys(out).length ? out : undefined;
}

/** A route's exploration: the connections it follows and its limits, or the starting ones (one connection, whatever an older saved choice names). */
export const layersOf = (route) => { const list = CHOICES.filter((g) => route?.layers?.includes(g)); return list.length ? list : oneLayer(start.layers); };
/** The route's `layers` with one connection switched on or off beside the others; undefined for the starting choice, which the last one off comes back to. */
export function switchLayer(layers, key, on) {
    const now = layersOf({ layers }), next = CHOICES.filter((g) => (g === key ? on : now.includes(g)));
    return layersParam(next) ? next : undefined;
}
/** The connections the whole map's faint lines draw: the one chosen, else every recorded one and Similar. */
export const restLayersOf = (route) => (route?.layers ? layersOf(route) : start.layers === DEFAULT_LAYERS || start.layers.join() === DEFAULT_LAYERS.join() ? AT_REST : start.layers);
export const limitsOf = (route) => route?.limits ?? {};
