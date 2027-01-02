// The Info tab: the `track` and `entity` panel views. One panel with a history
// (detail-panel.js): the selected track is the root, a name pushes that entity,
// ‹ pops back. Both show the card, their rows in the library, then Connections and the facts;
// a track adds the tag editor. Each part is its own group (`groundsHtml`).
//
// The card's last line is the Tags control (tags-control.js): the track's tags and its
// suggestions. Tags and the editor's fields are one draft with one Save line pinned to
// Info's foot. Save writes nothing by itself: it stages the changed frames and runs the
// review drawer's write sequence (`writeStaged`: Rekordbox check, write, notification with
// Undo). Nothing is written on a keystroke.
import { PHONE } from './phone.js';
import { ICONS } from './symbols.js';
import { walkFrom } from './graph/walk-from.js';
import { openEntity, isFilterYear, opensElsewhere } from './entity-links.js';
import { buildRoute } from './router.js';
import { playlistLinkRoute } from './collection-columns.js';
import { graphRouteFor, GRAPH_ICON, GRID_ICON } from './graph-tabs.js';
import { DISCOVER_FROM, canDiscoverFrom } from './discover-from.js';
import { siteLinks, siteRowHtml, setSiteLink } from './site-links.js';
import {
    registerPanelView, ENTITY_TYPES, LIBRARY_ROWS, MORE_ROWS, entityTracks, libraryRows, externalLinks, selectedLine, matchesContext,
} from './detail-panel.js';
import { coverArtUrl, hasCoverArt } from './cover-art.js';
import { entityId, albumArtistId, leadArtistId } from './credits-graph.js';
import { albumIdOf, albumArtistOf } from './album-identity.js';
import { itemColour, albumColour } from './kind-glyph.js';
import { fromNeighbours, mountConnections, reasonName } from './connections.js';
import { hasGraph } from './graph-tabs.js';
import { outsideNear } from './graph/outside-near.js';
import { splitGenreField } from './filter-rules.js';
import { parseCommentTags, serializeCommentTags, sortCommentTags } from './comment-tags.js';
import { trackPath } from './track-review.js';
import { isLocalPlayable, stashIconHtml } from './player.js';
import { isStashedTrack } from './stash.js';
import { setStashed } from './stash-action.js';
import { mappedFields } from './mapped-fields.js';
import { escapeHtml as esc } from './html.js';
import { creditHtml, creditedArtists } from './credit-links.js';
import { isPlaceholderArtist } from './artist-credits.js';
import { storedDiscogsImage } from './entity-pictures.js';
import { mountInfoFacts, openFact, connectionsCardHtml, ownedNames, paintConnections } from './facts-view.js';
import { VIEWER, visitorHides } from './viewer-profile.js';
import { supports, canEdit } from './capabilities.js';
import { trackRowHtml, rowsHtml, shortReason, shortWords } from './info-items.js';
import { originWord, reasonLine } from './graph/reason-words.js';
import {
    tagsControlHtml, wireTagsControl, withTag, withoutTag, draftFrom, shownSuggestions,
    loadSuggestions, loadVocabulary, declineSuggestion, learnFromSave, stagedComments,
} from './tags-control.js';
import { artistAlbums, albumsState, albumsHtml, albumBodyHtml, listedTracks, wireAlbums, CHEVRON } from './artist-albums.js';
import { releaseOrder } from './release-order.js';
import { AtlasData } from './graph/atlas-data.js';
import { BUILT_IN, STAR, HEART, markPairHtml, paintMark, favoritesGroupHtml, wireFavoritesGroup } from './favorite-marks.js';

export { selectedLine };

const trim = (v) => String(v ?? '').trim();
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

export const NEAR_TYPES = ['artist', 'label', 'tag', 'album', 'track'];
export const SIMILAR_FETCH = 30;

// ---- editor (pure) ----

/** The five controls over four frames: Genre and Subgenre share `genre`; Tags is `comments`. */
export function editorModel(track) {
    const { genres, subgenres } = splitGenreField(track?.genre);
    return {
        genre: genres[0] || '',
        subgenre: subgenres[0] || '',
        label: trim(track?.label),
        year: trim(track?.year),
        tags: sortCommentTags(parseCommentTags(track?.comments)),
    };
}

/** The tags plus text typed in the + field and not yet committed (`tagDraft`): it counts and saves as a tag. */
export function withDraft(m) {
    const tags = (m.tags || []).map(trim).filter(Boolean);
    const draft = trim(m.tagDraft);
    return draft && !tags.some((t) => t.toLowerCase() === draft.toLowerCase()) ? [...tags, draft] : tags;
}
const joinTags = (m) => serializeCommentTags(withDraft(m));
const composeGenre = (genre, subgenre) => (subgenre ? `${genre}: ${subgenre}` : genre);

/** The controls that differ from the model (outlined in accent). */
export function dirtyFields(model, edited) {
    const out = new Set();
    for (const key of ['genre', 'subgenre', 'label', 'year']) if (trim(edited[key]) !== trim(model[key])) out.add(key);
    if (joinTags(edited) !== joinTags(model)) out.add('tags');
    return out;
}

/** Only the frames that changed: `{ genre?, label?, year?, comments? }`. */
export function editorDiff(model, edited) {
    const dirty = dirtyFields(model, edited);
    const out = {};
    if (dirty.has('genre') || dirty.has('subgenre')) out.genre = composeGenre(trim(edited.genre), trim(edited.subgenre));
    if (dirty.has('label')) out.label = trim(edited.label);
    if (dirty.has('year')) out.year = trim(edited.year);
    if (dirty.has('tags')) out.comments = joinTags(edited);
    return out;
}

/**
 * Save: stage each changed frame with source `info`, then the drawer's write
 * sequence for those fields only. On anything but a write, what Info staged is
 * taken back (a proposal staged earlier for the same field is restored).
 */
export async function saveInfoEdits({ review, track, model, edited, confirm, onUndone }) {
    const frames = editorDiff(model, edited);
    const fields = Object.keys(frames);
    if (!review || !fields.length || !trackPath(track)) return { ok: false };
    const c = review.controller;
    await c.open(track);
    const before = new Map((c.diffs || []).map((d) => [d.field, d]));
    for (const field of fields) await c.stage({ field, proposedValue: frames[field], source: 'info' });
    const result = await review.writeStaged(track, { confirm, fields, onUndone });
    if (result?.ok) return { ...result, ok: true, track: c.track || track };
    for (const field of fields) {
        const prior = before.get(field);
        if (prior) await c.stage({ field, proposedValue: prior.proposedValue, source: prior.source });
        else await c.discard?.(field);
    }
    return { ...(result || {}), ok: false };
}

// ---- markup (pure) ----

// The card's links a graph follows by moving its selection (wireCommon).
const GRAPH_LINK_TYPES = new Set(['artist', 'label', 'tag']);
const link = (type, name, e = esc) => `<button type="button" class="lnk" data-info-entity="${type}" data-name="${e(name)}">${e(name)}</button>`;
/** An artist credit as Info's links, one per credited artist in `parts` (the credit alone without). */
const creditLinks = (credit, parts, e = esc) => creditHtml(credit, parts || [credit], (name, text) => `<button type="button" class="lnk" data-info-entity="artist" data-name="${e(name)}">${e(text)}</button>`, e);
/** An album's artist on its card, as links; nothing for a compilation's placeholder. */
const albumArtistHtml = (artist, library) => (trim(artist) && !isPlaceholderArtist(artist) ? creditLinks(trim(artist), creditedArtists(artist, library)) : '');
const trackTags = (t) => (Array.isArray(t.tags) && t.tags.length ? t.tags : parseCommentTags(t.comments));
/** A track's BPM as the tag has it, to one decimal place at most ("124", "123.5"); '' without one. */
export const bpmLabel = (t) => (Number(t?.bpm) > 0 ? String(Math.round(Number(t.bpm) * 10) / 10) : '');
const keyOf = (t) => trim(t?.key || t?.tonality);
/** A track row's hover: "124 BPM · 8A", either part alone, or ''. */
export const rowHint = (t) => [bpmLabel(t) && `${bpmLabel(t)} BPM`, keyOf(t)].filter(Boolean).join(' · ');
/** Facts on a card's line, parted by ·. A dot belongs to the fact after it: where that fact goes to the next row, the dot is not seen (CSS). */
const dotted = (parts) => `<div class="ln"><div class="ln-parts">${parts.filter(Boolean).map((html, i) => `<span>${i ? '<i class="ln-dot"> · </i>' : ''}${html}</span>`).join('')}</div></div>`;
const menuButton = VIEWER ? '' : '<button type="button" class="card-menu" data-info-menu aria-label="More" aria-haspopup="true" aria-expanded="false">⋯</button>';

/** The gig playlists holding a track (not the derived BPM ones), each with the playlist to link to. */
export function gigMembershipLinks(gigs, id) {
    return (gigs || []).flatMap((gig) => (gig.playlists || [])
        .filter((lane) => !lane.isBpmRoll && (lane.trackIds || []).some((trackId) => String(trackId) === String(id)))
        .map((lane) => ({ gigId: gig.id, laneId: lane.id, text: `${gig.name} › ${lane.name}` })));
}

/** Stash beside the title: `stashed` is null where it can't be written (the viewer, no file). */
export function stashButtonHtml(stashed) {
    const word = stashed ? 'Unstash' : 'Stash';
    return `<button type="button" class="info-stash${stashed ? ' is-on' : ''}" data-info-stash aria-pressed="${stashed}" aria-label="${word}" title="${word}">${stashIconHtml(stashed)}</button>`;
}

/** ☆ and ♡ for Info's item (`marks`: { on, collections }); none in the viewer. */
const cardMarksHtml = (marks, cls, attrs = 'data-info-mark') => (marks ? markPairHtml(marks.on, { collections: marks.collections || BUILT_IN, cls, attrs }) : '');

const HANDOFF = { pending: PHONE ? 'Pending' : '<a class="lnk" href="#/rekordbox" title="Waiting for Rekordbox to import it">Pending</a>', unknown: 'status unavailable' };

/** Title (opens the track page), ☆ ♡ and Stash; artist · album; Label · genre · year · BPM · key; In gig playlists; the Tags control (`tagsHtml`; the tags, read only, without one). */
export function trackCardHtml(track, { memberships = [], stashed = null, marks = null, graphHtml = '', tagsHtml = null, artists = null, handoff = '', escapeHtml = esc } = {}) {
    const e = escapeHtml;
    // One link per credited artist (`artists`, credit-links.js), in the credit's own text.
    const who = [track.artist && creditLinks(track.artist, artists, e), track.album && link('album', track.album, e)].filter(Boolean);
    // Genre, year, BPM and key filter Collection (entity-links.js); a key the Key filter does not read (`key` alone) stays text.
    const filterBtn = (kind, name, text, extra = '') => `<button type="button" class="lnk" data-info-filter="${kind}" data-name="${e(name)}"${extra}>${e(text)}</button>`;
    // "Genre: Subgenre" is one button that sets both, as the table's cell does; a subgenre alone filters Subgenre.
    const { genres: [genre] = [], subgenres: [subgenre] = [] } = splitGenreField(track.genre);
    const genreFact = genre
        ? filterBtn('genre', genre, subgenre ? `${genre}: ${subgenre}` : genre, subgenre ? ` data-subgenres="${e(subgenre)}"` : '')
        : subgenre && filterBtn('subgenre', subgenre, subgenre);
    const facts = [
        genreFact,
        trim(track.year) && (isFilterYear(trim(track.year)) ? filterBtn('year', trim(track.year), trim(track.year)) : e(trim(track.year))),
        bpmLabel(track) && filterBtn('bpm', String(track.bpm), `${bpmLabel(track)} BPM`),
        trim(track.tonality) ? filterBtn('key', trim(track.tonality), trim(track.tonality)) : e(trim(track.key)),
    ].filter(Boolean);
    const labelLine = track.label ? [`<span class="k">Label</span>${link('label', track.label, e)}`, ...facts] : facts;
    const inLine = memberships.length
        ? `<div class="ln"><span class="k">In</span>${memberships.map((m) => `<a class="lnk" href="${e(buildRoute(playlistLinkRoute(m.gigId, m.laneId)))}" data-open-gig="${e(m.gigId)}" data-open-lane="${e(m.laneId ?? '')}">${e(m.text)}</a>`).join(', ')}</div>` : '';
    // A purchase the inbox filed, until Rekordbox has imported it (Tools › Rekordbox, which a phone has no way into).
    const handoffLine = HANDOFF[handoff] ? `<div class="ln"><span class="k">Rekordbox</span>${HANDOFF[handoff]}</div>` : '';
    const tags = tagsHtml ?? tagsControlHtml({ tags: trackTags(track), editable: false });
    // One line of what the track does, as an entity's card has: ▶ ⤨ · ☆ ♡ Stash, then Map and Discover from here.
    const plays = playsHtml({ disabled: !isLocalPlayable(track) }), own = `${cardMarksHtml(marks, 'info-mark')}${stashed === null ? '' : stashButtonHtml(stashed)}`;
    const acts = plays || own || graphHtml ? `<div class="ln acts"><span>${plays}${plays && own ? ' · ' : ''}<span class="info-marks">${own}</span></span>${graphHtml ? `<span class="info-views">${graphHtml}</span>` : ''}</div>` : '';
    return `<div class="card" data-info-card>
        <img class="art" src="${e(coverArtUrl(track))}" alt="" width="64" height="64">
        <div class="card-main">
            <h4><button type="button" class="lnk" data-open-track="${e(track.id)}">${e(track.title || 'Untitled')}</button></h4>
            ${who.length ? dotted(who) : ''}
            ${labelLine.length ? dotted(labelLine) : ''}
            ${inLine}
            ${handoffLine}
        </div>
        ${menuButton}
        ${acts}
        <div class="tagrow" data-tags-mount${tags ? '' : ' hidden'}>${tags}</div>
    </div>`;
}

const topNames = (tracks, key, max = 3) => {
    const counts = new Map();
    for (const t of tracks) {
        const name = trim(t[key]);
        if (!name) continue;
        const k = name.toLowerCase();
        const hit = counts.get(k) || { name, n: 0, at: counts.size };
        hit.n += 1;
        counts.set(k, hit);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n || a.at - b.at).slice(0, max).map((c) => c.name);
};

/** "7 tracks · 2 albums" (the shape beside every name says the kind), and the Labels (for an artist) or Artists (the rest) Connections lists. */
export function entityCardMeta(entity, tracks) {
    const parts = [plural(tracks.length, 'track')];
    if (entity.type !== 'album') {
        const albums = new Set(tracks.map((t) => trim(t.album).toLowerCase()).filter(Boolean)).size;
        if (albums) parts.push(plural(albums, 'album'));
    }
    const related = entity.type === 'artist'
        ? { label: 'Labels', type: 'label', names: topNames(tracks, 'label') }
        : { label: 'Artists', type: 'artist', names: topNames(tracks, 'artist') };
    return { line: parts.join(' · '), related };
}

/** The card's related names as Info's own Connections row (facts-view.js): Labels or Artists, each a name Info opens. */
export const relatedRows = (related) => (related?.names?.length
    ? [{ key: related.type === 'label' ? 'labels' : 'artists', label: related.label, items: related.names.map((name) => ({ kind: 'info', text: name, entity: { type: related.type, name } })) }] : []);

/** An album's cover from its first track with art, or null. */
export function albumImage(tracks) {
    const track = (tracks || []).find(hasCoverArt);
    return track ? { src: coverArtUrl(track) } : null;
}

/** A tag's cover: its four most-filled albums' covers as a 2×2, else its biggest album's alone; [] with no art. */
export function tagCovers(tracks, max = 4) {
    const albums = new Map();
    for (const t of tracks || []) {
        if (!hasCoverArt(t)) continue;
        const key = albumIdOf(t);
        const a = albums.get(key) || { n: 0, track: t };
        a.n += 1;
        albums.set(key, a);
    }
    const srcs = [...albums.values()].sort((a, b) => b.n - a.n).map((a) => coverArtUrl(a.track));
    return srcs.length >= max ? srcs.slice(0, max) : srcs.slice(0, 1);
}

/** The covers over a tag's initial, drawn in grey for the tag's map colour (`--c` on the art) to tint. */
function tagArtHtml(covers, e = esc) {
    if (!covers?.length) return '';
    return `<span class="art-mosaic${covers.length > 1 ? ' is-four' : ''}" data-art-img>${covers.map((src) => `<img src="${e(src)}" alt="" loading="lazy" decoding="async">`).join('')}</span>`;
}

/** The image over the initial, which stays underneath for a missing or broken one; a Discogs image links to its page. */
export function artImageHtml(image, e = esc) {
    if (!image?.src) return '';
    const img = `<img src="${e(image.src)}" alt="" loading="lazy" decoding="async"${image.title ? ` title="${e(image.title)}"` : ''}>`;
    const credited = image.credit && image.href ? ' data-art-credit' : '';
    return image.href
        ? `<a class="art-img" data-art-img${credited} href="${e(image.href)}" target="_blank" rel="noopener" tabindex="-1">${img}</a>`
        : `<span class="art-img" data-art-img>${img}</span>`;
}

/** The faint caption under the art naming its source, linked; shown (CSS) only while its image is the top layer. */
export const artCreditHtml = (image, e = esc) => (image?.src && image.credit && image.href
    ? `<a class="art-credit" href="${e(image.href)}" target="_blank" rel="noopener">${e(image.credit)}</a>` : '');

/** The graph icon in a card: the item on its Collection tab's Graph view, where Info stays open
 *  on it. '' on a graph, where the item is the selection or a peek with Focus here. */
export function graphLinkHtml({ id, type }, { onGraph = false } = {}) {
    if (onGraph || !id) return '';
    return `<a class="act-btn info-graph" data-info-graph href="${esc(buildRoute(graphRouteFor(id, type)))}" title="Map" aria-label="Map">${GRAPH_ICON}</a>`;
}

/** The compass on a track's card: Discover round it. '' where that isn't offered, and on the track Discover is round already. */
export const discoverFromHtml = (id, route) => (!canDiscoverFrom() || (route?.view === 'discover' && !route.tab && route.focus === `track:${id}`) ? ''
    : `<button type="button" class="act-btn" data-info-discover="${esc(id)}" aria-label="${DISCOVER_FROM}" title="${DISCOVER_FROM} (c)">${ICONS.compass}</button>`);

/** A broken image leaves the initial. */
export const wireArtImage = (root) => root?.querySelectorAll('[data-art-img] img').forEach((img) => img.addEventListener('error', () => img.closest('[data-art-img]')?.remove(), { once: true }));

/**
 * Grid | Graph on an entity's card, in the header switch's icons: Grid is its tracks in
 * Collection; Graph is its dot, selected (on a graph, where the camera returns to it).
 */
export function viewPairHtml({ id, type }, { onGraph = false } = {}) {
    if (VIEWER || !id) return '';
    const graph = onGraph
        ? `<button type="button" class="act-btn" data-info-map title="Map" aria-label="Map">${GRAPH_ICON}</button>`
        : `<a class="act-btn" data-info-graph href="${esc(buildRoute(graphRouteFor(id, type)))}" title="Map" aria-label="Map">${GRAPH_ICON}</a>`;
    return `<span class="info-views" role="group" aria-label="Show in"><button type="button" class="act-btn" data-show-collection title="Table" aria-label="Table">${GRID_ICON}</button>${graph}</span>`;
}

/** ▶ plays the card's thing (its tracks in order), ⤨ walks from it (walk-from.js); none in the viewer or without playback. */
export function playsHtml({ disabled = false } = {}) {
    if (VIEWER || !supports('playback')) return '';
    const off = disabled ? ' disabled' : '';
    return `<span class="info-plays"><button type="button" class="act-btn is-icon" data-play aria-label="Play" title="Play"${off}>${ICONS.play}</button><button type="button" class="act-btn is-icon" data-walk aria-label="Walk from this" title="Walk from this (s)"${off}>${ICONS.walk}</button></span>`;
}

/** Initial or artwork, the name (opens the page), an album's artist (`artistHtml`) and the counts line; under them, across the card, ▶ ⤨ · ☆ ♡, then Table | Map. */
export function entityCardHtml(entity, meta, { favorite = false, marks = null, canPlay = true, image = null, covers = [], viewsHtml = '', artistHtml = '', escapeHtml = esc } = {}) {
    const e = escapeHtml;
    const initial = (trim(entity.name)[0] || '?').toUpperCase();
    return `<div class="card" data-info-card>
        <div class="art-col"><div class="art art-initial${entity.type === 'artist' ? ' is-round' : ''}${entity.type === 'tag' ? ' is-tag' : ''}" aria-hidden="true"${entity.type === 'tag' ? ' data-tag-art' : ''}>${e(initial)}${entity.type === 'tag' ? tagArtHtml(covers, e) : artImageHtml(image, e)}</div>${entity.type === 'tag' ? '' : artCreditHtml(image, e)}</div>
        <div class="card-main">
            <h4><button type="button" class="lnk" data-open-page>${e(entity.name)}</button></h4>
            ${artistHtml ? `<div class="ln">${artistHtml}</div>` : ''}
            <div class="ln">${e(meta.line)}</div>
        </div>
        ${menuButton}
        ${VIEWER ? '' : `<div class="ln acts"><span>${supports('playback') ? `${playsHtml({ disabled: !canPlay })} · ` : ''}<span class="info-marks">${cardMarksHtml(marks || { on: new Set(favorite ? ['star'] : []) }, 'act-btn fav', 'data-info-mark data-fav')}</span></span>${viewsHtml}</div>`}
    </div>`;
}

/**
 * Near leaves out what the entity's own tracks already name: its
 * albums and tracks, and the labels and artists on them (the card's header
 * lists those). Tags stay: they describe the sound.
 */
export function withoutOwn(neighbours, entity, tracks) {
    const own = new Set();
    for (const t of tracks || []) {
        own.add(`track:${t.id}`);
        const artist = trim(t.artist);
        for (const id of [entityId('artist', artist), entityId('label', t.label), albumIdOf(t)]) if (id) own.add(id);
    }
    own.delete(entity?.id);
    return (neighbours || []).filter((n) => !own.has(n.id));
}

/** On a graph (a Collection tab's Graph, Discover › Graph) the card's Graph and Discover only repeat the switch beside it. */
export const onGraphRoute = (route) => Boolean(route?.graph || (route?.view === 'discover' && !route.tab));

const FIELDS = [['genre', 'Genre'], ['subgenre', 'Subgenre'], ['label', 'Label'], ['year', 'Year']];

const saveLabel = (n) => `Save ${plural(n, 'change')}`;

/** The Save line: Save N changes and Revert, only with something changed (tags and fields alike). */
export const editorActHtml = (dirty, readOnly = false) => (dirty.size && !readOnly
    ? `<button type="button" class="save" data-info-save>${saveLabel(dirty.size)}</button><button type="button" class="rev" data-info-revert>Revert</button>` : '');

/** The Save line pinned to Info's foot. */
export const saveLineHtml = (dirty, readOnly = false) => {
    const act = editorActHtml(dirty, readOnly);
    return `<div class="info-save" data-info-act${act ? '' : ' hidden'}>${act}</div>`;
};

// The row field each editor field writes: Subgenre is the genre field's second half.
const WRITES = { genre: 'genre', subgenre: 'genre', label: 'label', year: 'year' };

/**
 * Genre, Subgenre, Label, Year (tags are the card's). Read-only: **No local file to write**, or with tag writes
 * off **Tag writes off**. `locked` holds row fields a library import's profile read (mapped-fields.js): theirs
 * are read-only on their own.
 */
export function editorHtml(model, { readOnly = false, note = 'No local file to write', dirty = new Set(), locked = new Set(), escapeHtml = esc } = {}) {
    const e = escapeHtml;
    const off = (key) => (readOnly || locked.has(WRITES[key]) ? ' disabled' : '');
    const inputs = FIELDS.map(([key, label]) => `<label for="info-ed-${key}">${label}</label><input id="info-ed-${key}" class="in${dirty.has(key) ? ' chg' : ''}" data-ed="${key}" value="${e(model[key])}" autocomplete="off" spellcheck="false"${key === 'year' ? ' inputmode="numeric"' : ''}${off(key)}>`).join('');
    return `<div class="ed" data-info-editor>
        ${inputs}
        ${readOnly ? `<p class="ed-note">${e(note)}</p>` : ''}
    </div>`;
}

/** Focus here: on a graph, Info shows a peeked node (atlas-peek.js); this makes it the selection. */
export const focusHereHtml = `<button type="button" class="info-focus is-icon" data-info-focus aria-label="Focus here" title="Focus here">${ICONS.focus}</button>`;

/** ‹ and the previous entry's name. */
export function backHtml(prev) {
    const name = prev?.kind === 'track' ? prev.track?.title || 'Untitled' : prev?.entity?.name || '';
    return `<button type="button" class="back" data-info-back>‹ ${esc(name)}</button>`;
}

// The sites have their own row under the card, other links at its end (`moreLinks`). ⋯ holds only what
// has no place on the card: the collections beyond ☆ and ♡, and an artist's or label's Discogs identity.
const ROW_SITES = /^https:\/\/([a-z0-9-]+\.)*(bandcamp\.com|discogs\.com|youtube\.com)\//i;
const moreLinks = (all = []) => all.filter((l) => !ROW_SITES.test(l.href));
const identityFor = (entity) => Boolean(entity && (entity.type === 'artist' || entity.type === 'label'));
const hasMenu = ({ entity = null, favs = [] }) => !VIEWER && (favs.length > 0 || identityFor(entity));
const menuHtml = ({ entity = null, favs = [] }) => { if (!hasMenu({ entity, favs })) return ''; return `<div class="info-menu" data-info-menu-panel hidden>
    ${favs.length ? `<div class="info-favs" data-info-favs>${favoritesGroupHtml(favs, { cls: 'info-fav-item' })}</div>` : ''}
    ${identityFor(entity) ? '<button type="button" data-info-discogs>Discogs identity</button>' : ''}
</div>`; };

/**
 * Info's parts, each in its own group (`.ig`), in order: the thing (the card and its site row), what
 * the library holds of it, Connections, the facts, and what the library lacks. A part with nothing
 * in it takes no room (CSS).
 */
export const groundsHtml = ({ thing = '', library = '', near = '', facts = '', missing = '' }) => [['thing', thing], ['library', library], ['near', near], ['facts', facts], ['missing', missing]]
    .map(([name, html]) => (html.trim() ? `<div class="ig ig-${name}">${html}</div>` : '')).join('');

/** The thing's own map colour reaches its ground as `--thing`; with none (not on the map), the neutral ground. */
function paintThing(root, colour) {
    if (!root) return;
    if (colour?.fill) root.style.setProperty('--thing', colour.fill);
    root.classList.toggle('has-thing', Boolean(colour?.fill));
    root.classList.toggle('no-thing', !colour?.fill);
}

const libraryRowHtml = ({ track, linked, colour = null, current = false }) => trackRowHtml({
    id: track.id, title: track.title, hint: rowHint(track), colour, linked, playable: isLocalPlayable(track), attrs: current ? 'aria-current="true"' : '',
});

/** `named`: whose tracks they are, as the heading (a track's: its album, else its artist); without it, In your library. */
export const libraryHtml = (rows, more, named = '') => (rows.length ? `<section class="dp-section">${named ? `<h4 class="dp-named">${esc(named)}</h4>` : '<h4>In your library</h4>'}${rowsHtml(rows.map(libraryRowHtml))}${more ? `<button type="button" class="dp-more" data-show-collection>+ ${more} more</button>` : ''}</section>` : '');

const albumKey = (t) => albumIdOf(t);

/** An album's tracks: those of its title on that album (album-identity.js) when its id names one; the title's otherwise. */
export function albumTracks(tracks, target) {
    if (target?.type !== 'album' || !String(target.id || '').includes('|')) return tracks;
    const mine = tracks.filter((t) => albumIdOf(t) === target.id);
    return mine.length ? mine : tracks;
}

/**
 * A track's In your library: the tracks on its album (its artist's), else its artist's
 * tracks, in tracklist order, with the entity they make for ▶ and + N more. Null when only the track itself.
 */
export function trackLibrary(all, track) {
    const album = albumKey(track), artist = trim(track?.artist);
    if (album) {
        const owner = albumArtistOf(track);
        const tracks = entityTracks(all || [], 'album', trim(track.album)).filter((t) => albumKey(t) === album);
        if (tracks.length > 1) return { target: { type: 'album', name: trim(track.album), id: album, artist: owner }, tracks: releaseOrder(tracks) };
    }
    const tracks = artist ? entityTracks(all || [], 'artist', artist) : [];
    return tracks.length > 1 ? { target: { type: 'artist', name: artist, id: entityId('artist', artist) }, tracks: releaseOrder(tracks) } : null;
}

/** The first rows, in the order given, the track itself among them (filled and `current`): past the limit it takes the last row. */
export function trackLibraryRows(tracks, track, limit = LIBRARY_ROWS) {
    const at = tracks.findIndex((t) => String(t.id) === String(track?.id));
    const shown = tracks.slice(0, limit);
    if (at >= limit) shown[limit - 1] = tracks[at];
    const mark = (t) => at >= 0 && t === tracks[at];
    return { rows: shown.map((t) => ({ track: t, linked: mark(t), current: mark(t) })), more: Math.max(0, tracks.length - limit) };
}

// ---- the views ----

/** Info's marks for an item: its ☆ and ♡ state, and ⋯'s list of the collections beyond them. Null in the viewer. */
function infoMarks(app, type, name, repaint) {
    const marks = app?.marks;
    if (!canEdit() || !marks) return { card: null, favs: [] };
    const on = marks.of(type, name);
    // The card draws ☆ and ♡; ⋯ lists only the collections beyond them.
    const favs = marks.collections.filter((c) => c.id !== STAR && c.id !== HEART).map((c) => ({
        id: c.id, glyph: c.glyph, label: c.name, checked: on.has(c.id), on: () => marks.has(c.id, type, name),
        run: async () => {
            try { await marks.toggle(c.id, type, name); repaint(); return true; }
            catch (err) { app.showNotification?.(`Favorite not saved: ${err?.message || err}`, 'error'); return null; }
        },
    }));
    return { card: { on, collections: marks.collections }, favs };
}

/** Wire the card's ☆ and ♡ and Favorites ›, and let a mark given elsewhere repaint them (`panel._paintMarks`). */
function wireMarks(root, { panel, app, type, name, favs }) {
    const paint = () => {
        const marks = app?.marks;
        if (!marks || !root.isConnected) return;
        root.querySelectorAll('[data-info-mark]').forEach((btn) => paintMark(btn, marks.collection(btn.dataset.mark), marks.has(btn.dataset.mark, type, name)));
        // Favorites › keeps its checks with the card.
        root.querySelectorAll('[data-info-favs] [data-fav-sub-item]').forEach((btn) => {
            const it = favs[Number(btn.dataset.favSubItem)];
            if (!it) return;
            it.checked = marks.has(it.id, type, name);
            btn.setAttribute('aria-checked', String(it.checked));
            const check = btn.querySelector('.column-menu-check');
            if (check) check.textContent = it.checked ? '✓' : '';
        });
    };
    // On the root, so a card drawn again (its gig playlists arriving) keeps working.
    root.addEventListener('click', async (e) => {
        const btn = e.target.closest?.('[data-info-mark]');
        if (!btn || !root.contains(btn) || !app?.marks) return;
        try { await app.marks.toggle(btn.dataset.mark, type, name); } catch (err) { app.showNotification?.(`Favorite not saved: ${err?.message || err}`, 'error'); }
        paint();
    });
    wireFavoritesGroup(root.querySelector('[data-info-favs]'), favs);
    panel._paintMarks = paint;
    return paint;
}

const sameEntry = (a, b) => a && b && a.kind === b.kind && (a.kind === 'track'
    ? String(a.track?.id) === String(b.track?.id)
    : a.entity?.type === b.entity?.type && trim(a.entity?.name).toLowerCase() === trim(b.entity?.name).toLowerCase());

/** The view was shown without `open`/`push` (or out of step): the payload becomes the root. */
function topFor(panel, entry) {
    const top = panel.history[panel.history.length - 1];
    if (sameEntry(top, entry)) return top;
    panel.history = [entry];
    return entry;
}

/** Paint the top of the history, with ‹ name above it when there is somewhere to go back to. */
export function renderInfo(host, ctx) {
    const { panel } = ctx;
    const top = panel.history[panel.history.length - 1];
    const prev = panel.history.length > 1 ? panel.history[panel.history.length - 2] : null;
    return top.kind === 'track' ? renderTrack(host, top, prev, ctx) : renderEntity(host, top, prev, ctx);
}

/** Clicks shared by both views; one listener on the view root. */
function wireCommon(root, { panel, app, onFocusEntity = null, onFocusHere = null }) {
    const menu = root.querySelector('[data-info-menu-panel]');
    const menuBtn = root.querySelector('[data-info-menu]');
    const setMenu = (open) => { if (!menu) return; menu.hidden = !open; menuBtn?.setAttribute('aria-expanded', String(open)); };
    // No ⋯ when it would hold nothing (no further collections, no Discogs identity): CSS hides it then.
    root.classList.toggle('has-info-menu', Boolean(menu));
    root.addEventListener('click', (event) => {
        const t = event.target.closest?.('button, a');
        if (!t || !root.contains(t)) { setMenu(false); return; }
        const d = t.dataset;
        if (t === menuBtn) { setMenu(menu?.hidden); return; }
        setMenu(false);
        if (Object.hasOwn(d, 'infoBack')) panel.pop();
        else if (Object.hasOwn(d, 'infoFocus')) onFocusHere?.();
        else if (d.infoEntity) {
            // On a graph, the card's artist, label and tag links move the selection too (an album's link carries no artist).
            const id = onFocusEntity && GRAPH_LINK_TYPES.has(d.infoEntity) ? entityId(d.infoEntity, d.name) : null;
            if (id) onFocusEntity({ id, type: d.infoEntity, name: d.name }); else panel.push({ type: d.infoEntity, name: d.name });
        }
        else if (d.infoFilter) openEntity(app, { type: d.infoFilter, name: d.name, subgenres: d.subgenres });
        else if (d.simEntity) {
            const e = { id: d.simEntity, type: d.type, name: d.name };
            if (onFocusEntity) onFocusEntity(e); else panel.push(e);
        } else if (d.factEntity || d.factOutside) openFact(d, { app, panel, onFocusEntity });
        else if (d.infoDiscover) app.discoverFrom?.(d.infoDiscover);
        else if (d.openTrack) app.navigate?.({ view: 'track', id: d.openTrack });
        else if (d.openGig && !opensElsewhere(event)) { event.preventDefault(); app.navigate?.(d.openLane ? playlistLinkRoute(d.openGig, d.openLane) : { view: 'gigs', id: d.openGig }); }
    });
}

/**
 * A track: the card, the sites, In your library (its album, else its
 * artist), Connections, Related, then the editor (the app only). Only the
 * editor repaints while editing, so the rest stays put.
 */
async function renderTrack(host, entry, prev, ctx) {
    const { panel, app, live, opts = {} } = ctx;
    const track = entry.track;
    const target = { type: 'track', id: `track:${track.id}`, name: track.title };
    panel.current = target;
    panel.onFocusEntity = opts.onFocusEntity || null;
    // Read-only without a local file, or with tag writes off (any-library spec, Part 5).
    const writes = supports('tagWrites');
    const readOnly = !trackPath(track) || !writes;
    // Comments and Genre a library import's profile read from something else are read-only, and with Comments Stash goes.
    const locked = mappedFields(track);
    // The app's row now (a stash elsewhere writes Comments there), or the entry's.
    const liveTrack = () => app?._trackById?.(track.id) || track;
    const stashState = () => (VIEWER || readOnly || locked.has('comments') ? null : isStashedTrack(liveTrack()));
    const model = editorModel(track);
    // Asked at once: the neighbours and the atlas load while the card paints.
    const nearLoad = Promise.all([panel._closest(target, { limit: SIMILAR_FETCH, types: NEAR_TYPES }), panel.atlasForNear()]);
    const edits = () => (!readOnly && panel.editsFor(track.id)) || model;
    const editorNow = () => {
        const edited = edits();
        return editorHtml(edited, { readOnly, locked, note: writes ? undefined : 'Tag writes off', dirty: readOnly ? new Set() : dirtyFields(model, edited) });
    };
    // The Tags control: the draft's tags, then the suggestions it does not hold, in map colours.
    const tagsUi = { suggestions: null, declined: new Set(), colourFor: sessionColourFor() };
    const editable = !readOnly && !VIEWER && !locked.has('comments');
    const tagsNow = () => {
        const edited = edits();
        return tagsControlHtml({
            tags: edited.tags || [], typed: edited.tagDraft || '', editable, colourFor: tagsUi.colourFor,
            suggestions: editable ? shownSuggestions(tagsUi.suggestions?.proposals, edited.tags || [], tagsUi.declined) : [],
        });
    };

    let paintMarks = () => {};
    const marks = infoMarks(app, 'track', String(track.id), () => paintMarks());
    const trackGraph = graphLinkHtml({ id: `track:${track.id}`, type: 'track' }, { onGraph: onGraphRoute(app?._route) }) + discoverFromHtml(track.id, app?._route);
    host.innerHTML = `<div class="info">${groundsHtml({
        thing: `${prev ? backHtml(prev) : opts.onFocusHere ? focusHereHtml : ''}
        ${trackCardHtml(track, { stashed: stashState(), marks: marks.card, graphHtml: trackGraph, tagsHtml: tagsNow(), artists: creditedArtists(track.artist, app?._tracksCache) })}
        ${menuHtml({ favs: marks.favs })}
        ${siteRowHtml(siteLinks({ type: 'track', name: track.title, artist: track.artist, stored: { bandcamp: track.bandcamp_url || track._bandcampUrl, discogs: track.discogs_url } }), { more: moreLinks(trackLinks(app, track)) })}
        <p class="info-sel" data-info-selected>${esc(selectedLine(app?._selectedTrackIds?.size || 0))}</p>`,
        library: '<div data-info-library></div>',
        near: '<div data-info-near></div>',
        facts: `<div data-info-connections></div>${VIEWER ? '' : editorNow()}`,
    })}${VIEWER ? '' : saveLineHtml(readOnly ? new Set() : dirtyFields(model, edits()))}</div>`;
    const root = host.firstElementChild;
    hideBrokenArt(root);
    dropBrokenCovers(root);
    wireCommon(root, { ...ctx, onFocusEntity: opts.onFocusEntity || null, onFocusHere: opts.onFocusHere || null });
    // The card's ▶ plays the track (again: pauses it), ⤨ walks from it.
    root.querySelector('.card [data-play]')?.addEventListener('click', () => app?.playLocalTrack?.(track, [track], { key: `track:${track.id}`, kind: 'track', label: track.title || 'Track', route: { view: 'track', id: String(track.id) } }));
    root.querySelector('.card [data-walk]')?.addEventListener('click', () => walkFrom(app, { id: `track:${track.id}`, type: 'track', name: track.title }, { track }));
    paintMarks = wireMarks(root, { panel, app, type: 'track', name: String(track.id), favs: marks.favs });
    const paintTags = ({ focusAdd = false } = {}) => {
        const mount = root.querySelector('[data-tags-mount]');
        if (!mount) return;
        const had = focusAdd || (mount.contains(document.activeElement) && document.activeElement?.matches?.('[data-tag-add]'));
        mount.innerHTML = tagsNow();
        mount.hidden = !mount.innerHTML;
        if (had) { const input = mount.querySelector('[data-tag-add]'); input?.focus(); input?.setSelectionRange?.(input.value.length, input.value.length); }
    };
    const paintEditor = () => {
        const editor = root.querySelector('[data-info-editor]');
        if (!editor) return;
        editor.outerHTML = editorNow();
        wireEditor(root, { entry, model, readOnly, ctx, tagsUi, paintTags });
    };
    wireEditor(root, { entry, model, readOnly, ctx, tagsUi, paintTags });
    wireTagLines(root, { entry, model, readOnly, ctx, tagsUi, paintTags, paintEditor });
    if (editable) {
        loadVocabulary();
        // A staged Comments diff (additions, removals, respellings) opens as changes to save.
        if (!panel.editsFor(track.id)) {
            stagedComments(app?.integrationManager?.database, track.id).then((staged) => {
                const tags = draftFrom(model.tags, staged);
                if (!live() || panel.editsFor(track.id) || model.tags.join('\n') === tags.join('\n')) return;
                panel.setEdits(track.id, { ...model, tags, staged: tags });
                paintTags();
                refreshSaveLine(root, model, edits());
            });
        }
        loadSuggestions(track.id, (body) => {
            if (!live()) return;
            tagsUi.suggestions = body;
            paintTags();
        });
    }
    root.addEventListener('click', async (event) => {
        if (!event.target.closest?.('[data-info-stash]')) return;
        const { done } = await setStashed(app, [String(track.id)], !stashState());
        // Written: the Info view is drawn again from the new row, editor included.
        if (!done.length) return;
        const row = liveTrack();
        for (const e of panel.history) if (e.kind === 'track' && String(e.track.id) === String(track.id)) e.track = row;
        if (live()) panel._showTop();
    });
    mountInfoFacts(root, { type: 'track', id: track.id, live, owned: ownedNames(app?._tracksCache) });
    if (opts.focus) host.querySelector('button')?.focus();

    const list = mountList(root, { panel, app, target, near: async () => withoutOwn((await nearLoad)[0], target, [track]) });
    const [gigs, all, handoff] = await Promise.all([
        VIEWER ? null : panel.loadGigs(app?.integrationManager?.database).catch(() => null),
        Promise.resolve(app?._allTracks ? app._allTracks() : []).catch(() => []),
        // Only a track the inbox filed can wait there.
        VIEWER || !canEdit() || track.source !== 'ingest' ? '' : panel.fetchJson(`/api/ingest/rekordbox/track/${encodeURIComponent(track.id)}`).then((r) => r.state, () => 'unknown'),
    ]);
    if (!live()) return;
    const memberships = gigMembershipLinks(gigs, track.id);
    const card = root.querySelector('[data-info-card]');
    if (card && (memberships.length || HANDOFF[handoff])) { card.outerHTML = trackCardHtml(track, { memberships, handoff, stashed: stashState(), graphHtml: trackGraph, tagsHtml: tagsNow(), artists: creditedArtists(track.artist, app?._tracksCache), marks: marks.card && { ...marks.card, on: app.marks.of('track', String(track.id)) } }); hideBrokenArt(root); }
    const library = trackLibrary(all, track);
    const { rows, more } = library ? trackLibraryRows(library.tracks, track) : { rows: [], more: 0 };
    const lib = root.querySelector('[data-info-library]');
    const grow = library ? (limit) => trackLibraryRows(library.tracks, track, limit) : null;
    paintLibrary(lib, { panel, target: library?.target, tracks: library?.tracks, rows, more, grow, named: library?.target.name });

    const [, atlas] = await nearLoad;
    if (!live()) return;
    const colours = atlasColours(atlas, all);
    const artistId = leadArtistId(track.artist, colours.isOnAtlas);
    paintThing(root, colours.colourFor(artistId));
    if (atlas) { tagsUi.colourFor = colours.colourFor; paintTags(); }
    list?.colour(colours);
    if (atlas) paintLibrary(lib, { panel, target: library?.target, tracks: library?.tracks, rows, more, colours, grow });
}

/** Artwork that fails to load falls back to the placeholder. */
const hideBrokenArt = (root) => root.querySelector('img.art')?.addEventListener('error', (event) => { event.target.src = coverArtUrl(null); }, { once: true });

/**
 * The stored Discogs image of a confirmed artist or label, put over the initial
 * once read. Local reads only; nothing asks Discogs. It goes under a Commons
 * photo already there, which stays on top and shows it if the photo breaks.
 */
export async function mountDiscogsImage(root, target, { panel, live }) {
    try {
        const service = panel._service?.();
        const db = panel.app?.integrationManager?.database;
        if (!service || !db?.getEntityRelations) return;
        const image = await storedDiscogsImage(target, { db, identity: (t) => service.identity(t) });
        const slot = image && live() ? root.querySelector('.card .art-initial') : null;
        if (!slot) return;
        slot.insertAdjacentHTML('afterbegin', artImageHtml(image));
        slot.parentElement?.querySelector(':scope > .art-credit')?.remove();
        slot.insertAdjacentHTML('afterend', artCreditHtml(image));
        wireArtImage(slot);
    } catch (_) { /* the initial stays */ }
}

/** An owned artist's or label's linked Bandcamp page and Discogs identity replace the searches. */
async function linkedSites(root, id, live) {
    try {
        const res = await fetch(`/api/links/${encodeURIComponent(id)}`);
        if (!res.ok || !live()) return;
        const { links = {} } = await res.json();
        if (links.bandcamp?.state === 'linked' && links.bandcamp.url) setSiteLink(root, 'bandcamp', links.bandcamp.url);
        if (links.discogs?.state === 'linked' && links.discogs.url) setSiteLink(root, 'discogs', links.discogs.url);
    } catch (_) { /* the searches stay */ }
}

function trackLinks(app, track) {
    const targets = app?._digTargets?.(track);
    if (targets?.length) return targets.map((t) => ({ label: t.title, href: t.href }));
    return externalLinks({ type: 'track', name: track.title, artist: track.artist });
}

/** The session's atlas colours for the Tags control, or null until an atlas has loaded. */
function sessionColourFor() {
    const atlas = new AtlasData({ fetchJson: async () => null }).atlas;
    return atlas ? (id) => itemColour(atlas, id) : null;
}

/** The Save line pinned to Info's foot follows the draft. In place when its buttons are there, so a click on Save is never lost to a redraw. */
function refreshSaveLine(root, model, edited) {
    const dirty = dirtyFields(model, edited);
    for (const el of root.querySelectorAll('[data-info-editor] [data-ed]')) el.classList.toggle('chg', dirty.has(el.dataset.ed));
    const act = root.querySelector('[data-info-act]');
    if (!act) return;
    const save = act.querySelector('[data-info-save]');
    if (dirty.size && save) save.textContent = saveLabel(dirty.size);
    else act.innerHTML = editorActHtml(dirty);
    act.hidden = !dirty.size;
}

// Kept only while something differs, by track id, so a history reset does not lose it.
const editsOf = (panel, id, model) => panel.editsFor(id) || { ...model, tags: [...model.tags] };
const setEdits = (panel, id, model, edited) => panel.setEdits(id, edited && dirtyFields(model, edited).size ? edited : null);

/** Genre, Subgenre, Label and Year: typing changes the draft. */
function wireEditor(root, { entry, model, readOnly, ctx }) {
    if (readOnly || VIEWER) return;
    const { panel } = ctx;
    const id = entry.track.id;
    const editor = root.querySelector('[data-info-editor]');
    editor?.addEventListener('input', (event) => {
        const key = event.target.dataset?.ed;
        if (!key) return;
        setEdits(panel, id, model, { ...editsOf(panel, id, model), [key]: event.target.value });
        refreshSaveLine(root, model, editsOf(panel, id, model));
    });
}

/** The Tags control's presses, and the Save line's Save and Revert. Once per view root. */
function wireTagLines(root, { entry, model, readOnly, ctx, tagsUi, paintTags, paintEditor }) {
    if (readOnly || VIEWER) return;
    const { panel } = ctx;
    const id = entry.track.id;
    const current = () => editsOf(panel, id, model);
    const setTags = (tags, { focusAdd = false } = {}) => {
        setEdits(panel, id, model, { ...current(), tags, tagDraft: '' });
        paintTags({ focusAdd });
        refreshSaveLine(root, model, current());
    };
    wireTagsControl(root, {
        add: (tag) => setTags(withTag(current().tags, tag), { focusAdd: true }),
        remove: (tag) => setTags(withoutTag(current().tags, tag)),
        accept: (tag) => setTags(withTag(current().tags, tag)),
        decline: async (tag) => {
            tagsUi.declined.add(tag.toLocaleLowerCase());
            paintTags();
            try {
                const res = await declineSuggestion(id, tag);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
            } catch (err) {
                tagsUi.declined.delete(tag.toLocaleLowerCase());
                paintTags();
                ctx.app?.showNotification?.(`Couldn’t decline: ${err?.message || err}`, 'error');
            }
        },
        // What Add tag… holds counts and saves as a tag (`tagDraft`).
        typed: (text) => { setEdits(panel, id, model, { ...current(), tagDraft: text }); refreshSaveLine(root, model, current()); },
    });
    root.addEventListener('click', async (event) => {
        const t = event.target.closest?.('[data-info-act] button');
        if (!t) return;
        if (Object.hasOwn(t.dataset, 'infoRevert')) {
            panel.setEdits(id, null);
            paintEditor();
            paintTags();
            refreshSaveLine(root, model, model);
        } else if (Object.hasOwn(t.dataset, 'infoSave')) {
            t.disabled = true;
            const saved = withDraft(current());
            const ok = await saveFromInfo(entry, model, ctx);
            if (ok) learnFromSave({ trackId: id, suggestions: tagsUi.suggestions, storedTags: model.tags, savedTags: saved });
            if (t.isConnected) t.disabled = false;
        }
    });
}

async function saveFromInfo(entry, model, { panel, app }) {
    const review = app?.trackReview;
    // The controller's own question ("… Write anyway?" / "… Undo anyway?") and its words on the button.
    const confirm = (message) => app._openGigConfirmModal({ title: message, confirmLabel: /Undo anyway/.test(message) ? 'Undo anyway' : 'Write anyway' });
    const showing = (id) => {
        const top = panel.history[panel.history.length - 1];
        return panel.kind === 'track' && String(top?.track?.id) === String(id) ? top : null;
    };
    const written = (track) => {
        app?._trackWritten?.(track);
        for (const e of panel.history) if (e.kind === 'track' && String(e.track.id) === String(track.id)) e.track = track;
        if (showing(track.id)) panel._showTop();
    };
    const id = entry.track.id;
    const out = await saveInfoEdits({
        review, track: entry.track, model, edited: panel.editsFor(id) || model, confirm,
        onUndone: (track) => track && written(track),
    });
    if (!out.ok) return false;
    panel.setEdits(id, null);
    written(out.track);
    return true;
}

async function renderEntity(host, entry, prev, ctx) {
    const { panel, app, generation, live, opts = {} } = ctx;
    const entity = entry.entity;
    const target = { type: entity.type, name: entity.name, id: entity.id || entityId(entity.type, entity.name) };
    panel.current = target; panel.onFocusEntity = opts.onFocusEntity || null;
    const context = panel.history.length === 1 ? opts.context : null;
    const all = app?._allTracks ? await app._allTracks() : [];
    if (!live()) return;
    let paintMarks = () => {};
    const marks = infoMarks(app, target.type, target.name, () => paintMarks());
    const found = albumTracks(entityTracks(all || [], target.type, target.name), target);
    const tracks = target.type === 'album' ? releaseOrder(found) : found;
    panel.tracks = tracks;
    // An artist's music is its albums (artist-albums.js); one with none is a list of tracks, as the others are.
    const byAlbum = target.type === 'artist' ? artistAlbums(tracks, target.name, all || []) : null;
    const albums = byAlbum?.albums.length ? { list: byAlbum, state: entry.albums ||= albumsState(byAlbum), context } : null;
    const { rows, more } = libraryRows(tracks, context);
    const canPlay = tracks.some(isLocalPlayable);
    const meta = entityCardMeta(target, tracks), own = relatedRows(meta.related);
    host.innerHTML = `<div class="info ent">${groundsHtml({
        thing: `${prev ? backHtml(prev) : opts.onFocusHere ? focusHereHtml : ''}
        ${entityCardHtml(target, meta, { marks: marks.card, canPlay, viewsHtml: viewPairHtml(target, { onGraph: onGraphRoute(app?._route) }), image: target.type === 'album' ? albumImage(tracks) : null, covers: target.type === 'tag' ? tagCovers(tracks) : [], artistHtml: albumArtistHtml(target.type === 'album' ? entity.artist || (tracks[0] ? albumArtistOf(tracks[0]) : '') : '', app?._tracksCache) })}
        ${menuHtml({ entity: target, favs: marks.favs })}
        ${siteRowHtml(siteLinks({ type: target.type, name: target.name, artist: entity.artist || '' }), { more: moreLinks(externalLinks(target)) })}`,
        library: `<div data-discogs hidden></div><div data-info-library>${albums ? '' : libraryHtml(rows, more)}</div>`,
        near: '<div data-info-near></div>',
        facts: `<div data-info-connections>${connectionsCardHtml(null, { own })}</div>`,
        missing: target.type === 'artist' || target.type === 'label' ? '<div data-info-missing></div>' : '',
    })}</div>`;
    const root = host.firstElementChild;
    paintConnections(root.querySelector('[data-info-connections]'), { own, kind: target.type });
    wireArtImage(root);
    dropBrokenCovers(root);
    // A visitor's entities have no links or Discogs identity: the name searches stay.
    if ((target.type === 'artist' || target.type === 'label') && !visitorHides('links')) { linkedSites(root, target.id, live); mountDiscogsImage(root, target, { panel, live }); }
    wireCommon(root, { panel, app, onFocusEntity: opts.onFocusEntity || null, onFocusHere: opts.onFocusHere || null });
    paintMarks = wireMarks(root, { panel, app, type: target.type, name: target.name, favs: marks.favs });
    wireEntity(root, { panel, app, target, tracks, entry, generation, grow: (limit) => libraryRows(tracks, context, limit), albums });
    panel._markPlaying?.();
    if (target.type !== 'tag') mountInfoFacts(root, { type: target.type, name: target.name, id: entity.id, artist: entity.artist || trim(tracks[0]?.artist), live, own, owned: ownedNames(app?._tracksCache) });
    panel._loadMissing(target, generation);
    if (opts.focus) host.querySelector('button')?.focus();

    const nearby = panel._closest(target, { limit: SIMILAR_FETCH, types: NEAR_TYPES });
    const list = mountList(root, { panel, app, target, near: async () => withoutOwn(await nearby, target, tracks) });
    const [near, atlas] = await Promise.all([
        nearby,
        panel.atlasForNear(),
    ]);
    if (!live()) return;
    entry.closest = near;
    const colours = atlasColours(atlas, all);
    if (target.type === 'tag') {
        const fill = colours.colourFor(target.id)?.fill;
        const art = root.querySelector('[data-tag-art]');
        if (fill && art) { art.style.setProperty('--c', fill); art.classList.add('has-c'); }
    }
    const album = target.type === 'album';
    const thingColour = album ? colours.colourOf(target) : colours.colourFor(target.id);
    paintThing(root, thingColour);
    list?.colour(colours);
    if (atlas && albums) albums.paint(null, colours);
    else if (atlas) paintLibrary(root.querySelector('[data-info-library]'), { panel, target, tracks, rows, more, colours, grow: (limit) => libraryRows(tracks, context, limit) });
}

/** A cover that fails to load leaves the empty frame. `error` doesn't bubble, so listen while it travels down. */
const dropBrokenCovers = (root) => root.addEventListener('error', (e) => { if (e.target?.tagName === 'IMG' && e.target.closest?.('.ik-cover, .ia-sq')) e.target.remove(); }, true);

/**
 * The atlas's colours for Info's items: an album or track takes its artist's, and sits beside it;
 * a compilation (no artist) takes its artists' commonest subgenre (albumColour). Without the
 * atlas every item stays neutral.
 */
function atlasColours(atlas, all) {
    const byId = new Map((all || []).map((t) => [`track:${t.id}`, t]));
    let byAlbum = null;
    const compilationColour = (id) => {
        if (!byAlbum) { byAlbum = new Map(); for (const t of all || []) { const a = albumIdOf(t); if (a) (byAlbum.get(a) || byAlbum.set(a, []).get(a)).push(t); } }
        return albumColour(atlas, byAlbum.get(id));
    };
    const colourFor = (id) => (atlas && id ? itemColour(atlas, id) : null);
    const isOnAtlas = (x) => Boolean(atlas?.byId?.has(x));
    const artistColour = (track) => colourFor(leadArtistId(track?.artist, isOnAtlas));
    const anchorOf = (item) => {
        if (item.type === 'album') return albumArtistId(item.id, isOnAtlas);
        if (item.type === 'track') return leadArtistId(byId.get(item.id)?.artist, isOnAtlas);
        return undefined;
    };
    const colourOf = (item) => {
        if (item.type === 'album') { const host = anchorOf(item); return host ? colourFor(host) : atlas ? compilationColour(item.id) : null; }
        if (item.type === 'track') return artistColour(byId.get(item.id));
        return colourFor(item.id);
    };
    return { byId, colourFor, isOnAtlas, artistColour, anchorOf, colourOf };
}


/**
 * Connections kept short, over what connections.js draws: a row has one short reason, and a press on it gives
 * them all; music not owned is open under its own head, and what has no mark on the map folds to its head until
 * its count is pressed. `reasonsOf(id)`: the member's reasons. Returns { tidy, reveal }: `tidy()` after each
 * draw, `reveal(id, done)` to open one name's reasons (a link's summary asks).
 */
export function shortConnections(mount, { reasonsOf = () => null } = {}) {
    const chosen = new Map(), bodies = new WeakMap(), full = new Set();
    let last = null; // the count or reason with the keys, found again after a draw
    const doc = mount.ownerDocument;
    const sections = () => [...mount.querySelectorAll('.cn-group')];
    const keyOf = (section) => section.dataset.cnGroup;
    const setOpen = (section, open) => {
        const btn = section.querySelector('[data-fold]');
        if (!btn) return;
        if (open) { section.append(...(bodies.get(section) || [])); bodies.delete(section); }
        else if (!bodies.has(section)) {
            const body = [...section.children].filter((el) => !el.classList.contains('cn-head'));
            bodies.set(section, body);
            body.forEach((el) => el.remove());
        }
        section.classList.toggle('is-folded', !open);
        btn.setAttribute('aria-expanded', String(open));
    };
    const setFull = (li, on) => {
        const btn = li.querySelector('[data-why]');
        li.querySelector('.cn-all')?.remove();
        btn?.setAttribute('aria-expanded', String(on));
        if (!btn || !on) return;
        const all = doc.createElement('span');
        all.className = 'cn-all';
        all.textContent = btn.dataset.why;
        li.append(all);
    };
    const reason = (li) => {
        const name = li.querySelector('[data-cn]'), why = li.querySelector('.cn-why');
        if (!name || why?.dataset.why != null) return;
        // Music not owned carries its signals bare, a member of the library inside its Similar reason.
        const read = reasonsOf(name.dataset.cn) || [], bare = read.filter((x) => x.signal), group = li.dataset.cnGroup;
        const reasons = bare.length ? [{ reason: 'alike', features: bare }] : read;
        const lead = reasons.find((x) => x.reason === group) || reasons[0];
        const said = why?.textContent || '', text = (lead?.features && shortReason(lead.features)) || shortWords(said);
        if (!text) return;
        // Each reason in turn: a recorded one as the row's title has it, a likeness by every signal on a line of its own,
        // named where the thing has another reason too.
        const titled = String(name.getAttribute('title') || '').split('\n').filter(Boolean);
        const lines = reasons.flatMap((x, i) => {
            const signals = (x.features || []).map((f) => { const line = reasonLine(f), from = originWord(f); return line && from ? `${line} (${from})` : line; }).filter(Boolean);
            if (!signals.length) return titled[i] && !bare.length ? [titled[i]] : [];
            const called = reasons.length > 1 ? reasonName(x) : '';
            return called ? [`${called}: ${signals[0]}`, ...signals.slice(1)] : signals;
        });
        const all = lines.join('\n') || said;
        const btn = doc.createElement('button');
        btn.type = 'button'; btn.className = 'cn-why'; btn.dataset.why = all; btn.textContent = text;
        btn.setAttribute('aria-label', `Why ${name.textContent.trim()}: ${text}`);
        if (why) why.replaceWith(btn); else li.append(btn);
        setFull(li, full.has(name.dataset.cn));
    };
    const tidy = () => {
        const all = sections(), alone = !mount.querySelector('.cn-list');
        for (const li of mount.querySelectorAll('.cn-row')) reason(li);
        for (const section of all) {
            const n = section.querySelector('span.cn-n'), key = keyOf(section);
            if (!n) continue; // tidied already
            // The keys on a name hold it open.
            if (doc.activeElement && section.contains(doc.activeElement) && doc.activeElement.closest('ul')) chosen.set(key, true);
            const btn = doc.createElement('button'), text = n.textContent;
            btn.type = 'button'; btn.className = 'cn-n cn-fold'; btn.dataset.fold = text;
            btn.innerHTML = `<span class="n">${text}</span>${CHEVRON}`;
            btn.setAttribute('aria-label', `${section.querySelector('.cn-label').textContent}: ${text}`);
            n.replaceWith(btn);
            setOpen(section, chosen.get(key) ?? (key === 'outside' || (alone && section === all[0])));
        }
        if (last && (!doc.activeElement || doc.activeElement === doc.body)) {
            const at = last.fold ? all.find((el) => keyOf(el) === last.fold)?.querySelector('[data-fold]')
                : [...mount.querySelectorAll('[data-cn]')].find((el) => el.dataset.cn === last.why)?.closest('.cn-row')?.querySelector('[data-why]');
            at?.focus?.({ preventScroll: true });
        }
        show();
    };
    mount.addEventListener('focusin', (e) => {
        const btn = e.target.closest?.('[data-fold], [data-why]');
        last = !btn ? null : btn.dataset.fold != null ? { fold: keyOf(btn.closest('.cn-group')) } : { why: btn.closest('.cn-row').querySelector('[data-cn]').dataset.cn };
    });
    mount.addEventListener('focusout', (e) => { if (e.relatedTarget) last = null; });
    mount.addEventListener('click', (e) => {
        const fold = e.target.closest?.('[data-fold]'), why = e.target.closest?.('[data-why]');
        if (fold) {
            const section = fold.closest('.cn-group'), open = fold.getAttribute('aria-expanded') !== 'true';
            chosen.set(keyOf(section), open);
            setOpen(section, open);
        } else if (why) {
            const li = why.closest('.cn-row'), id = li.querySelector('[data-cn]').dataset.cn, on = why.getAttribute('aria-expanded') !== 'true';
            if (on) full.add(id); else full.delete(id);
            setFull(li, on);
        }
    });
    const Observer = doc.defaultView?.MutationObserver || globalThis.MutationObserver;
    // connections.js draws the list whole: a new child of the mount is a new draw, tidied before it is painted.
    if (Observer) new Observer(tidy).observe(mount, { childList: true });
    /** Every reason of the name asked for, open with the keys on it; it waits while the list is read. */
    let wanted = null;
    const show = () => {
        const id = wanted?.id;
        if (!id) return;
        const named = (el) => [...el.querySelectorAll('[data-cn]')].find((n) => n.dataset.cn === id);
        const folded = named(mount) ? null : sections().find((el) => (bodies.get(el) || []).some(named));
        if (!folded && !named(mount)) return;
        const { done } = wanted;
        wanted = null;
        if (folded) { chosen.set(keyOf(folded), true); setOpen(folded, true); }
        const li = named(mount).closest('.cn-row'), why = li.querySelector('[data-why]');
        if (why) { full.add(id); setFull(li, true); }
        (why || li.querySelector('[data-cn]')).focus?.();
        done?.();
    };
    return { tidy, reveal: (id, done) => { wanted = { id, done }; tidy(); } };
}

/**
 * Connections (connections.js) in Info: Around's list when there is one, else the thing's own.
 * `near`: the engine's neighbours, for an app with no Around to ask. `colour(colours)`: the map's
 * colours are in. On Discover it adds the layer's outside music, drawn again when that layer lands.
 */
function mountList(root, { panel, app, target, near }) {
    const mount = root.querySelector('[data-info-near]');
    if (!mount) return null;
    let colours = null;
    const route = () => app?._route, map = () => (app?._atlasView?._active ? app._atlasView : null);
    const around = () => { const r = route(); return r?.focus && (hasGraph(r.view) || r.view === 'discover') ? r.focus : null; };
    // Every member's reasons as they were read, for the row's short one (shortConnections).
    const reasons = new Map();
    const heard = (members) => { for (const m of members || []) if (m?.id && m.reasons?.length) reasons.set(m.id, m.reasons); return members; };
    const heardAll = (out) => { for (const g of out?.result?.groups || []) { heard(g.items); heard(g.rest); } return out; };
    const short = shortConnections(mount, { reasonsOf: (id) => reasons.get(id) });
    const nameOf = (id) => (map()?.focus?.id === id ? map().focus.name : null);
    const source = {
        around: () => Boolean(around()),
        centre: () => { const id = around(); return id && id !== target.id ? { id, name: nameOf(id) } : target; },
        load: async (centre, limits, opts) => heardAll(await (app?.connectionsOf ? app.connectionsOf(centre, limits, opts) : fromNeighbours(target, await near(), limits))),
        page: (out, key) => app.connectionsPage(out, key),
        why: async (centre) => { const why = await panel._why(centre, target); return why?.length ? [{ reason: 'alike', features: why }] : []; },
        setLayer: !VIEWER && app?._setLayer && hasGraph(route()?.view) ? (key, on) => app._setLayer(key, on) : null,
        widen: (keys) => { if (!app?._widenLayers || !hasGraph(route()?.view) || !around() || route().focus !== source.centre().id) return false; app._widenLayers(keys); return true; },
        hint: (id) => map()?.hint(id),
        follow: ({ id, outside, keyboard }) => {
            panel._focusConnections = keyboard;
            const layer = map()?.layer, node = outside ? layer?.find(id) : null;
            if (node) return layer.walkTo(node);
            if (map()) return map().focusOn(id);
            if (hasGraph(route()?.view) && app.exploreFrom) return app.exploreFrom(id);
            const [type] = id.split(':'), track = type === 'track' ? app?._trackById?.(id.slice(6)) : null;
            if (type === 'track') return track && panel.push({ kind: 'track', track });
            return panel.push({ id, type, name: mount.querySelector(`[data-cn="${CSS.escape(id)}"] .tx`)?.textContent || '' });
        },
        outside: () => heard(outsideNear(app?._atlasView, target.id)),
        unplaced: () => heard(map()?.discover ? map().layer.unplaced?.() || [] : map() && around() ? map().unplacedNames() : []),
    };
    const list = mountConnections(mount, {
        subject: target, source, focusFirst: Boolean(panel._focusConnections),
        colourOf: (m) => (colours ? colours.colourOf(m) : null),
    });
    short.tidy();
    panel._focusConnections = false;
    panel._connections = { id: target.id, mount, ...list, reveal: short.reveal };
    panel._revealWanted?.();
    return { ...list, colour: (next) => { colours = next; list.render(); short.tidy(); } };
}

/** In your library, painted (again, in the atlas's colours once they are in), keeping the focused row. */
function paintLibrary(mount, { panel, target, tracks, rows, more, colours = null, grow = null, named = mount?._named || '' }) {
    if (!mount || !rows.length) return;
    mount._named = named;
    // Rows opened in place (a phone's "+ N more") stay open through a repaint.
    if (grow && mount._limit) ({ rows, more } = grow(mount._limit));
    if (colours) mount._colours = colours;
    const active = globalThis.document?.activeElement;
    const focused = active && mount.contains(active) ? active.closest?.('[data-track-id]')?.dataset.trackId : null;
    mount.innerHTML = libraryHtml(colours ? rows.map((r) => ({ ...r, colour: colours.artistColour(r.track) })) : rows, more, named);
    wireLibrary(mount, { panel, target, tracks, grow });
    panel._markPlaying?.();
    if (focused != null) [...mount.querySelectorAll('[data-track-id]')].find((r) => r.dataset.trackId === focused)?.focus();
}

/** One track row: ▶ plays (or toggles the current one); the row, or Enter on it, opens the track in Info. */
function wireTrackRows(scope, { panel, app, lookup, play }) {
    // The track already shown (its own row in In your library) stays put.
    const open = (track) => {
        const top = panel.history[panel.history.length - 1];
        if (track && !(top?.kind === 'track' && String(top.track?.id) === String(track.id))) panel.push({ kind: 'track', track });
    };
    scope.addEventListener('click', (e) => {
        const row = e.target.closest?.('.ik-row[data-track-id]');
        if (!row || !scope.contains(row)) return;
        const track = lookup(row.dataset.trackId);
        if (e.target.closest('[data-row-play]')) {
            if (!track) return;
            const player = app?.audioPlayer;
            if (player?.isCurrent?.(track.id)) player.toggle(); else play(track);
            return;
        }
        open(track);
    });
    scope.addEventListener('keydown', (e) => {
        const row = e.target.closest?.('.ik-row[data-track-id]');
        if (e.key === 'Enter' && row && !e.target.closest('[data-row-play]')) open(lookup(row.dataset.trackId));
    });
}

/** In your library: its rows and "+ N more". Safe to call again on a repainted mount: the listeners sit on it. */
function wireLibrary(mount, { panel, target, tracks, grow = null }) {
    if (!mount) return;
    if (!mount._wired) {
        mount._wired = true;
        wireTrackRows(mount, { panel, app: panel.app, lookup: (id) => mount._tracks.find((t) => String(t.id) === id), play: (track) => panel._play(target, mount._tracks, track) });
        mount.addEventListener('click', (e) => {
            if (!e.target.closest?.('[data-show-collection]')) return;
            // A phone's Info is over the list: the rest opens here, some at a time.
            if (panel.slot?.phone && mount._grow) {
                mount._limit = (mount._limit || LIBRARY_ROWS) + MORE_ROWS;
                paintLibrary(mount, { panel, target, tracks: mount._tracks, ...mount._grow(mount._limit), colours: mount._colours || null, grow: mount._grow });
            } else panel._showInCollection(target);
        });
    }
    mount._tracks = tracks;
    if (grow) mount._grow = grow;
}

/** An artist's In your library: its albums, painted now and by `albums.paint(focus, colours)`, the focused control keeping the keys. */
function mountAlbums(mount, { panel, target, tracks, albums }) {
    const { list, state, context } = albums, rows = listedTracks(list);
    let colours = null;
    const colourOf = (track) => colours?.artistColour(track) || null;
    const rowOf = (track) => libraryRowHtml({ track, linked: matchesContext(track, context), colour: colourOf(track) });
    const find = (attr, id) => [...mount.querySelectorAll(`[data-${attr}]`)].find((el) => el.getAttribute(`data-${attr}`) === id);
    const held = () => {
        const el = globalThis.document?.activeElement;
        if (!el || !mount.contains(el)) return null;
        const at = (attr) => el.closest?.(`[data-${attr}]`)?.getAttribute(`data-${attr}`);
        return { opens: at('open-album'), play: at('row-play'), track: at('track-id'), album: at('album') };
    };
    albums.paint = (focus = null, next = null) => {
        if (next) colours = next;
        const to = focus || held();
        mount.innerHTML = albumsHtml(list, state, { rowOf, colourOf });
        panel._markPlaying?.();
        if (!to) return;
        const el = to.opens ? find('open-album', to.opens) : to.play ? find('row-play', to.play) : to.track ? find('track-id', to.track) : to.album ? find('album', to.album) : null;
        el?.focus?.({ preventScroll: !focus });
    };
    wireAlbums(mount, { list, state, step: MORE_ROWS, paint: albums.paint, fill: (body, a) => { body.innerHTML = albumBodyHtml(a, rowOf); panel._markPlaying?.(); }, openAlbum: (a) => panel.push({ type: 'album', id: a.id, name: a.name, artist: a.artist }) });
    wireTrackRows(mount, { panel, app: panel.app, lookup: (id) => rows.find((t) => String(t.id) === id), play: (track) => panel._play(target, tracks, track) });
    albums.paint();
}

function wireEntity(root, { panel, app, target, tracks, entry, generation, grow = null, albums = null }) {
    root.querySelector('[data-open-page]')?.addEventListener('click', () => panel._openPage(target, tracks));
    root.querySelector('[data-play]')?.addEventListener('click', () => panel._play(target, tracks, null));
    root.querySelector('[data-walk]')?.addEventListener('click', () => walkFrom(app, { id: target.id, type: target.type, name: target.name }));
    root.querySelector('.card [data-show-collection]')?.addEventListener('click', () => panel._showInCollection(target));
    root.querySelector('[data-info-map]')?.addEventListener('click', () => app?._atlasView?.showOnMap?.(target.id));
    root.querySelector('[data-info-discogs]')?.addEventListener('click', () => {
        const mount = root.querySelector('[data-discogs]');
        if (!mount || !mount.hidden) return;
        mount.hidden = false;
        panel._startDiscogs(target, entry.closest || [], generation);
    });
    const library = root.querySelector('[data-info-library]');
    if (albums) mountAlbums(library, { panel, target, tracks, albums });
    else wireLibrary(library, { panel, target, tracks, grow });
}

registerPanelView('track', {
    render(host, { track }, ctx) {
        topFor(ctx.panel, { kind: 'track', track });
        return renderInfo(host, ctx);
    },
});

/** An artist, label, tag or album: `context` is the map's selection beside it; `onFocusEntity` looks at a name on the map. */
registerPanelView('entity', {
    render(host, { entity }, ctx) {
        if (!ENTITY_TYPES.includes(entity?.type)) return undefined;
        topFor(ctx.panel, { kind: 'entity', entity });
        return renderInfo(host, ctx);
    },
});
