// The shared Tools list (Tagging, Fields, Formatting, File paths and Sound Check): one header row
// and the rows. Each row is ▶ · track · its fixes: one line in Tagging and Fields, one named line
// per field in Formatting, a File line in File paths and a Sound line in Sound Check. A proposed
// tag or label is its map mark, dashed; anything else a grey dashed chip. Rows that propose the
// same fix come from the server as one group row, which unfolds in place. A click stages that
// row's change and records its approval; the tab row's Write writes. A File paths chip picks a
// file, and the header's Rewrite rewrites the picked stored paths together (database rows only,
// with Undo). Nothing writes files here. Server contract: /api/tools/* (server/routes/tools.js).
// Spec: docs/guide/tools-and-tagging.md.
import { PendingTagDiffs } from './pending-tag-diffs.js';
import { planStage, applyStagePlan, takeBackStaged } from './tool-staging.js';
import { parseGenre, validBpm, validYear } from './tool-rules.js';
import { escapeHtml as esc } from './html.js';
import { glyphSvg, itemColour } from './kind-glyph.js';
import { ICONS } from './symbols.js';
import { entityId } from './credits-graph.js';
import { AtlasData } from './graph/atlas-data.js';
import { FacetPicker } from './facet-picker.js';
import { undoToast, undoSteps } from './undo-toast.js';
import { isWorkflowWord } from './workflow-words.js';
import { supports } from './capabilities.js';
import { readOnlyNoteHtml } from './tools-nav.js';
import { soundStatusMarkerHtml, SOUND_STATUS_META } from './sound-check-status.js';
import { dayText, dayTimeText } from './dates.js';

const PAGE = 200;
const ACCEPT_ALL = 0.8;
const FIELD_LABELS = { tags: 'Tags', label: 'Label', title: 'Title', artist: 'Artist', album: 'Album', genre: 'Genre', subgenre: 'Subgenre', bpm: 'BPM', year: 'Year', comments: 'Comments' };
const FIELD_ORDER = ['label', 'title', 'artist', 'genre', 'subgenre', 'bpm', 'year'];
const RULE_LABELS = { 'genre-grammar': 'Genre grammar', 'empty-separator': 'Empty separator', spelling: 'Spelling', 'tag-order': 'Tag order', 'junk-scrub': 'Whitespace' };
// A Formatting line's field: Comments' tags are Tags for the rules about tags.
const TAG_RULES = new Set(['spelling', 'tag-order']);
const lineLabel = (p) => (p.field === 'comments' && TAG_RULES.has(p.kind) ? 'Tags' : FIELD_LABELS[p.field] || p.field);
/** What a proposal is across a group's members: a tag spelling stages each member's own Comments. */
const keyOf = (pr) => pr.key ?? pr.value;
const TOOL_LABELS = { tagging: 'Tags', fields: 'Fields', formatting: 'Formatting', paths: 'File paths', 'sound-check': 'Sound Check' };
/** File paths' states, in the filter's order. */
export const PATH_STATE_LABELS = { resolved: 'Found', suggested: 'Suggested', ambiguous: 'Ambiguous', taken: 'Taken by another track', 'outside-roots': 'Outside library', missing: 'Missing', error: 'Not checked' };
const SOUND_CLASSES = ['do-not-play', 'replace-first', 'listen-first'];
/** Tools whose proposals Accept all covers: File paths and Sound Check are decided one by one. */
const ACCEPT_ALL_TOOLS = new Set(['tagging', 'fields', 'formatting']);
/** A path's last two folders and its file name. */
export const shortPath = (path) => String(path || '').split('/').filter(Boolean).slice(-3).join('/');

/** Sound Check's line: the result's label and its evidence (reason, bitrate). */
export function soundEvidence(status) {
    const label = SOUND_STATUS_META[status?.classification]?.label || '';
    const kbps = Number(status?.averageBitrate) > 0 ? `${Math.round(Number(status.averageBitrate) / 1000)} kb/s` : '';
    return [label, status?.reason, kbps].filter(Boolean).join(' · ');
}
const MAP_KINDS = { tags: 'tag', label: 'label' };
const FILTER_CAT = 'tool-filter';

const n = (x) => Number(x || 0).toLocaleString();
const pct = (c) => `${Math.round(c * 100)}%`;
// Spaces show as ␣; a long run shows its length instead (`␣×24`).
const shownSpaces = (s) => esc(s).replace(/ {4,}/g, (m) => `␣×${m.length}`).replace(/ /g, '␣');

/**
 * A Formatting chip: the value after the fix. Removed text is struck only when it holds a visible
 * character, and added text is marked; a fix that only trims or collapses spaces is the value alone.
 */
export function inlineDiffHtml(before, after) {
    const a = String(before ?? ''), b = String(after ?? '');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    const removed = a.slice(i, a.length - j), added = b.slice(i, b.length - j);
    const seen = (x) => /\S/.test(x);
    if (!seen(removed) && !added && b) return esc(b);
    // A value that empties shows the spaces it loses.
    return `${esc(a.slice(0, i))}${seen(removed) || !b ? `<del>${shownSpaces(removed)}</del>` : ''}${added ? `<ins>${shownSpaces(added)}</ins>` : ''}${esc(a.slice(a.length - j))}`;
}

/** The words a change touches, struck and marked whole (`Domino <del>Records</del><ins>Recording Co</ins>`). */
function wordDiffHtml(before, after) {
    const words = (x) => x.split(/(\s+)/).filter(Boolean);
    const a = words(before), b = words(after);
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    const removed = a.slice(i, a.length - j).join(''), added = b.slice(i, b.length - j).join('');
    return `${esc(a.slice(0, i).join(''))}${/\S/.test(removed) ? `<del>${shownSpaces(removed)}</del>` : ''}${added ? `<ins>${shownSpaces(added)}</ins>` : ''}${esc(a.slice(a.length - j).join(''))}`;
}

/** A Spelling chip: the new spelling, its changed letters marked; a change beyond case is `inlineDiffHtml`'s, or marks whole words when words come or go (a label's company words). */
export function spellingDiffHtml(before, after) {
    const a = String(before ?? ''), b = String(after ?? '');
    const count = (x) => x.trim().split(/\s+/).length;
    if (count(a) !== count(b)) return wordDiffHtml(a, b);
    if (a.length !== b.length || a.toLowerCase() !== b.toLowerCase()) return inlineDiffHtml(a, b);
    let out = '', run = '';
    for (let i = 0; i < b.length; i++) {
        if (a[i] !== b[i]) { run += b[i]; continue; }
        if (run) { out += `<ins>${esc(run)}</ins>`; run = ''; }
        out += esc(b[i]);
    }
    return out + (run ? `<ins>${esc(run)}</ins>` : '');
}

// The box names its field, since Missing fields' line carries no field names.
const boxPlaceholder = (field, row, hasChips) => {
    if (field === 'subgenre') return `${parseGenre(row.values?.genre).primary || 'Genre'}: …`;
    const name = FIELD_LABELS[field] || field;
    return hasChips ? `Other ${field === 'bpm' ? name : name.toLowerCase()}…` : `${name}…`;
};

export class ToolListView {
    /** With tag writes off (capabilities.js) the lists are read-only: nothing is staged, typed, accepted or dismissed.
     *  File paths writes database rows, never a file, so it stays open. */
    get readOnly() { return this.tool !== 'paths' && !supports('tagWrites'); }

    constructor({ app, fetchImpl = (...a) => fetch(...a) }) {
        this.app = app;
        this.fetch = fetchImpl;
        this.state = new Map();      // id → { choices, staged: Set<field>, conflict }
        this.declined = new Set();   // `${id}\u0000${kind}\u0000${value}` declined this session
        this.undeclined = new Set();
        this.removed = new Set();    // dismissed this session
        this.rendered = 0;
        this.resort = false;
        this.focusedId = null;
        this._queue = Promise.resolve();
    }

    get tool() { return this.route?.view; }

    async render(root, route) {
        this.root = root;
        this.route = route;
        this.state.clear();
        this.declined.clear();
        this.undeclined.clear();
        this.removed.clear();
        this.resort = false;
        this.focusedId = null;
        this.open = new Set();
        this.picker?.close({ silent: true });
        root.innerHTML = '<div class="tool-list" data-tool-list><div class="tool-state">Loading…</div></div>';
        this.el = root.querySelector('[data-tool-list]');
        await this.load();
    }

    _query() {
        const r = this.route || {};
        const q = new URLSearchParams();
        for (const k of ['field', 'tag', 'rule', 'state', 'class', 'track']) if (r[k]) q.set(k, r[k]);
        if (r.declined) q.set('declined', '1');
        const s = q.toString();
        return s ? `?${s}` : '';
    }

    async load() {
        let data;
        try {
            const res = await this.fetch(`/api/tools/${this.tool}${this._query()}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            data = await res.json();
        } catch (err) {
            this.data = null;
            this.el.innerHTML = '<div class="tool-state">Couldn’t load this list. <button type="button" class="tool-link" data-retry>Retry</button></div>';
            this.el.querySelector('[data-retry]').addEventListener('click', () => this.render(this.root, this.route));
            return;
        }
        this.data = data;
        this.rows = data.tracks || [];
        // Group rows carry their members; byId holds the tracks, groups the groups.
        this.groups = new Map();
        this.groupOf = new Map();
        const leaves = [];
        for (const r of this.rows) {
            if (!r.group) { leaves.push(r); continue; }
            this.groups.set(r.id, r);
            for (const m of r.members) { leaves.push(m); this.groupOf.set(m.id, r.id); }
        }
        this.byId = new Map(leaves.map((r) => [r.id, r]));
        this.open ||= new Set();
        this.rendered = 0;
        const atlas = new AtlasData({ fetchJson: async () => null }).atlas;
        this.colourFor = atlas ? (id) => itemColour(atlas, id) : () => null;
        await this._prepareAutocomplete();
        this._paint();
        // Marks take their map colours once the atlas is in (Info's own load, shared).
        if (!atlas) this.app?.panel?.atlasForNear?.()?.then((loaded) => {
            if (!loaded || this.data !== data || !this.el?.isConnected) return;
            this.colourFor = (id) => itemColour(loaded, id);
            this._repaintLoaded();
        });
    }

    // ── Header ──────────────────────────────────────────────────────────

    /** The filter's choices: label, count, and the route patch that picks it. */
    _filterChoices() {
        const c = this.data.filterCounts || {};
        const out = [];
        if (this.tool === 'tagging') {
            const tags = Object.entries(c).filter(([k]) => k.startsWith('tag:')).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
            for (const [k, v] of tags) out.push({ label: k.slice(4), count: v, patch: { tag: k.slice(4) } });
        } else if (this.tool === 'fields') {
            for (const f of FIELD_ORDER) if (c[f]) out.push({ label: FIELD_LABELS[f], count: c[f], patch: { field: f } });
        } else if (this.tool === 'paths') {
            for (const [state, label] of Object.entries(PATH_STATE_LABELS)) if (c[state]) out.push({ label, count: c[state], patch: { state } });
        } else if (this.tool === 'sound-check') {
            for (const cls of SOUND_CLASSES) if (c[cls]) out.push({ label: SOUND_STATUS_META[cls].label, count: c[cls], patch: { class: cls } });
        } else {
            for (const [rule, label] of Object.entries(RULE_LABELS)) if (c[rule]) out.push({ label, count: c[rule], patch: { rule } });
        }
        if (c.declined || this.route.declined) out.push({ label: 'Declined', count: c.declined || 0, patch: { declined: true } });
        return out;
    }

    /** The picked choice's label, or null for all. */
    _filterLabel() {
        const r = this.route;
        if (r.declined) return 'Declined';
        if (r.tag) return r.tag;
        if (r.field) return FIELD_LABELS[r.field] || r.field;
        if (r.rule) return RULE_LABELS[r.rule] || r.rule;
        if (r.state) return PATH_STATE_LABELS[r.state] || r.state;
        if (r.class) return SOUND_STATUS_META[r.class]?.label || r.class;
        return null;
    }

    _headerHtml() {
        const picked = this._filterLabel();
        const face = picked ? `${ICONS.filter} <b>${esc(picked)}</b>` : `${ICONS.filter} <span class="tool-n">${n(this.data.allTotal ?? this.data.total)}</span>`;
        const accept = ACCEPT_ALL_TOOLS.has(this.tool) && this.rows.some((r) => r.problems.some((p) => p.proposals.length));
        const date = this._dateText();
        return `<div class="tool-bar">
            <button type="button" class="filter-select facet-btn tool-filter${picked ? ' set' : ''}" data-filter data-filter-cat="${FILTER_CAT}" aria-haspopup="listbox" aria-expanded="false" aria-label="${picked ? `Filter: ${esc(picked)}` : 'Filter'}" title="Filter">${face}</button>
            ${this.route.track ? '<button type="button" class="tool-link" data-show-all>Show all</button>' : ''}
            <span class="tool-sp"></span>
            ${date ? `<span class="tool-date">${esc(date)}</span>` : ''}
            <button type="button" class="tool-link" data-resort${this.resort ? '' : ' hidden'}>Re-sort</button>
            ${this.tool === 'paths' && !this.readOnly ? `<label class="tool-count" data-rewrite-count hidden>Type <b></b> to confirm <input type="text" inputmode="numeric" autocomplete="off"></label><button type="button" class="tool-link" data-rewrite hidden>Rewrite</button>` : ''}
            ${accept && !this.readOnly ? `<button type="button" class="tool-link" data-accept-all data-hint="Every proposal at ${pct(ACCEPT_ALL)} or more">Accept all</button>` : ''}
            <details class="tool-more"><summary aria-label="More">⋯</summary><div class="tool-menu"><button type="button" data-open-collection>Open in Collection</button>${this.tool === 'paths' && !this.readOnly ? '<button type="button" data-check-again>Check again</button>' : ''}</div></details>
        </div>`;
    }

    /** File paths: the last check's time; Sound Check: the last run's date. */
    _dateText() {
        const src = this.data?.sources || {};
        if (this.tool === 'paths') return src.paths?.checkedAt ? dayTimeText(src.paths.checkedAt) : '';
        if (this.tool === 'sound-check') return src.sound?.checkedAt ? dayText(src.sound.checkedAt) : '';
        return '';
    }

    // ── Rows ────────────────────────────────────────────────────────────

    _st(id) {
        if (!this.state.has(id)) this.state.set(id, { choices: {}, staged: new Set(), over: {}, conflict: false });
        return this.state.get(id);
    }

    _isDeclined(id, pr) {
        const key = `${id}\u0000${pr.decline.kind}\u0000${pr.decline.value}`;
        if (this.undeclined.has(key)) return false;
        return this.declined.has(key) || !!pr.declined;
    }

    /** A group's live members. */
    _members(group) { return group.members.filter((m) => !this.removed.has(m.id)); }

    /** A member's own value for the proposal a group shows as `key`. */
    _valueFor(row, field, key) {
        for (const p of row.problems) {
            if ((p.kind === 'tags' ? 'tags' : p.field) !== field) continue;
            const pr = p.proposals.find((x) => keyOf(x) === key);
            if (pr) return pr.value;
        }
        return key;
    }

    /** Is a proposal accepted on a row (on every member of a group, each with its own value for `key`)? */
    _isOn(row, field, value, key = value) {
        if (row.group) return this._members(row).every((m) => this._isOn(m, field, this._valueFor(m, field, key)));
        const st = this._st(row.id);
        if (field === 'flag') return !!st.choices.flag;
        return field === 'tags' ? !!st.choices.tags?.add?.includes(value) : st.choices[field]?.via === 'chip' && st.choices[field].value === value;
    }

    _chipHtml(row, p, pr) {
        if (p.kind === 'sound') {
            // Never pre-accepted, and no ×: leaving it and Dismiss mark the track fine.
            const on = this._isOn(row, 'flag', pr.value);
            return `<button type="button" class="tool-chip${on ? ' is-on' : ''}" data-chip data-field="flag" data-value="${esc(pr.value)}" data-key="${esc(pr.value)}" data-dkind="" data-dvalue=""><span class="tx">Flag ${esc(pr.value)}</span></button>`;
        }
        const declined = row.group ? this._members(row).every((m) => this._isDeclined(m.id, pr)) : this._isDeclined(row.id, pr);
        const field = p.kind === 'tags' ? 'tags' : p.field;
        const on = this._isOn(row, field, pr.value, keyOf(pr));
        const named = this.tool === 'fields' ? FIELD_LABELS[field] || field : '';
        const tip = p.kind === 'file' ? pr.value
            : [named, pr.confidence != null ? pct(pr.confidence) : '', ...(pr.reasons || [])].filter(Boolean).join(' · ');
        const attrs = `data-chip data-field="${esc(field)}" data-value="${esc(pr.value)}" data-key="${esc(keyOf(pr))}" data-dkind="${esc(pr.decline.kind)}" data-dvalue="${esc(pr.decline.value)}" title="${esc(tip)}"`;
        const x = '<span class="tool-x" data-decline aria-label="Decline" title="Decline">×</span>';
        const kind = this.tool === 'formatting' ? null : MAP_KINDS[field];
        if (kind) {
            // A tag or label is its map mark: dashed while proposed, filled once accepted.
            const colour = this.colourFor?.(entityId(kind, pr.value));
            const style = colour?.fill ? ` style="--c:${esc(colour.fill)}"` : '';
            return `<button type="button" class="tool-mark${on ? ' is-on' : ''}${declined ? ' is-declined' : ''}"${style} ${attrs}>${glyphSvg(kind, { fill: colour?.fill || null, soft: colour?.soft || null, proposed: !on })}<span class="tx">${esc(pr.value)}</span>${x}</button>`;
        }
        const body = p.kind === 'file' ? esc(shortPath(pr.value))
            : this.tool !== 'formatting' || pr.plain ? esc(pr.value)
            : pr.pairs ? pr.pairs.map(([b, a]) => spellingDiffHtml(b, a)).join(', ')
                : p.kind === 'spelling' ? spellingDiffHtml(pr.before, pr.value)
                    : inlineDiffHtml(pr.before, pr.value);
        // One flex item, so the chip's gap does not open between a diff's runs.
        return `<button type="button" class="tool-chip${on ? ' is-on' : ''}${declined ? ' is-declined' : ''}" ${attrs}><span class="tx">${body}</span>${x}</button>`;
    }

    /** The track's own tags: filled marks, workflow tags left out. */
    _ownTagsHtml(current) {
        const shown = (current || []).filter((t) => !isWorkflowWord(t));
        return shown.map((t) => {
            const colour = this.colourFor?.(entityId('tag', t));
            const style = colour?.fill ? ` style="--c:${esc(colour.fill)}"` : '';
            return `<span class="tool-own"${style}>${glyphSvg('tag', { fill: colour?.fill || null, soft: colour?.soft || null })}<span class="tx">${esc(t)}</span></span>`;
        }).join('');
    }

    /** One problem's chips and box. Formatting wraps each in a named line; the others share one line. */
    _partHtml(row, p) {
        const st = this._st(row.id);
        const field = p.kind === 'tags' ? 'tags' : p.field;
        const chips = p.proposals.map((pr) => this._chipHtml(row, p, pr)).join('');
        // Typed boxes are on member rows only, and only while tags can be written.
        if (row.group) return `<span class="tool-part" data-line="${esc(field)}">${chips}</span>`;
        let tail = '';
        if (this.readOnly) tail = '';
        else if (field === 'tags') {
            const typed = (st.choices.tags?.add || []).filter((t) => !p.proposals.some((pr) => pr.value === t));
            tail = typed.map((t) => `<button type="button" class="tool-typed" data-untype="tags" data-value="${esc(t)}" title="Remove">${esc(t)}</button>`).join('')
                + `<input class="tool-box" data-box="tags" placeholder="Add tag…" list="tool-dl-tags" aria-label="Add tag">`;
        } else if (this.tool === 'fields') {
            const c = st.choices[field];
            const name = FIELD_LABELS[field] || field;
            tail = c?.via === 'typed'
                ? `<button type="button" class="tool-typed" data-untype="${esc(field)}" title="${esc(name)} · click to clear">${esc(c.value)}</button>`
                : `<input class="tool-box" data-box="${esc(field)}" placeholder="${esc(boxPlaceholder(field, row, p.proposals.length))}" ${this._listAttr(field, row)} aria-label="${esc(name)}"${field === 'bpm' || field === 'year' ? ' inputmode="numeric"' : ''}>`;
        }
        const current = field === 'tags' ? this._ownTagsHtml(p.current) : p.current?.length ? `<span class="tool-have">${p.current.map(esc).join(' · ')}</span>` : '';
        return `<span class="tool-part" data-line="${esc(field)}">${current}${chips}${tail}</span>`;
    }

    _fixesHtml(row) {
        if (this.tool === 'paths' || this.tool === 'sound-check') {
            return `<div class="tool-fixes is-named">${row.problems.map((p) => {
                const chips = p.proposals.map((pr) => this._chipHtml(row, p, pr)).join('');
                const head = p.kind === 'sound'
                    ? `${soundStatusMarkerHtml(p.status)}<span class="tool-rule"${p.status?.path ? ` title="${esc(p.status.path)}"` : ''}>${esc(soundEvidence(p.status))}</span>`
                    : `<span class="tool-rule" title="${esc(p.from || '')}">${esc([PATH_STATE_LABELS[p.state] || p.state, p.note].filter(Boolean).join(' · '))}</span>`;
                return `<span class="tool-k">${p.kind === 'sound' ? 'Sound' : 'File'}</span><span class="tool-line">${head}<span class="tool-part" data-line="${esc(p.field)}">${chips}</span></span>`;
            }).join('')}</div>`;
        }
        if (this.tool === 'formatting') {
            // The field in small capitals, the rule's name faint, then the chip.
            return `<div class="tool-fixes is-named">${row.problems.map((p) => `<span class="tool-k">${esc(lineLabel(p))}</span><span class="tool-line"><span class="tool-rule">${esc(RULE_LABELS[p.kind] || p.kind)}</span>${this._partHtml(row, p)}</span>`).join('')}</div>`;
        }
        return `<div class="tool-fixes"><span class="tool-line">${row.problems.map((p) => this._partHtml(row, p)).join('')}</span></div>`;
    }

    _listAttr(field, row) {
        if (field === 'label') return 'list="tool-dl-label"';
        if (field === 'genre') return 'list="tool-dl-genre"';
        if (field === 'subgenre') {
            const primary = parseGenre(row.values?.genre).primary.toLowerCase();
            return this.subgenreLists?.has(primary) ? `list="tool-dl-sub-${esc(this.subgenreLists.get(primary))}"` : '';
        }
        return '';
    }

    /** A group: the album (album artist, then album) or the text before, its track count, the shared marks. */
    _groupHtml(g) {
        const members = this._members(g);
        const open = this.open.has(g.id);
        const staged = members.some((m) => this._st(m.id).staged.size);
        // Whitespace's groups show their spaces; a spelling or tag order is the text as it reads.
        const name = this.tool === 'formatting'
            ? `<span class="tool-title">${TAG_RULES.has(g.problems[0]?.kind) ? esc(g.title) : shownSpaces(g.title)}</span>`
            : `${g.artist ? `<span class="tool-pre">${esc(g.artist)}</span> ` : ''}<span class="tool-title">${esc(g.title)}</span>`;
        return `<div class="tool-row is-group${open ? ' is-open' : ''}${staged ? ' is-staged' : ''}" data-row="${esc(g.id)}">
            <span class="tool-fold" data-fold-toggle aria-hidden="true"><svg width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
            <button type="button" class="tool-track tool-group-name" data-group-toggle aria-expanded="${open}">${name} <span class="tool-sub">${n(members.length)} tracks</span></button>
            ${this._fixesHtml(g)}
            <button type="button" class="tool-dismiss" data-dismiss aria-label="Nothing to fix" data-hint="Nothing to fix">×</button>
        </div>`;
    }

    /** A top-level row, and a group's members under it when it is unfolded. */
    _topHtml(row) {
        if (!row.group) return this._rowHtml(row);
        return this._groupHtml(row) + (this.open.has(row.id) ? this._members(row).map((m) => this._rowHtml(m)).join('') : '');
    }

    _rowHtml(row) {
        const st = this._st(row.id);
        const bpm = Number(row.bpm) ? ` · ${Math.round(Number(row.bpm))}` : '';
        const playing = this.app?.audioPlayer?.isCurrent?.(row.id);
        const title = row.title || '(untitled)';
        const full = [title, row.artist].filter(Boolean).join(' — ') + bpm;
        const cls = `${st.staged.size || st.choices.path ? ' is-staged' : ''}${playing ? ' is-playing' : ''}${this.focusedId === row.id ? ' is-focused' : ''}${this.groupOf?.has(row.id) ? ' is-member' : ''}`;
        return `<div class="tool-row${cls}" data-row="${esc(row.id)}">
            <button type="button" class="tool-play" data-play aria-label="Play">▶</button>
            <div class="tool-track" data-track-cell title="${esc(full)}"><span class="tool-title">${esc(title)}</span> <span class="tool-sub">${esc(row.artist)}${bpm}</span>${st.conflict ? ' <span class="tool-conflict">Changed, reload</span>' : ''}</div>
            ${this._fixesHtml(row)}
            ${this._dismissHtml()}
        </div>`;
    }

    /** Dismiss: nothing to fix; in Sound Check, the track sounds fine. */
    _dismissHtml() {
        const word = this.tool === 'sound-check' ? 'Sounds fine' : 'Nothing to fix';
        return `<button type="button" class="tool-dismiss" data-dismiss aria-label="${word}" data-hint="${word}">×</button>`;
    }

    /** Top-level rows still shown: tracks and groups with a live member. */
    _visibleRows() { return this.rows.filter((r) => (r.group ? this._members(r).length > 0 : !this.removed.has(r.id))); }

    /** Every track still shown, groups' members included. */
    _leafRows() { return this._visibleRows().flatMap((r) => (r.group ? this._members(r) : [r])); }

    _paint() {
        const rows = this._visibleRows();
        // Read-only (tag writes off): the reason stands over the rows, since a press on a mark does nothing.
        this.drawnReadOnly = this.readOnly;
        const readOnly = this.readOnly ? readOnlyNoteHtml() : '';
        if (!rows.length) {
            const bare = !this.data.allTotal && !this.removed.size && !this.route.track;
            // Sound Check with no run has found nothing because it has not looked.
            const unrun = this.tool === 'sound-check' && !this.data.sources?.sound?.checkedAt;
            const message = unrun ? '<div class="tool-state">No Sound Check run</div>'
                : this.route.track && !this.removed.size ? '<div class="tool-state" data-elsewhere>Nothing to fix here</div>' : '<div class="tool-state">Nothing to fix</div>';
            this.el.innerHTML = bare ? `${readOnly}${message}` : `${this._headerHtml()}${readOnly}${message}`;
            this._wireHeader();
            if (this.route.track && !unrun) this._linkElsewhere();
            return;
        }
        const note = this.tool === 'tagging' && this.data.sources?.similarity === 'unavailable' ? '<div class="tool-note">Similar tracks not included</div>' : '';
        this.el.innerHTML = `${this._headerHtml()}${readOnly}${note}<div class="tool-list" data-list></div><div class="tool-more-rows" data-sentinel></div>`;
        this.list = this.el.querySelector('[data-list]');
        this.rendered = 0;
        this._renderMore();
        this._wireHeader();
        this._wireList();
        // A view left while its list loaded (destroyed before this paint) holds nothing outside itself.
        if (this._destroyed) return;
        this._watchScroll();
        this._watchPlayer();
        this._watchKeys();
        // `?track=<id>`: that track's row, focused (Info shows it).
        if (this.route.track && this.byId.has(String(this.route.track))) this.focus(String(this.route.track));
    }

    /** `T` focuses Add tag… on the playing row (Tagging). */
    _watchKeys() {
        if (this._onKey) document.removeEventListener('keydown', this._onKey);
        this._onKey = (e) => {
            if (this.tool !== 'tagging' || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 't' && e.key !== 'T')) return;
            if (!this.el?.isConnected) return document.removeEventListener('keydown', this._onKey);
            if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
            const box = this.el.querySelector('.tool-row.is-playing [data-box="tags"]');
            if (!box) return;
            e.preventDefault();
            box.focus();
        };
        document.addEventListener('keydown', this._onKey);
    }

    _renderMore() {
        const rows = this._visibleRows().slice(this.rendered, this.rendered + PAGE);
        this.list.insertAdjacentHTML('beforeend', rows.map((r) => this._topHtml(r)).join(''));
        this.rendered += rows.length;
        const sentinel = this.el.querySelector('[data-sentinel]');
        const left = this._visibleRows().length - this.rendered;
        if (sentinel) sentinel.innerHTML = left > 0 ? `<button type="button" class="tool-link" data-show-more>Show more</button>` : '';
    }

    _watchScroll() {
        this._io?.disconnect();
        const sentinel = this.el.querySelector('[data-sentinel]');
        sentinel?.addEventListener('click', (e) => { if (e.target.closest('[data-show-more]')) this._renderMore(); });
        if (typeof IntersectionObserver === 'undefined' || !sentinel) return;
        this._io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting) && this.rendered < this._visibleRows().length) this._renderMore(); }, { rootMargin: '600px' });
        this._io.observe(sentinel);
    }

    _watchPlayer() {
        this._unsubPlayer?.();
        const player = this.app?.audioPlayer;
        if (!player?.subscribe) return;
        this._unsubPlayer = player.subscribe(() => {
            if (!this.el?.isConnected) { this._unsubPlayer?.(); return; }
            this.el.querySelectorAll('[data-row]').forEach((r) => r.classList.toggle('is-playing', !!player.isCurrent?.(r.dataset.row)));
        });
    }

    destroy() { this._destroyed = true; this._io?.disconnect(); this._unsubPlayer?.(); this._unsubPlayer = null; this.picker?.close({ silent: true }); if (this._onKey) document.removeEventListener('keydown', this._onKey); }

    _rowEl(id) {
        return [...(this.list?.querySelectorAll('[data-row]') || [])].find((el) => el.dataset.row === String(id)) || null;
    }

    _repaintRow(id) {
        const group = this.groups?.get(id);
        const el = this._rowEl(id);
        if (group) {
            if (!el) return;
            if (!this._members(group).length) { el.remove(); return; }
            el.outerHTML = this._groupHtml(group);
            return;
        }
        const row = this.byId.get(id);
        if (row && el) el.outerHTML = this._rowHtml(row);
        // A member's change can change its group's marks.
        const gid = this.groupOf?.get(id);
        if (gid) this._repaintRow(gid);
    }

    _refreshHeader() {
        const resort = this.el.querySelector('[data-resort]');
        if (resort) resort.hidden = !this.resort;
        this._refreshRewrite();
    }

    /** File paths' picks: `Rewrite N`, and above the confirm threshold the typed count. */
    _picks() {
        return this._leafRows().filter((r) => this._st(r.id).choices.path).map((r) => ({ trackId: r.id, to: this._st(r.id).choices.path.value }));
    }

    _refreshRewrite() {
        const btn = this.el?.querySelector('[data-rewrite]');
        if (!btn) return;
        const picks = this._picks().length;
        const over = picks > (this.data.confirmThreshold ?? 50);
        const count = this.el.querySelector('[data-rewrite-count]');
        btn.hidden = !picks;
        btn.textContent = `Rewrite ${n(picks)}`;
        count.hidden = !over;
        count.querySelector('b').textContent = n(picks);
        btn.disabled = over && Number(count.querySelector('input').value.trim()) !== picks;
    }

    _hasChoices(st) { return Object.values(st.choices).some((c) => c && (c.value || c.add?.length)); }

    // ── Wiring ──────────────────────────────────────────────────────────

    _navigate(patch) {
        const route = { view: this.tool };
        if (this.route.track && !('track' in patch)) route.track = this.route.track;
        Object.assign(route, patch);
        for (const k of Object.keys(route)) if (route[k] == null || route[k] === false) delete route[k];
        this.app.navigate(route);
    }

    _wireHeader() {
        const el = this.el;
        el.querySelector('[data-filter]')?.addEventListener('click', (e) => this._openFilter(e.currentTarget));
        el.querySelector('[data-show-all]')?.addEventListener('click', () => this._navigate({ track: null }));
        el.querySelector('[data-resort]')?.addEventListener('click', () => this.render(this.root, this.route));
        el.querySelector('[data-accept-all]')?.addEventListener('click', () => this.acceptAll());
        el.querySelector('[data-check-again]')?.addEventListener('click', () => this.checkAgain());
        el.querySelector('[data-rewrite]')?.addEventListener('click', () => this.rewritePicked());
        el.querySelector('[data-rewrite-count] input')?.addEventListener('input', () => this._refreshRewrite());
        el.querySelector('[data-open-collection]')?.addEventListener('click', () => {
            const ids = this._leafRows().map((r) => r.id);
            this.app.filterEngine?.setIds(ids, TOOL_LABELS[this.tool] || 'Tools');
            this.app.navigate({ view: 'collection' });
        });
    }

    /** Filter: the Collection filter's picker, one choice at a time. */
    _openFilter(button) {
        if (this.picker?.isOpen) { this.picker.close({ restoreFocus: true }); return; }
        const choices = this._filterChoices();
        const pick = (label) => {
            const choice = choices.find((c) => c.label === label);
            this.picker.close({ silent: true });
            const clear = { field: null, tag: null, rule: null, state: null, class: null, declined: null };
            this._navigate(choice && label !== this._filterLabel() ? { ...clear, ...choice.patch } : clear);
        };
        this.picker ||= new FacetPicker({ doc: document, onToggle: (_, v) => pick(v), onOnly: (_, v) => pick(v), onClear: () => pick(null) });
        const picked = this._filterLabel();
        this.picker.open(button, { cat: FILTER_CAT, label: 'Filter', values: choices.map((c) => c.label), counts: new Map(choices.map((c) => [c.label, c.count])), active: picked ? [picked] : [] });
    }

    _wireList() {
        const list = this.list;
        list.addEventListener('click', (e) => this._onClick(e));
        list.addEventListener('keydown', (e) => {
            const box = e.target.closest('[data-box]');
            if (box && e.key === 'Enter') { e.preventDefault(); this._commitBox(box); }
            if (box && e.key === 'Escape') { box.value = ''; box.blur(); }
        });
        list.addEventListener('input', (e) => { const box = e.target.closest('[data-box]'); if (box) { box.classList.remove('is-invalid'); box.setCustomValidity?.(''); } });
        list.addEventListener('change', (e) => { const box = e.target.closest('[data-box]'); if (box && box.value.trim()) this._commitBox(box); });
    }

    _onClick(e) {
        const rowEl = e.target.closest('[data-row]');
        if (!rowEl) return;
        const id = rowEl.dataset.row;
        const group = this.groups.get(id);
        if (this.readOnly) {
            if (group && e.target.closest('[data-group-toggle],[data-fold-toggle]')) this.unfold(group.id);
            else if (!group && e.target.closest('[data-play]')) this._play(id);
            else if (!group && e.target.closest('[data-track-cell]')) this.focus(id);
            return;
        }
        if (group) {
            const chip = e.target.closest('[data-chip]');
            if (chip) return e.target.closest('[data-decline]') ? this._declineGroup(group, chip) : this._toggleGroup(group, chip);
            if (e.target.closest('[data-dismiss]')) return this.dismiss(this._members(group).map((m) => m.id));
            if (e.target.closest('[data-group-toggle],[data-fold-toggle]')) this.unfold(group.id);
            return;
        }
        if (e.target.closest('[data-play]')) return this._play(id);
        const chip = e.target.closest('[data-chip]');
        if (chip) return e.target.closest('[data-decline]') ? this._decline(id, chip) : this._toggleChip(id, chip);
        const typed = e.target.closest('[data-untype]');
        if (typed) {
            const st = this._st(id);
            const field = typed.dataset.untype;
            if (field === 'tags') st.choices.tags.add = st.choices.tags.add.filter((t) => t !== typed.dataset.value);
            else delete st.choices[field];
            this._repaintRow(id);
            this._stage([id]);
            return;
        }
        if (e.target.closest('[data-dismiss]')) return this.dismiss([id]);
        if (e.target.closest('[data-track-cell]')) this.focus(id);
    }

    /** A press on a group's name: its members unfold in place as ordinary rows, or fold again. */
    unfold(gid) {
        const group = this.groups.get(gid);
        const el = this._rowEl(gid);
        if (!group || !el) return;
        if (this.open.has(gid)) {
            this.open.delete(gid);
            for (const m of group.members) this._rowEl(m.id)?.remove();
        } else {
            this.open.add(gid);
            el.insertAdjacentHTML('afterend', this._members(group).map((m) => this._rowHtml(m)).join(''));
        }
        this._rowEl(gid).outerHTML = this._groupHtml(group);
    }

    /** A press on a group's mark: on for every member, or off for every member when all have it; one undo step. */
    _toggleGroup(group, chip) {
        const field = chip.dataset.field, key = chip.dataset.key ?? chip.dataset.value;
        if (chip.classList.contains('is-declined')) return Promise.all(this._members(group).map((m) => this._undecline(m.id, chip, `${m.id}\u0000${chip.dataset.dkind}\u0000${chip.dataset.dvalue}`)));
        const members = this._members(group);
        const ids = members.map((m) => m.id);
        const snap = () => new Map(ids.map((id) => [id, JSON.parse(JSON.stringify(this._st(id).choices))]));
        const before = snap();
        const off = this._isOn(group, field, chip.dataset.value, key);
        for (const m of members) {
            const st = this._st(m.id);
            const value = this._valueFor(m, field, key);
            if (field === 'tags') {
                const add = st.choices.tags?.add || [];
                st.choices.tags = { add: off ? add.filter((t) => t !== value) : add.includes(value) ? add : [...add, value] };
            } else if (off) delete st.choices[field];
            else st.choices[field] = { value, via: 'chip' };
        }
        const after = snap();
        for (const id of ids) this._repaintRow(id);
        const put = (choices) => () => {
            for (const [id, c] of choices) { this._st(id).choices = JSON.parse(JSON.stringify(c)); this._repaintRow(id); }
            return this._stage(ids);
        };
        undoSteps.record({ label: `${key} on ${n(ids.length)} tracks`, undo: put(before), redo: put(after), ids: ids.length });
        return this._stage(ids);
    }

    async _declineGroup(group, chip) {
        for (const m of this._members(group)) {
            // Each member has its own value for the group's proposal (a spelling fix stages each one's own Comments).
            const el = { dataset: { ...chip.dataset, value: this._valueFor(m, chip.dataset.field, chip.dataset.key ?? chip.dataset.value) } };
            await this._decline(m.id, el);
        }
    }

    /** Focus a row: Info shows its track. */
    focus(id) {
        const before = this.focusedId;
        this.focusedId = id;
        if (before && before !== id) this._repaintRow(before);
        this._repaintRow(id);
        this.app?._toolInfo?.(id);
    }

    _toggleChip(id, chip) {
        const st = this._st(id);
        const field = chip.dataset.field, value = chip.dataset.value;
        const key = `${id}\u0000${chip.dataset.dkind}\u0000${chip.dataset.dvalue}`;
        if (chip.classList.contains('is-declined')) return this._undecline(id, chip, key);
        if (field === 'path') {
            // A pick; an ambiguous file's chips are exclusive.
            if (st.choices.path?.value === value) delete st.choices.path;
            else st.choices.path = { value, via: 'chip' };
            this._repaintRow(id);
            return this._refreshRewrite();
        }
        if (field === 'flag') {
            if (st.choices.flag) delete st.choices.flag;
            else st.choices.flag = { value, via: 'chip' };
            this._repaintRow(id);
            return this._stage([id]);
        }
        if (field === 'tags') {
            st.choices.tags ||= { add: [] };
            const add = st.choices.tags.add;
            st.choices.tags.add = add.includes(value) ? add.filter((t) => t !== value) : [...add, value];
        } else if (st.choices[field]?.via === 'chip' && st.choices[field].value === value) delete st.choices[field];
        else st.choices[field] = { value, via: 'chip' };
        this._repaintRow(id);
        this._stage([id]);
    }

    async _decline(id, chip) {
        const body = { trackId: id, kind: chip.dataset.dkind, value: chip.dataset.dvalue };
        const key = `${id}\u0000${body.kind}\u0000${body.value}`;
        try {
            const res = await this.fetch('/api/tools/decline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (err) { this.app?.showNotification?.(`Couldn’t decline: ${err.message}`, 'error'); return; }
        this.declined.add(key);
        this.undeclined.delete(key);
        const st = this._st(id);
        const field = chip.dataset.field;
        if (field === 'tags' && st.choices.tags) st.choices.tags.add = st.choices.tags.add.filter((t) => t !== chip.dataset.value);
        else if (st.choices[field]?.via === 'chip' && st.choices[field].value === chip.dataset.value) delete st.choices[field];
        this.resort = true;
        this._repaintRow(id);
        this._refreshHeader();
        if (st.staged.size) this._stage([id]);
    }

    async _undecline(id, chip, key) {
        const body = { trackId: id, kind: chip.dataset.dkind, value: chip.dataset.dvalue };
        try {
            const res = await this.fetch('/api/tools/decline', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (err) { this.app?.showNotification?.(`Couldn’t undo: ${err.message}`, 'error'); return; }
        this.declined.delete(key);
        this.undeclined.add(key);
        this._repaintRow(id);
    }

    _commitBox(box) {
        const rowEl = box.closest('[data-row]');
        const id = rowEl.dataset.row;
        const field = box.dataset.box;
        const raw = box.value.trim().normalize('NFC');
        if (!raw) return;
        const value = field === 'tags' ? raw.replace(/[,\r\n\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() : raw;
        if (field === 'bpm' && !validBpm(value)) { box.setCustomValidity?.('40–250'); box.reportValidity?.(); box.classList.add('is-invalid'); return; }
        if (field === 'year' && !validYear(value)) { box.setCustomValidity?.('1900 to next year'); box.reportValidity?.(); box.classList.add('is-invalid'); return; }
        const st = this._st(id);
        if (field === 'tags') {
            const row = this.byId.get(id);
            const have = (row.problems.find((p) => p.kind === 'tags')?.current || []).map((t) => t.toLowerCase());
            st.choices.tags ||= { add: [] };
            if (value && !have.includes(value.toLowerCase()) && !st.choices.tags.add.some((t) => t.toLowerCase() === value.toLowerCase())) st.choices.tags.add.push(value);
        } else st.choices[field] = { value, via: 'typed' };
        this._repaintRow(id);
        if (field === 'tags') this._rowEl(id)?.querySelector('[data-box="tags"]')?.focus();
        this._stage([id]);
    }

    // ── File paths ──────────────────────────────────────────────────────

    _postJson(url, body = {}) {
        return this.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            .then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => ({})) }));
    }

    /**
     * Rewrite the picked stored paths together: database rows only, one backup, with Undo. The
     * rewritten rows leave; a row changed since the check reads `Changed, reload` and nothing
     * is rewritten.
     */
    rewritePicked() {
        return this._enqueue(async () => {
            const picks = this._picks();
            if (!picks.length) return;
            const typed = this.el.querySelector('[data-rewrite-count] input')?.value.trim();
            const res = await this._postJson('/api/tools/paths/rewrite', { picks, ...(typed ? { confirm: Number(typed) } : {}) });
            if (!res.ok) {
                const stale = res.body.rows || [];
                for (const r of stale) { const st = this._st(String(r.trackId)); st.conflict = true; this._repaintRow(String(r.trackId)); }
                if (!stale.length) this.app?.showNotification?.(`Couldn’t rewrite: ${res.body.errors?.[0] || 'failed'}`, 'error');
                return;
            }
            const ids = picks.map((p) => p.trackId);
            for (const id of ids) { this.removed.add(id); this._rowEl(id)?.remove(); }
            this.app?._dropTracks?.();
            this.resort = true;
            if (!this._visibleRows().length) this._paint();
            else this._refreshHeader();
            const rewriteId = res.body.rewriteId;
            undoToast(`Rewrote ${n(ids.length)} ${ids.length === 1 ? 'path' : 'paths'}`, async () => {
                const back = await this._postJson(`/api/library/paths/rewrite/${encodeURIComponent(rewriteId)}/undo`);
                if (!back.ok) this.app?.showNotification?.(`Couldn’t undo: ${back.body.errors?.[0] || 'failed'}`, 'error');
                this.app?._dropTracks?.();
                if (this.el?.isConnected) await this.render(this.root, this.route);
            }, { ids: ids.length });
        });
    }

    /** ⋯ › Check again: a new read-only check, then the list from it. */
    async checkAgain() {
        this.el.querySelector('.tool-more')?.removeAttribute('open');
        const res = await this._postJson('/api/tools/paths/check').catch((err) => ({ ok: false, body: { errors: [err.message] } }));
        if (!res.ok) { this.app?.showNotification?.(`Check failed: ${res.body.errors?.[0] || 'failed'}`, 'error'); return; }
        await this.render(this.root, this.route);
    }

    /** Every proposal at 80% or more on the loaded rows, staged as one undo step. */
    acceptAll() {
        const before = new Map();
        for (const row of this._leafRows()) {
            const st = this._st(row.id);
            const was = JSON.stringify(st.choices);
            for (const p of row.problems) {
                const live = p.proposals.filter((pr) => !this._isDeclined(row.id, pr) && pr.confidence >= ACCEPT_ALL);
                if (!live.length) continue;
                if (p.kind === 'tags') {
                    st.choices.tags ||= { add: [] };
                    for (const pr of live) if (!st.choices.tags.add.includes(pr.value)) st.choices.tags.add.push(pr.value);
                } else if (!st.choices[p.field]) {
                    const top = [...live].sort((a, b) => b.confidence - a.confidence)[0];
                    st.choices[p.field] = { value: top.value, via: 'chip' };
                }
            }
            if (JSON.stringify(st.choices) !== was) before.set(row.id, JSON.parse(was));
        }
        if (!before.size) return this._queue;
        const after = new Map([...before.keys()].map((id) => [id, JSON.parse(JSON.stringify(this._st(id).choices))]));
        const ids = [...before.keys()];
        this._repaintLoaded();
        const put = (choices) => () => {
            for (const [id, c] of choices) this._st(id).choices = JSON.parse(JSON.stringify(c));
            this._repaintLoaded();
            return this._stage(ids);
        };
        const done = this._stage(ids);
        undoToast(`Accepted ${n(ids.length)} ${ids.length === 1 ? 'row' : 'rows'}`, put(before), { redo: put(after), ids: ids.length });
        return done;
    }

    _repaintLoaded() {
        if (!this.list) return;
        const target = Math.max(PAGE, this.rendered);
        this.list.innerHTML = '';
        this.rendered = 0;
        while (this.rendered < Math.min(target, this._visibleRows().length)) this._renderMore();
    }

    /** Runs after the staging before it: one row's changes never race. */
    _enqueue(job) {
        this._queue = this._queue.then(job).catch((err) => this.app?.showNotification?.(`Couldn’t stage: ${err.message}`, 'error'));
        return this._queue;
    }

    /**
     * Stage rows as their choices stand: what each staged before is taken back, then its
     * choices are staged again and its approval recorded. A row left with no choices
     * records nothing; its earlier approval lapses with the discarded values.
     */
    _stage(ids) {
        return this._enqueue(async () => {
            const db = this.app?.integrationManager?.database;
            if (!db) return;
            const pending = new PendingTagDiffs(db);
            for (const id of ids) {
                const st = this._st(id);
                await takeBackStaged(pending, id, st.staged, st.over);
                st.staged = new Set();
                st.over = {};
                st.conflict = false;
            }
            const items = ids.map((id) => ({ row: this.byId.get(id), choices: this._st(id).choices })).filter((it) => it.row && this._hasChoices({ choices: it.choices }));
            if (items.length) {
                const diffs = await db.listPendingTagDiffs();
                const fresh = new Map();
                for (const { row } of items) fresh.set(row.id, await db.getTrack(row.id));
                const plan = planStage(this.tool, items, { fresh, diffs, batchCap: this.data.batchCap || 2000 });
                const { approve, failed } = await applyStagePlan(plan, { pendingDiffs: pending });
                const lost = new Set(failed);
                for (const s of plan.stage) {
                    if (lost.has(s.trackId)) continue;
                    const st = this._st(s.trackId);
                    st.staged.add(s.field);
                    if (s.prior) (st.over ||= {})[s.field] = { prior: s.prior, wrote: s.proposedValue };
                }
                if (approve.length) await this._approve(approve);
                for (const id of [...plan.conflicts, ...failed]) this._st(id).conflict = true;
                if (plan.overCap.length) this.app?.showNotification?.(`Write first: the batch limit is ${n(this.data.batchCap || 2000)} tracks`, 'info');
            }
            this.resort = true;
            for (const id of ids) this._repaintRow(id);
            this._refreshHeader();
            await this.app?._refreshStaged?.();
            this.app?._toolStaged?.(ids);
        });
    }

    async _approve(items) {
        const res = await this.fetch('/api/tools/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: this.tool, items }) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
    }

    /** Dismiss: nothing to fix. What the rows staged is taken back; their approvals accept nothing, and they leave. */
    dismiss(ids) {
        const rows = ids.map((id) => this.byId.get(id)).filter(Boolean);
        if (!rows.length) return this._queue;
        return this._enqueue(async () => {
            const db = this.app?.integrationManager?.database;
            const pending = db ? new PendingTagDiffs(db) : null;
            for (const row of rows) {
                const st = this._st(row.id);
                st.choices = {};
                if (pending) await takeBackStaged(pending, row.id, st.staged, st.over);
                st.staged = new Set();
                st.over = {};
            }
            await this._approve(rows.map((row) => ({ trackId: row.id, shown: row.keys || [], accepted: {} })));
            for (const row of rows) {
                this.removed.add(row.id);
                this._rowEl(row.id)?.remove();
                const gid = this.groupOf.get(row.id);
                if (gid) this._repaintRow(gid);
            }
            this.resort = true;
            if (!this._visibleRows().length) this._paint();
            else this._refreshHeader();
            await this.app?._refreshStaged?.();
        });
    }

    /** A file written elsewhere (Info's Save): the row reads the new values, and its staged Comments is gone. */
    trackWritten(track) {
        const row = this.byId.get(String(track?.id));
        if (!row) return;
        for (const f of Object.keys(row.values || {})) if (f in track) row.values[f] = track[f] ?? '';
        const st = this._st(row.id);
        st.staged.delete('comments');
        if (st.over) delete st.over.comments;
        if (st.choices.tags) st.choices.tags = { add: [] };
        const tags = row.problems.find((p) => p.kind === 'tags');
        if (tags) tags.current = String(track.comments || '').split(',').map((t) => t.trim()).filter(Boolean);
        this._repaintRow(row.id);
    }

    async _play(id) {
        const all = await this.app._allTracks?.();
        const byId = new Map((all || []).map((t) => [String(t.id), t]));
        const queue = this._leafRows().map((r) => byId.get(r.id)).filter(Boolean);
        const track = byId.get(id);
        if (!track) return;
        await this.app.playLocalTrack?.(track, queue, { key: `tools:${this.tool}`, kind: 'tools', label: TOOL_LABELS[this.tool], route: { view: this.tool } });
    }

    async _linkElsewhere() {
        const slot = this.el.querySelector('[data-elsewhere]');
        try {
            const res = await this.fetch(`/api/tools/track/${encodeURIComponent(this.route.track)}`);
            const { tools = [] } = await res.json();
            const links = tools.filter((t) => t.tool !== this.tool).map((t) => `<a href="#/${esc(t.tool)}?track=${encodeURIComponent(this.route.track)}">${esc(TOOL_LABELS[t.tool] || t.tool)}</a>`);
            if (slot && links.length) slot.insertAdjacentHTML('beforeend', ` · ${links.join(' · ')}`);
        } catch { /* the plain message stands */ }
    }

    // ── Autocomplete ────────────────────────────────────────────────────

    async _prepareAutocomplete() {
        if (this.tool === 'formatting') return;
        let tracks = [];
        try { tracks = (await this.app?._allTracks?.()) || []; } catch { tracks = []; }
        const labels = new Map(), genres = new Map(), subs = new Map();
        const bump = (m, k) => { if (k) m.set(k, (m.get(k) || 0) + 1); };
        for (const t of tracks) {
            if (t.availability !== 'local') continue;
            bump(labels, String(t.label || '').trim());
            const g = parseGenre(t.genre);
            bump(genres, g.primary);
            if (g.primary) {
                const key = g.primary.toLowerCase();
                if (!subs.has(key)) subs.set(key, new Map());
                for (const s of g.subs) bump(subs.get(key), s);
            }
        }
        const opts = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => `<option value="${esc(v)}">`).join('');
        this.subgenreLists = new Map([...subs.keys()].map((k, i) => [k, String(i)]));
        const vocab = this.data?.vocabulary || [];
        const html = `<datalist id="tool-dl-label">${opts(labels)}</datalist><datalist id="tool-dl-genre">${opts(genres)}</datalist>`
            + [...subs.entries()].map(([k, m]) => `<datalist id="tool-dl-sub-${this.subgenreLists.get(k)}">${opts(m)}</datalist>`).join('')
            + `<datalist id="tool-dl-tags">${vocab.map((v) => `<option value="${esc(v.tag)}">`).join('')}</datalist>`;
        let holder = document.getElementById('toolDatalists');
        if (!holder) { holder = document.createElement('div'); holder.id = 'toolDatalists'; holder.hidden = true; document.body.appendChild(holder); }
        holder.innerHTML = html;
    }
}
