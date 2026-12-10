// Tune's backend in the app (visitor tune spec, Part 5): the server's routes behind the shape
// tuner.js asks of a backend, so the same panel runs over a visitor's map in the viewer
// (js/visitor/visitor-tune.js) without calling the server.
//   backend = { named, layout, signals, caps, probe(), config(), tunings(), source(), keep() }
//   named: tunings and Render; layout: the Layout group; signals / caps: which signal rows and
//   Blend caps the panel draws (null: all). source(tuning) is the worker's table: { url } here, or
//   { table, baselines, coverage } (a value or a promise); with a tuning (named backends only), its
//   render's table, and the saved one as `savedUrl`. keep(settings, { status, saved,
//   reload }) resolves once the kept map is on screen.
const TUNINGS = '/api/similarity/tunings';
const LIKENESS = '/api/similarity/likeness';
const POLL_MS = 2000;
/** How long Keep waits for the rebuilt map's step layouts: 10 minutes of polls. */
const KEEP_LAYOUT_TRIES = 300;

export function serverTune({ fetchJson, wait, fetch: get = (...args) => globalThis.fetch(...args) }) {
    return {
        named: true, layout: true, signals: null, caps: null,
        async probe() { try { return (await get(LIKENESS, { method: 'HEAD' })).ok; } catch { return false; } },
        config: () => fetchJson('/api/similarity/config'),
        async tunings() { try { return (await fetchJson(TUNINGS))?.tunings || []; } catch { return []; } },
        source: (tuning = null) => (tuning ? { url: `${LIKENESS}?tuning=${encodeURIComponent(tuning)}`, savedUrl: LIKENESS } : { url: LIKENESS }),
        /**
         * Merge the changed settings into the saved overrides (a full run), follow the run, then
         * reload the map until the rebuilt one is served (the old one stays up meanwhile).
         */
        async keep({ patch }, { status, saved, reload }) {
            status('queued');
            const before = (await fetchJson('/api/similarity/status')).lastRun?.id ?? 0;
            let run = null;
            const body = await fetchJson('/api/similarity/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
            for (;;) {
                await wait(POLL_MS);
                const s = await fetchJson('/api/similarity/status');
                run = s.lastRun;
                status(s.state === 'running' && s.progress?.total ? `running · ${s.progress.done.toLocaleString()} of ${s.progress.total.toLocaleString()}` : s.state);
                if (s.state !== 'idle' || !run || run.id <= before) continue;
                if (run.error) throw new Error(`Last run failed: ${run.error}`);
                if (run.config_hash === body.configHash) break;
            }
            saved(body);
            // A run whose layout failed keeps the old map.
            status('laying out');
            for (let tries = 0; ; tries++) {
                const atlas = await reload();
                if (!atlas || run.layout_error || (atlas.layoutRun ?? 0) >= run.id || tries >= KEEP_LAYOUT_TRIES) break;
                await wait(POLL_MS);
            }
        },
    };
}
