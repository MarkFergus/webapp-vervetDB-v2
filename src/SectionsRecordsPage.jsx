import { useEffect, useState } from "react";
import { IconPlus } from "@tabler/icons-react";
import { InjuryForm, InjuryItem, useInjuryList } from "./Injuries";
import { latestDate } from "./injuryRules";
import { hasTroop } from "./enclosures";
import { monkeysIn } from "./stats";
import { fullName, homeName, placeLabel } from "./places";
import { useLeftMonkeys } from "./leftMonkeys";
import ShowOlder, { useOlder } from "./ShowOlder";
import MonkeyName, { leftWords } from "./MonkeyName";
import { dayText } from "./babyRecords";
import { BabyPhoto } from "./PagePicker";
import { loadConditions } from "./monkeyData";
import { summaryDate } from "./feeding";
import "./IntegrationReports.css"; // (the injuries' list, as in the pop-up)
import "./IntegrationRecordsPage.css"; // (the troop picker and New Injury's panel)
import "./SectionsRecordsPage.css";

// Records → Sections → Injuries / Conditions (staff): every troop's
// injuries or conditions (All Troops), or a troop's (its introcages too),
// by monkey, as in the monkey's pop-up.
//   Conditions  by monkey, the latest updated first; each one's date and
//               description, newest first, the last 6
//               months (Show Older for more); the monkeys here now.
//               Looking only: they're changed on the monkey's Full Profile
//   Injuries    by monkey, the latest date first (the injury's or its last
//               update's; Past: the day it healed)
//   Current  each injury's date and description, its updates, Add Update
//            and Healed? (it then moves to Past); New Injury: pick the
//            monkey, then the date and description
//   Past     those healed in the last 6 months, with Restore (asked
//            first: it goes back to Current)
// Adding, updates, Healed? and Restore: editors and admins (staff.canAdd);
// Edit / Delete: admins, or whoever added it.
//   staff: { canSee, canAdd, userId, isAdmin, readOnly } (as the pop-up's)

const TROOP_KEY = "vervetdb-sections-troop";
// All Troops: remembered apart (Monitoring shares the troop: it always has one)
const ALL = "all";
const ALL_KEY = "vervetdb-injuries-all";
function rememberedAll() {
    try {
        return localStorage.getItem(ALL_KEY) === "1";
    } catch {
        return false;
    }
}
function rememberAll(all) {
    try {
        if (all) localStorage.setItem(ALL_KEY, "1");
        else localStorage.removeItem(ALL_KEY);
    } catch {
        // Not remembered this time
    }
}
// (Past: every healed injury is loaded, the last 6 months shown: Show Older
// for more)
const EVER = "1900-01-01";

export function rememberedTroop() {
    try {
        return localStorage.getItem(TROOP_KEY);
    } catch {
        return null;
    }
}

export function rememberTroop(name) {
    try {
        localStorage.setItem(TROOP_KEY, name);
    } catch {
        // Not remembered this time
    }
}

// New Injury: the monkey (from the troop), then the date and description
function NewInjury({ monkeys, injuries, today, onDone }) {
    const [monkeyId, setMonkeyId] = useState("");
    return (
        <div className="IntegrationPage-new">
            <h2 className="RecordsPage-subhead">New Injury</h2>
            <label className="IntegrationPage-choose">
                <span>Monkey</span>
                <select value={monkeyId} onChange={(e) => setMonkeyId(e.target.value)}>
                    <option value="">Choose…</option>
                    {monkeys.map((m) => (
                        <option key={m.id} value={m.id}>
                            {m.introcage ? `${m.name} (${fullName(m.introcage)})` : m.name}
                        </option>
                    ))}
                </select>
            </label>
            <InjuryForm
                initial={{ date: today, description: "" }}
                max={today}
                withPhotos
                onSave={async (values) => {
                    if (!monkeyId) throw new Error("Please choose the monkey.");
                    await injuries.add(Number(monkeyId), values);
                    onDone();
                }}
                onCancel={onDone}
            />
        </div>
    );
}

// Conditions: the monkeys' (loaded once they change) → null (loading),
// "failed" or the list
function useConditionList(ids) {
    const key = ids.join(",");
    const [list, setList] = useState(null);
    useEffect(() => {
        let current = true;
        setList(null);
        loadConditions(key ? key.split(",").map(Number) : [])
            .then((found) => current && setList(found))
            .catch(() => current && setList("failed"));
        return () => {
            current = false;
        };
    }, [key]);
    return list;
}

const conditionDay = (date) => summaryDate(new Date(`${date}T00:00:00`));

// Conditions: by monkey (latest condition first), newest first, the last 6
// months (Show Older)
function ConditionsView({ shownMonkeys, troopName, today }) {
    const list = useConditionList(shownMonkeys.map((m) => m.id));
    const older = useOlder(today);
    if (list === null) return <p className="RecordsPage-none">Loading…</p>;
    if (list === "failed") return <p className="RecordsPage-problem">Couldn't load the conditions. Please check your connection and try again.</p>;
    const shown = list.filter((c) => older.within(c.date));
    const hidden = list.length - shown.length;
    // (the monkey with the latest condition first; each one's newest first)
    const groups = shownMonkeys
        .map((monkey) => ({ monkey, list: shown.filter((c) => c.monkeyId === monkey.id) }))
        .filter((g) => g.list.length)
        .sort((a, b) => b.list[0].date.localeCompare(a.list[0].date) || a.monkey.name.localeCompare(b.monkey.name));
    if (!groups.length) {
        return (
            <>
                <p className="RecordsPage-none">No conditions in the last {older.months} months in {troopName}.</p>
                {hidden > 0 && <ShowOlder months={older.months} hidden={hidden} onOlder={older.older} />}
            </>
        );
    }
    return (
        <>
            <p className="SectionsPage-count">
                {shown.length} {shown.length === 1 ? "condition" : "conditions"} · {groups.length} {groups.length === 1 ? "monkey" : "monkeys"} · last{" "}
                {older.months} months
            </p>
            <ul className="SectionsPage-monkeys" aria-label="Conditions">
                {groups.map(({ monkey, list: own }) => (
                    <li key={monkey.id} className="SectionsPage-monkey">
                        <div className="SectionsPage-who">
                            <BabyPhoto monkey={monkey} />
                            <span className="RecordsPage-baby">
                                <MonkeyName monkey={monkey} />
                                <span className="RecordsPage-place">{monkey.archived ? leftWords(monkey) : placeLabel(monkey)}</span>
                            </span>
                        </div>
                        <div className="Integration-list SectionsPage-injuries SectionsPage-conditions">
                            <ul aria-label={`${monkey.name}'s conditions`}>
                                {own.map((c) => (
                                    <li key={c.id} className="Injury">
                                        <div className="Injury-line">
                                            <b className="Injury-date">{conditionDay(c.date)}</b>
                                            <p className="Injury-text">
                                                {c.description}
                                                {c.loggedByName && <span className="SectionsPage-by"> · {c.loggedByName}</span>}
                                            </p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </li>
                ))}
            </ul>
            <ShowOlder months={older.months} hidden={hidden} onOlder={older.older} />
        </>
    );
}

export default function SectionsRecordsPage({ monkeys = [], enclosures = [], staff = null }) {
    const troops = enclosures.filter(hasTroop).sort((a, b) => fullName(a.name).localeCompare(fullName(b.name)));
    const [chosen, setChosen] = useState(() => (rememberedAll() ? ALL : rememberedTroop()));
    const all = chosen === ALL;
    const troop = all ? null : (troops.find((t) => t.name === chosen) ?? troops[0] ?? null);
    // (All Troops: every monkey at the sanctuary)
    const troopMonkeys = [...(all ? monkeysIn(monkeys, null) : troop ? monkeysIn(monkeys, troop) : [])].sort((a, b) =>
        a.name.localeCompare(b.name)
    );
    // Injuries or Conditions
    const [kind, setKind] = useState("injuries");
    const conditions = kind === "conditions";
    const [tab, setTab] = useState("current");
    const past = tab === "past" && !conditions;
    // (Past: monkeys who've left too, by their last home, so their injuries
    // stay on record; Current and Conditions: only those here now)
    const left = useLeftMonkeys(past);
    const shownMonkeys = past
        ? [...troopMonkeys, ...left.filter((m) => all || (troop && homeName(m) === troop.name))].sort((a, b) => a.name.localeCompare(b.name))
        : troopMonkeys;
    const today = dayText(new Date());
    const injuries = useInjuryList(
        conditions ? [] : shownMonkeys.map((m) => m.id),
        staff,
        past ? EVER : null
    );
    const older = useOlder(today);
    const [adding, setAdding] = useState(false);
    const troopName = all ? "any troop" : troop ? `${fullName(troop.name)} Troop` : "this troop";

    // The troop's monkeys with injuries, the latest date first (each one's
    // injuries too)
    const latestFirst = (a, b) => latestDate(b).localeCompare(latestDate(a));
    const loadedEntries = Array.isArray(injuries.entries) ? injuries.entries : [];
    const entries = past ? loadedEntries.filter((e) => older.within(e.healedOn)) : loadedEntries;
    const hidden = loadedEntries.length - entries.length;
    const injured = shownMonkeys
        .map((monkey) => ({ monkey, list: entries.filter((e) => e.monkeyId === monkey.id).sort(latestFirst) }))
        .filter((g) => g.list.length)
        .sort((a, b) => latestFirst(a.list[0], b.list[0]) || a.monkey.name.localeCompare(b.monkey.name));

    return (
        <div className="SectionsPage">
            <div className="RecordsPage-tabRow">
                <div className="RecordsPage-tabs" role="tablist" aria-label="Injuries or Conditions">
                    {[
                        ["injuries", "Injuries"],
                        ["conditions", "Conditions"],
                    ].map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={kind === id}
                            className={kind === id ? "is-on" : ""}
                            onClick={() => {
                                setKind(id);
                                setAdding(false);
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {!conditions && (
                <div className="RecordsPage-tabs" role="tablist" aria-label="Injuries">
                    {[
                        ["current", "Current"],
                        ["past", "Past"],
                    ].map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={tab === id}
                            className={tab === id ? "is-on" : ""}
                            onClick={() => {
                                setTab(id);
                                setAdding(false);
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                )}
            </div>
            <div className="SectionsPage-bar">
                <label className="IntegrationPage-choose SectionsPage-troop">
                    <span>Troop</span>
                    <select
                        value={all ? ALL : (troop?.name ?? "")}
                        onChange={(e) => {
                            setChosen(e.target.value);
                            rememberAll(e.target.value === ALL);
                            if (e.target.value !== ALL) rememberTroop(e.target.value);
                            setAdding(false);
                        }}
                    >
                        <option value={ALL}>All Troops</option>
                        {troops.map((t) => (
                            <option key={t.id} value={t.name}>
                                {fullName(t.name)}
                            </option>
                        ))}
                    </select>
                </label>
                {!past && !conditions && injuries.canAdd && !adding && (
                    <button type="button" className="Modal-edit is-action-outline SectionsPage-add" onClick={() => setAdding(true)}>
                        <IconPlus size={18} aria-hidden="true" />
                        New Injury
                    </button>
                )}
            </div>
            {adding && <NewInjury monkeys={troopMonkeys} injuries={injuries} today={today} onDone={() => setAdding(false)} />}
            {conditions ? (
                <ConditionsView shownMonkeys={shownMonkeys} troopName={troopName} today={today} />
            ) : injuries.entries === null ? (
                <p className="RecordsPage-none">Loading…</p>
            ) : injuries.entries === "failed" ? (
                <p className="RecordsPage-problem">Couldn't load the injuries. Please check your connection and try again.</p>
            ) : injured.length === 0 ? (
                <>
                    <p className="RecordsPage-none">
                        {past ? `No injuries healed in the last ${older.months} months in ${troopName}.` : `No current injuries in ${troopName}.`}
                    </p>
                    {past && hidden > 0 && <ShowOlder months={older.months} hidden={hidden} onOlder={older.older} />}
                </>
            ) : (
                <>
                    <p className="SectionsPage-count">
                        {entries.length} {past ? "healed" : "current"} {entries.length === 1 ? "injury" : "injuries"} ·{" "}
                        {injured.length} {injured.length === 1 ? "monkey" : "monkeys"}
                        {past && ` · last ${older.months} months`}
                    </p>
                    <ul className="SectionsPage-monkeys" aria-label={past ? "Past injuries" : "Current injuries"}>
                        {injured.map(({ monkey, list }) => (
                            <li key={monkey.id} className="SectionsPage-monkey">
                                <div className="SectionsPage-who">
                                    <BabyPhoto monkey={monkey} />
                                    <span className="RecordsPage-baby">
                                        <MonkeyName monkey={monkey} />
                                        <span className="RecordsPage-place">{monkey.archived ? leftWords(monkey) : placeLabel(monkey)}</span>
                                    </span>
                                </div>
                                <div className="Integration-list SectionsPage-injuries">
                                    <ul aria-label={`${monkey.name}'s injuries`}>
                                        {list.map((entry) => (
                                            <InjuryItem key={entry.id} entry={entry} injuries={injuries} today={today} lookOnly={Boolean(monkey.archived)} />
                                        ))}
                                    </ul>
                                </div>
                            </li>
                        ))}
                    </ul>
                    {past && <ShowOlder months={older.months} hidden={hidden} onOlder={older.older} />}
                </>
            )}
        </div>
    );
}
