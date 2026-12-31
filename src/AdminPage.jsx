import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { IconArchive, IconCheck, IconTableExport, IconFileText, IconHistory, IconMail, IconMinus, IconPlaneArrival, IconPencil, IconPlus, IconPresentation, IconUsers } from "@tabler/icons-react";
import { useAuth } from "./auth";
import { addStaff, loadStaff, saveStaffName, saveStaffRole, saveStatus } from "./monkeyData";
import { Choice, Crumbs } from "./PagePicker";
import { ArchiveList, useArchive } from "./MonkeyArchive";
import MonkeyPage from "./MonkeyPage";
import StaffActivity from "./StaffActivity";
import MorningBrief from "./MorningBrief";
import WeeklyReports from "./WeeklyReports";
import MonkeyIntake from "./MonkeyIntake";
import ExportRecords from "./ExportRecords";
// (only loaded when it's opened)
const YearEndPresentation = lazy(() => import("./YearEndPresentation"));
import { ARCHIVE_ROUTE, STATUS_WORDS, archiveIdFromRoute, isBandit } from "./monkeyStatus";
import "./ConfirmBubble.css";
import "./AdminPage.css";

// The Admin Dashboard (#admin, admins only: from the side rail / ☰ menu,
// under Add New Monkey): a choice of parts, like the Records page.
//   Staff Access (#admin/staff)     who can do what (each user type), and
//                                   every staff account, with its user type
//                                   and full name to change, and Add Staff
//                                   (emails an invitation). Nobody can be
//                                   made an admin here (Mark does that).
//                                   (The database checks these too:
//                                   admin-dashboard.sql, staff-names.sql.)
//   Staff Activity (#admin/activity) what each staff member has added,
//                                   changed or deleted (StaffActivity.jsx;
//                                   looking only, for now)
//   Monkey Archive (#admin/archive) the monkeys no longer at the sanctuary
//                                   (MonkeyArchive.jsx); each one's Full
//                                   Profile (#admin/archive/<name>-<id>),
//                                   with Status Update to change its status
//                                   or restore it (monkey-archive.sql)
//   Export Records (#admin/export)  a year's records as one Excel file
//                                   (ExportRecords.jsx)
//   Monkey Intake (#admin/intake)   a year's arrivals, releases, deaths,
//                                   escaped and missing (MonkeyIntake.jsx),
//                                   as Excel or PDF
//   Year End Presentation           a year's look back for staff and
//     (#admin/year-end)             volunteers, made from the records
//                                   (YearEndPresentation.jsx): Present, PDF
//   Weekly Reports (#admin/reports) your own weekly report email: on or off,
//                                   when, and what's in it (WeeklyReports.jsx)

// The user types, in the table's order (visitors: not signed in)
export const USER_TYPES = [
    { id: "visitor", label: "Visitors", short: "Visit." },
    { id: "limited", label: "Limited", short: "Ltd." },
    { id: "maintenance", label: "Maintenance", short: "Maint." },
    { id: "editor", label: "Editors", short: "Editor" },
    { id: "admin", label: "Admins", short: "Admin" },
];

// The types an account can be given
export const ROLES = [
    { id: "admin", label: "Admin" },
    { id: "editor", label: "Editor" },
    { id: "maintenance", label: "Maintenance" },
    { id: "limited", label: "Limited" },
];

// Who can do what: each row, the user types that can
export const ACCESS = [
    { what: "Monkey cards, with Feeding", who: ["visitor", "limited", "maintenance", "editor", "admin"] },
    { what: "Statistics, Interactive Map and Monkey Guesser", who: ["visitor", "limited", "maintenance", "editor", "admin"] },
    { what: "Full Profile, Monitoring Notes, Injuries and Integration Reports", who: ["limited", "maintenance", "editor", "admin"] },
    { what: "Documents (PDFs)", who: ["limited", "maintenance", "editor", "admin"] },
    { what: "Log maintenance (and change their own)", who: ["maintenance", "editor", "admin"] },
    { what: "Edit monkey cards (Bio, features, Feeding, Monitoring) and Quick Actions", who: ["editor", "admin"] },
    { what: "Add Photos", who: ["editor", "admin"] },
    { what: "Add records: injuries, reports, arrival info (and change their own)", who: ["editor", "admin"] },
    { what: "Edit Full Profiles (every detail)", who: ["admin"] },
    { what: "Add and delete monkeys", who: ["admin"] },
    { what: "Enclosure details and troops", who: ["admin"] },
    { what: "Change or delete anyone's records", who: ["admin"] },
    { what: "Status Update and the Monkey Archive", who: ["admin"] },
    { what: "Prepare deworming lists", who: ["admin"] },
    { what: "Admin Dashboard: user types, Staff Activity, Monkey Intake, Year End Presentation and Weekly Reports", who: ["admin"] },
];

function AccessTable() {
    return (
        <table className="Admin-access">
            <thead>
                <tr>
                    <th scope="col">
                        <span className="Admin-visuallyHidden">What</span>
                    </th>
                    {USER_TYPES.map((type) => (
                        <th key={type.id} scope="col">
                            <abbr title={type.label} className="Admin-short">{type.short}</abbr>
                            <span className="Admin-long">{type.label}</span>
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {ACCESS.map((row) => (
                    <tr key={row.what}>
                        <th scope="row">{row.what}</th>
                        {USER_TYPES.map((type) => (
                            <td key={type.id}>
                                {row.who.includes(type.id) ? (
                                    <IconCheck className="Admin-yes" size={18} stroke={2.5} aria-label="Yes" />
                                ) : (
                                    <IconMinus className="Admin-no" size={16} aria-label="No" />
                                )}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export const NO_ADMIN_UPGRADE = "Upgrading to admin is disabled, please request access changes to Mark";

// A small bubble above the user type (ConfirmBubble's look) saying making
// an admin is off; OK, Escape or a tap anywhere else puts it away
function NoAdminBubble({ onClose }) {
    const ref = useRef(null);
    const okRef = useRef(null);
    useEffect(() => {
        okRef.current?.focus();
        const handlePointerDown = (event) => !ref.current?.contains(event.target) && onClose();
        const handleKeyDown = (event) => event.key === "Escape" && onClose();
        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose]);
    return (
        <span className="ConfirmBubble Admin-bubble" role="alertdialog" aria-label={NO_ADMIN_UPGRADE} ref={ref}>
            <span className="ConfirmBubble-question">{NO_ADMIN_UPGRADE}</span>
            <span className="ConfirmBubble-buttons">
                <button type="button" className="Modal-edit is-blue" onClick={onClose} ref={okRef}>
                    OK
                </button>
            </span>
        </span>
    );
}

// (as the database: staff-names.sql)
const LONGEST_NAME = 80;

// Add Staff: their name, email and user type → an invitation by email
function AddStaffForm({ onAdded, onCancel }) {
    const [form, setForm] = useState({ name: "", email: "", role: "" });
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const nameRef = useRef(null);
    useEffect(() => nameRef.current?.focus(), []);
    const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
    async function send(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setProblem(null);
        const values = { name: form.name.trim(), email: form.email.trim(), role: form.role };
        try {
            await addStaff(values);
            onAdded(values);
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }
    return (
        <form className="Admin-add" onSubmit={send} aria-label="Add Staff">
            <label>
                <span>Full Name</span>
                <input ref={nameRef} type="text" autoComplete="off" required pattern=".*\S.*" maxLength={LONGEST_NAME} value={form.name} onChange={set("name")} disabled={busy} />
            </label>
            <label>
                <span>User Type</span>
                <select required value={form.role} onChange={set("role")} disabled={busy}>
                    <option value="" disabled>
                        Choose…
                    </option>
                    {ROLES.filter((role) => role.id !== "admin").map((role) => (
                        <option key={role.id} value={role.id}>
                            {role.label}
                        </option>
                    ))}
                </select>
            </label>
            <label className="is-wide">
                <span>Email</span>
                <input type="email" autoComplete="off" required maxLength={254} value={form.email} onChange={set("email")} disabled={busy} />
            </label>
            <p className="Admin-note is-wide">They&rsquo;ll get an email with a link to choose their password.</p>
            {problem && (
                <p className="Admin-error is-wide" role="alert">
                    {problem}
                </p>
            )}
            <div className="Admin-addButtons is-wide">
                <button type="submit" className="Modal-edit is-confirm" disabled={busy}>
                    {busy ? "Sending…" : "Send Invitation"}
                </button>
                <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

// Someone's full name being changed, in its place in the list
function NameForm({ person, onSaved, onCancel }) {
    const [name, setName] = useState(person.name ?? "");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const ref = useRef(null);
    useEffect(() => ref.current?.focus(), []);
    async function save(event) {
        event.preventDefault();
        const clean = name.trim().replace(/\s+/g, " ");
        if (busy || !clean) return;
        if (clean === person.name) return onCancel();
        setBusy(true);
        setProblem(null);
        try {
            await saveStaffName(person.userId, clean);
            onSaved(clean);
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }
    return (
        <form className="Admin-rename" onSubmit={save}>
            <input
                ref={ref}
                type="text"
                autoComplete="off"
                aria-label={`Full name for ${person.email}`}
                placeholder="Full Name"
                maxLength={LONGEST_NAME}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => event.key === "Escape" && onCancel()}
                disabled={busy}
            />
            <button type="submit" className="Modal-edit is-confirm" disabled={busy || !name.trim()}>
                {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy}>
                Cancel
            </button>
            {problem && (
                <span className="Admin-error" role="alert">
                    {problem}
                </span>
            )}
        </form>
    );
}

function StaffList() {
    const { user } = useAuth();
    // Add Staff open; what was just done; whose name is being changed
    const [adding, setAdding] = useState(false);
    const [done, setDone] = useState(null);
    const [naming, setNaming] = useState(null);
    // null: loading; "failed": couldn't load
    const [staff, setStaff] = useState(null);
    // userId → "saving" or an error message
    const [status, setStatus] = useState({});
    // whose user type has the "no admins" bubble showing
    const [noAdminFor, setNoAdminFor] = useState(null);

    useEffect(() => {
        let cancelled = false;
        loadStaff()
            .then((list) => !cancelled && setStaff(list))
            .catch((error) => {
                console.error("Loading the staff list failed:", error);
                if (!cancelled) setStaff("failed");
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const changeRole = async (person, role) => {
        // (making an admin is off: the bubble, and it stays as it was)
        if (role === "admin") {
            setNoAdminFor(person.userId);
            return;
        }
        setStatus((s) => ({ ...s, [person.userId]: "saving" }));
        try {
            await saveStaffRole(person.userId, role);
            setStaff((list) => list.map((p) => (p.userId === person.userId ? { ...p, role } : p)));
            setStatus((s) => ({ ...s, [person.userId]: undefined }));
        } catch (error) {
            setStatus((s) => ({ ...s, [person.userId]: error.message }));
        }
    };

    const closeNoAdmin = useCallback(() => setNoAdminFor(null), []);

    // (the list again, with the new account in its place)
    async function added({ name, email }) {
        setAdding(false);
        setDone(`Invitation sent to ${name} (${email}).`);
        try {
            setStaff(await loadStaff());
        } catch (error) {
            console.error("Loading the staff list again failed:", error);
        }
    }

    if (staff === null) return <p className="Admin-note">Loading staff…</p>;
    if (staff === "failed") {
        return <p className="Admin-note is-error">Couldn't load the staff list. Please check your connection and try again.</p>;
    }
    return (
        <>
            <div className="Admin-staffTop">
                <p className="Admin-count">{staff.length === 1 ? "1 account" : `${staff.length} accounts`}</p>
                {!adding && (
                    <button
                        type="button"
                        className="Modal-edit is-action-outline"
                        onClick={() => {
                            setAdding(true);
                            setDone(null);
                        }}
                    >
                        <IconPlus size={18} aria-hidden="true" />
                        Add Staff
                    </button>
                )}
            </div>
            {adding && <AddStaffForm onAdded={added} onCancel={() => setAdding(false)} />}
            {done && (
                <p className="Admin-note is-done" role="status">
                    {done}
                </p>
            )}
            <ul className="Admin-staff">
                {staff.map((person) => {
                    const isMe = person.userId === user?.id;
                    const state = status[person.userId];
                    const name = person.name ?? person.email.split("@")[0];
                    return (
                        <li key={person.userId} className="Admin-person">
                            {naming === person.userId ? (
                                <NameForm
                                    person={person}
                                    onSaved={(saved) => {
                                        setStaff((list) => list.map((p) => (p.userId === person.userId ? { ...p, name: saved } : p)));
                                        setNaming(null);
                                    }}
                                    onCancel={() => setNaming(null)}
                                />
                            ) : (
                            <>
                            <div className="Admin-who">
                                <span className="Admin-name">
                                    <span>
                                        {name}
                                        {isMe && <span className="Admin-you"> (you)</span>}
                                    </span>
                                    <button
                                        type="button"
                                        className="Admin-nameEdit"
                                        aria-label={`Edit Name, ${name}`}
                                        title="Edit Name"
                                        onClick={() => setNaming(person.userId)}
                                    >
                                        <IconPencil size={16} aria-hidden="true" />
                                    </button>
                                </span>
                                <span className="Admin-email">{person.email}</span>
                                {state && state !== "saving" && <span className="Admin-error" role="alert">{state}</span>}
                            </div>
                            <span className="Admin-roleWrap">
                            {noAdminFor === person.userId && <NoAdminBubble onClose={closeNoAdmin} />}
                            <select
                                className="Admin-role"
                                value={person.role ?? ""}
                                onChange={(event) => changeRole(person, event.target.value)}
                                // (your own can't be changed: no locking yourself out)
                                disabled={isMe || state === "saving"}
                                aria-label={`User type for ${name}`}
                                title={isMe ? "You can't change your own user type" : undefined}
                            >
                                {!person.role && (
                                    <option value="" disabled>
                                        No access
                                    </option>
                                )}
                                {ROLES.map((role) => (
                                    <option key={role.id} value={role.id}>
                                        {role.label}
                                    </option>
                                ))}
                            </select>
                            </span>
                            </>
                            )}
                        </li>
                    );
                })}
            </ul>
        </>
    );
}

// The dashboard's headings, in order, each with its parts (PARTS' group)
const GROUPS = [
    { id: "app", title: "App Management" },
    { id: "records", title: "Records" },
    { id: "reports", title: "Reports" },
];

const PARTS = [
    { id: "staff", group: "app", title: "Staff Access", sub: "What each user type can do, and every account's user type", Icon: IconUsers },
    { id: "activity", group: "app", title: "Staff Activity", sub: "What each staff member has added, changed or deleted", Icon: IconHistory },
    { id: "archive", group: "records", title: "Monkey Archive", sub: "Monkeys no longer at the sanctuary: deceased, escaped, missing and released", Icon: IconArchive },
    { id: "intake", group: "records", title: "Monkey Intake", sub: "A year's arrivals, releases, deaths, escapes and missing monkeys, to download", Icon: IconPlaneArrival },
    { id: "export", group: "records", title: "Export Records", sub: "A year's records in one Excel file: intake, orphans, babies born on site, vet visits, vasectomies, microchips", Icon: IconTableExport },
    { id: "brief", group: "reports", title: "Morning Brief", sub: "Your daily 06:50 email: what needs doing, and what's in it", Icon: IconFileText },
    { id: "reports", group: "reports", title: "Weekly Reports", sub: "Your weekly report email: when it comes and what's in it", Icon: IconMail },
    { id: "year-end", group: "reports", title: "Year End Presentation", sub: "A look back at the year for staff and volunteers, to present or download", Icon: IconPresentation, tag: "In Progress" },
];

// "admin" → no part (the choices); "admin/staff"; "admin/archive" and an
// archived monkey's page ("admin/archive/poppy-12": its id)
function parseAdminRoute(route) {
    const [, partId] = route.split("/");
    return { part: PARTS.find((p) => p.id === partId) ?? null, archiveId: archiveIdFromRoute(route) };
}

function StaffAccess() {
    return (
        <>
            <section className="Admin-card" aria-labelledby="Admin-accessTitle">
                <h2 id="Admin-accessTitle">Access</h2>
                <p className="Admin-note">
                    What each user type can do. Visitors are anyone not signed in. Limited accounts see everything staff see
                    but can't change anything.
                </p>
                <AccessTable />
            </section>
            <section className="Admin-card" aria-labelledby="Admin-staffTitle">
                <h2 id="Admin-staffTitle">Staff</h2>
                <StaffList />
            </section>
        </>
    );
}

// An archived monkey's Full Profile, with Status Update: any other status,
// or back to the sanctuary (then it's in the list again: onRestored)
function ArchivedMonkey({ archive, id, staff, onRestored, inert, places, onEdit, onChipChanged }) {
    const back = { href: `#${ARCHIVE_ROUTE}`, label: "Monkey Archive" };
    if (archive.list === null) return <p className="Admin-note">Loading…</p>;
    const monkey = Array.isArray(archive.list) ? (archive.list.find((m) => m.id === id) ?? null) : null;
    // A Bandit: back to Wild (not the sanctuary), Deceased or Missing (never
    // Escaped or Released: nothing to escape from, already wild); anyone
    // else: not Wild
    const bandit = isBandit(monkey);
    const choices = monkey
        ? Object.keys(STATUS_WORDS).filter(
              (s) => s !== monkey.status && (bandit ? ["wild", "deceased", "missing"].includes(s) : s !== "wild")
          )
        : [];
    return (
        <MonkeyPage
            // (a new status: its page again, with its new Status record)
            key={monkey ? `${monkey.id}-${monkey.status}-${monkey.statusChanges?.length ?? 0}` : "none"}
            monkey={monkey}
            staff={staff}
            back={back}
            inert={inert}
            statusChoices={choices}
            places={places}
            onEdit={onEdit}
            onChipChanged={(m, chip) => (onChipChanged ? onChipChanged(m, chip) : archive.reload())}
            onStatusUpdate={async (m, values) => {
                const restored = await saveStatus(m.id, values);
                await archive.reload();
                if (restored) onRestored?.(restored);
            }}
        />
    );
}

// route: "admin", "admin/staff", "admin/archive"…
// staff: as MonkeyPage's (for an archived monkey's records)
// onRestored(monkey): one restored to the sanctuary
// onEdit(monkey): an archived monkey's Full Profile Edit (ShowPage's form);
// archiveVersion goes up when one's saved, so the archive reloads
function AdminPage({ route = "admin", staff = null, onRestored, inert = false, places = [], onEdit, archiveVersion = 0, onChipChanged }) {
    const { part, archiveId } = parseAdminRoute(route);
    const archive = useArchive(part?.id === "archive", archiveVersion);
    // An archived monkey's page: its Full Profile, as for any monkey
    if (archiveId !== null) {
        return (
            <ArchivedMonkey
                archive={archive}
                id={archiveId}
                staff={staff}
                onRestored={onRestored}
                inert={inert}
                places={places}
                onEdit={onEdit}
                onChipChanged={onChipChanged}
            />
        );
    }
    const crumbs = [{ href: "#admin", label: "Admin Dashboard" }, ...(part ? [{ label: part.title }] : [])];
    return (
        <div className="Admin" inert={inert}>
            <Crumbs crumbs={crumbs} />
            <h1 className="Admin-title">{crumbs.at(-1).label}</h1>
            {!part ? (
                <>
                    <p className="Admin-intro">For admins only.</p>
                    {GROUPS.map((g) => (
                        <section key={g.id} aria-labelledby={`Admin-${g.id}Title`}>
                            <h2 className="Admin-group" id={`Admin-${g.id}Title`}>
                                {g.title}
                            </h2>
                            <ul className="RecordsPage-choices">
                                {PARTS.filter((p) => p.group === g.id).map((p) => (
                                    <Choice key={p.id} href={`#admin/${p.id}`} Icon={p.Icon} title={p.title} sub={p.sub} tag={p.tag} />
                                ))}
                            </ul>
                        </section>
                    ))}
                </>
            ) : part.id === "staff" ? (
                <>
                    <p className="Admin-intro">For admins only.</p>
                    <StaffAccess />
                </>
            ) : part.id === "activity" ? (
                <StaffActivity />
            ) : part.id === "brief" ? (
                <>
                    <p className="Admin-intro">Your own daily summary, emailed at 06:50. Off until you turn it on.</p>
                    <MorningBrief />
                </>
            ) : part.id === "intake" ? (
                <>
                    <p className="Admin-intro">Arrivals, releases, deaths, and escaped or missing monkeys, by year.</p>
                    <MonkeyIntake />
                </>
            ) : part.id === "export" ? (
                <>
                    <p className="Admin-intro">A year&apos;s records, every sheet in one Excel file, with a summary first.</p>
                    <ExportRecords />
                </>
            ) : part.id === "year-end" ? (
                <>
                    <p className="Admin-intro">The year&apos;s arrivals, babies, integrations, releases and vet work, with a few fun facts.</p>
                    <Suspense fallback={<p className="Admin-note">Loading…</p>}>
                        <YearEndPresentation />
                    </Suspense>
                </>
            ) : part.id === "reports" ? (
                <>
                    <p className="Admin-intro">Your own weekly summary, by email. Off until you turn it on.</p>
                    <WeeklyReports />
                </>
            ) : (
                <>
                    <p className="Admin-intro">Monkeys no longer at the sanctuary. Their records stay on file.</p>
                    <section className="Admin-card" aria-label="Monkey Archive">
                        <ArchiveList list={archive.list} onRestored={onRestored} onArchiveChanged={archive.reload} />
                    </section>
                </>
            )}
        </div>
    );
}

export default AdminPage;
