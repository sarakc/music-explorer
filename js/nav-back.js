// The header's Back and Forward (docs/guide/navigation-and-phone.md): a ‹, on the Mac in the top bar
// between Unified's mark and the places in every view (written in the page, so the first frame has it), always there and
// faint with nowhere to go, whose hint names the place it goes to from the record of places, and
// a › that shows only when there is a step forward.

/** The ‹ glyph, for the other Backs that look like this one (the phone map's). */
export const BACK_ICON = chevron('M10 3.5 5.5 8l4.5 4.5');

/**
 * Mount both into the top bar: the page's own ‹ and › where it has them (the Mac's), else new ones (→ into `controls` when given). `back` is what ← does (the app's:
 * a phone's sheet closes first). `exit()`, with nowhere to go back to, may give `{ label, go }`:
 * a way out of the page (a visitor's map on a phone, to the snapshot), which ‹ takes instead
 * of staying faint. Returns { back, forward, sync }.
 */
export function mountNavBack(topBar, places, { doc = globalThis.document, controls = null, back: goBack = () => places.back(), exit = null } = {}) {
    const drawn = topBar.querySelector('.nav-back'), drawnForward = topBar.querySelector('.nav-forward');
    const back = drawn || doc.createElement('button');
    back.type = 'button';
    back.className = 'nav-step nav-back';
    back.innerHTML = BACK_ICON;
    const out = () => (places.canBack() ? null : exit?.() || null);
    back.addEventListener('click', () => { const way = out(); if (way) way.go(); else goBack(); });
    const title = topBar.querySelector('.view-title')?.parentElement;
    if (!drawn) { if (title?.parentElement === topBar) topBar.insertBefore(back, title); else topBar.prepend(back); }

    const forward = drawnForward || doc.createElement('button');
    forward.type = 'button';
    forward.className = 'nav-step nav-forward';
    forward.innerHTML = chevron('M6 3.5 10.5 8 6 12.5');
    forward.setAttribute('aria-label', 'Forward');
    forward.setAttribute('data-hint', 'Forward (⌘])');
    forward.addEventListener('click', () => places.forward());
    if (!drawnForward) (controls || topBar).appendChild(forward);

    const sync = () => {
        // A step with no name yet reads plain "Back", never "Back to Back".
        const can = places.canBack(), way = out(), name = can ? places.backName() : '';
        const label = can ? (name && name !== 'Back' ? `Back to ${name}` : 'Back') : way ? way.label : 'Back';
        back.disabled = !can && !way;
        back.classList.toggle('is-empty', !can && !way);
        back.setAttribute('aria-label', label);
        back.setAttribute('data-hint', `${label} (⌘[)`);
        forward.hidden = !places.canForward();
    };
    places.onChange(sync);
    sync();
    return { back, forward, sync };
}

function chevron(d) {
    return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
