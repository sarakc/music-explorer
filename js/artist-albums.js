// An artist's albums in Info's In your library: a cover, the title, its year and count, newest
// first (release-order.js); a press unfolds its tracks in tracklist order, where they stand.
// Pure but for `wireAlbums`. What is unfolded lives on the panel's history entry, so ‹ Back finds it.
import { albumIdOf, albumArtistOf } from './album-identity.js';
import { releaseOrder } from './release-order.js';
import { coverArtUrl, hasCoverArt } from './cover-art.js';
import { glyphSvg } from './kind-glyph.js';
import { rowsHtml } from './info-items.js';
import { escapeHtml as esc } from './html.js';

/** How many albums show before "+ N more albums"; nearly every artist has no more than this. */
export const ALBUM_ROWS = 8;
/** How many tracks on no album show before "+ N more tracks". */
export const LOOSE_ROWS = 5;

const trim = (v) => String(v ?? '').trim();
const lower = (v) => trim(v).toLowerCase();
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
export const CHEVRON = '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * `tracks` (those that credit the artist) as `{ albums, loose }`, in release order. An album of the
 * artist's own is whole, its guests' tracks with it (from `all`); another's, or a compilation, holds
 * only the artist's tracks and names whose it is (`by`). `loose` are the tracks on no album.
 */
export function artistAlbums(tracks, name, all = tracks) {
    const me = lower(name), have = new Set(tracks), own = new Set(), titles = new Set();
    for (const t of tracks) {
        const id = albumIdOf(t);
        if (id && lower(albumArtistOf(t)) === me) { own.add(id); titles.add(lower(t.album)); }
    }
    const guests = own.size ? (all || []).filter((t) => !have.has(t) && titles.has(lower(t.album)) && own.has(albumIdOf(t))) : [];
    const albums = new Map(), loose = [];
    for (const t of releaseOrder([...tracks, ...guests])) {
        const id = albumIdOf(t);
        if (!id) { loose.push(t); continue; }
        let a = albums.get(id);
        if (!a) albums.set(id, a = { id, name: trim(t.album), artist: albumArtistOf(t), by: own.has(id) ? '' : albumArtistOf(t), year: 0, tracks: [] });
        const year = Number(t.year);
        if (year > 1000 && year < 10000) a.year = Math.max(a.year, year);
        a.tracks.push(t);
    }
    return { albums: [...albums.values()], loose };
}

/** Every track the list can show or play. */
export const listedTracks = ({ albums, loose }) => [...albums.flatMap((a) => a.tracks), ...loose];

/** What is unfolded to begin with: an only album is open, more than one are a list to choose from. */
export const albumsState = ({ albums }) => ({ open: albums.length === 1 ? [albums[0].id] : [], every: false, loose: LOOSE_ROWS });

/** An unfolded album: its tracks where they stand on it, then the way to the album itself. */
export const albumBodyHtml = (a, rowOf) => `${rowsHtml(a.tracks.map(rowOf))}<button type="button" class="dp-more" data-open-album="${esc(a.id)}">Open album</button>`;

function albumHtml(a, i, { open, colour, rowOf }) {
    const art = a.tracks.find(hasCoverArt), body = `info-album-${i}`;
    const facts = [a.year || '', plural(a.tracks.length, 'track'), a.by].filter(Boolean).join(' · ');
    return `<li class="ia"${colour?.fill ? ` style="--c:${esc(colour.fill)}"` : ''}>`
        + `<button type="button" class="ia-head" data-album="${esc(a.id)}" aria-expanded="${open}" aria-controls="${body}">`
        + `<span class="ia-sq">${glyphSvg('album', { fill: colour?.fill || null, soft: colour?.soft || null })}${art ? `<img src="${esc(coverArtUrl(art))}" alt="" loading="lazy" decoding="async">` : ''}</span>`
        + `<span class="ia-tx"><span class="ia-t">${esc(a.name)}</span><span class="ia-f">${esc(facts)}</span></span>${CHEVRON}</button>`
        + `<div class="ia-body" id="${body}"${open ? '' : ' hidden'}>${open ? albumBodyHtml(a, rowOf) : ''}</div></li>`;
}

/** The section: the albums, then the tracks on none. `rowOf(track)` draws a track's row; `colourOf(track)` its map colour. */
export function albumsHtml(list, state, { rowOf, colourOf = () => null }) {
    const { albums, loose } = list;
    const shown = state.every ? albums : albums.slice(0, ALBUM_ROWS), left = albums.length - shown.length, rest = loose.length - state.loose;
    return `<section class="dp-section"><h4>In your library</h4><ul class="ia-list">${shown.map((a, i) => albumHtml(a, i, { open: state.open.includes(a.id), colour: colourOf(a.tracks[0]), rowOf })).join('')}</ul>`
        + `${left > 0 ? `<button type="button" class="dp-more" data-more-albums>+ ${plural(left, 'more album')}</button>` : ''}`
        + `${loose.length ? `<div class="ia-loose"><h5>Not on an album</h5>${rowsHtml(loose.slice(0, state.loose).map(rowOf))}${rest > 0 ? `<button type="button" class="dp-more" data-more-loose>+ ${plural(rest, 'more track')}</button>` : ''}</div>` : ''}</section>`;
}

/**
 * The list's own presses. A press on an album fills or empties its fold alone (`fill(body, album)`), so
 * no cover is loaded again; showing more draws the list with the keys on the first new one (`paint(focus)`).
 */
export function wireAlbums(mount, { list, state, paint, fill, openAlbum, step }) {
    mount.addEventListener('click', (e) => {
        const at = (sel) => { const el = e.target.closest?.(sel); return el && mount.contains(el) ? el : null; };
        const head = at('[data-album]'), open = at('[data-open-album]');
        if (head) {
            const id = head.dataset.album, unfold = !state.open.includes(id), body = head.parentElement.querySelector('.ia-body');
            state.open = unfold ? [...state.open, id] : state.open.filter((x) => x !== id);
            head.setAttribute('aria-expanded', String(unfold));
            body.hidden = !unfold;
            if (unfold) fill(body, list.albums.find((a) => a.id === id)); else body.innerHTML = '';
        } else if (open) openAlbum(list.albums.find((a) => a.id === open.dataset.openAlbum));
        else if (at('[data-more-albums]')) { state.every = true; paint({ album: list.albums[ALBUM_ROWS]?.id }); }
        else if (at('[data-more-loose]')) { const next = list.loose[state.loose]; state.loose += step; paint({ track: String(next?.id) }); }
    });
}
