// Publication only. Preserve stored indexes for the dialog and API.
export function publicationPlaylists(playlists) {
    if (playlists.some(p => p.isBpmRoll) || !playlists.some(p => p.trackIds?.length)) return playlists;
    const names = new Set(playlists.map(p => p.name));
    let name = names.has('BPM') ? 'All by BPM' : 'BPM';
    for (let n = 2; names.has(name); n++) name = 'All by BPM ' + n;
    return [...playlists, { name, isBpmRoll: true }];
}
