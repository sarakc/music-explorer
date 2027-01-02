// The trail (docs/guide/navigation-and-phone.md): the subgraphs this tab went through on the way
// here, read from the record of places (route-ledger.js), so a name in it goes straight back to that
// step with its filters, places and camera. Shown from the second subgraph on, as the one before and
// the current one; "…" opens the older ones in place. Pure, apart from the clicks.
import { parseRoute } from './router.js';
import { hasGraph } from './graph-tabs.js';
import { ICONS } from './symbols.js';

/** Does the trail run through this route: Collection's kinds and Discover, wherever they have a centre? */
const explores = (r) => hasGraph(r.view) || r.view === 'discover';

/**
 * The steps, oldest first: { id, name, depth, steps } with `steps` how far back the browser goes to
 * its latest entry (0: here). One per change of centre; a place elsewhere (a page, Settings) and a
 * step with no centre are passed over.
 */
export function anchorTrail(entries, currentDepth, { nameOf = null } = {}) {
    const out = [];
    for (const e of entries || []) {
        if (e.depth > currentDepth) break;
        const r = parseRoute(e.address);
        if (!explores(r) || !r.focus) continue;
        const name = nameOf?.(r.focus) || e.parts?.anchor || String(r.focus).replace(/^[a-z]+:~?/, '');
        const last = out.at(-1), step = { id: r.focus, name, depth: e.depth, steps: currentDepth - e.depth };
        if (last?.id === r.focus) out[out.length - 1] = step; else out.push(step);
    }
    return out;
}

/** The trail's row, or '' while there is nowhere to go back to. `play`: with the play symbol at its end (trail-play.js). */
export function trailHtml(steps, { escapeHtml, open = false, here = null, play = false } = {}) {
    if (steps.length < 2 || steps.at(-1).id !== here) return '';
    const shown = open ? steps : steps.slice(-2), sep = '<span class="trail-sep" aria-hidden="true">›</span>';
    const older = !open && steps.length > 2 ? `<button type="button" class="trail-step" data-trail-open aria-expanded="false" aria-label="Earlier steps">…</button>${sep}` : '';
    return `<nav class="trail" aria-label="Trail">${older}${shown.map((s, i) => (i === shown.length - 1 ? `<span class="trail-here" aria-current="step">${escapeHtml(s.name)}</span>`
        : `<button type="button" class="trail-step" data-trail-steps="${s.steps}">${escapeHtml(s.name)}</button>${sep}`)).join('')}${play ? `<button type="button" class="trail-play" data-trail-play aria-label="Play the trail" data-hint="Play the trail">${ICONS.play}</button>` : ''}</nav>`;
}
