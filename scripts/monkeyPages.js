// A small page for each monkey, dist/m/<name>-<enclosure>.html, so a shared
// link (https://vervetdb.com/m/aroha-h-b) shows their name, troop and photo
// as its preview card in WhatsApp, Teams, email… (Those apps read the page
// without running the app, and never see what's after a "#".) Opened by a
// person, it goes straight on to the monkey's pop-up (#monkey/aroha-h-b).
//
//   npm run build && npm run monkey-pages
//
// Run when the site's deployed, and every day (.github/workflows/deploy.yml),
// for new monkeys, moves and new photos. A monkey without a page yet still
// opens: public/404.html sends /m/… links on. Not part of "npm run build":
// it needs the database, and the pages aren't for offline use.
// Only what any visitor can see: name, where they live, first photo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isPlaceholderPhoto, slug } from "../src/photoPaths.js";
import { homeName, placeLabel } from "../src/places.js";

const SITE = "https://vervetdb.com";
const BATCH = 1000;
// Fewer than this: something's wrong, so better no new pages than an empty set
const FEWEST = 100;

const escape = (text) =>
    String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The database's rows → [{ name, troop, introcage, enclosure, photo }], as in
// the app (toAppMonkey in monkeyData.js)
export function toMonkeys(rows, enclosures) {
    const byId = new Map(enclosures.map((e) => [e.id, e]));
    return rows.map((row) => {
        const introcage = byId.get(row.introcage_id) ?? null;
        const home = introcage ? byId.get(introcage.parent_id) : byId.get(row.troops?.enclosure_id);
        return {
            name: row.name,
            troop: row.troops?.name ?? null,
            introcage: introcage?.name ?? null,
            enclosure: home?.name ?? null,
            photo: (row.photos ?? []).find((url) => !isPlaceholderPhoto(url)) ?? null,
        };
    });
}

// The end of a monkey's link: the same as monkeySlug in src/monkeyLink.js (a
// test checks they agree)
export const pageSlug = (monkey) => `${slug(monkey.name)}-${slug(homeName(monkey))}`;

export function pageFor(monkey) {
    const link = pageSlug(monkey);
    const title = escape(monkey.name);
    const place = monkey.introcage || monkey.troop ? escape(placeLabel(monkey)) : "vervetDB";
    const [image, width, height, alt] = monkey.photo
        ? [escape(monkey.photo), 960, 768, title]
        : [`${SITE}/preview.png`, 1200, 630, "The vervetDB monkey logo"];
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex">
<title>${title} · vervetDB</title>
<meta name="description" content="${place}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="vervetDB">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${place}">
<meta property="og:url" content="${SITE}/m/${link}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="${width}">
<meta property="og:image:height" content="${height}">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace("/#monkey/${link}")</script>
</head>
<body style="background:#121212;color:#fff;font-family:sans-serif">
<a style="color:#fff" href="/#monkey/${link}">${title} on vervetDB</a>
</body>
</html>
`;
}

// Writes them all; returns how many. (Two with the same link: the first, as
// the app does)
export function writePages(monkeys, folder) {
    fs.mkdirSync(folder, { recursive: true });
    const done = new Set();
    for (const monkey of monkeys) {
        const link = pageSlug(monkey);
        if (done.has(link)) continue;
        done.add(link);
        fs.writeFileSync(path.join(folder, `${link}.html`), pageFor(monkey));
    }
    return done.size;
}

// The address and public key, from the app's own file (src/supabase.js can't
// be loaded here: it's for browsers)
function connection() {
    const source = fs.readFileSync(new URL("../src/supabase.js", import.meta.url), "utf8");
    return { url: source.match(/SUPABASE_URL = "([^"]+)"/)[1], key: source.match(/SUPABASE_PUBLISHABLE_KEY = "([^"]+)"/)[1] };
}

async function loadAll(query) {
    const { url, key } = connection();
    const rows = [];
    for (let offset = 0; ; offset += BATCH) {
        const response = await fetch(`${url}/rest/v1/${query}&order=id&limit=${BATCH}&offset=${offset}`, {
            headers: { apikey: key },
            signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error(`The database answered ${response.status}`);
        const batch = await response.json();
        rows.push(...batch);
        if (batch.length < BATCH) return rows;
    }
}

async function run() {
    const [rows, enclosures] = await Promise.all([
        // (LIVE_STATUSES in src/monkeyStatus.js)
        loadAll("monkeys?select=id,name,photos,introcage_id,troops(name,enclosure_id)&status=in.(sanctuary,wild)"),
        loadAll("enclosures?select=id,name,parent_id"),
    ]);
    if (rows.length < FEWEST) throw new Error(`Only ${rows.length} monkeys came back`);
    const count = writePages(toMonkeys(rows, enclosures), process.argv[2] ?? "dist/m");
    console.log(`${count} monkey pages written`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run();
