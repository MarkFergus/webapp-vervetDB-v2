// The Morning Brief (Admin Dashboard → Morning Brief, and the 06:50 email):
// what needs doing today, worked out with the website's own rules. Plain
// JavaScript with no browser needs, as it also runs on Supabase for the email
// (supabase/functions/morning-brief).
//   buildMorningBrief(data)   the brief: { title, allClear, sections: [{ id,
//       title, groups: [{ title, lines: [{ text, alert? (red), toDo? (amber) }] }] }] }
//   briefFor(brief, settings) only what someone's ticked (BRIEF_SECTIONS)
//   briefEmail(brief)         its email: { subject, html, text }
import { MONITORED_SECTIONS } from "./monitoring";
import { babyCareBabies, changeText, historyFor } from "./babyRecords";
import { hasTroop, introcageMonkeys, isSickbayUnit } from "./enclosures";
import { dewormingGroups, SESSIONS } from "./dewormingRules";
import { relativeDay, scheduleOf } from "./dewormingSchedule";
import { updateNeeded, UPDATE_DUE_DAYS } from "./injuryRules";
import { MUST_SEE_AFTER, OVERDUE_DAYS, FENCE, FOOD_LEVELS, ALL_GOOD, daysBetween, seenDaily, sightingRecord, troopSessions } from "./monitoringRules";
import { fullName } from "./places";
import { monkeysIn } from "./stats";
import { groupKey, trimReport } from "./reportOptions";

// Dewormings coming up: those in the next this many days
export const DUE_SOON_DAYS = 7;
// Groups missing from the calendar: those due within this many days
export const NOT_IN_CALENDAR_DAYS = 30;
// A baby's weighed at least once a week: longer than this, it's missing
export const WEIGHT_DUE_DAYS = 7;

// So large there are always some not seen: listed apart at the bottom of
// Monitoring, not in Attention or in red, so they don't crowd out the others
export const LARGE_TROOP = "Camelot";

const SITE = "https://vervetdb.com/";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Today at the sanctuary, wherever this is running: "2026-11-05"
export const sanctuaryToday = (now = new Date()) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(now);

// When the next brief's emailed (06:50 sanctuary time): "today at 06:50"
// or "tomorrow at 06:50"
export function nextBriefText(now = new Date()) {
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
    return `${time < "06:50" ? "today" : "tomorrow"} at 06:50`;
}

// "2026-11-05" → "Thu 5 Nov"
export function briefDay(date) {
    const [y, m, d] = date.split("-").map(Number);
    return `${DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTH_NAMES[m - 1]}`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const line = (text, alert = false) => (alert ? { text, alert: true } : { text });
const lastMonitored = (days) => `last monitored ${plural(days, "day")} ago`;
// "D&D Troop" → "Dino & Daniel Troop"
const groupLabel = (name) => (name ?? "").replace(/^(D&D|H&B)\b/, (short) => fullName(short));
const dewormingLabel = (item) => `${groupLabel(item.groupName)} ${SESSIONS[item.session]}`;

// "Not seen in 2 sessions: Holly, Jasper", the most sessions first
function byMissed(monkeys) {
    const counts = [...new Set(monkeys.map((m) => m.missed))].sort((a, b) => b - a);
    return counts.map((missed) => {
        const names = monkeys.filter((m) => m.missed === missed).map((m) => m.name).sort((a, b) => a.localeCompare(b));
        return line(`Not seen in ${plural(missed, "session")}: ${names.join(", ")}`);
    });
}

function monitoringPart({ monkeys, enclosures, sessions, spots, lastMoves, monitoring, today }) {
    const mustSee = [];
    const checkOn = [];
    const monitor = [];
    const largeTroop = [];
    const overdue = [];
    // (each problem from a troop's latest session → its troops)
    const problems = new Map();
    // (not the Bandits: a wild troop, not monitored)
    for (const troop of enclosures.filter((e) => hasTroop(e) && MONITORED_SECTIONS.includes(e.section))) {
        const name = fullName(troop.name);
        const history = troopSessions(sessions, troop.id);
        for (const m of monkeysIn(monkeys, troop)) {
            if (monitoring[m.id]?.alertsMuted) continue;
            const { missed, lastSeen } = sightingRecord(history, m.id, spots, {
                daily: seenDaily(m),
                back: lastMoves[m.id],
                today,
            });
            const seen = lastSeen ? `last seen ${briefDay(lastSeen)}` : "not seen before";
            // (missed once only: left out, as they're usually just out of sight)
            if (missed > 1 && troop.name === LARGE_TROOP) {
                largeTroop.push({ missed, name: m.name });
            } else if (missed >= MUST_SEE_AFTER) {
                mustSee.push(line(`${m.name} (${name}): not seen in ${missed} sessions, ${seen}`, true));
                checkOn.push({
                    missed,
                    text: `${m.name} (${name}): not seen in ${missed} sessions, ${lastSeen ? `last seen ${briefDay(lastSeen)} (${plural(daysBetween(lastSeen, today), "day")} ago)` : "not seen before"}`,
                });
            }
        }
        const latest = history[0];
        const days = latest ? daysBetween(latest.date, today) : null;
        if (!latest) monitor.push({ days: Infinity, text: `${name}: no sessions yet` });
        else if (days >= OVERDUE_DAYS) monitor.push({ days, text: `${name}: ${plural(days, "day")} since last session` });
        if (!latest) overdue.push(line(`${name}: no sessions yet`, true));
        else if (days >= OVERDUE_DAYS) overdue.push(line(`${name}: ${lastMonitored(days)}`, true));
        if (latest) {
            // (waters: only useful at the time of reporting)
            const note = (label) => problems.get(label)?.push(name) ?? problems.set(label, [name]);
            if (latest.fence && latest.fence !== ALL_GOOD.fence) note(`Fence ${FENCE[latest.fence]}`);
            if (latest.food && latest.food !== ALL_GOOD.food) note(`Food ${FOOD_LEVELS[latest.food]}`);
        }
    }
    const placeOf = (id) => enclosures.find((e) => e.id === id)?.name;
    const stillOpen = sessions
        .filter((s) => s.status !== "finished" && s.date < today)
        .map((s) => line(`${fullName(placeOf(s.enclosureId))}: session from ${briefDay(s.date)}`));
    const groups = [
        { id: "must_see", title: "Must See", lines: mustSee },
        { id: "overdue", title: "Overdue", lines: overdue },
        {
            id: "problems",
            title: "Problems",
            lines: [...problems].sort(([a], [b]) => a.localeCompare(b)).map(([problem, troops]) => line(`${problem}: ${troops.join(", ")}`)),
        },
        { id: "in_progress", title: "Still In Progress", lines: stillOpen },
        {
            id: "camelot",
            title: `${LARGE_TROOP}: Must See`,
            lines: byMissed(largeTroop),
        },
    ];
    return { groups, checkOn, monitor };
}

function medicalPart({ monkeys, enclosures, injuries, today }) {
    const nameOf = new Map(monkeys.map((m) => [m.id, m.name]));
    const stale = injuries
        .filter((i) => nameOf.has(i.monkeyId) && updateNeeded(i, today))
        .map((i) => line(`${nameOf.get(i.monkeyId)}: ${i.description}`));
    // Who's there now: its own (injured rescues) and anyone in it for now
    const unit = enclosures.find(isSickbayUnit);
    const residents = unit
        ? introcageMonkeys(unit, monkeys).filter((m) => !m.stay || m.stay.enclosure === unit.name)
        : monkeys.filter((m) => m.inSickbay);
    const sickbay = residents.map((m) => {
        const since = m.inSickbay ? m.sickbaySince : m.arrivalDate;
        const rescue = m.inSickbay ? "" : " (Injured Rescue)";
        return line(`${m.name}${rescue}${since ? `: ${plural(daysBetween(since, today), "day")}` : ""}`);
    });
    // Staying in an introcage for now, away from home
    const staying = monkeys
        .filter((m) => m.stay?.introcage)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => line(`${m.name}: ${fullName(m.stay.introcage)}`));
    return [
        { id: "no_update", title: `No Update for ${UPDATE_DUE_DAYS}+ Days`, lines: stale },
        { id: "sickbay", title: "In Sickbay", lines: sickbay },
        { id: "introcages", title: "In Introcages", lines: staying },
    ];
}

function dewormingPart({ monkeys, enclosures, calendarEvents, sheets, today }) {
    const { due, overdue, unscheduled } = scheduleOf(calendarEvents, dewormingGroups(enclosures, monkeys), sheets, today);
    const daysTo = (date) => daysBetween(today, date);
    const late = [
        ...overdue.map((e) => line(dewormingLabel(e), true)),
        ...unscheduled.filter((u) => u.late).map((u) => line(`${dewormingLabel(u)} (not in calendar)`, true)),
    ];
    const notInCalendar = unscheduled
        .filter((u) => !u.late && u.date && daysTo(u.date) <= NOT_IN_CALENDAR_DAYS)
        .map((u) => line(`${dewormingLabel(u)}: around ${briefDay(u.date)}`));
    const awaiting = sheets
        .filter((s) => s.status === "submitted")
        .map((s) => line(s.session === "custom" ? s.groupName : `${groupLabel(s.groupName)} ${SESSIONS[s.session]}`));
    const soon = due
        .filter((e) => daysTo(e.date) >= 0 && daysTo(e.date) <= DUE_SOON_DAYS)
        // (already done: nothing to do)
        .filter((e) => !e.sheet || e.sheet.status === "ready")
        .map((e) => {
            const when = `${briefDay(e.date)} · ${dewormingLabel(e)}`;
            if (!e.sheet) return line(`${when} · Needs List`);
            return line(`${when} · ${e.sheet.daysDone?.length ? "In Progress" : "List Ready"}`);
        });
    const prep = due
        .filter((e) => !e.sheet && daysTo(e.date) >= 0 && daysTo(e.date) <= DUE_SOON_DAYS)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => `${dewormingLabel(e)}: ${briefDay(e.date)} (${relativeDay(e.date, today).toLowerCase()})`);
    const groups = [
        { id: "overdue", title: "Overdue", lines: late },
        { id: "not_in_calendar", title: "Not in Calendar", lines: notInCalendar },
        { id: "awaiting", title: "Awaiting Approval", lines: awaiting },
        { id: "soon", title: `Next ${DUE_SOON_DAYS} Days`, lines: soon },
    ];
    return { groups, prep };
}

// A baby's milk or weight on a day, with the change since the one before
//   (none that day: null)
function babyRecord(records, monkeyId, day, unit) {
    const entry = historyFor(records, monkeyId).find((r) => r.date === day);
    if (!entry) return null;
    const amount = `${entry.value.toLocaleString("en-GB")} ${unit}`;
    return entry.change === null ? `${amount} (first entry)` : `${amount} (${changeText(entry.change, unit)})`;
}

// The date of a baby's newest entry (or null)
const lastEntry = (records, monkeyId) => historyFor(records, monkeyId)[0]?.date ?? null;

function babyPart({ monkeys, enclosures, milk, weights, today }) {
    const [y, m, d] = today.split("-").map(Number);
    const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
    const entered = (last) => (last ? `last entered ${briefDay(last)}` : "none entered yet");
    const milkRecords = milk.map((r) => ({ monkeyId: r.monkeyId, date: r.date, value: r.ml }));
    const weightRecords = weights.map((r) => ({ monkeyId: r.monkeyId, date: r.date, value: r.grams }));
    const milkLines = [];
    const weightLines = [];
    for (const baby of babyCareBabies(monkeys, enclosures)) {
        const total = babyRecord(milkRecords, baby.id, yesterday, "ml");
        milkLines.push(
            total
                ? line(`${baby.name}: ${total}`)
                : // (not in red: often entered in batches)
                  line(`${baby.name}: no total for yesterday, ${entered(lastEntry(milkRecords, baby.id))}`)
        );
        const weight = babyRecord(weightRecords, baby.id, yesterday, "g");
        const last = lastEntry(weightRecords, baby.id);
        if (weight) weightLines.push(line(`${baby.name}: ${weight}`));
        else if (!last || daysBetween(last, today) > WEIGHT_DUE_DAYS) {
            weightLines.push(line(`${baby.name}: no weight for over ${WEIGHT_DUE_DAYS} days, ${entered(last)}`, true));
        }
    }
    return [
        { id: "milk", title: `Milk Totals (${briefDay(yesterday)})`, lines: milkLines },
        { id: "weights", title: "Weights", lines: weightLines },
    ];
}

// Issues waiting: New (reported today or yesterday) and Outstanding (longer);
// urgent ones first, in red
// (the places: the enclosures and the buildings)
function maintenancePart({ maintenanceIssues = [], enclosures, buildings = [], today }) {
    const [y, m, d] = today.split("-").map(Number);
    const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
    const places = [...enclosures, ...buildings];
    const placeOf = (issue) => fullName(places.find((e) => e.id === issue.enclosureId)?.name ?? "Unknown place");
    const open = maintenanceIssues
        .filter((i) => i.status === "open")
        .map((i) => ({ ...i, day: sanctuaryToday(new Date(i.reportedAt)) }))
        .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.day.localeCompare(b.day));
    const words = (i, after = "") => line(`${i.urgent ? "Urgent: " : ""}${placeOf(i)}: ${i.details}${after}`, i.urgent);
    return [
        { id: "new", title: "New", lines: open.filter((i) => i.day >= yesterday).map((i) => words(i)) },
        {
            id: "outstanding",
            title: "Outstanding",
            lines: open.filter((i) => i.day < yesterday).map((i) => words(i, ` (${plural(daysBetween(i.day, today), "day")})`)),
        },
    ];
}

const alertCount = (sections) =>
    sections.reduce((total, s) => total + s.groups.reduce((n, g) => n + g.lines.filter((l) => l.alert).length, 0), 0);

// What can be in your brief (Morning Brief settings: each admin's own), in
// its order: each section and its groups (ids as buildMorningBrief's)
export const BRIEF_SECTIONS = [
    {
        id: "to_do",
        title: "Attention",
        groups: [
            { id: "check_on", title: "Check On" },
            { id: "monitor", title: "Monitor" },
            { id: "prep_sheets", title: "Prep Deworming Sheets" },
        ],
    },
    {
        id: "monitoring",
        title: "Monitoring",
        groups: [
            { id: "must_see", title: "Must See" },
            { id: "overdue", title: "Overdue" },
            { id: "problems", title: "Problems" },
            { id: "in_progress", title: "Still In Progress" },
            { id: "camelot", title: `${LARGE_TROOP}: Must See` },
        ],
    },
    {
        id: "medical",
        title: "Medical",
        groups: [
            { id: "no_update", title: `No Update for ${UPDATE_DUE_DAYS}+ Days` },
            { id: "sickbay", title: "In Sickbay" },
            { id: "introcages", title: "In Introcages" },
        ],
    },
    {
        id: "baby_care",
        title: "Baby Care",
        groups: [
            { id: "milk", title: "Milk Totals" },
            { id: "weights", title: "Weights" },
        ],
    },
    {
        id: "deworming",
        title: "Deworming",
        groups: [
            { id: "overdue", title: "Overdue" },
            { id: "not_in_calendar", title: "Not in Calendar" },
            { id: "awaiting", title: "Awaiting Approval" },
            { id: "soon", title: `Next ${DUE_SOON_DAYS} Days` },
        ],
    },
    {
        id: "maintenance",
        title: "Maintenance",
        groups: [
            { id: "new", title: "New" },
            { id: "outstanding", title: "Outstanding" },
        ],
    },
    {
        id: "good_to_know",
        title: "Good To Know",
        groups: [
            { id: "arrived", title: "Arrived" },
            { id: "moved", title: "Moved" },
            { id: "status", title: "Status Changes" },
        ],
    },
];

// Camelot's not-seen list: left out unless it's ticked
export const CAMELOT_GROUP = groupKey("monitoring", "camelot");

// As the database starts everyone off: off; once on, everything but Camelot
export const DEFAULT_BRIEF_SETTINGS = {
    enabled: false,
    sections: BRIEF_SECTIONS.map((s) => s.id),
    hidden: [CAMELOT_GROUP],
};

// The brief as someone's settings have it ({ sections, hidden }): only what
// they've ticked, and All clear for that
export function briefFor(brief, settings = DEFAULT_BRIEF_SETTINGS) {
    const sections = trimReport(brief, settings).sections.filter((s) => s.groups.length);
    const toDo = sections.some((s) => s.id === "to_do");
    return { ...brief, sections, allClear: !toDo && alertCount(sections) === 0 };
}

// data: { monkeys, enclosures, sessions, spots, lastMoves, monitoring,
//   injuries, calendarEvents, sheets, milk, weights, maintenanceIssues, news: [{ kind ("arrival", "movement",
//   "status"), name, details }], today }
export function buildMorningBrief(data) {
    const section = (id, title, groups) => ({ id, title, groups: groups.filter((g) => g.lines.length) });
    const monitoring = monitoringPart(data);
    const deworming = dewormingPart(data);
    // (most urgent first)
    const todoLines = (texts) => texts.map((text) => ({ text, toDo: true }));
    const toDo = section("to_do", "Attention", [
        {
            id: "check_on",
            title: "Check On",
            lines: todoLines(monitoring.checkOn.sort((a, b) => b.missed - a.missed).map((c) => c.text)),
        },
        {
            id: "monitor",
            title: "Monitor",
            lines: todoLines(monitoring.monitor.sort((a, b) => b.days - a.days).map((m) => m.text)),
        },
        { id: "prep_sheets", title: "Prep Deworming Sheets", lines: todoLines(deworming.prep) },
    ]);
    const parts = [
        toDo,
        section("monitoring", "Monitoring", monitoring.groups),
        section("medical", "Medical", medicalPart(data)),
        section("baby_care", "Baby Care", babyPart(data)),
        section("deworming", "Deworming", deworming.groups),
        section("maintenance", "Maintenance", maintenancePart(data)),
    ].filter((s) => s.groups.length);
    const news = (kind) => data.news.filter((n) => n.kind === kind);
    const good = section("good_to_know", "Good To Know (Last 24 Hours)", [
        { id: "arrived", title: "Arrived", lines: news("arrival").map((n) => line(n.name)) },
        { id: "moved", title: "Moved", lines: news("movement").map((n) => line(`${n.name}: ${n.details}`)) },
        { id: "status", title: "Status Changes", lines: news("status").map((n) => line(`${n.name}: ${n.details}`)) },
    ]);
    return {
        title: `Morning Brief · ${briefDay(data.today)}`,
        // (nothing to do, and nothing in red)
        allClear: !toDo.groups.length && alertCount(parts) === 0,
        sections: good.groups.length ? [...parts, good] : parts,
    };
}

const esc = (text) =>
    String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function briefEmail(brief) {
    const toDo = (brief.sections.find((s) => s.id === "to_do")?.groups ?? []).reduce((n, g) => n + g.lines.length, 0);
    const alerts = alertCount(brief.sections);
    const headline = brief.allClear ? " · All clear" : toDo ? ` · ${toDo} Need Attention` : alerts ? ` · ${plural(alerts, "alert")}` : "";
    let html = brief.allClear ? '<p style="margin:0 0 12px;font-weight:700;color:#1b7a3d">All clear ✓</p>' : "";
    let text = brief.allClear ? "All clear ✓\n\n" : "";
    for (const section of brief.sections) {
        html += `<h2 style="margin:28px 0 8px;padding:8px 12px;font-size:17px;color:#ffffff;background-color:#2b3a33;border-radius:4px">${esc(section.title)}</h2>`;
        text += `${section.title.toUpperCase()}\n`;
        for (const group of section.groups) {
            html += `<h3 style="margin:16px 0 4px;font-size:15px;font-weight:700;color:#111111">${esc(group.title)}</h3><ul style="margin:0;padding-left:18px">`;
            text += `\n${group.title}\n`;
            for (const l of group.lines) {
                html += `<li style="margin:2px 0;${l.alert ? "color:#b3261e" : l.toDo ? "color:#b26a00;font-weight:700" : ""}">${esc(l.text)}</li>`;
                text += `  - ${l.text}\n`;
            }
            html += "</ul>";
        }
        text += "\n";
    }
    const link = `${SITE}#admin/brief`;
    return {
        subject: `vervetDB ${brief.title}${headline}`,
        html:
            `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:640px"><h1 style="margin:0 0 8px;font-size:22px">${esc(brief.title)}</h1>${html}` +
            `<p style="margin-top:24px;font-size:13px;color:#666"><a href="${link}">Open the Morning Brief in vervetDB</a></p></div>`,
        text: `${brief.title}\n\n${text}${link}`,
    };
}
