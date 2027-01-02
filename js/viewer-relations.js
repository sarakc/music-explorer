// The published viewer's and a visitor map's connections (docs/guide/viewer-and-visitor-maps.md): the
// groups GET /api/atlas/focus serves in the app (server/lib/atlas-evidence.js), worked out in the browser
// by the same code from the rows the source already holds, so nothing further is published. Built once, when first asked for.
import { artistSplitter } from './similarity/profiles.js';
import { SHARED_DEFAULTS } from './similarity/config.js';
import { labelOf } from './similarity/label-names.js';
import { entityKey } from './credits-graph.js';
import { GROUPS, buildRelations, countKinds, evidencePage, groupEvidence, relationsOf, strongestLinks } from './explore/relations.js';

const KEPT = 20;

/**
 * `rows()` resolves { tracks, artistDiscogsMap, identities, creditsCache }; `atlas()` the atlas body, whose
 * nodes are the things a connection may name.
 */
export function createRelations({ rows, atlas }) {
    let index = null;
    const kept = new Map();
    const read = () => (index ||= Promise.all([rows(), atlas()]).then(([sources, body]) => {
        const c = body?.nodes || {}, names = new Map((c.id || []).map((id, i) => [id, { type: c.type?.[i], name: c.name?.[i] }]));
        return { names, relations: buildRelations({
            tracks: sources.tracks, splitCredit: artistSplitter(sources, SHARED_DEFAULTS.neverSplitArtists),
            labelOf: (t) => labelOf(t.label, (name) => names.has(`label:~${entityKey(name)}`)),
        }) };
    }).catch((err) => { index = null; throw err; }));
    const groupsOf = async (id, { neighbours = [], linkedIds = [] }) => {
        if (kept.has(id)) return kept.get(id);
        const { names, relations } = await read(), near = new Map(neighbours.map((n) => [n.id, n]));
        const groups = groupEvidence({ relations: relationsOf(relations, id), neighbours, linked: new Set(linkedIds), head: (x) => names.get(x) || near.get(x) || null });
        kept.set(id, groups);
        while (kept.size > KEPT) kept.delete(kept.keys().next().value);
        return groups;
    };
    return {
        /** A focus body with the first page of each group: `{ …body, evidence }`. One of something not in the library has none. */
        async withEvidence(body, neighbours = body?.neighbours) {
            if (!body?.focus?.id || body.focus.outside) return body;
            const groups = await groupsOf(body.focus.id, { neighbours, linkedIds: body.linkedIds });
            return { ...body, evidence: { version: 1, revision: 'viewer', counts: countKinds(groups), groups: Object.fromEntries(GROUPS.map((g) => [g, evidencePage(groups[g])])) } };
        },
        /** A further page of one group. */
        async page(body, group, after, neighbours = body?.neighbours) {
            if (!GROUPS.includes(group)) return evidencePage();
            return evidencePage((await groupsOf(body.focus.id, { neighbours, linkedIds: body.linkedIds }))[group], after);
        },
        /** The whole map's recorded lines. */
        async links() { const { names, relations } = await read(); return { version: 1, links: strongestLinks(relations, (id) => names.has(id)) }; },
        forget() { index = null; kept.clear(); },
    };
}
