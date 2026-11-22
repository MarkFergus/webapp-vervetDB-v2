import { useCallback, useEffect, useRef, useState } from "react";
import { IconPencil, IconTrash } from "@tabler/icons-react";
import useDialog from "./useDialog";
import { addMaintenance, deleteMaintenance, loadAllMaintenance, loadMaintenanceIssues, maintenanceKindsAvailable, saveMaintenance } from "./monkeyData";
import { EntryForm, MAINTENANCE_TYPES } from "./MaintenanceLog";
import { PlacePicker, TypeButtons } from "./MaintenancePickers";
import { IssuePhotos, IssuesTab } from "./MaintenanceIssues";
import { enclosureHash, isBuilding } from "./enclosures";
import { fullName } from "./places";
import { dayText } from "./babyRecords";
import { summaryDate } from "./feeding";
import { checkReport, filterReports, maintenancePlaces } from "./maintenanceRecords";
import ShowOlder, { useOlder } from "./ShowOlder";
import "./MaintenanceLog.css";
import "./IntegrationRecordsPage.css"; // (its search, dates and report box)
import "./MaintenanceRecordsPage.css";

// Records → Maintenance (staff): the enclosures' maintenance logs, all in
// one place (a report added here shows on its enclosure's page too).
//   Job List  the issues: what needs doing (MaintenanceIssues.jsx); fixing one adds a report
//   Log Job  a job done that wasn't an issue: find the enclosure or introcage, then the date, Routine or
//           Repair, and what was done (canLog: anyone with a role,
//           maintenance staff too)
//   History  every report, newest first: Routine / Repair and a place
//           picked from the search's list (an enclosure: its introcages
//           too); Edit and Delete their own (admins: anyone's)
//   live: the database has the log (false before enclosures.sql, or
//   offline); me: { userId, isAdmin }

const longDate = (date) => summaryDate(new Date(`${date}T00:00:00`));

// ---- Enter ----

function EnterForm({ enclosures, onAdded }) {
    const places = maintenancePlaces(enclosures);
    const blank = { place: null, doneOn: dayText(new Date()), kind: "", details: "" };
    const [form, setForm] = useState(blank);
    // null, "saving", { done } or { problem }
    const [status, setStatus] = useState(null);
    const change = (field, value) => {
        setForm((f) => ({ ...f, [field]: value }));
        setStatus(null);
    };

    async function save(event) {
        event.preventDefault();
        const { values, error } = checkReport(form, dayText(new Date()));
        if (error) {
            setStatus({ problem: error });
            return;
        }
        setStatus("saving");
        try {
            const saved = await addMaintenance(form.place.id, values);
            onAdded({ ...saved, enclosureId: form.place.id });
            // (the date stays: often several on the same day)
            setForm((f) => ({ ...blank, doneOn: f.doneOn }));
            setStatus({ done: `Saved for ${fullName(form.place.name)}.` });
        } catch (error) {
            setStatus({ problem: error.message });
        }
    }

    return (
        <form className="MaintenancePage-enter" onSubmit={save} noValidate>
            <p className="RecordsPage-hint">Finished a job that wasn't on the Job List? Log it here.</p>
            <div className="MaintenancePage-field">
                <span className="MaintenancePage-label">Enclosure or Introcage</span>
                <PlacePicker places={places} enclosures={enclosures} chosen={form.place} onChoose={(p) => change("place", p)} />
            </div>
            <div className="IntegrationPage-dates">
                <label>
                    <span>Date Done</span>
                    <input type="date" value={form.doneOn} max={dayText(new Date())} onChange={(e) => change("doneOn", e.target.value)} />
                </label>
                {maintenanceKindsAvailable() && (
                    <div className="MaintenancePage-field">
                        <span className="MaintenancePage-label">Maintenance Type</span>
                        <TypeButtons value={form.kind} onChange={(kind) => change("kind", kind)} />
                    </div>
                )}
            </div>
            <label className="MaintenancePage-field">
                <span className="MaintenancePage-label">Maintenance Details</span>
                <textarea
                    className="IntegrationPage-report"
                    rows={4}
                    value={form.details}
                    placeholder="e.g. Replaced the shade cloth on the climbing frame"
                    onChange={(e) => change("details", e.target.value)}
                />
            </label>
            <div className="RecordsPage-actions">
                <button type="submit" className="Modal-edit is-confirm" disabled={status === "saving"}>
                    {status === "saving" ? "Saving…" : "Save Report"}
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
        </form>
    );
}

// ---- View ----

// "Delete this report?": Delete (red) or Cancel
function DeleteDialog({ report, place, onConfirm, onCancel }) {
    const cancelRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    useDialog(true, cancelRef, { onClose: busy ? () => {} : onCancel });
    async function confirm() {
        setBusy(true);
        setProblem(null);
        try {
            await onConfirm();
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }
    return (
        <>
            <div className="RecordsPage-scrim" />
            <div className="RecordsPage-dialog" role="dialog" aria-modal="true" aria-labelledby="MaintenancePage-deleteTitle">
                <h2 id="MaintenancePage-deleteTitle">Delete this report?</h2>
                <p>
                    {place ? fullName(place.name) : "An enclosure"}, {longDate(report.doneOn)}: it goes from the enclosure's
                    page too.
                </p>
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <div className="RecordsPage-dialogButtons">
                    <button type="button" className="Modal-edit is-danger" onClick={confirm} disabled={busy}>
                        {busy ? "Deleting…" : "Delete"}
                    </button>
                    <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy} ref={cancelRef}>
                        Cancel
                    </button>
                </div>
            </div>
        </>
    );
}

// A Job Done report's photos: the job's Before (labelled only when there are
// After photos too) and After
function JobPhotos({ job }) {
    if (!job || !(job.photoPaths.length || job.donePhotoPaths?.length)) return null;
    const after = job.donePhotoPaths ?? [];
    return (
        <>
            <IssuePhotos paths={job.photoPaths} label={after.length ? "Before" : null} />
            {after.length > 0 && <IssuePhotos paths={after} label="After" />}
        </>
    );
}

//   jobs: the maintenance jobs, for a Job Done report's Before / After photos
function ViewList({ reports, enclosures, canLog, me, onSaved, onDeleted, jobs = [] }) {
    const [type, setType] = useState("all");
    const [search, setSearch] = useState("");
    const [picked, setPicked] = useState(null);
    // (the last 6 months: Show Older for more)
    const older = useOlder();
    const [editing, setEditing] = useState(null);
    const [deleting, setDeleting] = useState(null);
    const canChange = (r) => canLog && !me.offline && Boolean(me.isAdmin || (me.userId && r.loggedById === me.userId));
    const placeOf = (r) => enclosures.find((e) => e.id === r.enclosureId) ?? null;
    const matching = filterReports(reports, { type, search, placeId: picked?.id ?? null }, enclosures);
    const found = matching.filter((r) => older.within(r.doneOn));
    const hasInside = picked && enclosures.some((e) => e.parentId === picked.id);
    const filter = (fn) => (value) => fn(value);

    return (
        <>
            <p className="RecordsPage-hint">Every job that's been completed.</p>
            <div className="MaintenancePage-filters">
                <PlacePicker
                    places={maintenancePlaces(enclosures)}
                    enclosures={enclosures}
                    chosen={picked}
                    onChoose={filter(setPicked)}
                    onType={filter(setSearch)}
                    filtering
                    note={hasInside ? "With its introcages" : null}
                />
                {maintenanceKindsAvailable() && <TypeButtons value={type} onChange={filter(setType)} label="Show" withAll />}
            </div>
            <p className="MaintenancePage-count" role="status">
                {found.length === 1 ? "1 report" : `${found.length.toLocaleString("en-GB")} reports`} in the last {older.months} months
            </p>
            {found.length ? (
                <ol className="MaintenancePage-list">
                    {found.map((r) => {
                        const place = placeOf(r);
                        return (
                            <li key={r.id} className="MaintenancePage-report">
                                <div className="MaintenancePage-main">
                                    <div className="MaintenancePage-top">
                                        <time dateTime={r.doneOn}>{longDate(r.doneOn)}</time>
                                        {r.kind && <span className={`MaintenanceLog-kind is-${r.kind}`}>{MAINTENANCE_TYPES[r.kind]}</span>}
                                    </div>
                                    {editing === r.id ? (
                                        <EntryForm
                                            initial={{ doneOn: r.doneOn, kind: r.kind ?? "", details: r.details }}
                                            onSave={async (values) => {
                                                const saved = await saveMaintenance(r.id, values);
                                                onSaved({ ...saved, enclosureId: r.enclosureId });
                                                setEditing(null);
                                            }}
                                            onCancel={() => setEditing(null)}
                                            saveLabel="Save"
                                            busyLabel="Saving…"
                                        />
                                    ) : (
                                        // The place, then what was done, on one line
                                        <div className="MaintenancePage-details">
                                            {place && isBuilding(place) ? (
                                                // (a building: no page of its own)
                                                <span className="MaintenancePage-place">{fullName(place.name)}</span>
                                            ) : place ? (
                                                <a className="MaintenancePage-place" href={enclosureHash(place)}>
                                                    {fullName(place.name)}
                                                </a>
                                            ) : (
                                                <span className="MaintenancePage-place">–</span>
                                            )}
                                            <p>{r.details}</p>
                                        </div>
                                    )}
                                    {/* From Job Done: the job's photos, Before and After */}
                                    {editing !== r.id && <JobPhotos job={jobs.find((j) => j.reportId === r.id)} />}
                                </div>
                                {/* On the right: Edit / Delete, then who logged it */}
                                <div className="MaintenancePage-side">
                                    {canChange(r) && editing !== r.id && (
                                        <span className="MaintenanceLog-icons">
                                            <button
                                                type="button"
                                                className="MaintenanceLog-icon is-edit"
                                                aria-label={`Edit the report from ${longDate(r.doneOn)}`}
                                                title="Edit"
                                                onClick={() => setEditing(r.id)}
                                            >
                                                <IconPencil size={16} aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button"
                                                className="MaintenanceLog-icon is-delete"
                                                aria-label={`Delete the report from ${longDate(r.doneOn)}`}
                                                title="Delete"
                                                onClick={() => setDeleting(r)}
                                            >
                                                <IconTrash size={16} aria-hidden="true" />
                                            </button>
                                        </span>
                                    )}
                                    <span className="MaintenanceLog-who">{r.loggedBy ? `Logged by ${r.loggedBy}` : "Logged"}</span>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <p className="RecordsPage-none">
                    {!reports.length
                        ? "No maintenance reports yet."
                        : matching.length
                          ? `None in the last ${older.months} months.`
                          : "No reports match. Try another search or type."}
                </p>
            )}
            {matching.length > 0 && <ShowOlder months={older.months} hidden={matching.length - found.length} onOlder={older.older} />}
            {deleting && (
                <DeleteDialog
                    report={deleting}
                    place={placeOf(deleting)}
                    onConfirm={async () => {
                        await deleteMaintenance(deleting.id);
                        onDeleted(deleting.id);
                        setDeleting(null);
                    }}
                    onCancel={() => setDeleting(null)}
                />
            )}
        </>
    );
}

// ---- The page ----

// Newest first, by the day it was done
const inOrder = (list) => [...list].sort((a, b) => b.doneOn.localeCompare(a.doneOn) || b.id - a.id);

function MaintenanceRecordsPage({ enclosures, live, canLog, me = {} }) {
    const [tab, setTab] = useState("issues");
    // null (loading), "failed", or every report
    const [reports, setReports] = useState(null);
    // The jobs (for History's photos; a problem just leaves them off)
    const [jobs, setJobs] = useState([]);
    const load = useCallback(() => {
        loadAllMaintenance()
            .then(setReports)
            .catch(() => setReports("failed"));
    }, []);
    useEffect(() => {
        if (live) load();
    }, [live, load]);

    const shownTab = canLog ? tab : "view";
    // (each time History opens: a job just done shows its photos there)
    useEffect(() => {
        if (!live || shownTab !== "view") return undefined;
        let cancelled = false;
        loadMaintenanceIssues()
            .then((list) => !cancelled && setJobs(list))
            .catch(() => !cancelled && setJobs([]));
        return () => {
            cancelled = true;
        };
    }, [live, shownTab]);
    if (!live) return <p className="RecordsPage-none">Maintenance reports will show here once vervetDB is online.</p>;
    return (
        <>
            {canLog && (
                <div className="RecordsPage-tabRow">
                    <div className="RecordsPage-tabs" role="tablist" aria-label="Maintenance">
                        {[
                            ["issues", "Job List"],
                            ["enter", "Log Job"],
                            ["view", "History"],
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
            {shownTab === "issues" ? (
                <IssuesTab
                    enclosures={enclosures}
                    me={me}
                    onReportAdded={(r) => setReports((l) => (Array.isArray(l) ? inOrder([r, ...l]) : l))}
                />
            ) : reports === null ? (
                <p className="RecordsPage-none">Loading…</p>
            ) : reports === "failed" ? (
                <p className="RecordsPage-none RecordsPage-problem">
                    Couldn't load the maintenance reports. Please check your connection and try again.
                </p>
            ) : shownTab === "enter" ? (
                <EnterForm enclosures={enclosures} onAdded={(r) => setReports((l) => inOrder([r, ...l]))} />
            ) : (
                <ViewList
                    reports={reports}
                    enclosures={enclosures}
                    canLog={canLog}
                    me={me}
                    onSaved={(r) => setReports((l) => inOrder(l.map((x) => (x.id === r.id ? r : x))))}
                    onDeleted={(id) => setReports((l) => l.filter((x) => x.id !== id))}
                    jobs={jobs}
                />
            )}
        </>
    );
}

export default MaintenanceRecordsPage;
