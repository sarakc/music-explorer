// The Collection table's columns. Each column owns how to render its cell and how to compare
// two rows when sorting, so the table renderer stays mechanical.
import { coverArtUrl, hasCoverArt } from '../cover-art.js';
import { VIEWER } from '../viewer-profile.js';
import { entityLinkHtml } from '../entity-links.js';
import { artistCreditHtml } from '../credit-links.js';
import { soundStatusMarkerHtml, statusKey } from '../sound-check-status.js';
import { attentionFor, collectionTrackTitleCell, compareTitles, playlistsCellHtml } from '../collection-columns.js';
import { keyToCamelot } from '../key-compat.js';
import { escapeHtml } from '../html.js';
import { entityId } from '../credits-graph.js';
import { tagsOf } from '../entity-index.js';
import { dayText } from '../dates.js';
import { primaryGenreTokensTrack, subgenreTokensTrack } from './genre-tokens.js';

export const textCompare = (key) => (a, b) =>
    (a[key] || '').toString().toLowerCase().localeCompare((b[key] || '').toString().toLowerCase());

export const numCompare = (key) => (a, b) => (Number(a[key]) || 0) - (Number(b[key]) || 0);

// A row with nothing in a sorted column goes last, whichever way the column is sorted.
export const isBlank = (key) => (t) => t[key] == null || t[key] === '' || t[key] === 0;

// A starred artist, label or tag has a star after its name in Favorites' table alone: `_starredNames` (table.js)
// holds their ids there and is null in every other table.
const isStarred = (app, type, name) => Boolean(app?._starredNames?.has(entityId(type, name)));

// Art-cell renderer: lazy-loaded thumb when the track has known art, muted
// placeholder tile otherwise (the public viewer has no link for many albums: the space alone,
// so rows keep one height). Clicking a thumb opens the art in an overlay.
export const artCell = (t) => {
    if (hasCoverArt(t)) {
        const src = coverArtUrl(t);
        return `<td class="col-art"><img class="art-thumb" src="${escapeHtml(src)}" loading="lazy" decoding="async" alt="" data-art-fallback data-art-open></td>`;
    }
    return `<td class="col-art"><span class="art-thumb art-placeholder"${VIEWER ? ' style="visibility:hidden"' : ''} aria-hidden="true"></span></td>`;
};

// Attention cell: blank unless the row needs something. A Sound Check verdict
// outranks a file problem; the file glyph opens the pair popover. File status
// arrives async from /api/library/{scan,drift}, so the cell carries its path
// and is re-rendered by `_refreshFilesCells` when the data lands.
export const statusCell = (t, app) => {
    const sound = app?._soundStatusFor ? app._soundStatusFor(t) : null;
    const path = (t && t.availability === 'local') ? (t.local_path || '') : '';
    const files = path && app?._filesStatusFor ? app._filesStatusFor(path) : null;
    const need = attentionFor(statusKey(sound), files);
    const attrs = `class="col-status"${path ? ` data-files-path="${escapeHtml(path)}"` : ''} data-attention="${need?.key || ''}"`;
    if (!need) return `<td ${attrs}></td>`;
    if (need.kind === 'sound') return `<td ${attrs}>${soundStatusMarkerHtml(sound, { trackId: t.id })}</td>`;
    const meta = FILES_STATUS_META[need.key];
    return `<td ${attrs}><button type="button" class="files-dot files-dot--${need.key}" data-files-path="${escapeHtml(path)}" data-files-status="${need.key}" title="${escapeHtml(meta.title)}" aria-label="${escapeHtml(meta.title)}"><span class="files-dot-glyph" aria-hidden="true">${meta.glyph}</span></button></td>`;
};

export const camelotRank = (t) => {
    const raw = String(t.tonality || '').trim();
    const camelot = keyToCamelot(raw) || (/^\d{1,2}[AB]$/i.test(raw) ? raw.toUpperCase() : null);
    if (!camelot) return Infinity;
    return parseInt(camelot, 10) * 2 + (camelot.endsWith('B') ? 1 : 0);
};

export const FILES_STATUS_META = {
    paired:   { glyph: '●', title: 'Paired (MP3 + FLAC in sync)' },
    mp3only:  { glyph: '○', title: 'MP3 only — no archived FLAC' },
    flaconly: { glyph: '◑', title: 'FLAC only — MP3 missing on disk' },
    drift:    { glyph: '◐', title: 'Drift — MP3 or FLAC changed since last sync' },
    loading:  { glyph: '·', title: 'Loading file status…' },
    unknown:  { glyph: '·', title: 'Path not found in library scan' },
};

// The widths until a column is resized: from the cover to Year they fit a 1440px window (44 more for ☆ and ♡).
export const LIBRARY_TABLE_COLUMNS = [
    {
        key: 'art', label: '', width: 32, sortable: false,
        cell: artCell,
        compare: () => 0,
    },
    {
        key: 'status', label: '', menuLabel: 'Attention', width: 36, sortable: false,
        headerTitle: 'Needs attention: × do not play · ! replace first · • listen first · ◑ MP3 missing · ◐ drift',
        cell: statusCell,
        compare: () => 0,
    },
    {
        key: 'dig', label: 'Links', width: 146,
        headerTitle: 'Local file · YouTube · Bandcamp · Beatport · Discogs · Tunebat',
        cell: (t, app) => `<td class="track-links">${app._digLinks(t)}</td>`,
        compare: (a, b) => {
            const key = (t) => [t.bandcamp_url, t.discogs_url, t.beatport_url, t.tunebat_url].filter(Boolean).join(' ').toLowerCase();
            return key(a).localeCompare(key(b));
        },
    },
    { key: 'bpm',      label: 'BPM',      width: 76,  cell: (t) => `<td>${entityLinkHtml({ type: 'bpm', name: t.bpm, text: t.bpm ? String(t.bpm) : '' })}</td>`, compare: numCompare('bpm'), blank: isBlank('bpm') },
    { key: 'title',    label: 'Title',    width: 300, cell: collectionTrackTitleCell, compare: compareTitles, blank: isBlank('title') },
    {
        key: 'artist', label: 'Artist', width: 200,
        // One link per credited artist ("Venison & Jagis" is two), as the map splits the credit.
        cell: (t, app) => t.artist
            ? `<td title="${escapeHtml(t.artist)}">${artistCreditHtml(t.artist, app?._tracksCache, { extraClass: 'cell-artist-link', starred: (name) => isStarred(app, 'artist', name) })}</td>`
            : `<td></td>`,
        compare: textCompare('artist'), blank: isBlank('artist'),
    },
    {
        key: 'genre', label: 'Genre', width: 150,
        cell: (t, app) => {
            const primary = primaryGenreTokensTrack(t);
            const sub = subgenreTokensTrack(t);
            if (!primary.length && !sub.length) return `<td></td>`;
            // One primary genre with its subgenres is ONE link that sets both facets ("Genre: Sub");
            // a genre alone or subgenres alone link to their own facet (entity-links.js).
            const link = (type, name, o = {}) => entityLinkHtml({ type, name, extraClass: `cell-token cell-token--${type}`, ...o });
            // A genre is starred as a tag, where the track has it as one. A joined link's star is its last name's, which it follows.
            const starred = (g) => isStarred(app, 'tag', g) && tagsOf(t).some((x) => entityId('tag', x) === entityId('tag', g));
            const title = escapeHtml(primary.join(', ') + (sub.length ? `: ${sub.join(', ')}` : ''));
            if (primary.length === 1) {
                const g = primary[0];
                return `<td title="${title}">${link('genre', g, { subgenres: sub, text: sub.length ? `${g}: ${sub.join(', ')}` : g, starred: starred(sub.at(-1) ?? g) })}</td>`;
            }
            const primaryHtml = primary.map((g) => link('genre', g, { starred: starred(g) })).join(', ');
            const subHtml = sub.map((s) => link('subgenre', s, { starred: starred(s) })).join(', ');
            return `<td title="${title}">${primaryHtml}${primaryHtml && subHtml ? ': ' : ''}${subHtml}</td>`;
        },
        compare: textCompare('genre'), blank: isBlank('genre'),
    },
    {
        key: 'comments', label: 'Comments', width: 210,
        cell: (t, app) => {
            const raw = (t.comments || '').trim();
            if (!raw) return `<td class="col-comments"></td>`;
            const tokens = raw.split(',').map((s) => s.trim()).filter(Boolean);
            if (!tokens.length) return `<td class="col-comments" title="${escapeHtml(raw)}">${escapeHtml(raw)}</td>`;
            const html = tokens.map((tag) =>
                `<span class="cell-token cell-token--tag"><span class="token-shape token-shape--tag" aria-hidden="true"></span>${entityLinkHtml({ type: 'tag', name: tag, starred: isStarred(app, 'tag', tag) })}</span>`
            ).join(', ');
            return `<td class="col-comments" title="${escapeHtml(tokens.join(', '))}">${html}</td>`;
        },
        compare: textCompare('comments'), blank: isBlank('comments'),
    },
    {
        key: 'label', label: 'Label', width: 150,
        cell: (t, app) => t.label
            ? `<td title="${escapeHtml(t.label)}">${entityLinkHtml({ type: 'label', name: t.label, extraClass: 'cell-label-link', starred: isStarred(app, 'label', t.label) })}</td>`
            : `<td></td>`,
        compare: textCompare('label'), blank: isBlank('label'),
    },
    { key: 'year',     label: 'Year',     width: 76,  cell: (t) => `<td>${t.year ? entityLinkHtml({ type: 'year', name: t.year }) : ''}</td>`, compare: numCompare('year'), blank: isBlank('year') },
    {
        key: 'album', label: 'Album', width: 170,
        cell: (t) => t.album
            ? `<td title="${escapeHtml(t.album)}">${entityLinkHtml({ type: 'album', name: t.album, artist: t.artist || '', extraClass: 'cell-token cell-token--album' })}</td>`
            : `<td></td>`,
        compare: textCompare('album'), blank: isBlank('album'),
    },
    {
        key: 'source', label: 'Source', width: 110,
        cell: (t) => `<td><span class="source-badge source-${t.source || t.platform}">${t.source || t.platform || ''}</span></td>`,
        compare: (a, b) => ((a.source || a.platform || '').toLowerCase()).localeCompare((b.source || b.platform || '').toLowerCase()),
    },
    {
        key: 'date_added', label: 'Added', width: 110,
        cell: (t) => `<td>${escapeHtml(dayText(t.date_added))}</td>`,
        compare: (a, b) => (a.date_added || '').localeCompare(b.date_added || ''),
        blank: isBlank('date_added'),
    },
    {
        key: 'key', label: 'Key', width: 70,
        cell: (t) => `<td>${t.tonality ? entityLinkHtml({ type: 'key', name: t.tonality }) : ''}</td>`,
        compare: (a, b) => camelotRank(a) - camelotRank(b) || textCompare('tonality')(a, b),
        blank: isBlank('tonality'),
    },
    {
        key: 'gigs', label: 'Playlists', width: 160, sortable: false,
        cell: (t, app) => playlistsCellHtml(t.id, app.__membershipIndex?.get(String(t.id))),
        compare: () => 0,
    },
];

export const COLUMN_BY_KEY = new Map(LIBRARY_TABLE_COLUMNS.map((c) => [c.key, c]));

// Playlist pages (on Gigs): position in playlist order, and × for an editable playlist.
export const playlistColumns = () => [{ key: '__pos', label: '#', width: 44, sortable: false, cell: (t, app, idx) => `<td class="col-pos">${idx + 1}</td>` }];

export const playlistSelectColumn = {
    key: '__select', label: '', width: 34, sortable: false,
    cell: (t, app) => `<td class="col-select"><input type="checkbox" class="playlist-row-select" data-playlist-row-select aria-label="Select track"${app._selectedTrackIds.has(t.id) ? ' checked' : ''}></td>`,
};

export const playlistRemoveColumn = { key: '__remove', label: '', width: 48, sortable: false, cell: (t) => `<td><button type="button" class="row-remove-btn" data-pl-remove="${escapeHtml(t.id)}" aria-label="Remove from playlist">×</button></td>` };
