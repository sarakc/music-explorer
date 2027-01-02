// A track row dragged with ⇧ already held. Chrome never makes a drag of such a press (it stretches the text
// selection instead), so this carries it: the same drag events, in the same order, with the keys as they are at
// each moment. Every list and playlist that takes a native drag takes this one and decides Copy or Move itself.
// A press without ⇧ stays the browser's, which reports ⇧ as it is pressed or let go on the way.
import { TRACKS_MIME } from './track-drag.js';

const FAR = 5; // px the pointer moves before a press is a drag
const EDGE = 28, STEP = 10; // near the edge of a scrolling list it scrolls

export function wireShiftDrag(doc = globalThis.document, win = doc.defaultView) {
    const root = doc.documentElement;
    let press = null, drag = null;

    const send = (type, target, extra = {}) => {
        const { x: clientX, y: clientY, shiftKey } = drag;
        const event = new win.DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX, clientY, shiftKey, dataTransfer: drag.data, ...extra });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const begin = (e) => {
        const { row } = press;
        press = null;
        drag = { row, data: new win.DataTransfer(), x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, over: null, takes: false };
        // A DataTransfer made by a page ignores what a list sets here (Copy, Move), so it gets a plain one.
        Object.defineProperty(drag.data, 'dropEffect', { value: 'none', writable: true, configurable: true });
        const refused = send('dragstart', row);
        let ids = [];
        try { ids = JSON.parse(drag.data.getData(TRACKS_MIME) || '{}').ids || []; } catch { /* not tracks */ }
        if (refused || !ids.length) { drag = null; return; }
        win.getSelection?.()?.removeAllRanges?.();
        drag.label = doc.createElement('div');
        drag.label.className = 'shift-drag';
        drag.label.textContent = ids.length > 1 ? `${ids.length} tracks` : row.querySelector('.gp-t-title, [data-col="title"]')?.textContent.trim() || '1 track';
        doc.body.append(drag.label);
        drag.scroll = setInterval(scroll, 30);
    };
    /** Where the pointer is now, and what a drop there would do. */
    const over = () => {
        const target = doc.elementFromPoint(drag.x, drag.y), was = drag.over;
        if (target !== was) {
            drag.over = target;
            if (target) send('dragenter', target, { relatedTarget: was });
            if (was?.isConnected) send('dragleave', was, { relatedTarget: target });
        }
        drag.data.dropEffect = 'none';
        drag.takes = Boolean(target && send('dragover', target));
        root.dataset.shiftDrag = !drag.takes ? 'none' : drag.data.dropEffect === 'move' ? 'move' : 'copy';
        drag.label.style.transform = `translate(${drag.x + 12}px, ${drag.y + 10}px)`;
    };
    const scroll = () => {
        for (let el = drag?.over; el; el = el.parentElement) {
            if (el.scrollHeight <= el.clientHeight || !/auto|scroll/.test(win.getComputedStyle(el).overflowY)) continue;
            const box = el.getBoundingClientRect(), by = drag.y < box.top + EDGE ? -STEP : drag.y > box.bottom - EDGE ? STEP : 0, at = el.scrollTop;
            if (by) el.scrollTop += by;
            if (el.scrollTop !== at) { over(); return; }
        }
    };
    const end = (dropped) => {
        const { over: target, row } = drag;
        if (target?.isConnected) { if (dropped && drag.takes) send('drop', target); else send('dragleave', target); }
        send('dragend', row.isConnected ? row : doc.body);
        clearInterval(drag.scroll);
        drag.label.remove();
        delete root.dataset.shiftDrag;
        drag = null;
    };
    const keys = (e) => {
        if (!drag) return;
        if (e.type === 'keydown' && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); return; }
        if (e.key === 'Shift') { drag.shiftKey = e.type === 'keydown'; over(); }
    };
    const handlers = {
        mousedown: (e) => {
            if (drag) end(false);
            const row = e.button === 0 && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey ? e.target.closest?.('[draggable="true"][data-track-id]') : null;
            press = row && !e.target.closest('button, input, select, textarea, summary') ? { row, x: e.clientX, y: e.clientY } : null;
        },
        mousemove: (e) => {
            if (!press && !drag) return;
            if (!(e.buttons & 1)) { press = null; if (drag) end(false); return; }
            if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= FAR) begin(e);
            if (!drag) return;
            e.preventDefault();
            Object.assign(drag, { x: e.clientX, y: e.clientY, shiftKey: e.shiftKey });
            over();
        },
        mouseup: (e) => {
            press = null;
            if (!drag) return;
            Object.assign(drag, { x: e.clientX, y: e.clientY, shiftKey: e.shiftKey });
            over();
            end(true);
            // The press was a drag, not a ⇧-click: the click that follows it selects nothing.
            const stop = (click) => { click.preventDefault(); click.stopPropagation(); };
            win.addEventListener('click', stop, { capture: true, once: true });
            setTimeout(() => win.removeEventListener('click', stop, true));
        },
        // The browser made a drag of it after all (a press on a link): it is the browser's.
        dragstart: (e) => { if (!drag) press = null; else if (e.isTrusted) e.preventDefault(); },
        blur: (e) => { if (e.target === win || e.target === doc) { press = null; if (drag) end(false); } },
        keydown: keys, keyup: keys,
    };
    for (const [type, fn] of Object.entries(handlers)) win.addEventListener(type, fn, true);
    return () => { if (drag) end(false); for (const [type, fn] of Object.entries(handlers)) win.removeEventListener(type, fn, true); };
}
