// Making and changing gigs and playlists from the Playlists list (docs/DECISIONS.md, U7): the
// "+ New" rows that end a list, and the one menu a gig or a playlist has wherever it shows: the list,
// its own page, the gig panel and the current gig's card. A visible ⋯, a right-click and, on a phone,
// a long press open it (there as a sheet). Every item is run by playlists-view.js. A listening copy
// has none of it (`canEdit`), but its pages keep what changes nothing.
import { escapeHtml as esc } from './html.js';
import { canEdit, supports } from './capabilities.js';
import { openActionMenu } from './action-menu.js';
import { LONG_PRESS_MS, pressTracker } from './phone-rows.js';
import { ICONS } from './symbols.js';
import { readWorkingGig } from './current-gig.js';
import { isStandalone, laneTrackIds } from './unified-playlists.js';
import { isLocalPlayable, localAudioPath } from './player.js';
import { offline, offlineOn } from './offline/offline.js';
import { music } from './offline/music.js';

/** "+ New gig", or "+ New playlist": in the gig `gig` ({ id, name }), else on its own. '' where nothing may be changed. */
export function newRowHtml(what, { gig = null, depth = 0 } = {}) {
    if (!canEdit()) return '';
    const [attr, words, label] = what === 'gig' ? ['data-new-gig', 'New gig', 'New gig']
        : [`data-new-playlist="${esc(gig?.id ?? '')}"`, 'New playlist', gig ? `New playlist in ${gig.name || 'Untitled'}` : 'New playlist on its own'];
    return `<li><div class="pl-row pl-new" style="--depth:${depth}"><span class="pl-caret-gap"></span><button type="button" class="pl-name" ${attr} aria-label="${esc(label)}">+ ${words}</button></div></li>`;
}

/** What a playlist's downloads are kept under, so taking it off leaves what another playlist or a single pick brought. */
export const downloadKey = (rec, lane) => `playlist:${rec.id}${lane && !isStandalone(rec) ? `:${lane.id}` : ''}`;

/** Download (what isn't picked yet) and Remove download (what this playlist picked), of the tracks in `byId`. */
function downloadItems(rec, lane, byId) {
    if (!byId || !offlineOn() || !supports('playback')) return [];
    const playable = laneTrackIds(rec, lane || { isBpmRoll: true }).map((id) => byId.get(String(id))).filter((t) => t && !t._synthetic && isLocalPlayable(t));
    const left = playable.filter((t) => !music().picked(t)).length, who = downloadKey(rec, lane);
    return [
        ...(left && !offline.away ? [['download', left < playable.length ? `Download ${left} more` : 'Download']] : []),
        ...(playable.some((t) => music().rows.get(localAudioPath(t))?.by.includes(who)) ? [['undownload', 'Remove download']] : []),
    ];
}

/**
 * What a gig (`lane` null) or a playlist is to its menu: playlistMenuItems' arguments, and its name.
 * `working`: the caller already knows; `byId`: the tracks, for Download; `page`: on its own page; `inOrder`: its table is in playlist order.
 */
export function playlistMenuOf(rec, lane = null, { byId = null, page = false, inOrder = false, working = String(readWorkingGig()) === String(rec.id) } = {}) {
    const loose = isStandalone(rec), derived = Boolean(lane?.isBpmRoll);
    return {
        on: loose ? 'loose' : lane ? 'playlist' : 'gig', name: (lane && !loose ? lane.name : rec.name) || 'Untitled',
        working, page, inOrder, derived, downloads: downloadItems(rec, lane, byId),
    };
}

/** What changes nothing, so a listening copy's page and the BPM playlist's keep it. */
const READS = ['show-collection', 'download', 'undownload'];

/**
 * The menu, as `[id, label, checked?]`. `on`: 'gig', 'playlist' (in a gig), 'loose' (a playlist on its own),
 * 'rb' (a Rekordbox row) or 'list' (a heading or the empty space). The rest is playlistMenuOf's.
 */
export function playlistMenuItems(on, { working = false, page = false, inOrder = false, derived = false, downloads = [] } = {}) {
    const rekordbox = supports('rekordbox');
    const publish = rekordbox ? [['publish', 'Publish to Rekordbox…']] : [];
    const own = [['rename', 'Rename'], ['move-copy', 'Move or copy…']];
    // A playlist's order is its table's, so only its page has it, as it has Download.
    const table = page ? [['order', 'Playlist order', inOrder], ...downloads] : [];
    const items = {
        gig: [...(page ? [] : [['open', 'Open']]), ['new-playlist', 'New playlist…'], ['rename', 'Rename'], ['working', working ? 'Clear current gig' : 'Use as current gig'],
            ['duplicate', 'Duplicate'], ...publish, ['show-collection', 'Show in Collection'], ...(rekordbox ? [['import-rb', 'Update from Rekordbox']] : []),
            ['prune', 'Prune broken tracks'], ...downloads, ['delete', 'Delete']],
        playlist: [...own, ...table, ['delete', 'Delete']],
        loose: [...own, ...publish, ...table, ['delete', 'Delete']],
        rb: rekordbox ? [['copy-rb', 'Copy to Unified']] : [],
        list: [['new-gig', 'New gig…'], ['new-playlist-loose', 'New playlist…']],
    }[on] || [];
    if (canEdit() && !derived) return items;
    return page ? items.filter(([id]) => READS.includes(id)) : [];
}

/** The visible way to a row's menu; '' for what has none. */
export const rowMoreHtml = (name, on = 'gig', cls = '') => (playlistMenuItems(on).length
    ? `<button type="button" class="pl-row-more${cls ? ` ${cls}` : ''}" data-row-more aria-haspopup="menu" aria-label="More for ${esc(name)}" title="More">${ICONS.more}</button>` : '');

/**
 * Wire `root` (the list, or a gig's playlists on a phone's page): its New rows, its right-click, its
 * long press and its ⋯. `at(row)` says what a row is (playlistMenuOf), or null for no menu; `run(id, row)` does
 * the action. `rows`: what counts as a row; `list`: the space between them has the list's own menu.
 */
export function wirePlaylistRows(root, { at, run, phone = false, sheets = null, rows = '.pl-row[data-row-id]', list = true }) {
    if (!root || !canEdit()) return;
    root.addEventListener('click', (e) => {
        const more = e.target.closest?.('[data-row-more]');
        if (more) {
            e.preventDefault();
            const r = more.getBoundingClientRect?.() || { left: 0, bottom: 0 };
            open(more, r.left, r.bottom + 4);
            return;
        }
        const b = e.target.closest?.('[data-new-gig], [data-new-playlist]');
        if (b) run(b.hasAttribute('data-new-gig') ? 'new-gig' : 'new-playlist', b);
    });
    const whatAt = (target) => {
        const row = target.closest?.(rows) || null;
        return { row, what: row ? at(row) : list ? { on: 'list', name: 'Playlists' } : null };
    };
    const open = (target, x, y) => {
        const { row, what } = whatAt(target);
        if (!what) return;
        const items = playlistMenuItems(what.on, what).map(([id, label, checked]) => ({ id, label, checked, run: () => run(id, row) }));
        openActionMenu({ items, label: what.name, x, y, phone, sheets, doc: root.ownerDocument });
    };
    // The name being edited keeps the browser's own menu and its press, as does what has no menu here.
    const editing = (el) => Boolean(el.closest?.('input')) || (!list && !whatAt(el).what);
    const doc = root.ownerDocument;
    let touch = false, timer = null, opened = false;
    const press = pressTracker();
    // The finger lifts over the sheet that just opened: that click is the press's, wherever it lands.
    const spent = (e) => { e.preventDefault(); e.stopPropagation(); fresh(); };
    const fresh = () => {
        opened = false;
        doc.removeEventListener('click', spent, true);
        doc.removeEventListener('pointerdown', fresh, true);
    };
    // Once for each press, whichever of the two says it was long.
    const held = (target, x, y) => {
        clearTimeout(timer);
        if (opened) return;
        press.up();
        opened = true;
        doc.addEventListener('click', spent, true);
        doc.addEventListener('pointerdown', fresh, true);
        open(target, x, y);
    };
    root.addEventListener('contextmenu', (e) => {
        if (editing(e.target)) return;
        e.preventDefault();
        if (!touch) open(e.target, e.clientX, e.clientY);
        // Android sends this for a long press, sometimes just before the timer below and ending the press with it.
        else held(e.target, e.clientX, e.clientY);
    });
    root.addEventListener('pointerdown', (e) => {
        touch = e.pointerType === 'touch';
        clearTimeout(timer);
        if (!touch || editing(e.target)) return;
        press.down(e.clientX, e.clientY);
        timer = setTimeout(() => { if (press.still()) held(e.target, e.clientX, e.clientY); }, LONG_PRESS_MS);
    });
    root.addEventListener('pointermove', (e) => press.move(e.clientX, e.clientY), { passive: true });
    const end = () => { clearTimeout(timer); press.up(); };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
}
