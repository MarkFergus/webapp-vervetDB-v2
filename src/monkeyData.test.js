// Checks the real data loader (setupTests.js replaces it everywhere else)
import { supabase } from "./supabase";

const { deleteIssue, deleteVasectomy, deleteVetVisit, fetchAll, loadMonkeyData, saveWhereabouts, toAppMonkey, toDatabaseRow, BUILT_IN_DATA } = await vi.importActual("./monkeyData");

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const row = {
    id: 7,
    name: "Caryl",
    sex: "female",
    chip: "",
    birth_year: null,
    photos: ["https://i.ibb.co/q9WykWV/caryl-camelot-aug2023-min.webp"],
    bio: "",
    description: "",
    troops: { name: "Camelot" },
};

test("a database row becomes the same shape as the old monkeysArr entries", () => {
    expect(toAppMonkey(row)).toEqual({
        id: 7,
        name: "Caryl",
        sex: "female",
        chip: "",
        troop: "Camelot",
        introcage: null,
        introcageType: null,
        enclosure: "Camelot",
        year: "", // unknown birth year
        img: ["https://i.ibb.co/q9WykWV/caryl-camelot-aug2023-min.webp"],
        bio: "",
        desc: "",
    });
    expect(toAppMonkey({ ...row, birth_year: 2019 }).year).toBe(2019);
});

// The filters each query was given: [table, column, value]
const filters = [];
// A pretend database: `from(table).select(columns).order(...)` resolves to
// `results[table]`, or `results[table](columns)` if that's a function
function fakeDatabase(results) {
    vi.spyOn(supabase, "from").mockImplementation((table) => ({
        select: (columns) => ({
            order: () => {
                const answer = typeof results[table] === "function" ? results[table](columns) : results[table];
                // (can be filtered further: .in, the monkeys at the sanctuary
                // and the Wild ones; .eq)
                // (and fetched in batches: .range)
                const range = () => answer;
                const filtered = (...filter) => {
                    filters.push([table, ...filter]);
                    return { range };
                };
                return Object.assign(Promise.resolve(answer), { range, eq: filtered, in: filtered });
            },
        }),
    }));
}
const answer = (data) => Promise.resolve({ data, error: null });

// The database once enclosures.sql has run
const SECTIONS = [{ id: 1, name: "Bottom" }];
const ENCLOSURES = [
    { id: 40, name: "H&B", type: "troop", parent_id: null, section_id: 1, established: "2014-03-01",
        description: "By the river", features: "Pool", size: 600, photos: [], sort_order: 12 },
    { id: 41, name: "H&B C1", type: "introcage", parent_id: 40, section_id: null, established: null,
        description: "", features: "", size: null, photos: [], sort_order: 3 },
];
const aroha = { ...row, id: 9, name: "Aroha", troops: null, introcage_id: 41 };
const hbMonkey = { ...row, id: 8, name: "Bobo", troops: { name: "H&B" }, introcage_id: null };

test("turned down for a run-out sign-in (the app opened after a while): loads again, not \"couldn't reach\"", async () => {
    let tries = 0;
    fakeDatabase({
        troops: () => {
            tries += 1;
            return tries === 1
                ? Promise.resolve({ data: null, error: { code: "PGRST303", message: "JWT expired" } })
                : answer([{ id: 3, name: "H&B", enclosure_id: 40 }]);
        },
        monkeys: answer([hbMonkey]),
        sections: answer(SECTIONS),
        enclosures: answer(ENCLOSURES),
    });
    const data = await loadMonkeyData();
    expect(tries).toBe(2);
    expect(data.monkeys.map((m) => m.name)).toEqual(["Bobo"]);
});

test("any other problem: not tried again here", async () => {
    let tries = 0;
    fakeDatabase({
        troops: () => {
            tries += 1;
            return Promise.resolve({ data: null, error: { code: "08000", message: "Connection refused" } });
        },
        monkeys: answer([hbMonkey]),
        sections: answer(SECTIONS),
        enclosures: answer(ENCLOSURES),
    });
    await expect(loadMonkeyData()).rejects.toMatchObject({ message: "Connection refused" });
    expect(tries).toBe(1);
});

test("loads troops (All Troops first), monkeys, sections and enclosures", async () => {
    fakeDatabase({
        troops: answer([{ id: 3, name: "H&B", enclosure_id: 40 }, { id: 4, name: "Bandits", enclosure_id: null }]),
        monkeys: answer([hbMonkey, aroha]),
        sections: answer(SECTIONS),
        enclosures: answer(ENCLOSURES),
    });
    const data = await loadMonkeyData();
    expect(data.troops).toEqual(["All Troops", "H&B", "Bandits"]);
    expect(data.troopIds).toEqual({ "H&B": 3, Bandits: 4 });
    expect(data.sections).toEqual(["Bottom"]);
    // Introcages take their enclosure's section; established is month + year
    expect(data.enclosures).toEqual([
        { id: 40, name: "H&B", type: "troop", parentId: null, section: "Bottom", established: "2014-03",
            description: "By the river", features: "Pool", size: 600, photos: [], sortOrder: 12 },
        { id: 41, name: "H&B C1", type: "introcage", parentId: 40, section: "Bottom", established: null,
            description: "", features: "", size: null, photos: [], sortOrder: 3 },
    ]);
    const [bobo, inC1] = data.monkeys;
    expect(bobo).toMatchObject({ troop: "H&B", introcage: null, introcageId: null, enclosure: "H&B" });
    // Only the monkeys at the sanctuary, and the Wild ones (the Bandits):
    // admins can read the archived ones too, but they're only for the Monkey
    // Archive
    expect(filters).toContainEqual(["monkeys", "status", ["sanctuary", "wild"]]);
    // In an introcage: no troop, beside the H&B enclosure
    expect(inC1).toMatchObject({ name: "Aroha", troop: null, introcage: "H&B C1", introcageId: 41, enclosure: "H&B" });
});

test("buildings (buildings.sql): kept apart from the enclosures, for maintenance and the map", async () => {
    const office = { id: 90, name: "Office & Gift Shop", type: "building", parent_id: null, section_id: null, established: null,
        description: "", features: "", size: null, photos: [], sort_order: 1001 };
    fakeDatabase({
        troops: answer([{ id: 3, name: "H&B", enclosure_id: 40 }]),
        monkeys: answer([hbMonkey]),
        sections: answer(SECTIONS),
        enclosures: answer([...ENCLOSURES, office]),
    });
    const data = await loadMonkeyData();
    expect(data.enclosures.map((e) => e.name)).toEqual(["H&B", "H&B C1"]);
    expect(data.buildings).toEqual([expect.objectContaining({ id: 90, name: "Office & Gift Shop", type: "building" })]);
});

test("once introcage-fields.sql has run: an introcage's Troop Door, Plate Slot and Sleeping Perches", async () => {
    const extra = { troop_door: null, plate_slot: null, sleeping_perches: null };
    fakeDatabase({
        troops: answer([{ id: 3, name: "H&B", enclosure_id: 40 }]),
        monkeys: answer([hbMonkey]),
        sections: answer(SECTIONS),
        enclosures: answer([
            { ...ENCLOSURES[0], ...extra },
            { ...ENCLOSURES[1], troop_door: true, plate_slot: false, sleeping_perches: 4 },
        ]),
    });
    const [hb, c1] = (await loadMonkeyData()).enclosures;
    expect(hb).not.toHaveProperty("troopDoor"); // (troop enclosures don't have them)
    expect(c1).toMatchObject({ troopDoor: true, plateSlot: false, sleepingPerches: 4 });
});

test("before enclosures.sql has run: troops and monkeys, with the built-in enclosures", async () => {
    const missing = Promise.resolve({ data: null, error: { code: "42703", message: "column does not exist" } });
    fakeDatabase({
        troops: (columns) => (columns.includes("enclosure_id") ? missing : answer([{ id: 3, name: "Camelot" }])),
        monkeys: (columns) => (columns.includes("introcage_id") ? missing : answer([row])),
        sections: missing,
        enclosures: missing,
    });
    const data = await loadMonkeyData();
    expect(data.troops).toEqual(["All Troops", "Camelot"]);
    expect(data.enclosures).toEqual(BUILT_IN_DATA.enclosures);
    expect(data.monkeys[0]).toMatchObject({ troop: "Camelot", introcage: null, enclosure: "Camelot" });
    // Saved back without the (not yet existing) introcage column
    expect(toDatabaseRow(data.monkeys[0], { Camelot: 3 })).not.toHaveProperty("introcage_id");
});

test("saving an introcage monkey keeps it in its introcage (no troop)", () => {
    const monkey = { name: "Aroha", sex: "male", chip: "", troop: null, introcage: "H&B C1", introcageId: 41,
        year: "", img: ["https://x.com/a.jpg"], bio: "", desc: "" };
    expect(toDatabaseRow(monkey, { "H&B": 3 })).toMatchObject({ troop_id: null, introcage_id: 41 });
    const moved = { ...monkey, troop: "H&B", introcage: null, introcageId: null };
    expect(toDatabaseRow(moved, { "H&B": 3 })).toMatchObject({ troop_id: 3, introcage_id: null });
});

test("a database error is passed on, so the site can fall back", async () => {
    fakeDatabase({
        troops: answer([]),
        monkeys: Promise.resolve({ data: null, error: new Error("permission denied") }),
        sections: answer([]),
        enclosures: answer([]),
    });
    await expect(loadMonkeyData()).rejects.toThrow("permission denied");
});

test("gives up after 20 seconds if the database doesn't answer (not before)", async () => {
    vi.useFakeTimers();
    const never = new Promise(() => {});
    fakeDatabase({ troops: never, monkeys: never, sections: never, enclosures: never });
    const loading = loadMonkeyData();
    let settled = false;
    loading.catch(() => {}).finally(() => (settled = true));
    const check = expect(loading).rejects.toThrow("took too long");
    await vi.advanceTimersByTimeAsync(10000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10000);
    await check;
});

test("feeding: read and saved once the database has it, left out until then", async () => {
    const fed = { ...row, introcage_id: 41, fed_by: "sickbay", am_plates: 2, am_cut_small: true, am_fruit: false,
        am_metal_plate: true, pm_bowls: 1, pm_cut_small: true };
    const monkey = toAppMonkey(fed);
    expect(monkey.feeding).toEqual({
        fedBy: "sickbay", amPlates: 2, amCutSmall: true, amFruit: false, amMetalPlate: true, pmBowls: 1,
    });
    expect(toDatabaseRow(monkey, {})).toMatchObject({
        fed_by: "sickbay", am_plates: 2, am_cut_small: true, am_fruit: false, am_metal_plate: true, pm_bowls: 1, pm_cut_small: true,
    });
    expect(toAppMonkey(row)).not.toHaveProperty("feeding");
    expect(toDatabaseRow(toAppMonkey(row), {})).not.toHaveProperty("fed_by");
});

test("before feeding.sql: the monkeys load without feeding", async () => {
    fakeDatabase({
        troops: answer([{ id: 3, name: "H&B", enclosure_id: 40 }]),
        // (the feeding columns don't exist yet)
        monkeys: (columns) =>
            columns.includes("fed_by")
                ? Promise.resolve({ data: null, error: { code: "42703", message: "column monkeys.fed_by does not exist" } })
                : answer([hbMonkey]),
        sections: answer(SECTIONS),
        enclosures: answer(ENCLOSURES),
    });
    const data = await loadMonkeyData();
    expect(data.monkeys.map((m) => m.name)).toEqual(["Bobo"]);
    expect(data.monkeys[0]).not.toHaveProperty("feeding");
    expect(data.enclosuresLive).toBe(true);
});

// A pretend update request: records what was sent, then answers with
// answers[n] for the nth request
function fakeUpdates(answers) {
    const sent = [];
    vi.spyOn(supabase, "from").mockImplementation(() => ({
        update(r) {
            sent.push(r);
            const answer = answers[sent.length - 1];
            const chain = { eq: () => chain, select: () => chain, single: () => Promise.resolve(answer) };
            return chain;
        },
    }));
    return sent;
}

test("a move sends its date and reason along (the database adds its Movement record)", async () => {
    const sent = fakeUpdates([{ data: row, error: null }]);
    await saveWhereabouts(7, { at: "sickbay", since: "2026-10-20", note: " leg wound " });
    expect(sent[0]).toMatchObject({ in_sickbay: true, moved_on: "2026-10-20", move_reason: "leg wound" });
});

test("before movement-records.sql has run: the move is saved without them", async () => {
    const sent = fakeUpdates([{ data: null, error: { code: "PGRST204" } }, { data: row, error: null }]);
    await saveWhereabouts(7, { at: "home", since: "2026-10-21", note: "" });
    expect(sent).toHaveLength(2);
    expect(sent[0]).toHaveProperty("moved_on", "2026-10-21");
    expect(sent[1]).not.toHaveProperty("moved_on");
    expect(sent[1]).toMatchObject({ in_sickbay: false });
});

test("a correction: the database puts the move right, no new move is sent", async () => {
    const sent = fakeUpdates([]);
    const rpc = vi.spyOn(supabase, "rpc").mockResolvedValue({ error: { code: "P0001", message: "Not found, nothing was changed." } });
    const move = { at: "introcage", introcageId: 5, since: "2026-10-20", note: " with Poppy ", correct: true };
    // (it says why, in the database's words)
    await expect(saveWhereabouts(7, move)).rejects.toThrow("Not found, nothing was changed.");
    expect(rpc).toHaveBeenCalledWith("correct_place", { target: 7, to_introcage: 5, moved: "2026-10-20", reason: "with Poppy", fed: null });
    rpc.mockResolvedValue({ error: { code: "PGRST202" } });
    await expect(saveWhereabouts(7, { ...move, at: "sickbay" })).rejects.toThrow("correct-place.sql");
    expect(rpc).toHaveBeenLastCalledWith("correct_place", expect.objectContaining({ to_introcage: null }));
    expect(sent).toEqual([]);
    rpc.mockRestore();
});

test("species: read and saved once the database has it (species.sql)", () => {
    expect(toAppMonkey(row)).not.toHaveProperty("species");
    expect(toAppMonkey({ ...row, species: "samango" }).species).toBe("samango");
    const monkey = toAppMonkey({ ...row, troops: { name: "Jalamango" }, species: "samango" });
    expect(toDatabaseRow(monkey, { Jalamango: 28 })).toMatchObject({ species: "samango" });
    expect(toDatabaseRow(toAppMonkey(row), { Camelot: 1 })).not.toHaveProperty("species");
});

describe("fetchAll: lists past the database's 1,000 rows at a time", () => {
    const rows = (n) => Array.from({ length: n }, (_, id) => ({ id }));
    const pretend = (total, error = null) => {
        const asked = [];
        const makeQuery = () => ({
            range: async (from, to) => {
                asked.push([from, to]);
                return error ? { data: null, error } : { data: rows(total).slice(from, to + 1), error: null };
            },
        });
        return { asked, makeQuery };
    };

    test("under 1,000: one request", async () => {
        const { asked, makeQuery } = pretend(716);
        const { data } = await fetchAll(makeQuery);
        expect(data).toHaveLength(716);
        expect(asked).toEqual([[0, 999]]);
    });

    test("over 1,000: every row, in order, none missed or repeated", async () => {
        const { asked, makeQuery } = pretend(2500);
        const { data } = await fetchAll(makeQuery);
        expect(data.map((r) => r.id)).toEqual(rows(2500).map((r) => r.id));
        expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    });

    test("exactly 1,000: checks there's no more", async () => {
        const { asked, makeQuery } = pretend(1000);
        expect((await fetchAll(makeQuery)).data).toHaveLength(1000);
        expect(asked).toHaveLength(2);
    });

    test("a problem is passed on, not a part list", async () => {
        const problem = { code: "42703" };
        expect(await fetchAll(pretend(5, problem).makeQuery)).toEqual({ data: null, error: problem });
    });
});

describe("deleting", () => {
    // deleted: the rows the delete says it removed; there: whether it's still there
    const answers = (deleted, there) =>
        vi.spyOn(supabase, "from").mockReturnValue({
            delete: () => ({ eq: () => ({ select: async () => ({ data: deleted, error: null }) }) }),
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: there ? { id: 5 } : null, error: null }) }) }),
        });

    test.each([
        ["vet visit", deleteVetVisit],
        ["vasectomy", deleteVasectomy],
    ])("a %s the database won't delete says so; one already gone is fine", async (_, remove) => {
        answers([{ id: 5 }], false);
        await expect(remove(5)).resolves.toBeUndefined();
        answers([], true);
        await expect(remove(5)).rejects.toThrow("The database didn't allow this. Only admins, or whoever added it, can delete it.");
        answers([], false);
        await expect(remove(5)).resolves.toBeUndefined();
    });

    test("a maintenance job: its After photos go too", async () => {
        const remove = vi.fn(async () => ({ error: null }));
        vi.spyOn(supabase.storage, "from").mockReturnValue({ remove });
        answers([{ id: 5 }], false);
        await deleteIssue({ id: 5, photoPaths: ["before.jpg"], donePhotoPaths: ["after.jpg"] });
        expect(remove).toHaveBeenCalledWith(["before.jpg", "after.jpg"]);
        remove.mockClear();
        await deleteIssue({ id: 5, photoPaths: [], donePhotoPaths: [] });
        expect(remove).not.toHaveBeenCalled();
    });
});
