// The Enclosures pages, and how introcage monkeys show around the site.
// Uses the built-in enclosures with Aroha moved into H&B C1, as the
// database has him once enclosures.sql has run.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ShowPage from "./ShowPage";
import monkeysArr from "./testMonkeys";
import enclosuresArr, { SECTION_NAMES } from "./enclosuresArr";
import {
    averageAge, bySection, enclosureHash, establishedText, hasTroop, introcageCode, introcagesOf, isEnclosure, isInside, ordinal,
    placeHash, placeChoices, rankOf, sizeRank, sizeText, soleArea, stepsFrom, troopRank,
} from "./enclosures";
import { fullName, homeName, placeLabel, placeName } from "./places";
import { monkeyHash } from "./monkeyLink";
import { picturePhotos, sortEnclosures } from "./EnclosuresPage";
import { SECTIONS, inSection } from "./sections";

const byName = (name) => enclosuresArr.find((e) => e.name === name);
const HB = byName("H&B");
const HB_C1 = byName("H&B C1");
const withEnclosure = (m) => ({ ...m, introcage: null, enclosure: m.troop });
const aroha = {
    ...monkeysArr.find((m) => m.name === "Aroha"),
    troop: null,
    introcage: "H&B C1",
    enclosure: "H&B",
};
const MONKEYS = monkeysArr.map((m) => (m.name === "Aroha" ? aroha : withEnclosure(m)));
const hbTroop = MONKEYS.filter((m) => m.troop === "H&B");

// The Enclosures pages show under the site's top bar (ShowPage)
function showPage(route) {
    const user = userEvent.setup();
    render(<ShowPage route={route} monkeys={MONKEYS} enclosures={enclosuresArr} sections={SECTION_NAMES} />);
    return { user };
}

describe("where a monkey lives", () => {
    test("introcage monkeys: their introcage, with no troop", () => {
        expect(placeName(aroha)).toBe("H&B C1");
        // (shown in full: H&B is Holt & Barrington)
        expect(placeLabel(aroha)).toBe("Holt & Barrington C1");
        expect(homeName(aroha)).toBe("H&B");
        const bobo = MONKEYS.find((m) => m.troop === "Goliath");
        expect(placeLabel(bobo)).toBe("Goliath Troop");
    });

    test("an introcage monkey's link uses its enclosure, so it doesn't change when he moves", () => {
        expect(monkeyHash(aroha)).toBe("#monkey/aroha-h-b");
    });

    test("introcage codes and established dates read well", () => {
        expect(introcageCode(HB_C1, HB)).toBe("C1");
        expect(establishedText("2014-03")).toBe("March 2014");
        expect(establishedText(null)).toBeNull();
        expect(sizeText(600)).toBe("600 m²");
        expect(sizeText(1250)).toBe("1,250 m²");
        expect(sizeText(null)).toBeNull();
    });

    test("places in order: 1st, 2nd, 3rd, 4th, 11th, 22nd", () => {
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual([
            "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st",
        ]);
    });

    test("rankings: biggest first, equal values share a place, unknowns left out", () => {
        const items = [{ v: 5 }, { v: 9 }, { v: 5 }, { v: null }, { v: 2 }];
        const ranks = items.map((item) => rankOf(item, items, (i) => i.v));
        expect(ranks).toEqual([2, 1, 2, null, 4]);
    });

    test("largest enclosure (by size) and largest troop (by troop monkeys)", () => {
        const sized = enclosuresArr.map((e) =>
            e.name === "H&B" ? { ...e, size: 900 } : e.name === "Robert" ? { ...e, size: 1500 } : e
        );
        expect(sizeRank(byName("H&B"), enclosuresArr)).toBeNull();
        expect(sizeRank(sized.find((e) => e.name === "H&B"), sized)).toBe(2);
        const counts = enclosuresArr
            .filter((e) => e.type === "troop")
            .map((e) => MONKEYS.filter((m) => !m.introcage && m.troop === e.name).length);
        expect(troopRank(HB, enclosuresArr, MONKEYS)).toBe(1 + counts.filter((n) => n > hbTroop.length).length);
    });

    test("average age: of the monkeys with a known birth year, to one decimal place", () => {
        const today = new Date(2026, 8, 7); // 7 Sep 2026: the 2025 season are babies
        expect(averageAge([{ year: 2016 }, { year: 2020 }, { year: "" }, { year: 2023 }], today)).toBe(5.3); // (9 + 5 + 2) / 3
        expect(averageAge([{ year: "" }], today)).toBeNull();
    });

    test("the built-in list: 19 enclosures (15 troop, 1 block, 3 care units), 75 introcages and 5 areas, in their enclosure's section", () => {
        expect(enclosuresArr.filter(isEnclosure)).toHaveLength(19);
        expect(enclosuresArr.filter((e) => e.type === "troop")).toHaveLength(15);
        expect(enclosuresArr.filter((e) => e.type === "block").map((e) => e.name)).toEqual(["Bachelor Block"]);
        expect(enclosuresArr.filter((e) => e.type === "care_unit").map((e) => e.name)).toEqual(["Baby Care", "Quarantine", "Sickbay"]);
        expect(enclosuresArr.filter((e) => e.type === "introcage")).toHaveLength(75);
        expect(enclosuresArr.filter((e) => e.type === "area")).toHaveLength(5);
        expect(HB_C1.section).toBe("Bottom");
        expect(byName("Dreamland").section).toBe("Care Units");
        // An introcage is in a troop enclosure or block; an area in a care unit
        for (const e of enclosuresArr.filter((x) => x.parentId)) {
            const parent = enclosuresArr.find((p) => p.id === e.parentId);
            expect(e.type === "area", e.name).toBe(parent.type === "care_unit");
        }
    });
});

describe("the Enclosures list", () => {
    test("every enclosure, one after another in section order, under the site's top bar", () => {
        showPage("enclosures");
        expect(screen.getByRole("link", { name: "vervetDB home" })).toBeInTheDocument();
        expect(screen.getByPlaceholderText("Name or chip number")).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1, name: "Enclosures" })).toBeInTheDocument();
        // The totals: a pill (shorter) beside Sort, the full words for screen readers
        expect(screen.getByText("15 troop enclosures · 75 introcages")).toHaveClass("visually-hidden");
        expect(screen.getByText("15 troop enclosures")).toBeInTheDocument();
        expect(screen.getByText("75 introcages")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Sort: Section, Top first" })).toBeInTheDocument();
        // No section headings; Top first, then Sickbay, then the care units
        expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
        // (the names wrap only after the "&": read with plain spaces)
        const names = screen.getAllByRole("article").map((a) => a.querySelector(".EnclosureCard-name").textContent.replace(/ /g, " "));
        expect(names).toHaveLength(19);
        // Bachelor Block after the Top troop enclosures; the care units last
        expect(names.slice(0, 5)).toEqual(["Goliath", "Gismo", "Dino & Daniel", "Royal", "Bachelor Block"]);
        expect(names.slice(-5)).toEqual(["Global", "James", "Baby Care", "Quarantine", "Sickbay"]);
        // The monkey list's Filters bar isn't shown here
        expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
    });

    test("searching from here goes back to the monkey list", async () => {
        const { user } = showPage("enclosures");
        window.location.hash = "#enclosures";
        await user.type(screen.getByPlaceholderText("Name or chip number"), "A");
        expect(window.location.hash).toBe("");
    });

    test("each enclosure: a card with its troop and introcage counts, linking to its record", () => {
        showPage("enclosures");
        const link = screen.getByRole("link", { name: /^Holt & Barrington\s*\d+ troop/ });
        expect(link).toHaveTextContent(`${hbTroop.length} troop monkeys · 4 introcages`);
        expect(link).toHaveAttribute("href", enclosureHash(HB));
        // No introcage buttons on the cards (they're on each enclosure's page)
        expect(within(link.closest("article")).getAllByRole("link")).toHaveLength(1);
    });
});

describe("an enclosure's record", () => {
    test("its details, counts, introcages, troop and introcage monkeys", async () => {
        const { user } = showPage(`enclosure/${HB.id}`);
        expect(screen.getByRole("heading", { level: 1, name: "Holt & Barrington" })).toBeInTheDocument();
        expect(screen.getByText("Section").closest("div")).toHaveTextContent("Bottom Section");
        expect(screen.getByText("Established").closest("div")).toHaveTextContent("Not recorded");
        expect(screen.getByText("Size").closest("div")).toHaveTextContent("Not recorded");
        const stat = (label) => screen.getByText(label, { selector: "dt" }).nextSibling.textContent;
        expect(stat("Troop monkeys")).toBe(String(hbTroop.length));
        expect(stat("Introcage monkey")).toBe("1"); // (one: "monkey")
        expect(stat("Introcages")).toBe("4");
        // Rankings among the troop enclosures, and the troop's average age
        expect(stat("Size not recorded")).toBe("–");
        expect(stat("Largest troop")).toBe(ordinal(troopRank(HB, enclosuresArr, MONKEYS)));
        expect(stat("Average age")).toBe(String(averageAge(hbTroop)));
        expect(document.querySelector(".Enclosures-back")).toHaveAttribute("href", "#enclosures");
        // The side rail shows Enclosures as the page you're on
        expect(document.querySelector('.SideRail a[href="#enclosures"]')).toHaveAttribute("aria-current", "page");
        // Introcages: open to start with, rows with who's in each
        const c1 = screen.getByRole("link", { name: /^Holt & Barrington C1/ });
        expect(c1).toHaveAttribute("href", enclosureHash(HB_C1));
        expect(c1).toHaveTextContent("Aroha");
        expect(screen.getByRole("link", { name: /^Holt & Barrington A/ })).toHaveTextContent("Empty");
        // Introcages, the monkeys, the map, photos, then Maintenance last (all open)
        expect(screen.getByText(/maintenance log will show here once vervetDB is online/)).toBeInTheDocument();
        const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
        expect(headings.map((h) => h.replace(/\d+$/, ""))).toEqual(["About", "Introcages", "Monkeys", "Map", "Photos", "Maintenance"]);
        // No photo at the top: its own photos have their own part
        expect(screen.getByText("No photos yet.")).toBeInTheDocument();
        // (nothing written, and not an editor: no description or features)
        expect(screen.queryByText("No description yet.")).toBeNull();
        expect(screen.queryByText("Features")).toBeNull();
        // The monkeys: open to start with, and fold away
        const toggle = document.querySelector('.Enclosures-toggle[aria-controls="Enclosures-monkeys"]');
        expect(toggle).toHaveAttribute("aria-expanded", "true");
        // One list: the troop, then Aroha (in H&B C1) last
        const list = screen.getByRole("heading", { name: /^Monkeys/ }).parentElement;
        const rows = within(list).getAllByRole("button").slice(1); // (after the heading's own button)
        expect(rows).toHaveLength(hbTroop.length + 1);
        expect(rows.at(-1)).toHaveAccessibleName(/^Aroha, .*in Holt & Barrington C1/);
        await user.click(toggle);
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("button", { name: /^Aroha,/ })).toBeNull();
    });

    test("an introcage: its enclosure (link back), residents, no established date", async () => {
        const { user } = showPage(`enclosure/${HB_C1.id}`);
        expect(screen.getByRole("heading", { level: 1, name: "Holt & Barrington C1" })).toBeInTheDocument();
        expect(screen.getByText(/Introcage at/)).toHaveTextContent("Introcage at Holt & Barrington");
        expect(screen.getAllByRole("link", { name: "Holt & Barrington" })[0]).toHaveAttribute("href", enclosureHash(HB));
        expect(screen.queryByText(/Established/)).toBeNull();
        // No number boxes: how many is the first detail
        expect(document.querySelector(".Enclosures-stats")).toBeNull();
        const first = document.querySelector(".Enclosures-details > div");
        expect(first).toHaveTextContent("No. of Monkeys1");
        expect(screen.getByText("Section").closest("div")).toHaveTextContent("Bottom Section");
        // Nothing written about it (and not an editor): no description; no
        // rankings or average age
        expect(document.querySelector(".Enclosures-description")).toBeNull();
        expect(screen.queryByText("Average age")).toBeNull();
        expect(screen.getByRole("button", { name: /^Aroha,/ })).toBeInTheDocument();
    });

    test("an empty introcage says so", async () => {
        showPage(`enclosure/${byName("Robert B1").id}`);
        expect(screen.getByText("Nobody's in here at the moment.")).toBeInTheDocument();
    });

    test("tapping a monkey opens its pop-up, showing where it lives", async () => {
        const { user } = showPage(`enclosure/${HB_C1.id}`);
        await user.click(screen.getByRole("button", { name: /^Aroha,/ }));
        const popUp = screen.getByRole("dialog", { name: "Aroha" });
        expect(popUp).toHaveTextContent("Holt & Barrington C1");
        expect(popUp).not.toHaveTextContent("troop");
    });

    test("the row of icons: About (the top), Introcages, Monkeys, Map, Photos, Maintenance; opening a folded list", async () => {
        const { user } = showPage(`enclosure/${HB.id}`);
        const jumps = within(screen.getByRole("navigation", { name: "On this page" }));
        const labels = jumps.getAllByRole("button").map((b) => b.textContent);
        expect(labels).toEqual(["About", "Introcages", "Monkeys", "Map", "Photos", "Maintenance"]);
        // (each one's name is its tooltip too: phones show the icons only)
        expect(jumps.getAllByRole("button").map((b) => b.title)).toEqual(labels);
        const toggle = document.querySelector('.Enclosures-toggle[aria-controls="Enclosures-monkeys"]');
        await user.click(toggle);
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        await user.click(jumps.getByRole("button", { name: /^Monkeys/ }));
        await waitFor(() => expect(scrolled).toHaveBeenCalled());
        expect(scrolled.mock.contexts[0]).toHaveAttribute("id", "Enclosures-jump-monkeys");
        expect(document.querySelector('.Enclosures-toggle[aria-controls="Enclosures-monkeys"]')).toHaveAttribute("aria-expanded", "true");
        delete Element.prototype.scrollIntoView;
        // About: back to the top of the page
        const toTop = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
        await user.click(jumps.getByRole("button", { name: "About" }));
        await waitFor(() => expect(toTop).toHaveBeenCalledWith(expect.objectContaining({ top: 0 })));
        toTop.mockRestore();
    });

    test("an introcage: icons About, Monkeys, Map, Photos, Maintenance; Maintenance at the bottom", () => {
        showPage(`enclosure/${HB_C1.id}`);
        const jumps = within(screen.getByRole("navigation", { name: "On this page" }));
        expect(jumps.getAllByRole("button").map((b) => b.textContent)).toEqual(["About", "Monkeys", "Map", "Photos", "Maintenance"]);
        const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
        expect(headings.slice(-4)).toEqual(["Monkeys1", "Map", "Photos", "Maintenance"]);
    });

    test("an enclosure that's gone: a message and a way back", () => {
        showPage("enclosure/99999");
        expect(screen.getByText(/couldn't be found/)).toBeInTheDocument();
    });
});

describe("stepping through the records (previous / next, swipe)", () => {
    const troopOrder = bySection(enclosuresArr, SECTION_NAMES).flatMap((g) => g.enclosures);
    // (a one-area care unit's area left out: it's shown as the unit)
    const introcageOrder = troopOrder.flatMap((e) => (soleArea(e, enclosuresArr) ? [] : introcagesOf(e, enclosuresArr)));

    test("introcages go through every introcage and area, enclosure by enclosure, round from last to first", () => {
        const hb = introcagesOf(HB, enclosuresArr).map((e) => e.name);
        expect(hb).toEqual(["H&B A", "H&B B", "H&B C1", "H&B C2"]);
        const steps = stepsFrom(HB_C1, enclosuresArr, SECTION_NAMES);
        expect(steps.prev.name).toBe("H&B B");
        expect(steps.next.name).toBe("H&B C2");
        expect(steps.total).toBe(78);
        expect(introcageOrder.map((e) => e.name)).toContain("Dreamland");
        expect(introcageOrder.map((e) => e.name)).not.toContain("Quarantine");
        // The last of H&B's: on to the next enclosure's first
        const fromC2 = stepsFrom(byName("H&B C2"), enclosuresArr, SECTION_NAMES);
        expect(fromC2.next).toBe(introcageOrder[introcageOrder.indexOf(byName("H&B C2")) + 1]);
        expect(stepsFrom(introcageOrder.at(-1), enclosuresArr, SECTION_NAMES).next).toBe(introcageOrder[0]);
        expect(stepsFrom(introcageOrder[0], enclosuresArr, SECTION_NAMES).prev).toBe(introcageOrder.at(-1));
    });

    test("enclosures go through the enclosures", () => {
        const steps = stepsFrom(troopOrder[0], enclosuresArr, SECTION_NAMES);
        expect(steps).toMatchObject({ number: 1, total: 19, next: troopOrder[1], prev: troopOrder.at(-1) });
    });

    afterEach(() => window.history.replaceState(null, "", window.location.pathname));

    test("arrows either side of \"N of 78\" go to the previous / next introcage", async () => {
        const { user } = showPage(`enclosure/${HB_C1.id}`);
        const steps = screen.getByRole("navigation", { name: "Other introcages" });
        expect(steps).toHaveTextContent(`${introcageOrder.indexOf(HB_C1) + 1} of 78`);
        await user.click(within(steps).getByRole("link", { name: "Next introcage: Holt & Barrington C2" }));
        expect(window.location.hash).toBe(enclosureHash(byName("H&B C2")));
        await user.click(within(steps).getByRole("link", { name: "Previous introcage: Holt & Barrington B" }));
        expect(window.location.hash).toBe(enclosureHash(byName("H&B B")));
    });

    test("on an enclosure, they go to the previous / next enclosure", () => {
        showPage(`enclosure/${HB.id}`);
        const i = troopOrder.indexOf(HB);
        const steps = screen.getByRole("navigation", { name: "Other enclosures" });
        expect(within(steps).getByRole("link", { name: `Next enclosure: ${troopOrder[i + 1].name}` })).toHaveAttribute(
            "href",
            enclosureHash(troopOrder[i + 1])
        );
    });

    // A finger moving sideways (dx) over the page, starting on an element
    function swipe(element, dx, pointerType = "touch") {
        const at = (x) => ({ pointerId: 1, isPrimary: true, pointerType, clientX: x, clientY: 300 });
        fireEvent.pointerDown(element, at(200));
        fireEvent.pointerMove(element, at(200 + dx / 2));
        fireEvent.pointerMove(element, at(200 + dx));
        fireEvent.pointerUp(element, at(200 + dx));
    }

    test("phones: swipe left anywhere for the next one, right for the previous (not with a mouse)", () => {
        showPage(`enclosure/${HB_C1.id}`);
        const title = screen.getByRole("heading", { level: 1, name: "Holt & Barrington C1" });
        swipe(title, -120);
        expect(window.location.hash).toBe(enclosureHash(byName("H&B C2")));
        swipe(title, 120);
        expect(window.location.hash).toBe(enclosureHash(byName("H&B B")));
        window.history.replaceState(null, "", window.location.pathname);
        swipe(title, -120, "mouse");
        expect(window.location.hash).toBe("");
    });
});

describe("introcage monkeys on the main page", () => {
    const setup = () => {
        const user = userEvent.setup();
        const utils = render(<ShowPage monkeys={MONKEYS} />);
        return { user, ...utils };
    };

    test("their card shows the introcage", async () => {
        const { user } = setup();
        await user.type(screen.getByPlaceholderText("Name or chip number"), "Aroha");
        // Short on the card (where space is tight); in full for screen readers
        expect(screen.getByRole("button", { name: /^Aroha, .*in Holt & Barrington C1/ })).toHaveTextContent("H&B C1");
    });

    // The pop-up's blue troop / introcage pill: a link to that page
    const placePill = () => within(screen.getByRole("list", { name: "Details" })).getAllByRole("listitem")[0];
    async function openMonkey(user, name) {
        await user.type(screen.getByPlaceholderText("Name or chip number"), name);
        await user.click(screen.getAllByRole("button", { name: new RegExp(`^${name},`) })[0]);
    }

    test("their pop-up's introcage pill links to the introcage's page", async () => {
        const { user } = setup();
        await openMonkey(user, "Aroha");
        expect(within(placePill()).getByRole("link", { name: "Holt & Barrington C1" })).toHaveAttribute("href", enclosureHash(HB_C1));
    });

    test("a troop monkey's troop pill links to its enclosure's page", async () => {
        const { user } = setup();
        const someone = hbTroop.find((m) => MONKEYS.filter((x) => x.name === m.name).length === 1);
        await openMonkey(user, someone.name);
        expect(within(placePill()).getByRole("link", { name: "Holt & Barrington Troop" })).toHaveAttribute("href", enclosureHash(HB));
    });

    test("the Bandits have no enclosure, so no link", () => {
        expect(placeHash({ troop: "Bandits", introcage: null }, enclosuresArr)).toBeNull();
    });

    test("choosing their enclosure's troop includes them (until Introcage is turned off)", async () => {
        const { user, container } = setup();
        await user.selectOptions(container.querySelector("#troops"), "H&B");
        expect(screen.getByRole("button", { name: /^Aroha,/ })).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: /^Filters/ }));
        await user.click(within(screen.getByRole("group", { name: "Living in" })).getByRole("button", { name: "Introcage" }));
        expect(screen.queryByRole("button", { name: /^Aroha,/ })).toBeNull();
    });
});

describe("the sanctuary map", () => {
    test("each enclosure's shape in the map file, and its section's colour", async () => {
        const { mapLabel, SECTION_COLOURS } = await import("./SanctuaryMap");
        expect(mapLabel("Robert")).toBe("Robert troop");
        expect(mapLabel("D&D")).toBe("Dino & Daniel troop");
        expect(Object.keys(SECTION_COLOURS)).toEqual(["Top", "Middle", "Bottom", "Sickbay", "Care Units"]);
        // Every enclosure has a shape by that name in the map (not Baby
        // Care: no shape of its own, just its areas, in the next test)
        const fs = await import("node:fs");
        const svg = fs.readFileSync("public/VMF_Sanctuary_Map.svg", "utf8").replace(/&amp;/g, "&");
        const areasOnly = ["Baby Care"];
        for (const e of enclosuresArr.filter((x) => isEnclosure(x) && !areasOnly.includes(x.name))) {
            expect(svg, e.name).toContain(`inkscape:label="${mapLabel(e.name)}"`);
        }
    });

    test("each introcage has its gate box(es) (or its own shape) in the map, named after it", async () => {
        const fs = await import("node:fs");
        const svg = fs.readFileSync("public/VMF_Sanctuary_Map.svg", "utf8").replace(/&amp;/g, "&");
        // (and the block's: its two halves; and Baby Care's areas, the only
        // care unit with more than one)
        const troopIds = new Set(
            enclosuresArr.filter((x) => hasTroop(x) || x.type === "block" || x.name === "Baby Care").map((x) => x.id)
        );
        for (const e of enclosuresArr.filter((x) => troopIds.has(x.parentId))) {
            expect(svg, e.name).toContain(`inkscape:label="${e.name}"`);
        }
    });

    test("in the map file each introcage is a shape that's shown (not only an old, hidden gate box); each airlock is an introcage's", async () => {
        const fs = await import("node:fs");
        const doc = new DOMParser().parseFromString(fs.readFileSync("public/VMF_Sanctuary_Map.svg", "utf8"), "image/svg+xml");
        const label = (el) => el.getAttribute("inkscape:label");
        const hidden = (el) => Boolean(el.closest('[style*="display:none"]'));
        const shown = new Set(
            [...doc.querySelectorAll("*")].filter((el) => !el.closest("text") && !hidden(el)).map(label).filter(Boolean)
        );
        const troopIds = new Set(
            enclosuresArr.filter((x) => hasTroop(x) || x.type === "block" || x.name === "Baby Care").map((x) => x.id)
        );
        for (const e of enclosuresArr.filter((x) => troopIds.has(x.parentId))) expect(shown.has(e.name), e.name).toBe(true);
        // (introcages and areas: e.g. Disneyland's)
        const introcages = new Set(enclosuresArr.filter((x) => isInside(x)).map((x) => x.name));
        const airlocks = [...shown].filter((name) => name.endsWith(" airlock"));
        expect(airlocks.length).toBeGreaterThan(50);
        for (const name of airlocks) expect(introcages.has(name.slice(0, -" airlock".length)), name).toBe(true);
    });

    test("a record shows the map card", () => {
        showPage(`enclosure/${HB.id}`);
        expect(screen.getByRole("heading", { name: "Map" })).toBeInTheDocument();
    });
});

describe("the map's small icons", () => {
    test("five kinds can be shown in the pop-up, each found in the map file", async () => {
        const { MAP_ICONS } = await import("./SanctuaryMap");
        expect(MAP_ICONS.map((i) => i.label)).toEqual(["Water Taps", "Misters", "Fence Switches", "Toilets & Showers", "Fire Pits"]);
        const fs = await import("node:fs");
        const svg = fs.readFileSync("public/VMF_Sanctuary_Map.svg", "utf8").replace(/&amp;/g, "&");
        for (const name of ["Water taps", "Misters", "Electric fence switches", "Toilets & showers", "Rocks & fire pits"]) {
            expect(svg, name).toContain(`inkscape:label="${name}"`);
        }
    });
});

describe("sorting the Enclosures list", () => {
    const cardNames = () =>
        screen.getAllByRole("article").map((a) => a.querySelector(".EnclosureCard-name").textContent.replace(/ /g, " "));
    // Sizes for three of them (the rest not recorded)
    const SIZED = enclosuresArr.map((e) =>
        ({ Robert: { ...e, size: 600 }, Goliath: { ...e, size: 1200 }, James: { ...e, size: 80 } })[e.name] ?? e
    );
    function setup() {
        const user = userEvent.setup();
        render(<ShowPage route="enclosures" monkeys={MONKEYS} enclosures={SIZED} sections={SECTION_NAMES} />);
        return { user };
    }
    async function chooseSort(user, name) {
        await user.click(screen.getByRole("button", { name: /^Sort:/ }));
        await user.click(screen.getByRole("menuitem", { name }));
    }

    test("the Sort menu: Name, Section, Monkeys and Size", async () => {
        const { user } = setup();
        await user.click(screen.getByRole("button", { name: "Sort: Section, Top first" }));
        expect(screen.getAllByRole("menuitem").map((i) => i.getAttribute("aria-label"))).toEqual([
            "Name",
            "Section, Sickbay first",
            "Monkeys",
            "Size",
        ]);
    });

    test("Name: A–Z, then Z–A", async () => {
        const { user } = setup();
        // (by the names shown)
        const sorted = enclosuresArr.filter(isEnclosure).map((e) => fullName(e.name)).sort((a, b) => a.localeCompare(b));
        await chooseSort(user, "Name");
        expect(cardNames()).toEqual(sorted);
        await chooseSort(user, "Name, Z–A");
        expect(cardNames()).toEqual([...sorted].reverse());
    });

    test("Section the other way: Sickbay first, each section's enclosures in their usual order, the care units still last", async () => {
        const { user } = setup();
        await chooseSort(user, "Section, Sickbay first");
        expect(cardNames().slice(0, 2)).toEqual(["Global", "James"]);
        expect(cardNames().slice(-8)).toEqual(["Goliath", "Gismo", "Dino & Daniel", "Royal", "Bachelor Block", "Baby Care", "Quarantine", "Sickbay"]);
    });

    test("Size: largest first (with each size on its card), unrecorded last; then smallest first", async () => {
        const { user } = setup();
        await chooseSort(user, "Size");
        expect(cardNames().slice(0, 3)).toEqual(["Goliath", "Robert", "James"]);
        expect(screen.getAllByRole("article")[0]).toHaveTextContent("1,200 m²");
        await chooseSort(user, "Size, Smallest first");
        expect(cardNames().slice(0, 3)).toEqual(["James", "Robert", "Goliath"]);
        expect(cardNames()).toHaveLength(19);
    });

    test("Monkeys: most troop monkeys first, then fewest", async () => {
        const { user } = setup();
        const count = (name) => MONKEYS.filter((m) => fullName(m.troop) === name).length;
        await chooseSort(user, "Monkeys");
        const most = cardNames().map(count);
        expect(most).toEqual([...most].sort((a, b) => b - a));
        await chooseSort(user, "Monkeys, Fewest first");
        const fewest = cardNames().map(count);
        expect(fewest).toEqual([...fewest].sort((a, b) => a - b));
    });

    test("ties keep section order", () => {
        const [a, b, c] = enclosuresArr.filter((e) => e.type === "troop");
        const sized = [{ ...a, size: 100 }, { ...b, size: 100 }, { ...c, size: 200 }];
        expect(sortEnclosures(sized, { key: "size", ascending: true }, []).map((e) => e.name)).toEqual([c.name, a.name, b.name]);
    });
});

describe("enclosures without a troop: Bachelor Block (a block) and the care units", () => {
    const BABY_CARE = byName("Baby Care");
    const QUARANTINE = enclosuresArr.find((e) => e.type === "care_unit" && e.name === "Quarantine");
    const DREAMLAND = byName("Dreamland");
    const BACHELOR = byName("Bachelor Block");
    const BACHELOR_A = byName("Bachelor Block A");
    // Two monkeys in Dreamland
    const IN_DREAMLAND = [
        { ...monkeysArr[0], troop: null, introcage: "Dreamland", enclosure: "Baby Care", year: 2020 },
        { ...monkeysArr[1], troop: null, introcage: "Dreamland", enclosure: "Baby Care", year: 2024 },
    ];
    const WITH_BABIES = [...MONKEYS.filter((m) => !IN_DREAMLAND.some((q) => q.name === m.name)), ...IN_DREAMLAND];
    function showWith(route, monkeys = WITH_BABIES) {
        const user = userEvent.setup();
        render(<ShowPage route={route} monkeys={monkeys} enclosures={enclosuresArr} sections={SECTION_NAMES} />);
        return { user };
    }

    test("what's inside them: Bachelor Block A and B; Dreamland, Neverland, Disneyland; Quarantine and Sickbay one area each", () => {
        expect(introcagesOf(BACHELOR, enclosuresArr).map((e) => [e.name, e.type])).toEqual([
            ["Bachelor Block A", "introcage"],
            ["Bachelor Block B", "introcage"],
        ]);
        expect(introcagesOf(BABY_CARE, enclosuresArr).map((e) => e.name)).toEqual(["Dreamland", "Neverland", "Disneyland"]);
        expect(introcagesOf(QUARANTINE, enclosuresArr).map((e) => [e.name, e.type])).toEqual([["Quarantine", "area"]]);
        // A one-area care unit: its area has its name, and is shown as the unit
        expect(soleArea(QUARANTINE, enclosuresArr)?.name).toBe("Quarantine");
        expect(soleArea(byName("Sickbay"), enclosuresArr)?.name).toBe("Sickbay");
        expect(soleArea(BABY_CARE, enclosuresArr)).toBeNull();
    });

    test("a care unit's card counts the monkeys in its areas; a one-area one doesn't say \"1 area\"", () => {
        const inQuarantine = { ...monkeysArr[2], troop: null, introcage: "Quarantine", enclosure: "Quarantine" };
        showWith("enclosures", [...WITH_BABIES, inQuarantine]);
        const card = (name) => screen.getAllByRole("article").find((a) => a.querySelector(".EnclosureCard-name").textContent === name);
        expect(card("Baby Care")).toHaveTextContent(/2 monkeys · 3 areas/i);
        expect(card("Quarantine")).toHaveTextContent(/^Quarantine1 monkey$/);
        expect(card("Bachelor Block")).toHaveTextContent(/0 monkeys · 2 introcages/i);
    });

    // A care unit's details, in order, as "label value"
    const details = () => [...document.querySelectorAll(".Enclosures-details > div")].map((d) => `${d.querySelector("dt").textContent} ${d.querySelector("dd").textContent}`);

    test("a care unit's page: no tiles; Monkeys, Areas, Type, Section, Established in its details; no average age, rankings or Size", () => {
        showWith(`enclosure/${BABY_CARE.id}`);
        expect(screen.getByRole("heading", { level: 1, name: "Baby Care" })).toBeInTheDocument();
        expect(document.querySelector(".Enclosures-stats")).toBeNull();
        expect(details()).toEqual(["Monkeys 2", "Areas 3", "Type Care Unit", "Section Care Units", `Established ${establishedText(BABY_CARE.established) ?? "Not recorded"}`]);
        expect(screen.queryByText("Average age")).toBeNull();
        expect(screen.queryByText(/Largest/)).toBeNull();
        expect(screen.queryByText("Size")).toBeNull();
        // Areas, not Introcages (the icon and the folding list)
        expect(screen.getAllByRole("button", { name: /^Areas/ })).toHaveLength(2);
        expect(screen.queryByText("Introcages")).toBeNull();
        // Phones: five, so Type has a row of its own; the rest in pairs
        const rows = [...document.querySelectorAll(".Enclosures-details > div")].map((d) => d.className);
        expect(rows).toEqual(["", "is-right", "is-wide", "", "is-right"]);
    });

    test("an enclosure's Type in its details: Troop Enclosure, Block Enclosure, Care Unit", () => {
        const type = () => screen.getByText("Type").closest("div");
        showWith(`enclosure/${BABY_CARE.id}`);
        expect(type()).toHaveTextContent("Care Unit");
        // (the row of icons does the jumping: no buttons on the numbers)
        expect(screen.queryByRole("button", { name: /go to the Monkeys list/ })).toBeNull();
        cleanup();
        showWith(`enclosure/${BACHELOR.id}`);
        expect(type()).toHaveTextContent("Block Enclosure");
    });

    test("Quarantine's and Sickbay's cages, in their details", () => {
        const unit = (name) => enclosuresArr.find((e) => e.type === "care_unit" && e.name === name);
        const one = { ...monkeysArr[0], troop: null, introcage: "Quarantine", enclosure: "Quarantine" };
        showWith(`enclosure/${unit("Quarantine").id}`, [one]);
        expect(details().slice(0, 3)).toEqual(["Monkeys 1", "Quarantine Cages 6", "Type Care Unit"]);
        cleanup();
        showWith(`enclosure/${unit("Sickbay").id}`, []);
        expect(details().slice(0, 2)).toEqual(["Monkeys 0", "Patient Cages 10"]);
    });

    test("Bachelor Block's page: a Block box, and Introcages", () => {
        showWith(`enclosure/${BACHELOR.id}`);
        const stats = document.querySelector(".Enclosures-stats");
        expect(stats).not.toHaveTextContent("Block");
        expect(stats).toHaveTextContent("Introcages2");
        // (its monkeys are long-term: their average age stays)
        expect(stats).toHaveTextContent("Average age");
        expect(screen.getByText("Top Section")).toBeInTheDocument();
    });

    test("an area's page: no Troop Door, Plate Slot or Sleeping Perches; a block's introcage's: no Troop Door", () => {
        showWith(`enclosure/${DREAMLAND.id}`);
        expect(screen.getByRole("heading", { level: 1, name: "Dreamland" })).toBeInTheDocument();
        expect(screen.getByText(/^Area at/)).toBeInTheDocument();
        expect(screen.queryByText("Troop Door")).toBeNull();
        expect(screen.queryByText("Plate Slot")).toBeNull();
        expect(screen.queryByText("Sleeping Perches")).toBeNull();
        cleanup();
        showWith(`enclosure/${BACHELOR_A.id}`);
        expect(screen.getByText(/^Introcage at/)).toBeInTheDocument();
        expect(screen.queryByText("Troop Door")).toBeNull();
    });

    test("not counted in the troop enclosures' rankings", () => {
        const sized = enclosuresArr.map((e) => (e.name === "Bachelor Block" ? { ...e, size: 99999 } : e.name === "Goliath" ? { ...e, size: 5000 } : e));
        expect(sizeRank(sized.find((e) => e.name === "Goliath"), sized)).toBe(1);
    });

    test("filtering by section: Care Units is one filter for all three; the other sections leave them out", () => {
        for (const unit of ["Baby Care", "Quarantine", "Sickbay"]) {
            expect(inSection(unit, ["careUnits"])).toBe(true);
            expect(inSection(unit, ["sickbay"])).toBe(false);
        }
        expect(SECTIONS.map((s) => s.label)).toEqual(["Top", "Middle", "Bottom", "Sickbay", "Care Units", "Bandits"]);
        expect(inSection("Bachelor Block", ["top"])).toBe(true);
    });

    test("a monkey in Sickbay (one area): the unit's page, with no Areas list", () => {
        const unit = enclosuresArr.find((e) => e.type === "care_unit" && e.name === "Sickbay");
        const area = enclosuresArr.find((e) => e.type === "area" && e.name === "Sickbay");
        const inUnit = { ...monkeysArr[0], troop: null, introcage: "Sickbay", enclosure: "Sickbay" };
        expect(placeHash(inUnit, enclosuresArr)).toBe(enclosureHash(unit));
        // (the area's own link, from before: the unit's page too)
        render(<ShowPage route={`enclosure/${area.id}`} monkeys={[inUnit]} enclosures={enclosuresArr} sections={SECTION_NAMES} />);
        expect(screen.getByRole("heading", { level: 1, name: "Sickbay" })).toBeInTheDocument();
        expect(screen.getByText("Type").closest("div")).toHaveTextContent("Care Unit");
        expect(screen.queryByRole("button", { name: /^Areas/ })).toBeNull();
        expect(screen.queryByText("Areas")).toBeNull();
        // No Size: not applicable to a care unit
        expect(screen.queryByText("Size")).toBeNull();
    });

    test("a new arrival's choices: the care units only", () => {
        const homeOf = (troop) => troop;
        const choices = placeChoices(["Goliath", "H&B"], enclosuresArr, homeOf, true, true);
        expect(choices.map((c) => c.enclosure)).toEqual(["Baby Care", "Quarantine", "Sickbay"]);
        expect(choices.every((c) => c.noTroop && c.troop === null)).toBe(true);
        // Otherwise: the troops, then the block, then the care units
        const all = placeChoices(["Goliath", "H&B"], enclosuresArr, homeOf, true);
        expect(all.map((c) => c.enclosure)).toEqual(["Goliath", "H&B", "Bachelor Block", "Baby Care", "Quarantine", "Sickbay"]);
    });
});

describe("an enclosure picture: a collage of up to four photos", () => {
    const monkey = (url) => ({ img: [url] });
    const cage = (url) => ({ photos: url ? [url] : [] });

    test("the enclosure photo first, then its monkeys, then its introcages", () => {
        const enclosure = { photos: ["e1.jpg", "e2.jpg"] };
        expect(picturePhotos(enclosure, [cage("c1.jpg")], [monkey("m1.jpg"), monkey("m2.jpg")])).toEqual([
            "e1.jpg",
            "m1.jpg",
            "m2.jpg",
            "c1.jpg",
        ]);
    });

    test("no more than four; no enclosure photo: monkeys first", () => {
        const monkeys = ["m1", "m2", "m3", "m4", "m5"].map(monkey);
        expect(picturePhotos({ photos: [] }, [cage("c1")], monkeys)).toEqual(["m1", "m2", "m3", "m4"]);
    });

    test("introcage photos fill in when there are few monkey photos; blank photos left out", () => {
        const blank = "https://i.ibb.co/2YvYtBJ/blank-image-min.jpg";
        expect(picturePhotos({ photos: [] }, [cage("c1"), cage(null), cage("c2")], [monkey(blank), monkey("m1")])).toEqual([
            "m1",
            "c1",
            "c2",
        ]);
        expect(picturePhotos({ photos: [] }, [], [])).toEqual([]);
    });
});
