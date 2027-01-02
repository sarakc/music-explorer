// Tags that are notes for the work, not about the music: Sound Check's replacement mark and the
// install's New word (`exploreme_tag`). The one list of them: Tools leaves them out of a row's own
// tags, and Charts out of its tags.
import { exploremeTag } from './stash.js';
import { isReplaceMe } from './tool-rules.js';

export function isWorkflowWord(tag) {
    const word = String(tag ?? '').trim().toLowerCase();
    return isReplaceMe(word) || Boolean(word) && word === (exploremeTag() || '').trim().toLowerCase();
}
