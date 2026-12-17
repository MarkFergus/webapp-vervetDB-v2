import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconAlertTriangle, IconHourglassLow, IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconCopy, IconDownload, IconPencil, IconPhotoPlus, IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import useDialog, { lockScroll, unlockScroll } from "./useDialog";
import CloseButton from "./CloseButton";
import ImagePreview from "./ImagePreview";
import { downloadBlob, isFirefoxAndroidApp } from "./canvasHelpers";
import { addIssue, addIssuePhotos, deleteIssue, fixIssue, issuePhotoUrl, loadMaintenanceIssues, saveIssue, saveJobOrder } from "./monkeyData";
import { PlacePicker, TypeButtons } from "./MaintenancePickers";
import { enclosureHash, isBuilding } from "./enclosures";
import { fullName } from "./places";
import { dayText } from "./babyRecords";
import { maintenancePlaces } from "./maintenanceRecords";
import { MAX_ISSUE_PHOTOS, checkIssue, daysAgo, isOpen, isWaiting, issueReport, jobListText, moveJob, issuesAt, openIssues, pastIssues, photosWithRoom } from "./issueRules";
import "./RecordsPage.css"; // (its pop-ups, hints and messages)
import "./MaintenanceLog.css";
import "./MaintenanceIssues.css";

// Maintenance Issues: what needs doing. An issue stays open until Job Done, which
// adds a Maintenance report. (Closed without a report, with a reason: only the
// few from before Job Done was the one way, shown as they were.)
//   IssueReportDialog  report one, or change one
//   IssueFixDialog     Job Done
//   IssuesTab          Records → Maintenance → Job List (Open and Closed)
//   EnclosureIssues    the open ones on an enclosure's page
// Everyone with a role but Limited (the Interactive Map too: WholeMap.jsx).

function Dialog({ title, onClose, busy, firstRef, children }) {
    useDialog(true, firstRef, { onClose: busy ? () => {} : onClose });
    return createPortal(
        <>
            <div className="RecordsPage-scrim Issues-scrim" />
            <div className="RecordsPage-dialog Issues-dialog" role="dialog" aria-modal="true" aria-label={title}>
                <h2>{title}</h2>
                {children}
            </div>
        </>,
        document.body
    );
}

// Urgent or not: two buttons
function UrgentButtons({ value, onChange }) {
    return (
        <div className="MaintenancePage-types" role="group" aria-label="Urgency">
            <button type="button" aria-pressed={!value} onClick={() => onChange(false)}>
                Not Urgent
            </button>
            <button type="button" className="is-urgent" aria-pressed={value} onClick={() => onChange(true)}>
                Urgent
            </button>
        </div>
    );
}

export const UrgentBadge = () => (
    <span className="Issues-urgent">
        <IconAlertTriangle size={13} stroke={2.2} aria-hidden="true" />
        Urgent
    </span>
);

// Open WAITING_DAYS or more (issueRules), in amber
export const WaitingBadge = () => (
    <span className="Issues-waiting">
        <IconHourglassLow size={13} stroke={2.2} aria-hidden="true" />
        Waiting
    </span>
);

// Photos picked to send with a job (Add Job, Job Done): up to 4, each shown
// small with a ✕ to take it off. → { photos (files), pick (the file
// input's onChange), remove(index), list (the small ones, or null) }
//   onProblem(words or null): too many picked; what: "A job", "A record"…
export function usePickedPhotos(onProblem, what = "A job") {
    const [photos, setPhotos] = useState([]);
    const [previews, setPreviews] = useState([]);
    useEffect(() => {
        if (!URL.createObjectURL) return;
        const urls = photos.map((photo) => URL.createObjectURL(photo));
        setPreviews(urls);
        return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, [photos]);
    function pick(event) {
        const { files, tooMany } = photosWithRoom(event.target.files ?? [], photos.length);
        setPhotos((list) => [...list, ...files]);
        onProblem(tooMany ? `${what} can have up to ${MAX_ISSUE_PHOTOS} photos.` : null);
        // (the same photo can be picked again)
        event.target.value = "";
    }
    const remove = (index) => setPhotos((list) => list.filter((_, i) => i !== index));
    const list =
        photos.length > 0 ? (
            <ul className="Issues-photoList" aria-label="Photos chosen">
                {photos.map((photo, index) => (
                    <li key={`${photo.name}-${index}`}>
                        {previews[index] && <img src={previews[index]} alt="" />}
                        <button type="button" aria-label={`Remove photo ${index + 1}`} title="Remove" onClick={() => remove(index)}>
                            <IconX size={14} aria-hidden="true" />
                        </button>
                    </li>
                ))}
            </ul>
        ) : null;
    return { photos, pick, remove, list };
}

// The hidden file input and its Add Photos button (gone once there are 4)
export function PickPhotosButton({ picked, label = "Add Photos" }) {
    const fileRef = useRef(null);
    return (
        <>
            <input ref={fileRef} type="file" accept="image/*" hidden multiple aria-label="Photos" onChange={picked.pick} />
            {picked.photos.length < MAX_ISSUE_PHOTOS && (
                <button type="button" className="Modal-edit is-sickbay" onClick={() => fileRef.current?.click()}>
                    <IconPhotoPlus size={16} aria-hidden="true" />
                    {label}
                </button>
            )}
        </>
    );
}

// Report an issue. start: { place, nearby (the map guessed it: the nearest),
// point: [x, y] on the map }. issue: changing this one instead.
//   onSaved(issue)
export function IssueReportDialog({ enclosures, start = {}, issue = null, onSaved, onCancel }) {
    const detailsRef = useRef(null);
    const [place, setPlace] = useState(issue ? enclosures.find((e) => e.id === issue.enclosureId) ?? null : (start.place ?? null));
    const [nearby, setNearby] = useState(Boolean(start.nearby));
    const [details, setDetails] = useState(issue?.details ?? "");
    const [urgent, setUrgent] = useState(issue?.urgent ?? false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const picked = usePickedPhotos(setProblem);

    async function save(event) {
        event.preventDefault();
        const { values, error } = checkIssue({ place, details, urgent });
        if (error) {
            setProblem(error);
            return;
        }
        setBusy(true);
        setProblem(null);
        try {
            const point = start.point ?? [null, null];
            onSaved(issue ? await saveIssue(issue.id, values) : await addIssue({ ...values, mapX: point[0], mapY: point[1], photos: picked.photos }));
        } catch (failure) {
            setProblem(failure.message);
            setBusy(false);
        }
    }

    return (
        <Dialog title={issue ? "Change Job" : "Add Job"} onClose={onCancel} busy={busy} firstRef={detailsRef}>
            <form className="Issues-form" onSubmit={save} noValidate>
                <div className="MaintenancePage-field">
                    <span className="MaintenancePage-label">Enclosure or Introcage</span>
                    <PlacePicker
                        places={maintenancePlaces(enclosures)}
                        enclosures={enclosures}
                        chosen={place}
                        onChoose={(p) => {
                            setPlace(p);
                            setNearby(false);
                        }}
                        note={nearby ? "The nearest to your pin" : null}
                    />
                </div>
                <label className="MaintenancePage-field">
                    <span className="MaintenancePage-label">What's Wrong</span>
                    <textarea
                        ref={detailsRef}
                        className="IntegrationPage-report"
                        rows={3}
                        value={details}
                        placeholder="e.g. Fence down beside the gate"
                        onChange={(e) => setDetails(e.target.value)}
                    />
                </label>
                <div className="Issues-row">
                    <UrgentButtons value={urgent} onChange={setUrgent} />
                    {!issue && <PickPhotosButton picked={picked} />}
                </div>
                {picked.list}
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <div className="RecordsPage-dialogButtons">
                    <button type="submit" className="Modal-edit is-confirm" disabled={busy}>
                        {busy ? "Saving…" : issue ? "Save" : "Submit"}
                    </button>
                    <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy}>
                        Cancel
                    </button>
                </div>
            </form>
        </Dialog>
    );
}

const todayText = () => dayText(new Date());

// Job Done: the normal Maintenance report, under the issue's place. They say
// what was done (or why nothing was needed); the report says what the issue was
// too (issueReport).
//   onDone({ issue, report })
export function IssueFixDialog({ issue, enclosures, onDone, onCancel }) {
    const firstRef = useRef(null);
    const place = enclosures.find((e) => e.id === issue.enclosureId);
    const [doneOn, setDoneOn] = useState(todayText());
    const [kind, setKind] = useState("repair");
    const [details, setDetails] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    // After photos: the finished work (optional)
    const picked = usePickedPhotos(setProblem);

    async function fix(event) {
        event.preventDefault();
        if (!doneOn) return setProblem("Please give the date.");
        if (doneOn > todayText()) return setProblem("The date can't be in the future.");
        if (!details.trim()) return setProblem("Please say what was done, or why no work was needed.");
        setBusy(true);
        setProblem(null);
        try {
            onDone(await fixIssue(issue, { doneOn, kind, details: issueReport(issue, details) }, picked.photos));
        } catch (failure) {
            setProblem(failure.message);
            setBusy(false);
        }
    }

    return (
        <Dialog title="Job Done" onClose={onCancel} busy={busy} firstRef={firstRef}>
            <p className="Issues-reminder">
                <b>{place ? fullName(place.name) : "An enclosure"}:</b> {issue.details}
            </p>
            <form className="Issues-form" onSubmit={fix} noValidate>
                <div className="IntegrationPage-dates">
                    <label>
                        <span>Date Done</span>
                        <input type="date" value={doneOn} max={todayText()} onChange={(e) => setDoneOn(e.target.value)} />
                    </label>
                    {/* (always: from the map, the reports may not have loaded yet) */}
                    <div className="MaintenancePage-field">
                        <span className="MaintenancePage-label">Maintenance Type</span>
                        <TypeButtons value={kind} onChange={setKind} />
                    </div>
                </div>
                <label className="MaintenancePage-field">
                    <span className="MaintenancePage-label">Maintenance Details</span>
                    <textarea
                        ref={firstRef}
                        className="IntegrationPage-report"
                        rows={3}
                        value={details}
                        placeholder="Details of the work done and the outcome. If no work was needed, say why."
                        onChange={(e) => setDetails(e.target.value)}
                    />
                </label>
                <div className="Issues-row">
                    <PickPhotosButton picked={picked} label="Add After Photos" />
                </div>
                {picked.list}
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <div className="RecordsPage-dialogButtons">
                    <button type="submit" className="Modal-edit is-confirm" disabled={busy}>
                        {busy ? "Saving…" : "Save Report"}
                    </button>
                    <button type="button" className="Modal-edit is-cancel" onClick={onCancel} disabled={busy}>
                        Cancel
                    </button>
                </div>
            </form>
        </Dialog>
    );
}

// A photo enlarged, over everything: arrows (or a swipe, or the arrow keys) to
// the others, Save Photo to keep a copy on this phone. photos: [{ path, url }]
function PhotoViewer({ photos, start, onClose }) {
    const closeRef = useRef(null);
    const swipeFrom = useRef(null);
    const [index, setIndex] = useState(start);
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState(null);
    // (Firefox's home-screen app can't download: press and hold instead)
    const [preview, setPreview] = useState(null);
    const count = photos.length;
    const step = (by) => {
        setIndex((now) => (now + by + count) % count);
        setProblem(null);
    };

    // (these keys are just for here, not the map or pop-up underneath)
    const keys = useRef(null);
    keys.current = (event) => {
        if (preview) return;
        const actions = { Escape: onClose, ArrowLeft: () => count > 1 && step(-1), ArrowRight: () => count > 1 && step(1) };
        if (!actions[event.key]) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        actions[event.key]();
    };
    useEffect(() => {
        const before = document.activeElement;
        closeRef.current?.focus();
        const listener = (event) => keys.current(event);
        document.addEventListener("keydown", listener, true);
        lockScroll();
        return () => {
            document.removeEventListener("keydown", listener, true);
            unlockScroll();
            before?.focus?.();
        };
    }, []);

    async function save() {
        setSaving(true);
        setProblem(null);
        try {
            const response = await fetch(photos[index].url);
            if (!response.ok) throw new Error("Not found");
            const blob = await response.blob();
            if (isFirefoxAndroidApp()) setPreview(blob);
            else downloadBlob(blob, `vervetdb-job-photo-${index + 1}.jpg`);
        } catch {
            setProblem("Couldn't save the photo. Please check your connection and try again.");
        }
        setSaving(false);
    }

    return createPortal(
        <div className="Issues-viewer" role="dialog" aria-modal="true" aria-label="Photo">
            <div className="Issues-viewerTop">
                <span>{count > 1 ? `${index + 1} of ${count}` : ""}</span>
                <CloseButton ref={closeRef} onClick={onClose} />
            </div>
            <div
                className="Issues-viewerPhoto"
                onPointerDown={(event) => {
                    swipeFrom.current = event.clientX;
                }}
                onPointerUp={(event) => {
                    const moved = event.clientX - (swipeFrom.current ?? event.clientX);
                    swipeFrom.current = null;
                    if (count > 1 && Math.abs(moved) > 50) step(moved < 0 ? 1 : -1);
                }}
            >
                <img src={photos[index].url} alt={`Job photo ${index + 1} of ${count}`} draggable="false" />
                {count > 1 && (
                    <>
                        <button type="button" className="Issues-viewerStep is-back" aria-label="Previous Photo" onClick={() => step(-1)}>
                            <IconChevronLeft size={26} aria-hidden="true" />
                        </button>
                        <button type="button" className="Issues-viewerStep is-next" aria-label="Next Photo" onClick={() => step(1)}>
                            <IconChevronRight size={26} aria-hidden="true" />
                        </button>
                    </>
                )}
            </div>
            <div className="Issues-viewerBottom">
                {problem && (
                    <p className="RecordsPage-problem" role="alert">
                        {problem}
                    </p>
                )}
                <button type="button" className="Modal-edit is-blue" disabled={saving} onClick={save}>
                    <IconDownload size={18} aria-hidden="true" />
                    {saving ? "Saving…" : "Save Photo"}
                </button>
            </div>
            <ImagePreview image={preview} onClose={() => setPreview(null)} />
        </div>,
        document.body
    );
}

// All of an issue's photos (private: fetched when they're shown), small; tap
// one to enlarge it
//   label: "Before" / "After", shown above them (or nothing)
//   urlOf(path): where to fetch each (a record's photos: recordPhotoUrl)
export function IssuePhotos({ paths, label = null, urlOf = issuePhotoUrl }) {
    const [urls, setUrls] = useState({});
    const [open, setOpen] = useState(null);
    const key = paths.join("|");
    useEffect(() => {
        let cancelled = false;
        Promise.all(paths.map(async (path) => [path, await urlOf(path).catch(() => null)])).then(
            (found) => !cancelled && setUrls(Object.fromEntries(found))
        );
        return () => {
            cancelled = true;
        };
    }, [key]);
    const photos = paths.filter((path) => urls[path]).map((path) => ({ path, url: urls[path] }));
    if (!photos.length) return null;
    return (
        <>
            {label && <p className="Issues-photosLabel">{label}</p>}
            <div className="Issues-photos" aria-label={label ? `${label} photos` : undefined}>
                {photos.map(({ path, url }, index) => (
                    <button
                        key={path}
                        type="button"
                        className="Issues-photo"
                        aria-label={`See ${label ? `${label.toLowerCase()} ` : ""}photo ${index + 1} of ${photos.length}`}
                        onClick={() => setOpen(index)}
                    >
                        <img src={url} alt="" />
                    </button>
                ))}
            </div>
            {open !== null && <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} />}
        </>
    );
}

// Add Photos on an open issue, while there's room. onAdded(issue)
export function AddPhotosButton({ issue, onAdded }) {
    const fileRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    async function pick(event) {
        const { files, tooMany } = photosWithRoom(event.target.files ?? [], issue.photoPaths.length);
        event.target.value = "";
        setProblem(tooMany ? `A job can have up to ${MAX_ISSUE_PHOTOS} photos.` : null);
        if (!files.length) return;
        setBusy(true);
        try {
            onAdded(await addIssuePhotos(issue, files));
        } catch (failure) {
            setProblem(failure.message);
        }
        setBusy(false);
    }
    if (issue.photoPaths.length >= MAX_ISSUE_PHOTOS) return null;
    return (
        <>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden aria-label={`Photos for: ${issue.details}`} onChange={pick} />
            <button type="button" className="Modal-edit is-sickbay" disabled={busy} onClick={() => fileRef.current?.click()}>
                <IconPhotoPlus size={16} aria-hidden="true" />
                {busy ? "Adding…" : "Add Photos"}
            </button>
            {problem && (
                <p className="RecordsPage-problem Issues-photoProblem" role="alert">
                    {problem}
                </p>
            )}
        </>
    );
}

// "Reported by Sam · 2 days ago"
export const reportedWords = (issue, now = new Date()) =>
    `${issue.reportedBy ? `Reported by ${issue.reportedBy}` : "Reported"} · ${daysAgo(issue.reportedAt, now)}`;

// One issue in a list
//   onMove(issue, step): admins on the Job List, moving it up (-1) or down
//   (1); canUp / canDown: there's room to (within urgent, or the rest)
function IssueItem({ issue, enclosures, me, showPlace = true, onFix, onEdit, onDelete, onChanged, onMove, canUp = false, canDown = false }) {
    const place = enclosures.find((e) => e.id === issue.enclosureId);
    const when = issue.closedAt
        ? new Date(issue.closedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
        : "";
    return (
        <li className={`Issues-item${issue.urgent && isOpen(issue) ? " is-urgent" : ""}`} data-job={issue.id}>
            <div className="Issues-itemMain">
                <div className="Issues-itemTop">
                    {showPlace &&
                        (place && isBuilding(place) ? (
                            // (a building: no page of its own)
                            <span className="MaintenancePage-place">{fullName(place.name)}</span>
                        ) : place ? (
                            <a className="MaintenancePage-place" href={enclosureHash(place)}>
                                {fullName(place.name)}
                            </a>
                        ) : (
                            <span className="MaintenancePage-place">–</span>
                        ))}
                    {issue.urgent && isOpen(issue) && <UrgentBadge />}
                    {isWaiting(issue) && <WaitingBadge />}
                </div>
                <p className="Issues-details">{issue.details}</p>
                {/* (with After photos: these are Before) */}
                <IssuePhotos paths={issue.photoPaths} label={issue.donePhotoPaths?.length ? "Before" : null} />
                <span className="MaintenanceLog-who">{reportedWords(issue)}</span>
                {issue.status === "fixed" && (
                    <span className="MaintenanceLog-who">
                        Fixed{issue.closedByName ? ` by ${issue.closedByName}` : ""}
                        {when && `, ${when}`}
                    </span>
                )}
                {issue.donePhotoPaths?.length > 0 && <IssuePhotos paths={issue.donePhotoPaths} label="After" />}
                {issue.status === "closed" && (
                    <span className="MaintenanceLog-who">
                        Closed{issue.closedByName ? ` by ${issue.closedByName}` : ""}
                        {when && `, ${when}`}: {issue.closeReason}
                    </span>
                )}
            </div>
            <div className="Issues-itemSide">
                {(onEdit || onDelete || onMove) && !me.offline && (
                    <span className="MaintenanceLog-icons">
                        {onMove && (
                            <>
                                <button
                                    type="button"
                                    className="MaintenanceLog-icon is-move"
                                    aria-label={`Move up: ${issue.details}`}
                                    title="Move Up"
                                    disabled={!canUp}
                                    onClick={() => onMove(issue, -1)}
                                >
                                    <IconChevronUp size={16} aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    className="MaintenanceLog-icon is-move"
                                    aria-label={`Move down: ${issue.details}`}
                                    title="Move Down"
                                    disabled={!canDown}
                                    onClick={() => onMove(issue, 1)}
                                >
                                    <IconChevronDown size={16} aria-hidden="true" />
                                </button>
                            </>
                        )}
                        {onEdit && isOpen(issue) && (
                            <button type="button" className="MaintenanceLog-icon is-edit" aria-label={`Change the job: ${issue.details}`} title="Change" onClick={() => onEdit(issue)}>
                                <IconPencil size={16} aria-hidden="true" />
                            </button>
                        )}
                        {onDelete && me.isAdmin && (
                            <button type="button" className="MaintenanceLog-icon is-delete" aria-label={`Delete the job: ${issue.details}`} title="Delete" onClick={() => onDelete(issue)}>
                                <IconTrash size={16} aria-hidden="true" />
                            </button>
                        )}
                    </span>
                )}
                {isOpen(issue) && (
                    <span className="Issues-itemButtons">
                        <AddPhotosButton issue={issue} onAdded={onChanged} />
                        <button type="button" className="Modal-edit is-confirm" onClick={() => onFix(issue)}>
                            Job Done
                        </button>
                    </span>
                )}
            </div>
        </li>
    );
}

function DeleteDialog({ issue, onConfirm, onCancel }) {
    const cancelRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    async function confirm() {
        setBusy(true);
        setProblem(null);
        try {
            await onConfirm();
        } catch (failure) {
            setProblem(failure.message);
            setBusy(false);
        }
    }
    return (
        <Dialog title="Delete this job?" onClose={onCancel} busy={busy} firstRef={cancelRef}>
            <p>{issue.details}</p>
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
        </Dialog>
    );
}

const placed = (list, issue) => (list.some((i) => i.id === issue.id) ? list.map((i) => (i.id === issue.id ? issue : i)) : [issue, ...list]);

// Records → Maintenance → Issues: Open or Closed, and Add Job
export function IssuesTab({ enclosures, me = {}, onReportAdded = () => {} }) {
    const [issues, setIssues] = useState(null); // null (loading), "failed", or the list
    const [show, setShow] = useState("open");
    // Copy for WhatsApp: null, "copied" or "failed"
    const [copied, setCopied] = useState(null);
    // A move that didn't save: why
    const [moveProblem, setMoveProblem] = useState(null);
    // Moving: each job slides from where it was to its new place (and the one
    // moved lights up for a moment), rather than jumping
    const listRef = useRef(null);
    const before = useRef(null);
    const rows = () => [...(listRef.current?.querySelectorAll("[data-job]") ?? [])];
    useLayoutEffect(() => {
        const was = before.current;
        if (!was) return;
        before.current = null;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        for (const row of rows()) {
            const from = was.tops.get(row.dataset.job);
            if (from == null) continue;
            const dy = from - row.getBoundingClientRect().top;
            if (dy) {
                row.style.transition = "none";
                row.style.transform = `translateY(${dy}px)`;
            }
        }
        // (the next frame: off they go, to where they now belong)
        requestAnimationFrame(() => {
            for (const row of rows()) {
                if (!row.style.transform) continue;
                row.style.transition = "transform 260ms ease";
                row.style.transform = "";
            }
            const moved = rows().find((row) => row.dataset.job === was.moved);
            if (moved) {
                moved.classList.remove("is-moved");
                void moved.offsetWidth;
                moved.classList.add("is-moved");
            }
        });
    }, [issues]);
    // Open: { report: true }, { fix }, { edit } or { remove }
    const [open, setOpen] = useState(null);
    useEffect(() => {
        loadMaintenanceIssues()
            .then(setIssues)
            .catch(() => setIssues("failed"));
    }, []);
    if (issues === null) return <p className="RecordsPage-none">Loading…</p>;
    if (issues === "failed") {
        return <p className="RecordsPage-none RecordsPage-problem">Couldn't load the maintenance jobs. Please check your connection and try again.</p>;
    }
    const waiting = openIssues(issues);
    const shown = show === "open" ? waiting : pastIssues(issues);
    // Admins, with a signal: move a job up or down (shared by everyone)
    const canMove = show === "open" && Boolean(me.isAdmin) && !me.offline;
    const partOf = (issue) => waiting.filter((i) => i.urgent === issue.urgent);
    async function move(issue, step) {
        const changes = moveJob(issues, issue.id, step);
        if (!changes.length) return;
        // (where each job is now: they slide from here)
        before.current = {
            moved: String(issue.id),
            tops: new Map(rows().map((row) => [row.dataset.job, row.getBoundingClientRect().top])),
        };
        const previous = issues;
        const order = Object.fromEntries(changes.map((c) => [c.id, c.jobOrder]));
        setIssues((list) => list.map((i) => (i.id in order ? { ...i, jobOrder: order[i.id] } : i)));
        setMoveProblem(null);
        try {
            await saveJobOrder(changes);
        } catch (failure) {
            setIssues(previous);
            setMoveProblem(failure.message);
        }
    }
    async function copyList() {
        try {
            await navigator.clipboard.writeText(jobListText(issues, enclosures));
            setCopied("copied");
        } catch {
            setCopied("failed");
        }
    }
    return (
        <>
            <p className="RecordsPage-hint">Something needs fixing? Report it here, then press Job Done when it's finished.</p>
            <div className="Issues-bar">
                <div className="MaintenancePage-types" role="group" aria-label="Show">
                    <button type="button" aria-pressed={show === "open"} onClick={() => setShow("open")}>
                        Open ({waiting.length})
                    </button>
                    <button type="button" aria-pressed={show === "past"} onClick={() => setShow("past")}>
                        Closed
                    </button>
                </div>
                <button type="button" className="Modal-edit is-action-outline" onClick={() => setOpen({ report: true })}>
                    <IconPlus size={16} aria-hidden="true" />
                    Add Job
                </button>
            </div>
            {shown.length ? (
                <ol className="Issues-list" ref={listRef}>
                    {shown.map((issue) => (
                        <IssueItem
                            key={issue.id}
                            issue={issue}
                            enclosures={enclosures}
                            me={me}
                            onFix={(fix) => setOpen({ fix })}
                            onEdit={(edit) => setOpen({ edit })}
                            onDelete={(remove) => setOpen({ remove })}
                            onChanged={(changed) => setIssues((list) => placed(list, changed))}
                            onMove={canMove ? move : undefined}
                            canUp={canMove && partOf(issue).indexOf(issue) > 0}
                            canDown={canMove && partOf(issue).indexOf(issue) < partOf(issue).length - 1}
                        />
                    ))}
                </ol>
            ) : (
                <p className="RecordsPage-none">{show === "open" ? "No open jobs." : "No closed jobs yet."}</p>
            )}
            {moveProblem && (
                <p className="RecordsPage-problem" role="alert">
                    {moveProblem}
                </p>
            )}
            {show === "open" && waiting.length > 0 && (
                <div className="Issues-copy">
                    <button type="button" className="Modal-edit is-blue" onClick={copyList}>
                        <IconCopy size={18} aria-hidden="true" />
                        {copied === "copied" ? "Copied" : "Copy for WhatsApp"}
                    </button>
                    {copied === "failed" && (
                        <span className="RecordsPage-problem" role="alert">
                            Couldn't copy on this device.
                        </span>
                    )}
                </div>
            )}
            {(open?.report || open?.edit) && (
                <IssueReportDialog
                    enclosures={enclosures}
                    issue={open.edit ?? null}
                    onSaved={(issue) => {
                        setIssues((list) => placed(list, issue));
                        setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                />
            )}
            {open?.fix && (
                <IssueFixDialog
                    issue={open.fix}
                    enclosures={enclosures}
                    onDone={({ issue, report }) => {
                        setIssues((list) => placed(list, issue));
                        if (report) onReportAdded(report);
                        setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                />
            )}
            {open?.remove && (
                <DeleteDialog
                    issue={open.remove}
                    onConfirm={async () => {
                        await deleteIssue(open.remove);
                        setIssues((list) => list.filter((i) => i.id !== open.remove.id));
                        setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                />
            )}
        </>
    );
}

// An enclosure's page: its open issues (and its introcages'), above its log.
//   onReportAdded(report): fixing one added to the log; beside: the log's own
//   button (Log Job), on the same row as Add New Job
export function EnclosureIssues({ enclosure, enclosures, me = {}, onReportAdded = () => {}, beside = null }) {
    const [issues, setIssues] = useState([]);
    const [open, setOpen] = useState(null);
    useEffect(() => {
        let cancelled = false;
        loadMaintenanceIssues()
            .then((list) => !cancelled && setIssues(list))
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [enclosure.id]);
    const here = openIssues(issuesAt(issues, enclosure, enclosures));
    const children = enclosures.some((e) => e.parentId === enclosure.id);
    return (
        <div className="Issues-enclosure">
            {here.length > 0 && (
                <>
                    <h4>Open Jobs ({here.length})</h4>
                    <ol className="Issues-list">
                        {here.map((issue) => (
                            <IssueItem
                                key={issue.id}
                                issue={issue}
                                enclosures={enclosures}
                                me={me}
                                showPlace={children}
                                onFix={(fix) => setOpen({ fix })}
                                onChanged={(changed) => setIssues((list) => placed(list, changed))}
                            />
                        ))}
                    </ol>
                </>
            )}
            <div className="Issues-enclosureButtons">
                <button type="button" className="Modal-edit is-action-outline" onClick={() => setOpen({ report: true })}>
                    <IconPlus size={16} aria-hidden="true" />
                    Add New Job
                </button>
                {beside}
            </div>
            {open?.report && (
                <IssueReportDialog
                    enclosures={enclosures}
                    start={{ place: enclosure }}
                    onSaved={(issue) => {
                        setIssues((list) => placed(list, issue));
                        setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                />
            )}
            {open?.fix && (
                <IssueFixDialog
                    issue={open.fix}
                    enclosures={enclosures}
                    onDone={({ issue, report }) => {
                        setIssues((list) => placed(list, issue));
                        if (report) onReportAdded(report);
                        setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                />
            )}
        </div>
    );
}

