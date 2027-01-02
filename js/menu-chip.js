// A menu chip (docs/STYLE.md, Controls: one of many): the current choice as a word and ▾, opening a
// menu card of the choices, the current one marked with the accent dot. Settings' palette and
// density use it; it stands in for a native <select>.

import { escapeHtml as esc } from './html.js';
import { wireMenuKeys } from './menu-keys.js';

const CHEVRON = '<svg class="kind-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** A choice's swatches: small squares in its colours. */
const swatchesHtml = (colours) => (colours?.length
    ? `<span class="menu-chip-swatches" aria-hidden="true">${colours.map((c) => `<span style="background:${esc(c)}"></span>`).join('')}</span>` : '');

/** The menu card, hidden until its button opens it. `items`: [{ value, label, swatches?, name?, mark? }]; `name` is what a screen reader hears, `mark` a sign after the word. */
export const menuCardHtml = ({ label, value, items }) => `<div class="menu-chip-pop" role="menu" aria-label="${esc(label)}" hidden>${items.map((i) => `
            <button type="button" class="menu-chip-item${i.value === value ? ' is-on' : ''}" role="menuitemradio" aria-checked="${i.value === value}"${i.name ? ` aria-label="${esc(i.name)}"` : ''} data-menu-value="${esc(i.value)}"><span class="menu-chip-dot" aria-hidden="true"></span>${swatchesHtml(i.swatches)}<span>${esc(i.label)}</span>${i.mark ? `<span class="menu-chip-mark" aria-hidden="true">${esc(i.mark)}</span>` : ''}</button>`).join('')}
        </div>`;

/** The chip and its (hidden) menu. `items`: [{ value, label, swatches? }]. */
export function menuChipHtml({ label, value, items }) {
    const current = items.find((i) => i.value === value) || items[0];
    return `<span class="menu-chip-host">
        <button type="button" class="menu-chip" data-menu-chip aria-haspopup="menu" aria-expanded="false" aria-label="${esc(label)}: ${esc(current?.label || '')}">${swatchesHtml(current?.swatches)}<span class="menu-chip-word">${esc(current?.label || '')}</span>${CHEVRON}</button>
        ${menuCardHtml({ label, value, items })}
    </span>`;
}

const EDGE = 8;   // px the card keeps from the window's sides

/** Open and close the card in `container` (drawn by the caller) from its `[data-menu-chip]` button; a pick calls `onItem(value)`. */
export function wireMenuCard(container, onItem) {
    const doc = container.ownerDocument;
    let unkeys = null;
    const parts = () => ({ chip: container.querySelector('[data-menu-chip]'), pop: container.querySelector('.menu-chip-pop') });
    const outside = (e) => { if (!container.contains(e.target)) close(); };
    const close = () => {
        doc.removeEventListener('pointerdown', outside);
        const { chip, pop } = parts();
        if (!pop || pop.hidden) return;
        pop.hidden = true;
        chip?.setAttribute('aria-expanded', 'false');
        unkeys?.(); unkeys = null;
    };
    const open = () => {
        const { chip, pop } = parts();
        pop.hidden = false;
        chip.setAttribute('aria-expanded', 'true');
        // Kept inside the window: a button near the right side has its card moved left.
        pop.style.left = '';
        const box = pop.getBoundingClientRect?.(), over = box ? box.right - (doc.documentElement.clientWidth - EDGE) : 0;
        if (over > 0) pop.style.left = `${-Math.min(over, box.left - EDGE)}px`;
        unkeys = wireMenuKeys(pop);
        doc.addEventListener('pointerdown', outside);
    };
    container.addEventListener('click', (e) => {
        const item = e.target.closest('[data-menu-value]');
        if (item) {
            close();
            onItem(item.dataset.menuValue);
        } else if (e.target.closest('[data-menu-chip]')) (parts().pop.hidden ? open : close)();
    });
    container.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !parts().pop.hidden) { e.stopPropagation(); close(); parts().chip?.focus(); } });
    return { close, focus: () => parts().chip?.focus({ preventScroll: true }) };
}

/** Draw a menu chip into `container` and wire it: a pick calls `onPick(value)`, redraws the chip and closes. */
export function mountMenuChip(container, { label, value, items, onPick }) {
    if (!container) return null;
    let current = value;
    const draw = () => { container.innerHTML = menuChipHtml({ label, value: current, items }); };
    draw();
    const card = wireMenuCard(container, (picked) => {
        current = picked;
        draw();
        card.focus();
        onPick?.(current);
    });
    return { close: card.close, get value() { return current; } };
}
