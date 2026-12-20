// A monkey's next deworming (Full Profile → Medical Info), from the Schedule
// (dewormingSchedule.js) and the lists: the first one coming up that they're
// part of, not just their group's. A prepared list says who's on it; before
// that, as a new list starts (startingLines): a 6-Month is every adult, a
// 3-Month F/U its 3-Month's monkeys, and a 3-Month or 6-Month F/U the
// introcage adults (the rest are chosen, so not counted until they're on
// the list).
import { SESSIONS, dewormingGroups, isAdult, isCustom, isFollowUp, startingLines } from "./dewormingRules";
import { MAIN_MONTHS, addTo, scheduleOf } from "./dewormingSchedule";

// A F/U's main deworming is within this long before it (an older list is
// the last round's)
const MAIN_WITHIN = 60;

const onSheet = (sheet, id) => sheet.lines.some((l) => l.monkeyId === id && l.kind !== "accidental");
const dayOf = (date) => new Date(`${date}T00:00:00`);

//   → { date, words ("6-Month"), estimated (no date set yet), late (its
//     day's passed, with nothing else coming up) }; { tooYoung: true }
//     (under 3: none due); or null (nothing found)
export function nextDeworming(monkey, { monkeys, enclosures, events, sheets, today }) {
    const groups = dewormingGroups(enclosures, monkeys);
    const group = groups.find((g) => g.monkeys.some((m) => m.monkey.id === monkey.id)) ?? null;
    const { due, overdue, unscheduled } = scheduleOf(events, groups, sheets, today);
    const groupDue = due.filter((e) => e.groupKey === group?.key);

    // The prepared lists they're on (any group's, or a custom list)
    const planned = groupDue.filter((e) => e.sheet?.status === "ready" && onSheet(e.sheet, monkey.id));
    const listed = sheets
        .filter((s) => s.status === "ready" && !s.startedOn && s.startDate >= today && onSheet(s, monkey.id))
        .filter((s) => !planned.some((e) => e.sheet === s))
        .map((s) => ({ date: s.startDate, words: isCustom(s) ? s.groupName : SESSIONS[s.session] }));
    const found = [...planned.map((e) => ({ date: e.date, words: SESSIONS[e.sheet.session] })), ...listed];
    const soonest = (list) => [...list].sort((a, b) => a.date.localeCompare(b.date))[0];
    const done = (item) => item && { estimated: false, ...item };

    // (dewormed from 3 years old; age unknown: counted as an adult)
    if (!isAdult(monkey, dayOf(today))) return done(soonest(found)) ?? { tooYoung: true };
    if (!group) return done(soonest(found)) ?? null;

    // Those with no list yet: Outlook's dates, and the ones worked out
    const own = { ...group, monkeys: group.monkeys.filter((m) => m.monkey.id === monkey.id) };
    const partOf = (session, date) => {
        const recent = sheets.filter((s) => s.startDate <= date && s.startDate >= addTo(date, { days: -MAIN_WITHIN }));
        return startingLines(own, session, isFollowUp(session) ? recent : [], dayOf(date))[monkey.id].on;
    };
    const estimates = unscheduled.filter((u) => u.groupKey === group.key && u.date);
    for (const e of groupDue.filter((x) => !x.sheet)) {
        if (partOf(e.session, e.date)) found.push({ date: e.date, words: SESSIONS[e.session] });
    }
    for (const u of estimates.filter((x) => x.date >= today)) {
        if (partOf(u.session, u.date)) found.push({ date: u.date, words: SESSIONS[u.session], estimated: true });
    }
    if (found.length) return done(soonest(found));

    // Nothing coming up: one that's overdue
    const late = [
        ...overdue.filter((e) => e.groupKey === group.key),
        ...estimates.filter((u) => u.late).map((u) => ({ ...u, estimated: true })),
    ].filter((x) => partOf(x.session, x.date));
    if (late.length) {
        const { date, session, estimated = false } = late.sort((a, b) => b.date.localeCompare(a.date))[0];
        return { date, words: SESSIONS[session], estimated, late: true };
    }

    // None of those: on from the group's latest main deworming, one every 3
    // months (3-Month, 6-Month, 3-Month…), to the first they're part of
    const mains = [
        ...groupDue.filter((e) => !e.extra).map((e) => ({ session: e.sheet?.session ?? e.session, date: e.date })),
        ...estimates.map((u) => ({ session: u.session, date: u.date })),
        ...[...groupDue, ...estimates].map((x) => x.previous).filter(Boolean),
        ...sheets.filter((s) => s.groupKey === group.key).map((s) => ({ session: s.session, date: s.startedOn ?? s.startDate })),
    ].filter((m) => m.session === "6_month" || m.session === "3_month");
    let main = mains.sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!main) return null;
    do {
        main = { session: main.session === "6_month" ? "3_month" : "6_month", date: addTo(main.date, { months: MAIN_MONTHS }) };
    } while (main.date < today || !partOf(main.session, main.date));
    return { date: main.date, words: SESSIONS[main.session], estimated: true };
}
