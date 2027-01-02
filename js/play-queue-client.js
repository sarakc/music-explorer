// Transport for the server-owned playback queue (server/routes/playback.js).
// A rejected promise means a tool failure (network, 5xx, 400); a 409 is a
// normal answer carrying the server's current queue. Each device has its own queue
// (playback-device.js); `device` is this one's id, `name` what the other devices call it.

import { deviceId, deviceName } from './playback-device.js';

export default class PlayQueueClient {
    constructor({ fetchImpl, sendBeacon, device, name } = {}) {
        this.fetchImpl = fetchImpl || ((...args) => globalThis.fetch(...args));
        this.sendBeacon = sendBeacon || ((url, data) => globalThis.navigator?.sendBeacon?.(url, data));
        this.device = device || deviceId();
        this.name = name || deviceName();
    }

    /** This device's queue, or another device's (`device`). */
    async load(device = this.device) {
        const res = await this.fetchImpl(`/api/playback/queue?device=${encodeURIComponent(device)}`);
        if (!res.ok) throw new Error(`Queue load failed (${res.status})`);
        return (await res.json()).queue;
    }

    /** The other devices with a track up: [{ device, name, trackId, positionSec, playing }]. */
    async devices() {
        const res = await this.fetchImpl(`/api/playback/devices?device=${encodeURIComponent(this.device)}`);
        if (!res.ok) throw new Error(`Devices failed (${res.status})`);
        return (await res.json()).devices || [];
    }

    async save(queue, expectedRevision) {
        const res = await this.fetchImpl('/api/playback/queue', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-UMM-Device': this.device },
            body: JSON.stringify({ expectedRevision, queue, deviceName: this.name }),
        });
        if (res.status !== 200 && res.status !== 409) throw new Error(`Queue save failed (${res.status})`);
        return { status: res.status, queue: (await res.json()).queue };
    }

    async savePosition(entryId, positionSec, playing = false) {
        const res = await this.fetchImpl('/api/playback/position', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-UMM-Device': this.device },
            body: JSON.stringify({ entryId, positionSec, playing }),
        });
        if (res.status !== 204) throw new Error(`Position save failed (${res.status})`);
    }

    /** For pagehide: fire-and-forget, survives the page unloading. */
    beaconPosition(entryId, positionSec) {
        const body = new Blob([JSON.stringify({ entryId, positionSec, playing: false, device: this.device })], { type: 'application/json' });
        return this.sendBeacon('/api/playback/position', body);
    }
}
