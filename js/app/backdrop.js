// Which in-app dialog Escape dismisses.

// Escape should only dismiss the topmost in-app dialog. Every modal backdrop
// registers its own document keydown listener, so without this guard one key
// press collapses the whole stack.
export const isTopmostBackdrop = (backdrop) => {
    const all = document.querySelectorAll('.enrich-backdrop');
    return all.length > 0 && all[all.length - 1] === backdrop;
};
