export const SHARD_COUNT = 256;

// Database stores the browser reads one row at a time, by this key: the snapshot
// shards them under db/<store>/ instead of writing one file.
export const SHARDED_STORES = Object.freeze({ discogs_releases: 'ref' });

// Route bodies sharded by node id (the export writes them, viewer-snapshot.js reads them).
export const SHARD_KINDS = Object.freeze(['focus', 'outside', 'neighbours', 'discogs']);

export function shardOf(id) {
    let hash = 2166136261;
    for (const byte of new TextEncoder().encode(String(id))) {
        hash ^= byte;
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 24).toString(16).padStart(2, '0');
}

export function shardPath(kind, id) {
    const store = kind.startsWith('db/') && kind.slice(3);
    if (!SHARD_KINDS.includes(kind) && !SHARDED_STORES[store]) throw new TypeError(`Unknown viewer shard: ${kind}`);
    return `${kind}/${shardOf(id)}.json`;
}

/**
 * Connections for a source (viewer-relations.js), loaded when first asked for: `ask(method, …args)`, and
 * `forget()` when its rows change.
 */
export function relationsLater(sources) {
    let made = null;
    return {
        ask: async (method, ...args) => (await (made ||= import('./viewer-relations.js').then((m) => m.createRelations(sources)).catch((err) => { made = null; throw err; })))[method](...args),
        forget() { made = null; },
    };
}

/** `?group=…&after=…` of a focus request, or null for the focus itself. */
export function pageAsked(search) {
    const group = search.get('group');
    return group ? { group, after: Math.max(0, Number.parseInt(search.get('after'), 10) || 0) } : null;
}
