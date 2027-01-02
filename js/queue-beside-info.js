// The queue panel and Info's card on the Mac never cover each other. Where the window has room
// the open card stays and the queue stands left of it (components.css). Where it hasn't, the card
// folds to its line while the queue is open and comes back when it closes; asking for the card
// meanwhile closes the queue. On a phone the queue is part of Now playing: nothing to do.

/** Room for the card, the queue and the gaps round them; the same width as in components.css. */
export const BOTH_FIT = '(min-width: 800px)';

export function queueBesideInfo({ slot, queuePanel, win = globalThis } = {}) {
    if (!slot || !queuePanel || slot.phone) return;
    const fits = win.matchMedia?.(BOTH_FIT) || { matches: true };
    const settle = () => slot.makeWay(queuePanel.open && !fits.matches);
    queuePanel.onOpenChange = settle;
    fits.addEventListener?.('change', settle);
    slot.onChange((view) => { if (queuePanel.open && !fits.matches && !view.collapsed) queuePanel.close({ restoreFocus: false }); });
}
