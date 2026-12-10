// Keyboard for a pop-up menu: it takes focus as it opens, the arrow keys, Home and End move
// between its items, and focus goes back where it was when the menu closes.

const items = (menu) => [...menu.querySelectorAll('button:not(:disabled)')].filter((b) => !b.closest('[hidden]'));

/** The item `key` moves to from `current` (-1: none), or -1 when the key is not a menu key. */
export function nextMenuIndex(key, current, count) {
    if (!count) return -1;
    if (key === 'ArrowDown') return current < 0 ? 0 : (current + 1) % count;
    if (key === 'ArrowUp') return current < 0 ? count - 1 : (current - 1 + count) % count;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return -1;
}

/** Wire `menu` (already in the page). Returns a function to call as it closes. */
export function wireMenuKeys(menu) {
    const doc = menu.ownerDocument;
    const before = doc.activeElement;
    menu.addEventListener('keydown', (e) => {
        const list = items(menu);
        const to = nextMenuIndex(e.key, list.indexOf(doc.activeElement), list.length);
        if (to < 0) return;
        e.preventDefault();
        list[to].focus();
    });
    items(menu)[0]?.focus({ preventScroll: true });
    return () => { if (before?.isConnected && menu.contains(doc.activeElement)) before.focus?.({ preventScroll: true }); };
}
