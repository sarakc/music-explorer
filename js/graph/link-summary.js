// A link pressed on the map: the two names and why they connect, in one element shared by every link. On
// the Mac it stands by the spot that was pressed; on a phone it lies along the top of Info's line. It
// changes nothing else: not the pick, the camera, the trail or what plays. The pure parts come first.
import { escapeHtml as esc } from '../html.js';
import { LAYER_NAMES } from '../explore/layers.js';
import { reasonName, reasonWordsOf } from '../connections.js';
import { markSvg } from '../kind-glyph.js';
import { ICONS } from '../symbols.js';
import { lineSample } from './connection-lines.js';
import { originWord, reasonLine } from './reason-words.js';
import { LINK } from './link-config.js';

/** How a track or album is tied to what the server links it to outright, by the other's kind. */
const DIRECT = { artist: 'By', label: 'On', album: 'On', tag: 'Tagged' };

/**
 * A pair's reasons in the interface's words, each { kind, text, origin }: one of every kind first, then the rest, at most `max`.
 * `more`: how many are left for Info. A rejected reason is no reason. `origin` is '' while it isn't known.
 */
export function summaryReasons(record, max = LINK.reasons) {
    const first = [], rest = [];
    const live = (r) => r && r.origin !== 'rejected';
    for (const r of (record?.reasons || []).filter(live)) {
        const label = LAYER_NAMES[r.reason];
        if (r.reason === 'direct') { first.push({ kind: 'direct', text: DIRECT[record.type] ? `${DIRECT[record.type]} ${record.name}` : 'Its own', origin: originWord(r) }); continue; }
        if (!label) continue;
        const words = r.reason === 'alike'
            ? (r.features || []).filter(live).map((f) => [reasonLine(f), originWord(f) || originWord(r)]).filter(([text]) => text)
            : [[reasonWordsOf(r), originWord(r)]].filter(([text]) => text);
        // A kind with no detail read still says what it is.
        if (!words.length) words.push(['', originWord(r)]);
        words.forEach(([text, origin], i) => (i ? rest : first).push({ kind: r.reason, text: [i ? '' : reasonName(r), text].filter(Boolean).join(' · '), origin }));
    }
    const all = [...first, ...rest];
    return { reasons: all.slice(0, max), more: Math.max(0, all.length - max) };
}

const nameHtml = ({ type, name, colour = null }) => `<span class="ls-name"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${markSvg(type || 'artist', 6, 6, type === 'label' ? 3.6 : 4, { fill: colour, soft: colour, owned: true })}</svg><span>${esc(name)}</span></span>`;

/** The summary's inside: `from` and `to` ({ type, name, colour }), `record` the pair's. */
export function summaryHtml({ from, to, record, info = true } = {}) {
    const { reasons, more } = summaryReasons(record);
    const row = (r) => `<li>${lineSample(r.kind)}<span>${esc(r.text)}${r.origin ? ` <i>${esc(r.origin)}</i>` : ''}</span></li>`;
    return `<div class="ls-head"><div class="ls-pair">${nameHtml(from)}${nameHtml(to)}</div>${info ? `<button type="button" class="ls-info" data-link-info aria-label="All reasons in Info" title="All reasons in Info">${ICONS.info}</button>` : ''}</div>`
        + `<ul>${reasons.map(row).join('')}</ul>${more ? `<p>+ ${more} more</p>` : ''}`;
}

/**
 * Where a card of `size` ({ w, h }) stands for the spot `at`, inside `free` ({ x0, y0, x1, y1 }): over it, else under it,
 * else beside it, else over or under and slid to a side, the first that leaves the line's two `ends` ([{ x, y }]) in sight, or most of them.
 */
export function placeSummary(at, size, free, { ends = [], gap = LINK.cardGap, edge = LINK.cardEdge } = {}) {
    const within = (v, lo, hi) => Math.max(lo, Math.min(v, hi)), { w, h } = size, x = at.x - w / 2, y = at.y - h / 2;
    const over = at.y - gap - h, under = at.y + gap, right = at.x + gap, left = at.x - gap - w;
    let best = null;
    for (const [px, py] of [[x, over], [x, under], [right, y], [left, y], [right, over], [left, over], [right, under], [left, under]]) {
        const p = { x: within(px, free.x0 + edge, free.x1 - edge - w), y: within(py, free.y0 + edge, free.y1 - edge - h) };
        const covers = (e, room) => e.x > p.x - room && e.x < p.x + w + room && e.y > p.y - room && e.y < p.y + h + room;
        const cost = (covers(at, 0) ? 3 : 0) + ends.filter((e) => covers(e, gap)).length;
        if (!best || cost < best.cost) best = { p, cost };
    }
    return best.p;
}

export default class LinkSummary {
    /** `host`: the map's own element. `onInfo(id)`: the way to every reason, in Info. `onClose()`: it went. */
    constructor({ host, onInfo = null, onClose = null, doc = globalThis.document }) {
        Object.assign(this, { host, onInfo, onClose, doc });
        this.id = null;
        const el = this.el = doc.createElement('div');
        el.className = 'link-summary';
        el.setAttribute('role', 'group');
        el.addEventListener('click', (e) => { if (e.target.closest?.('[data-link-info]')) { const id = this.id; this.close(); this.onInfo?.(id); } });
        // A press on it is not one on the map under it.
        for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'dblclick', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
    }

    get open() { return this.id != null; }

    /** The pair's summary: `record` its connection, `from` the pick, `to` the other end, the rest as in `place`. Read out politely; the keys stay where they are. */
    show({ from, to, record, ...where }) {
        const html = summaryHtml({ from, to, record, info: Boolean(this.onInfo) });
        this.id = record.id;
        this.el.setAttribute('aria-label', `${from.name} and ${to.name}`);
        this.el.setAttribute('aria-live', 'polite');
        if (!this.el.isConnected) this.host.append(this.el);
        this.el.innerHTML = html;
        this.size = null;
        this.place(where);
    }

    /**
     * By `at` (px) inside `free`, clear of the line's `ends`, or `docked`: along the top of what covers `bottom` px of the map (an upright phone's tools).
     * Called as the map moves, so it stays by its line; measured once for each pair.
     */
    place({ at, ends = [], free, bottom = 0, docked = false }) {
        if (!this.open) return;
        this.el.classList.toggle('is-docked', docked);
        this.el.style.bottom = docked ? `${Math.round(bottom)}px` : '';
        if (docked) { this.el.style.transform = ''; return; }
        this.size ||= { w: this.el.offsetWidth || 0, h: this.el.offsetHeight || 0 };
        const p = placeSummary(at, this.size, free, { ends });
        this.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    }

    /** Gone: true when it was up. */
    close() {
        if (!this.open) return false;
        this.id = null;
        this.el.remove();
        this.onClose?.();
        return true;
    }
}
