// What the player does when the audio stops coming though the song itself is fine
// (docs/guide/listening.md): the server restarted or can't be reached, the connection
// dropped, a stream was cut short. Pure: player.js asks `nextStep` after each failure and
// does what it answers.

/** The wait before each try; the last one repeats. */
export const RETRY_DELAYS_MS = Object.freeze([1000, 2000, 4000, 8000, 15000]);
/** Tries at a server that can't be reached or isn't ready before playing stops: about ten minutes. */
export const UNREACHED_TRIES = 40;
/** Tries at a song the server does serve and the browser still can't play: then it is the file. */
export const SERVED_TRIES = 3;
/** No sound for this long while it should be playing counts as a failure. */
export const STALL_MS = 15000;
/** This much heard after a try: the trouble is over, and the next failure starts afresh. */
export const PROGRESS_SEC = 5;

export const startRecovery = (entryId) => ({ entryId, tries: 0, served: 0, unreached: 0, from: 0 });

/**
 * The step after a failure. `served`: the server answered for the song, so the fault may be
 * the file's own.
 * → { action: 'retry', delayMs, state } | { action: 'unplayable' } | { action: 'stop' }
 */
export function nextStep(state, { served = false } = {}) {
    if (served && state.served >= SERVED_TRIES) return { action: 'unplayable' };
    if (!served && state.unreached >= UNREACHED_TRIES) return { action: 'stop' };
    return {
        action: 'retry',
        delayMs: RETRY_DELAYS_MS[Math.min(state.tries, RETRY_DELAYS_MS.length - 1)],
        state: { ...state, tries: state.tries + 1, served: state.served + (served ? 1 : 0), unreached: state.unreached + (served ? 0 : 1) },
    };
}

/** Whether enough has played since the last try for the trouble to be over. */
export const recovered = (state, positionSec) => Number.isFinite(positionSec) && positionSec >= (state?.from || 0) + PROGRESS_SEC;
