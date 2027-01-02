// One link per credited artist (docs/guide/collection.md#links): a credit such as "Venison & Jagis"
// is drawn in its own text, each artist the engine reads in it a link to that artist's page. The
// split is the engine's (artist-credits.js `splitArtist`): a strong separator always splits, a weak
// one only beside an artist the library knows on its own. The whole credit's page stays reachable
// by its address only. Pure.
import { creditedArtists } from './credits-graph.js';
export { knownArtists, creditedArtists, credits } from './credits-graph.js';
import { entityLinkHtml } from './entity-links.js';
import { escapeHtml } from './html.js';

/**
 * The credit in its own text: each of `parts` drawn by `link(name, text)` where it stands, what is
 * between them escaped. With one part the whole credit is that one link.
 */
export function creditHtml(credit, parts, link, escape = escapeHtml) {
    const raw = String(credit ?? '').trim();
    if (!raw) return '';
    if ((parts || []).length < 2) return link(parts?.[0] || raw, raw);
    const lower = raw.toLowerCase();
    let out = '', at = 0;
    for (const name of parts) {
        const i = lower.indexOf(String(name).toLowerCase(), at);
        if (i < 0) continue;
        out += escape(raw.slice(at, i)) + link(name, raw.slice(i, i + name.length));
        at = i + name.length;
    }
    return out + escape(raw.slice(at));
}

/** An artist credit as entity links (entity-links.js), one per credited artist; `starred(name)` gives a name its star. */
export function artistCreditHtml(credit, tracks, { extraClass = '', starred = null } = {}) {
    return creditHtml(credit, creditedArtists(credit, tracks), (name, text) => entityLinkHtml({ type: 'artist', name, text, extraClass, starred: Boolean(starred?.(name)) }));
}
