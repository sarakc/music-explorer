// The app's methods live in the modules of this folder, one area of the app each, written
// as classes that are never constructed. app.js copies their methods onto its own class, so
// every method still runs with `this` as the app. A name defined twice is an error.
export function mixin(target, ...parts) {
    for (const part of parts) {
        for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype))) {
            if (name === 'constructor') continue;
            if (Object.hasOwn(target.prototype, name)) throw new Error(`${part.name}.${name} is already on ${target.name}`);
            Object.defineProperty(target.prototype, name, descriptor);
        }
    }
}
