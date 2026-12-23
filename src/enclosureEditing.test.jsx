// Editing an enclosure's details, and its maintenance log. Supabase is
// replaced with a pretend version that records what would be saved.
import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { supabase } from "./supabase";
import { AuthProvider } from "./auth";
import { BUILT_IN_DATA } from "./monkeyData";
import ShowPage from "./ShowPage";

const EDITOR = { id: "editor-1", email: "mark@example.com" };
const ROBERT = BUILT_IN_DATA.enclosures.find((e) => e.name === "Robert");
const ROBERT_B1 = BUILT_IN_DATA.enclosures.find((e) => e.name === "Robert B1");

let saved; // what the pretend database was asked to do
let log; // the pretend maintenance table
function fakeSupabase({ signedIn = true, admin = true, role } = {}) {
    saved = { updates: [], inserts: [], deletes: [] };
    log = [
        // (an older entry, from before Maintenance Types: none)
        { id: 1, enclosure_id: ROBERT.id, done_on: "2026-09-12", kind: null, details: "Cleared the drain", logged_by: "someone-else", logged_by_name: "sam", logged_at: "2026-09-12T10:00:00Z" },
        { id: 2, enclosure_id: ROBERT.id, done_on: "2026-10-01", kind: "repair", details: "Fixed the gate latch", logged_by: EDITOR.id, logged_by_name: "mark", logged_at: "2026-10-01T09:00:00Z" },
    ];
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
        data: { session: signedIn ? { user: EDITOR } : null },
    });
    vi.spyOn(supabase.auth, "onAuthStateChange").mockReturnValue({
        data: { subscription: { unsubscribe: () => {} } },
    });
    vi.spyOn(supabase, "from").mockImplementation((table) => {
        if (table === "editors") {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: EDITOR.id, is_admin: admin, ...(role && { role }) }, error: null }) }) }) };
        }
        if (table === "enclosures") {
            return {
                update: (row) => ({
                    eq: (_, id) => ({
                        select: () => ({
                            single: async () => {
                                saved.updates.push({ id, row });
                                return { data: { size: null, ...row }, error: null };
                            },
                        }),
                    }),
                }),
            };
        }
        // maintenance
        return {
            select: () => ({
                eq: (_, id) => ({
                    order: () => ({
                        order: async () => ({
                            data: log
                                .filter((e) => e.enclosure_id === id)
                                .sort((a, b) => b.done_on.localeCompare(a.done_on)),
                            error: null,
                        }),
                    }),
                }),
            }),
            insert: (row) => ({
                select: () => ({
                    single: async () => {
                        saved.inserts.push(row);
                        const entry = { id: 99, ...row, logged_by: EDITOR.id, logged_by_name: "mark", logged_at: "2026-10-07T12:00:00Z" };
                        log.push(entry);
                        return { data: entry, error: null };
                    },
                }),
            }),
            update: (row) => ({
                eq: (_, id) => ({
                    select: () => ({
                        single: async () => {
                            saved.updates.push({ id, row });
                            const entry = { ...log.find((e) => e.id === id), ...row };
                            return { data: entry, error: null };
                        },
                    }),
                }),
            }),
            delete: () => ({
                eq: (_, id) => ({
                    select: async () => {
                        saved.deletes.push(id);
                        return { data: [{ id }], error: null };
                    },
                }),
            }),
        };
    });
}

// ShowPage on an enclosure's page, with its own enclosures list, like App
function Harness({ route, enclosuresLive, startingEnclosures = BUILT_IN_DATA.enclosures }) {
    const [enclosures, setEnclosures] = useState(startingEnclosures);
    return (
        <AuthProvider>
            <ShowPage
                route={route}
                editable
                enclosures={enclosures}
                enclosuresLive={enclosuresLive}
                onEnclosureSaved={(e) => setEnclosures((list) => list.map((x) => (x.id === e.id ? e : x)))}
            />
        </AuthProvider>
    );
}

function setup({ route = `enclosure/${ROBERT.id}`, enclosuresLive = true, startingEnclosures, ...options } = {}) {
    fakeSupabase(options);
    const user = userEvent.setup();
    render(<Harness route={route} enclosuresLive={enclosuresLive} startingEnclosures={startingEnclosures} />);
    return { user };
}
// The Maintenance log is open to start with: wait for its heading
const openMaintenance = () => screen.findByRole("heading", { level: 2, name: "Maintenance" });

afterEach(() => vi.restoreAllMocks());

describe("editing an enclosure", () => {
    test("editors: About, Features, Size and Established, saved and shown", async () => {
        const { user } = setup();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert" });
        await user.type(within(form).getByRole("textbox", { name: "About" }), "  The big one by the river. ");
        await user.type(within(form).getByRole("textbox", { name: "Features" }), "Pool, two shelters");
        await user.type(within(form).getByRole("textbox", { name: "Size" }), "1,200");
        await user.selectOptions(within(form).getByRole("combobox", { name: "Established month" }), "March");
        await user.selectOptions(within(form).getByRole("combobox", { name: "Established year" }), "2014");
        await user.click(within(form).getByRole("button", { name: "Save" }));

        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0]).toEqual({
            id: ROBERT.id,
            row: {
                description: "The big one by the river.",
                features: "Pool, two shelters",
                size: 1200,
                established: "2014-03-01",
                photos: [],
            },
        });
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit Robert" })).toBeNull());
        expect(screen.getByText("The big one by the river.")).toBeInTheDocument();
        expect(screen.getByText("Pool, two shelters")).toBeInTheDocument();
        expect(screen.getByText("Size").closest("div")).toHaveTextContent("1,200 m²");
        expect(screen.getByText("Established").closest("div")).toHaveTextContent("March 2014");
    });

    test("phones: staff have Add Photos in the game's place; the page's own Edit opens the form", async () => {
        const { user } = setup();
        const bar = screen.getByRole("navigation", { name: "Main" });
        expect(await within(bar).findByRole("button", { name: "Add Photos" })).toBeInTheDocument();
        expect(within(bar).getByRole("button", { name: "Interactive Map" })).toBeInTheDocument();
        expect(within(bar).queryByRole("link", { name: "Game" })).toBeNull();
        expect(within(bar).queryByRole("button", { name: "Edit this page" })).toBeNull();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        expect(screen.getByRole("dialog", { name: "Edit Robert" })).toBeInTheDocument();
    });

    test("no Add Photos for those who can't edit monkeys (maintenance): Maintenance in the middle, Scan, then Map", async () => {
        setup({ role: "maintenance", admin: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        await screen.findByText("Section");
        const bar = screen.getByRole("navigation", { name: "Main" });
        expect(within(bar).queryByRole("button", { name: "Add Photos" })).toBeNull();
        expect(within(bar).getByRole("button", { name: "Scan QR Code" })).toBeInTheDocument();
        expect(within(bar).getByRole("link", { name: "Maintenance" })).toHaveAttribute("href", "#records/maintenance");
        expect(within(bar).queryByRole("button", { name: "Documents" })).toBeNull();
        expect(within(bar).getByRole("button", { name: "Interactive Map" })).toBeInTheDocument();
    });

    test("the Enclosures list: Map, not Edit", async () => {
        setup({ route: "enclosures" });
        const bar = screen.getByRole("navigation", { name: "Main" });
        await screen.findByRole("heading", { level: 1 });
        expect(within(bar).queryByRole("button", { name: "Edit this page" })).toBeNull();
    });

    test("size: just the number, shown in m²; anything else isn't saved", async () => {
        const { user } = setup();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert" });
        expect(within(form).getByText("m²")).toBeInTheDocument();
        await user.type(within(form).getByRole("textbox", { name: "Size" }), "big");
        await user.click(within(form).getByRole("button", { name: "Save" }));
        expect(within(form).getByRole("alert")).toHaveTextContent("whole number of square metres");
        // Whole numbers only
        await user.clear(within(form).getByRole("textbox", { name: "Size" }));
        await user.type(within(form).getByRole("textbox", { name: "Size" }), "600.5");
        await user.click(within(form).getByRole("button", { name: "Save" }));
        expect(within(form).getByRole("alert")).toHaveTextContent("whole number");
        expect(saved.updates).toHaveLength(0);
    });

    test("a month without a year (or the other way round) isn't saved", async () => {
        const { user } = setup();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert" });
        await user.selectOptions(within(form).getByRole("combobox", { name: "Established month" }), "March");
        await user.click(within(form).getByRole("button", { name: "Save" }));
        expect(within(form).getByRole("alert")).toHaveTextContent("both a month and a year");
        expect(saved.updates).toHaveLength(0);
    });

    test("an introcage: Description, Size and its own details (no About or Established)", async () => {
        const { user } = setup({ route: `enclosure/${ROBERT_B1.id}` });
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert B1" });
        expect(within(form).queryByRole("textbox", { name: "About" })).toBeNull();
        expect(within(form).queryByRole("combobox", { name: "Established month" })).toBeNull();
        await user.type(within(form).getByRole("textbox", { name: "Description" }), "Shade net");
        await user.click(within(form).getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).toEqual({
            features: "Shade net", size: null, photos: [], troop_door: null, plate_slot: null, sleeping_perches: null,
        });
    });

    test("an introcage's Troop Door, Plate Slot and Sleeping Perches: saved and shown under Size", async () => {
        const { user } = setup({ route: `enclosure/${ROBERT_B1.id}` });
        const details = () => within(document.querySelector(".Enclosures-details"));
        const value = (label) => details().getByText(label).closest("div").querySelector("dd").textContent;
        // Not recorded to start with
        expect(value("Troop Door")).toBe("Not recorded");
        expect(value("Plate Slot")).toBe("Not recorded");
        expect(value("Sleeping Perches")).toBe("Not recorded");

        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = within(screen.getByRole("dialog", { name: "Edit Robert B1" }));
        expect(form.getByRole("combobox", { name: "Sleeping Perches" }).querySelectorAll("option")).toHaveLength(11);
        await user.selectOptions(form.getByRole("combobox", { name: "Troop Door" }), "Yes");
        await user.selectOptions(form.getByRole("combobox", { name: "Plate Slot" }), "No");
        await user.selectOptions(form.getByRole("combobox", { name: "Sleeping Perches" }), "4");
        await user.click(form.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).toMatchObject({ troop_door: true, plate_slot: false, sleeping_perches: 4 });

        await waitFor(() => expect(value("Troop Door")).toBe("Yes"));
        expect(value("Plate Slot")).toBe("No");
        expect(value("Sleeping Perches")).toBe("4");
        // In the order asked for, after Size
        const labels = [...document.querySelectorAll(".Enclosures-details dt")].map((dt) => dt.textContent);
        expect(labels).toEqual(["No. of Monkeys", "Section", "Size", "Troop Door", "Plate Slot", "Sleeping Perches"]);
    });

    test("Additional Sign Information: written in Edit, shown on the introcage's page (once the database has it)", async () => {
        const withSign = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT_B1.id ? { ...e, signInfo: "" } : e));
        const { user } = setup({ route: `enclosure/${ROBERT_B1.id}`, startingEnclosures: withSign });
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = within(screen.getByRole("dialog", { name: "Edit Robert B1" }));
        await user.type(form.getByRole("textbox", { name: "Additional Sign Information" }), " Used for foster-mum integrations. ");
        await user.click(form.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).toMatchObject({ sign_info: "Used for foster-mum integrations." });
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit Robert B1" })).toBeNull());
        expect(screen.getByRole("heading", { name: "Additional Sign Information" })).toBeInTheDocument();
        expect(screen.getByText("Used for foster-mum integrations.")).toBeInTheDocument();
    });

    test("troop enclosures don't have them", async () => {
        const { user } = setup();
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.queryByText("Troop Door")).toBeNull();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        expect(screen.queryByRole("combobox", { name: "Sleeping Perches" })).toBeNull();
    });

    test("a troop's water bowls: shown in About, changed in Edit (blank = none)", async () => {
        const withBowls = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT.id ? { ...e, waterBowls: { small: 5, large: 3 } } : e));
        const { user } = setup({ startingEnclosures: withBowls });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.getByText("Water Bowls").closest("div")).toHaveTextContent("5 small, 3 large");
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = within(screen.getByRole("dialog", { name: "Edit Robert" }));
        expect(form.getByRole("textbox", { name: "Small water bowls" })).toHaveValue("5");
        await user.clear(form.getByRole("textbox", { name: "Small water bowls" }));
        await user.type(form.getByRole("textbox", { name: "Small water bowls" }), "six");
        await user.click(form.getByRole("button", { name: "Save" }));
        expect(form.getByRole("alert")).toHaveTextContent("Water bowls should be whole numbers");
        expect(saved.updates).toHaveLength(0);
        await user.clear(form.getByRole("textbox", { name: "Small water bowls" }));
        await user.type(form.getByRole("textbox", { name: "Small water bowls" }), "6");
        await user.clear(form.getByRole("textbox", { name: "Large water bowls" }));
        await user.click(form.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).toMatchObject({ water_bowls_small: 6, water_bowls_large: 0 });
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit Robert" })).toBeNull());
        expect(screen.getByText("Water Bowls").closest("div")).toHaveTextContent("6 small");
    });

    test("water bowls: none entered says Not recorded; before water-bowls.sql (or an introcage) there's no row or boxes", async () => {
        const none = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT.id ? { ...e, waterBowls: { small: 0, large: 0 } } : e));
        const { user } = setup({ startingEnclosures: none });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.getByText("Water Bowls").closest("div")).toHaveTextContent("Not recorded");
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        expect(screen.getByRole("textbox", { name: "Small water bowls" })).toHaveValue("");
    });

    test("before water-bowls.sql has run: no Water Bowls row, and nothing saved for them", async () => {
        const { user } = setup();
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.queryByText("Water Bowls")).toBeNull();
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = within(screen.getByRole("dialog", { name: "Edit Robert" }));
        expect(form.queryByRole("textbox", { name: "Small water bowls" })).toBeNull();
        await user.click(form.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).not.toHaveProperty("water_bowls_small");
    });

    test("before introcage-fields.sql has run, the form leaves them out", async () => {
        const without = BUILT_IN_DATA.enclosures.map((e) => {
            if (e.id !== ROBERT_B1.id) return e;
            const { troopDoor, plateSlot, sleepingPerches, ...rest } = e;
            return rest;
        });
        const { user } = setup({ route: `enclosure/${ROBERT_B1.id}`, startingEnclosures: without });
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = within(screen.getByRole("dialog", { name: "Edit Robert B1" }));
        expect(form.queryByRole("combobox", { name: "Troop Door" })).toBeNull();
        await user.click(form.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row).not.toHaveProperty("troop_door");
    });

    test("editors who aren't admins can't edit an enclosure's details (they can still log maintenance)", async () => {
        const { user } = setup({ admin: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        await screen.findByText("Section");
        expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
        await openMaintenance(user);
        expect(await screen.findByRole("button", { name: "Log Job" })).toBeInTheDocument();
    });

    test("maintenance accounts: no Edit, but they can log maintenance", async () => {
        const { user } = setup({ role: "maintenance", admin: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        await openMaintenance(user);
        expect(await screen.findByRole("button", { name: "Log Job" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    });

    test("not signed in: no Maintenance at all (nor asked for), and no Log Job", async () => {
        setup({ signedIn: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        await screen.findByText("Section");
        expect(screen.queryByRole("heading", { level: 2, name: "Maintenance" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Maintenance" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Log Job" })).toBeNull();
        expect(supabase.from).not.toHaveBeenCalledWith("maintenance");
    });

    test("not signed in, or before the database has enclosures: no Edit", async () => {
        setup({ signedIn: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    });

    test("before the database has enclosures: no Edit, and the log isn't there yet", async () => {
        const { user } = setup({ enclosuresLive: false });
        await screen.findByRole("heading", { level: 1, name: "Robert" });
        expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
        await openMaintenance(user);
        expect(screen.getByText(/will show here once vervetDB is online/)).toBeInTheDocument();
    });
});

describe("the maintenance log", () => {
    test("entries newest first: the date, what was done, and who logged it", async () => {
        // (a limited account: reads it, doesn't add to it)
        const { user } = setup({ role: "limited", admin: false });
        await openMaintenance(user);
        const log = (await screen.findByText("Cleared the drain")).closest("ol");
        const entries = within(log).getAllByRole("listitem");
        expect(entries.map((e) => e.textContent)).toEqual([
            // (its Maintenance Type under the date)
            "1 Oct 2026RepairFixed the gate latchLogged by mark",
            "12 Sept 2026Cleared the drainLogged by sam",
        ]);
        expect(screen.queryByRole("button", { name: "Log Job" })).toBeNull();
    });

    test("editors add an entry: the date (today to start with), Routine or Repair, and what was done", async () => {
        const { user } = setup();
        await openMaintenance(user);
        await user.click(await screen.findByRole("button", { name: "Log Job" }));
        const date = screen.getByLabelText("Date done");
        expect(date.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        await user.clear(date);
        await user.type(date, "2026-10-05");
        const type = screen.getByRole("combobox", { name: "Maintenance Type" });
        expect([...type.options].map((o) => o.text)).toEqual(["Choose…", "Routine", "Repair"]);
        await user.selectOptions(type, "Routine");
        await user.type(screen.getByRole("textbox", { name: "What was done" }), "Replaced the shade cloth");
        await user.click(screen.getByRole("button", { name: "Log Job" }));

        await waitFor(() => expect(saved.inserts).toHaveLength(1));
        // Who logged it isn't sent: the database fills it in
        expect(saved.inserts[0]).toMatchObject({
            enclosure_id: ROBERT.id, done_on: "2026-10-05", kind: "routine", details: "Replaced the shade cloth",
        });
        const entries = await screen.findAllByRole("listitem");
        expect(entries[0]).toHaveTextContent("5 Oct 2026RoutineReplaced the shade clothLogged by mark");
    });

    test("an entry needs its Maintenance Type, and saying what was done", async () => {
        const { user } = setup();
        await openMaintenance(user);
        await user.click(await screen.findByRole("button", { name: "Log Job" }));
        await user.click(screen.getByRole("button", { name: "Log Job" }));
        expect(screen.getByRole("alert")).toHaveTextContent("Please choose the Maintenance Type.");
        await user.selectOptions(screen.getByRole("combobox", { name: "Maintenance Type" }), "Repair");
        await user.click(screen.getByRole("button", { name: "Log Job" }));
        expect(screen.getByRole("alert")).toHaveTextContent("Please say what was done.");
        expect(saved.inserts).toHaveLength(0);
    });

    test("admins can delete an entry, after confirming; editors can't", async () => {
        const { user } = setup({ admin: true });
        await openMaintenance(user);
        await user.click(await screen.findByRole("button", { name: "Delete the entry from 12 Sept 2026" }));
        await user.click(screen.getByRole("button", { name: "Delete" }));
        await waitFor(() => expect(saved.deletes).toEqual([1]));
        expect(screen.queryByText("Cleared the drain")).toBeNull();
    });

    test("maintenance staff (and editors) can edit and delete their own entries, not anyone else's", async () => {
        const { user } = setup({ admin: false, role: "maintenance" });
        await openMaintenance(user);
        await screen.findByText("Fixed the gate latch");
        // Theirs (1 Oct): Edit and Delete; someone else's (12 Sept): neither
        expect(screen.getByRole("button", { name: "Edit the entry from 1 Oct 2026" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Delete the entry from 1 Oct 2026" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Edit the entry from 12 Sept 2026" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Delete the entry from 12 Sept 2026" })).toBeNull();
    });

    test("editing an entry: the same form, filled in; Save changes it in the log", async () => {
        const { user } = setup({ admin: false, role: "maintenance" });
        await openMaintenance(user);
        await user.click(await screen.findByRole("button", { name: "Edit the entry from 1 Oct 2026" }));
        const box = screen.getByRole("textbox", { name: "What was done" });
        expect(box).toHaveValue("Fixed the gate latch");
        await user.clear(box);
        await user.type(box, "Fixed the gate latch and its spring");
        await user.click(screen.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0]).toEqual({ id: 2, row: { done_on: "2026-10-01", details: "Fixed the gate latch and its spring", kind: "repair" } });
        expect(await screen.findByText("Fixed the gate latch and its spring")).toBeInTheDocument();
    });
});

describe("enclosure photos", () => {
    const PHOTOS = ["https://example.com/robert-1.webp", "https://example.com/robert-2.webp"];
    const withPhotos = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT.id ? { ...e, photos: PHOTOS } : e));

    test("the record shows them one at a time, with previous / next", async () => {
        const { user } = setup({ startingEnclosures: withPhotos });
        expect(await screen.findByRole("img", { name: "Robert, photo 1 of 2" })).toHaveAttribute("src", PHOTOS[0]);
        await user.click(screen.getByRole("button", { name: "Next photo" }));
        expect(screen.getByRole("img", { name: "Robert, photo 2 of 2" })).toHaveAttribute("src", PHOTOS[1]);
        await user.click(screen.getByRole("button", { name: "Next photo" }));
        expect(screen.getByRole("img", { name: "Robert, photo 1 of 2" })).toBeInTheDocument();
    });

    test("one photo: no previous / next", async () => {
        const one = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT.id ? { ...e, photos: [PHOTOS[0]] } : e));
        setup({ startingEnclosures: one });
        expect(await screen.findByRole("img", { name: "Robert" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Next photo" })).toBeNull();
    });

    test("the edit form lists them; making one primary and deleting one are saved", async () => {
        const { user } = setup({ startingEnclosures: withPhotos });
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert" });
        expect(within(form).getByText("Primary photo")).toBeInTheDocument();
        expect(within(form).getByText(/Upload New Photo/)).toBeInTheDocument();

        await user.click(within(form).getByRole("button", { name: /Photo 2 options/ }));
        await user.click(screen.getByRole("menuitem", { name: /Make primary/i }));
        await user.click(within(form).getByRole("button", { name: /Photo 2 options/ }));
        await user.click(screen.getByRole("menuitem", { name: /Delete/i }));
        await user.click(within(form).getByRole("button", { name: "Save" }));

        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row.photos).toEqual([PHOTOS[1]]);
        expect(await screen.findByRole("img", { name: "Robert" })).toHaveAttribute("src", PHOTOS[1]);
    });

    test("a saved photo taken off stays in storage (only the link goes), as monkeys' do", async () => {
        const { SUPABASE_URL } = await import("./supabase");
        const OURS = `${SUPABASE_URL}/storage/v1/object/public/monkey-photos/`;
        const stored = [`${OURS}enclosures/robert-1.webp`, `${OURS}enclosures/robert-2.webp`];
        const list = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT.id ? { ...e, photos: stored } : e));
        const { user } = setup({ startingEnclosures: list });
        const remove = vi.fn().mockResolvedValue({ error: null });
        vi.spyOn(supabase.storage, "from").mockReturnValue({ remove });
        await user.click(await screen.findByRole("button", { name: "Edit" }));
        const form = screen.getByRole("dialog", { name: "Edit Robert" });
        await user.click(within(form).getByRole("button", { name: /Photo 2 options/ }));
        await user.click(screen.getByRole("menuitem", { name: /Delete/i }));
        await user.click(within(form).getByRole("button", { name: "Save" }));
        await waitFor(() => expect(saved.updates).toHaveLength(1));
        expect(saved.updates[0].row.photos).toEqual([stored[0]]);
        expect(remove).not.toHaveBeenCalled();
    });

    test("an introcage's own photo is its picture in the enclosure's Introcages list", async () => {
        const b1Photo = "https://example.com/robert-b1.webp";
        const list = BUILT_IN_DATA.enclosures.map((e) => (e.id === ROBERT_B1.id ? { ...e, photos: [b1Photo] } : e));
        const { user } = setup({ startingEnclosures: list });
        const row = screen.getByRole("link", { name: /Robert B1/ });
        expect(row.querySelector("img")).toHaveAttribute("src", b1Photo);
    });
});
