// Wild (wild-status.sql): the Bandits' status. Move to Sickbay for treatment and
// Release to Wild in the pop-up; each trip in and out (a wild rescue) is an
// arrival and a release in Monkey Intake, Export Records and Year End.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Modal from "./Modal";
import { DEFAULT_FEEDING } from "./feeding";
import { PLACEHOLDER_PHOTO } from "./monkeyFormChecks";
import { STATUS_WORDS, isArchived, isBandit, isWild } from "./monkeyStatus";
import { banditName, intakeReport } from "./intakeReport";
import { banditEvents, exportLists, exportSummary } from "./exportRules";
import { yearGroups } from "./yearEndRules";

const CRUSTY = {
    id: 5, name: "Crusty", sex: "male", species: "vervet", chip: "", troop: "Bandits", introcage: null, enclosure: "Bandits",
    year: 2024, img: [PLACEHOLDER_PHOTO], bio: "", desc: "", feeding: DEFAULT_FEEDING, inSickbay: false, status: "wild",
};
const TRIP = {
    id: 1, monkey: CRUSTY, arrivedOn: "2026-09-20", reason: "injured", condition: "sick",
    details: "Infection, treated in Sickbay", releasedOn: "2026-10-06", releaseDetails: "Back with the Bandits",
};
const SNIP = { id: 2, monkey: CRUSTY, arrivedOn: "2026-11-02", reason: "vasectomy", condition: "healthy", details: "", releasedOn: null, releaseDetails: "" };
const NITA = {
    id: 1, name: "Nita", sex: "female", species: "vervet", troop: "Goliath", status: "sanctuary",
    arrivalDate: "2026-03-01", arrivalReason: "orphaned", arrivalCondition: "healthy",
};

describe("the status", () => {
    test("Wild: in the app's lists, not the Monkey Archive", () => {
        expect(STATUS_WORDS.wild).toBe("Wild");
        expect(isArchived(CRUSTY)).toBe(false);
        expect(isArchived({ status: "released" })).toBe(true);
        expect(isBandit(CRUSTY) && isWild(CRUSTY)).toBe(true);
        expect(isBandit(NITA)).toBe(false);
    });
});

describe("Monkey Intake and Export Records", () => {
    test("each trip: an arrival on the day they came in, a release on the day they went back, as \"Crusty (Bandit)\"", () => {
        const [arrivals, released] = intakeReport([NITA], 2026, {}, [TRIP, SNIP]);
        expect(arrivals.rows.map((r) => r.name)).toEqual(["Nita", banditName(CRUSTY), "Crusty (Bandit)"]);
        expect(arrivals.rows[1]).toMatchObject({ date: "20th September 2026", reason: "Injured", condition: "Sick", notes: "Infection, treated in Sickbay", status: "Wild" });
        expect(arrivals.rows[2]).toMatchObject({ reason: "Vasectomy", condition: "Healthy" });
        expect(released.rows).toEqual([expect.objectContaining({ name: "Crusty (Bandit)", date: "6th October 2026", notes: "Back with the Bandits" })]);
        // (another year: none of them)
        expect(intakeReport([], 2025, {}, [TRIP]).every((l) => l.rows.length === 0)).toBe(true);
    });

    test("the Summary counts them in and out, with their reasons", () => {
        const data = { monkeys: [NITA], rescues: [TRIP, SNIP] };
        const lists = exportLists(2026, data);
        const summary = Object.fromEntries(exportSummary(2026, lists, data).map((g) => [g.title, Object.fromEntries(g.figures)]));
        expect(summary["Monkeys In"]).toMatchObject({ "Arrivals (from outside)": 3, "Total In": 3 });
        expect(summary["Arrivals by Reason"]).toEqual({ Orphaned: 1, Injured: 1, Vasectomy: 1 });
        expect(summary["Monkeys Out"]).toMatchObject({ Released: 1, "Total Out": 1 });
    });
});

describe("an escape to the Bandits (wild-escapes.sql)", () => {
    const SHANEY = { ...CRUSTY, id: 6, name: "Shaney" };
    const ESCAPE = {
        id: 3, monkey: SHANEY, arrivedOn: null, reason: null, condition: null, details: "",
        releasedOn: "2026-06-05", releaseDetails: "Escaped from Skunkey and joined the Bandits", endedAs: "escaped",
    };

    test("Escaped or Missing (not Released), as \"Shaney (Bandit)\"; counted in Monkeys Out", () => {
        const lists = intakeReport([], 2026, {}, [ESCAPE]);
        const list = (id) => lists.find((l) => l.id === id);
        expect(list("released").rows).toHaveLength(0);
        expect(list("arrivals").rows).toHaveLength(0);
        expect(list("gone").rows).toEqual([
            expect.objectContaining({ name: "Shaney (Bandit)", date: "5th June 2026", reason: "Escaped", notes: "Escaped from Skunkey and joined the Bandits" }),
        ]);
        const data = { monkeys: [], rescues: [ESCAPE] };
        const summary = Object.fromEntries(exportSummary(2026, exportLists(2026, data), data).map((g) => [g.title, Object.fromEntries(g.figures)]));
        expect(summary["Monkeys Out"]).toMatchObject({ Released: 0, Escaped: 1, "Total Out": 1 });
    });

    test("Year End: not a release back to the wild", () => {
        const g = yearGroups(
            { monkeys: [{ ...SHANEY, birthDate: null, arrivalDate: null, statusOn: null }], rescues: [{ monkeyId: 6, arrivedOn: null, releasedOn: "2026-06-05", endedAs: "escaped" }], babyCarePlaces: [] },
            2026
        );
        expect(g.released).toHaveLength(0);
        expect(g.arrivals).toHaveLength(0);
    });
});

describe("tracking the Bandits (bandits-tracking.sql)", () => {
    const bandit = (fields) => ({ ...CRUSTY, birthDate: null, arrivalDate: null, statusOn: null, statusFrom: null, joinedWild: false, ...fields });
    const NEWBIE = bandit({ id: 10, name: "Newbie", arrivalDate: "2026-04-02", joinedWild: true });
    const BABY = bandit({ id: 11, name: "Tiny", sex: "female", birthDate: "2026-11-01", birthDateApprox: true });
    const BABY2 = bandit({ id: 12, name: "Dot", birthDate: null, year: 2026 });
    const FOUND = bandit({ id: 13, name: "Old Joe", status: "deceased", statusOn: "2026-08-12", statusFrom: "wild", statusDetails: "Found by the river" });
    const GONE = bandit({ id: 14, name: "Wanda", status: "missing", statusOn: "2026-10-03", statusFrom: "wild" });
    const IN_CARE = bandit({ id: 15, name: "Little Dude", status: "deceased", statusOn: "2026-09-04", statusFrom: "sanctuary", arrivalDate: "2026-09-03", arrivalReason: "injured" });

    test("the sanctuary's lists: no newcomers who joined, nor Bandits found dead or missing in the wild (in care: still counted)", () => {
        const lists = Object.fromEntries(intakeReport([NEWBIE, FOUND, GONE, IN_CARE], 2026).map((l) => [l.id, l.rows.map((r) => r.name)]));
        expect(lists.arrivals).toEqual(["Little Dude"]);
        expect(lists.deceased).toEqual(["Little Dude"]);
        expect(lists.gone).toEqual([]);
    });

    test("the Bandits sheet: joined, born, died and missing in date order (a year-only birth last); the Summary counts them", () => {
        const SHANEY = { ...CRUSTY, id: 6, name: "Shaney" };
        const escape = { id: 9, monkey: SHANEY, arrivedOn: null, releasedOn: "2026-06-05", releaseDetails: "Escaped from Skunkey", endedAs: "escaped" };
        const events = banditEvents(2026, [NEWBIE, BABY, BABY2, FOUND, GONE, IN_CARE], [escape, TRIP]);
        expect(events.map((e) => [e.what, e.monkey.name, e.date])).toEqual([
            ["joined", "Newbie", "2026-04-02"],
            ["joined", "Shaney", "2026-06-05"],
            ["died", "Old Joe", "2026-08-12"],
            ["missing", "Wanda", "2026-10-03"],
            ["born", "Tiny", "2026-11-01"],
            ["born", "Dot", ""],
        ]);
        const data = { monkeys: [], bandits: [NEWBIE, BABY, BABY2, FOUND, GONE, IN_CARE], rescues: [escape, TRIP] };
        const lists = exportLists(2026, data);
        const sheet = lists.find((l) => l.id === "bandits");
        expect(sheet.rows[0]).toMatchObject({ no: "1", date: "2nd April 2026", name: "Newbie", what: "Joined" });
        expect(sheet.rows.at(-1)).toMatchObject({ date: "2026", name: "Dot", what: "Born", details: "Birth year only" });
        expect(sheet.rows.find((r) => r.name === "Tiny").details).toBe("Approx. date");
        const summary = Object.fromEntries(exportSummary(2026, lists, data).map((g) => [g.title, Object.fromEntries(g.figures)]));
        expect(summary.Bandits).toEqual({ Joined: 2, Born: 2, Died: 1, Missing: 1, "Moved to Sickbay": 1 });
    });

    test("Year End: a newcomer who joined isn't an arrival", () => {
        const g = yearGroups({ monkeys: [NEWBIE, IN_CARE], rescues: [], babyCarePlaces: [] }, 2026);
        expect(g.arrivals.map((m) => m.name)).toEqual(["Little Dude"]);
    });
});

describe("Year End", () => {
    test("the trips are arrivals and releases (never orphan arrivals)", () => {
        const yearCrusty = { ...CRUSTY, birthDate: null, arrivalDate: null, arrivalReason: null, statusOn: null, photo: null };
        const facts = {
            monkeys: [{ ...NITA, year: 2026, birthDate: null }, yearCrusty],
            rescues: [{ monkeyId: 5, arrivedOn: "2026-09-20", reason: "injured", releasedOn: "2026-10-06" }],
            babyCarePlaces: [],
        };
        const g = yearGroups(facts, 2026);
        expect(g.arrivals.map((m) => [m.name, m.arrivalDate, m.arrivalReason])).toEqual([
            ["Nita", "2026-03-01", "orphaned"],
            ["Crusty", "2026-09-20", "injured"],
        ]);
        expect(g.released.map((m) => [m.name, m.statusOn])).toEqual([["Crusty", "2026-10-06"]]);
        expect(g.orphans.map((m) => m.name)).not.toContain("Crusty");
    });
});

describe("the pop-up's Quick Actions", () => {
    const open = (monkey, props) =>
        render(<Modal isModalOpen monkey={monkey} onClose={() => {}} handlePrevNext={() => {}} onWhereabouts={vi.fn()} {...props} />);
    const quickActions = () => userEvent.click(screen.getByRole("button", { name: "Quick Actions" }));

    test("a Wild Bandit: Move to Sickbay asks the date, reason, condition and details (an arrival into care)", async () => {
        const onBringIn = vi.fn().mockResolvedValue();
        open(CRUSTY, { onBringIn });
        await quickActions();
        expect(screen.getAllByRole("button", { name: "Move to Sickbay" })).toHaveLength(1);
        await userEvent.click(screen.getByRole("button", { name: "Move to Sickbay" }));
        expect(screen.getByLabelText("Date Moved")).toBeInTheDocument();
        const reason = screen.getByLabelText("Reason");
        expect([...reason.options].map((o) => o.textContent)).toEqual(["Injured", "Vasectomy"]);
        // (Condition Received needed first)
        expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
        await userEvent.selectOptions(reason, "vasectomy");
        await userEvent.selectOptions(screen.getByLabelText("Condition Received"), "healthy");
        await userEvent.type(screen.getByLabelText("Details (optional)"), "Snip day");
        expect(screen.getByText("Crusty goes to Sickbay, In Sanctuary until Release to Bandits.")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onBringIn).toHaveBeenCalledTimes(1));
        expect(onBringIn.mock.calls[0][1]).toEqual({
            date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            reason: "vasectomy",
            condition: "healthy",
            details: "Snip day",
        });
        // (saved: the form closes)
        await waitFor(() => expect(screen.queryByLabelText("Reason")).toBeNull());
    });

    test("a Bandit in care: Release to Bandits (back to Wild), not Return", async () => {
        const onRelease = vi.fn().mockResolvedValue();
        open({ ...CRUSTY, status: "sanctuary", inSickbay: true, sickbaySince: "2026-11-02" }, { onRelease });
        await quickActions();
        expect(screen.queryByRole("button", { name: /^Return to/ })).toBeNull();
        expect(screen.queryByRole("button", { name: "Move to Sickbay" })).toBeNull();
        await userEvent.click(screen.getByRole("button", { name: "Release to Bandits" }));
        expect(screen.getByText("Crusty goes back to the Bandits, as Wild.")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onRelease).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.queryByLabelText("Date Released")).toBeNull());
    });

    test("a problem saving says so, and keeps the form", async () => {
        const onBringIn = vi.fn().mockRejectedValue(new Error("Please run supabase/wild-status.sql first."));
        open(CRUSTY, { onBringIn });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Sickbay" }));
        await userEvent.selectOptions(screen.getByLabelText("Condition Received"), "injured");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("wild-status.sql");
        expect(within(screen.getByRole("dialog")).getByLabelText("Date Moved")).toBeInTheDocument();
    });
});
