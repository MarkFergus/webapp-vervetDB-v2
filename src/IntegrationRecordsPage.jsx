import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconAlertTriangle, IconPencil, IconPlus, IconSearch } from "@tabler/icons-react";
import useDialog from "./useDialog";
import {
    addIntegrationReports,
    loadIntegrationReportsSince,
    loadIntegrations,
    loadLatestReportDates,
    startIntegration,
    updateIntegrationStatus,
} from "./monkeyData";
import { summaryDate } from "./feeding";
import { fullName } from "./places";
import { dayText } from "./babyRecords";
import { monthsBefore } from "./ShowOlder";
import { useLeftMonkeys, withLeft } from "./leftMonkeys";
import {
    INTEGRATION_KINDS,
    INTEGRATION_STATUSES,
    MAX_REPORT,
    NOTE_STATUSES,
    NOTES_REQUIRED,
    STATUS_DATE_LABELS,
    STATUS_NOTE_HINTS,
    checkReports,
    integrationChoices,
    isCurrent,
    integrationPlace,
    integrationPlaceText,
    matchesSearch,
    ongoingRow,
    statusRecord,
    statusReport,
} from "./integrations";
import { periodText } from "./IntegrationReports";
import { BabyPhoto } from "./PagePicker";
import "./IntegrationRecordsPage.css";

// Records → Integration (staff; entering: editors and admins, canEnter):
//   Reports                Enter: the monkeys with an integration going on
//                          (or ended this week, Monday to Sunday),
//                          each with From and To dates and its report (up
//                          to 1000 characters), saved together with Save
//                          All. They show on the monkey's Full Profile
//                          (Integration). View: each one's past reports,
//                          newest first (the monkey with the latest report
//                          at the top).
//   Current Integrations   each one going on: the monkey, where it is, when
//                          it started, its type and status; + New
//                          Integration starts one (introcage monkeys);
//                          Status Update: On Hold (stays in the list),
//                          Completed or Cancelled (leaves it), or Active.
// (Later: photos with the reports, Past Integrations, and an Integration
// record when one starts.)

const longDate = (date) => summaryDate(new Date(`${date}T00:00:00`));

// The integrations going on, loaded when the page opens. list: null
// (loading), "failed", "not-ready" (integrations.sql not run yet), or them.
//   endedSince: also those ended on or after that day (loadIntegrations')
function useIntegrations(endedSince = null) {
    const [list, setList] = useState(null);
    const reload = useCallback(async () => {
        try {
            const found = await loadIntegrations(endedSince ? { endedSince } : undefined);
            setList(found);
            return found;
        } catch (error) {
            console.error("Loading the integrations failed:", error);
            setList(["42P01", "PGRST205"].includes(error?.code) ? "not-ready" : "failed");
            return null;
        }
    }, [endedSince]);
    useEffect(() => {
        reload();
    }, [reload]);
    return { list, reload, setList };
}

function LoadProblem({ list }) {
    if (list === null) return <p className="RecordsPage-none">Loading…</p>;
    if (list === "not-ready") {
        return <p className="RecordsPage-none RecordsPage-problem">Integrations need supabase/integrations.sql to be run first.</p>;
    }
    return <p className="RecordsPage-none RecordsPage-problem">Couldn't load the integrations. Please check your connection and try again.</p>;
}

// ---- Reports ----

// Enter | View (editors and admins; other staff: View only)
function ReportsPage({ monkeys, canEnter }) {
    const [tab, setTab] = useState(canEnter ? "enter" : "view");
    const shownTab = canEnter ? tab : "view";
    return (
        <>
            {canEnter && (
                <div className="RecordsPage-tabRow">
                    <div className="RecordsPage-tabs" role="tablist" aria-label="Reports">
                        {[
                            ["enter", "Enter"],
                            ["view", "View"],
                        ].map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                aria-selected={shownTab === id}
                                className={shownTab === id ? "is-on" : ""}
                                onClick={() => setTab(id)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {shownTab === "enter" ? <ReportsEnter monkeys={monkeys} /> : <ReportsView monkeys={monkeys} />}
        </>
    );
}

// How many of a monkey's reports show before Show More
const REPORTS_AT_FIRST = 2;

// View: the last VIEW_MONTHS' reports by monkey, newest first; the monkey with
// the most recent report at the top. Every monkey with reports in that time
// (those from before integrations were started in the app, and monkeys who've
// left, too); one going on with none yet shows as well, at the end
export const VIEW_MONTHS = 24;
function ReportsView({ monkeys }) {
    const [since] = useState(() => monthsBefore(dayText(new Date()), VIEW_MONTHS));
    const { list } = useIntegrations(since);
    const ready = Array.isArray(list);
    // null: loading; "failed"; or { monkeyId: [reports] }
    const [reports, setReports] = useState(null);
    // The monkeys showing all their reports
    const [open, setOpen] = useState({});
    const everyone = withLeft(monkeys, useLeftMonkeys());
    useEffect(() => {
        let cancelled = false;
        loadIntegrationReportsSince(since)
            .then((found) => !cancelled && setReports(found))
            .catch((error) => {
                console.error("Loading the integration reports failed:", error);
                if (!cancelled) setReports("failed");
            });
        return () => {
            cancelled = true;
        };
    }, [since]);

    if (!ready) return <LoadProblem list={list} />;
    if (reports === null) return <p className="RecordsPage-none">Loading…</p>;
    if (reports === "failed") {
        return <p className="RecordsPage-none RecordsPage-problem">Couldn't load the reports. Please check your connection and try again.</p>;
    }
    const byId = (id) => everyone.find((m) => m.id === id);
    const recent = (monkeyId) => reports[monkeyId] ?? [];
    const latest = (r) => recent(r.monkey.id)[0]?.to ?? "";
    // (one card per monkey: their integration going on, else the latest, else
    // none: only reports, from before integrations were started in the app)
    const newest = (a, b) => Number(isCurrent(b.status)) - Number(isCurrent(a.status)) || (b.startedOn ?? "").localeCompare(a.startedOn ?? "");
    const integrations = [...list].sort(newest);
    const going = integrations.filter((i) => isCurrent(i.status)).map((i) => i.monkeyId);
    const rows = [...new Set([...going, ...Object.keys(reports).map(Number)])]
        .map((id) => ({ integration: integrations.find((i) => i.monkeyId === id), monkey: byId(id) }))
        .filter((r) => r.monkey)
        .sort((a, b) => latest(b).localeCompare(latest(a)) || a.monkey.name.localeCompare(b.monkey.name));
    if (!rows.length) return <p className="RecordsPage-none">No integration reports in the last {VIEW_MONTHS} months.</p>;
    return (
        <>
            <p className="RecordsPage-hint">The last {VIEW_MONTHS} months&rsquo; reports for each monkey, newest first.</p>
            <ul className="IntegrationPage-cards">
                {rows.map(({ integration, monkey }) => {
                    const own = recent(monkey.id);
                    const all = Boolean(open[monkey.id]);
                    const shown = all ? own : own.slice(0, REPORTS_AT_FIRST);
                    return (
                        <li key={monkey.id} className="IntegrationPage-card">
                            <div className="IntegrationPage-who">
                                <BabyPhoto monkey={monkey} />
                                <div className="RecordsPage-baby">
                                    <span className="RecordsPage-name">{monkey.name}</span>
                                    <span className="RecordsPage-place">
                                        {[integrationPlaceText(monkey), INTEGRATION_KINDS[integration?.kind]].filter(Boolean).join(" · ")}
                                    </span>
                                </div>
                                <span className="IntegrationPage-last">
                                    {own.length ? `${own.length} ${own.length === 1 ? "report" : "reports"}` : "No reports yet"}
                                </span>
                            </div>
                            {own.length > 0 && (
                                <ol className="IntegrationPage-past" aria-label={`${monkey.name}'s reports`}>
                                    {shown.map((r) => (
                                        <li key={r.id}>
                                            <p className="IntegrationPage-pastWhen">
                                                <strong>{periodText(r.from, r.to)}</strong>
                                                <span> · {r.loggedByName ?? "Staff"}</span>
                                            </p>
                                            <p className="IntegrationPage-pastText">{r.report}</p>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            {own.length > REPORTS_AT_FIRST && (
                                <button
                                    type="button"
                                    className="Modal-edit is-blue-outline IntegrationPage-more"
                                    aria-expanded={all}
                                    onClick={() => setOpen((o) => ({ ...o, [monkey.id]: !all }))}
                                >
                                    {all ? "Show Fewer" : `Show More (${own.length - REPORTS_AT_FIRST})`}
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
        </>
    );
}

// Enter: a report for each monkey being integrated (Active), then Save All.
// On Hold, Completed and Cancelled ones leave straight away: a status is only
// changed once all its reports are in (the Status Update asks).
function ReportsEnter({ monkeys, canEnter = true }) {
    const { list: loaded } = useIntegrations();
    const list = useMemo(() => (Array.isArray(loaded) ? loaded.filter((i) => i.status === "active") : loaded), [loaded]);
    const ready = Array.isArray(list);
    // Each one's latest report end ({ monkeyId: date }), for From
    const [latest, setLatest] = useState(null);
    // monkeyId → { from, to, report }
    const [typed, setTyped] = useState({});
    const [errors, setErrors] = useState({});
    // null, "saving", { done } or { problem }
    const [status, setStatus] = useState(null);
    const ids = useMemo(() => (ready ? list.map((i) => i.monkeyId) : []), [ready, list]);

    // Starting values: From the day after its last report (or the day it
    // started), To yesterday (ongoingRow)
    const startRows = useCallback(
        (dates) =>
            Object.fromEntries(
                list.map((i) => [i.monkeyId, ongoingRow(dates[i.monkeyId], i.startedOn)])
            ),
        [list]
    );
    useEffect(() => {
        if (!ready) return;
        let cancelled = false;
        loadLatestReportDates(ids)
            .catch(() => ({}))
            .then((dates) => {
                if (cancelled) return;
                setLatest(dates);
                setTyped(startRows(dates));
            });
        return () => {
            cancelled = true;
        };
    }, [ready, ids, startRows]);

    if (!ready) return <LoadProblem list={list} />;
    const byId = (id) => monkeys.find((m) => m.id === id);
    const rows = list.map((i) => ({ integration: i, monkey: byId(i.monkeyId) })).filter((r) => r.monkey);
    const busy = status === "saving";
    const type = (monkeyId, field, value) => {
        setTyped((t) => ({ ...t, [monkeyId]: { ...t[monkeyId], [field]: value } }));
        setErrors((e) => ({ ...e, [monkeyId]: undefined }));
        setStatus(null);
    };

    async function save(event) {
        event.preventDefault();
        const { entries, errors: found } = checkReports(typed);
        setErrors(found);
        if (Object.keys(found).length) {
            setStatus({ problem: "Please check the reports marked below." });
            return;
        }
        if (!entries.length) {
            setStatus({ problem: "Nothing to save yet: write a report for at least one monkey." });
            return;
        }
        setStatus("saving");
        try {
            const saved = await addIntegrationReports(entries);
            const dates = await loadLatestReportDates(ids).catch(() => latest ?? {});
            setLatest(dates);
            setTyped(startRows(dates));
            setStatus({ done: `Saved ${saved} ${saved === 1 ? "report" : "reports"}.` });
        } catch (error) {
            setStatus({ problem: error.message });
        }
    }

    if (!rows.length) {
        return (
            <p className="RecordsPage-none">
                No integrations going on at the moment. Start one in <a href="#records/integration/current">Current Integrations</a>.
            </p>
        );
    }
    return (
        <form className="IntegrationPage-reports" onSubmit={save} noValidate>
            <p className="RecordsPage-hint">
                {canEnter
                    ? "Write a report for each monkey being integrated (leave one blank to skip it), then Save All."
                    : "The monkeys being integrated. Editors write their reports here."}
            </p>
            <ul className="IntegrationPage-cards">
                {rows.map(({ integration, monkey }) => {
                    const row = typed[monkey.id] ?? { from: "", to: "", report: "" };
                    const error = errors[monkey.id];
                    const id = `IntegrationPage-report-${monkey.id}`;
                    const last = latest?.[monkey.id];
                    return (
                        <li key={integration.id} className={`IntegrationPage-card${error ? " has-error" : ""}`}>
                            <div className="IntegrationPage-who">
                                <BabyPhoto monkey={monkey} />
                                <div className="RecordsPage-baby">
                                    <label className="RecordsPage-name" htmlFor={id}>
                                        {monkey.name}
                                    </label>
                                    <span className="RecordsPage-place">
                                        {integrationPlaceText(monkey)} · {INTEGRATION_KINDS[integration.kind]}
                                        {!isCurrent(integration.status) && integration.endedOn && (
                                            <> · {INTEGRATION_STATUSES[integration.status]} {longDate(integration.endedOn)}</>
                                        )}
                                    </span>
                                </div>
                                <span className="IntegrationPage-last">
                                    {last ? `Last report to ${longDate(last)}` : "No reports yet"}
                                </span>
                            </div>
                            {canEnter && (
                                <>
                                    <div className="IntegrationPage-dates">
                                        <label>
                                            <span>From</span>
                                            <input
                                                type="date"
                                                value={row.from}
                                                max={dayText(new Date())}
                                                onChange={(e) => type(monkey.id, "from", e.target.value)}
                                                aria-label={`From, ${monkey.name}`}
                                            />
                                        </label>
                                        <label>
                                            <span>To</span>
                                            <input
                                                type="date"
                                                value={row.to}
                                                max={dayText(new Date())}
                                                onChange={(e) => type(monkey.id, "to", e.target.value)}
                                                aria-label={`To, ${monkey.name}`}
                                            />
                                        </label>
                                    </div>
                                    <textarea
                                        id={id}
                                        className="IntegrationPage-report"
                                        rows={4}
                                        maxLength={MAX_REPORT}
                                        placeholder="How the integration went"
                                        value={row.report}
                                        onChange={(e) => type(monkey.id, "report", e.target.value)}
                                        aria-invalid={Boolean(error)}
                                        aria-describedby={`${id}-count${error ? ` ${id}-error` : ""}`}
                                    />
                                    <div className="IntegrationPage-under">
                                        {error ? (
                                            <span className="RecordsPage-error" id={`${id}-error`}>
                                                {error}
                                            </span>
                                        ) : (
                                            <span />
                                        )}
                                        <span className="IntegrationPage-count" id={`${id}-count`}>
                                            {row.report.length} / {MAX_REPORT}
                                        </span>
                                    </div>
                                </>
                            )}
                        </li>
                    );
                })}
            </ul>
            {canEnter && (
                <div className="RecordsPage-actions">
                    <button type="submit" className="Modal-edit is-confirm" disabled={busy}>
                        {busy ? "Saving…" : "Save All"}
                    </button>
                    {status?.done && (
                        <p className="RecordsPage-done" role="status">
                            {status.done}
                        </p>
                    )}
                    {status?.problem && (
                        <p className="RecordsPage-problem" role="alert">
                            {status.problem}
                        </p>
                    )}
                </div>
            )}
        </form>
    );
}

// ---- Current Integrations ----

// "Start integration for Poppy?": Confirm (green) or Cancel
function StartDialog({ monkey, busy, problem, onConfirm, onCancel }) {
    const cancelRef = useRef(null);
    useDialog(true, cancelRef, { onClose: busy ? () => {} : onCancel });
    return (
        <>
            <div className="RecordsPage-scrim" />
            <div className="RecordsPage-dialog" role="dialog" aria-modal="true" aria-labelledby="IntegrationPage-startTitle">
                <h2 id="IntegrationPage-startTitle">Start integration for {monkey.name}?</h2>
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <div className="RecordsPage-dialogButtons">
                    <button type="button" className="Modal-edit is-confirm" onClick={onConfirm} disabled={busy}>
                        {busy ? "Starting…" : "Confirm"}
                    </button>
                    <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy} ref={cancelRef}>
                        Cancel
                    </button>
                </div>
            </div>
        </>
    );
}

// + New Integration: find the monkey, the date it started and the type
function NewIntegration({ choices, onStart, onCancel }) {
    const [search, setSearch] = useState("");
    const [monkeyId, setMonkeyId] = useState(null);
    const [startedOn, setStartedOn] = useState(() => dayText(new Date()));
    const [kind, setKind] = useState("");
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const chosen = choices.find((m) => m.id === monkeyId) ?? null;
    const found = search.trim() ? choices.filter((m) => matchesSearch(m, search)).slice(0, 8) : [];
    const ready = Boolean(chosen && startedOn && startedOn <= dayText(new Date()) && kind);

    async function confirm() {
        setBusy(true);
        setProblem(null);
        try {
            await onStart(chosen, { startedOn, kind });
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }

    return (
        <div className="IntegrationPage-new">
            <h2 className="RecordsPage-subhead">New Integration</h2>
            {chosen ? (
                <div className="IntegrationPage-chosen">
                    <BabyPhoto monkey={chosen} />
                    <div className="RecordsPage-baby">
                        <span className="RecordsPage-name">{chosen.name}</span>
                        <span className="RecordsPage-place">{fullName(integrationPlace(chosen))}</span>
                    </div>
                    <button type="button" className="Modal-edit is-soft" onClick={() => setMonkeyId(null)}>
                        Change
                    </button>
                </div>
            ) : (
                <div className="IntegrationPage-find">
                    <label className="IntegrationPage-search">
                        <IconSearch size={16} aria-hidden="true" />
                        <input
                            type="search"
                            value={search}
                            placeholder="Search introcage monkeys"
                            onChange={(e) => setSearch(e.target.value)}
                            aria-label="Search introcage monkeys"
                        />
                    </label>
                    {search.trim() && (
                        <ul className="IntegrationPage-found" aria-label="Monkeys found">
                            {found.length ? (
                                found.map((m) => (
                                    <li key={m.id}>
                                        <button type="button" onClick={() => setMonkeyId(m.id)}>
                                            <BabyPhoto monkey={m} open={false} />
                                            <span className="RecordsPage-baby">
                                                <span className="RecordsPage-name">{m.name}</span>
                                                <span className="RecordsPage-place">{fullName(integrationPlace(m))}</span>
                                            </span>
                                        </button>
                                    </li>
                                ))
                            ) : (
                                <li className="RecordsPage-none">
                                    No introcage monkey found (or it already has an integration going on).
                                </li>
                            )}
                        </ul>
                    )}
                </div>
            )}
            <div className="IntegrationPage-dates">
                <label>
                    <span>Date Started</span>
                    <input type="date" value={startedOn} max={dayText(new Date())} onChange={(e) => setStartedOn(e.target.value)} />
                </label>
                <label>
                    <span>Type</span>
                    <select value={kind} onChange={(e) => setKind(e.target.value)}>
                        <option value="">Choose…</option>
                        {Object.entries(INTEGRATION_KINDS).map(([id, label]) => (
                            <option key={id} value={id}>
                                {label}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {/* (to check before starting: it's kept with the integration) */}
            {chosen && kind && (
                <p className="RecordsPage-hint">
                    Starts a {INTEGRATION_KINDS[kind].toLowerCase()} integration at {fullName(integrationPlace(chosen))}.
                </p>
            )}
            <div className="RecordsPage-actions">
                <button type="button" className="Modal-edit is-confirm" disabled={!ready} onClick={() => setAsking(true)}>
                    Start Integration
                </button>
                <button type="button" className="Modal-edit is-cancel" onClick={onCancel}>
                    Cancel
                </button>
            </div>
            {asking && (
                <StartDialog
                    monkey={chosen}
                    busy={busy}
                    problem={problem}
                    onConfirm={confirm}
                    onCancel={() => {
                        setAsking(false);
                        setProblem(null);
                    }}
                />
            )}
        </div>
    );
}

// Status Update for one integration: choose the new status and its date
// (today to start with; not before it started) and, for On Hold, Completed
// and Cancelled, notes for the integration record; then Confirm shows what
// it will do and asks again
function StatusDialog({ integration, monkey, onSave, onCancel }) {
    const cancelRef = useRef(null);
    const choices = Object.keys(INTEGRATION_STATUSES).filter((s) => s !== integration.status);
    const [status, setStatus] = useState("");
    const [date, setDate] = useState(() => dayText(new Date()));
    const [notes, setNotes] = useState("");
    const [checking, setChecking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    // All its reports in? (asked before any status change) and its last
    // report's end, to help: undefined (loading), null (none) or a date
    const [allIn, setAllIn] = useState(false);
    const [lastReport, setLastReport] = useState(undefined);
    useEffect(() => {
        let current = true;
        loadLatestReportDates([monkey.id])
            .then((dates) => current && setLastReport(dates[monkey.id] ?? null))
            .catch(() => current && setLastReport(undefined));
        return () => {
            current = false;
        };
    }, [monkey.id]);
    useDialog(true, cancelRef, { onClose: busy ? () => {} : onCancel });
    const word = INTEGRATION_STATUSES[status];
    const tooEarly = Boolean(date) && date < integration.startedOn;
    const withNotes = NOTE_STATUSES.includes(status);
    const notesNeeded = NOTES_REQUIRED.includes(status);
    const ready = Boolean(status && date && !tooEarly && date <= dayText(new Date()) && (!notesNeeded || notes.trim()) && allIn);

    async function save() {
        setBusy(true);
        setProblem(null);
        try {
            await onSave({ status, date, notes: withNotes ? notes : "" });
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }

    return (
        <>
            <div className="RecordsPage-scrim" />
            <div className="RecordsPage-dialog" role="dialog" aria-modal="true" aria-labelledby="IntegrationPage-statusTitle">
                <h2 id="IntegrationPage-statusTitle">
                    {checking ? `Mark ${monkey.name}'s integration as ${word}?` : `Status Update: ${monkey.name}`}
                </h2>
                {checking ? (
                    <p className={`StatusUpdate-warning${status === "cancelled" ? "" : " is-restore"}`}>
                        <IconAlertTriangle size={18} aria-hidden="true" />
                        <span>
                            {isCurrent(status)
                                ? `It stays in Current Integrations, as ${word} from ${longDate(date)}.`
                                : `It will end on ${longDate(date)}, and stays in Current Integrations as ${word} for ${PAST_MONTHS} months.`}
                            {` Adds "${statusRecord(status, withNotes ? notes : "")}" to ${monkey.name}'s Rehabilitation records${
                                withNotes ? " and Integration reports" : ""
                            }.`}
                        </span>
                    </p>
                ) : (
                    <>
                        <p>
                            Now: <strong>{INTEGRATION_STATUSES[integration.status]}</strong>
                        </p>
                        <label className="IntegrationPage-choose">
                            <span>New Status</span>
                            <select value={status} onChange={(e) => setStatus(e.target.value)}>
                                <option value="">Choose…</option>
                                {choices.map((s) => (
                                    <option key={s} value={s}>
                                        {INTEGRATION_STATUSES[s]}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="IntegrationPage-choose">
                            <span>{STATUS_DATE_LABELS[status] ?? "Date"}</span>
                            <input
                                type="date"
                                value={date}
                                min={integration.startedOn}
                                max={dayText(new Date())}
                                onChange={(e) => setDate(e.target.value)}
                                aria-invalid={tooEarly}
                            />
                        </label>
                        {tooEarly && (
                            <p className="RecordsPage-error">
                                The date can't be before it started ({longDate(integration.startedOn)}).
                            </p>
                        )}
                        {withNotes && (
                            <label className="IntegrationPage-choose">
                                <span>{notesNeeded ? "Notes" : "Notes (optional)"}</span>
                                <textarea
                                    className="IntegrationPage-report"
                                    rows={3}
                                    maxLength={MAX_REPORT - 30}
                                    placeholder={STATUS_NOTE_HINTS[status]}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                />
                            </label>
                        )}
                        {/* Reports first: a status changes once they're all in */}
                        <label className="IntegrationPage-allIn">
                            <input type="checkbox" checked={allIn} onChange={(e) => setAllIn(e.target.checked)} />
                            <span>
                                All integration reports are entered
                                <small>
                                    {lastReport === undefined
                                        ? "Enter any missing ones in Reports first."
                                        : lastReport
                                          ? `Last report to ${longDate(lastReport)}. Enter any missing ones in Reports first.`
                                          : "No reports yet. Enter any missing ones in Reports first."}
                                </small>
                            </span>
                        </label>
                    </>
                )}
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <div className="RecordsPage-dialogButtons">
                    {checking ? (
                        <>
                            <button
                                type="button"
                                className="Modal-edit is-confirm"
                                onClick={save}
                                disabled={busy}
                            >
                                {busy ? "Saving…" : "Confirm"}
                            </button>
                            <button type="button" className="Modal-edit is-blue-outline" onClick={() => setChecking(false)} disabled={busy} ref={cancelRef}>
                                Back
                            </button>
                        </>
                    ) : (
                        <>
                            <button type="button" className="Modal-edit is-confirm" onClick={() => setChecking(true)} disabled={!ready}>
                                Confirm
                            </button>
                            <button type="button" className="Modal-edit is-cancel" onClick={onCancel} ref={cancelRef}>
                                Cancel
                            </button>
                        </>
                    )}
                </div>
            </div>
        </>
    );
}

// How far back the completed and cancelled ones go
export const PAST_MONTHS = 24;

// Active, then On Hold, then Completed and Cancelled; in each, the latest
// update (status change, else start) first
const STATUS_ORDER = { active: 0, on_hold: 1, completed: 2, cancelled: 2 };
const latestUpdate = (i) => i.statusOn ?? i.endedOn ?? i.startedOn ?? "";
const byStatusThenLatest = (a, b) =>
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || latestUpdate(b).localeCompare(latestUpdate(a)) || b.id - a.id;

// The integrations as a table: Monkey, Location, Started, Type, Status
// (with Update, onUpdate given; an ended one: the day it ended)
function IntegrationTable({ label, rows, onUpdate = null }) {
    return (
        <div className="IntegrationPage-table" role="table" aria-label={label}>
            <div className="IntegrationPage-row IntegrationPage-head" role="row">
                <span role="columnheader">Monkey</span>
                <span role="columnheader">Location</span>
                <span role="columnheader">Started</span>
                <span role="columnheader">Type</span>
                <span role="columnheader">Status</span>
            </div>
            {rows.map(({ integration, monkey }) => (
                <div className="IntegrationPage-row" role="row" key={integration.id}>
                    <span className="IntegrationPage-monkey" role="cell">
                        <BabyPhoto monkey={monkey} />
                        <span className="RecordsPage-name">{monkey.name}</span>
                    </span>
                    <span className="IntegrationPage-place" role="cell">
                        {integrationPlaceText(monkey) || "–"}
                    </span>
                    <span className="IntegrationPage-started" role="cell">
                        {longDate(integration.startedOn)}
                    </span>
                    <span className="IntegrationPage-kind" role="cell">
                        {INTEGRATION_KINDS[integration.kind]}
                    </span>
                    <span className="IntegrationPage-statusCell" role="cell">
                        <span className={`IntegrationPage-status is-${integration.status}`}>{INTEGRATION_STATUSES[integration.status]}</span>
                        {!isCurrent(integration.status) && integration.endedOn && (
                            <span className="IntegrationPage-ended">{longDate(integration.endedOn)}</span>
                        )}
                        {onUpdate && isCurrent(integration.status) && (
                            <button
                                type="button"
                                className="Modal-edit is-soft IntegrationPage-update"
                                aria-label={`Update, ${monkey.name}`}
                                onClick={() => onUpdate(integration)}
                            >
                                <IconPencil size={16} aria-hidden="true" />
                                Update
                            </button>
                        )}
                    </span>
                </div>
            ))}
        </div>
    );
}

function CurrentPage({ monkeys, canEnter }) {
    // (those going on, and those ended in the last PAST_MONTHS: Past)
    const [since] = useState(() => monthsBefore(dayText(new Date()), PAST_MONTHS));
    const { list: all, setList } = useIntegrations(since);
    const [adding, setAdding] = useState(false);
    const [done, setDone] = useState(null);
    // The integration having its Status Update (its id), or null
    const [updating, setUpdating] = useState(null);
    // (an ended one stays when its monkey has since left)
    const left = useLeftMonkeys();
    if (!Array.isArray(all)) return <LoadProblem list={all} />;
    const list = all.filter((i) => isCurrent(i.status));
    const rows = [...all]
        .sort(byStatusThenLatest)
        .map((i) => ({
            integration: i,
            monkey: (isCurrent(i.status) ? monkeys : withLeft(monkeys, left)).find((m) => m.id === i.monkeyId),
        }))
        .filter((r) => r.monkey);

    async function start(monkey, values) {
        const started = await startIntegration(monkey.id, values);
        setList((l) => [...l, started].sort((a, b) => a.startedOn.localeCompare(b.startedOn) || a.id - b.id));
        setAdding(false);
        setDone(`Integration started for ${monkey.name}.`);
    }

    // The status, then (On Hold, Completed, Cancelled) its entry in the
    // monkey's integration record: if only that fails, the status stays
    // saved and the message says to add it in Reports
    async function changeStatus(integration, monkey, { status, date, notes = "" }) {
        // (the database adds its Integration record to the monkey's
        // Rehabilitation records: integration-records.sql)
        const saved = await updateIntegrationStatus(integration.id, { status, date, notes });
        let entryProblem = "";
        if (NOTE_STATUSES.includes(saved.status)) {
            try {
                await addIntegrationReports([{ monkeyId: monkey.id, from: date, to: date, report: statusReport(saved.status, notes) }]);
            } catch (error) {
                entryProblem = ` Its entry couldn't be added to the Integration reports (${error.message}), so please add it in Reports.`;
            }
        }
        setList((l) => l.map((i) => (i.id === saved.id ? saved : i)));
        setUpdating(null);
        setDone(`${monkey.name}'s integration is now ${INTEGRATION_STATUSES[saved.status]}.${entryProblem}`);
    }
    const open = rows.find((r) => r.integration.id === updating);

    return (
        <>
            <p className="RecordsPage-hint">
                The monkeys being integrated now, then those completed or cancelled in the last {PAST_MONTHS} months.
                {canEnter && " Start a new one with New Integration."}
            </p>
            {canEnter &&
                (adding ? (
                    <NewIntegration choices={integrationChoices(monkeys, list)} onStart={start} onCancel={() => setAdding(false)} />
                ) : (
                    <button
                        type="button"
                        className="Modal-edit is-action-outline IntegrationPage-add"
                        onClick={() => {
                            setAdding(true);
                            setDone(null);
                        }}
                    >
                        <IconPlus size={18} aria-hidden="true" />
                        New Integration
                    </button>
                ))}
            {done && (
                <p className="RecordsPage-done" role="status">
                    {done}
                </p>
            )}
            {rows.length ? (
                <IntegrationTable
                    label="Integrations"
                    rows={rows}
                    onUpdate={
                        canEnter
                            ? (integration) => {
                                  setUpdating(integration.id);
                                  setDone(null);
                              }
                            : null
                    }
                />
            ) : (
                <p className="RecordsPage-none">No integrations going on, or ended in the last {PAST_MONTHS} months.</p>
            )}
            {open && (
                <StatusDialog
                    integration={open.integration}
                    monkey={open.monkey}
                    onSave={(values) => changeStatus(open.integration, open.monkey, values)}
                    onCancel={() => setUpdating(null)}
                />
            )}
        </>
    );
}

// kind: "reports" or "current" (RECORD_KINDS)
function IntegrationRecordsPage({ kind, monkeys, canEnter }) {
    return kind.id === "reports" ? (
        <ReportsPage monkeys={monkeys} canEnter={canEnter} />
    ) : (
        <CurrentPage monkeys={monkeys} canEnter={canEnter} />
    );
}

export default IntegrationRecordsPage;
