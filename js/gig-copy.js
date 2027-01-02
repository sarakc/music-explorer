// A gig's automatic copy in umm.xml, as its page and the gig panel show it: what stands in the
// Rekordbox line, and the tracks left out because their files aren't there. The server writes
// the copy a few seconds after a change; `settled` holds its answer until then, so one request
// per change is enough and nothing is polled.
import { onGigsChanged } from './gigs.js';
import { supports } from './capabilities.js';
import { escapeHtml as esc } from './html.js';

let last = null, reading = null, changed = false;
const open = new Set(); // gigs whose list is unfolded, kept while the page or panel draws again
onGigsChanged(() => { changed = true; });

/** The copies as the server last answered; the earlier answer when it can't be read. */
export function readGigCopies(fetchImpl = globalThis.fetch) {
    reading ??= (async () => {
        try {
            do {
                changed = false;
                const res = await fetchImpl('/api/playlists/gig-copies?settled=1');
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                last = await res.json();
            } while (changed);
        } catch (error) { console.warn('[gigs] could not read the Rekordbox copies:', error?.message || error); } finally { reading = null; }
        return last;
    })();
    return reading;
}

/** Whether the server keeps this gig in umm.xml, as last answered (a server from before it did never says so). */
export const keptInXml = (gigId) => Boolean(last?.on && last.gigs?.[gigId] && !last.gigs[gigId].withdrawn);

/** The Rekordbox line of a gig from its automatic copy. */
export function copyLine(copy) {
    if (copy.withdrawn) return 'Unified · not in Rekordbox';
    return {
        'User reports imported': 'In Rekordbox',
        'Confirmed by later XML': 'In Rekordbox',
        'Differs from later XML': 'In Rekordbox · differs from umm.xml',
    }[copy.delivery] || (copy.imported ? 'In Rekordbox · changed since' : 'Ready to import in Rekordbox');
}

/** The quiet warning: how many tracks were left out, and which when it is opened. Empty when none were. */
export function leftOutHtml(status, gigId) {
    if (status?.error) return `<p class="pl-left-out" role="status">umm.xml isn’t up to date: ${esc(status.error)}</p>`;
    const missing = status?.gigs?.[gigId]?.missing || [];
    if (!missing.length) return '';
    const row = (t) => `<li>${esc([t.name, t.artist].filter(Boolean).join(' · '))}<span class="pl-left-why">${esc([t.reason, t.playlists.join(', ')].filter(Boolean).join(' · '))}</span></li>`;
    return `<details class="pl-left-out"${open.has(String(gigId)) ? ' open' : ''}><summary>${missing.length.toLocaleString()} ${missing.length === 1 ? 'track' : 'tracks'} left out of the Rekordbox copy</summary><ul>${missing.map(row).join('')}</ul></details>`;
}

/** Draw a gig's warning in `host` from the last answer, then from a fresh one. `onCopy` gets its copy. */
export async function mountLeftOut(host, gigId, { onCopy = null } = {}) {
    if (!host || !supports('rekordbox')) return;
    const paint = () => {
        if (!last) return;
        const html = leftOutHtml(last, gigId);
        if (host.innerHTML !== html) host.innerHTML = html;
        const list = host.querySelector('details');
        if (list) list.ontoggle = () => { if (list.open) open.add(String(gigId)); else open.delete(String(gigId)); };
        if (last.gigs?.[gigId]) onCopy?.(last.gigs[gigId]);
    };
    paint();
    await readGigCopies();
    if (host.isConnected) paint();
}
