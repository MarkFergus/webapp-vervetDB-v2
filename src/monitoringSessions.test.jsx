// Records → Sections → Monitoring: Start Session (the briefing), then after
// the walk the checks and the checklist, Finish Session, the alerts and the
// WhatsApp summary; the History; who can do what
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RecordsPage from "./RecordsPage";
import {
    addInjuryUpdate,
    setInjuryHealed,
    addSpotSighting,
    loadSpotSightings,
    deleteMonitoringSession,
    finishMonitoringSession,
    loadConditions,
    loadCurrentInjuries,
    loadMonitoringFor,
    loadMonitoringSessions,
    loadSessionNotes,
    startMonitoringSession,
} from "./monkeyData";

vi.mock("./monkeyData", async (importOriginal) => ({
    ...(await importOriginal()),
    loadMonitoringSessions: vi.fn(),
    startMonitoringSession: vi.fn(),
    finishMonitoringSession: vi.fn(),
    deleteMonitoringSession: vi.fn(),
    loadConditions: vi.fn(),
    addCondition: vi.fn(),
    loadMonitoringFor: vi.fn(),
    loadSessionNotes: vi.fn(),
    loadCurrentInjuries: vi.fn(),
    injuryUpdatesAvailable: () => true,
    addInjuryUpdate: vi.fn(),
    setInjuryHealed: vi.fn(),
    loadSpotSightings: vi.fn(),
    addSpotSighting: vi.fn(),
    deleteSpotSighting: vi.fn(),
    // (no moves on record)
    loadLastMoves: vi.fn().mockResolvedValue({}),
}));

const place = (id, name, type, parentId = null) => ({ id, name, type, parentId, sortOrder: id });
const ENCLOSURES = [place(1, "Skunkey", "troop"), place(2, "Skunkey B2", "introcage", 1), place(3, "Goliath", "troop")];
const base = { sex: "female", chip: "1", year: 2015, img: ["x.jpg"], bio: "", desc: "", introcage: null, introcageType: null };
const MONKEYS = [
    { ...base, id: 1, name: "Malawi", troop: "Skunkey", enclosure: "Skunkey" },
    { ...base, id: 2, name: "Daisy Mae", troop: "Skunkey", enclosure: "Skunkey" },
    { ...base, id: 3, name: "Paradise", troop: "Skunkey", enclosure: "Skunkey" },
    { ...base, id: 4, name: "Pip", troop: "Skunkey", enclosure: "Skunkey", introcage: "Skunkey B2", introcageType: "introcage" },
];
const EDITOR = { canSee: true, canAdd: true, userId: "u-1", isAdmin: false };

const finished = (id, date, seen, extra = {}) => ({
    id, enclosureId: 1, date, status: "finished", foodUsed: null, fence: "good", waters: "good", food: "good", notes: "",
    startedBy: "u-9", startedByName: "Jo", startedAt: `${date}T08:00:00Z`, finishedAt: `${date}T10:00:00Z`,
    sightings: Object.entries(seen).map(([monkeyId, s]) => ({ monkeyId: Number(monkeyId), seen: s })), ...extra,
});
const PAST = [
    finished(12, "2026-10-26", { 1: false, 2: true, 3: true, 4: true }, { fence: "low" }),
    finished(11, "2026-10-19", { 1: false, 2: true, 3: true, 4: true }),
    finished(10, "2026-10-12", { 1: true, 2: true, 3: true, 4: true }),
];
const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// (it opens on All Troops: then the troop remembered, Skunkey, as staff
// would pick it)
const open = async (staff = EDITOR) => {
    const page = render(<RecordsPage route="records/sections/monitoring" monkeys={MONKEYS} enclosures={ENCLOSURES} staff={staff} />);
    const troop = localStorage.getItem("vervetdb-sections-troop");
    if (troop) fireEvent.change(await screen.findByLabelText("New Monitoring Session"), { target: { value: troop } });
    return page;
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("vervetdb-sections-troop", "Skunkey");
    localStorage.removeItem("vervetdb-monitoring-draft-30");
    loadMonitoringSessions.mockResolvedValue(PAST);
    loadConditions.mockImplementation(async (ids) =>
        ids.includes(2) ? [{ id: 1, monkeyId: 2, date: "2026-10-26", description: "Looking thin", sessionId: 12 }] : []
    );
    loadMonitoringFor.mockImplementation(async (ids) => (ids.includes(4) ? { 4: { conditionCheck: true, notes: "Check her weight" } } : {}));
    loadSessionNotes.mockResolvedValue([]);
    loadSpotSightings.mockResolvedValue([]);
    loadCurrentInjuries.mockImplementation(async (ids) =>
        ids.includes(3)
            ? [{ id: 5, monkeyId: 3, date: "2026-09-01", description: "Eye infection", loggedBy: "u-9", healedOn: null, updates: [] }]
            : []
    );
});

afterAll(() => localStorage.removeItem("vervetdb-sections-troop"));

test("All Troops to start with: every troop's missing monkeys, by troop, and Copy for WhatsApp; a troop for its History", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    localStorage.removeItem("vervetdb-sections-troop");
    await open();
    const picker = await screen.findByLabelText("New Monitoring Session");
    expect(picker).toHaveDisplayValue("All Troops (Missing)");
    expect(screen.queryByRole("button", { name: "Start Session" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /Troop History/ })).toBeNull();
    // (Skunkey's Malawi: not seen in the last 2 sessions)
    const all = await screen.findByRole("region", { name: "All Missing" });
    expect(within(all).getByRole("heading", { level: 3, name: "Skunkey" })).toBeInTheDocument();
    expect(within(all).getByRole("list", { name: "Missing in Skunkey" })).toHaveTextContent("Malawi");
    // (Copy for WhatsApp: in Start's place by the picker; no preview)
    expect(within(all).queryByLabelText("WhatsApp summary")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Copy for WhatsApp" }));
    expect(writeText.mock.calls[0][0]).toMatch(/^\*Missing Monkeys \d\d\/\d\d\*\n\nSkunkey: Malawi$/);
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    await user.selectOptions(picker, "Goliath");
    expect(screen.getByRole("heading", { name: "Goliath Troop History" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Session" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "All Missing" })).toBeNull();
});

test("All Troops: Camelot's missing monkeys just counted, names folded away until Show (and counted in WhatsApp)", async () => {
    const user = userEvent.setup();
    localStorage.removeItem("vervetdb-sections-troop");
    const camelot = [21, 22, 23].map((id) => ({ ...base, id, name: `Cam ${id}`, troop: "Camelot", enclosure: "Camelot" }));
    loadMonitoringSessions.mockResolvedValue([
        ...PAST,
        { ...finished(40, "2026-10-28", { 21: false, 22: false, 23: true }), enclosureId: 6 },
    ]);
    render(
        <RecordsPage
            route="records/sections/monitoring"
            monkeys={[...MONKEYS, ...camelot]}
            enclosures={[...ENCLOSURES, place(6, "Camelot", "troop")]}
            staff={EDITOR}
        />
    );
    const all = await screen.findByRole("region", { name: "All Missing" });
    expect(within(all).getByRole("heading", { level: 3, name: /Camelot/ })).toHaveTextContent("Camelot · 2 missing");
    expect(within(all).queryByRole("list", { name: "Missing in Camelot" })).toBeNull();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(screen.getByRole("button", { name: "Copy for WhatsApp" }));
    expect(writeText.mock.calls[0][0]).toMatch(/\nCamelot: 2 missing\nSkunkey: Malawi$/);
    await user.click(within(all).getByRole("button", { name: "Show" }));
    expect(within(all).getByRole("list", { name: "Missing in Camelot" })).toHaveTextContent("Cam 21");
    await user.click(within(all).getByRole("button", { name: "Hide" }));
    expect(within(all).queryByRole("list", { name: "Missing in Camelot" })).toBeNull();
});

test("Sections: Monitoring, Injuries, Deworming, then Feeding", () => {
    render(<RecordsPage route="records/sections" monkeys={MONKEYS} enclosures={ENCLOSURES} staff={EDITOR} />);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toEqual([
        "#records",
        "#records/sections/monitoring",
        "#records/sections/injuries",
        "#records/sections/deworming",
        "#records/sections/feeding",
    ]);
});

test("a whole session: Start (the briefing), the checks and checklist, Finish, then the alerts and the WhatsApp summary", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    startMonitoringSession.mockResolvedValue({
        id: 20, enclosureId: 1, date: today(), status: "in_progress", foodUsed: null, fence: null, waters: null, food: null,
        notes: "", startedBy: "u-1", startedByName: "Sam", startedAt: new Date().toISOString(), finishedAt: null, sightings: [],
    });
    await open();
    // The History: newest first, compact, with ⚠ for a problem
    expect(await screen.findByLabelText("New Monitoring Session")).toHaveValue("Skunkey");
    expect(screen.getByRole("heading", { name: "Skunkey Troop History" })).toBeInTheDocument();
    const history = await screen.findByRole("list", { name: "History" });
    expect(within(history).getAllByRole("listitem")).toHaveLength(3);
    expect(within(history).getAllByRole("button")[0]).toHaveTextContent("26th Oct 2026");
    expect(within(history).getByLabelText("Fence: Low")).toHaveTextContent("⚡️ !");
    // (the troop's monkeys only: Pip, in his introcage, isn't counted)
    expect(within(history).getAllByRole("button")[0]).toHaveTextContent("2 / 3 seen");

    await user.click(screen.getByRole("button", { name: "Start Session" }));
    expect(startMonitoringSession).toHaveBeenCalledWith(1, today());

    // The page's title: the troop's
    expect(await screen.findByRole("heading", { level: 1, name: "Skunkey Monitoring" })).toBeInTheDocument();
    // The briefing: Must See, priority checks, injuries (Update Needed), conditions
    const briefing = await screen.findByRole("region", { name: "Briefing" });
    expect(within(briefing).getByText("Must See")).toBeInTheDocument();
    expect(within(briefing).getByText(/not seen last 2 sessions, last seen 12th Oct$/)).toBeInTheDocument();
    expect(within(briefing).getByText(/Check her weight/)).toBeInTheDocument();
    expect(await within(briefing).findByText(/Eye infection/)).toBeInTheDocument();
    expect(within(briefing).getByText("Update Needed")).toBeInTheDocument();
    expect(await within(briefing).findByText(/Looking thin/)).toBeInTheDocument();

    // After the walk: the checks…
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please choose the Fence, Waters and Food checks.");
    await user.click(within(screen.getByRole("group", { name: "Fence" })).getByRole("button", { name: "Good" }));
    await user.click(within(screen.getByRole("group", { name: "Waters" })).getByRole("button", { name: "Good" }));
    await user.click(within(screen.getByRole("group", { name: "Food" })).getByRole("button", { name: "Good" }));
    // (the checks together in a box, each with a short note; the Introcages and Perimeter ticks)
    const checks = screen.getByRole("region", { name: "Checks" });
    expect(within(screen.getByRole("group", { name: "Waters" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Good", "Low", "Bad"]);
    expect(within(screen.getByRole("group", { name: "Food" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Good", "Low", "Too Much"]);
    expect(within(checks).getByLabelText("Fence note")).toHaveAttribute("maxLength", "50");
    await user.type(within(checks).getByLabelText("Fence note"), "Gate sticking");
    await user.click(within(checks).getByLabelText("Perimeter Check"));
    // (food used: optional, one only, tap again to take it off)
    const used = screen.getByRole("group", { name: "Food (optional)" });
    await user.click(within(used).getByRole("button", { name: "Corn" }));
    await user.click(within(used).getByRole("button", { name: "Seeds" }));
    expect(within(used).getByRole("button", { name: "Seeds" })).toHaveAttribute("aria-pressed", "true");
    expect(within(used).getByRole("button", { name: "Corn" })).toHaveAttribute("aria-pressed", "false");

    // (the checklist's tag: how many sessions, in red)
    const missedTag = within(screen.getByLabelText("Malawi seen").closest("li")).getByText("Not Seen Last 2 Sessions");
    expect(missedTag).toHaveClass("is-danger");

    // …the checklist (introcage monkeys under their introcage), Tick All, untick the missing
    expect(screen.getByRole("heading", { name: "Skunkey B2" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tick All" }));
    expect(screen.getAllByRole("checkbox", { name: / seen$/, checked: true })).toHaveLength(4);
    await user.click(screen.getByLabelText("Malawi seen"));
    await user.click(screen.getByLabelText("Daisy Mae seen"));
    expect(screen.getAllByRole("checkbox", { name: / seen$/, checked: true })).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Checklist" })).toBeInTheDocument();

    // …and an update on Paradise's injury, linked to the session
    addInjuryUpdate.mockImplementation(async (_id, { date, details }) => ({ id: 8, date, details, loggedBy: "u-1" }));
    loadSessionNotes.mockResolvedValue([{ monkeyId: 3, text: "eye almost back to normal", kind: "update", at: "x" }]);
    const paradise = screen.getByLabelText("Paradise seen").closest("li");
    await user.click(within(paradise).getByRole("button", { name: "Add for Paradise" }));
    expect(within(paradise).getByRole("heading", { name: "Add · Paradise" })).toBeInTheDocument();
    // Update · Injury · Condition (Update first, and chosen: she has an injury); it says which injury
    const what = within(paradise).getByRole("group", { name: "What to add" });
    expect(within(what).getAllByRole("button").map((b) => b.textContent)).toEqual(["Update", "Healed", "Injury", "Condition"]);
    expect(within(what).getByRole("button", { name: "Update" })).toHaveAttribute("aria-pressed", "true");
    expect(within(paradise).getByText(/Eye infection · 1st Sep 2026/)).toBeInTheDocument();
    await user.type(within(paradise).getByLabelText("Details"), "eye almost back to normal");
    await user.click(within(paradise).getByRole("button", { name: "Confirm" }));
    expect(addInjuryUpdate).toHaveBeenCalledWith(5, expect.objectContaining({ date: today(), details: "eye almost back to normal", sessionId: 20 }));
    expect(await within(paradise).findByText("eye almost back to normal")).toBeInTheDocument();

    await user.type(screen.getByLabelText("General Notes"), "Raining");
    await user.type(screen.getByLabelText("Maintenance"), "Branches cut");
    finishMonitoringSession.mockImplementation(async (id, { seen, notSeen, ...values }) => ({
        ...finished(id, values.date, Object.fromEntries([...seen.map((m) => [m, true]), ...notSeen.map((m) => [m, false])])),
        ...values,
    }));
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    expect(finishMonitoringSession).toHaveBeenCalledWith(20, {
        date: today(), foodUsed: "seeds", fence: "good", fenceNote: "Gate sticking", waters: "good", watersNote: "", food: "good",
        foodNote: "", introcagesChecked: false, perimeterChecked: true, notes: "Raining", maintenance: "Branches cut",
        seen: [3, 4], notSeen: [2, 1],
    });

    // The alerts, then the summary to copy
    expect(await screen.findByRole("heading", { name: "Monitoring Summary" })).toBeInTheDocument();
    const alerts = screen.getByRole("list", { name: "Alerts" });
    expect(within(alerts).getByText("Malawi not seen last 3 sessions, last seen 12/10")).toBeInTheDocument();
    // (Paradise's injury had an update just now: no alert for it)
    expect(within(alerts).queryByText(/Paradise's injury/)).toBeNull();
    const text = screen.getByLabelText("WhatsApp summary").textContent;
    expect(text).toContain("📋 *Skunkey Monitoring");
    expect(text).toContain("All seen except Daisy Mae (seen 26.10) and Malawi (seen 12.10)");
    expect(text).toContain("⚠️ Malawi not seen for 3 sessions (since 12.10)");
    expect(text).toContain("🐒 Paradise: eye almost back to normal");
    expect(text).toMatch(/^📋 \*Skunkey Monitoring \d\d\.\d\d\*\n_Raining_\n/);
    // (Pip: a priority check, seen: no line for them)
    expect(text).not.toContain("Pip seen");
    expect(text).toMatch(/🥗 good\n💧 good\n⚡️ good \(Gate sticking\)\n☑️ Perimeter checked\n\n🔧 Branches cut$/);
    await user.click(screen.getByRole("button", { name: "Copy for WhatsApp" }));
    expect(writeText).toHaveBeenCalledWith(text);
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    // Done: back to the list, and its title
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { level: 1, name: "Monitoring" })).toBeInTheDocument();
});

test("the same troop twice in a day: asks first", async () => {
    const user = userEvent.setup();
    loadMonitoringSessions.mockResolvedValue([
        { ...finished(30, today(), {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null, startedByName: "Sam" },
        finished(31, today(), { 1: true, 2: true, 3: true, 4: true }),
        ...PAST,
    ]);
    finishMonitoringSession.mockResolvedValue(finished(30, today(), { 1: true, 2: true, 3: true, 4: true }));
    await open();
    await user.click(await screen.findByRole("button", { name: "Continue Session" }));
    for (const [group, word] of [["Fence", "Good"], ["Waters", "Good"], ["Food", "Good"]]) {
        await user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name: word }));
    }
    await user.click(screen.getByRole("button", { name: "Tick All" }));
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Skunkey already has a session on");
    expect(finishMonitoringSession).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save Anyway" }));
    expect(finishMonitoringSession).toHaveBeenCalled();
    expect(await screen.findByText("Session saved")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Skunkey Monitoring" })).toBeInTheDocument();
    // (no update on Paradise's injury since 1 September)
    expect(screen.getByText("Paradise's injury has not been updated since 01/09")).toBeInTheDocument();
});

test("no connection at Finish: nothing lost, kept on the phone until it's saved", async () => {
    const user = userEvent.setup();
    const inProgress = { ...finished(30, "2026-10-30", {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null };
    loadMonitoringSessions.mockResolvedValue([inProgress, ...PAST]);
    finishMonitoringSession.mockRejectedValueOnce(Object.assign(new Error("Couldn't save right now."), { offline: true }));
    const { unmount } = await open();
    await user.click(await screen.findByRole("button", { name: "Continue Session" }));
    for (const [group, word] of [["Fence", "Low"], ["Waters", "Good"], ["Food", "Good"]]) {
        await user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name: word }));
    }
    await user.click(screen.getByRole("checkbox", { name: /Malawi/ }));
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection right now. Everything entered is kept on this phone");
    // (the tab closed, then opened again: all still there)
    unmount();
    await open();
    await user.click(await screen.findByRole("button", { name: "Continue Session" }));
    expect(within(screen.getByRole("group", { name: "Fence" })).getByRole("button", { name: "Low" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("checkbox", { name: /Malawi/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Paradise/ })).not.toBeChecked();
    // (saved: the draft's gone)
    finishMonitoringSession.mockResolvedValue(finished(30, "2026-10-30", { 1: true, 2: false, 3: false, 4: false }));
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    expect(await screen.findByText("Session saved")).toBeInTheDocument();
    expect(localStorage.getItem("vervetdb-monitoring-draft-30")).toBeNull();
});

test("the top: troops at their stages, just a list; maintenance staff can't start one", async () => {
    loadMonitoringSessions.mockResolvedValue([
        { ...finished(30, today(), {}), status: "in_progress", finishedAt: null, startedByName: "Jo", enclosureId: 3 },
        finished(31, today(), { 1: true, 2: false }, { finishedAt: new Date().toISOString(), startedByName: "Sam" }),
        ...PAST,
    ]);
    const { unmount } = await open();
    const top = await screen.findByRole("region", { name: "Troops" });
    expect(top).toHaveTextContent(/Goliath · started .* by Jo/);
    expect(top).toHaveTextContent(/Skunkey · Today · \d\d:\d\d · Sam/);
    // (older sessions aren't recent)
    expect(within(top).queryByText(/26th Oct/)).toBeNull();
    expect(within(top).queryByRole("button")).toBeNull();
    unmount();
    await open({ canSee: true, canAdd: false, userId: "u-2", isAdmin: false });
    await screen.findByRole("list", { name: "History" });
    expect(screen.queryByRole("button", { name: "Start Session" })).toBeNull();
});

test("every monitored troop in one list: in progress, overdue (longest first), the rest, then recent; not the Bandits", async () => {
    const dayAgo = (n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    loadMonitoringSessions.mockResolvedValue([
        { ...finished(40, dayAgo(4), {}), enclosureId: 1 },
        { ...finished(41, dayAgo(5), {}), enclosureId: 3 },
        { ...finished(42, dayAgo(9), {}), enclosureId: 4 },
    ]);
    const inTop = (e) => ({ ...e, section: "Top" });
    render(
        <RecordsPage
            route="records/sections/monitoring"
            monkeys={MONKEYS}
            enclosures={[
                inTop(place(1, "Skunkey", "troop")),
                inTop(place(3, "Goliath", "troop")),
                inTop(place(4, "Royal", "troop")),
                inTop(place(5, "Gismo", "troop")),
                { ...place(6, "Bandits", "troop"), section: "Wild" },
            ]}
            staff={EDITOR}
        />
    );
    const list = await screen.findByRole("list", { name: "Troops" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Gismo · No sessions yet",
        "Royal · 9 days since monitored",
        "Goliath · 5 days since monitored",
        "Skunkey · 4 days ago",
    ]);
    expect(within(list).getAllByLabelText("Overdue")).toHaveLength(3);
    expect(screen.queryByRole("heading", { name: "Overdue" })).toBeNull();
});

test("two injuries: choose which to update or mark Healed; healed leaves the list, with a note in the session", async () => {
    const user = userEvent.setup();
    const injury = (id, description) => ({ id, monkeyId: 3, date: "2026-09-01", description, updates: [], healedOn: null });
    loadCurrentInjuries.mockResolvedValue([injury(5, "Eye infection"), injury(6, "Cut on left arm")]);
    loadMonitoringSessions.mockResolvedValue([{ ...finished(20, today(), {}), status: "in_progress", finishedAt: null, startedBy: "u-1" }, ...PAST]);
    addInjuryUpdate.mockImplementation(async (_id, { date, details }) => ({ id: 8, date, details, loggedBy: "u-1" }));
    setInjuryHealed.mockImplementation(async (id) => ({ ...injury(id, "Cut on left arm"), healedOn: today() }));
    await open();
    await user.click(await screen.findByRole("button", { name: /^Continue/ }));
    const row = () => screen.getByLabelText("Paradise seen").closest("li");
    expect(await within(row()).findByText("2 Injuries")).toBeInTheDocument();
    await user.click(within(row()).getByRole("button", { name: "Add for Paradise" }));

    // Update: on the one chosen
    await user.selectOptions(within(row()).getByLabelText("Injury"), "6");
    await user.type(within(row()).getByLabelText("Details"), "Looking better");
    await user.click(within(row()).getByRole("button", { name: "Confirm" }));
    expect(addInjuryUpdate).toHaveBeenLastCalledWith(6, expect.objectContaining({ date: today(), details: "Looking better", sessionId: 20 }));

    // Healed: notes optional, and that injury only
    await user.click(within(row()).getByRole("button", { name: "Add for Paradise" }));
    await user.click(within(row()).getByRole("button", { name: "Healed" }));
    await user.selectOptions(within(row()).getByLabelText("Injury"), "6");
    await user.click(within(row()).getByRole("button", { name: "Confirm" }));
    expect(addInjuryUpdate).toHaveBeenLastCalledWith(6, expect.objectContaining({ date: today(), details: "Healed", sessionId: 20 }));
    expect(setInjuryHealed).toHaveBeenCalledWith(6, true, today());
    expect(await within(row()).findByText("Injury")).toBeInTheDocument();

    // The last one: with a note, and no drop-down now
    setInjuryHealed.mockImplementation(async (id) => ({ ...injury(id, "Eye infection"), healedOn: today() }));
    await user.click(within(row()).getByRole("button", { name: "Add for Paradise" }));
    await user.click(within(row()).getByRole("button", { name: "Healed" }));
    expect(within(row()).queryByLabelText("Injury")).toBeNull();
    await user.type(within(row()).getByLabelText("Notes (optional)"), "All clear");
    await user.click(within(row()).getByRole("button", { name: "Confirm" }));
    expect(addInjuryUpdate).toHaveBeenLastCalledWith(5, expect.objectContaining({ date: today(), details: "Healed: All clear", sessionId: 20 }));
    await waitFor(() => expect(within(row()).queryByText("Injury")).toBeNull());
});

test("the list: a session entered late shows its own date, and when it was entered", async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000);
    const date = `${twoDaysAgo.getFullYear()}-${String(twoDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(twoDaysAgo.getDate()).padStart(2, "0")}`;
    loadMonitoringSessions.mockResolvedValue([finished(31, date, { 1: true }, { finishedAt: new Date().toISOString(), startedByName: "Sam" })]);
    await open();
    const list = await screen.findByRole("list", { name: "Troops" });
    expect(list).toHaveTextContent(/Skunkey · .* · entered today · Sam/);
});

test("the History: tap a session for its summary again", async () => {
    const user = userEvent.setup();
    loadSessionNotes.mockResolvedValue([{ monkeyId: 3, text: "eye looks sore", kind: "update", at: "x" }]);
    await open();
    const history = await screen.findByRole("list", { name: "History" });
    await user.click(within(history).getAllByRole("button")[0]);
    await waitFor(() => expect(screen.getByLabelText("WhatsApp summary").textContent).toContain("🐒 Paradise: eye looks sore"));
    const text = screen.getByLabelText("WhatsApp summary").textContent;
    expect(text).toContain("📋 *Skunkey Monitoring 26.10*");
    // (as it was then: Malawi last seen before that session)
    expect(text).toContain("All seen except Malawi (seen 12.10)");
    expect(text).toContain("⚡️ low");
    expect(loadSessionNotes).toHaveBeenCalledWith(12);
});

test("an opened History session: Edit, then copy and delete as icons on the right (Edit and delete: admins or whoever ran it)", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    deleteMonitoringSession.mockResolvedValue();
    const { unmount } = await open();
    // (an editor who didn't run it: copy only)
    let history = await screen.findByRole("list", { name: "History" });
    await user.click(within(history).getAllByRole("button")[0]);
    await waitFor(() => expect(screen.getByLabelText("WhatsApp summary")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy for WhatsApp" })).toHaveClass("Monitoring-icon");
    unmount();

    await open({ ...EDITOR, isAdmin: true });
    history = await screen.findByRole("list", { name: "History" });
    await user.click(within(history).getAllByRole("button")[0]);
    await waitFor(() => expect(screen.getByLabelText("WhatsApp summary")).toBeInTheDocument());
    const row = screen.getByRole("button", { name: "Edit" }).closest(".Monitoring-historyActions");
    expect(within(row).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
        "Edit",
        "Copy for WhatsApp",
        "Delete",
    ]);
    await user.click(within(row).getByRole("button", { name: "Copy for WhatsApp" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("📋 *Skunkey Monitoring 26.10*"));
    expect(within(row).getByRole("button", { name: "Copied" })).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Delete" }));
    const ask = screen.getByRole("dialog", { name: "Delete this session?" });
    expect(within(ask).getByRole("button", { name: "Confirm" })).toHaveClass("is-danger");
    await user.click(within(ask).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(deleteMonitoringSession).toHaveBeenCalledWith(12));
});

test("by the troop picker: Continue Session and Cancel Session for your own", async () => {
    const user = userEvent.setup();
    deleteMonitoringSession.mockResolvedValue();
    loadMonitoringSessions.mockResolvedValue([
        { ...finished(30, today(), {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null, startedByName: "Sam" },
        ...PAST,
    ]);
    await open();
    const bar = (await screen.findByRole("button", { name: "Continue Session" })).closest(".SectionsPage-bar");
    expect(within(bar).queryByRole("button", { name: "Start Session" })).toBeNull();
    await user.click(within(bar).getByRole("button", { name: "Cancel Session" }));
    expect(screen.getByText("Cancel this session? It will be deleted.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    expect(deleteMonitoringSession).toHaveBeenCalledWith(30);
    expect(await screen.findByRole("button", { name: "Start Session" })).toBeInTheDocument();
});

test("phones: D&D in the troop picker, and Continue / Cancel without \"Session\", so they fit on one row", async () => {
    const original = window.matchMedia;
    window.matchMedia = (query) => ({ matches: query === "(max-width: 624px)", addEventListener: () => {}, removeEventListener: () => {} });
    try {
        loadMonitoringSessions.mockResolvedValue([
            { ...finished(30, today(), {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null, startedByName: "Sam" },
            ...PAST,
        ]);
        render(
            <RecordsPage
                route="records/sections/monitoring"
                monkeys={MONKEYS}
                enclosures={[...ENCLOSURES, place(5, "D&D", "troop")]}
                staff={EDITOR}
            />
        );
        fireEvent.change(await screen.findByLabelText("New Monitoring Session"), { target: { value: "Skunkey" } });
        expect(await screen.findByRole("button", { name: "Continue" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
        expect(within(screen.getByLabelText("New Monitoring Session")).getByRole("option", { name: /^D&D/ })).toBeInTheDocument();
        // (the checks' notes: hidden until + Note, so they don't take a row each)
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Continue" }));
        const checks = await screen.findByRole("region", { name: "Checks" });
        expect(within(checks).queryByLabelText("Fence note")).toBeNull();
        await user.click(within(checks).getByRole("button", { name: "Add Fence note" }));
        expect(within(checks).getByLabelText("Fence note")).toHaveFocus();
    } finally {
        window.matchMedia = original;
    }
});

test("the +: no Update for a monkey without an injury; a condition saved for the session", async () => {
    const user = userEvent.setup();
    const { addCondition } = await import("./monkeyData");
    addCondition.mockResolvedValue({ id: 9 });
    loadMonitoringSessions.mockResolvedValue([
        { ...finished(30, today(), {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null, startedByName: "Sam" },
        ...PAST,
    ]);
    await open();
    await user.click(await screen.findByRole("button", { name: "Continue Session" }));
    const rox = screen.getByLabelText("Daisy Mae seen").closest("li");
    await user.click(within(rox).getByRole("button", { name: "Add for Daisy Mae" }));
    const what = within(rox).getByRole("group", { name: "What to add" });
    expect(within(what).getAllByRole("button").map((b) => b.textContent)).toEqual(["Injury", "Condition"]);
    expect(within(what).getByRole("button", { name: "Injury" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(what).getByRole("button", { name: "Condition" }));
    await user.type(within(rox).getByLabelText("Condition"), "Scruffy coat");
    await user.click(within(rox).getByRole("button", { name: "Confirm" }));
    expect(addCondition).toHaveBeenCalledWith(2, { date: today(), description: "Scruffy coat", sessionId: 30 });
});

test("Missing: Mark As Seen ticks a monkey off between sessions; it shows in the History and the next briefing", async () => {
    const user = userEvent.setup();
    addSpotSighting.mockImplementation(async (monkeyId, { date, note }) => ({
        id: 7, monkeyId, date, note, loggedBy: "u-1", by: "Sam", at: new Date().toISOString(),
    }));
    startMonitoringSession.mockResolvedValue({
        ...finished(21, today(), {}), status: "in_progress", finishedAt: null, startedBy: "u-1", startedByName: "Sam",
    });
    await open();
    // (Malawi: missed the last 2 sessions)
    const missing = await screen.findByRole("region", { name: "Missing" });
    expect(within(missing).getByText(/Not seen last 2 sessions · last seen 12th Oct$/)).toBeInTheDocument();
    await user.click(within(missing).getByRole("button", { name: "Mark Malawi As Seen" }));
    const form = within(missing).getByRole("group", { name: "Mark Malawi As Seen" });
    expect(within(form).getByLabelText("Seen On")).toHaveValue(today());
    await user.type(within(form).getByLabelText("Note (optional)"), "By the gate");
    await user.click(within(form).getByRole("button", { name: "Confirm" }));
    expect(addSpotSighting).toHaveBeenCalledWith(1, { date: today(), note: "By the gate" });
    // (no longer missing: the box goes; the History has the sighting, newest first)
    await waitFor(() => expect(screen.queryByRole("region", { name: "Missing" })).toBeNull());
    const history = screen.getByRole("list", { name: "History" });
    expect(within(history).getAllByRole("listitem")[0]).toHaveTextContent(/Malawi seen by Sam · By the gate/);
    expect(within(history).getByRole("button", { name: "Delete Malawi's sighting" })).toBeInTheDocument();
    // The next briefing: seen since, and not Must See
    await user.click(screen.getByRole("button", { name: "Start Session" }));
    const briefing = await screen.findByRole("region", { name: "Briefing" });
    expect(within(briefing).getByText("Seen Since Last Session")).toBeInTheDocument();
    expect(within(briefing).queryByText("Must See")).toBeNull();
});

test("Missing: only editors and admins can Mark As Seen", async () => {
    await open({ canSee: true, canAdd: false, userId: "u-2", isAdmin: false });
    const missing = await screen.findByRole("region", { name: "Missing" });
    expect(within(missing).getByText("Malawi")).toBeInTheDocument();
    expect(within(missing).queryByRole("button", { name: /Mark .* As Seen/ })).toBeNull();
});

test("the checklist goes by where monkeys are now; Sickbay's are ticked (seen there), introcage monkeys ticked off by hand but never missing", async () => {
    const user = userEvent.setup();
    const inProgress = { ...finished(31, "2026-10-30", {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null };
    // (Pip, in his introcage, wasn't ticked last session: never missing all the same)
    const past = [finished(12, "2026-10-26", { 1: false, 2: true, 3: true, 4: false }, { fence: "low" }), ...PAST.slice(1)];
    loadMonitoringSessions.mockResolvedValue([inProgress, ...past]);
    finishMonitoringSession.mockResolvedValue(finished(31, "2026-10-30", { 1: true, 2: true, 3: true, 4: false }));
    // (Malawi, missing the last 2 sessions, is in Sickbay; Daisy Mae is staying in Skunkey B2 for now)
    const monkeys = MONKEYS.map((m) =>
        m.id === 1
            ? { ...m, inSickbay: true }
            : m.id === 2
              ? { ...m, stay: { id: 2, introcage: "Skunkey B2", enclosure: "Skunkey" } }
              : m
    );
    render(<RecordsPage route="records/sections/monitoring" monkeys={monkeys} enclosures={ENCLOSURES} staff={EDITOR} />);
    fireEvent.change(await screen.findByLabelText("New Monitoring Session"), { target: { value: "Skunkey" } });
    await user.click(await screen.findByRole("button", { name: "Continue Session" }));
    // (no Must See or Not Seen for a monkey in Sickbay or an introcage: seen every day)
    const briefing = await screen.findByRole("region", { name: "Briefing" });
    expect(within(briefing).queryByText("Must See")).toBeNull();
    expect(within(briefing).queryByText("Not Seen Last Session")).toBeNull();
    const group = (title) =>
        within(screen.getByRole("heading", { level: 3, name: title }).closest(".Monitoring-group"))
            .getAllByRole("checkbox")
            .map((c) => c.getAttribute("aria-label"));
    expect(group("Troop")).toEqual(["Malawi seen", "Paradise seen"]);
    expect(group("Skunkey B2")).toEqual(["Daisy Mae seen", "Pip seen"]);
    const malawi = screen.getByRole("checkbox", { name: "Malawi seen" });
    expect(malawi).toBeChecked();
    expect(malawi).toBeDisabled();
    expect(malawi.closest("li")).toHaveTextContent("In Sickbay");
    expect(malawi.closest("li")).not.toHaveTextContent(/Not Seen Last \d+ Sessions/);
    for (const name of ["Daisy Mae", "Pip"]) {
        const tick = screen.getByRole("checkbox", { name: `${name} seen` });
        expect(tick).not.toBeChecked();
        expect(tick).toBeEnabled();
        expect(tick.closest("li")).not.toHaveTextContent("Not Seen Last Session");
    }
    expect(screen.getAllByRole("checkbox", { name: / seen$/, checked: true })).toHaveLength(1);
    await user.click(screen.getByRole("checkbox", { name: "Paradise seen" }));
    await user.click(screen.getByRole("checkbox", { name: "Daisy Mae seen" }));
    expect(screen.getAllByRole("checkbox", { name: / seen$/, checked: true })).toHaveLength(3);
    for (const name of ["Fence", "Waters", "Food"]) {
        await user.click(within(screen.getByRole("group", { name })).getByRole("button", { name: "Good" }));
    }
    await user.click(screen.getByRole("button", { name: "Finish Session" }));
    await waitFor(() => expect(finishMonitoringSession).toHaveBeenCalled());
    expect(finishMonitoringSession.mock.calls[0][1]).toMatchObject({ seen: [2, 1, 3], notSeen: [4] });
    // (the summary: Pip, unticked in his introcage, isn't "missing")
    await waitFor(() => expect(screen.getByLabelText("WhatsApp summary").textContent).toContain("All seen"));
    expect(screen.getByLabelText("WhatsApp summary").textContent).not.toContain("Pip");
});

test("Mute Alerts: never flagged or listed as missing, but still counted and named as not seen", async () => {
    const user = userEvent.setup();
    // (Malawi, missing the last 2 sessions, is muted: hard to tell apart)
    loadMonitoringFor.mockImplementation(async (ids) => (ids.includes(1) ? { 1: { conditionCheck: false, notes: "", alertsMuted: true } } : {}));
    const inProgress = { ...finished(32, "2026-10-30", {}, { startedBy: "u-1" }), status: "in_progress", finishedAt: null };
    loadMonitoringSessions.mockResolvedValue([inProgress, ...PAST]);
    await open();
    // (no Missing list for her; the History still counts her and names her)
    const history = await screen.findByRole("list", { name: "History" });
    await waitFor(() => expect(loadMonitoringFor).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Missing" })).toBeNull();
    expect(within(history).getAllByRole("listitem")[0]).toHaveTextContent("2 / 3 seen");
    expect(within(history).getAllByRole("listitem")[0]).toHaveTextContent("Not seen: Malawi");
    await user.click(screen.getByRole("button", { name: "Continue Session" }));
    const briefing = await screen.findByRole("region", { name: "Briefing" });
    expect(within(briefing).queryByText("Must See")).toBeNull();
    const malawi = screen.getByRole("checkbox", { name: "Malawi seen" }).closest("li");
    expect(malawi).toHaveTextContent("Muted");
    expect(malawi).not.toHaveTextContent(/Not Seen Last \d+ Sessions/);
});
