// A tag write as a step for ⌘Z and ⌘⇧Z (docs/guide/listening.md). ⌘Z runs what
// Undo write runs (POST /api/tags/undo after the Rekordbox question); ⌘⇧Z writes the same values
// again through /api/tags/write after the write's own question, and holds the new write's id. The
// step holds write ids and the values written, nothing from the file. A write the server will not
// undo (already undone, its backup released, the file unresolved) refuses the step with its reason.
import { CANCELLED } from './undo-steps.js';

/**
 * `writes`: [{ writeId, trackId, path, patch, revision }] (one, or Stash's several), changed in
 * place as the step goes back and forth. `ask(action)` is the Rekordbox question ('undo' or
 * 'write'), true to go ahead. `post(url, body)` resolves the route's JSON. `undoWrite(write)`, when
 * given, takes a write back instead of the plain request (the drawer's own Undo write, so its state
 * follows). `applied(track, write)` keeps the row (and an open drawer) in step after either way.
 * `reason(result)` words a refusal (track-review.js `writeRefusal`).
 */
export function tagWriteStep({ writes, ask = async () => true, post, undoWrite = null, applied = async () => {}, reason = (r) => (r?.errors || []).join(' ') || 'the write failed' }) {
    // A refusal after some of the writes went through says how many (Stash's several), and one
    // the server left unresolved (a pair torn halfway through its undo) says so.
    const refused = (result, done = 0, way = 'taken back') => {
        const why = [reason(result)];
        if (result?.unresolved?.length) why.push('the files are left unresolved');
        if (done) why.push(`${done} of ${writes.length} ${way}`);
        return new Error(why.join('; '));
    };
    return {
        ids: writes.length,
        undo: async () => {
            if (!(await ask('undo'))) return CANCELLED;
            for (const [i, w] of writes.entries()) {
                let result;
                try { result = (undoWrite && (await undoWrite(w))) || (await post('/api/tags/undo', { writeId: w.writeId })); }
                catch (err) { throw refused({ code: 'ENETWORK', errors: [err?.message || 'request failed'] }, i); }
                if (!result?.ok) throw refused(result, i);
                if (result.track?.revision != null) w.revision = Number(result.track.revision);
                await applied(result.track || null, w);
            }
            return true;
        },
        redo: async () => {
            if (!(await ask('write'))) return CANCELLED;
            for (const [i, w] of writes.entries()) {
                let result;
                try {
                    result = await post('/api/tags/write', {
                        trackId: w.trackId, expectedRevision: Number(w.revision || 0),
                        idempotencyKey: globalThis.crypto.randomUUID(), path: w.path, patch: w.patch,
                    });
                } catch (err) { throw refused({ code: 'ENETWORK', errors: [err?.message || 'request failed'] }, i, 'written again'); }
                if (!result?.ok) throw refused(result, i, 'written again');
                w.writeId = result.writeId || null;
                if (result.track?.revision != null) w.revision = Number(result.track.revision);
                await applied(result.track || null, w, result);
            }
            return true;
        },
    };
}
