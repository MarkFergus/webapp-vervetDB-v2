import { slug } from "./photoUpload";
import { homeName } from "./places";

// Links to one monkey: the app's own address for it, e.g.
// https://vervetdb.com/#monkey/aroha-h-b, and the one to share,
// https://vervetdb.com/m/aroha-h-b, which has their name, troop and photo as
// its preview card (scripts/monkeyPages.js) and goes on to the first.
// Name + enclosure (its troop's, or the one its introcage is beside), as no
// two monkeys share both, and a move between a troop and its introcages
// keeps the same link.

const PREFIX = "#monkey/";

export const monkeySlug = (monkey) => `${slug(monkey.name)}-${slug(homeName(monkey))}`;

export function monkeyHash(monkey) {
    return `${PREFIX}${monkeySlug(monkey)}`;
}

// The full web address to share
export function monkeyUrl(monkey) {
    return `${window.location.origin}/m/${monkeySlug(monkey)}`;
}

// A shared link opened by the app itself (installed, or with no signal: the
// service worker answers /m/… with the app): on to the monkey's own address.
// Run before anything reads the address (index.jsx)
export function openSharedLink() {
    const link = /^\/m\/([a-z0-9-]+)(?:\.html)?\/?$/.exec(window.location.pathname);
    if (link) window.history.replaceState(null, "", `/${PREFIX}${link[1]}`);
}

export function isMonkeyHash(hash) {
    return hash.startsWith(PREFIX);
}

// The monkey a link points to, or null (e.g. renamed or deleted since)
export function monkeyFromHash(hash, monkeys) {
    if (!isMonkeyHash(hash)) return null;
    return monkeys.find((m) => monkeyHash(m) === hash) ?? null;
}

// A monkey's full page (#monkeys/aroha-h-b): the same name + enclosure as
// its pop-up's link, so the two always match
const PAGE_PREFIX = "#monkeys/";

export function monkeyPageHash(monkey) {
    return monkeyHash(monkey).replace(PREFIX, PAGE_PREFIX);
}

// route: the address after "#" (useHashRoute)
export const isMonkeyPageRoute = (route) => `#${route}`.startsWith(PAGE_PREFIX);

// The monkey a page's address is for, or null
export function monkeyFromPageRoute(route, monkeys) {
    if (!isMonkeyPageRoute(route)) return null;
    const page = route.replace(TIMELINE_END, "");
    return monkeys.find((m) => monkeyPageHash(m) === `#${page}`) ?? null;
}

// Their Timeline: a page of its own (#monkeys/aroha-h-b/timeline)
const TIMELINE_END = /\/timeline$/;
export const monkeyTimelineHash = (monkey) => `${monkeyPageHash(monkey)}/timeline`;
export const isTimelineRoute = (route) => isMonkeyPageRoute(route) && TIMELINE_END.test(route);
