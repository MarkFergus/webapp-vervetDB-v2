import { useCallback, useEffect, useRef, useState } from "react";
import { IconChevronDown, IconMars, IconRestore, IconSearch, IconTrash, IconVenus } from "@tabler/icons-react";
import { deleteMonkeyForever, loadArchive, loadDeletedMonkeys, restoreMonkey } from "./monkeyData";
import { summaryDate } from "./feeding";
import { placeName } from "./places";
import { isPlaceholderPhoto, thumbUrl } from "./photoPaths";
import { fallbackTo } from "./photoFallback";
import { ARCHIVED, STATUS_WORDS, archivePageHash } from "./monkeyStatus";
import "./MonkeyArchive.css";

// The Monkey Archive (Admin Dashboard, admins only): every monkey no longer
// at the sanctuary (Deceased, Escaped, Missing, Released), newest status
// change first. A row opens the monkey's Full Profile (there's no pop-up);
// its chevron shows the details and every status change underneath.
// Deleted (the last button): the monkeys deleted from their Full Profile,
// hidden from everything else (deleted-monkeys.sql): Restore, or Delete
// Forever (once their name is typed).

const dayText = (date) => summaryDate(new Date(`${date}T00:00:00`));

// The archive, loaded when it's first needed and kept while moving between
// the list and a profile. list: null (loading), "failed", "not-ready" (the
// database hasn't got it yet: monkey-archive.sql) or the monkeys.
// version: goes up when an archived monkey's changed (their Edit): loaded again
export function useArchive(enabled, version = 0) {
    const [list, setList] = useState(null);
    const reload = useCallback(async () => {
        try {
            setList(await loadArchive());
        } catch (error) {
            console.error("Loading the Monkey Archive failed:", error);
            setList(error?.code === "42703" || error?.code === "PGRST204" ? "not-ready" : "failed");
        }
    }, []);
    useEffect(() => {
        if (enabled && list === null) reload();
    }, [enabled, list, reload]);
    // (kept on screen while it reloads)
    const seen = useRef(version);
    useEffect(() => {
        if (seen.current === version) return;
        seen.current = version;
        if (enabled) reload();
    }, [enabled, version, reload]);
    return { list, reload };
}

// Newest status change first (no date: last), then by name
const byNewest = (a, b) => (b.statusOn ?? "").localeCompare(a.statusOn ?? "") || a.name.localeCompare(b.name);

function matches(monkey, words) {
    if (!words) return true;
    const text = [monkey.name, placeName(monkey), monkey.chip ?? ""].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
}

const chipText = (chip) => (chip === null ? "Unknown" : chip || "No Chip");

function StatusPill({ status }) {
    return <span className={`Archive-status is-${status}`}>{STATUS_WORDS[status] ?? status}</span>;
}

function ArchiveRow({ monkey, open, onToggle }) {
    const photo = Array.isArray(monkey.img) ? monkey.img[0] : monkey.img;
    const SexIcon = monkey.sex === "male" ? IconMars : monkey.sex === "female" ? IconVenus : null;
    const sexWord = monkey.sex === "male" ? "Male" : monkey.sex === "female" ? "Female" : "Unknown";
    const detailsId = `Archive-details-${monkey.id}`;
    return (
        <li className={`Archive-item${open ? " is-open" : ""}`}>
            <div className="Archive-row">
                <span className="Archive-photo">
                    {typeof photo === "string" && photo && !isPlaceholderPhoto(photo) && (
                        <img src={thumbUrl(photo)} alt="" loading="lazy" onError={fallbackTo(photo)} />
                    )}
                </span>
                {/* (the name's link covers the whole row: Archive-link) */}
                <span className="Archive-main">
                    <a className="Archive-link" href={archivePageHash(monkey)}>
                        {monkey.name}
                    </a>
                    {/* Phones: the details under the name */}
                    <span className="Archive-meta">
                        <span>{placeName(monkey) || "None"}</span>
                        {SexIcon && (
                            <span>
                                <SexIcon size={14} stroke={2} aria-label={sexWord} />
                            </span>
                        )}
                        {monkey.year && <span>{monkey.year}</span>}
                    </span>
                </span>
                <span className="Archive-wide">{placeName(monkey) || "None"}</span>
                {/* (just the symbol: more room for the name) */}
                <span className="Archive-wide Archive-sex" title={sexWord}>
                    {SexIcon ? <SexIcon size={16} stroke={2} aria-label={sexWord} /> : <span aria-label={sexWord}>–</span>}
                </span>
                <span className="Archive-wide">{monkey.year || "–"}</span>
                <span className="Archive-wide Archive-chip">{chipText(monkey.chip)}</span>
                <span className="Archive-wide">{monkey.statusOn ? dayText(monkey.statusOn) : "–"}</span>
                <span className="Archive-wide">
                    <StatusPill status={monkey.status} />
                </span>
                {/* Phones: the status, with its date under it */}
                <span className="Archive-when">
                    <StatusPill status={monkey.status} />
                    <span className="Archive-date">{monkey.statusOn ? dayText(monkey.statusOn) : "–"}</span>
                </span>
                <button
                    type="button"
                    className="Archive-toggle"
                    onClick={onToggle}
                    aria-expanded={open}
                    aria-controls={detailsId}
                    aria-label={`${open ? "Hide" : "Show"} details for ${monkey.name}`}
                    title={open ? "Hide Details" : "Show Details"}
                >
                    <IconChevronDown className="Archive-chevron" size={16} stroke={2.25} aria-hidden="true" />
                </button>
            </div>
            {open && (
                <div className="Archive-details" id={detailsId}>
                    {/* (phones: the chip has no column) */}
                    <p className="Archive-chipLine">
                        <span>Chip:</span> {chipText(monkey.chip)}
                    </p>
                    <h3>Details</h3>
                    <p className={monkey.statusDetails ? "Archive-text" : "Archive-none"}>
                        {monkey.statusDetails || "No details given."}
                    </p>
                    <h3>Status Changes</h3>
                    {monkey.statusChanges?.length ? (
                        <ul className="Archive-changes">
                            {monkey.statusChanges.map((c) => (
                                <li key={c.id}>
                                    <span className="Archive-changeDate">{dayText(c.date)}</span>
                                    <span className="Archive-changeText">
                                        {c.details}
                                        <span className="Archive-by"> ({c.by ?? "Staff"})</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="Archive-none">None recorded.</p>
                    )}
                </div>
            )}
        </li>
    );
}

// The Deleted list: null (loading), "failed", "not-ready" (the database
// hasn't got it yet: deleted-monkeys.sql) or the monkeys
function useDeleted() {
    const [list, setList] = useState(null);
    const reload = useCallback(async () => {
        try {
            setList(await loadDeletedMonkeys());
        } catch (error) {
            setList(error?.notReady ? "not-ready" : "failed");
        }
    }, []);
    useEffect(() => {
        reload();
    }, [reload]);
    return { list, setList, reload };
}

const deletedWhen = (at) => (at ? summaryDate(new Date(at)) : "");

// One deleted monkey: who they were and when they were deleted, Restore, and
// Delete Forever (asks for their name first)
function DeletedRow({ monkey, onRestore, onDeleteForever }) {
    const photo = Array.isArray(monkey.img) ? monkey.img[0] : monkey.img;
    const [confirming, setConfirming] = useState(false);
    const [typed, setTyped] = useState("");
    const [busy, setBusy] = useState(null);
    const [problem, setProblem] = useState(null);
    const nameMatches = typed.trim().toLowerCase() === monkey.name.trim().toLowerCase();
    async function run(kind, action) {
        setBusy(kind);
        setProblem(null);
        try {
            await action();
        } catch (error) {
            setProblem(error.message);
            setBusy(null);
        }
    }
    const was = monkey.deletedFrom === "sanctuary" ? "In Sanctuary" : (STATUS_WORDS[monkey.deletedFrom] ?? monkey.deletedFrom);
    return (
        <li className="Archive-item Deleted-item">
            <div className="Deleted-row">
                <span className="Archive-photo">
                    {typeof photo === "string" && photo && !isPlaceholderPhoto(photo) && (
                        <img src={thumbUrl(photo)} alt="" loading="lazy" onError={fallbackTo(photo)} />
                    )}
                </span>
                <span className="Deleted-main">
                    <b className="Deleted-name">{monkey.name}</b>
                    <span className="Deleted-meta">
                        {[placeName(monkey) || null, was].filter(Boolean).join(" · ")}
                    </span>
                    <span className="Deleted-meta">
                        Deleted {deletedWhen(monkey.deletedAt)}
                        {monkey.deletedBy ? ` by ${monkey.deletedBy}` : ""}
                    </span>
                </span>
                {!confirming && (
                    <span className="Deleted-actions">
                        <button
                            type="button"
                            className="Modal-edit is-action-outline"
                            disabled={Boolean(busy)}
                            onClick={() => run("restore", () => onRestore(monkey))}
                        >
                            <IconRestore size={16} aria-hidden="true" />
                            {busy === "restore" ? "Restoring…" : "Restore"}
                        </button>
                        <button
                            type="button"
                            className="Modal-edit is-danger-outline"
                            disabled={Boolean(busy)}
                            onClick={() => {
                                setConfirming(true);
                                setProblem(null);
                            }}
                        >
                            <IconTrash size={16} aria-hidden="true" />
                            Delete Forever
                        </button>
                    </span>
                )}
            </div>
            {confirming && (
                <div className="Deleted-confirm">
                    <label>
                        <span>
                            This deletes {monkey.name} and all their records for good: it can't be undone. Type their
                            name to confirm.
                        </span>
                        <input
                            value={typed}
                            onChange={(e) => setTyped(e.target.value)}
                            placeholder={monkey.name}
                            aria-label={`Type ${monkey.name} to confirm`}
                            autoComplete="off"
                        />
                    </label>
                    <div className="Deleted-confirmButtons">
                        <button
                            type="button"
                            className="Modal-edit is-danger"
                            disabled={!nameMatches || Boolean(busy)}
                            onClick={() => run("forever", () => onDeleteForever(monkey, typed))}
                        >
                            {busy === "forever" ? "Deleting…" : "Delete Forever"}
                        </button>
                        <button
                            type="button"
                            className="Modal-edit is-blue-outline"
                            disabled={Boolean(busy)}
                            onClick={() => {
                                setConfirming(false);
                                setTyped("");
                            }}
                        >
                            Back
                        </button>
                    </div>
                </div>
            )}
            {problem && (
                <p className="Admin-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </li>
    );
}

// The Deleted list, newest first (search: the words to match)
function DeletedList({ deleted, words, onRestored, onArchiveChanged }) {
    const [done, setDone] = useState(null);
    const { list } = deleted;
    if (list === null) return <p className="Admin-note">Loading deleted monkeys…</p>;
    if (list === "not-ready") {
        return <p className="Admin-note is-error">Deleted monkeys need supabase/deleted-monkeys.sql to be run first.</p>;
    }
    if (list === "failed") {
        return <p className="Admin-note is-error">Couldn't load the deleted monkeys. Please check your connection and try again.</p>;
    }
    const shown = list.filter((m) => matches(m, words));
    const drop = (id) => deleted.setList((l) => (Array.isArray(l) ? l.filter((m) => m.id !== id) : l));
    async function restore(monkey) {
        const restored = await restoreMonkey(monkey.id);
        drop(monkey.id);
        if (restored?.status === "sanctuary") {
            onRestored?.(restored);
            return;
        }
        onArchiveChanged?.();
        setDone(`${monkey.name} is back in the Monkey Archive (${STATUS_WORDS[restored?.status] ?? "archived"}).`);
    }
    async function deleteForever(monkey, typed) {
        await deleteMonkeyForever(monkey.id, typed);
        drop(monkey.id);
        setDone(`${monkey.name} has been deleted forever.`);
    }
    return (
        <>
            <p className="Admin-note">
                Monkeys deleted from their Full Profile, hidden everywhere else. Restore brings them back as they were,
                with all their records.
            </p>
            {done && (
                <p className="Admin-note is-done" role="status">
                    {done}
                </p>
            )}
            {!list.length ? (
                <p className="Admin-note">No deleted monkeys.</p>
            ) : !shown.length ? (
                <p className="Admin-note">No deleted monkeys match.</p>
            ) : (
                <ul className="Archive-items Deleted-items" aria-label="Deleted monkeys">
                    {shown.map((monkey) => (
                        <DeletedRow key={monkey.id} monkey={monkey} onRestore={restore} onDeleteForever={deleteForever} />
                    ))}
                </ul>
            )}
        </>
    );
}

// list: useArchive's
// onRestored(monkey): one restored from Deleted to the sanctuary;
// onArchiveChanged(): one restored to an archived status (the archive reloads)
export function ArchiveList({ list, onRestored, onArchiveChanged }) {
    const [search, setSearch] = useState("");
    // "all", one status, or "deleted"
    const [show, setShow] = useState("all");
    const [open, setOpen] = useState(() => new Set());
    const deleted = useDeleted();
    if (list === null) return <p className="Admin-note">Loading the Monkey Archive…</p>;
    if (list === "not-ready") {
        return <p className="Admin-note is-error">The Monkey Archive needs supabase/monkey-archive.sql to be run first.</p>;
    }
    if (list === "failed") {
        return <p className="Admin-note is-error">Couldn't load the Monkey Archive. Please check your connection and try again.</p>;
    }
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const count = (status) => list.filter((m) => m.status === status).length;
    const shown = list.filter((m) => (show === "all" || m.status === show) && matches(m, words)).sort(byNewest);
    const toggle = (id) =>
        setOpen((o) => {
            const next = new Set(o);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    return (
        <>
            <div className="Archive-tools">
                <label className="Archive-search">
                    <IconSearch size={16} aria-hidden="true" />
                    <span className="Admin-visuallyHidden">Search the Monkey Archive</span>
                    <input
                        type="search"
                        value={search}
                        placeholder="Search name, home or chip"
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </label>
                <div className="Archive-pills" role="group" aria-label="Status">
                    {["all", ...ARCHIVED].map((status) => (
                        <button
                            key={status}
                            type="button"
                            className={`Archive-pill${show === status ? " is-active" : ""}`}
                            aria-pressed={show === status}
                            onClick={() => setShow(status)}
                        >
                            {status === "all" ? "All" : STATUS_WORDS[status]}
                            <span className="Archive-pillCount">{status === "all" ? list.length : count(status)}</span>
                        </button>
                    ))}
                    {/* (only once deleted-monkeys.sql has run) */}
                    {deleted.list !== "not-ready" && (
                        <button
                            type="button"
                            className={`Archive-pill is-deletedPill${show === "deleted" ? " is-active" : ""}`}
                            aria-pressed={show === "deleted"}
                            onClick={() => setShow("deleted")}
                        >
                            Deleted
                            <span className="Archive-pillCount">{Array.isArray(deleted.list) ? deleted.list.length : "…"}</span>
                        </button>
                    )}
                </div>
            </div>
            {show === "deleted" ? (
                <DeletedList deleted={deleted} words={words} onRestored={onRestored} onArchiveChanged={onArchiveChanged} />
            ) : !list.length ? (
                <p className="Admin-note">No monkeys in the archive yet.</p>
            ) : !shown.length ? (
                <p className="Admin-note">No archived monkeys match.</p>
            ) : (
                <div className="Archive-list">
                    <div className="Archive-row Archive-header" aria-hidden="true">
                        <span />
                        <span>Name</span>
                        <span className="Archive-wide">Home</span>
                        <span className="Archive-wide Archive-sex">Sex</span>
                        <span className="Archive-wide">Born</span>
                        <span className="Archive-wide">Chip</span>
                        <span className="Archive-wide">Date</span>
                        <span className="Archive-wide">Status</span>
                        <span />
                    </div>
                    <ul className="Archive-items">
                        {shown.map((monkey) => (
                            <ArchiveRow key={monkey.id} monkey={monkey} open={open.has(monkey.id)} onToggle={() => toggle(monkey.id)} />
                        ))}
                    </ul>
                </div>
            )}
        </>
    );
}
