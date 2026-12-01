// Export Records (Admin Dashboard → Records → Export Records): one calendar
// year's records as one Excel file, a sheet (tab) each, monkeys who've left
// included. Each list as Monkey Intake's ({ id, title, sheet, none, columns,
// rows }), every value as text:
//   Arrivals, Released, Deceased, Escaped or Missing   Monkey Intake's
//   Orphan Arrivals   Year End's rule (yearEndRules.js isOrphanArrival)
//   Born On Site      Born Here, born in the year
//   Vet Visits, Vasectomies, Microchips   Meds & Sickbay's
//   Bandits           the wild troop's year: who joined, was born, died or
//                     went missing in the wild (not in our care: not in the
//                     lists above)
// Then the Summary: the year's numbers, for the first sheet.
import { intakeReport, longDate, ageOn, wildTrips } from "./intakeReport";
import { ARRIVAL_CONDITIONS, ARRIVAL_REASONS, WILD_REASONS, isBornHere, reasonWord } from "./arrival";
import { STATUS_WORDS } from "./monkeyStatus";
import { VET_REASONS, vetName } from "./medsRules";
import { isOrphanArrival } from "./yearEndRules";
import { fullName } from "./places";
import { SPECIES } from "./species";

// The first year with full records
export const FIRST_EXPORT_YEAR = 2026;
export function exportYears(today = new Date()) {
    const years = [];
    for (let y = Math.max(today.getFullYear(), FIRST_EXPORT_YEAR); y >= FIRST_EXPORT_YEAR; y -= 1) years.push(y);
    return years;
}

export const exportTitle = (year) => `VMF Records ${year}`;
export const exportFileName = (year) => `VMF_Records_${year}.xlsx`;

// The sheets, in the file's order (after the Summary): id, sheet name (Excel
// allows 31 characters) and title
export const EXPORT_SHEETS = [
    { id: "arrivals", sheet: "Arrivals" },
    { id: "released", sheet: "Released" },
    { id: "deceased", sheet: "Deceased" },
    { id: "gone", sheet: "Escaped or Missing" },
    { id: "orphans", sheet: "Orphan Arrivals" },
    { id: "bornHere", sheet: "Born On Site" },
    { id: "vetVisits", sheet: "Vet Visits" },
    { id: "vasectomies", sheet: "Vasectomies" },
    { id: "microchips", sheet: "Microchips" },
    { id: "bandits", sheet: "Bandits" },
];

// What happened to a Bandit, on the Bandits sheet
export const BANDIT_EVENTS = { joined: "Joined", born: "Born", died: "Died", missing: "Missing" };

// The Bandits' year: [{ what (BANDIT_EVENTS key), date ("2026-06-05", or ""
// with a year only), monkey, details }], oldest first
//   bandits: loadBandits' (archived too); rescues: the year's wild rescues
export function banditEvents(year, bandits = [], rescues = []) {
    const wild = (m) => m.statusFrom === "wild";
    const events = [];
    for (const m of bandits) {
        // A newcomer who joined (added as Wild, with the date they joined)
        if (m.joinedWild && inYear(m.arrivalDate, year)) events.push({ what: "joined", date: m.arrivalDate, monkey: m, details: "" });
        // Born in the troop: their birth date, or failing that their year
        if (inYear(m.birthDate, year)) events.push({ what: "born", date: m.birthDate, monkey: m, details: m.birthDateApprox ? "Approx. date" : "" });
        else if (!m.birthDate && Number(m.year) === year) events.push({ what: "born", date: "", monkey: m, details: "Birth year only" });
        // Found dead, or missing, in the wild (in care: the sanctuary's lists)
        if (wild(m) && m.status === "deceased" && inYear(m.statusOn, year)) events.push({ what: "died", date: m.statusOn, monkey: m, details: m.statusDetails ?? "" });
        if (wild(m) && m.status === "missing" && inYear(m.statusOn, year)) events.push({ what: "missing", date: m.statusOn, monkey: m, details: m.statusDetails ?? "" });
    }
    // An escape from the sanctuary to the Bandits: they joined
    for (const r of wildTrips(rescues, year).escaped) {
        events.push({ what: "joined", date: r.releasedOn, monkey: r.monkey, details: r.releaseDetails || "Escaped from the sanctuary" });
    }
    // (a year-only birth after the dated ones)
    return events.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.monkey.name.localeCompare(b.monkey.name));
}

const NO = { key: "no", label: "No.", width: 5 };
const DATE = { key: "date", label: "Date", width: 17 };
const NAME = { key: "name", label: "Name", width: 16 };
const SEX = { key: "sex", label: "Sex", width: 5 };
const STATUS = { key: "status", label: "Status", width: 10 };
const DETAILS = { key: "details", label: "Details", width: 40 };
const BY = { key: "by", label: "Added By", width: 14 };

const asDate = (text) => {
    const [y, m, d] = text.split("-").map(Number);
    return new Date(y, m - 1, d);
};
const inYear = (text, year) => Boolean(text) && text.startsWith(`${year}-`);
const dateText = (text) => (text ? longDate(asDate(text)) : "");
const sexText = (sex) => (sex === "female" ? "F" : sex === "male" ? "M" : "");
const byDate = (dateOf) => (a, b) => (dateOf(a) ?? "").localeCompare(dateOf(b) ?? "") || (a.name ?? "").localeCompare(b.name ?? "");
const numbered = (rows) => rows.map((row, i) => ({ no: String(i + 1), ...row }));
// (a record's monkey: from the year's monkeys, else the record's own)
const nameFor = (record, byId) => byId.get(record.monkeyId)?.name ?? record.monkey?.name ?? "";

// data: { monkeys (as loadIntake's), notes, rescues (the Bandits' trips),
// babyCarePlaces, vetVisits, vasectomies, microchips } → the lists
export function exportLists(year, data) {
    const { monkeys, notes = {}, rescues = [], bandits = [], babyCarePlaces = [], vetVisits = [], vasectomies = [], microchips = [] } = data;
    const byId = new Map(monkeys.map((m) => [m.id, m]));
    const intake = intakeReport(monkeys, year, notes, rescues).map((list) => ({
        ...list,
        sheet: EXPORT_SHEETS.find((s) => s.id === list.id).sheet,
    }));
    const arrived = monkeys.filter((m) => inYear(m.arrivalDate, year) && !m.joinedWild);
    const orphans = arrived.filter((m) => !isBornHere(m.arrivalReason) && isOrphanArrival(m, babyCarePlaces)).sort(byDate((m) => m.arrivalDate));
    const bornHere = monkeys
        .filter((m) => isBornHere(m.arrivalReason) && inYear(m.birthDate ?? m.arrivalDate, year))
        .sort(byDate((m) => m.birthDate ?? m.arrivalDate));
    const recordsIn = (list) => list.filter((r) => inYear(r.date, year)).sort(byDate((r) => r.date));
    return [
        ...intake,
        {
            id: "orphans",
            sheet: "Orphan Arrivals",
            title: "Orphan Arrivals",
            none: "No orphan arrivals",
            columns: [NO, DATE, NAME, SEX, { key: "age", label: "Approx Age on Arrival", width: 12 }, { key: "reason", label: "Reason", width: 12 }, { key: "condition", label: "Condition", width: 10 }, STATUS],
            rows: numbered(
                orphans.map((m) => ({
                    date: dateText(m.arrivalDate),
                    name: m.name,
                    sex: sexText(m.sex),
                    age: ageOn(m, m.arrivalDate),
                    reason: ARRIVAL_REASONS[m.arrivalReason] ?? "",
                    condition: ARRIVAL_CONDITIONS[m.arrivalCondition] ?? "",
                    status: STATUS_WORDS[m.status] ?? "",
                }))
            ),
        },
        {
            id: "bornHere",
            sheet: "Born On Site",
            title: "Babies Born On Site",
            none: "No babies born on site",
            columns: [NO, { key: "date", label: "Birth Date", width: 17 }, NAME, SEX, { key: "species", label: "Species", width: 10 }, { key: "troop", label: "Troop", width: 14 }, STATUS],
            rows: numbered(
                bornHere.map((m) => ({
                    date: dateText(m.birthDate ?? m.arrivalDate) + (m.birthDateApprox ? " (approx.)" : ""),
                    name: m.name,
                    sex: sexText(m.sex),
                    species: m.species ? (SPECIES[m.species] ?? m.species).replace(/ Monkey$/, "") : "",
                    troop: m.troop ? fullName(m.troop) : "",
                    status: STATUS_WORDS[m.status] ?? "",
                }))
            ),
        },
        {
            id: "vetVisits",
            sheet: "Vet Visits",
            title: "Vet Visits",
            none: "No vet visits",
            columns: [NO, DATE, NAME, { key: "practice", label: "Practice", width: 22 }, { key: "reason", label: "Reason", width: 12 }, DETAILS, BY],
            rows: numbered(
                recordsIn(vetVisits).map((v) => ({
                    date: dateText(v.date),
                    name: nameFor(v, byId),
                    practice: vetName(v.practice, v.practiceOther),
                    reason: VET_REASONS[v.reason] ?? "",
                    details: v.details ?? "",
                    by: v.loggedByName ?? "",
                }))
            ),
        },
        {
            id: "vasectomies",
            sheet: "Vasectomies",
            title: "Vasectomies",
            none: "No vasectomies",
            columns: [NO, DATE, NAME, { key: "vet", label: "Where", width: 22 }, DETAILS, BY],
            rows: numbered(
                recordsIn(vasectomies).map((v) => ({
                    date: dateText(v.date),
                    name: nameFor(v, byId),
                    vet: vetName(v.vet, v.vetOther),
                    details: v.details ?? "",
                    by: v.loggedByName ?? "",
                }))
            ),
        },
        {
            id: "microchips",
            sheet: "Microchips",
            title: "Microchips",
            none: "No microchips",
            columns: [NO, DATE, NAME, { key: "chip", label: "Microchip Number", width: 16 }, DETAILS, BY],
            rows: numbered(
                recordsIn(microchips).map((c) => ({
                    date: dateText(c.date),
                    name: nameFor(c, byId),
                    chip: c.number ?? "",
                    details: c.note ?? "",
                    by: c.loggedByName ?? "",
                }))
            ),
        },
        {
            id: "bandits",
            sheet: "Bandits",
            title: "The Bandits (wild troop)",
            none: "Nothing recorded for the Bandits",
            columns: [NO, DATE, NAME, SEX, { key: "what", label: "What", width: 10 }, { key: "details", label: "Details", width: 44 }],
            rows: numbered(
                banditEvents(year, bandits, rescues).map((e) => ({
                    date: e.date ? dateText(e.date) : String(year),
                    name: e.monkey.name,
                    sex: sexText(e.monkey.sex),
                    what: BANDIT_EVENTS[e.what],
                    details: e.details?.trim() ?? "",
                }))
            ),
        },
    ];
}

// The Summary: [{ title, figures: [[label, number]] }]
//   lists: exportLists'; data: as exportLists'
export function exportSummary(year, lists, data) {
    const count = (id) => lists.find((l) => l.id === id)?.rows.length ?? 0;
    // (each arrival's reason: the monkeys', and the Bandits' trips in)
    const arrivedFromOutside = [
        ...data.monkeys.filter((m) => inYear(m.arrivalDate, year) && !isBornHere(m.arrivalReason) && !m.joinedWild).map((m) => m.arrivalReason),
        ...wildTrips(data.rescues ?? [], year).arrived.map((r) => r.reason),
    ];
    const reasons = [...Object.keys(ARRIVAL_REASONS).filter((id) => !isBornHere(id)), ...Object.keys(WILD_REASONS)];
    const byReason = [...new Set(reasons)]
        .map((id) => [reasonWord(id), arrivedFromOutside.filter((r) => r === id).length])
        .filter(([, n]) => n > 0);
    const unknownReason = arrivedFromOutside.filter((r) => !reasonWord(r)).length;
    const bandits = banditEvents(year, data.bandits ?? [], data.rescues ?? []);
    const visits = (data.vetVisits ?? []).filter((v) => inYear(v.date, year));
    const visitReasons = Object.entries(VET_REASONS)
        .map(([id, label]) => [label, visits.filter((v) => v.reason === id).length])
        .filter(([, n]) => n > 0);
    const snips = (data.vasectomies ?? []).filter((v) => inYear(v.date, year));
    const onSite = snips.filter((v) => v.vet === "on_site").length;
    const gone = lists.find((l) => l.id === "gone")?.rows ?? [];
    const into = count("arrivals");
    const out = count("released") + count("deceased") + gone.length;
    return [
        {
            title: "Monkeys In",
            figures: [
                ["Arrivals (from outside)", arrivedFromOutside.length],
                ["Born On Site", count("bornHere")],
                ["Total In", into],
            ],
        },
        {
            title: "Arrivals by Reason",
            figures: [...byReason, ...(unknownReason ? [["Not recorded", unknownReason]] : [])],
        },
        {
            title: "Monkeys Out",
            figures: [
                ["Released", count("released")],
                ["Deceased", count("deceased")],
                ["Escaped", gone.filter((r) => r.reason === STATUS_WORDS.escaped).length],
                ["Missing", gone.filter((r) => r.reason === STATUS_WORDS.missing).length],
                ["Total Out", out],
            ],
        },
        { title: "Change", figures: [["In minus Out", into - out]] },
        {
            title: "Meds & Sickbay",
            figures: [
                ["Vet Visits", visits.length],
                ...visitReasons.map(([label, n]) => [`   ${label}`, n]),
                ["Vasectomies", snips.length],
                ["   On Site", onSite],
                ["   At a Vet", snips.length - onSite],
                ["Microchips", count("microchips")],
            ],
        },
        {
            title: "Bandits",
            figures: [
                ...Object.entries(BANDIT_EVENTS).map(([what, label]) => [label, bandits.filter((e) => e.what === what).length]),
                ["Brought In for care", wildTrips(data.rescues ?? [], year).arrived.length],
            ],
        },
    ].filter((group) => group.figures.length);
}
