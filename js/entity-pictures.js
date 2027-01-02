// The picture an artist or label has in Info, for the cards of Collection's and Favorites' table
// view: an artist's Commons photo (its stored facts), else the stored Discogs image of a confirmed
// artist or label. Local reads only: nothing here asks Discogs or Wikipedia to look anything up,
// and a card without a stored picture keeps its covers.
import { loadFacts, photoInfo } from './facts-view.js';
import { refKey } from './entity-relations.js';
import { visitorHides } from './viewer-profile.js';

const trim = (v) => String(v ?? '').trim();
/** A card's picture is asked for at the size the artist page asks (facts-view.js), so the two share the browser's copy. */
const CARD_PX = 168;
/** Narrower cards (a compact list, a phone: 36 px) keep the small logo; Discogs' small image is 150 px. */
const SMALL_PX = 75;
/** Cards looked up, and their images loaded, at a time. */
export const AT_ONCE = 4;

/** An artist's or label's stored Discogs image (the small one first) and its Discogs page, or null. */
export function discogsImage(row) {
    const src = trim(row?.imageThumb) || trim(row?.image);
    if (!/^https:\/\//i.test(src)) return null;
    const full = trim(row.image);
    const href = trim(row.discogsUrl) || trim(row.sourceUrl);
    return { src, full: /^https:\/\//i.test(full) ? full : src, href: /^https:\/\/(www\.)?discogs\.com\//i.test(href) ? href : '', credit: 'Discogs' };
}

/** The stored Discogs image of a confirmed artist or label, or null. `identity` reads an entity's stored identity. */
export async function storedDiscogsImage(target, { db, identity = (t) => db.getEntityIdentity(t.id) }) {
    if (!db?.getEntityRelations || visitorHides('links')) return null;
    const found = await identity(target);
    const ref = found?.resolution === 'confirmed' ? found.refs?.[0] : null;
    return ref ? discogsImage(await db.getEntityRelations(refKey(ref))) : null;
}

/** An entity's pictures in Info's order, the top one first; the next is read only when asked for. */
export async function* picturesOf(id, { db, facts = loadFacts }) {
    const type = id.split(':')[0];
    if (type === 'artist') {
        const photo = photoInfo(await facts(id), CARD_PX);
        if (photo) yield photo;
    }
    const image = await storedDiscogsImage({ id, type }, { db }).catch(() => null);
    if (image) yield type === 'label' ? { ...image, logo: true } : image;
}

/** A label's logo is the larger image, but on a small card. */
function imageOf(doc, { src, full, logo, title = '' }, small) {
    const img = doc.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (title) img.title = title;
    img.src = logo && !small ? full : src;
    return img;
}

const loaded = (img) => new Promise((done) => {
    img.addEventListener('load', () => done(true), { once: true });
    img.addEventListener('error', () => done(false), { once: true });
});

/** Entity id → the picture that loaded, for the session: a card drawn again has it at once. */
const shown = new Map();
export const clearPictures = () => shown.clear();

/** Fills the cards (`[data-picture]`, its entity id) that come on screen, a few at a time. */
export class EntityPictures {
    constructor({ db, facts = loadFacts, load = loaded, Observer = globalThis.IntersectionObserver } = {}) {
        Object.assign(this, { db, facts, load });
        this.waiting = new Set();
        this.busy = 0;
        this.io = typeof Observer === 'function' ? new Observer((entries) => this._seen(entries)) : null;
    }

    /** Watch the cards in `root` not watched yet. */
    watch(root) {
        for (const art of this.io ? root.querySelectorAll('[data-picture]:not([data-watched])') : []) {
            art.dataset.watched = '';
            this.io.observe(art);
        }
    }

    stop() {
        this.io?.disconnect();
        this.waiting.clear();
    }

    /** A card scrolled past before its turn is dropped, and waits to be seen again. */
    _seen(entries) {
        // A grid's cards are one size, and the observer has measured it.
        const width = entries[0]?.boundingClientRect?.width;
        if (width) this.small = width < SMALL_PX;
        for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) this.waiting.delete(target);
            else if (shown.has(target.dataset.picture)) {
                const picture = shown.get(target.dataset.picture);
                this._put(target, imageOf(target.ownerDocument, picture, this.small), picture);
            } else this.waiting.add(target);
        }
        this._next();
    }

    _next() {
        while (this.busy < AT_ONCE && this.waiting.size) {
            const [art] = this.waiting;
            this.waiting.delete(art);
            this.io.unobserve(art);
            this.busy++;
            this._fill(art).catch(() => { /* the covers stay */ }).finally(() => { this.busy--; this._next(); });
        }
    }

    async _fill(art) {
        const id = art.dataset.picture;
        for await (const picture of picturesOf(id, this)) {
            if (!art.isConnected) return;
            const img = imageOf(art.ownerDocument, picture, this.small);
            if (!await this.load(img)) continue;
            shown.set(id, picture);
            this._put(art, img, picture);
            return;
        }
    }

    /** The picture takes the covers' place, in the same frame; should it break, they come back. */
    _put(art, img, { logo }) {
        this.io.unobserve(art);
        const covers = art.firstElementChild, frame = art.ownerDocument.createElement('span');
        frame.className = `cover-mosaic n-1${logo ? ' is-logo' : ''}`;
        frame.append(img);
        img.addEventListener('error', () => { shown.delete(art.dataset.picture); frame.replaceWith(covers); }, { once: true });
        covers.replaceWith(frame);
    }
}
