// The header's Back and Forward (docs/specs/2026-11-28-navigation-design.md, Part 1): one
// "← Name" before the title on every view, naming the place it goes to from the record of
// places, and a → that shows only when there is a step forward. Back keeps its column when
// there is nowhere to go, so the title beside it never moves.

/** Mount both into the top bar (→ into `controls` when given). Returns { back, forward, sync }. */
export function mountNavBack(topBar, places, { doc = globalThis.document, controls = null } = {}) {
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'nav-back';
    back.setAttribute('data-hint', 'Back (⌘[)');
    back.innerHTML = '<span class="nav-back-arrow" aria-hidden="true">←</span><span class="nav-back-name"></span>';
    back.addEventListener('click', () => places.back());
    const title = topBar.querySelector('.view-title')?.parentElement;
    if (title?.parentElement === topBar) topBar.insertBefore(back, title); else topBar.prepend(back);

    const forward = doc.createElement('button');
    forward.type = 'button';
    forward.className = 'top-bar-back-btn nav-forward';
    forward.textContent = '→';
    forward.setAttribute('aria-label', 'Forward');
    forward.title = 'Forward (⌘])';
    forward.addEventListener('click', () => places.forward());
    (controls || topBar).appendChild(forward);

    const name = back.querySelector('.nav-back-name');
    const sync = () => {
        const can = places.canBack(), text = can ? places.backName() : '';
        back.disabled = !can;
        back.classList.toggle('is-empty', !can);
        if (name.textContent !== text) name.textContent = text;
        back.setAttribute('aria-label', can ? `Back to ${text}` : 'Back');
        forward.hidden = !places.canForward();
    };
    places.onChange(sync);
    sync();
    return { back, forward, sync };
}
