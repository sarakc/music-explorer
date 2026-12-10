// Info's line off the map, on a phone: what Info's card shows, on one line of the sheet
// (info-sheet.js): its shape in its map colour, its name, and ▶ where the card can play. On
// the map the selection bar draws the line instead (graph/selection-bar.js), with its trail.
// The pure rules come first.
import { escapeHtml as esc } from './html.js';
import { markSvg } from './kind-glyph.js';

const PLAY = '<svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>';

/** The shape and name on the line; a tap on them opens Info at a third. */
export function nowHtml({ type = 'artist', name = '', colour = null, owned = true } = {}) {
    const c = String(colour || '').startsWith('#') ? colour : null;
    const glyph = `<svg class="ab-glyph" viewBox="0 0 12 12" width="13" height="13" aria-hidden="true">${markSvg(type || 'artist', 6, 6, type === 'label' ? 3.6 : 4, { fill: c, soft: c, owned })}</svg>`;
    return `<button type="button" class="il-now" data-line="open" aria-label="Info: ${esc(name)}">${glyph}<span class="ab-name">${esc(name)}</span></button>`;
}

export const lineButton = (act, label, icon) => `<button type="button" class="il-btn" data-line="${act}" aria-label="${esc(label)}">${icon}</button>`;

/** The line for what Info shows, or '' with nothing to name. */
export function infoLineHtml({ type, name, colour, canPlay = false } = {}) {
    if (!String(name || '').trim()) return '';
    return nowHtml({ type, name, colour }) + (canPlay ? lineButton('play', 'Play', PLAY) : '');
}

/** What Info's card says of its thing: the name its heading carries, the thing's map colour, and whether the card's Play is live. */
export function readCard(host, { kind = null, current = null } = {}) {
    const card = host?.querySelector?.('[data-info-card]');
    if (!kind || !card) return null;
    const name = (card.querySelector('h4 .lnk') || card.querySelector('h4'))?.textContent?.trim() || '';
    const info = host.querySelector('.has-thing');
    const play = card.querySelector('[data-play]');
    return { type: current?.type || (kind === 'track' ? 'track' : 'artist'), name, colour: info?.style?.getPropertyValue('--thing')?.trim() || null, canPlay: Boolean(play) && !play.disabled };
}

/** Keep the slot's line on what Info shows. Installed once, on a phone. */
export function installInfoLine({ slot, panel, doc = globalThis.document, win = globalThis } = {}) {
    if (!slot?.phone || !panel || slot.lines?.has('info')) return;
    const el = slot.lineHost('info');
    let last = '', queued = false, watched = null;
    const draw = () => {
        queued = false;
        const card = readCard(panel.host, panel);
        const html = infoLineHtml(card || {}), key = `${card?.colour || ''}|${html}`;
        if (key === last) return;
        last = key;
        el.innerHTML = html;
        el.hidden = !html;
        // The line sits on the thing's own ground, as Info's card does.
        if (card?.colour) el.style.setProperty('--thing', card.colour); else el.style.removeProperty('--thing');
        slot.lineChanged();
    };
    const soon = () => { if (queued) return; queued = true; (win.requestAnimationFrame || win.setTimeout)(draw); };
    const watch = () => {
        if (!panel.host || panel.host === watched || !win.MutationObserver) return;
        watched = panel.host;
        new win.MutationObserver(soon).observe(watched, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'disabled'] });
    };
    panel.onShown(() => { watch(); soon(); });
    el.addEventListener('click', (e) => {
        const act = e.target.closest?.('[data-line]')?.dataset.line;
        if (act === 'play') panel.host?.querySelector('[data-info-card] [data-play]')?.click();
        else if (act === 'open') slot.expand('details');
    });
    watch(); soon();
}
