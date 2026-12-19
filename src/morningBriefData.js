// Everything the Morning Brief needs (morningBriefRules.js), loaded the same way
// for the page and for the email (supabase/functions/morning-brief).
import { supabase } from "./supabase";
import {
    loadCurrentInjuries,
    loadDewormingCalendar,
    loadDewormingSheets,
    loadLastMoves,
    loadMaintenanceIssues,
    loadMonitoringFor,
    loadMilkTotals,
    loadMonitoringSessions,
    loadMonkeyData,
    loadSpotSightings,
    loadWeights,
} from "./monkeyData";
import { buildMorningBrief, sanctuaryToday } from "./morningBriefRules";

// Arrivals, moves and status changes dated today or yesterday
async function loadNews(monkeys, today) {
    const [y, m, d] = today.split("-").map(Number);
    const since = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
    const { data, error } = await supabase
        .from("monkey_records")
        .select("monkey_id, category, details, monkeys (name)")
        .in("category", ["movement", "status"])
        .gte("record_date", since)
        .order("record_date", { ascending: false });
    if (error) throw error;
    const arrivals = monkeys
        .filter((monkey) => monkey.arrivalDate >= since)
        .map((monkey) => ({ kind: "arrival", name: monkey.name, details: "" }));
    return [
        ...arrivals,
        ...data.map((r) => ({ kind: r.category, name: r.monkeys?.name ?? "", details: r.details })),
    ];
}

// Today's brief. Throws if anything can't be loaded: better no brief than
// one that wrongly looks all clear.
export async function loadMorningBrief(now = new Date()) {
    const today = sanctuaryToday(now);
    const { monkeys, enclosures, buildings = [] } = await loadMonkeyData();
    const ids = monkeys.map((m) => m.id);
    const [sessions, spots, lastMoves, monitoring, injuries, calendar, sheets, milk, weights, maintenanceIssues, news] = await Promise.all([
        loadMonitoringSessions(),
        loadSpotSightings(),
        loadLastMoves(ids),
        loadMonitoringFor(ids),
        loadCurrentInjuries(ids),
        loadDewormingCalendar(),
        loadDewormingSheets(),
        loadMilkTotals(),
        loadWeights(),
        loadMaintenanceIssues(),
        loadNews(monkeys, today),
    ]);
    return buildMorningBrief({
        monkeys,
        enclosures,
        buildings,
        sessions,
        spots,
        lastMoves,
        monitoring,
        injuries,
        calendarEvents: calendar?.events ?? [],
        sheets,
        milk,
        weights,
        maintenanceIssues,
        news,
        today,
    });
}

// Email Me (the page): today's brief, straight away (once a minute at most)
export async function emailMorningBrief() {
    const { error } = await supabase.rpc("email_morning_brief");
    if (error) {
        console.error("Emailing the Morning Brief failed:", error);
        throw new Error(error.code === "P0001" ? error.message : "Couldn't send the email right now. Please try again.");
    }
}

// Your own Morning Brief settings (supabase/report-options.sql, admins only):
// { enabled, sections, hidden }, or null if you haven't saved any yet.
// Throws a message to show.
export async function loadBriefSettings(userId) {
    const { data, error } = await supabase
        .from("morning_brief_settings")
        .select("enabled, sections, hidden_groups")
        .eq("user_id", userId)
        .maybeSingle();
    if (error) {
        console.error("Loading Morning Brief settings failed:", error);
        if (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code)) {
            throw new Error("Morning Brief settings aren't ready yet: supabase/report-options.sql needs to be run.");
        }
        throw new Error("Couldn't load your Morning Brief settings. Please check your connection and try again.");
    }
    return data ? { enabled: data.enabled, sections: data.sections, hidden: data.hidden_groups ?? [] } : null;
}

// Saves your own Morning Brief settings (added the first time). Whose they
// are isn't sent: the database fills that in (you), and refuses a save that
// sends it (an upsert sets every column sent, and user_id can't be changed).
export async function saveBriefSettings(settings) {
    const { error } = await supabase.from("morning_brief_settings").upsert(
        {
            enabled: settings.enabled,
            sections: settings.sections,
            hidden_groups: settings.hidden,
        },
        { onConflict: "user_id" }
    );
    if (error) {
        console.error("Saving Morning Brief settings failed:", error);
        if (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code)) {
            throw new Error("Morning Brief settings aren't ready yet: supabase/report-options.sql needs to be run.");
        }
        if (error.code === "42501") throw new Error("The database didn't allow this. Are you still signed in as an admin?");
        throw new Error("Couldn't save your settings. Please check your connection and try again.");
    }
}
