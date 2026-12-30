// The pages behind shared monkey links (/m/aroha-h-b): scripts/monkeyPages.js
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageFor, pageSlug, toMonkeys, writePages } from "../scripts/monkeyPages.js";
import { monkeyHash, monkeySlug, monkeyUrl, openSharedLink } from "./monkeyLink";
import monkeysArr from "./testMonkeys";

const aroha = monkeysArr.find((m) => m.name === "Aroha"); // in H&B troop
const PHOTO = "https://example.com/aroha.webp";
const meta = (html, property) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return doc.querySelector(`meta[property="${property}"]`)?.content;
};

test("each page's link is the one the app shares", () => {
    for (const m of monkeysArr) expect(pageSlug(m)).toBe(monkeySlug(m));
    expect(monkeyUrl(aroha)).toBe(`${window.location.origin}/m/aroha-h-b`);
    expect(monkeyHash(aroha)).toBe("#monkey/aroha-h-b");
});

test("database rows: where they live, as in the app; the first real photo", () => {
    const enclosures = [{ id: 1, name: "H&B", parent_id: null }, { id: 2, name: "H&B C1", parent_id: 1 }];
    const troop = { name: "H&B", enclosure_id: 1 };
    const [inTroop, inCage, bandit] = toMonkeys(
        [
            { name: "Aroha", photos: ["https://i.ibb.co/x/blank-image-min.jpg", PHOTO], introcage_id: null, troops: troop },
            { name: "Hocus", photos: [], introcage_id: 2, troops: null },
            { name: "Bear", photos: null, introcage_id: null, troops: { name: "Bandits", enclosure_id: null } },
        ],
        enclosures
    );
    expect(inTroop).toEqual({ name: "Aroha", troop: "H&B", introcage: null, enclosure: "H&B", photo: PHOTO });
    expect(inCage).toMatchObject({ introcage: "H&B C1", enclosure: "H&B", photo: null });
    expect([inTroop, inCage, bandit].map(pageSlug)).toEqual(["aroha-h-b", "hocus-h-b", "bear-bandits"]);
});

test("a page: name, troop and photo on the card, then on to the pop-up", () => {
    const html = pageFor({ name: "Aroha", troop: "H&B", introcage: null, enclosure: "H&B", photo: PHOTO });
    expect(meta(html, "og:title")).toBe("Aroha");
    expect(meta(html, "og:description")).toBe("Holt & Barrington Troop");
    expect(meta(html, "og:image")).toBe(PHOTO);
    expect(meta(html, "og:url")).toBe("https://vervetdb.com/m/aroha-h-b");
    expect(html).toContain('location.replace("/#monkey/aroha-h-b")');
    // (kept out of search engines)
    expect(html).toContain('name="robots" content="noindex"');
});

test("no photo yet: vervetDB's picture; a name can't break the page", () => {
    const html = pageFor({ name: `"><script>x</script>`, troop: "Goliath", introcage: null, enclosure: "Goliath", photo: null });
    expect(meta(html, "og:image")).toBe("https://vervetdb.com/preview.png");
    expect(meta(html, "og:title")).toBe(`"><script>x</script>`);
    expect(html).not.toContain("<script>x");
});

test("one page each; two with the same link: the first", () => {
    const folder = join(mkdtempSync(join(tmpdir(), "monkey-pages-")), "m");
    const at = (name, photo) => ({ name, troop: "Goliath", introcage: null, enclosure: "Goliath", photo });
    expect(writePages([at("Poppy", PHOTO), at("Poppy", null), at("Rudi", null)], folder)).toBe(2);
    expect(readdirSync(folder).sort()).toEqual(["poppy-goliath.html", "rudi-goliath.html"]);
    expect(readFileSync(join(folder, "poppy-goliath.html"), "utf8")).toContain(PHOTO);
});

test("a shared link opened by the app itself: the monkey's own address", () => {
    window.history.replaceState(null, "", "/m/aroha-h-b");
    openSharedLink();
    expect(window.location.pathname + window.location.hash).toBe("/#monkey/aroha-h-b");
    // (any other address is left alone)
    window.history.replaceState(null, "", "/#records");
    openSharedLink();
    expect(window.location.hash).toBe("#records");
    window.history.replaceState(null, "", "/");
});
