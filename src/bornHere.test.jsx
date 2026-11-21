// Born Here: their Arrival Date is their Birth Date (each fills in the other
// in the forms); Condition Received and Area of Origin don't
// fit them (Not Applicable on the Full Profile, left out of the forms)
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MonkeyForm from "./MonkeyForm";
import MonkeyPage from "./MonkeyPage";
import monkeysArr from "./testMonkeys";
import { intakeReport } from "./intakeReport";
import { checkForm, formFromMonkey } from "./monkeyFormChecks";
import { BUILT_IN_DATA, saveMonkey } from "./monkeyData";

vi.mock("./monkeyData", async (importOriginal) => ({
    ...(await importOriginal()),
    BUILT_IN_DATA: { ...(await importOriginal()).BUILT_IN_DATA, monkeys: (await import("./testMonkeys")).default },
    saveMonkey: vi.fn(),
    loadArrivalInfo: vi.fn().mockResolvedValue(""),
    loadNamedBy: vi.fn().mockRejectedValue(new Error("No named_by table")),
    loadRecords: vi.fn().mockResolvedValue([]),
    loadMonkeyWeights: vi.fn().mockResolvedValue([]),
}));

const aroha = monkeysArr.find((m) => m.name === "Aroha");
const field = (label) => screen.getByLabelText(label, { exact: false });
const edit = (extra) =>
    render(
        <MonkeyForm
            monkey={{ id: 7, name: "Little One", sex: "female", chip: "", troop: "Goliath", introcage: null, year: 2025,
                img: [], bio: "", desc: "", birthDate: null, birthDateApprox: false, arrivalCondition: null, ...extra }}
            troops={["Goliath"]} troopIds={{ Goliath: 1 }} enclosures={BUILT_IN_DATA.enclosures}
            enclosuresLive onClose={() => {}} onSaved={() => {}} onDeleted={() => {}}
        />
    );

beforeEach(() => {
    vi.clearAllMocks();
    saveMonkey.mockImplementation(async (values) => ({ ...values, id: 7 }));
});

describe("the form", () => {
    test("choosing Born Here: the birth date fills in the arrival date; no Condition Received", async () => {
        const user = userEvent.setup();
        edit({ arrivalDate: null, arrivalReason: null, birthDate: "2025-12-03" });
        expect(field("Condition Received")).toBeInTheDocument();
        await user.selectOptions(field("Arrival Reason"), "born_here");
        expect(field("Arrival Date")).toHaveValue("2025-12-03");
        expect(screen.queryByLabelText("Condition Received")).toBeNull();
    });

    test("...or the arrival date fills in the birth date; then each changes the other", async () => {
        const user = userEvent.setup();
        edit({ arrivalDate: "2025-11-20", arrivalReason: "orphaned", arrivalCondition: "sick" });
        await user.selectOptions(field("Arrival Reason"), "born_here");
        expect(screen.getByLabelText("Birth Date")).toHaveValue("2025-11-20");
        await user.clear(field("Arrival Date"));
        await user.type(field("Arrival Date"), "2025-11-22");
        expect(screen.getByLabelText("Birth Date")).toHaveValue("2025-11-22");
        await user.clear(screen.getByLabelText("Birth Date"));
        await user.type(screen.getByLabelText("Birth Date"), "2025-11-21");
        expect(field("Arrival Date")).toHaveValue("2025-11-21");
        await user.click(screen.getByRole("button", { name: /Save/ }));
        await waitFor(() => expect(saveMonkey).toHaveBeenCalledTimes(1));
        // (and the condition they had: gone)
        expect(saveMonkey.mock.calls[0][0]).toMatchObject({
            arrivalReason: "born_here", arrivalDate: "2025-11-21", birthDate: "2025-11-21", arrivalCondition: "",
        });
    });

    test("any other reason: the dates are their own", async () => {
        const user = userEvent.setup();
        edit({ arrivalDate: "2025-11-20", arrivalReason: "orphaned", birthDate: "2025-06-01" });
        await user.clear(field("Arrival Date"));
        await user.type(field("Arrival Date"), "2025-11-22");
        expect(screen.getByLabelText("Birth Date")).toHaveValue("2025-06-01");
    });

    test("saving: born here, arrived on their birth date", () => {
        const base = { id: 1, name: "Bub", sex: "", chip: "", troop: "Goliath", year: 2025, img: [], bio: "", desc: "" };
        const form = { ...formFromMonkey({ ...base, birthDate: "2025-12-01", arrivalDate: "2025-12-05", arrivalReason: "born_here", arrivalCondition: "healthy" }) };
        expect(checkForm(form, []).values).toMatchObject({ arrivalDate: "2025-12-01", arrivalCondition: "" });
    });
});

describe("the Full Profile and Monkey Intake", () => {
    test("Not Applicable for what doesn't fit; the arrival date from their birth date", () => {
        render(<MonkeyPage monkey={{ ...aroha, arrivalReason: "born_here", arrivalDate: null, birthDate: "2025-12-03", arrivalCondition: null }} />);
        expect(screen.getByText("Arrival Date").closest("div")).toHaveTextContent("3rd Dec 2025");
        for (const label of ["Condition Received", "Area of Origin"]) {
            expect(screen.getByText(label).closest("div")).toHaveTextContent("Not Applicable");
        }
    });

    test("anyone else: as before", () => {
        render(<MonkeyPage monkey={{ ...aroha, arrivalReason: "orphaned", arrivalCondition: null }} />);
        expect(screen.getByText("Condition Received").closest("div")).toHaveTextContent("Not recorded");
    });

    test("Monkey Intake: Condition Not Applicable", () => {
        const [arrivals] = intakeReport([{ id: 1, name: "Bub", sex: "female", arrivalDate: "2025-12-03", arrivalReason: "born_here", status: "sanctuary" }], 2025);
        expect(arrivals.rows[0]).toMatchObject({ reason: "Born Here", condition: "Not Applicable" });
    });
});
