// A phone's first screen (docs/guide/navigation-and-phone.md): the page's head script sets
// `html.is-opening`, and phone.css shows the palette's ground and the mark alone until the first
// place is drawn, so a half-drawn header is never seen. The Mac's header is in the page as it stays (place-card.js).

/** A phone's header is its own: take the page's Mac bar and line apart, leaving the title and search row, the tab row and what narrows the list. */
export function phoneHeader(doc = globalThis.document) {
    const bar = doc.querySelector('.place-bar');
    if (!bar) return;
    const topBar = bar.querySelector('.top-bar');
    // The count stays with the title: the views write it, and a phone's line shows it (phone-card.js).
    topBar.querySelector('.view-title')?.after(bar.querySelector('#viewSubtitle'));
    for (const el of topBar.querySelectorAll('.place-left, .place-right')) el.remove();
    const line = bar.querySelector('#filterLine'), band = doc.querySelector('#filterBand');
    band?.after(line);
    bar.replaceWith(topBar, bar.querySelector('#sectionTabs'));
}

/** The first place is on screen (or the app failed to start): show the page. */
export function opened(doc = globalThis.document) {
    doc?.documentElement?.classList.remove('is-opening');
}
