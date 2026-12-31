// Introcage stays: a monkey staying in an introcage for a while (its home
// doesn't change). Where it counts as "now" and where as "home", and the
// pop-up's Move to Introcage / Return.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Modal from "./Modal";
import MonkeyCard from "./MonkeyCard";
import { DEFAULT_FEEDING, amSummary } from "./feeding";
import { PLACEHOLDER_PHOTO } from "./monkeyFormChecks";
import enclosuresArr from "./enclosuresArr";
import { FOSTER_INTROCAGES, awayFrom, introcageMonkeys, residents, stayChoices, troopMonkeys } from "./enclosures";
import { monitoringGroups } from "./monitoring";
import { signFor } from "./introcageSigns";
import { currentIntrocage, staying } from "./places";
import { toDatabaseRow } from "./monkeyData";

const byName = (name, type = "introcage") => enclosuresArr.find((e) => e.name === name && e.type === type);
const stayIn = (name, extra = {}) => {
    const cage = byName(name);
    const parent = enclosuresArr.find((e) => e.id === cage.parentId);
    return { id: cage.id, introcage: cage.name, enclosure: parent.name, since: "2026-10-16", note: "", ...extra };
};
const base = {
    sex: "female", chip: "1", year: 2015, img: [PLACEHOLDER_PHOTO], bio: "", desc: "",
    feeding: DEFAULT_FEEDING, inSickbay: false, stay: null,
};
// Pip: Gismo troop, staying in Gismo A. Nita: lives in Gismo A. Rocio:
// lives in Gismo C, staying in Gismo A. Ziggy: Gismo troop, at home.
const pip = { ...base, id: 1, name: "Pip", troop: "Gismo", introcage: null, introcageType: null, enclosure: "Gismo", stay: stayIn("Gismo A") };
const nita = { ...base, id: 2, name: "Nita", troop: null, introcage: "Gismo A", introcageType: "introcage", enclosure: "Gismo" };
const rocio = { ...base, id: 3, name: "Rocio", troop: null, introcage: "Gismo C", introcageType: "introcage", enclosure: "Gismo", stay: stayIn("Gismo A") };
const ziggy = { ...base, id: 4, name: "Ziggy", troop: "Gismo", introcage: null, introcageType: null, enclosure: "Gismo" };
const MONKEYS = [pip, nita, rocio, ziggy];

describe("home and now", () => {
    test("where it is now: its stay, or its home introcage", () => {
        expect(staying(pip)).toBe("Gismo A");
        expect(currentIntrocage(pip)).toBe("Gismo A");
        expect(currentIntrocage(nita)).toBe("Gismo A");
        expect(currentIntrocage(ziggy)).toBe(null);
    });

    test("an introcage's monkeys now: those living there and those staying", () => {
        expect(residents(byName("Gismo A"), MONKEYS).map((m) => m.name)).toEqual(["Nita", "Pip", "Rocio"]);
        // (Rocio lives in Gismo C, but is away)
        expect(residents(byName("Gismo C"), MONKEYS)).toEqual([]);
        expect(awayFrom(byName("Gismo C"), MONKEYS).map((m) => m.name)).toEqual(["Rocio"]);
    });

    test("the troop keeps a troop monkey who is staying in an introcage", () => {
        expect(troopMonkeys(byName("Gismo", "troop"), MONKEYS).map((m) => m.name)).toEqual(["Pip", "Ziggy"]);
    });

    test("the Monitoring Sheet goes by home: Pip still in the troop list", () => {
        const groups = monitoringGroups(MONKEYS, "Gismo", new Date(2026, 9, 16));
        expect(groups[0].monkeys.map((m) => m.name)).toEqual(["Pip", "Ziggy"]);
    });

    test("a visitor from another enclosure is listed with the enclosure it's staying in", () => {
        const visitor = { ...ziggy, id: 5, name: "Visitor", troop: "Goliath", enclosure: "Goliath", stay: stayIn("Gismo D") };
        expect(introcageMonkeys(byName("Gismo", "troop"), [visitor]).map((m) => m.name)).toEqual(["Visitor"]);
    });

    test("the Introcage Sign has who's there now", () => {
        const sign = signFor(byName("Gismo A"), MONKEYS, enclosuresArr, new Date(2026, 9, 16));
        expect(sign.monkeys.map((m) => m.name).sort()).toEqual(["Nita", "Pip", "Rocio"]);
    });

    test("the AM Plates List feeds them where they are now", () => {
        const top = amSummary(MONKEYS, enclosuresArr).find((g) => g.title === "Top Section");
        expect(top.rows).toEqual(["Nita/Pip/Rocio x3"]);
    });
});

describe("where it can stay", () => {
    test("its own enclosure's introcages first, then the others; not its home or where it is", () => {
        const choices = stayChoices(rocio, enclosuresArr);
        const own = choices.filter((c) => c.own).map((c) => c.name);
        expect(own).toEqual(["Gismo D"]);
        expect(choices.length).toBeGreaterThan(own.length);
        expect(choices.every((c) => !["Gismo A", "Gismo C"].includes(c.name))).toBe(true);
    });

    test("a troop monkey: only its own enclosure's introcages", () => {
        expect(stayChoices(ziggy, enclosuresArr).every((c) => c.own && c.enclosure === "Gismo")).toBe(true);
        expect(stayChoices(ziggy, enclosuresArr).map((c) => c.name)).toEqual(["Gismo A", "Gismo C", "Gismo D"]);
    });

    test("none for a Bachelor Block monkey (its own introcage or Sickbay only)", () => {
        const bachelor = { ...base, troop: null, introcage: "Bachelor Block A", introcageType: "introcage", enclosure: "Bachelor Block" };
        expect(stayChoices(bachelor, enclosuresArr)).toEqual([]);
    });

    test("a Baby Care baby: the foster-mum introcages only (none its own)", () => {
        const baby = { ...base, troop: null, introcage: "Dreamland", introcageType: "area", enclosure: "Baby Care", stay: null };
        const choices = stayChoices(baby, enclosuresArr);
        expect(choices.map((c) => c.name).sort()).toEqual([...FOSTER_INTROCAGES].sort());
        expect(choices.every((c) => !c.own)).toBe(true);
        expect(choices.map((c) => c.name)).not.toContain("Gismo B");
        // (staying in one already: not offered again)
        expect(stayChoices({ ...baby, stay: { id: byName("Gismo A").id, introcage: "Gismo A" } }, enclosuresArr).map((c) => c.name)).not.toContain("Gismo A");
    });

    test("none for the other new arrivals (Quarantine, Sickbay) or the Bandits", () => {
        const arrival = { ...base, troop: null, introcage: "Quarantine", introcageType: "area", enclosure: "Quarantine" };
        expect(stayChoices(arrival, enclosuresArr)).toEqual([]);
        expect(stayChoices({ ...base, troop: "Bandits", introcage: null }, enclosuresArr)).toEqual([]);
    });

    test("a move to that introcage in Edit ends the stay", () => {
        const row = toDatabaseRow({ ...rocio, introcageId: rocio.stay.id }, {});
        expect(row).toMatchObject({ introcage_id: rocio.stay.id, stay_introcage_id: null });
        expect(toDatabaseRow({ ...rocio, introcageId: byName("Gismo C").id }, {})).not.toHaveProperty("stay_introcage_id");
    });
});

describe("the pop-up", () => {
    const open = (monkey, onWhereabouts = vi.fn().mockResolvedValue()) => {
        render(
            <Modal
                isModalOpen
                monkey={monkey}
                onClose={() => {}}
                handlePrevNext={() => {}}
                onWhereabouts={onWhereabouts}
                stayChoices={stayChoices(monkey, enclosuresArr)}
            />
        );
        return onWhereabouts;
    };
    const quickActions = () => userEvent.click(screen.getByRole("button", { name: "Quick Actions" }));

    test("a Baby Care baby: Move to Introcage, each enclosure's introcages under its name; Return to Baby Care", async () => {
        const baby = { ...base, troop: null, introcage: "Dreamland", introcageType: "area", enclosure: "Baby Care", stay: null };
        const { unmount } = render(
            <Modal isModalOpen monkey={baby} onClose={() => {}} handlePrevNext={() => {}} onWhereabouts={vi.fn()} stayChoices={stayChoices(baby, enclosuresArr)} />
        );
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        const select = screen.getByLabelText("Introcage");
        expect(within(select).getByRole("group", { name: "Gismo" })).toBeInTheDocument();
        expect(within(select).queryByRole("group", { name: "Other Enclosures" })).not.toBeInTheDocument();
        unmount();
        const staying = { ...baby, stay: { id: byName("Gismo A").id, introcage: "Gismo A" } };
        render(<Modal isModalOpen monkey={staying} onClose={() => {}} handlePrevNext={() => {}} onWhereabouts={vi.fn()} stayChoices={stayChoices(staying, enclosuresArr)} />);
        await quickActions();
        expect(screen.getByRole("button", { name: "Return to Baby Care" })).toBeInTheDocument();
    });

    test("Move to Introcage: which one (its own enclosure's), the date, a note, and Fed By (Sickbay to start with)", async () => {
        const saved = open({ ...ziggy, stay: null });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        const select = screen.getByLabelText("Introcage");
        expect(within(select).getByRole("group", { name: "Gismo" })).toBeInTheDocument();
        // (a troop monkey: only its own enclosure's introcages)
        expect(within(select).queryByRole("group", { name: "Other Enclosures" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
        expect(screen.getByLabelText("Fed By")).toHaveValue("sickbay");
        expect(screen.queryByText(/will be on the AM Plates List/)).not.toBeInTheDocument();
        await userEvent.selectOptions(select, "Gismo A");
        await userEvent.type(screen.getByLabelText("Reason (optional)"), "integration");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
        expect(saved.mock.calls[0][1]).toEqual({
            at: "introcage", introcageId: byName("Gismo A").id, since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), note: "integration",
            fedBy: "sickbay",
        });
    });

    test("fed by Mainfeed instead: a reminder it's on the AM Plates List", async () => {
        const saved = open({ ...ziggy, stay: null });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        await userEvent.selectOptions(screen.getByLabelText("Introcage"), "Gismo A");
        await userEvent.selectOptions(screen.getByLabelText("Fed By"), "Mainfeed");
        expect(screen.getByText(/will be on the AM Plates List while in an introcage/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(saved.mock.calls[0][1]).toMatchObject({ fedBy: "localTeam" }));
    });

    test("an introcage monkey keeps its own feeding (no Fed By to choose)", async () => {
        open({ ...nita });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        expect(screen.queryByLabelText("Fed By")).not.toBeInTheDocument();
    });

    test("staying: a teal pill, where and since when, and its feeding", () => {
        open({ ...pip, stay: stayIn("Gismo A", { note: "integration" }) });
        expect(screen.getByText("In", { selector: "li", exact: false })).toHaveClass("is-stay");
        expect(screen.getByText("Gismo A (home: Gismo Troop) · Since 16th Oct 2026 · integration")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Feeding" })).toBeInTheDocument();
    });

    test("Return to Troop from a stay: no choices, just a check, then home", async () => {
        const saved = open(pip);
        await quickActions();
        // (another introcage: its own button)
        expect(screen.getByRole("button", { name: "Move to Introcage" })).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Return to Troop" }));
        expect(screen.queryByLabelText("Return To")).not.toBeInTheDocument();
        expect(screen.getByText("Return Pip to Gismo Troop?")).toBeInTheDocument();
        expect(saved).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Confirm" })).toHaveClass("is-confirm");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), { at: "home", since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), note: "" }));
    });

    test("Cancel: stays where it is", async () => {
        const saved = open(pip);
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Return to Troop" }));
        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(saved).not.toHaveBeenCalled();
    });

    test("Return from Sickbay asks where to: home, or an introcage of its enclosure (a stay there)", async () => {
        const saved = open({ ...ziggy, inSickbay: true });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Return to Troop" }));
        expect(within(screen.getByLabelText("Return To")).getAllByRole("option").map((o) => o.textContent)).toEqual([
            "Gismo Troop (Home)", "Gismo A", "Gismo C", "Gismo D",
        ]);
        await userEvent.selectOptions(screen.getByLabelText("Return To"), "Gismo D");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
        expect(saved.mock.calls[0][1]).toMatchObject({ at: "introcage", introcageId: byName("Gismo D").id });
    });

    test("Move to Sickbay while staying (one place at a time)", async () => {
        open(pip);
        await quickActions();
        expect(screen.getByRole("button", { name: "Move to Sickbay" })).toBeInTheDocument();
    });

    test("introcage to introcage: a new move, not to where it is already", async () => {
        const onWhereabouts = open(rocio);
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        const select = screen.getByLabelText("Introcage");
        expect(within(select).queryByRole("option", { name: "Gismo A" })).not.toBeInTheDocument();
        await userEvent.selectOptions(select, "Gismo D");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onWhereabouts).toHaveBeenCalled());
        expect(onWhereabouts.mock.calls[0][1]).toEqual({
            at: "introcage", introcageId: byName("Gismo D").id, since: expect.not.stringMatching("2026-10-16"), note: "",
        });
    });

    test("Correction: starts with that move's own date and reason, and says it's a correction", async () => {
        const onWhereabouts = open({ ...pip, stay: stayIn("Gismo A", { note: "with Poppy" }) });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        await userEvent.selectOptions(screen.getByLabelText("Introcage"), "Gismo C");
        const tick = screen.getByLabelText("Correction (wrong place chosen)");
        await userEvent.click(tick);
        expect(screen.getByLabelText("Date Moved")).toHaveValue("2026-10-16");
        expect(screen.getByLabelText("Reason (optional)")).toHaveValue("with Poppy");
        // (unticked: a new move again)
        await userEvent.click(tick);
        expect(screen.getByLabelText("Reason (optional)")).toHaveValue("");
        await userEvent.click(tick);
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() =>
            expect(onWhereabouts).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), {
                at: "introcage", introcageId: byName("Gismo C").id, since: "2026-10-16", note: "with Poppy", correct: true,
            })
        );
    });

    test("Correction: should have been Sickbay", async () => {
        const onWhereabouts = open(pip);
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Sickbay" }));
        await userEvent.click(screen.getByLabelText("Correction (wrong place chosen)"));
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onWhereabouts.mock.calls[0][1]).toEqual({ at: "sickbay", since: "2026-10-16", note: "", correct: true }));
    });

    test("Correction from Sickbay: only once an introcage is chosen, never for going home", async () => {
        const onWhereabouts = open({ ...pip, stay: null, inSickbay: true, sickbaySince: "2026-10-12", sickbayNote: "thin" });
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Return to Troop" }));
        expect(screen.queryByLabelText("Correction (wrong place chosen)")).not.toBeInTheDocument();
        await userEvent.selectOptions(screen.getByLabelText("Return To"), "Gismo A");
        await userEvent.click(screen.getByLabelText("Correction (wrong place chosen)"));
        expect(screen.getByLabelText("Date Moved")).toHaveValue("2026-10-12");
        // (home after all: an ordinary return, from today)
        await userEvent.selectOptions(screen.getByLabelText("Return To"), "");
        expect(screen.getByLabelText("Date Moved")).not.toHaveValue("2026-10-12");
        await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onWhereabouts.mock.calls[0][1]).toEqual({ at: "home", since: expect.any(String), note: "" }));
    });

    test("from home: no Correction, there's no move to put right", async () => {
        open(ziggy);
        await quickActions();
        await userEvent.click(screen.getByRole("button", { name: "Move to Introcage" }));
        expect(screen.queryByLabelText("Correction (wrong place chosen)")).not.toBeInTheDocument();
    });
});

test("the card's badge says where it's staying", () => {
    render(<MonkeyCard name="Pip" sex="female" year={2015} troop="Gismo" stayingIn="Gismo A" img="x.jpg" onClick={() => {}} />);
    expect(screen.getByRole("button", { name: /staying in Gismo A/ })).toBeInTheDocument();
    expect(screen.getByText("In Gismo A")).toBeInTheDocument();
});
