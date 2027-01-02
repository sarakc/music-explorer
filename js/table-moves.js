// What Random, Night sky and a phone's Re-centre do on a table (docs/guide/navigation-and-phone.md), so the
// bar works the same on a table as on the map: Re-centre goes to what is selected, else playing, and
// from there to the top; Random picks a row, selects it and brings it into view; Night sky darkens the table.
import { readSky, writeSky } from './graph/atlas-options.js';
import { MOON, SUN, tablePairHtml } from './graph/map-strip.js';

/** Night sky on a table: the map's own choice, worn by the page (`html.is-night-table`) and shown on `btn`. */
export function tableSky(btn, doc = globalThis.document) {
    const root = doc.documentElement;
    const paint = (value = readSky(undefined, root.classList.contains('skin-dark'))) => {
        const night = value === 'night', label = night ? 'Light' : 'Night sky';
        root.classList.toggle('is-night-table', night);
        btn.innerHTML = night ? SUN : MOON;
        btn.setAttribute('aria-pressed', String(night)); btn.setAttribute('aria-label', label); btn.title = label;
    };
    return { paint, toggle: () => paint(writeSky(root.classList.contains('is-night-table') ? 'light' : 'night')), leave: () => root.classList.remove('is-night-table') };
}

/** The Mac's pair on a table, at the end of the line under the top bar (`host`): `sync(on)` as the place changes. */
export function installTablePair(app, host, doc = globalThis.document) {
    if (!host || !doc) return null;
    host.innerHTML = tablePairHtml();
    const sky = tableSky(host.querySelector('[data-table-move="sky"]'), doc);
    host.addEventListener('click', (e) => {
        const b = e.target.closest?.('[data-table-move]');
        if (b?.dataset.tableMove === 'sky') sky.toggle();
        else if (b) { b.classList.remove('is-twinkle'); void b.offsetWidth; b.classList.add('is-twinkle'); randomRow(app, doc); }
    });
    // A new palette may bring its own night.
    doc.addEventListener?.('skin-changed', () => { if (!host.hidden) sky.paint(); });
    return { sync(on) { host.hidden = !on; if (on) sky.paint(); else sky.leave(); } };
}

const scroller = (doc) => doc.getElementById('contentArea')?.closest('.main-scroll');
const inView = (el, box) => { const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom; };

/** Select row `idx` of the tracks table on screen, as a tap does, and scroll to it. */
function takeRow(app, idx) {
    const track = app._lastRenderedOrdered?.[idx];
    if (!track || !app._vt?.focusRow) return false;
    app._selectedTrackIds = new Set([track.id]);
    app._lastSelectedIdx = idx;
    app._vt.focusRow(idx);
    app._syncSelectionDom?.();
    app._selectionToSlot?.();
    return true;
}

/** Draw the tiles up to `key`'s in an index (Artists, Albums, Labels, Tags) and give its tile. */
function tileOf(view, key) {
    const idx = view.shown.findIndex((it) => it.key === key);
    if (idx < 0) return null;
    while (view.drawn <= idx && view.drawn < view.shown.length) view._more();
    return [...view.grid.querySelectorAll('.entity-tile[data-key]')].find((t) => t.dataset.key === key) || null;
}

const onTracks = (app, doc) => Boolean(doc.querySelector('.library-table-wrapper') && app._vt?.focusRow);
const indexOf = (app, doc) => (app._indexView?.grid && doc.contains(app._indexView.grid) ? app._indexView : null);

/** Re-centre: the selection, else the playing track; already there, or neither, the top. */
export function recentreTable(app, doc = globalThis.document) {
    const box = scroller(doc), index = indexOf(app, doc);
    if (!box) return 'none';
    if (onTracks(app, doc)) {
        const drawn = [...doc.querySelectorAll('tr.library-table-row.row-selected')].some((r) => inView(r, box));
        const id = [...(app._selectedTrackIds || [])][0];
        if (!drawn && id != null) {
            const idx = (app._lastRenderedOrdered || []).findIndex((t) => String(t.id) === String(id));
            if (idx >= 0) { app._vt.focusRow(idx); return 'selection'; }
        }
        if (id == null && app.playerLinks?.focusRow?.()) return 'playing';
    } else if (index?.selected?.size) {
        const tile = tileOf(index, [...index.selected][0]);
        if (tile && !inView(tile, box)) { tile.scrollIntoView({ block: 'center' }); return 'selection'; }
    }
    box.scrollTo({ top: 0 });
    return 'top';
}

/** Random: a row of the table on screen, selected and in view. */
export function randomRow(app, doc = globalThis.document, random = Math.random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const index = indexOf(app, doc);
    if (onTracks(app, doc)) return takeRow(app, Math.floor(random() * (app._lastRenderedOrdered?.length || 0)));
    if (index?.shown?.length) {
        const item = pick(index.shown), tile = tileOf(index, item.key);
        if (!tile) return false;
        index.select(new Set([item.key]), item.key);
        tile.scrollIntoView({ block: 'center' });
        return true;
    }
    const row = pick([...doc.querySelectorAll('#contentArea .nr-row')]);
    if (!row) return false;
    row.scrollIntoView({ block: 'center' });
    row.click();
    return true;
}
