// Hover hints: one small, quiet word under an icon-only button (a glyph or an icon, no
// words) after a short rest of the pointer or on keyboard focus. Its text is the button's
// `data-hint`, else its `title`, else its `aria-label`; the native title tooltip is held
// back while the hint shows and put back after. `data-hint="off"` opts a button out; a
// `data-hint` on a button with words opts it in. A playlist's colour bar has one too: its genres,
// over as many lines as they take. Not on a phone: touch has no hover; there a long press on a
// symbol shows the same words over it (installPressHints).

const TARGETS = 'button, a[href], [role="button"], .pl-bar[aria-label]';
const DELAY_MS = 450;   // the pointer rests this long before a hint shows
const WARM_MS = 400;    // another icon within this long of a hint hiding shows at once
const GAP = 6;          // px between the button and its hint
const EDGE = 4;         // px the hint keeps from the window's edge

/** The text a button's hint says, or '' for none. */
export function hintText(el) {
    if (!el?.getAttribute) return '';
    const own = el.getAttribute('data-hint');
    if (own === 'off') return '';
    return (own || el.getAttribute('title') || el.getAttribute('data-hint-title') || el.getAttribute('aria-label') || '').trim();
}

/** Does a button take a hint: an icon or a glyph and no words, or its own `data-hint`? */
export function takesHint(el) {
    if (!el?.getAttribute) return false;
    const own = el.getAttribute('data-hint');
    if (own === 'off') return false;
    if (own) return true;
    // Words: two or more letters or digits in a row ("+12" and "⋯" are glyphs, "Filter" is not). Hidden words are none.
    const text = (el.innerText ?? el.textContent ?? '').replace(/\s+/g, '');
    if (/[\p{L}\p{N}]{2,}/u.test(text) || text.length > 3) return false;
    return Boolean(hintText(el));
}

/**
 * Where the hint goes: centred under the button, above it with no room below, kept inside
 * the window. `rect` is the button's client rect, `size` the hint's { width, height }; `under`, where given,
 * is the foot of what the hint may not cover (the line under the top bar).
 */
export function placeHint(rect, size, view, under = 0) {
    const w = size.width, h = size.height;
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(EDGE, Math.min(view.width - EDGE - w, left));
    let top = Math.max(rect.bottom + GAP, under);
    if (top + h > view.height - EDGE) top = Math.max(EDGE, rect.top - GAP - h);
    return { left: Math.round(left), top: Math.round(top) };
}

/** The foot of the line under the top bar, for a button at the bar's left: its hint would cover the place's name and views. */
const lineFoot = (el) => (el.closest?.('.place-left') && el.ownerDocument.querySelector('.place-line')?.getBoundingClientRect().bottom) || 0;

/** Install the hints on a document (once). Returns a function that removes them. */
export function installHoverHints(doc = globalThis.document) {
    if (!doc?.body || doc.__hoverHints) return doc?.__hoverHints || (() => {});
    if (doc.documentElement.classList.contains('is-phone')) return () => {};
    const win = doc.defaultView || globalThis;
    const tip = doc.createElement('div');
    tip.className = 'hover-hint';
    // It repeats the button's own label, so screen readers already have it.
    tip.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
    let target = null, timer = 0, hiddenAt = 0;

    const release = (el) => {
        // Give back the title held while the hint showed, unless the page set a new one.
        if (el?.hasAttribute('data-hint-title')) {
            if (!el.hasAttribute('title')) el.setAttribute('title', el.getAttribute('data-hint-title'));
            el.removeAttribute('data-hint-title');
        }
    };
    const hide = () => {
        win.clearTimeout(timer); timer = 0;
        if (!tip.hidden) hiddenAt = Date.now();
        tip.hidden = true; tip.classList.remove('is-on');
        release(target);
        target = null;
    };
    const show = (el) => {
        if (target !== el || !el.isConnected) return;
        const text = hintText(el);
        if (!text) return;
        // Hold the native title back so only one hint shows.
        if (el.hasAttribute('title')) { el.setAttribute('data-hint-title', el.getAttribute('title')); el.removeAttribute('title'); }
        tip.textContent = text;
        tip.classList.toggle('is-list', el.matches('.pl-bar'));
        // A full-screen element is the only thing drawn; elsewhere the body holds the hint.
        const host = doc.fullscreenElement || doc.body;
        if (tip.parentNode !== host) host.appendChild(tip);
        // Take the ink and ground of where the button sits (the graph's Night sky has its own).
        const cs = win.getComputedStyle?.(el);
        tip.style.setProperty('--hint-ink', cs?.getPropertyValue('--text-dim')?.trim() || '');
        tip.style.setProperty('--hint-bg', cs?.getPropertyValue('--bg')?.trim() || '');
        tip.hidden = false;
        const pos = placeHint(el.getBoundingClientRect(), { width: tip.offsetWidth, height: tip.offsetHeight },
            { width: win.innerWidth || doc.documentElement.clientWidth, height: win.innerHeight || doc.documentElement.clientHeight }, lineFoot(el));
        tip.style.left = `${pos.left}px`; tip.style.top = `${pos.top}px`;
        // Shown, then faded in on the next frame.
        const fade = () => { if (target === el) tip.classList.add('is-on'); };
        if (win.requestAnimationFrame) win.requestAnimationFrame(fade); else fade();
    };
    const arm = (el) => {
        if (el === target) return;
        hide();
        target = el;
        const warm = Date.now() - hiddenAt < WARM_MS;
        timer = win.setTimeout(() => show(el), warm ? 0 : DELAY_MS);
    };
    const candidate = (node) => {
        const el = node?.closest?.(TARGETS);
        return el && takesHint(el) ? el : null;
    };

    const onOver = (e) => {
        if (e.pointerType === 'touch') return;
        const el = candidate(e.target);
        if (el) arm(el); else if (target && !target.contains(e.target)) hide();
    };
    const onOut = (e) => {
        if (target && !target.contains(e.relatedTarget)) hide();
    };
    const onFocus = (e) => {
        const el = candidate(e.target);
        // Keyboard focus only: a click's focus already had its hover.
        if (el && el.matches?.(':focus-visible')) arm(el);
    };
    const onBlur = (e) => { if (target && e.target === target) hide(); };
    const onKey = (e) => { if (e.key === 'Escape' && target) hide(); };
    const onPress = () => { if (target) hide(); };
    const listeners = [
        ['pointerover', onOver], ['pointerout', onOut], ['focusin', onFocus], ['focusout', onBlur],
        ['keydown', onKey], ['pointerdown', onPress], ['wheel', onPress], ['scroll', onPress],
    ];
    for (const [type, fn] of listeners) doc.addEventListener(type, fn, { capture: true, passive: true });
    const remove = () => {
        hide();
        for (const [type, fn] of listeners) doc.removeEventListener(type, fn, { capture: true, passive: true });
        tip.remove();
        delete doc.__hoverHints;
    };
    doc.__hoverHints = remove;
    return remove;
}

const PRESS_MS = 500;   // a finger rests this long on a symbol before its label shows
const PRESS_SLOP = 8;   // px a finger may drift meanwhile
const PRESS_SHOW_MS = 1500;

/** Where a long-press label goes: centred over the button, clear of the finger; under it with no room above. */
export function placePressHint(rect, size, view) {
    const at = placeHint(rect, size, view);
    const above = rect.top - GAP - size.height;
    return { left: at.left, top: Math.round(above >= EDGE ? above : at.top) };
}

/**
 * A phone's long-press labels: a finger resting on a symbol (a button that takes a hover hint)
 * shows its words over it; the press that showed it doesn't also press the button. A button with
 * a long-press of its own (`data-hint="off"`) opts out. Only on a phone. Returns a function that
 * removes them.
 */
export function installPressHints(doc = globalThis.document) {
    if (!doc?.body || doc.__pressHints) return doc?.__pressHints || (() => {});
    if (!doc.documentElement.classList.contains('is-phone')) return () => {};
    const win = doc.defaultView || globalThis;
    const tip = doc.createElement('div');
    tip.className = 'hover-hint press-hint';
    tip.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
    let press = null, swallow = false, hideTimer = 0;
    const hide = () => { win.clearTimeout(hideTimer); tip.hidden = true; tip.classList.remove('is-on'); };
    const show = (el) => {
        const text = hintText(el);
        if (!text || !el.isConnected) return;
        tip.textContent = text;
        const host = doc.fullscreenElement || doc.body;
        if (tip.parentNode !== host) host.appendChild(tip);
        tip.hidden = false;
        const pos = placePressHint(el.getBoundingClientRect(), { width: tip.offsetWidth, height: tip.offsetHeight },
            { width: win.innerWidth || doc.documentElement.clientWidth, height: win.innerHeight || doc.documentElement.clientHeight });
        tip.style.left = `${pos.left}px`; tip.style.top = `${pos.top}px`;
        tip.classList.add('is-on');
        swallow = true;
        win.clearTimeout(hideTimer);
        hideTimer = win.setTimeout(hide, PRESS_SHOW_MS);
    };
    const cancel = () => { if (press) win.clearTimeout(press.timer); press = null; };
    const onDown = (e) => {
        if (e.pointerType !== 'touch') return;
        cancel(); hide(); swallow = false;
        const el = e.target?.closest?.(TARGETS);
        if (!el || !takesHint(el)) return;
        press = { el, x: e.clientX, y: e.clientY, timer: win.setTimeout(() => { const p = press; press = null; if (p) show(p.el); }, PRESS_MS) };
    };
    const onMove = (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) cancel(); };
    const onUp = () => cancel();
    // The click that ends a long-press belongs to the label.
    const onClick = (e) => { if (!swallow) return; swallow = false; e.preventDefault(); e.stopPropagation(); };
    // The label is the press's: the phone's own menu on a held link stays away.
    const onMenu = (e) => { if (swallow || press) e.preventDefault(); };
    const listeners = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp], ['click', onClick], ['contextmenu', onMenu], ['scroll', hide]];
    for (const [type, fn] of listeners) doc.addEventListener(type, fn, true);
    const remove = () => {
        cancel(); hide();
        for (const [type, fn] of listeners) doc.removeEventListener(type, fn, true);
        tip.remove();
        delete doc.__pressHints;
    };
    doc.__pressHints = remove;
    return remove;
}
