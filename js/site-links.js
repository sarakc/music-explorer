// Bandcamp · Discogs · YouTube · WhoSampled at the end of every Info view, on keys b, d, y and w.
// Each opens the linked page when it is known (a linked Bandcamp page, a Discogs
// id, a release's sources), else that site's search; a searched link is dimmer.
// WhoSampled is always a search, and only for tracks, albums, releases and artists
// (it has no label or tag pages).
// Wikipedia comes last, with no key, only when the facts know an English article (`subject.wikipedia`
// is its title, or `addWikipediaLink` adds it once the facts arrive).
// Links open in one named window per site (umm-bandcamp, umm-discogs,
// umm-youtube, umm-whosampled, umm-wikipedia), so each site reuses one tab; the opener is cut so the site cannot
// reach back into the app.
import { bandcampSource } from './preview.js';
import { escapeHtml as esc } from './html.js';

export const SITES = [['bandcamp', 'Bandcamp', 'b'], ['discogs', 'Discogs', 'd'], ['youtube', 'YouTube', 'y'], ['whosampled', 'WhoSampled', 'w']];
const WHOSAMPLED_TYPES = ['track', 'album', 'release', 'artist'];
export const KEY_SITE = Object.fromEntries(SITES.map(([site, , key]) => [key, site]));
const q = encodeURIComponent;
const wikipediaHref = (title) => `https://en.wikipedia.org/wiki/${q(String(title).trim().replace(/ /g, '_')).replace(/%2F/gi, '/')}`;
const DISCOGS_SEARCH_TYPE = { artist: 'artist', label: 'label' };

/**
 * The links for what Info shows. `subject`: { type, name, artist?, discogs?: { type, id },
 * bandcamp?: url, sources?, discogsReleaseId? } (type: track, album, release, artist, label, tag).
 * `stored`: the pages a track itself holds, { bandcamp?, discogs? }, used only when they are web addresses.
 */
export function siteLinks(subject = {}) {
    const { type, name = '', artist = '' } = subject;
    if (!String(name).trim()) return [];
    const text = ['track', 'album', 'release'].includes(type) && artist ? `${artist} ${name}` : String(name);
    const stored = (site) => { const url = String(subject.stored?.[site] || '').trim(); return /^https?:\/\/[^\s/]+\//i.test(url) ? url : null; };
    const bandcamp = subject.bandcamp || stored('bandcamp') || bandcampSource(subject);
    const discogs = stored('discogs') || (subject.discogs?.id ? `https://www.discogs.com/${subject.discogs.type}/${q(subject.discogs.id)}`
        : subject.discogsReleaseId ? `https://www.discogs.com/release/${q(subject.discogsReleaseId)}` : null);
    const href = {
        bandcamp: bandcamp || `https://bandcamp.com/search?q=${q(text)}`,
        discogs: discogs || `https://www.discogs.com/search/?q=${q(text)}&type=${DISCOGS_SEARCH_TYPE[type] || (type === 'tag' ? 'all' : 'release')}`,
        youtube: `https://www.youtube.com/results?search_query=${q(text)}`,
        whosampled: `https://www.whosampled.com/search/?q=${q(text)}`,
    };
    const known = { bandcamp: Boolean(bandcamp), discogs: Boolean(discogs), youtube: false, whosampled: false };
    const links = SITES.filter(([site]) => site !== 'whosampled' || WHOSAMPLED_TYPES.includes(type)).map(([site, label, key]) => ({ site, label, key, href: href[site], searched: !known[site] }));
    if (String(subject.wikipedia ?? '').trim()) links.push({ site: 'wikipedia', label: 'Wikipedia', key: '', href: wikipediaHref(subject.wikipedia), searched: false });
    return links;
}

// Every site is a symbol; its name is its label and its title.
export const SITE_ICONS = {
    bandcamp: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M1 12.5 5.6 3.5H15l-4.6 9z" fill="currentColor"/></svg>',
    discogs: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="3.4"/><circle cx="8" cy="8" r=".9" fill="currentColor"/></svg>',
    youtube: '<svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><rect x="1" y="3.5" width="14" height="9" rx="2.5" fill="currentColor"/><path d="M6.6 6v4L10 8z" fill="var(--bg-raised)"/></svg>',
    whosampled: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8h2l1.5-4 2 8 2-6 1.5 4h4"/></svg>',
    musicbrainz: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M7.4 1.8 2 4.8v6.4l5.4 3zM8.6 1.8l5.4 3v6.4l-5.4 3z"/></svg>',
    wikipedia: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><text x="8" y="12.4" text-anchor="middle" font-family="Georgia, \'Times New Roman\', serif" font-size="13" fill="currentColor">W</text></svg>',
};
const SITE_HOSTS = [['bandcamp', /bandcamp\.com/], ['discogs', /discogs\.com/], ['youtube', /youtube\.com|youtu\.be/], ['whosampled', /whosampled\.com/], ['musicbrainz', /musicbrainz\.org/], ['wikipedia', /wikipedia\.org/]];
const OPEN_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3.5a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5h3.5"/></svg>';

/** The site a link goes to, by its address, or null. */
export const siteOf = (href) => SITE_HOSTS.find(([, re]) => re.test(String(href || '')))?.[0] || null;
/** The symbol for a link out: its site's own, else a box with an arrow out of it. */
export const linkIcon = (href) => SITE_ICONS[siteOf(href)] || OPEN_ICON;

const linkHtml = (l) => {
    const title = `${l.searched ? `Search ${l.label}` : l.label}${l.key ? ` (${l.key})` : ''}`;
    const icon = SITE_ICONS[l.site];
    const cls = [l.searched && 'is-search', icon && 'site-icon'].filter(Boolean).join(' ');
    return `<a href="${esc(l.href)}" target="umm-${l.site}" data-site="${l.site}" data-label="${esc(l.label)}"${l.key ? ` data-key="${l.key}"` : ''}${cls ? ` class="${cls}"` : ''} title="${esc(title)}"${icon ? ` aria-label="${esc(title)}"` : ''}>${icon || esc(l.label)}</a>`;
};

/** The site row. `more`: other links ({ href, label }), folded behind one ⋯ at the row's end. */
export function siteRowHtml(links, { more = [] } = {}) {
    if (!links?.length && !more.length) return '';
    const fold = more.length
        ? `<details class="site-more"><summary aria-label="More links" title="More links">⋯</summary><span class="site-more-list">${more.map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')}</span></details>`
        : '';
    return `<nav class="dp-links site-links" aria-label="Elsewhere">${(links || []).map(linkHtml).join('')}${fold}</nav>`;
}

/** Point one link at a page found later (a linked Bandcamp page, a Discogs identity). */
export function setSiteLink(root, site, href) {
    const a = root?.querySelector?.(`.site-links a[data-site="${site}"]`);
    if (!a || !href) return;
    a.href = href;
    a.classList.remove('is-search');
    a.title = `${a.dataset.label || a.textContent} (${a.dataset.key})`;
    if (a.hasAttribute('aria-label')) a.setAttribute('aria-label', a.title);
}

/** Add Wikipedia at the end of a drawn site row, once. */
export function addWikipediaLink(root, title) {
    const nav = root?.querySelector?.('.site-links');
    const link = String(title ?? '').trim() && siteLinks({ type: 'artist', name: '-', wikipedia: title }).find((l) => l.site === 'wikipedia');
    if (!nav || !link || nav.querySelector('[data-site="wikipedia"]')) return;
    // Before the ⋯ of other links, which stays last.
    const fold = nav.querySelector(':scope > .site-more');
    if (fold) fold.insertAdjacentHTML('beforebegin', linkHtml(link)); else nav.insertAdjacentHTML('beforeend', linkHtml(link));
}

/** Open in the site's own window, reused across clicks, with the opener cut. */
export function openSite(href, site, win = globalThis.window) {
    const w = win?.open?.(href, `umm-${site}`);
    if (w) { try { w.opener = null; } catch (_) { /* cross-origin already */ } try { w.focus?.(); } catch (_) { /* best effort */ } }
    return w;
}

/** One listener for every site row in the page. */
export function wireSiteLinks(doc = globalThis.document) {
    doc?.addEventListener('click', (e) => {
        const a = e.target.closest?.('.site-links a[data-site]');
        if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        openSite(a.href, a.dataset.site);
    });
}

/** `b`, `d`, `y`, `w`: open that site for what Info shows. True when there was a link. */
export function openSiteKey(key, root) {
    const site = KEY_SITE[key];
    const a = site && root?.querySelector?.(`.site-links a[data-site="${site}"]`);
    if (!a) return false;
    openSite(a.href, site);
    return true;
}
