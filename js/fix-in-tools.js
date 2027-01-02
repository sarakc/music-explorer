// Collection's way into Tools: the row menu's Fix in Tools ›, the tools with a problem for one
// track (`GET /api/tools/track/:id`), each opening `#/<tool>?track=<id>`. With none it reads
// "Nothing to fix on this track", disabled. Spec: docs/guide/tools-and-tagging.md.
import { escapeHtml as esc } from './html.js';
import { SOUND_STATUS_META } from './sound-check-status.js';

const NAMES = { tagging: 'Tags', fields: 'Missing fields', formatting: 'Formatting', paths: 'File paths', 'sound-check': 'Sound Check' };
const PATH_WORDS = { resolved: 'found', suggested: 'suggested', ambiguous: 'ambiguous', taken: 'taken', 'outside-roots': 'outside library', missing: 'missing', error: 'not checked' };
const FIELD_WORDS = { comments: 'tags', bpm: 'BPM' };

/** One tool's entry: its name, then what it has for the track (`Missing fields: label, year`). */
export function fixLabel({ tool, kinds = [] }) {
    const name = NAMES[tool] || tool;
    const word = (k) => (tool === 'paths' ? PATH_WORDS[k] : tool === 'sound-check' ? SOUND_STATUS_META[k]?.label.toLowerCase() : FIELD_WORDS[k]) || k;
    const words = tool === 'tagging' ? [] : [...new Set(kinds.map(word))];
    return words.length ? `${name}: ${words.join(', ')}` : name;
}

/** The submenu's entries for a track: `{ label, route }`, or none. */
export function fixInToolsItems(tools, trackId) {
    return (tools || []).filter((t) => NAMES[t.tool]).map((t) => ({ label: fixLabel(t), route: { view: t.tool, track: String(trackId) } }));
}

/** The toggle and its (still empty) group, folded into the row menu as Favorites › is. `cls`: the menu's item class. */
export function fixInToolsHtml({ cls = 'row-context-item' } = {}) {
    return `<button type="button" class="${cls} fav-sub-toggle" data-fix-sub aria-haspopup="true" aria-expanded="false"><span>Fix in Tools</span><span aria-hidden="true">›</span></button>`
        + `<div class="fav-sub" role="group" aria-label="Fix in Tools" data-fix-group data-fix-cls="${cls}" hidden><button type="button" class="${cls}" disabled aria-label="Loading">…</button></div>`;
}

/**
 * Ask for the track's tools at once and fill the group when they come; the toggle opens the
 * group, and an entry closes the menu and opens that tool on the track. A failed request reads
 * as nothing to fix: the menu stays usable.
 */
export function wireFixInTools(menu, trackId, { fetchImpl = (...a) => fetch(...a), navigate, close }) {
    const group = menu.querySelector('[data-fix-group]');
    const toggle = menu.querySelector('[data-fix-sub]');
    if (!group || !toggle) return Promise.resolve([]);
    let items = [];
    toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = group.hidden;
        group.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (open) group.querySelector('button:not(:disabled)')?.focus();
    });
    group.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-fix-tool]');
        if (!btn) return;
        e.stopPropagation();
        close?.();
        navigate(items[Number(btn.dataset.fixTool)].route);
    });
    return fetchImpl(`/api/tools/track/${encodeURIComponent(trackId)}`)
        .then((res) => (res.ok ? res.json() : { tools: [] }))
        .catch(() => ({ tools: [] }))
        .then(({ tools }) => {
            items = fixInToolsItems(tools, trackId);
            const cls = esc(group.dataset?.fixCls || 'row-context-item');
            group.innerHTML = items.length
                ? items.map((it, i) => `<button type="button" class="${cls}" role="menuitem" data-fix-tool="${i}">${esc(it.label)}</button>`).join('')
                : `<button type="button" class="${cls}" role="menuitem" disabled>Nothing to fix on this track</button>`;
            if (!group.hidden) group.querySelector('button:not(:disabled)')?.focus();
            return items;
        });
}
