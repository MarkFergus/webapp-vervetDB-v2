// A monkey's Timeline (timelineRules.js)
import { lastDeworming, noDeworming, timelineMonths, weightChange, weightText } from "./timelineRules";

const DAISY = { id: 7, name: "Daisy", troop: "Koko", introcage: "Koko A", enclosure: "Koko", arrivalDate: "2024-03-15", arrivalReason: "orphaned" };
const entriesOf = (months) => months.flatMap((m) => m.entries);

test("weights: grams up to 1 kg, then kg to 2 decimals", () => {
    expect(weightText(410)).toBe("410 g");
    expect(weightText(999)).toBe("999 g");
    expect(weightText(1000)).toBe("1.00 kg");
    expect(weightText(4255)).toBe("4.255 kg");
    expect(weightText(2140)).toBe("2.14 kg");
    expect(weightChange(85)).toBe("+85 g");
    expect(weightChange(-1200)).toBe("−1.20 kg");
    expect(weightChange(0)).toBe("±0 g");
});

describe("the story", () => {
    test("Observation: under Medical and Seen; Behaviour: under Seen", () => {
        const entries = entriesOf(
            timelineMonths(DAISY, {
                records: [
                    { id: 1, section: "medical", category: "observation", date: "2026-03-02", details: "Eating ok" },
                    { id: 2, section: "rehabilitation", category: "behaviour", date: "2026-03-01", details: "Calm" },
                ],
            })
        );
        expect(entries.find((e) => e.text === "Eating ok")).toMatchObject({ label: "Observation", filters: ["medical", "seen"] });
        expect(entries.find((e) => e.text === "Calm")).toMatchObject({ kind: "behaviour", label: "Behaviour", filters: ["seen"] });
    });

    test("a Microchip record: its number, then the note, under Medical", () => {
        const [plain, noted] = entriesOf(
            timelineMonths(DAISY, {
                records: [
                    { id: 1, section: "medical", category: "microchip", date: "2026-03-02", details: "Microchipped 12345" },
                    { id: 2, section: "medical", category: "microchip", date: "2026-03-01", details: "Microchipped 678: Old chip not reading" },
                ],
            })
        );
        expect(plain).toMatchObject({ kind: "microchip", label: "Microchip", text: "Microchipped 12345", note: null, filters: ["medical"] });
        expect(noted).toMatchObject({ text: "Microchipped 678", note: "Old chip not reading" });
    });

    test("newest first, by month, with moves worded by place", () => {
        const months = timelineMonths(DAISY, {
            records: [
                { id: 1, section: "rehabilitation", date: "2026-10-12", category: "movement", details: "Moved from Dreamland to Koko A: Visiting", loggedByName: "Jo" },
                { id: 2, section: "rehabilitation", date: "2026-11-03", category: "movement", details: "Home changed from Dreamland to Koko A" },
            ],
        });
        expect(months.map((m) => m.title)).toEqual(["November 2026", "October 2026", "March 2024"]);
        const [home, moved] = entriesOf(months);
        expect(home).toMatchObject({ label: "Home Changed", text: "Dreamland to Koko A", filters: ["moves", "milestones"] });
        expect(moved).toMatchObject({ label: "Moved", text: "Dreamland to Koko A", note: "Visiting", by: "Jo" });
    });

    test("an injury keeps its updates, newest first, and says if it's healed", () => {
        const [current, healed] = entriesOf(
            timelineMonths({ ...DAISY, arrivalDate: null }, {
                injuries: [
                    { id: 1, date: "2026-10-17", description: "Cut", healedOn: null, updates: [{ id: 1, date: "2026-10-18", details: "Swollen" }, { id: 2, date: "2026-10-20", details: "Better" }] },
                    { id: 2, date: "2026-10-01", description: "Bite", healedOn: "2026-10-09", updates: [] },
                ],
            })
        );
        expect(current.label).toBe("Injury · Current");
        expect(current.updates.map((u) => u.text)).toEqual(["Better", "Swollen"]);
        expect(healed.label).toMatch(/^Injury · Healed Fri 9 Oct/);
    });

    test("weights: the first with their arrival, then one a month: its last, with the change", () => {
        const entries = entriesOf(
            timelineMonths(DAISY, {
                weights: [
                    { date: "2024-03-15", value: 410 },
                    { date: "2026-10-05", value: 1950 },
                    { date: "2026-10-26", value: 2055 },
                    { date: "2026-11-02", value: 2140 },
                ],
            })
        );
        expect(entries.filter((e) => e.kind === "weight").map((e) => e.text)).toEqual(["2.14 kg (+85 g)", "2.055 kg (+1.645 kg)"]);
        expect(entries.find((e) => e.kind === "arrival")).toMatchObject({ text: "Orphaned", note: "Arrival Weight: 410 g" });
    });

    test("no arrival date: the first weight is an ordinary one", () => {
        const entries = entriesOf(timelineMonths({ ...DAISY, arrivalDate: null }, { weights: [{ date: "2026-10-05", value: 900 }] }));
        expect(entries.map((e) => e.text)).toEqual(["900 g"]);
    });

    test("integrations: started and finished are Milestones", () => {
        const entries = entriesOf(
            timelineMonths({ ...DAISY, arrivalDate: null }, {
                integrations: [{ id: 1, kind: "foster_mum", startedOn: "2026-10-28", status: "completed", statusOn: "2026-11-02" }],
            })
        );
        expect(entries.map((e) => e.text)).toEqual(["Completed foster-mum integration", "Started foster-mum integration"]);
        const [placed] = entriesOf(
            timelineMonths({ ...DAISY, arrivalDate: null }, {
                integrations: [{ id: 2, kind: "foster_mum", startedOn: "2026-10-28", status: "active", place: "Koko A" }],
            })
        );
        expect(placed.text).toBe("Started foster-mum integration at Koko A");
        expect(entries.every((e) => e.filters.includes("milestones"))).toBe(true);
    });

    test("Integration records (integration-records.sql): Milestones, in place of the ones built from the integrations", () => {
        const entries = entriesOf(
            timelineMonths({ ...DAISY, arrivalDate: null }, {
                records: [
                    { id: 1, section: "rehabilitation", category: "integration", date: "2026-10-28", details: "Foster-Mum integration started at Koko A" },
                    { id: 2, section: "rehabilitation", category: "integration", date: "2026-11-02", details: "Integration placed on hold: Mum unwell" },
                ],
                integrations: [{ id: 1, kind: "foster_mum", startedOn: "2026-10-28", status: "on_hold", statusOn: "2026-11-02" }],
            })
        );
        expect(entries.map((e) => [e.label, e.text])).toEqual([
            ["Integration", "Integration placed on hold: Mum unwell"],
            ["Integration", "Foster-Mum integration started at Koko A"],
        ]);
        expect(entries.every((e) => e.filters.includes("milestones"))).toBe(true);
    });

    test("sightings (sessions, Mark As Seen) aren't in the story: the Full Profile's Last Seen has them", () => {
        const session = (date, seen) => ({ date, sightings: [{ monkeyId: 7, seen }] });
        const entries = entriesOf(
            timelineMonths({ ...DAISY, arrivalDate: null }, {
                sessions: [session("2026-10-05", true), session("2026-10-29", true)],
                spots: [{ monkeyId: 7, date: "2026-10-20" }],
            })
        );
        expect(entries).toEqual([]);
    });
});

test("photos: by upload day, left off for the bulk move and for the placeholder", () => {
    const at = (day) => `https://x/daisy-${Date.parse(`${day}T10:00:00Z`)}.webp`;
    const photos = [at("2026-10-02"), at("2026-10-23"), at("2026-10-23"), at("2026-11-05"), "https://i/blank-image-min.jpg"];
    const entries = entriesOf(timelineMonths({ ...DAISY, arrivalDate: null, img: photos }, {}));
    expect(entries.map((e) => [e.date, e.photos.length])).toEqual([["2026-11-05", 1], ["2026-10-23", 2]]);
    expect(entries[0].filters).toContain("milestones");
});

describe("where they were taken on arrival", () => {
    const enclosures = [{ id: 1, name: "Baby Care", type: "care_unit", parentId: null }, { id: 2, name: "Dreamland", type: "area", parentId: 1 }, { id: 3, name: "Sickbay", type: "care_unit", parentId: null }, { id: 4, name: "Sickbay", type: "area", parentId: 3 }, { id: 5, name: "Koko", type: "troop", parentId: null }];
    const text = (monkey) => entriesOf(timelineMonths({ ...DAISY, ...monkey }, { enclosures })).find((e) => e.kind === "arrival").text;

    test("the place kept when they were added, not where they are now", () => {
        expect(text({ arrivalPlace: "Dreamland", arrivalPlaceId: 2 })).toBe("Orphaned, taken to Baby Care (Dreamland)");
        expect(text({ arrivalPlace: "Koko Troop", arrivalPlaceId: 5 })).toBe("Orphaned, taken to Koko Troop");
    });

    test("a care unit named the same as its area: once", () => {
        expect(text({ arrivalPlace: "Sickbay", arrivalPlaceId: 4 })).toBe("Orphaned, taken to Sickbay");
    });

    test("a place since removed: just its name", () => {
        expect(text({ arrivalPlace: "Dreamland", arrivalPlaceId: null })).toBe("Orphaned, taken to Dreamland");
    });

    test("says only what's known", () => {
        expect(text({})).toBe("Orphaned");
        expect(text({ arrivalReason: null, arrivalPlace: "Dreamland", arrivalPlaceId: 2 })).toBe("Taken to Baby Care (Dreamland)");
    });
});

describe("Last Deworming", () => {
    test("a dewormer we don't know: the record's own words", () => {
        expect(lastDeworming([{ category: "deworming", date: "2026-01-01", details: "Something else" }]).dewormer).toBe("Something else");
        expect(lastDeworming([])).toBeNull();
    });

    test("Last Deworming: completed courses only (Panacur: its 3 days; one dose of the others)", () => {
        const on = (date, details) => ({ category: "deworming", date, details });
        const finished = (details) => lastDeworming([on("2026-10-01", details)])?.dewormer ?? null;
        // Panacur
        expect(finished("3-Month F/U - 1/2 tsp Panacur, once a day for 3 days")).toBe("Panacur");
        expect(finished("6-Month - 1/2 tsp Panacur, once a day for 3 days (Day 2–4, missed dose on Day 1)")).toBe("Panacur");
        expect(finished("6-Month - 1/2 tsp Panacur, took one dose on Day 1 only")).toBeNull();
        expect(finished("6-Month - 1/2 tsp Panacur, took full doses on Day 1 and 2; 3/4 dose on Day 3")).toBeNull();
        expect(finished("6-Month - 1/2 tsp Panacur, took full doses on Day 1, 2 and 4")).toBeNull();
        expect(finished("Special - 1/2 tsp Panacur, one dose only. Needs 3 days next time")).toBeNull();
        expect(finished("6-Month - Accidental dose: 1/2 tsp Panacur on Day 1")).toBeNull();
        // One dose of the others
        expect(finished("6-Month F/U - 1/4 tab Albendazole, took one dose on Day 2 only")).toBe("Albendazole");
        expect(finished("6-Month - 0.3 ml Pyrantel, took full doses on Day 1 and 2")).toBe("Pyrantel");
        expect(finished("6-Month - 1/4 tab Albendazole, not taken; 1/2 dose on Day 1")).toBeNull();
        // A change of dewormer: the last one finished
        expect(finished("6-Month - 1/2 tsp Panacur on Day 1, missed Day 2, then 1/2 tab Milbeworm on Day 3")).toBe("Milbeworm");
        expect(finished("6-Month - 1/2 tab Milbeworm on Day 1, then 1/2 tsp Panacur on Day 2")).toBe("Milbeworm");
        expect(finished("6-Month - 1/2 tsp Panacur on Day 1, 2 and 3, then 1/2 tab Milbeworm on Day 4")).toBe("Milbeworm");
        expect(finished("6-Month - 1/2 tab Milbeworm on Day 1, then 1/2 tsp Panacur on Day 2, 3 and 4")).toBe("Panacur");
        // (another dewormer in the notes)
        expect(finished("Special - 1/2 tsp Panacur, once a day for 3 days. Milbeworm next time")).toBe("Panacur");

        // An unfinished one: the completed one before it
        const unfinished = on("2026-11-01", "3-Month - 1/2 tsp Panacur, took one dose on Day 1 only");
        expect(lastDeworming([unfinished, on("2026-08-01", "6-Month - 1/4 tab Albendazole, took one dose on Day 1 only")])).toEqual({
            dewormer: "Albendazole",
            date: "2026-08-01",
        });
        expect(noDeworming([unfinished])).toBe("None completed");
        expect(noDeworming([])).toBe("None on record");
    });
});
