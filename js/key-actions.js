// The app's keyed actions, for the Go list: typing an action's name shows it with its key,
// and a pick does exactly what the key does (go-list.js sends the key to the page, so the
// key's own handler acts on its own target), and for the list `?` opens. Spec: docs/guide/collection.md. Pure.

// `key` is what the row shows; `press` the KeyboardEvent the key sends; `viewer` when the
// read-only viewer serves it; `words` other names it is found by;
// `when` whether this install has it.
import { DISCOVER_FROM, canDiscoverFrom } from './discover-from.js';

export const KEY_ACTIONS = [
    { label: 'Play or pause', key: 'Space', press: { key: ' ' }, words: ['pause', 'resume'] },
    { label: 'Next track', key: '⇧N', press: { key: 'N', shiftKey: true }, words: ['skip'] },
    { label: 'Previous track', key: '⇧P', press: { key: 'P', shiftKey: true } },
    { label: 'Play next', key: 'n', press: { key: 'n' } },
    { label: 'Add to queue', key: '⇧Q', press: { key: 'Q', shiftKey: true }, words: ['queue'] },
    { label: 'Favorite', key: 'f', press: { key: 'f' }, words: ['star', '☆'] },
    { label: 'Add to ♡', key: '⇧F', press: { key: 'F', shiftKey: true }, words: ['heart', 'downtime'] },
    { label: 'Add to gig', key: '⌘G', press: { key: 'g', metaKey: true } },
    { label: 'Show on map', key: 'e', press: { key: 'e' }, words: ['similar', 'explore'] },
    { label: DISCOVER_FROM, key: 'c', press: { key: 'c' }, words: ['dig', 'compass'], when: canDiscoverFrom },
    { label: 'Map or table', key: 'v', press: { key: 'v' }, words: ['grid', 'switch', 'graph'] },
    { label: 'Info', key: 'i', press: { key: 'i' }, viewer: true, words: ['details'] },
    { label: 'Gig panel', key: 'g', press: { key: 'g' }, words: ['gig'] },
    { label: 'Go to the playing track', key: 'p', press: { key: 'p' }, words: ['now playing'] },
    { label: 'Tags', key: 't', press: { key: 't' }, words: ['tag', 'playing'] },
    { label: 'Side panel', key: ']', press: { key: ']' } },
    { label: 'Favorites only', key: '*', press: { key: '*', shiftKey: true }, words: ['star', '☆'] },
    { label: 'Bandcamp', key: 'b', press: { key: 'b' }, viewer: true },
    { label: 'Discogs', key: 'd', press: { key: 'd' }, viewer: true },
    { label: 'YouTube', key: 'y', press: { key: 'y' }, viewer: true },
    { label: 'WhoSampled', key: 'w', press: { key: 'w' }, viewer: true },
    { label: 'Zoom out', key: '−', press: { key: '-' }, viewer: true, words: ['smaller'] },
    { label: 'Zoom in', key: '+', press: { key: '+', shiftKey: true }, viewer: true, words: ['closer', 'bigger'] },
    { label: 'Fit all', key: '0', press: { key: '0' }, viewer: true, words: ['whole map', 'zoom out', 'centre', 'center'] },
    { label: 'Walk from this', key: 's', press: { key: 's' }, words: ['shuffle', 'around', 'neighbourhood', 'neighborhood'] },
    { label: 'Hold the saved map', key: '\\', press: { key: '\\' }, words: ['tune', 'compare', 'saved'] },
    { label: 'Back along the trail', key: 'Backspace', press: { key: 'Backspace' }, viewer: true, words: ['trail'] },
    { label: 'Undo', key: '⌘Z', press: { key: 'z', metaKey: true }, viewer: true, words: ['take back'] },
    { label: 'Redo', key: '⌘⇧Z', press: { key: 'z', metaKey: true, shiftKey: true }, viewer: true, words: ['put back'] },
    { label: 'Back', key: '⌘[', press: { key: '[', metaKey: true }, viewer: true },
    { label: 'Forward', key: '⌘]', press: { key: ']', metaKey: true }, viewer: true },
    { label: 'Listen', key: '⌘⇧L', press: { key: 'L', metaKey: true, shiftKey: true } },
    { label: 'Keyboard shortcuts', key: '?', press: { key: '?', shiftKey: true }, viewer: true, words: ['keys', 'shortcuts', 'help'] },
];

// Keys with no row in the Go list: it is open already, or they act on what has the focus.
const KEY_ONLY = [
    { label: 'Search', key: '/ or ⌘K', viewer: true },
    { label: 'Select all', key: '⌘A' },
    { label: 'Close', key: 'Esc', viewer: true },
    { label: 'Then sort by this', key: '⇧-click a heading', viewer: true },
    { label: 'Move a playlist in its gig', key: '⌥↑ or ⌥↓' },
    { label: 'Move a track in its playlist', key: '⌥↑ or ⌥↓' },
];

/** Every key the shortcuts list names (keys-dialog.js). */
export const shortcutKeys = (opts) => [...KEY_ONLY.filter((a) => a.viewer || !opts?.viewer), ...keyActions(opts)];

/** The actions a place offers: all of them in the app, the ones it serves in the viewer. */
export function keyActions({ viewer = false } = {}) {
    return KEY_ACTIONS.filter((a) => (viewer ? a.viewer : !a.when || a.when()));
}

/** The KeyboardEvent options a pick sends: the action's press, as a key would bubble. */
export function pressInit(action) {
    return { bubbles: true, cancelable: true, ...action.press };
}
