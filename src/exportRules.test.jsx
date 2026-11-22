// Export Records (Admin Dashboard → Records → Export Records): a year's
// records as one Excel file, with a Summary
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EXPORT_SHEETS, exportLists, exportSummary, exportYears } from "./exportRules";
import { summaryRows } from "./exportExcel";
import ExportRecords from "./ExportRecords";
import { loadExport } from "./exportData";

vi.mock("./exportData", () => ({ loadExport: vi.fn() }));

const m = (id, name, more = {}) => ({ id, name, sex: "female", year: null, birthDate: null, arrivalDate: null, arrivalReason: null, status: "sanctuary", statusOn: null, troop: null, ...more });
const DATA = {
    monkeys: [
        m(1, "Masko", { arrivalDate: "2026-10-03", arrivalReason: "orphaned", birthDate: "2026-09-20", arrivalPlaceId: 90, arrivalCondition: "good" }),
        m(2, "Mabel", { arrivalDate: "2026-03-01", arrivalReason: "injured", year: 2012 }),
        m(3, "Pip", { arrivalDate: "2026-11-02", arrivalReason: "born_here", birthDate: "2026-11-02", troop: "Goliath", sex: "male" }),
        m(4, "Rex", { status: "released", statusOn: "2026-06-10", troop: "H&B" }),
        m(5, "Old Tom", { status: "deceased", statusOn: "2026-05-01", troop: "Goliath" }),
        m(6, "Wanderer", { status: "missing", statusOn: "2026-07-01", troop: "Skunkey" }),
        // (arrived another year)
        m(7, "Fern", { arrivalDate: "2025-12-30", arrivalReason: "orphaned", year: 2025, arrivalPlaceId: 90 }),
    ],
    notes: {},
    babyCarePlaces: [90],
    vetVisits: [
        { monkeyId: 2, date: "2026-03-02", practice: "serala", practiceOther: "", reason: "assessment", details: "X-ray", loggedByName: "Sam" },
        { monkeyId: 5, date: "2026-04-20", practice: "other", practiceOther: "Dr Who", reason: "euthanasia", details: "", loggedByName: "Jo", monkey: { name: "Old Tom" } },
    ],
    vasectomies: [
        { monkeyId: 4, date: "2026-02-01", vet: "on_site", vetOther: "", details: "", loggedByName: "Sam" },
        { monkeyId: 4, date: "2025-02-01", vet: "serala", vetOther: "", details: "", loggedByName: "Sam" },
    ],
    microchips: [{ monkeyId: 1, date: "2026-10-05", number: "1011", note: "Left shoulder", loggedByName: "Sam" }],
};

test("the years: from 2026, newest first", () => {
    expect(exportYears(new Date(2026, 10, 22))).toEqual([2026]);
    expect(exportYears(new Date(2028, 0, 2))).toEqual([2028, 2027, 2026]);
});

test("a sheet each: Intake's four, Orphan Arrivals, Born On Site, Vet Visits, Vasectomies, Microchips (the year's only)", () => {
    const lists = exportLists(2026, DATA);
    expect(lists.map((l) => l.id)).toEqual(EXPORT_SHEETS.map((s) => s.id));
    const rows = (id) => lists.find((l) => l.id === id).rows;
    expect(rows("arrivals").map((r) => r.name)).toEqual(["Mabel", "Masko", "Pip"]);
    expect(rows("orphans")).toEqual([expect.objectContaining({ name: "Masko", reason: "Orphaned" })]);
    expect(rows("bornHere")).toEqual([expect.objectContaining({ name: "Pip", sex: "M", troop: "Goliath" })]);
    expect(rows("vetVisits").map((r) => [r.name, r.practice, r.reason])).toEqual([
        ["Mabel", "Serala Animal Clinic", "Assessment"],
        ["Old Tom", "Dr Who", "Euthanasia"],
    ]);
    expect(rows("vasectomies").map((r) => [r.name, r.vet])).toEqual([["Rex", "On Site"]]);
    expect(rows("microchips")).toEqual([expect.objectContaining({ name: "Masko", chip: "1011", details: "Left shoulder" })]);
});

test("the Summary: in, by reason, out, the change, and Meds & Sickbay", () => {
    const lists = exportLists(2026, DATA);
    const summary = Object.fromEntries(exportSummary(2026, lists, DATA).map((g) => [g.title, Object.fromEntries(g.figures)]));
    expect(summary["Monkeys In"]).toEqual({ "Arrivals (from outside)": 2, "Born On Site": 1, "Total In": 3 });
    expect(summary["Arrivals by Reason"]).toEqual({ Orphaned: 1, Injured: 1 });
    expect(summary["Monkeys Out"]).toEqual({ Released: 1, Deceased: 1, Escaped: 0, Missing: 1, "Total Out": 3 });
    expect(summary.Change).toEqual({ "In minus Out": 0 });
    expect(summary["Meds & Sickbay"]).toEqual({
        "Vet Visits": 2,
        "   Assessment": 1,
        "   Euthanasia": 1,
        Vasectomies: 1,
        "   On Site": 1,
        "   At a Vet": 0,
        Microchips: 1,
    });
    // (the Excel sheet: the title, then each group's heading and its numbers)
    const rows = summaryRows(exportSummary(2026, lists, DATA), 2026, "22nd November 2026");
    expect(rows[0][0].value).toBe("VMF Records 2026");
    expect(rows.find((r) => r[0]?.value === "Total In")[1]).toMatchObject({ value: 3, type: Number });
});

test("the page: the year, each sheet ticked with its count, the Summary's numbers", async () => {
    loadExport.mockResolvedValue(DATA);
    const user = userEvent.setup();
    render(<ExportRecords />);
    const summary = await screen.findByRole("region", { name: /Summary/ });
    expect(within(summary).getByText("Total In").nextSibling).toHaveTextContent("3");
    const sheets = screen.getByRole("group", { name: /Sheets/ });
    const orphans = within(sheets).getByRole("checkbox", { name: /Orphan Arrivals/ });
    expect(orphans).toBeChecked();
    expect(orphans.closest("label")).toHaveTextContent("Orphan Arrivals1");
    await user.click(orphans);
    expect(orphans).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Download Excel" })).toBeEnabled();
    // the Summary's a choice too, first; nothing ticked, nothing to download
    const boxes = within(sheets).getAllByRole("checkbox");
    expect(boxes[0]).toHaveAccessibleName("Summary");
    expect(boxes[0]).toBeChecked();
    for (const box of boxes) if (box.checked) await user.click(box);
    expect(screen.getByRole("button", { name: "Download Excel" })).toBeDisabled();
});
