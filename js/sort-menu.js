// Sort, one symbol on every list (docs/STYLE.md, Controls): ⇅ alone, its hint and its name saying the
// sort ("Sort: BPM"), opening the menu chip's card. The current choice has the accent dot and, beside
// its word, ↑ or ↓; choosing it again reverses it. A choice with no `first` has no direction (a
// playlist's own order, Shuffle): choosing it again just calls `onPick` again.

import { escapeHtml as esc } from './html.js';
import { menuCardHtml, wireMenuCard } from './menu-chip.js';
import { ICONS } from './symbols.js';

/** Does the sort's word stand beside the symbol? The symbol alone is a try: this is the one place to change it. */
const SHOW_WORD = false;
const ARROW = { asc: '↑', desc: '↓' };
const SPOKEN = { asc: 'ascending', desc: 'descending' };

/** What choosing `item` gives, from the sort now: its own first direction, or the other way round when it is the current one. */
export function pickDir(item, { value, dir } = {}) {
    if (!item?.first) return null;
    return item.value === value ? (dir === 'asc' ? 'desc' : 'asc') : item.first;
}

/** The symbol and its (hidden) menu. `items`: [{ value, label, first?: 'asc' | 'desc' }]. */
export function sortMenuHtml({ items, value, dir }) {
    const word = items.find((i) => i.value === value)?.label || '';
    const rows = items.map((i) => (i.value === value && i.first ? { ...i, mark: ARROW[dir], name: `${i.label}, ${SPOKEN[dir]}` } : i));
    return `<span class="menu-chip-host"><button type="button" class="sort-btn" data-menu-chip aria-haspopup="menu" aria-expanded="false" aria-label="${esc(word ? `Sort: ${word}` : 'Sort')}">${ICONS.sort}${SHOW_WORD && word ? `<span>${esc(word)}</span>` : ''}</button>${menuCardHtml({ label: 'Sort', value, items: rows })}</span>`;
}

/**
 * Draw the symbol into `container` and wire it. A pick redraws it, then calls `onPick(value, dir)`
 * (`dir` null for a choice with no direction). `update({ items?, value, dir })` follows a sort changed elsewhere.
 */
export function mountSortMenu(container, { items, value, dir, onPick }) {
    if (!container) return null;
    let now = { items, value, dir };
    const draw = () => { container.innerHTML = sortMenuHtml(now); };
    draw();
    const card = wireMenuCard(container, (picked) => {
        const item = now.items.find((i) => i.value === picked);
        now = { ...now, value: picked, dir: pickDir(item, now) };
        draw();
        card.focus();
        onPick?.(now.value, now.dir);
    });
    return { close: card.close, update(next) {
        const then = JSON.stringify(now);
        now = { ...now, ...next };
        if (JSON.stringify(now) !== then) { card.close(); draw(); }
    } };
}
