// One row menu for the Mac and the phone (docs/guide/collection.md): what a track row's right-click
// or ⋯ lists, from track-actions.js's items, in one order: Info · Open artist (one entry per credited
// artist) · Open album · Show on map · Discover from here · Play next · Add to queue · Add to playlist… · Download · Favorites › ·
// Edit tags · Fix in Tools › (the Mac's) · Stash; a place's own actions (a gig row's Remove from
// playlist) come last. The label and the sites are Info's. An entry whose target is missing is left
// out. The Mac draws it as a menu (app/row-menu.js), the phone as a sheet (row-sheet.js).
import { trackActions } from './track-actions.js';
import { infoOver } from './info-over.js';
import { VIEWER } from './viewer-profile.js';
import { supports } from './capabilities.js';

export const ROW_MENU_ORDER = Object.freeze(['info', 'artist', 'album', 'explore', 'discover', 'play-next', 'queue', 'playlist', 'download', 'favorites', 'review', 'fix', 'stash']);

const rankOf = (entry) => {
    const i = ROW_MENU_ORDER.indexOf(String(entry.id).split(':')[0]);
    return i < 0 ? ROW_MENU_ORDER.length : i;
};

/**
 * The menu's entries, pure. `items`: trackActions' list. `info`: Info's action, where the place has
 * Info. `fix`: Fix in Tools for the one track. `extra`: the place's own actions. Each entry is an
 * action (`{ id, label, key?, run }`), Favorites (`submenu`) or Fix in Tools (`{ id: 'fix' }`).
 */
export function rowMenuList(items = [], { info = null, fix = false, extra = [] } = {}) {
    const entries = items.filter((it) => it.menu !== false)
        // Open artist on a credit naming several: one entry per artist.
        .flatMap((it) => (it.choices ? it.choices.map((c, i) => ({ id: `${it.id}:${i}`, label: `Open ${c.label}`, run: c.run })) : [it]));
    if (info) entries.push({ id: 'info', label: 'Info', run: info });
    if (fix) entries.push({ id: 'fix', label: 'Fix in Tools' });
    const ordered = entries.map((entry, i) => ({ entry, i })).sort((a, b) => rankOf(a.entry) - rankOf(b.entry) || a.i - b.i).map(({ entry }) => entry);
    return [...ordered, ...extra];
}

/**
 * The menu for these rows in the app. Info, on the Mac, opens Info on the track; on a phone it shows
 * the track in Info over the place (info-over.js); only where the place has Info. Fix in Tools is
 * the Mac's: Tools is.
 */
export function rowMenu(app, { trackIds = [], track = null, extra = [], phone = false, actions = trackActions, viewer = VIEWER } = {}) {
    const ids = trackIds.map(String);
    const cached = ids.length === 1 ? (app._tracksCache || []).find((t) => String(t.id) === ids[0]) || null : null;
    const single = ids.length === 1 ? track || cached : null;
    const slot = app.rightSlot;
    const hasInfo = Boolean(cached && slot && !slot.view?.hidden && slot.has?.('details') && (phone ? slot.phone : true));
    const info = !hasInfo ? null
        : phone ? () => infoOver(app, { kind: 'track', id: ids[0] })
        : () => app._openTrackInfo?.(ids[0]);
    return rowMenuList(actions(app, ids), { info, fix: Boolean(single) && !phone && !viewer && supports('edits'), extra });
}
