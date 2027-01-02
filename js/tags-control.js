// The Tags control: a track's tags as name items in their map colours, its suggestions as dashed
// rings after them, and Add tag…. One draft, shared by Info's card and the player's Tags panel
// (docs/guide/tools-and-tagging.md). It writes nothing itself: the
// caller's Save does (Info's write sequence), then `learnFromSave` tells Tagging what was accepted.
import { glyphSvg } from './kind-glyph.js';
import { entityId } from './credits-graph.js';
import { parseCommentTags, sortCommentTags } from './comment-tags.js';
import { escapeHtml as esc } from './html.js';
import { supports } from './capabilities.js';

const trim = (v) => String(v ?? '').trim();
const low = (v) => trim(v).toLocaleLowerCase();
const VOCAB_ID = 'tagsVocab';

/** A tag as typed: commas and control characters are spaces, runs of spaces one. */
export const cleanTag = (raw) => trim(String(raw ?? '').normalize('NFC').replace(/[,\r\n\u0000-\u001f]/g, ' ').replace(/\s+/g, ' '));

/**
 * The draft a control opens with: the stored tags with a staged Comments diff applied, in tag
 * order. `staged` is the diff (`{ oldValue, proposedValue }`, as `stagedComments` returns it) or a
 * bare proposed value. What the diff changed between its old and proposed value is carried over:
 * additions, removals (a Batch "remove X") and respellings (a Formatting rename), so a Save
 * writes none of them over. Tags stored since it was staged stay. Without an old value the
 * stored tags are the old value.
 */
export function draftFrom(storedTags, staged = null) {
    const stored = [...(storedTags || [])];
    if (staged == null) return sortCommentTags(stored);
    const diff = typeof staged === 'object' ? staged : { proposedValue: staged };
    const before = new Map((diff.oldValue == null ? stored : parseCommentTags(diff.oldValue)).map((t) => [low(t), t]));
    const after = new Map(parseCommentTags(diff.proposedValue).map((t) => [low(t), t]));
    const tags = new Map(stored.map((t) => [low(t), t]));
    for (const key of before.keys()) if (!after.has(key)) tags.delete(key);
    for (const [key, tag] of after) if (before.get(key) !== tag) tags.set(key, tag);
    return sortCommentTags([...tags.values()]);
}

/** Adds `tag` in its place in tag order unless the draft holds it already (any case). */
export const withTag = (tags, tag) => (cleanTag(tag) && !tags.some((t) => low(t) === low(tag)) ? sortCommentTags([...tags, cleanTag(tag)]) : tags);
export const withoutTag = (tags, tag) => tags.filter((t) => low(t) !== low(tag));

/** What a person changed in `tags` since they read `from` (added, taken off), done again to `onto`. */
export function retyped(tags, from, onto) {
    const has = (list, tag) => list.some((t) => low(t) === low(tag));
    const kept = onto.filter((t) => !has(from, t) || has(tags, t));
    return tags.filter((t) => !has(from, t)).reduce(withTag, kept);
}

/** The suggestions to draw: those the draft does not already hold, nor were declined here. */
export const shownSuggestions = (proposals, tags, declined = new Set()) => (proposals || [])
    .filter((p) => !tags.some((t) => low(t) === low(p.value)) && !declined.has(low(p.value)));

/** What a Save accepted from the suggestions: values in the saved draft, not stored before. */
export function acceptedSuggestions(proposals, storedTags, savedTags) {
    const before = new Set((storedTags || []).map(low));
    const saved = new Set((savedTags || []).map(low));
    return (proposals || []).map((p) => p.value).filter((v) => saved.has(low(v)) && !before.has(low(v)));
}

/** A tag's map colour, or null (neutral) with no node. */
export const tagColour = (colourFor, tag) => (colourFor ? colourFor(entityId('tag', tag)) : null);

const style = (colour) => (colour?.fill ? ` style="--c:${esc(colour.fill)}"` : '');

/** A tag on the track: its filled shape and word (a press goes to the tag), and × to take it off the draft. */
function ownHtml(tag, colour, editable) {
    return `<span class="tg"${style(colour)}><button type="button" class="ik-name" data-info-entity="tag" data-name="${esc(tag)}">${glyphSvg('tag', { fill: colour?.fill || null, soft: colour?.soft || null })}<span class="tx">${esc(tag)}</span></button>`
        + (editable ? `<button type="button" class="tg-x" data-tag-remove="${esc(tag)}" aria-label="Remove ${esc(tag)}">×</button>` : '') + '</span>';
}

/** A suggested tag: a dashed ring and a dim word (a press adds it), and × to decline it. */
function proposedHtml(p, colour) {
    const tip = [`${Math.round((p.confidence || 0) * 100)}%`, ...(p.reasons || [])].join(' · ');
    return `<span class="tg is-proposed"${style(colour)}><button type="button" class="ik-name" data-tag-accept="${esc(p.value)}" title="${esc(tip)}">${glyphSvg('tag', { fill: colour?.fill || null, proposed: true })}<span class="tx">${esc(p.value)}</span></button>`
        + `<button type="button" class="tg-x" data-tag-decline="${esc(p.value)}" aria-label="Decline ${esc(p.value)}">×</button></span>`;
}

/**
 * The control's markup. `editable` is false without a local file and in the viewer: the tags
 * are listed and nothing else. `typed` is what Add tag… holds.
 */
export function tagsControlHtml({ tags = [], suggestions = [], colourFor = null, editable = true, typed = '' } = {}) {
    const own = sortCommentTags(tags).map((t) => ownHtml(t, tagColour(colourFor, t), editable)).join('');
    if (!editable) return own ? `<div class="tags-ctl" data-tags-control>${own}</div>` : '';
    const offered = suggestions.map((p) => proposedHtml(p, tagColour(colourFor, p.value))).join('');
    return `<div class="tags-ctl" data-tags-control>${own}${offered}<input class="tg-add" data-tag-add placeholder="Add tag…" aria-label="Add tag" list="${VOCAB_ID}" autocomplete="off" spellcheck="false" value="${esc(typed)}"></div>`;
}

/**
 * Wire every control under `root` (delegated, so a redrawn control keeps working).
 * `on`: { add(tag), remove(tag), accept(tag), decline(tag), typed(text) }.
 */
export function wireTagsControl(root, on) {
    root.addEventListener('click', (event) => {
        const b = event.target.closest?.('[data-tags-control] button');
        if (!b || !root.contains(b)) return;
        const d = b.dataset;
        if (d.tagRemove != null) { event.stopPropagation(); on.remove?.(d.tagRemove); }
        else if (d.tagAccept != null) { event.stopPropagation(); on.accept?.(d.tagAccept); }
        else if (d.tagDecline != null) { event.stopPropagation(); on.decline?.(d.tagDecline); }
    });
    root.addEventListener('keydown', (event) => {
        const input = event.target.closest?.('[data-tag-add]');
        if (!input || (event.key !== 'Enter' && event.key !== ',')) return;
        event.preventDefault();
        if (cleanTag(input.value)) on.add?.(cleanTag(input.value));
    });
    root.addEventListener('input', (event) => {
        const input = event.target.closest?.('[data-tag-add]');
        if (input) on.typed?.(input.value);
    });
}

// ---- the server: suggestions per track and the vocabulary ----

const RETRY_MS = 400;
let vocabulary = null;

/** The tag vocabulary, fetched once a session, into the shared datalist Add tag… reads. */
export function loadVocabulary(fetchImpl = (...a) => fetch(...a)) {
    if (vocabulary) return vocabulary;
    const get = async () => (await fetchImpl('/api/tools/tagging/vocabulary')).json();
    vocabulary = (async () => {
        let body = await get();
        if (body.stale && !body.vocabulary?.length) { await new Promise((r) => setTimeout(r, RETRY_MS)); body = await get(); }
        const list = body.vocabulary || [];
        if (typeof document !== 'undefined') {
            let dl = document.getElementById(VOCAB_ID);
            if (!dl) { dl = document.createElement('datalist'); dl.id = VOCAB_ID; document.body.appendChild(dl); }
            dl.innerHTML = list.map((v) => `<option value="${esc(v.tag)}">`).join('');
        }
        return list;
    })().catch(() => { vocabulary = null; return []; });
    return vocabulary;
}

// While an answer is stale, ask again after these waits, then stop (the server builds Tagging
// off its request path, so a stale answer is not held until the build ends).
export const SUGGESTION_RETRIES_MS = [400, 1000, 2000, 4000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One track's suggestions: `onAnswer(body)` with the first answer, and again with each answer
 * asked for while they are stale, until one is fresh or the last retry. Never waits on the
 * server's list. Errors answer nothing, and a library without a Tagging pass (`tagging`) asks
 * nothing.
 */
export async function loadSuggestions(trackId, onAnswer, fetchImpl = (...a) => fetch(...a), wait = sleep) {
    if (!supports('tagging')) return;
    const get = async () => {
        const res = await fetchImpl(`/api/tools/tagging/suggestions?track=${encodeURIComponent(trackId)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    };
    try {
        let body = await get();
        onAnswer(body);
        for (const ms of SUGGESTION_RETRIES_MS) {
            if (!body.stale) return;
            await wait(ms);
            body = await get();
            onAnswer(body);
        }
    } catch (_) { /* no suggestions */ }
}

const post = (fetchImpl, url, body) => fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** A decline: not offered for that track again. */
export const declineSuggestion = (trackId, tag, fetchImpl = (...a) => fetch(...a)) => post(fetchImpl, '/api/tools/decline', { trackId: String(trackId), kind: 'tags', value: tag });

/** After a Save that added suggested tags: the accepts count, and the track leaves Tagging's list. */
export async function learnFromSave({ trackId, suggestions, storedTags, savedTags }, fetchImpl = (...a) => fetch(...a)) {
    const accepted = acceptedSuggestions(suggestions?.proposals, storedTags, savedTags);
    if (!accepted.length) return false;
    try {
        await post(fetchImpl, '/api/tools/approve', { tool: 'tagging', items: [{ trackId: String(trackId), shown: suggestions.keys || [], accepted: { comments: accepted } }] });
        return true;
    } catch (_) { return false; }
}

/** A track's staged Comments diff, `{ oldValue, proposedValue }` (for `draftFrom`), or null. */
export async function stagedComments(database, trackId) {
    try {
        const diffs = await database?.listPendingTagDiffs?.(String(trackId));
        const d = (diffs || []).find((x) => x.field === 'comments');
        return d ? { oldValue: d.oldValue ?? null, proposedValue: d.proposedValue ?? '' } : null;
    } catch (_) { return null; }
}
