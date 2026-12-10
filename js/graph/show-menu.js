// The graph's Show chip (top right, beside Collection | Discover, in the app and the viewer):
// Show › Artists, Albums, Labels, Tags and Tracks, then Links, in a small menu. The checkboxes carry
// `data-atlas-show` (SHOW and SHOW_LINES in atlas-options.js): AtlasView hears their change and redraws, the focus always
// staying. Escape or a click elsewhere closes the menu. On a phone's map in the app, where the header
// is hidden, Filter follows the layers: it closes the menu and opens the filter sheet.
import { SHOW, SHOW_LINES } from './atlas-options.js';

const item = (show, [key, label], cls = '') => `<label class="show-item${cls}"><input type="checkbox" data-atlas-show="${key}"${show?.[key] ? ' checked' : ''}> ${label}</label>`;

/** `filter`: null for no Filter row, else the filter's count of conditions. */
export function showMenuHtml(show, open, { filter = null } = {}) {
    const filterRow = filter == null ? ''
        : `<button type="button" class="show-item is-filter" data-show-filter>Filter${filter > 0 ? ` <span class="n">${filter}</span>` : ''}</button>`;
    return `<button type="button" class="atlas-chip" data-show-toggle aria-expanded="${open}" aria-haspopup="true">Show</button>${open
        ? `<div class="atlas-pop show-pop" role="group" aria-label="Show">${SHOW.map(([key, label]) => item({ [key]: show?.[key] !== false }, [key, label])).join('')}${SHOW_LINES.map((line) => item(show, line, ' is-line')).join('')}${filterRow}</div>`
        : ''}`;
}

export default class ShowMenu {
    /** Draw the chip into `host`; `show()` reads what the graph shows now. With `onFilter`, the
     *  menu ends with Filter, its count from `filterCount()`. */
    constructor(host, { show = () => ({}), onFilter = null, filterCount = () => 0 } = {}) {
        this.host = host; this.show = show; this.open = false;
        this.onFilter = onFilter; this.filterCount = filterCount;
        this._outside = (e) => { if (this.open && !this.host.contains(e.target)) this.close(); };
        host.addEventListener('click', (e) => {
            if (e.target.closest('[data-show-toggle]')) this.toggle();
            else if (e.target.closest('[data-show-filter]')) { this.close(); this.onFilter?.(); }
        });
        host.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this.open) return;
            e.preventDefault(); e.stopPropagation();
            this.close({ restoreFocus: true });
        });
        host.ownerDocument.addEventListener('pointerdown', this._outside, true);
        this.render();
    }

    destroy() { this.host.ownerDocument.removeEventListener('pointerdown', this._outside, true); }

    /** Back on screen after destroy() (the map suspended and resumed): it listens for clicks elsewhere again. */
    attach() { this.host.ownerDocument.addEventListener('pointerdown', this._outside, true); }

    toggle() { if (this.open) this.close({ restoreFocus: true }); else { this.open = true; this.render(); this.host.querySelector('[data-atlas-show]')?.focus(); } }

    close({ restoreFocus = false } = {}) {
        if (!this.open) return false;
        const hadFocus = this.host.contains(this.host.ownerDocument.activeElement);
        this.open = false;
        this.render();
        if (restoreFocus || hadFocus) this.host.querySelector('[data-show-toggle]')?.focus();
        return true;
    }

    render() { this.host.innerHTML = showMenuHtml(this.show(), this.open, { filter: this.onFilter ? this.filterCount() : null }); }
}
