// Which in-app dialog Escape dismisses.

// Escape should only dismiss the topmost in-app dialog. Every modal backdrop
// registers its own document keydown listener, so without this guard one key
// press collapses the whole stack.
export const isTopmostBackdrop = (backdrop) => {
    const all = document.querySelectorAll('.enrich-backdrop');
    return all.length > 0 && all[all.length - 1] === backdrop;
};

/** Keep keyboard navigation inside the active confirmation or field dialog. */
export function cycleDialogFocus(event, dialog) {
    if (event.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll('input, button, a[href], select, textarea')]
        .filter(el => !el.disabled && !el.closest('[hidden]') && el.type !== 'hidden');
    const i = items.indexOf(document.activeElement);
    event.preventDefault();
    const step = event.shiftKey ? -1 : 1;
    const next = i < 0 ? (event.shiftKey ? items.length - 1 : 0) : (i + step + items.length) % items.length;
    (items[next] || dialog).focus();
}
