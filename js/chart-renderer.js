// ChartRenderer: skin-aware charts. Colors come from CSS custom properties
// at render time so skin changes propagate to live charts via `skin-changed`.

import { themeShades } from './chart-data.js';

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Convert a #rrggbb (or short #rgb) to `rgba(r,g,b,a)`. Chart.js fills need an
// alpha channel; CSS vars give us opaque hex, so we blend in JS.
function withAlpha(hex, alpha) {
    if (!hex) return `rgba(0,0,0,${alpha})`;
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${g},${b},${alpha})`;
}

// Pull all per-render colors from CSS vars each call. Cheap — these are just
// getComputedStyle reads — and keeps charts honest about the current skin.
function theme() {
    const palette = [
        cssVar('--chart-palette-0'),
        cssVar('--chart-palette-1'),
        cssVar('--chart-palette-2'),
        cssVar('--chart-palette-3'),
        cssVar('--chart-palette-4'),
        cssVar('--chart-palette-5'),
    ].filter(Boolean);
    const text = cssVar('--text-dim') || cssVar('--text');
    const border = cssVar('--border');
    const accent = cssVar('--accent') || cssVar('--accent-warm');
    const accentCool = cssVar('--accent-cool') || accent;
    return {
        palette,
        color: text,
        borderColor: withAlpha(border || text, 0.35),
        accent,
        accentCool,
        font: { family: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' },
    };
}

/** Is the card's ground dark? `hex` as the skin sets it. */
export function isDark(hex) {
    const n = parseInt(String(hex || '#ffffff').slice(1), 16);
    return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
}

// A slice's colour, or that colour striped with the card's ground.
function fillOf(colour, striped, ground) {
    if (!striped) return colour;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 8;
    const g = tile.getContext('2d');
    if (!g) return colour;
    g.fillStyle = colour; g.fillRect(0, 0, 8, 8);
    g.strokeStyle = ground; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-2, 6); g.lineTo(6, -2); g.moveTo(2, 10); g.lineTo(10, 2); g.stroke();
    return g.createPattern(tile, 'repeat') || colour;
}

/** A donut's legend as Chart.js draws it, in the slices' order, each name with its count. */
export const withCounts = (rows, data) => rows.map((row) => ({ ...row, text: `${row.text} · ${Number(data[row.index] || 0).toLocaleString()}` }));

/** The slices' fills on the skin's card, and the 2px of its ground between them (the accent round a selected one). */
function sliceStyle(labels, colours, selected) {
    const ground = cssVar('--bg-raised') || '#ffffff', t = theme();
    return {
        backgroundColor: colours({ dark: isDark(ground), shades: themeShades({ palette: t.palette, text: cssVar('--text'), ground }) }).map(({ colour, striped }) => fillOf(colour || cssVar('--text-faint'), striped, ground)),
        borderColor: labels.map((l) => (selected?.has(String(l)) ? t.accent : ground)),
        hoverBorderColor: ground,
        borderWidth: 2,
    };
}

/** A bar's name cut to what its axis has room for (about two fifths of the chart), whole in the tooltip. */
export function fitLabel(label, chartWidth, { pxPerChar = 6.1, share = 0.4, min = 10 } = {}) {
    const text = String(label ?? '');
    const max = Math.max(min, Math.floor((Number(chartWidth) || 0) * share / pxPerChar));
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// Build parallel arrays of border colors/widths for per-element selection
// highlight. Non-selected items get 0-width; selected get a 2px accent stroke.
// `labels` = labels Chart.js will plot, `selectedSet` = Set of label strings.
function selectionBorders(labels, selectedSet, accent) {
    const isSel = (lbl) => selectedSet && selectedSet.has(String(lbl));
    const borderColors = labels.map((l) => (isSel(l) ? accent : 'transparent'));
    const borderWidths = labels.map((l) => (isSel(l) ? 2 : 0));
    return { borderColors, borderWidths };
}

// Build tooltip.callbacks from a per-element provider returning { primary, related: string[] }.
// Falls back to the default formatter when no provider returns a payload.
function buildTooltipCallbacks(tooltipFor, labels, data) {
    if (typeof tooltipFor !== 'function') return undefined;
    return {
        label(ctx) {
            const value = ctx.parsed?.y ?? ctx.parsed?.x ?? ctx.parsed;
            const info = tooltipFor(labels[ctx.dataIndex], value, ctx.dataIndex) || {};
            return info.primary || `${ctx.label}: ${value}`;
        },
        afterBody(items) {
            if (!items?.length) return [];
            const item = items[0];
            const value = item.parsed?.y ?? item.parsed?.x ?? item.parsed;
            const info = tooltipFor(labels[item.dataIndex], value, item.dataIndex) || {};
            return Array.isArray(info.related) ? info.related : [];
        },
    };
}

// Find the first hit element under a mouse event — used by right-click handler.
function pickElement(chart, event) {
    const els = chart.getElementsAtEventForMode(event, 'nearest', { intersect: true }, false);
    return els && els.length ? els[0] : null;
}

function attachContextMenu(canvasId, chart, labels, onContextMenu) {
    if (typeof onContextMenu !== 'function') return;
    const el = document.getElementById(canvasId);
    if (!el) return;
    const handler = (ev) => {
        const hit = pickElement(chart, ev);
        if (!hit) return;
        ev.preventDefault();
        const value = chart.data.datasets[hit.datasetIndex].data[hit.index];
        onContextMenu({
            label: labels[hit.index],
            value,
            index: hit.index,
            clientX: ev.clientX,
            clientY: ev.clientY,
        });
    };
    el.addEventListener('contextmenu', handler);
    chart.$ctxHandler = handler;
    chart.$ctxEl = el;
}

// Module-level registry of live charts so we can re-theme on skin-changed.
// Every render adds to this; destroy() removes. We also stash a $rethemer
// closure on each chart that re-reads CSS vars and writes them into the
// chart's existing options/datasets, then calls update('none').
const _liveCharts = new Set();

function rethemeAll() {
    for (const chart of _liveCharts) {
        try {
            if (typeof chart.$rethemer === 'function') chart.$rethemer();
            chart.update('none');
        } catch (_) { /* chart may be mid-destroy */ }
    }
}

globalThis.document?.addEventListener('skin-changed', rethemeAll);

class ChartRenderer {
    constructor() {
        this._instances = {};
    }

    destroy(canvasId) {
        const inst = this._instances[canvasId];
        if (inst) {
            if (inst.$ctxEl && inst.$ctxHandler) {
                inst.$ctxEl.removeEventListener('contextmenu', inst.$ctxHandler);
            }
            _liveCharts.delete(inst);
            inst.destroy();
            delete this._instances[canvasId];
        }
    }

    _getCtx(canvasId) {
        this.destroy(canvasId);
        const el = document.getElementById(canvasId);
        if (!el) return null;
        return el.getContext('2d');
    }

    /** Read one chart's colours again (the map's have come). */
    recolour(canvasId) {
        const chart = this._instances[canvasId];
        if (chart) { chart.$rethemer(); chart.update('none'); }
    }

    _register(canvasId, chart, rethemer) {
        chart.$rethemer = rethemer;
        this._instances[canvasId] = chart;
        _liveCharts.add(chart);
    }

    renderDoughnut(canvasId, labels, data, onClick, opts = {}) {
        const ctx = this._getCtx(canvasId);
        if (!ctx) return;

        const t = theme();
        const selectedSet = opts.selected instanceof Set ? opts.selected : null;
        const tooltipCallbacks = buildTooltipCallbacks(opts.tooltipFor, labels, data);
        const chart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data,
                    ...sliceStyle(labels, opts.colours, selectedSet),
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '60%',
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: t.color, font: { size: 12 }, padding: 12, boxWidth: 12, boxHeight: 12, generateLabels: (c) => withCounts(Chart.overrides.doughnut.plugins.legend.labels.generateLabels(c), data) },
                    },
                    tooltip: tooltipCallbacks ? { callbacks: tooltipCallbacks } : undefined,
                },
                onClick: onClick ? (e, elements) => {
                    if (elements.length) onClick(labels[elements[0].index], data[elements[0].index], elements[0].index, e.native);
                } : undefined,
            },
        });
        this._register(canvasId, chart, () => {
            const th = theme();
            Object.assign(chart.data.datasets[0], sliceStyle(labels, opts.colours, selectedSet));
            if (chart.options.plugins?.legend?.labels) {
                chart.options.plugins.legend.labels.color = th.color;
            }
        });
        attachContextMenu(canvasId, chart, labels, opts.onContextMenu);
        return chart;
    }

    renderHorizontalBar(canvasId, labels, data, { maxItems = 15, onClick, onLabelClick, tooltipFor, onContextMenu, selected } = {}) {
        const ctx = this._getCtx(canvasId);
        if (!ctx) return;

        const trimmed = labels.slice(0, maxItems);
        const trimmedData = data.slice(0, maxItems);
        const tooltipCallbacks = buildTooltipCallbacks(tooltipFor, trimmed, trimmedData);
        const t = theme();
        const selectedSet = selected instanceof Set ? selected : null;
        const sel = selectionBorders(trimmed, selectedSet, t.accent);

        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: trimmed,
                datasets: [{
                    data: trimmedData,
                    // One colour: the bars are told apart by their names, not by colour.
                    backgroundColor: t.palette[1] || t.color,
                    borderColor: sel.borderColors,
                    borderWidth: sel.borderWidths,
                    borderRadius: { topRight: 4, bottomRight: 4 },
                    borderSkipped: false,
                    barThickness: 12,
                }],
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: tooltipCallbacks ? { callbacks: tooltipCallbacks } : undefined,
                },
                layout: { padding: { right: 40 } },
                scales: {
                    x: { display: false, beginAtZero: true, max: Math.max(...trimmedData) || undefined },
                    y: {
                        border: { display: false },
                        ticks: { color: t.color, font: { size: 11 }, autoSkip: false, callback(value) { return fitLabel(this.getLabelForValue(value), this.chart.width); } },
                        grid: { display: false },
                    },
                },
                onClick: (onClick || onLabelClick) ? (e, elements, chartRef) => {
                    if (elements.length) { onClick?.(trimmed[elements[0].index], trimmedData[elements[0].index], elements[0].index, e.native); return; }
                    const i = onLabelClick ? nameIndexAt(e, chartRef, trimmed.length) : null;
                    if (i != null) onLabelClick(trimmed[i], i, e.native);
                } : undefined,
                onHover: onLabelClick ? (e, elements, chartRef) => {
                    const canvas = chartRef?.canvas;
                    if (canvas) canvas.style.cursor = elements.length || nameIndexAt(e, chartRef, trimmed.length) != null ? 'pointer' : '';
                } : undefined,
            },
            plugins: [barNumbers('x')],
        });
        this._register(canvasId, chart, () => {
            const th = theme();
            const s = selectionBorders(trimmed, selectedSet, th.accent);
            chart.data.datasets[0].backgroundColor = th.palette[1] || th.color;
            chart.data.datasets[0].borderColor = s.borderColors;
            chart.data.datasets[0].borderWidth = s.borderWidths;
            chart.options.scales.y.ticks.color = th.color;
        });
        attachContextMenu(canvasId, chart, trimmed, onContextMenu);
        return chart;
    }

    renderVerticalBar(canvasId, labels, data, { onClick, tooltipFor, onContextMenu, selected, selectionKeys, ceiling = null, numbers = false } = {}) {
        const ctx = this._getCtx(canvasId);
        if (!ctx) return;

        const tooltipCallbacks = buildTooltipCallbacks(tooltipFor, labels, data);
        const t = theme();
        // `selected` is a Set of raw keys. `selectionKeys` (optional) is a
        // parallel array to `labels` holding the raw key for each bar — used
        // when display labels differ from selection values (e.g. acquisition
        // bars show formatted months but select on raw YYYY-MM).
        const selectedSet = selected instanceof Set ? selected : null;
        const keyList = Array.isArray(selectionKeys) ? selectionKeys : labels;
        const sel = selectionBorders(keyList, selectedSet, t.accent);
        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    data,
                    backgroundColor: t.palette[1] || t.color,
                    hoverBackgroundColor: t.accent,
                    borderColor: sel.borderColors,
                    borderWidth: sel.borderWidths,
                    borderRadius: { topLeft: 3, topRight: 3 },
                    borderSkipped: false,
                    maxBarThickness: 40,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: tooltipCallbacks ? { callbacks: tooltipCallbacks } : undefined,
                },
                scales: {
                    x: {
                        ticks: { color: t.color, font: { size: 11 }, maxRotation: 0, autoSkip: false },
                        grid: { display: false },
                    },
                    y: {
                        display: !numbers,
                        ticks: { color: t.color, precision: 0 },
                        grid: { color: t.borderColor },
                        beginAtZero: true,
                        max: ceiling ?? undefined,
                    },
                },
                layout: ceiling || numbers ? { padding: { top: 14 } } : undefined,
                onClick: onClick ? (e, elements) => {
                    if (elements.length) onClick(labels[elements[0].index], data[elements[0].index], elements[0].index, e.native);
                } : undefined,
            },
            plugins: ceiling ? [cutBars(ceiling)] : numbers ? [barNumbers('y')] : [],
        });
        this._register(canvasId, chart, () => {
            const th = theme();
            const s = selectionBorders(keyList, selectedSet, th.accent);
            const ds = chart.data.datasets[0];
            ds.backgroundColor = th.palette[1] || th.color;
            ds.hoverBackgroundColor = th.accent;
            ds.borderColor = s.borderColors;
            ds.borderWidth = s.borderWidths;
            chart.options.scales.x.ticks.color = th.color;
            chart.options.scales.y.ticks.color = th.color;
            chart.options.scales.y.grid.color = th.borderColor;
        });
        attachContextMenu(canvasId, chart, labels, onContextMenu);
        return chart;
    }
}

/** Each bar's number at its end, in place of an axis: `along` x (right of it) or y (over it). */
export const barNumbers = (along) => ({
    id: 'barNumbers',
    afterDatasetsDraw(chart) {
        const { ctx } = chart, { data } = chart.data.datasets[0], across = along === 'x';
        ctx.save();
        ctx.fillStyle = theme().color;
        ctx.font = `11px ${getComputedStyle(chart.canvas).fontFamily}`;
        ctx.textAlign = across ? 'left' : 'center';
        ctx.textBaseline = across ? 'middle' : 'bottom';
        chart.getDatasetMeta(0).data.forEach((bar, i) => {
            if (data[i] > 0) ctx.fillText(data[i].toLocaleString('en-US'), bar.x + (across ? 6 : 0), bar.y - (across ? 0 : 3));
        });
        ctx.restore();
    },
});

/** Bars past the scale's `ceiling`: a break near the top and the real count over it. */
export const cutBars = (ceiling) => ({
    id: 'cutBars',
    afterDatasetsDraw(chart) {
        const { ctx, chartArea: { top } } = chart;
        const { data } = chart.data.datasets[0];
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.font = `10px ${getComputedStyle(chart.canvas).fontFamily}`;
        chart.getDatasetMeta(0).data.forEach((bar, i) => {
            if (!(data[i] > ceiling)) return;
            // The break is cut out of the bar, so the card shows through in any skin.
            ctx.globalCompositeOperation = 'destination-out';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(bar.x - bar.width, top + 15);
            ctx.lineTo(bar.x + bar.width, top + 9);
            ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = theme().color;
            const count = data[i].toLocaleString('en-US');
            // Kept whole over the last bar, at the card's edge.
            const half = Math.ceil(ctx.measureText(count).width / 2);
            ctx.fillText(count, Math.min(bar.x, chart.width - half), top - 2);
        });
        ctx.restore();
    },
});

/** The bar name (y-axis label) under a point left of the plot area, or null. */
export function labelIndexAt({ x, y }, { left, top, bottom }, valueForPixel, count) {
    if (!(count > 0) || !(x < left) || y < top || y > bottom) return null;
    const i = Math.round(valueForPixel(y));
    return Number.isFinite(i) ? Math.max(0, Math.min(count - 1, i)) : null;
}

function nameIndexAt(e, chart, count) {
    const scale = chart?.scales?.y, area = chart?.chartArea;
    if (!scale || !area || e?.x == null) return null;
    return labelIndexAt({ x: e.x, y: e.y }, { left: area.left, top: scale.top, bottom: scale.bottom }, (py) => scale.getValueForPixel(py), count);
}

// Chart.js 4.4.7, vendored so Charts needs no network, loaded the first time a chart is drawn
// (Charts or an object page) and never at startup. A draw asked for before it has loaded runs
// once it has; one whose canvas is gone by then draws nothing.
let chartJs = null;
export function loadChartJs(doc = globalThis.document) {
    if (globalThis.Chart) return Promise.resolve(true);
    if (!chartJs && doc) {
        chartJs = new Promise((resolve) => {
            const script = doc.createElement('script');
            script.src = new URL('./vendor/chart.js/chart.umd.js', import.meta.url).href;
            script.addEventListener('load', () => resolve(Boolean(globalThis.Chart)), { once: true });
            script.addEventListener('error', () => { chartJs = null; resolve(false); }, { once: true });
            doc.head.append(script);
        });
    }
    return chartJs || Promise.resolve(false);
}
for (const name of ['renderDoughnut', 'renderHorizontalBar', 'renderVerticalBar']) {
    const draw = ChartRenderer.prototype[name];
    ChartRenderer.prototype[name] = function drawWhenLoaded(...args) {
        if (globalThis.Chart) return draw.apply(this, args);
        void loadChartJs().then((ok) => { if (ok) draw.apply(this, args); });
        return undefined;
    };
}

export default ChartRenderer;
