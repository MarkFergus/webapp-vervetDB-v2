// Meds & Sickbay's workings (MedsRecordsPage.jsx, supabase/vet-visits.sql):
// the vets and reasons, their words, and the Vasectomies page's birth years.
import { BANDITS } from "./stats";
import { dayText } from "./babyRecords";

// The vet practices, in the form's order (Other: typed in)
export const VET_PRACTICES = {
    serala: "Serala Animal Clinic",
    tzaneen: "Tzaneen Animal Clinic",
    scheepers: "Dr GJ Scheepers Animal & Bird Clinic",
    other: "Other",
};

// Where a vasectomy was done: On Site, or one of the vets (a vet also adds
// the Vet Visit: the database does that)
export const VASECTOMY_VETS = { on_site: "On Site", ...VET_PRACTICES };

export const VET_REASONS = {
    assessment: "Assessment",
    check_up: "Check-Up",
    vasectomy: "Vasectomy",
    emergency: "Emergency",
    surgery: "Surgery",
    euthanasia: "Euthanasia",
    necropsy: "Necropsy",
    other: "Other",
};

// The forms' reasons: not Necropsy (after death: the monkey's archived, so
// not in the forms' lists), unless it's the one being edited
export const vetReasonChoices = (current) => Object.entries(VET_REASONS).filter(([key]) => key !== "necropsy" || key === current);

export const MAX_VET_DETAILS = 500;
export const MAX_OTHER_VET = 100;

// "Serala Animal Clinic", "On Site", or the one typed in for Other
export const vetName = (code, other = "") =>
    code === "other" ? other.trim() || "Another vet" : (VASECTOMY_VETS[code] ?? code);

// What's wrong with a vet visit or vasectomy form, field by field ({} when
// it's fine). values: { monkeyId, date, place (practice or vet), other,
// reason (vet visits), details }; today "2026-11-12"
export function vetFormProblems(values, today, { needsReason = true } = {}) {
    const found = {};
    if (!values.monkeyId) found.monkey = "Please choose the monkey.";
    if (!values.date) found.date = "Please choose the date.";
    else if (values.date > today) found.date = "Not in the future, please.";
    if (!values.place) found.place = "Please choose the vet.";
    else if (values.place === "other" && !values.other.trim()) found.other = "Please type the vet's name.";
    if (needsReason && !values.reason) found.reason = "Please choose the reason.";
    if (values.details.length > MAX_VET_DETAILS) found.details = `Up to ${MAX_VET_DETAILS} characters, please.`;
    return found;
}

// A birth year's label: the baby season it starts ("2026" → "2026/27")
export const seasonLabel = (year) => `${year}/${String((Number(year) + 1) % 100).padStart(2, "0")}`;

// Where a boy lives, for the lists, short (on one row beside his name: H&B,
// D&D): his troop, or his introcage's enclosure, or the care unit
const homeOf = (monkey) => monkey.troop ?? monkey.enclosure ?? monkey.introcage ?? "No troop";

// The troops in section order (the user's, 2026-11-12), for the lists;
// anywhere else (Dreamland, a care unit…) after them, then the Bandits last
export const TROOP_ORDER = [
    "D&D", "Goliath", "Gismo", "Royal", "Engeltjie", "Lankora", "Koko", "Camelot",
    "Skrow", "Robert", "Skunkey", "H&B", "Jalamango", "Global", "James",
];
function homeRank(home) {
    if (home === BANDITS) return TROOP_ORDER.length + 1;
    const i = TROOP_ORDER.indexOf(home);
    return i === -1 ? TROOP_ORDER.length : i;
}

// When a boy's vasectomy is due: about 2.5 years old, but it's more by
// size, so by the season instead (born in the 2023/24 season: year 2023).
// 1 July three years on (2026), Due; a year after that (2027, when he's 3),
// Overdue. today: "2026-11-13".
//   → "done" (vasectomised), "not_due", "due", "overdue", or "unknown" (no
//     birth year)
export const VASECTOMY_DUE_DATE = "07-01";
export function vasectomyStatus(year, done, today) {
    if (done) return "done";
    if (year === "" || year == null || Number.isNaN(Number(year))) return "unknown";
    const y = Number(year);
    if (today >= `${y + 4}-${VASECTOMY_DUE_DATE}`) return "overdue";
    if (today >= `${y + 3}-${VASECTOMY_DUE_DATE}`) return "due";
    return "not_due";
}

// The tags' words, beside each boy's name ("done": a tick instead)
export const VASECTOMY_STATUS_WORDS = { not_due: "Not Due", due: "Due", overdue: "Overdue", unknown: "Not Yet" };

// The Vasectomies page's By Birth Year: every boy at the sanctuary, by the
// season he was born in (newest first; unknown last), each year's boys by
// where they live (troops in section order, anywhere else, then the
// Bandits), then by name. done: Vasectomised? Yes, or a vasectomy on
// record; status: vasectomyStatus's.
//   → [{ year (2026, or null), label ("2026/27", "Unknown"), boys: [{
//       monkey, home, done, status }], total, doneCount }]
export function vasectomyYears(monkeys, vasectomies = [], today = dayText(new Date())) {
    const vasectomised = new Set(vasectomies.map((v) => v.monkeyId));
    const groups = new Map();
    for (const monkey of monkeys) {
        if (monkey.sex !== "male") continue;
        const year = monkey.year === "" || monkey.year == null ? null : Number(monkey.year);
        if (!groups.has(year)) groups.set(year, []);
        const done = Boolean(monkey.vasectomised) || vasectomised.has(monkey.id);
        groups.get(year).push({ monkey, home: homeOf(monkey), done, status: vasectomyStatus(year, done, today) });
    }
    return [...groups.entries()]
        .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : b - a))
        .map(([year, boys]) => {
            boys.sort((a, b) => homeRank(a.home) - homeRank(b.home) || a.home.localeCompare(b.home) || a.monkey.name.localeCompare(b.monkey.name));
            return {
                year,
                label: year === null ? "Unknown" : seasonLabel(year),
                boys,
                total: boys.length,
                doneCount: boys.filter((b) => b.done).length,
            };
        });
}

// A birth year's boys for WhatsApp, every one by where he lives, ✅ after
// the vasectomised ones:
//   *Troop Vasectomies 2026/27*
//   _Troop: 20 - Bandits: 2 · Done: 9_   (Troop: everyone not a Bandit)
//   Goliath: Bruce ✅, Hermit, Coco
export function vasectomyWhatsApp(group) {
    const bandits = group.boys.filter((b) => b.home === BANDITS).length;
    const byHome = new Map();
    for (const boy of group.boys) {
        if (!byHome.has(boy.home)) byHome.set(boy.home, []);
        byHome.get(boy.home).push(`${boy.monkey.name}${boy.done ? " ✅" : ""}`);
    }
    return [
        `*Troop Vasectomies ${group.label}*`,
        `_Troop: ${group.total - bandits} - Bandits: ${bandits} · Done: ${group.doneCount}_`,
        ...[...byHome.entries()].map(([home, names]) => `${home}: ${names.join(", ")}`),
    ].join("\n");
}

// ---- Microchips ----

// The Microchips Log: the last this many months
export const MICROCHIP_LOG_MONTHS = 6;

// The first day of the Log ("2026-05-14" for today "2026-11-14")
export function microchipLogStart(today, months = MICROCHIP_LOG_MONTHS) {
    const [y, m, d] = today.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1 - months, 1));
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(d, last));
    return start.toISOString().slice(0, 10);
}

// A monkey's chips as a list ("1011 & 1604" → ["1011", "1604"])
export const chipsOf = (monkey) => (monkey?.chip ? String(monkey.chip).split(" & ").filter(Boolean) : []);

// Before saving a new chip: what to ask first, or null (nothing to ask).
//   This monkey already has that number: a record for that chip; already has
//   another: a 2nd chip?; another monkey has it: the same chip twice?
export function chipQuestion(monkey, number, monkeys) {
    const n = number.trim();
    const theirs = chipsOf(monkey);
    const other = monkeys.find((m) => m.id !== monkey.id && chipsOf(m).includes(n));
    if (other) return `${n} is already ${other.name}'s chip. Add it to ${monkey.name} too?`;
    if (theirs.includes(n)) return `${n} is already ${monkey.name}'s chip. Add a record for it?`;
    if (theirs.length) return `${monkey.name} already has a chip on record (${theirs.join(" & ")}). Add another?`;
    return null;
}

// The By Troop view: every monkey at the sanctuary by where they live
// (troops in section order, anywhere else, then the Bandits), by name.
//   → [{ home, monkeys: [{ monkey, chips }], chipped }]
export function chipsByTroop(monkeys) {
    const groups = new Map();
    for (const monkey of monkeys) {
        const home = homeOf(monkey);
        if (!groups.has(home)) groups.set(home, []);
        groups.get(home).push({ monkey, chips: chipsOf(monkey) });
    }
    return [...groups.entries()]
        .sort(([a], [b]) => homeRank(a) - homeRank(b) || a.localeCompare(b))
        .map(([home, list]) => {
            list.sort((a, b) => a.monkey.name.localeCompare(b.monkey.name));
            return { home, monkeys: list, chipped: list.filter((m) => m.chips.length).length };
        });
}

// ---- Weights (Records → Meds & Sickbay → Weights, and the Full Profile's
// New Medical Record): typed in kg, to the gram (3 decimal places), kept in
// grams in the weights table (as Baby Care's; one a day per monkey); shown
// with timelineRules' weightText (g under 1 kg, else kg) ----

export const MAX_WEIGHT_NOTE = 500;
const MAX_GRAMS = 20000; // (the weights table's limit: 20 kg)

// What's typed ("4.255", "4,25", " 0.85 ") → grams (4255), or null if it
// isn't a weight
export function gramsFromKg(text) {
    const typed = String(text ?? "").trim().replace(",", ".");
    if (!/^\d{1,2}(\.\d{1,3})?$|^\.\d{1,3}$/.test(typed)) return null;
    const grams = Math.round(Number(typed) * 1000);
    return grams >= 1 && grams <= MAX_GRAMS ? grams : null;
}

// What's wrong with what's typed, or null
export function weightProblem(text) {
    if (!String(text ?? "").trim()) return "Please enter the weight.";
    return gramsFromKg(text) === null ? "Please enter the weight in kg, e.g. 4.255 (up to 20 kg, 3 decimal places)." : null;
}
