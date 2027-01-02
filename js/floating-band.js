// Filter's panel on the Mac, over a map or a table: while it is open it floats under its anchor
// (`--band-x`, `--band-y`, kept inside the window): the viewer's Filter chip on the map, or
// in the app the header's Filter. A pointerdown anywhere but the panel, the anchor or a facet
// picker closes it. The app calls sync() after each header paint; with no anchor (the phone,
// whose Filter is a sheet) it does nothing.

/** The panel's anchor on the Mac, or null: the phone's Filter is a sheet. */
export function bandAnchor(doc, { phone = false } = {}) {
    if (phone) return null;
    return doc.querySelector('#placeControls [data-filter-toggle], #sectionTabs [data-filter-toggle]');
}

export function createFloatingBand({ doc = document, onClose = () => {} } = {}) {
    let state = null; // { band, chip } while floating
    const outside = (e) => {
        if (!state) return;
        const t = e.target;
        if (state.band.contains(t) || state.chip.contains(t) || t?.closest?.('.facet-pop')) return;
        onClose();
    };
    const place = () => {
        if (!state) return;
        const { band, chip } = state;
        const r = chip.getBoundingClientRect?.();
        if (!r) return;
        const width = band.getBoundingClientRect?.().width || 0;
        const maxX = (doc.defaultView?.innerWidth || 0) - width - 8;
        band.style.setProperty('--band-x', `${Math.round(Math.max(8, Math.min(r.left, maxX)))}px`);
        band.style.setProperty('--band-y', `${Math.round(r.bottom + 6)}px`);
    };
    const stop = () => {
        if (!state) return;
        state.band.classList.remove('is-floating');
        doc.removeEventListener('pointerdown', outside, true);
        doc.defaultView?.removeEventListener?.('resize', place);
        state = null;
    };
    return {
        sync({ band, chip, open }) {
            if (!band || !chip || !open) { stop(); return; }
            if (!state) {
                doc.addEventListener('pointerdown', outside, true);
                doc.defaultView?.addEventListener?.('resize', place);
            }
            state = { band, chip };
            band.classList.add('is-floating');
            place();
        },
        stop,
    };
}
