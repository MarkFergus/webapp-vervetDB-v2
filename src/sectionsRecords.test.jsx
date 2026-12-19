// Records → Sections → Injuries: a troop's injuries (its introcages too), by
// monkey. Current: New Injury, Add Update and Healed? as in the pop-up;
// Past: healed in the last 6 months, with Restore
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RecordsPage from "./RecordsPage";
import { OpenMonkeyContext } from "./openMonkey";
import { addInjury, addInjuryUpdate, loadConditions, loadCurrentInjuries, loadLeftMonkeys, loadPastInjuries, setInjuryHealed } from "./monkeyData";
import { forgetLeftMonkeys } from "./leftMonkeys";

vi.mock("./monkeyData", async (importOriginal) => ({
    ...(await importOriginal()),
    loadCurrentInjuries: vi.fn(),
    loadPastInjuries: vi.fn(),
    addInjury: vi.fn(),
    setInjuryHealed: vi.fn(),
    // (monitoring.sql has run)
    injuryUpdatesAvailable: () => true,
    addInjuryUpdate: vi.fn(),
    loadLeftMonkeys: vi.fn(async () => []),
    loadConditions: vi.fn(async () => []),
}));

const place = (id, name, type, parentId = null) => ({ id, name, type, parentId, sortOrder: id });
const ENCLOSURES = [place(1, "Goliath", "troop"), place(2, "Goliath A", "introcage", 1), place(3, "Skrow", "troop"), place(4, "Sickbay", "care_unit")];

const base = { sex: "female", chip: "1", year: 2015, img: ["x.jpg"], bio: "", desc: "", introcageType: null };
const MONKEYS = [
    { ...base, id: 1, name: "Pip", troop: "Goliath", enclosure: "Goliath", introcage: null },
    { ...base, id: 2, name: "Abby", troop: "Goliath", enclosure: "Goliath", introcage: "Goliath A", introcageType: "introcage" },
    { ...base, id: 3, name: "Rex", troop: "Skrow", enclosure: "Skrow", introcage: null },
];

const EDITOR = { canSee: true, canAdd: true, userId: "u-1", isAdmin: false };
const MAINTENANCE = { canSee: true, canAdd: false, userId: "u-2", isAdmin: false };

const injury = (id, monkeyId, extra = {}) => ({
    id, monkeyId, date: "2026-10-20", description: `Cut ${id}`, loggedBy: "u-9", loggedByName: "Sam",
    loggedAt: "2026-10-20T09:00:00Z", healedOn: null, healedByName: null, updates: [], ...extra,
});

const open = (staff) =>
    render(<RecordsPage route="records/sections/injuries" monkeys={MONKEYS} enclosures={ENCLOSURES} canEnter={staff.canAdd} staff={staff} />);

// (the injuries are from Oct 2026: within the last 6 months of this day)
beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 22, 9, 0));
});
afterEach(() => vi.useRealTimers());

beforeEach(() => {
    vi.clearAllMocks();
    forgetLeftMonkeys();
    loadLeftMonkeys.mockResolvedValue([]);
    localStorage.removeItem("vervetdb-sections-troop");
    localStorage.removeItem("vervetdb-injuries-all");
    loadCurrentInjuries.mockImplementation(async (ids) =>
        [injury(1, 1), injury(2, 2, { updates: [{ id: 5, date: "2026-10-22", details: "Healing well", loggedBy: "u-9" }] }), injury(3, 3)].filter(
            (e) => ids.includes(e.monkeyId)
        )
    );
});

test("a troop's current injuries, by monkey (its introcages too), with their updates; the troop is remembered", async () => {
    open(EDITOR);
    expect(screen.getByRole("heading", { level: 1, name: "Injuries / Conditions" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Current" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Cut 1")).toBeInTheDocument();
    expect(loadCurrentInjuries).toHaveBeenCalledWith([2, 1]);
    const abby = screen.getByRole("list", { name: "Abby's injuries" });
    expect(within(abby).getByText("Cut 2")).toBeInTheDocument();
    expect(within(abby).getByText("Healing well")).toBeInTheDocument();
    expect(screen.getByText("Goliath A")).toBeInTheDocument();
    expect(screen.getByText("2 current injuries · 2 monkeys")).toBeInTheDocument();
    expect(screen.queryByText("Cut 3")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Troop"), "Skrow");
    expect(await screen.findByText("Cut 3")).toBeInTheDocument();
    expect(screen.queryByText("Cut 1")).not.toBeInTheDocument();
    expect(localStorage.getItem("vervetdb-sections-troop")).toBe("Skrow");
    // (troops only: no care units)
    expect(within(screen.getByLabelText("Troop")).queryByRole("option", { name: "Sickbay" })).toBeNull();
});

test("All Troops: every current injury, each monkey with where it lives; remembered apart from the troop", async () => {
    open(EDITOR);
    await screen.findByText("Cut 1");
    const troop = screen.getByLabelText("Troop");
    expect(within(troop).getAllByRole("option")[0]).toHaveTextContent("All Troops");
    await userEvent.selectOptions(troop, "All Troops");
    expect(await screen.findByText("Cut 3")).toBeInTheDocument();
    expect(screen.getByText("Cut 1")).toBeInTheDocument();
    expect(screen.getByText("3 current injuries · 3 monkeys")).toBeInTheDocument();
    expect(localStorage.getItem("vervetdb-injuries-all")).toBe("1");
    // (Monitoring shares the troop: it keeps one)
    expect(localStorage.getItem("vervetdb-sections-troop")).toBeNull();
    // (New Injury: an amber outline)
    expect(screen.getByRole("button", { name: "New Injury" })).toHaveClass("Modal-edit", "SectionsPage-add");
    expect(screen.getByRole("button", { name: "New Injury" })).not.toHaveClass("is-soft");
});

test("New Injury: the monkey, then the date and description; it joins the list", async () => {
    addInjury.mockImplementation(async (monkeyId, values) => injury(9, monkeyId, values));
    open(EDITOR);
    await screen.findByText("Cut 1");
    await userEvent.click(screen.getByRole("button", { name: "New Injury" }));
    await userEvent.type(screen.getByLabelText("Description"), "Bite on tail");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please choose the monkey.");
    await userEvent.selectOptions(screen.getByLabelText("Monkey"), "1");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(addInjury).toHaveBeenCalledWith(1, { date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), description: "Bite on tail" });
    const pip = await screen.findByRole("list", { name: "Pip's injuries" });
    expect(within(pip).getByText("Bite on tail")).toBeInTheDocument();
    expect(screen.queryByLabelText("Monkey")).not.toBeInTheDocument();
});

test("Add Update, then Healed? takes it off the list", async () => {
    addInjuryUpdate.mockImplementation(async (_id, { date, details }) => ({ id: 8, date, details, loggedBy: "u-1" }));
    setInjuryHealed.mockResolvedValue(injury(1, 1, { healedOn: "2026-10-30" }));
    open(EDITOR);
    const pip = await screen.findByRole("list", { name: "Pip's injuries" });
    await userEvent.click(within(pip).getByRole("button", { name: "Add Update" }));
    await userEvent.type(within(pip).getByLabelText("Details"), "Scabbed over");
    await userEvent.click(within(pip).getByRole("button", { name: "Confirm" }));
    expect(await within(pip).findByText("Scabbed over")).toBeInTheDocument();

    await userEvent.click(within(pip).getByRole("button", { name: "Healed?" }));
    await userEvent.click(within(pip).getByRole("button", { name: "Confirm" }));
    expect(setInjuryHealed).toHaveBeenCalledWith(1, true);
    await waitFor(() => expect(screen.queryByText("Cut 1")).not.toBeInTheDocument());
    expect(screen.getByText("1 current injury · 1 monkey")).toBeInTheDocument();
});

test("maintenance staff: see them, but no New Injury, Add Update or Healed?", async () => {
    open(MAINTENANCE);
    await screen.findByText("Cut 1");
    expect(screen.queryByRole("button", { name: "New Injury" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Update" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Healed?" })).toBeNull();
});

test("no current injuries: says so", async () => {
    loadCurrentInjuries.mockResolvedValue([]);
    open(EDITOR);
    expect(await screen.findByText("No current injuries in Goliath Troop.")).toBeInTheDocument();
});

test("Sections: Injuries to choose, like Baby Care's Milk Totals and Weights", () => {
    render(<RecordsPage route="records/sections" monkeys={MONKEYS} enclosures={ENCLOSURES} staff={EDITOR} />);
    expect(screen.getByRole("link", { name: /Injuries/ })).toHaveAttribute("href", "#records/sections/injuries");
});

test("Past: healed in the last 6 months, by monkey; Restore asks first, then it's back in Current", async () => {
    loadPastInjuries.mockResolvedValue([injury(4, 1, { healedOn: "2026-10-01", healedByName: "Jo" })]);
    setInjuryHealed.mockResolvedValue(injury(4, 1));
    open(EDITOR);
    await screen.findByText("Cut 1");
    await userEvent.click(screen.getByRole("tab", { name: "Past" }));
    const pip = await screen.findByRole("list", { name: "Pip's injuries" });
    expect(within(pip).getByText("Cut 4")).toBeInTheDocument();
    expect(within(pip).getByText(/Healed on 1st Oct 2026 by Jo/)).toBeInTheDocument();
    // (every healed one loaded; the last 6 months shown)
    const [ids, since] = loadPastInjuries.mock.calls[0];
    expect(ids).toEqual([2, 1]);
    expect(since).toBe("1900-01-01");
    expect(screen.getByText("1 healed injury · 1 monkey · last 6 months")).toBeInTheDocument();
    // (no New Injury or Add Update here)
    expect(screen.queryByRole("button", { name: "New Injury" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Update" })).toBeNull();

    await userEvent.click(within(pip).getByRole("button", { name: "Restore" }));
    expect(screen.getByText("Return this record to an active injury?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(setInjuryHealed).toHaveBeenCalledWith(4, false);
    expect(await screen.findByText("No injuries healed in the last 6 months in Goliath Troop.")).toBeInTheDocument();
});

test("Update Needed beside Add Update: no update (or, with none, added) for 14 days", async () => {
    const ago = (n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    loadCurrentInjuries.mockResolvedValue([
        injury(1, 1, { date: ago(20), description: "Old cut, no updates" }),
        injury(2, 1, { date: ago(30), description: "Updated lately", updates: [{ id: 5, date: ago(3), details: "Fine", loggedBy: "u-9" }] }),
        injury(3, 2, { date: ago(13), description: "Fresh bite" }),
    ]);
    open(MAINTENANCE);
    const item = (text) => screen.getByText(text).closest("li");
    await screen.findByText("Old cut, no updates");
    expect(within(item("Old cut, no updates")).getByText("Update Needed")).toBeInTheDocument();
    expect(within(item("Updated lately")).queryByText("Update Needed")).toBeNull();
    expect(within(item("Fresh bite")).queryByText("Update Needed")).toBeNull();
});

test("a monkey's photo opens its pop-up (where the page can open one)", async () => {
    const openMonkey = vi.fn();
    render(
        <OpenMonkeyContext.Provider value={openMonkey}>
            <RecordsPage route="records/sections/injuries" monkeys={MONKEYS} enclosures={ENCLOSURES} canEnter staff={EDITOR} />
        </OpenMonkeyContext.Provider>
    );
    await userEvent.click(await screen.findByRole("button", { name: "Open Abby" }));
    expect(openMonkey).toHaveBeenCalledWith(expect.objectContaining({ id: 2, name: "Abby" }));
});

test("Past: a monkey who's left (from this troop) keeps their healed injuries, name a link, nothing to change; not in Current", async () => {
    loadLeftMonkeys.mockResolvedValue([{ ...base, id: 9, name: "Old Tom", troop: "Goliath", enclosure: "Goliath", introcage: null, status: "deceased", archived: true }]);
    loadPastInjuries.mockImplementation(async (ids) => [injury(7, 9, { healedOn: "2026-10-01", healedByName: "Jo" })].filter((e) => ids.includes(e.monkeyId)));
    open(EDITOR);
    await screen.findByText("Cut 1");
    expect(screen.queryByText("Old Tom")).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Past" }));
    const tom = await screen.findByRole("list", { name: "Old Tom's injuries" });
    expect(within(tom).getByText("Cut 7")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Old Tom" })).toHaveAttribute("href", "#archived/old-tom-9");
    expect(tom.closest("li.SectionsPage-monkey")).toHaveTextContent("Deceased");
    expect(within(tom).queryByRole("button", { name: "Restore" })).toBeNull();
});

test("Injuries: the latest date first (the injury's or its last update's; Past: the day it healed)", async () => {
    const update = (date) => [{ id: 9, date, details: "Healing", loggedBy: "u-9" }];
    loadCurrentInjuries.mockResolvedValue([
        injury(1, 1, { date: "2026-10-20" }),
        injury(2, 2, { date: "2026-10-05" }),
        injury(3, 3, { date: "2026-09-01", updates: update("2026-11-10") }),
        injury(4, 1, { date: "2026-10-01", updates: update("2026-11-01") }),
    ]);
    loadPastInjuries.mockResolvedValue([
        injury(5, 1, { date: "2026-11-01", healedOn: "2026-11-05" }),
        injury(6, 2, { date: "2026-10-01", healedOn: "2026-11-20" }),
    ]);
    localStorage.setItem("vervetdb-injuries-all", "1");
    open(EDITOR);
    const names = (list) => within(list).getAllByRole("list").map((l) => l.getAttribute("aria-label")).filter((n) => n?.endsWith("'s injuries"));
    expect(names(await screen.findByRole("list", { name: "Current injuries" }))).toEqual(["Rex's injuries", "Pip's injuries", "Abby's injuries"]);
    // (each monkey's own too)
    const pip = screen.getByRole("list", { name: "Pip's injuries" });
    expect(within(pip).getAllByText(/^Cut/).map((el) => el.textContent)).toEqual(["Cut 4", "Cut 1"]);
    await userEvent.click(screen.getByRole("tab", { name: "Past" }));
    expect(names(await screen.findByRole("list", { name: "Past injuries" }))).toEqual(["Abby's injuries", "Pip's injuries"]);
});

test("Conditions: the monkey with the latest condition first", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    loadConditions.mockImplementation(async (ids) =>
        [
            { id: 1, monkeyId: 1, date: "2026-10-10", description: "Looking thin", loggedByName: "Sam" },
            { id: 3, monkeyId: 3, date: "2026-11-01", description: "Hair loss", loggedByName: "Sam" },
        ].filter((c) => ids.includes(c.monkeyId))
    );
    open(EDITOR);
    await user.click(await screen.findByRole("tab", { name: "Conditions" }));
    await user.selectOptions(screen.getByLabelText("Troop"), "all");
    const list = await screen.findByRole("list", { name: "Conditions" });
    expect(within(list).getAllByRole("list").map((l) => l.getAttribute("aria-label"))).toEqual(["Rex's conditions", "Pip's conditions"]);
});

test("Conditions: by troop or all, each monkey's newest first, the last 6 months (Show Older); looking only", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    loadConditions.mockImplementation(async (ids) =>
        [
            { id: 1, monkeyId: 1, date: "2026-11-10", description: "Looking thin", loggedByName: "Sam" },
            { id: 2, monkeyId: 1, date: "2026-03-01", description: "Limping", loggedByName: "Jo" },
            { id: 3, monkeyId: 3, date: "2026-10-01", description: "Hair loss", loggedByName: "Sam" },
        ].filter((c) => ids.includes(c.monkeyId))
    );
    open(EDITOR);
    await user.click(await screen.findByRole("tab", { name: "Conditions" }));
    // (Current / Past and New Injury: just for injuries)
    expect(screen.queryByRole("tab", { name: "Past" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New Injury" })).toBeNull();
    await user.selectOptions(screen.getByLabelText("Troop"), "all");
    const list = await screen.findByRole("list", { name: "Conditions" });
    expect(within(list).getByRole("list", { name: "Pip's conditions" })).toHaveTextContent("Looking thin · Sam");
    expect(within(list).getByRole("list", { name: "Rex's conditions" })).toHaveTextContent("Hair loss");
    expect(screen.getByText("2 conditions · 2 monkeys · last 6 months")).toBeInTheDocument();
    // (March: older than 6 months)
    expect(screen.queryByText("Limping")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Show Older/ }));
    expect(within(screen.getByRole("list", { name: "Pip's conditions" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        expect.stringContaining("Looking thin"),
        expect.stringContaining("Limping"),
    ]);
    expect(within(screen.getByRole("list", { name: "Conditions" })).queryByRole("button", { name: "Edit" })).toBeNull();
});
