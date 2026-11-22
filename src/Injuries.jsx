import { useCallback, useEffect, useState } from "react";
import ConfirmBubble from "./ConfirmBubble";
import { IconAlertTriangle, IconChevronDown, IconPencil, IconTrash } from "@tabler/icons-react";
import {
    addInjury,
    addInjuryUpdate,
    deleteInjury,
    deleteInjuryUpdate,
    injuryUpdatesAvailable,
    loadCurrentInjuries,
    loadInjuries,
    loadPastInjuries,
    saveInjury,
    saveInjuryUpdate,
    setInjuryHealed,
} from "./monkeyData";
import { summaryDate } from "./feeding";
import { UPDATE_DUE_DAYS, updateNeeded } from "./injuryRules";
import useScrollIntoView from "./useScrollIntoView";
import { useFormLock } from "./formLock";
import { PickPhotosButton, usePickedPhotos } from "./MaintenanceIssues";
import RecordPhotos from "./RecordPhotos";
import "./IntegrationReports.css";

// Injuries: a section of a monkey's pop-up (staff only): its current ones.
// Editors and admins add them (Quick Actions → New Injury) and mark them
// Healed? (kept on record: the Full Profile's Medical tab, and Records →
// Sections → Injuries, Past, where Restore brings one back); admins or
// whoever added one can change or delete it. Listed like the Integration
// Reports.
// A current injury can have dated updates ("wound healing well"), added the
// same way, listed under it (and on the Monitoring Notes).
// (supabase/injuries.sql, monitoring.sql)

export const MAX_INJURY = 500;

const dayText = (date) => summaryDate(new Date(`${date}T00:00:00`));

export { UPDATE_DUE_DAYS, updateNeeded };

// The injuries of one monkey, loaded when staff open it. available: the
// database has them (false before injuries.sql, or offline), and this is staff.
//   staff: { canSee, canAdd, userId, isAdmin, readOnly (limited) } or null
export function useInjuries(monkeyId, staff) {
    const enabled = Boolean(staff?.canSee && monkeyId != null);
    const [state, setState] = useState({ entries: [], available: false });
    useEffect(() => {
        if (!enabled) {
            setState({ entries: [], available: false });
            return;
        }
        let cancelled = false;
        loadInjuries(monkeyId)
            .then((entries) => !cancelled && setState({ entries, available: true }))
            .catch(() => !cancelled && setState({ entries: [], available: false }));
        return () => {
            cancelled = true;
        };
    }, [monkeyId, enabled]);

    // Newest first
    const sorted = (list) => [...list].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    const change = (fn) => setState((s) => ({ ...s, entries: sorted(fn(s.entries)) }));
    // (a saved injury comes back without its updates: it keeps the ones it had)
    const replace = (saved) =>
        change((list) => list.map((e) => (e.id === saved.id ? { ...e, ...saved, updates: e.updates ?? [] } : e)));
    // An injury's updates, changed (oldest first)
    const changeUpdates = (injuryId, fn) =>
        change((list) =>
            list.map((e) =>
                e.id === injuryId
                    ? { ...e, updates: fn(e.updates ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id) }
                    : e
            )
        );
    const canAdd = state.available && Boolean(staff?.canAdd);
    return {
        available: state.available,
        current: state.entries.filter((e) => !e.healedOn),
        healed: state.entries.filter((e) => e.healedOn),
        canAdd,
        // Updates: once the database has them (monitoring.sql)
        canAddUpdate: canAdd && injuryUpdatesAvailable(),
        // Admins, or whoever added it (an injury or an update)
        canChange: (entry) =>
            state.available && !staff?.readOnly && !staff?.offline && Boolean(staff?.isAdmin || (staff?.userId && entry.loggedBy === staff.userId)),
        async addUpdate(injuryId, values) {
            const saved = await addInjuryUpdate(injuryId, values);
            changeUpdates(injuryId, (list) => [...list, saved]);
        },
        async saveUpdate(injuryId, id, values) {
            const saved = await saveInjuryUpdate(id, values);
            changeUpdates(injuryId, (list) => list.map((u) => (u.id === id ? saved : u)));
        },
        async removeUpdate(injuryId, id) {
            await deleteInjuryUpdate(id);
            changeUpdates(injuryId, (list) => list.filter((u) => u.id !== id));
        },
        // (deleted by someone else: off the list)
        forget: (id) => change((list) => list.filter((e) => e.id !== id)),
        forgetUpdate: (injuryId, id) => changeUpdates(injuryId, (list) => list.filter((u) => u.id !== id)),
        async add(values) {
            const saved = await addInjury(monkeyId, values);
            change((list) => [...list, saved]);
        },
        async update(id, values) {
            replace(await saveInjury(id, values));
        },
        async setHealed(id, healed, onDate = null) {
            replace(await setInjuryHealed(id, healed, ...(onDate ? [onDate] : [])));
        },
        async remove(id) {
            await deleteInjury(id);
            change((list) => list.filter((e) => e.id !== id));
        },
    };
}

// The injuries of a group of monkeys (Records → Sections → Injuries: a
// troop's), with the same actions as useInjuries, so InjuryItem works on
// them. Current ones, or (pastSince: a day, "2026-04-30") those healed
// since then. One marked Healed? (or, in the past ones, Restored) leaves
// the list. entries: oldest first; null while loading, "failed" if they
// couldn't be loaded.
export function useInjuryList(monkeyIds, staff, pastSince = null) {
    const key = monkeyIds.join(",");
    const past = Boolean(pastSince);
    const [entries, setEntries] = useState(null);
    useEffect(() => {
        let cancelled = false;
        setEntries(null);
        const ids = key ? key.split(",").map(Number) : [];
        (pastSince ? loadPastInjuries(ids, pastSince) : loadCurrentInjuries(ids))
            .then((list) => !cancelled && setEntries(list))
            .catch(() => !cancelled && setEntries("failed"));
        return () => {
            cancelled = true;
        };
    }, [key, pastSince]);

    const sorted = (list) => [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const change = (fn) => setEntries((list) => (Array.isArray(list) ? sorted(fn(list)) : list));
    const replace = (saved) =>
        change((list) =>
            Boolean(saved.healedOn) !== past
                ? list.filter((e) => e.id !== saved.id)
                : list.map((e) => (e.id === saved.id ? { ...e, ...saved, updates: e.updates ?? [] } : e))
        );
    const changeUpdates = (injuryId, fn) =>
        change((list) =>
            list.map((e) =>
                e.id === injuryId
                    ? { ...e, updates: fn(e.updates ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id) }
                    : e
            )
        );
    const available = Array.isArray(entries);
    const canAdd = available && Boolean(staff?.canAdd);
    return {
        entries,
        available,
        canAdd,
        canAddUpdate: canAdd && injuryUpdatesAvailable(),
        canChange: (entry) =>
            available && !staff?.readOnly && !staff?.offline && Boolean(staff?.isAdmin || (staff?.userId && entry.loggedBy === staff.userId)),
        async addUpdate(injuryId, values) {
            const saved = await addInjuryUpdate(injuryId, values);
            changeUpdates(injuryId, (list) => [...list, saved]);
        },
        async saveUpdate(injuryId, id, values) {
            const saved = await saveInjuryUpdate(id, values);
            changeUpdates(injuryId, (list) => list.map((u) => (u.id === id ? saved : u)));
        },
        async removeUpdate(injuryId, id) {
            await deleteInjuryUpdate(id);
            changeUpdates(injuryId, (list) => list.filter((u) => u.id !== id));
        },
        // (deleted by someone else: off the list)
        forget: (id) => change((list) => list.filter((e) => e.id !== id)),
        forgetUpdate: (injuryId, id) => changeUpdates(injuryId, (list) => list.filter((u) => u.id !== id)),
        async add(monkeyId, values) {
            const saved = await addInjury(monkeyId, values);
            change((list) => [...list, { ...saved, updates: [] }]);
        },
        async update(id, values) {
            replace(await saveInjury(id, values));
        },
        async setHealed(id, healed, onDate = null) {
            replace(await setInjuryHealed(id, healed, ...(onDate ? [onDate] : [])));
        },
        async remove(id) {
            await deleteInjury(id);
            change((list) => list.filter((e) => e.id !== id));
        },
    };
}

// Date, then the description, then Confirm and Cancel.
//   initial: { date, description }; onSave(values) async (throws a message
//   to show); onCancel(); scrollIntoView: scroll to it as it opens (Edit)
//   kind: "injury", "update" (an update on one: "Details") or "condition"
//   (how a monkey looks: Records → Sections → Monitoring)
// onGone(): after an edit finds it was deleted by someone else, Close
// takes it off the list (none: Close is Cancel)
//   withPhotos: Add Photos too (a new one: up to 4, given to onSave as photos)
export function InjuryForm({ initial, max, onSave, onCancel, onGone, scrollIntoView = false, kind = "injury", withPhotos = false }) {
    const isUpdate = kind === "update";
    const words = {
        injury: { label: "Description", placeholder: "What is the injury, and where?", missing: "Please describe the injury." },
        update: { label: "Details", placeholder: "How is it looking now?", missing: "Please write the update." },
        condition: {
            label: "Condition",
            placeholder: "How is their general health? Coat, weight, dirty bum, etc.",
            missing: "Please describe the condition.",
        },
        // (notes optional: "healed" says enough)
        healed: { label: "Notes (optional)", placeholder: "e.g. Fully closed up, moving well", missing: null },
        observation: {
            label: "Observation",
            placeholder: "e.g. Seen eating and moving around ok",
            missing: "Please write what you saw.",
        },
    }[kind];
    // (holds the pop-up while it's open: see formLock.js)
    useFormLock();
    // Editing in a list: brought fully into view as it opens
    const formRef = useScrollIntoView(scrollIntoView);
    const [values, setValues] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    // (deleted by someone else while it was open: only Close)
    const [gone, setGone] = useState(false);
    const picked = usePickedPhotos(setProblem, "A record");
    const description = values.description.trim();
    const set = (field) => (event) => setValues({ ...values, [field]: event.target.value });

    async function confirm() {
        if (!values.date) return setProblem("Please choose the date.");
        if (!description && words.missing) return setProblem(words.missing);
        setBusy(true);
        setProblem(null);
        try {
            await onSave({ date: values.date, description, ...(withPhotos && picked.photos.length > 0 && { photos: picked.photos }) });
        } catch (err) {
            setProblem(err.message);
            setGone(Boolean(err.gone));
            setBusy(false);
        }
    }

    return (
        <div className="Integration-form" ref={formRef}>
            <label>
                <span>Date</span>
                <input type="date" value={values.date} max={max} onChange={set("date")} />
            </label>
            <label>
                <span>{words.label}</span>
                <textarea
                    rows={isUpdate ? 3 : 4}
                    value={values.description}
                    maxLength={MAX_INJURY}
                    onChange={set("description")}
                    placeholder={words.placeholder}
                />
            </label>
            <span className="Integration-count">
                {values.description.length} / {MAX_INJURY}
            </span>
            {withPhotos && picked.list}
            {problem && (
                <p className="Integration-problem" role="alert">
                    {problem}
                </p>
            )}
            <div className="Integration-actions">
                {gone ? (
                    <button type="button" className="Modal-edit is-blue-outline" onClick={onGone ?? onCancel}>
                        Close
                    </button>
                ) : (
                    <>
                        <button type="button" className="Modal-edit is-confirm" disabled={busy} onClick={confirm}>
                            {busy ? "Saving…" : "Confirm"}
                        </button>
                        <button type="button" className="Modal-edit is-cancel" disabled={busy} onClick={onCancel}>
                            Cancel
                        </button>
                        {withPhotos && <PickPhotosButton picked={picked} />}
                    </>
                )}
            </div>
        </div>
    );
}

// One update under an injury: its date and details (Edit / Delete on the
// right, for admins or whoever added it)
function UpdateItem({ injuryId, update, injuries, today }) {
    const [mode, setMode] = useState(null); // "edit" or "delete"
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const cancel = useCallback(() => setMode(null), []);

    if (mode === "edit") {
        return (
            <li>
                <InjuryForm
                    kind="update"
                    scrollIntoView
                    initial={{ date: update.date, description: update.details }}
                    max={today}
                    onSave={async ({ date, description }) => {
                        await injuries.saveUpdate(injuryId, update.id, { date, details: description });
                        setMode(null);
                    }}
                    onCancel={cancel}
                    onGone={() => injuries.forgetUpdate(injuryId, update.id)}
                />
            </li>
        );
    }
    return (
        <li className="Injury-update">
            <div className="Injury-line">
                <b className="Injury-date">{dayText(update.date)}</b>
                <p className="Injury-text">{update.details}</p>
                {injuries.canChange(update) && (
                    <span className="Injury-tools">
                        <button
                            type="button"
                            className="Integration-icon is-edit"
                            aria-label="Edit update"
                            title="Edit"
                            onClick={() => setMode("edit")}
                        >
                            <IconPencil size={16} aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            className="Integration-icon is-delete"
                            aria-label="Delete update"
                            title="Delete"
                            onClick={() => setMode("delete")}
                        >
                            <IconTrash size={16} aria-hidden="true" />
                        </button>
                        {mode === "delete" && (
                            <ConfirmBubble
                                question="Delete this update?"
                                danger
                                busy={busy}
                                onConfirm={async () => {
                                    setBusy(true);
                                    setProblem(null);
                                    try {
                                        await injuries.removeUpdate(injuryId, update.id);
                                    } catch (err) {
                                        setProblem(err.message);
                                        setBusy(false);
                                        setMode(null);
                                    }
                                }}
                                onCancel={cancel}
                            />
                        )}
                    </span>
                )}
            </div>
            <RecordPhotos kind="injury_update" recordId={update.id} />
            {problem && (
                <p className="Integration-problem" role="alert">
                    {problem}
                </p>
            )}
        </li>
    );
}

// One injury in a list: its date (Edit / Delete icons on the right), the
// description, who added it, and Healed? (current) or when it healed (Injury
// History); then its updates, and Add Update (current ones)
// lookOnly: a monkey who's left (Sections → Injuries → Past): nothing to change
export function InjuryItem({ entry, injuries, today, lookOnly = false }) {
    const [mode, setMode] = useState(null); // "edit", "delete", "healed" / "restore" (to confirm) or "update" (adding one)
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);

    const cancel = useCallback(() => setMode(null), []);

    async function run(fn) {
        setBusy(true);
        setProblem(null);
        try {
            await fn();
            setMode(null);
        } catch (err) {
            setProblem(err.message);
        } finally {
            setBusy(false);
        }
    }

    if (mode === "edit") {
        return (
            <li>
                <InjuryForm
                    scrollIntoView
                    initial={{ date: entry.date, description: entry.description }}
                    max={today}
                    onSave={async (values) => {
                        await injuries.update(entry.id, values);
                        setMode(null);
                    }}
                    onCancel={() => setMode(null)}
                    onGone={() => injuries.forget(entry.id)}
                />
            </li>
        );
    }

    return (
        <li className="Injury">
            {/* One line: the date, the description, then Healed? / Reopen and
                Edit / Delete on the right (on phones the description wraps) */}
            <div className="Injury-line">
                <b className="Injury-date">{dayText(entry.date)}</b>
                <p className="Injury-text">{entry.description}</p>
                <span className="Injury-tools">
                    {/* Editors and admins: Healed? on a current one; Restore
                        on a healed one (if it was marked by mistake) */}
                    {injuries.canAdd && !lookOnly && (
                        <button
                            type="button"
                            className="Modal-edit is-soft Injury-healed"
                            disabled={busy}
                            onClick={() => setMode(entry.healedOn ? "restore" : "healed")}
                        >
                            {entry.healedOn ? "Restore" : "Healed?"}
                        </button>
                    )}
                    {injuries.canChange(entry) && !lookOnly && (
                        <>
                            <button
                                type="button"
                                className="Integration-icon is-edit"
                                aria-label="Edit"
                                title="Edit"
                                onClick={() => setMode("edit")}
                            >
                                <IconPencil size={17} aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                className="Integration-icon is-delete"
                                aria-label="Delete"
                                title="Delete"
                                onClick={() => setMode("delete")}
                            >
                                <IconTrash size={17} aria-hidden="true" />
                            </button>
                        </>
                    )}
                    {mode === "delete" && (
                        <ConfirmBubble
                            question="Delete this injury?"
                            danger
                            busy={busy}
                            onConfirm={() => run(() => injuries.remove(entry.id))}
                            onCancel={cancel}
                        />
                    )}
                    {mode === "healed" && (
                        <ConfirmBubble
                            question="Mark as healed?"
                            busy={busy}
                            onConfirm={() => run(() => injuries.setHealed(entry.id, true))}
                            onCancel={cancel}
                        />
                    )}
                    {mode === "restore" && (
                        <ConfirmBubble
                            question="Return this record to an active injury?"
                            busy={busy}
                            onConfirm={() => run(() => injuries.setHealed(entry.id, false))}
                            onCancel={cancel}
                        />
                    )}
                </span>
            </div>
            {/* Who added it (and healed it), on one small line */}
            <span className="Integration-by">
                Added by {entry.loggedByName ?? "Staff"} on {summaryDate(new Date(entry.loggedAt))}
                {entry.healedOn &&
                    ` · Healed on ${dayText(entry.healedOn)}${entry.healedByName ? ` by ${entry.healedByName}` : ""}`}
            </span>
            <RecordPhotos kind="injury" recordId={entry.id} />
            {problem && (
                <p className="Integration-problem" role="alert">
                    {problem}
                </p>
            )}
            {/* Its updates, oldest first */}
            {entry.updates?.length > 0 && (
                <ul className="Injury-updates" aria-label="Updates">
                    {entry.updates.map((update) => (
                        <UpdateItem key={update.id} injuryId={entry.id} update={update} injuries={injuries} today={today} />
                    ))}
                </ul>
            )}
            {mode === "update" ? (
                <InjuryForm
                    kind="update"
                    scrollIntoView
                    initial={{ date: today, description: "" }}
                    max={today}
                    withPhotos
                    onSave={async ({ date, description, photos }) => {
                        await injuries.addUpdate(entry.id, { date, details: description, photos, monkeyId: entry.monkeyId });
                        setMode(null);
                    }}
                    onCancel={cancel}
                />
            ) : (
                !entry.healedOn &&
                injuryUpdatesAvailable() && (
                    // Add Update, and beside it Update Needed (none for 14 days)
                    <div className="Injury-updateRow">
                        {injuries.canAddUpdate && (
                            <button type="button" className="Modal-edit is-soft Injury-addUpdate" onClick={() => setMode("update")}>
                                Add Update
                            </button>
                        )}
                        {updateNeeded(entry, today) && (
                            <span className="Injury-due">
                                <IconAlertTriangle size={14} aria-hidden="true" />
                                Update Needed
                            </span>
                        )}
                    </div>
                )
            )}
        </li>
    );
}

// The Injuries section: the current injuries (healed ones: the Full
// Profile's Medical tab). Hidden while it has none.
//   open / onToggle: the list's fold (Quick Actions opens it after adding
//   one)
export function InjuriesSection({ injuries, open, onToggle, today }) {
    const { current } = injuries;
    if (!injuries.available || current.length === 0) return null;

    return (
        <section className="Integration-list Injuries">
            <button type="button" className="Integration-toggle" aria-expanded={open} onClick={onToggle}>
                Injuries ({current.length})
                <IconChevronDown size={16} stroke={2.5} aria-hidden="true" />
            </button>
            {open && (
                <ul>
                    {current.map((entry) => (
                        <InjuryItem key={entry.id} entry={entry} injuries={injuries} today={today} />
                    ))}
                </ul>
            )}
        </section>
    );
}
