// A monkey's next deworming: the first one coming up that they're part of
import { nextDeworming } from "./nextDeworming";

const TODAY = "2026-12-20";
const ENCLOSURES = [
    { id: 4, name: "Gismo", type: "troop", parentId: null, section: "Top", sortOrder: 1 },
    { id: 5, name: "Gismo A", type: "introcage", parentId: 4, section: "Top", sortOrder: 1 },
];
const base = { troop: "Gismo", enclosure: "Gismo", introcage: null, introcageType: null, year: 2016 };
const PIP = { ...base, id: 1, name: "Pip" };
const REX = { ...base, id: 2, name: "Rex" };
const CAGED = { ...base, id: 3, name: "Ivy", introcage: "Gismo A", introcageType: "introcage" };
const BABY = { ...base, id: 4, name: "Bean", year: 2026 };
const event = (title, startsOn) => ({ uid: title + startsOn, title, startsOn });
let sheetId = 0;
const sheet = (session, startDate, ids, extra = {}) => ({
    id: ++sheetId, groupKey: "troop:4", groupName: "Gismo Troop", session, startDate, startedOn: startDate, status: "approved", differentSchedule: [],
    lines: ids.map((monkeyId) => ({ id: monkeyId, monkeyId, kind: "list", medication: "Panacur", dose: "1/2 tsp", days: 3, doses: {} })), ...extra,
});
const ready = (session, startDate, ids, extra) => sheet(session, startDate, ids, { status: "ready", startedOn: null, ...extra });
const next = (monkey, events = [], sheets = []) =>
    nextDeworming(monkey, { monkeys: [PIP, REX, CAGED, BABY], enclosures: ENCLOSURES, events, sheets, today: TODAY });

test("a 6-Month is every adult's: Outlook's date", () => {
    expect(next(PIP, [event("Gismo 6m deworming", "2027-01-11")])).toEqual({ date: "2027-01-11", words: "6-Month", estimated: false });
});

test("a 3-Month in the troop only has chosen monkeys: on past it to the next 6-Month, until they're on its list", () => {
    const events = [event("Gismo 3m deworming", "2027-01-11")];
    expect(next(PIP, events)).toEqual({ date: "2027-04-11", words: "6-Month", estimated: true });
    // (both in Outlook: the 6-Month's own date)
    expect(next(PIP, [...events, event("Gismo 6m deworming", "2027-04-12")])).toMatchObject({ date: "2027-04-12", estimated: false });
    const list = [ready("3_month", "2027-01-11", [1])];
    expect(next(PIP, events, list)).toEqual({ date: "2027-01-11", words: "3-Month", estimated: false });
    expect(next(REX, events, list)).toMatchObject({ words: "6-Month", estimated: true });
});

test("a 3-Month F/U: the 3-Month's monkeys", () => {
    const events = [event("Gismo 3m deworming", "2026-12-07"), event("Gismo 3m F/U deworming", "2026-12-23"), event("Gismo 6m deworming", "2027-03-08")];
    const done = [sheet("3_month", "2026-12-07", [1])];
    expect(next(PIP, events, done)).toMatchObject({ date: "2026-12-23", words: "3-Month F/U" });
    expect(next(REX, events, done)).toMatchObject({ date: "2027-03-08", words: "6-Month" });
});

test("a 3-Month F/U isn't matched to the 3-Month before last", () => {
    const events = [event("Gismo 3m deworming", "2027-01-11"), event("Gismo 3m F/U deworming", "2027-01-27"), event("Gismo 6m deworming", "2027-04-12")];
    expect(next(PIP, events, [sheet("3_month", "2026-07-06", [1])])).toMatchObject({ date: "2027-04-12", words: "6-Month" });
});

test("a custom list they're on counts too", () => {
    const list = [ready("custom", "2026-12-28", [2], { groupKey: "custom:1", groupName: "Full Moon Deworming" })];
    const events = [event("Gismo 6m deworming", "2027-01-11")];
    expect(next(REX, events, list)).toMatchObject({ date: "2026-12-28", words: "Full Moon Deworming" });
    expect(next(PIP, events, list)).toMatchObject({ date: "2027-01-11", words: "6-Month" });
});

test("under 3: none due, unless they're on a list", () => {
    const events = [event("Gismo 6m deworming", "2027-01-11")];
    expect(next(BABY, events)).toEqual({ tooYoung: true });
    expect(next(BABY, events, [ready("6_month", "2027-01-11", [1, 4])])).toMatchObject({ date: "2027-01-11", words: "6-Month" });
});

test("an introcage adult: every session of their section's", () => {
    expect(next(CAGED, [event("Top IC 3m deworming", "2027-01-18")])).toEqual({ date: "2027-01-18", words: "3-Month", estimated: false });
});

test("nothing coming up, and one missed: overdue; nothing known: null", () => {
    expect(next(PIP, [event("Gismo 6m deworming", "2026-12-14")])).toEqual({ date: "2026-12-14", words: "6-Month", estimated: false, late: true });
    expect(next(PIP)).toBeNull();
    // (nor for a monkey with no deworming group)
    expect(next({ ...PIP, id: 9, troop: "Elsewhere" })).toBeNull();
});
