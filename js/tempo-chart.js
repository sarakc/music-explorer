import { iconButtonHtml } from './action-icons.js';
import { ICONS } from './symbols.js';

const KEY = 'umm.tempoChart';
const hint = open => (open ? 'Hide' : 'Show') + ' the tempo chart';

function bpmOf(track) {
    const value = track?.bpm;
    const bpm = typeof value === 'string' || typeof value === 'number' ? Math.round(Number(value)) : 0;
    return bpm > 0 && bpm <= 9999 ? bpm : null;
}

export function tempoBins(tracks) {
    const values = tracks.map(bpmOf).filter(Boolean);
    if (values.length < 2) return null;
    const min = values.reduce((a,b) => Math.min(a,b));
    const max = values.reduce((a,b) => Math.max(a,b));
    const step = Math.floor(max / 3) - Math.floor(min / 3) >= 48 ? 6 : 3;
    const base = Math.floor(min / step);
    const bins = Array.from({ length: Math.floor(max / step) - base + 1 }, (_, index) => {
        const from = (index + base) * step;
        return { from, to: from + step - 1, count: 0 };
    });
    for (const bpm of values) bins[Math.floor(bpm / step) - base].count++;
    const most = bins.reduce((a,b) => a.count >= b.count ? a : b);
    return { step, bins, missing: tracks.length - values.length, most };
}

export function tempoButtonHtml(tracks) {
    if (!tempoBins(tracks)) return '';
    let pressed = false;
    try { pressed = globalThis.sessionStorage?.getItem(KEY) === '1'; } catch { /* optional */ }
    return iconButtonHtml('chart', hint(pressed), {
        cls: 'lp-action lp-icon', pressed, attrs: 'data-tempo-chart', glyph: ICONS.chart,
    });
}

function chartHtml(tracks, { bins, step, missing, most }, width) {
    const values = tracks.map(bpmOf).filter(Boolean);
    const min = values.reduce((a,b) => Math.min(a,b));
    const max = values.reduce((a,b) => Math.max(a,b));
    const label = `Tempo: ${values.length} tracks from ${min} to ${max} BPM, most at ${most.from} to ${most.to}`;
    const bars = bins.map(({ from, to, count }) =>
        `<span class="tempo-step" title="${from}–${to} BPM · ${count} track${count === 1 ? '' : 's'}"><i style="height:${100 * count / most.count}%"></i></span>`).join('');
    const span = bins.length * step;
    const interval = width * 10 / span < 36 ? 20 : 10;
    let ticks = '';
    for (let bpm = Math.ceil(min / interval) * interval; bpm <= max; bpm += interval) {
        const pos = (bpm - bins[0].from + 0.5) / span;
        if (missing && (1 - pos) * width < 120) break;
        ticks += `<b style="left:${pos * 100}%">${bpm}</b>`;
    }
    const note = missing ? `<span class="tempo-missing">${missing} without a BPM</span>` : '';
    return `<div class="tempo-chart" role="img" aria-label="${label}"><div class="tempo-bars">${bars}</div><div class="tempo-axis">${ticks}${note}</div></div>`;
}

export function mountTempoChart(host, tracks) {
    const button = host.querySelector('[data-tempo-chart]');
    const header = host.querySelector('.op-header');
    if (!button || !header) return;
    const data = tempoBins(tracks);
    if (!data) return;
    let open = button.getAttribute('aria-pressed') === 'true';
    function draw() {
        host.querySelector('.tempo-chart')?.remove();
        if (open) header.insertAdjacentHTML('afterend', chartHtml(tracks, data, Math.min(760, host.clientWidth)));
    }
    button.onclick = () => {
        open = !open;
        try { globalThis.sessionStorage?.setItem(KEY, open ? '1' : '0'); } catch { /* optional */ }
        button.setAttribute('aria-pressed', String(open));
        button.setAttribute('aria-label', hint(open));
        button.title = hint(open);
        draw();
    };
    draw();
}
