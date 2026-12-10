// A row's right-click menu, its dig targets and the cover art overlay. Mixed into the app by
// app.js (mixin.js).
import { favoritesGroupHtml, wireFavoritesGroup } from '../favorite-marks.js';
import { trackActions, visibleActionRunOptions } from '../track-actions.js';
import { escapeHtml } from '../html.js';
import { PHONE, viewSize } from '../phone.js';
import { openRowSheet } from '../row-sheet.js';
import { wireMenuKeys } from '../menu-keys.js';

export class RowMenuPart {
    // Right-click on a Collection table row → small action menu pinned at
    // the cursor. Currently single-purpose but structured so we can drop
    // additional row actions in later without rewriting the menu shell.
    // Full-size artwork over a dimmed page. Any click or Escape closes it and
    // focus returns to the thumbnail.
    _openArtOverlay(src, label = '', trigger = null) {
        if (!src) return;
        document.querySelector('.art-overlay')?.remove();
        const overlay = document.createElement('div');
        overlay.className = 'art-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', label || 'Artwork');
        overlay.tabIndex = -1;
        overlay.innerHTML = `<img class="art-overlay-img" src="${escapeHtml(src)}" alt="${escapeHtml(label)}">`;
        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey, true);
            if (trigger?.isConnected) trigger.focus?.();
        };
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            close();
        };
        overlay.addEventListener('click', close);
        overlay.querySelector('img').addEventListener('error', close, { once: true });
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(overlay);
        overlay.focus();
    }

    // Search and shop links for one track, shared by the Links column, the row
    // menu and the inspector. Direct links win over searches.
    _digTargets(track) {
        const artist = (track.artist || '').trim();
        const album = (track.album || '').trim();
        const title = (track.title || '').trim();
        const aq = encodeURIComponent(artist);
        const albumQ = encodeURIComponent([artist, album].filter(Boolean).join(' '));
        const titleQ = encodeURIComponent([artist, title].filter(Boolean).join(' '));
        const releaseQ = albumQ || titleQ;
        const out = [];
        const ytQuery = [artist, title || album].filter(Boolean).join(' - ');
        if (ytQuery) out.push({ kind: 'yt', href: `https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery)}`, title: 'Search YouTube', direct: false });
        // Bandcamp searches by artist + track title, not album — album-level
        // results are noisy and the user is usually after a specific track.
        const bcHref = track.bandcamp_url || track._bandcampUrl || (titleQ ? `https://bandcamp.com/search?q=${titleQ}` : null);
        if (bcHref) out.push({ kind: 'bc', href: bcHref, title: track.bandcamp_url ? 'Open on Bandcamp' : track._bandcampUrl ? 'Also on Bandcamp' : 'Search Bandcamp', direct: !!(track.bandcamp_url || track._bandcampUrl) });
        const bpHref = track.beatport_url || (releaseQ ? `https://www.beatport.com/search?q=${releaseQ}` : null);
        if (bpHref) out.push({ kind: 'bp', href: bpHref, title: track.beatport_url ? 'Open on Beatport' : 'Search Beatport', direct: !!track.beatport_url });
        let dcHref = track.discogs_url;
        if (!dcHref) {
            if (albumQ) dcHref = `https://www.discogs.com/search/?q=${albumQ}`;
            else if (titleQ) dcHref = `https://www.discogs.com/search/?q=${titleQ}`;
            else if (aq) dcHref = `https://www.discogs.com/search/?q=${aq}&type=artist`;
        }
        if (dcHref) out.push({ kind: 'dc', href: dcHref, title: track.discogs_url ? 'Open on Discogs' : 'Search Discogs', direct: !!track.discogs_url });
        const tbHref = track.tunebat_url || (titleQ ? `https://tunebat.com/Search?q=${titleQ}` : null);
        if (tbHref) out.push({ kind: 'tb', href: tbHref, title: track.tunebat_url ? 'Open on Tunebat' : 'Search Tunebat', direct: !!track.tunebat_url });
        return out;
    }

    _openRowContextMenu({ trackIds, x, y, source = 'Collection', extra = [], track = null }) {
        // A phone opens the same actions as a sheet under the thumb (row-sheet.js).
        if (PHONE) { openRowSheet(this, { trackIds, track, extra }); return; }
        document.querySelectorAll('.row-context-menu').forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.className = 'row-context-menu';
        menu.setAttribute('role', 'menu');
        const items = [...trackActions(this, trackIds), ...extra].filter((item) => item.menu !== false);
        const subOf = items.find((item) => item.submenu)?.submenu || [];
        menu.innerHTML = items.map((item, i) => (item.submenu ? favoritesGroupHtml(item.submenu)
            : `<button type="button" class="row-context-item" data-context-action="${i}" role="menuitem"><span>${escapeHtml(item.label)}</span>${item.key ? `<kbd>${escapeHtml(item.key)}</kbd>` : ''}</button>`)).join('');
        wireFavoritesGroup(menu, subOf);
        document.body.appendChild(menu);
        const { w: vw, h: vh } = viewSize();
        const rect = { width: menu.offsetWidth, height: menu.offsetHeight };
        const px = Math.min(x, vw - rect.width - 8);
        const py = Math.min(y, vh - rect.height - 8);
        menu.style.left = `${Math.max(4, px)}px`;
        menu.style.top = `${Math.max(4, py)}px`;
        const restoreFocus = wireMenuKeys(menu);
        const close = () => {
            restoreFocus();
            menu.remove();
            document.removeEventListener('mousedown', outside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const outside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        // Defer attach so the originating right-click doesn't immediately close it.
        setTimeout(() => {
            document.addEventListener('mousedown', outside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);
        menu.querySelectorAll('[data-context-action]').forEach((btn) => btn.addEventListener('click', (event) => {
            close();
            const item = items[Number(btn.dataset.contextAction)];
            item.run(visibleActionRunOptions(item, event));
        }));
    }
}
