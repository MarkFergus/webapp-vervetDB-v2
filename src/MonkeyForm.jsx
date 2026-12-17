import { useEffect, useRef, useState } from "react";
import { fullName } from "./places";
import { motion } from "motion/react";
import { IconAlertCircle, IconAlertTriangle, IconPencil, IconPlus } from "@tabler/icons-react";
import useDialog from "./useDialog";
import { askDiscard, showNotice } from "./AppDialog";
import { checkForm, chosenIntrocage, emptyForm, formFromMonkey, MAX_PHOTOS } from "./monkeyFormChecks";
import {
    arrivalConditionAvailable,
    arrivalDetailsAvailable,
    birthDateAvailable,
    deleteMonkey,
    saveArrivalInfo,
    loadNamedBy,
    saveNamedBy,
    saveMonitoring,
    saveMonkey,
    speciesAvailable,
    troopHome,
} from "./monkeyData";
import { ARRIVAL_CONDITIONS, ARRIVAL_REASONS, isBornHere } from "./arrival";
import { speciesChoices } from "./species";
import { seasonOf } from "./ages";
import useArrivalInfo from "./useArrivalInfo";
import useMonitoring from "./useMonitoring";
import { useMissing } from "./MarkSeen";
import { placeChoices } from "./enclosures";
import { BABY_FEEDING, cageHasBaby, isBaby, summaryDate } from "./feeding";
import { deletePhotos } from "./photoUpload";
import PhotosField from "./PhotosField";
import AddChip from "./AddChip";
import { useAuth } from "./auth";
import { ARCHIVE_STATUSES, BANDITS_TROOP, DETAILS_HINTS, MAX_STATUS_DETAILS, STATUS_WORDS, isArchived, isWild, removeWarning } from "./monkeyStatus";
import "./Modal.css"; // the Quick Actions form look (the new home)
import "./MonkeyForm.css";
import CloseButton from "./CloseButton";

// Edit a monkey (monkey given) or add one (monkey null). Editors only.
//   troops:   troop names to choose from (without "All Troops")
//   troopIds: troop name → database id, needed to save
//   enclosures: for the Location box's introcages (only offered when
//               enclosuresLive: the database can save them)
//   onSaved(savedMonkey) / onDeleted(id): after a successful save / delete
// Today as the date box wants it ("2026-10-22")
const todayText = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Where a monkey lives, in full: "Gismo Troop" or "Holt & Barrington C1"
const homeLabel = (m) => (m.introcage ? fullName(m.introcage) : `${fullName(m.troop)} Troop`);
// Where it is for now, away from home ("Sickbay", "Gismo A"), or null
const awayIn = (m) => (m.inSickbay ? "Sickbay" : m.stay ? fullName(m.stay.introcage) : null);

// Birth years to choose from: this year back to 1997, or back to `current`
// if it's older (so an existing record never loses its year)
function birthYears(current) {
    const thisYear = new Date().getFullYear();
    const oldest = Math.min(1997, Number(current) || 1997);
    return Array.from({ length: thisYear - oldest + 1 }, (_, i) => String(thisYear - i));
}

// quick: the pop-up's Edit, just what the pop-up shows (Bio, Distinctive
// features, Feeding, Monitoring); otherwise everything (the Full Profile's
// Edit, and Add New Monkey)
function MonkeyForm({
    monkey, troops, troopIds, enclosures = [], enclosuresLive = false, defaultTroop, onClose, onSaved, onDeleted, quick = false,
    onStatusUpdate = null, allMonkeys = [], onChipChanged = null,
}) {
    const isNew = !monkey;
    const { isAdmin, isEditor } = useAuth();
    // Status (the Full Profile's Edit, admins): In Sanctuary, or Deceased,
    // Escaped or Missing, with its date and details: saved with Save, when
    // the monkey goes to the Monkey Archive (onStatusUpdate)
    // (date: the day it's recorded; lastSeen: optional, put at the start of
    // the details)
    const [status, setStatus] = useState({ value: "sanctuary", date: "", lastSeen: "", details: "" });
    const showStatus = Boolean(onStatusUpdate) && !isNew && !quick && isAdmin;
    // (the Full Profile's Last Seen: Missing's Last Seen to start with)
    const seen = useMissing(monkey, showStatus);
    // An archived monkey (the Monkey Archive, admins): their last home is
    // kept as it was (no enclosure to choose, no Movement record)
    const archived = !isNew && isArchived(monkey);
    const leaving = showStatus && status.value !== "sanctuary";
    // A new arrival always starts in a care unit (so its first location is
    // on record); it's moved to its long-term home afterwards, with Edit
    const careUnitsOnly = isNew && enclosuresLive;
    // Adding: a New Arrival (into a care unit) or Other (any enclosure and
    // location: e.g. a Bandit, or a monkey whose record is added late)
    const [kind, setKind] = useState("rescue");
    const other = careUnitsOnly && kind === "other";
    const rescue = careUnitsOnly && !other;
    // Enclosure → its troop and introcages, for the Enclosure + Location boxes
    const [careChoices] = useState(() => placeChoices(troops, enclosures, troopHome, enclosuresLive, careUnitsOnly));
    const [allChoices] = useState(() => placeChoices(troops, enclosures, troopHome, enclosuresLive));
    const choices = other ? allChoices : careChoices;
    const [initial, setInitial] = useState(() =>
        isNew
            ? {
                  ...emptyForm(!careUnitsOnly && troops.includes(defaultTroop) ? defaultTroop : ""),
                  // (a Vervet to start with, once the database has species)
                  ...(speciesAvailable() && { species: "vervet" }),
                  // (birth date unknown to start with, once it has them)
                  ...(birthDateAvailable() && { birthDate: "", birthDateApprox: false }),
                  // (a new arrival: arrived today to start with, once it has them)
                  ...(careUnitsOnly && arrivalDetailsAvailable() && { arrivalDate: todayText(), arrivalReason: "", arrivalRequired: true }),
                  ...(careUnitsOnly && arrivalConditionAvailable() && { arrivalCondition: "" }),
              }
            : formFromMonkey(monkey, careChoices)
    );
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState({});
    const [problem, setProblem] = useState(null);
    const [busy, setBusy] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    // A new home (Save): the date and reason before saving, for its
    // Movement record. null, or { values, on, reason }
    const [moveStep, setMoveStep] = useState(null);
    // (its date box: focused as it opens)
    const moveDateRef = useRef(null);
    useEffect(() => {
        if (moveStep) moveDateRef.current?.focus();
    }, [Boolean(moveStep)]);
    const [uploading, setUploading] = useState(false);
    const photosRef = useRef(null);

    const nameRef = useRef(null);
    // Arrival Info (staff only; once the database has it): a new arrival's
    // details, in place of the Bio while it lives in a care unit
    const arrivalInfo = useArrivalInfo(monkey?.id ?? null, isNew ? rescue : true);
    const [arrival, setArrival] = useState("");
    const [arrivalSaved, setArrivalSaved] = useState("");
    useEffect(() => {
        if (!isNew && arrivalInfo.available) {
            setArrival(arrivalInfo.info);
            setArrivalSaved(arrivalInfo.info);
        }
    }, [isNew, arrivalInfo.available, arrivalInfo.info]);
    const showArrival = arrivalInfo.available && (isNew ? rescue : true);
    // Named By (staff only; once the database has it: named-by.sql): beside
    // the Name, not in the quick Edit
    const namedByInfo = useArrivalInfo(monkey?.id ?? null, !quick, null, loadNamedBy);
    const [namedBy, setNamedBy] = useState("");
    const [namedBySaved, setNamedBySaved] = useState("");
    useEffect(() => {
        if (!isNew && namedByInfo.available) {
            setNamedBy(namedByInfo.info);
            setNamedBySaved(namedByInfo.info);
        }
    }, [isNew, namedByInfo.available, namedByInfo.info]);
    const showNamedBy = namedByInfo.available && !quick;
    // Monitoring (editors and admins, once the database has it: editors since
    // monitoring-editors.sql): Condition Check and
    // Notes for Monitoring, for the Troop Monitoring Notes. Kept apart
    // (staff only), like the Arrival Info.
    const monitoringInfo = useMonitoring(monkey?.id ?? null, !isNew && isEditor);
    // (Mute Alerts: admins, the Full Profile's Edit only; a long-term
    // setting for a monkey that can't be told apart, e.g. at Camelot)
    const showMute = isAdmin && !quick;
    const [monitoring, setMonitoring] = useState({ conditionCheck: false, notes: "", alertsMuted: false });
    const [monitoringSaved, setMonitoringSaved] = useState({ conditionCheck: false, notes: "", alertsMuted: false });
    useEffect(() => {
        if (monitoringInfo.available) {
            const { conditionCheck, notes, alertsMuted } = monitoringInfo.value;
            setMonitoring({ conditionCheck, notes, alertsMuted });
            setMonitoringSaved({ conditionCheck, notes, alertsMuted });
        }
    }, [monitoringInfo.available, monitoringInfo.value]);
    const monitoringChanged =
        monitoring.conditionCheck !== monitoringSaved.conditionCheck ||
        monitoring.notes.trim() !== monitoringSaved.notes.trim() ||
        monitoring.alertsMuted !== monitoringSaved.alertsMuted;
    const changed = JSON.stringify(form) !== JSON.stringify(initial) || arrival !== arrivalSaved || namedBy !== namedBySaved || monitoringChanged;
    // Photos uploaded while this form is open (tidied up if not kept)
    const uploadedHere = useRef([]);

    // Closing with unsaved changes asks first. (Escape while cropping just
    // closes the crop screen.) Photos uploaded but not saved are deleted.
    const asking = useRef(false);
    async function requestClose() {
        if (photosRef.current?.cancelCrop()) return;
        if (busy || asking.current) return;
        if (changed && !(await askDiscard(asking))) return;
        deletePhotos(uploadedHere.current);
        onClose();
    }
    // (Escape with the new home's form open: just that closes)
    useDialog(true, nameRef, {
        onClose: () => (moveStep ? setMoveStep(null) : addingChip ? setAddingChip(false) : requestClose()),
    });

    const set = (field) => (event) => setForm({ ...form, [field]: event.target.value });
    // Born here: their Arrival Date is their Birth Date, each filling in the
    // other (Condition Received doesn't fit them, so it's left out)
    const bornHere = isBornHere(form.arrivalReason);
    const linkDates = form.arrivalDate !== undefined && form.birthDate !== undefined;
    const withBirthDate = (next, date) => ({ ...next, birthDate: date, year: date ? String(seasonOf(date)) : next.year });
    function chooseArrivalReason(event) {
        const next = { ...form, arrivalReason: event.target.value };
        if (!linkDates || !isBornHere(next.arrivalReason)) return setForm(next);
        // (whichever date is there already fills in the other)
        if (form.birthDate) setForm({ ...next, arrivalDate: form.birthDate });
        else setForm(withBirthDate(next, form.arrivalDate));
    }
    function chooseArrivalDate(event) {
        const date = event.target.value;
        setForm(bornHere && linkDates ? withBirthDate({ ...form, arrivalDate: date }, date) : { ...form, arrivalDate: date });
    }
    // A troop monkey moved into an introcage here (its new home): fed by
    // Sickbay to start with, as a move like this is usually for its health
    // (Sickbay can time its meals for food monitoring, or give special
    // food). Changeable in Feeding below.
    function withPlace(next) {
        const into = chosenIntrocage(next, choices)?.type === "introcage";
        const wasIn = chosenIntrocage(form, choices)?.type === "introcage";
        if (!isNew && !monkey.introcage && !monkey.stay && next.feeding && into && !wasIn) {
            return { ...next, feeding: { ...next.feeding, fedBy: "sickbay" } };
        }
        return next;
    }
    // A new enclosure: with its troop to start with
    // (a block or care unit has no troop: an introcage / area needs
    // choosing, unless it has only one, like Quarantine)
    const chooseEnclosure = (event) => {
        const chosen = choices.find((c) => c.key === event.target.value);
        const onlyArea = chosen?.noTroop && chosen.introcages.length === 1 ? String(chosen.introcages[0].id) : "";
        const next = { ...form, troop: event.target.value, location: chosen && !chosen.noTroop ? "troop" : onlyArea };
        // Other + the Bandits: Wild, with the date they joined (optional)
        if (other && arrivalDetailsAvailable()) {
            if (chosen?.troop === BANDITS_TROOP && next.arrivalDate === undefined) Object.assign(next, { arrivalDate: "", arrivalReason: "" });
            if (chosen?.troop !== BANDITS_TROOP && next.arrivalDate !== undefined) {
                delete next.arrivalDate;
                delete next.arrivalReason;
            }
        }
        // (Home: Bandits is only for Sickbay)
        if (chosen?.enclosure !== "Sickbay") next.homeBandits = false;
        setForm(withPlace(next));
    };
    const choice = choices.find((c) => c.key === form.troop);
    // Adding a Bandit: Wild (Other), or a new arrival in Sickbay whose home is
    // the Bandits (Home: Bandits)
    const banditsChosen = other && choice?.troop === BANDITS_TROOP;
    const sickbayChosen = rescue && choice?.enclosure === "Sickbay" && troops.includes(BANDITS_TROOP);
    // New Arrival / Other: starting the Enclosure and Location boxes again
    // for the other kind
    function chooseKind(next) {
        if (next === kind) return;
        setKind(next);
        setErrors({});
        const { arrivalDate, arrivalReason, arrivalRequired, arrivalCondition, homeBandits, ...rest } = form;
        setForm({
            ...rest,
            troop: "",
            location: "",
            chip: "",
            chipUnknown: false,
            // (Other: no arrival date or reason; back to New Arrival: today again)
            ...(next === "rescue" && arrivalDetailsAvailable() && { arrivalDate: todayText(), arrivalReason: "", arrivalRequired: true }),
            ...(next === "rescue" && arrivalConditionAvailable() && { arrivalCondition: "" }),
        });
    }
    // Feeding: for a monkey in an introcage (not a troop, or a care unit's
    // area), or staying in one for now, once the database has it
    const showFeeding =
        Boolean(form.feeding) && (chosenIntrocage(form, choices)?.type === "introcage" || Boolean(monkey?.stay));
    const setFeeding = (field, value) => setForm({ ...form, feeding: { ...form.feeding, [field]: value } });
    // Babies' plates are always cut small with fruit
    const baby = isBaby({ year: form.year, birthDate: form.birthDate || null });
    // ...and so is everyone's in with a baby (only while they are: what's saved
    // stays as set, for when the baby's gone)
    const withBaby =
        !baby && cageHasBaby(monkey?.stay?.introcage ?? chosenIntrocage(form, choices)?.name, allMonkeys, new Date(), monkey?.id ?? null);
    const lockedPlate = baby || withBaby;
    // The hints say "he" / "she" (or "they", sex unknown)
    const he = { male: "he", female: "she" }[form.sex] ?? "they";
    const his = { male: "his", female: "her" }[form.sex] ?? "their";

    // Chip unknown: empties the box and leaves it (closing the phone
    // keyboard). "Clear" undoes it the same way; so does typing a number.
    const [chipFocused, setChipFocused] = useState(false);
    const chipRef = useRef(null);
    function chooseChipUnknown() {
        setForm({ ...form, chip: "", chipUnknown: true });
        chipRef.current?.blur();
    }
    function clearChipUnknown() {
        setForm({ ...form, chipUnknown: false });
        chipRef.current?.blur();
    }
    // Editing a monkey: new chips come in through + (a Microchip record, saved
    // straight away); the box only opens, with the pencil, to correct it or
    // say No Chip / Unknown. (A monkey being added: the box, there's no record
    // to put a chip on yet.)
    const [correctingChip, setCorrectingChip] = useState(false);
    const [addingChip, setAddingChip] = useState(false);
    const chipLocked = !isNew && !correctingChip;
    function correctChip() {
        setCorrectingChip(true);
        setAddingChip(false);
        // (after it's opened)
        setTimeout(() => chipRef.current?.focus());
    }
    function chipAdded(chip) {
        // (no change left to save: it's saved)
        const chipFields = { chip: chip ?? "", chipUnknown: chip === null };
        setForm((f) => ({ ...f, ...chipFields }));
        setInitial((i) => ({ ...i, ...chipFields }));
        setAddingChip(false);
        onChipChanged?.(monkey, chip);
    }

    async function handleSave(event) {
        event.preventDefault();
        const { errors: found, values: checked } = checkForm(form, choices);
        let values = checked;
        if (archived) {
            delete found.troop;
            delete found.location;
            values = { ...checked, troop: monkey.troop ?? null, introcage: monkey.introcage ?? null, introcageId: monkey.introcageId };
        }
        // (a new status: its date and details, always: there's always context)
        if (leaving) {
            if (!status.date || status.date > todayText()) found.statusDate = "Please choose the date (not in the future).";
            if (status.lastSeen > todayText()) found.statusLastSeen = "Not in the future, please.";
            if (!status.details.trim()) found.statusDetails = "Please add the details: what happened.";
        }
        setErrors(found);
        setProblem(null);
        if (Object.keys(found).length) {
            // (the quick Edit: a problem with a field it doesn't show)
            if (quick && Object.keys(found).some((field) => field !== "photos")) setProblem("Some of its other details need fixing first: please use Edit on the Full Profile.");
            return;
        }
        // A new Bandit: Wild (Other); or taken into care (a New Arrival in
        // Sickbay, Home: Bandits): their home's the Bandits, in Sickbay now
        if (isNew && other && values.troop === BANDITS_TROOP) values = { ...values, addAs: { status: "wild" } };
        if (isNew && rescue && form.homeBandits && sickbayChosen) {
            values = {
                ...values,
                troop: BANDITS_TROOP,
                introcage: null,
                introcageId: null,
                addAs: { in_sickbay: true, sickbay_since: values.arrivalDate || todayText() },
            };
        }
        // A new home: first its date and reason
        const newHome =
            (values.troop ?? null) !== (monkey?.troop ?? null) || (values.introcage ?? null) !== (monkey?.introcage ?? null);
        if (!isNew && newHome) {
            setMoveStep({ values, on: todayText(), reason: "" });
            return;
        }
        await save(values);
    }

    // move: { on, reason } when it's moving (its Movement record), or null
    async function save(values, move = null) {
        setBusy(true);
        setProblem(null);
        try {
            // (its stay goes along: it ends if its introcage is now home)
            const saved = await saveMonkey({ ...values, stay: monkey?.stay }, troopIds, monkey?.id, move);
            // A part that wasn't saved: said once the form has closed
            const notSaved = [];
            const tellNotSaved = () =>
                notSaved.length && showNotice(notSaved.map((line) => `${saved.name} was saved, but ${line} Please open Edit to add it again.`).join("\n\n"));
            // Arrival Info is kept apart (staff only); the monkey is already saved
            if (showArrival && arrival.trim() !== arrivalSaved.trim()) {
                try {
                    await saveArrivalInfo(saved.id, arrival);
                } catch (error) {
                    notSaved.push(`the Arrival Info wasn't: ${error.message}`);
                }
            }
            // ...and so is Named By
            if (showNamedBy && namedBy.trim() !== namedBySaved.trim()) {
                try {
                    await saveNamedBy(saved.id, namedBy);
                } catch (error) {
                    notSaved.push(`Named By wasn't: ${error.message}`);
                }
            }
            // ...and so is the Monitoring
            if (monitoringInfo.available && monitoringChanged) {
                try {
                    // (Mute only when it's changed, or all's cleared: the rest
                    // keep it as it is, and older databases haven't got it)
                    const cleared = !monitoring.conditionCheck && !monitoring.notes.trim() && !monitoring.alertsMuted;
                    const mute = monitoring.alertsMuted !== monitoringSaved.alertsMuted || cleared;
                    await saveMonitoring(saved.id, {
                        conditionCheck: monitoring.conditionCheck,
                        notes: monitoring.notes,
                        ...(mute ? { alertsMuted: monitoring.alertsMuted } : {}),
                    });
                } catch (error) {
                    notSaved.push(`the Monitoring wasn't: ${error.message}`);
                }
            }
            // Tidy up: only photos uploaded just now and then taken off, never
            // saved. (Saved photos taken off stay in storage, for their history)
            deletePhotos(uploadedHere.current.filter((url) => !saved.img.includes(url)));
            // A new status: on to the Monkey Archive (its details are saved)
            if (leaving) {
                const [y, m, d] = status.lastSeen.split("-").map(Number);
                const lastSeen = status.lastSeen ? `Last seen ${summaryDate(new Date(y, m - 1, d))}. ` : "";
                await onStatusUpdate(saved, {
                    status: status.value,
                    date: status.date,
                    details: `${lastSeen}${status.details.trim()}`,
                });
                tellNotSaved();
                return;
            }
            onSaved(saved);
            tellNotSaved();
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
        }
    }

    async function handleDelete() {
        setBusy(true);
        setProblem(null);
        try {
            await deleteMonkey(monkey.id);
            // Its uploaded photos go too
            // (their photos stay in storage: only ones added just now, never saved, go)
            deletePhotos(uploadedHere.current);
            onDeleted(monkey.id);
        } catch (error) {
            setProblem(error.message);
            setBusy(false);
            setConfirmingDelete(false);
        }
    }

    const title = isNew ? "Add New Monkey" : `Edit ${monkey.name}`;
    const errorFor = (field) =>
        errors[field] && (
            <span className="MonkeyForm-fieldError" id={`MonkeyForm-${field}-error`}>
                {errors[field]}
            </span>
        );
    const describedBy = (field) => (errors[field] ? `MonkeyForm-${field}-error` : undefined);

    return (
        <div className="MonkeyForm" role="dialog" aria-modal="true" aria-labelledby="MonkeyForm-title">
            {/* Clicking outside does nothing, so a stray tap can't lose changes */}
            <div className="MonkeyForm-overlay"></div>
            <motion.form
                className="MonkeyForm-window"
                onSubmit={handleSave}
                noValidate
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1, transition: { duration: 0.2 } }}
            >
                <div className="MonkeyForm-header">
                    <h1 id="MonkeyForm-title">{title}</h1>
                    <CloseButton className="MonkeyForm-close" onClick={requestClose} />
                </div>

                <div className="MonkeyForm-body">
                    {/* Quick (the pop-up's Edit): just what the pop-up shows; the
                        rest is in the Full Profile's Edit */}
                    {quick ? (
                        <p className="MonkeyForm-hint MonkeyForm-quickHint">
                            For the name, home, dates, chip and arrival details, use Edit on the Full Profile.
                        </p>
                    ) : (
                    <>
                        {/* Adding: a New Arrival or Other */}
                        {careUnitsOnly && (
                            <div className="MonkeyForm-kind" role="group" aria-label="Type">
                                {[["rescue", "New Arrival"], ["other", "Other"]].map(([id, label]) => (
                                    <button
                                        key={id}
                                        type="button"
                                        aria-pressed={kind === id}
                                        onClick={() => chooseKind(id)}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {/* Name, and beside it Named By (staff, once the
                            database has it) */}
                        <div className={showNamedBy ? "MonkeyForm-row is-pair" : undefined}>
                            <label className="MonkeyForm-field">
                                <span>Name <em>(required)</em></span>
                                <input
                                    ref={nameRef}
                                    value={form.name}
                                    onChange={set("name")}
                                    aria-invalid={Boolean(errors.name)}
                                    aria-describedby={describedBy("name")}
                                />
                                {errorFor("name")}
                            </label>
                            {showNamedBy && (
                                <label className="MonkeyForm-field">
                                    <span>Named By</span>
                                    <input value={namedBy} maxLength={100} onChange={(e) => setNamedBy(e.target.value)} />
                                </label>
                            )}
                        </div>

                        {/* Where it lives: its enclosure, then with the troop
                            or in one of that enclosure's introcages */}
                        {!archived && (
                            <div className="MonkeyForm-row">
                                <label className="MonkeyForm-field">
                                    <span>{rescue ? "Care Unit" : "Enclosure"} <em>(required)</em></span>
                                    <select
                                        value={form.troop}
                                        onChange={chooseEnclosure}
                                        aria-invalid={Boolean(errors.troop)}
                                        aria-describedby={describedBy("troop")}
                                    >
                                        <option value="">Choose…</option>
                                        {choices.map((c) => (
                                            <option key={c.key} value={c.key}>{fullName(c.enclosure)}</option>
                                        ))}
                                    </select>
                                    {errorFor("troop")}
                                </label>
                                <label className="MonkeyForm-field">
                                    <span>Home Location <em>(required)</em></span>
                                    <select
                                        value={form.location}
                                        onChange={(event) => setForm(withPlace({ ...form, location: event.target.value }))}
                                        disabled={!choice}
                                        aria-invalid={Boolean(errors.location)}
                                        aria-describedby={describedBy("location")}
                                    >
                                        {!choice && <option value="">Choose an enclosure first</option>}
                                        {choice && form.location === "" && <option value="">Choose…</option>}
                                        {choice && (
                                            <>
                                                {!choice.noTroop && <option value="troop">{fullName(choice.troop)} Troop</option>}
                                                {choice.introcages.map((i) => (
                                                    <option key={i.id} value={String(i.id)}>{fullName(i.name)}</option>
                                                ))}
                                            </>
                                        )}
                                    </select>
                                    {errorFor("location")}
                                </label>
                            </div>
                        )}
                        {sickbayChosen && (
                            <label className="MonkeyForm-check">
                                <input
                                    type="checkbox"
                                    checked={Boolean(form.homeBandits)}
                                    onChange={(e) => setForm({ ...form, homeBandits: e.target.checked })}
                                />
                                <span>Home: Bandits (a wild monkey in care, back to the Bandits on release)</span>
                            </label>
                        )}
                        {rescue && (
                            <p className="MonkeyForm-hint">
                                New arrivals start in a care unit. For adding sanctuary monkeys, select Other at the top.
                            </p>
                        )}
                        {banditsChosen && (
                            <p className="MonkeyForm-hint">
                                Added as Wild. Arrival Date: when they joined the Bandits (optional).
                            </p>
                        )}

                        {/* When it arrived and why (once the database has
                            them): needed for a new arrival; in Edit, any monkey,
                            and either can be left blank */}
                        {form.arrivalDate !== undefined && (
                            <div className={`MonkeyForm-row is-pair is-lined${form.arrivalCondition !== undefined && !bornHere ? " is-trio" : ""}`}>
                                <label className="MonkeyForm-field">
                                    <span>Arrival Date {form.arrivalRequired && <em>(required)</em>}</span>
                                    <input
                                        type="date"
                                        value={form.arrivalDate}
                                        max={todayText()}
                                        onChange={chooseArrivalDate}
                                        aria-invalid={Boolean(errors.arrivalDate)}
                                        aria-describedby={describedBy("arrivalDate")}
                                    />
                                    {errorFor("arrivalDate")}
                                </label>
                                {!banditsChosen && (
                                <label className="MonkeyForm-field">
                                    <span>Arrival Reason {form.arrivalRequired && <em>(required)</em>}</span>
                                    <select
                                        value={form.arrivalReason}
                                        onChange={chooseArrivalReason}
                                        aria-invalid={Boolean(errors.arrivalReason)}
                                        aria-describedby={describedBy("arrivalReason")}
                                    >
                                        <option value="">{form.arrivalRequired ? "Choose…" : "Not recorded"}</option>
                                        {Object.entries(ARRIVAL_REASONS).map(([key, label]) => (
                                            <option key={key} value={key}>
                                                {label}
                                            </option>
                                        ))}
                                    </select>
                                    {errorFor("arrivalReason")}
                                </label>
                                )}
                                {/* (once the database has it: optional; not for
                                    monkeys born here) */}
                                {form.arrivalCondition !== undefined && !bornHere && !banditsChosen && (
                                    <label className="MonkeyForm-field">
                                        <span>Condition Received</span>
                                        <select value={form.arrivalCondition} onChange={set("arrivalCondition")}>
                                            <option value="">Not recorded</option>
                                            {Object.entries(ARRIVAL_CONDITIONS).map(([key, label]) => (
                                                <option key={key} value={key}>
                                                    {label}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                            </div>
                        )}

                        {/* Species (once the database has species), Sex and
                            Vasectomised? (boys) */}
                        <div className="MonkeyForm-row">
                            {form.species !== undefined && (
                                <label className="MonkeyForm-field">
                                    <span>Species</span>
                                    <select value={form.species} onChange={set("species")}>
                                        {speciesChoices(form.species).map(([key, label]) => (
                                            <option key={key} value={key}>
                                                {label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            <label className="MonkeyForm-field">
                                <span>Sex</span>
                                <select value={form.sex} onChange={set("sex")}>
                                    <option value="female">Female</option>
                                    <option value="male">Male</option>
                                    <option value="">Unknown</option>
                                </select>
                            </label>
                            {/* Vasectomised? (males; once the database has it:
                                vet-visits.sql). A vasectomy record sets it to Yes */}
                            {form.vasectomised !== undefined && form.sex === "male" && (
                                <label className="MonkeyForm-field">
                                    <span>Vasectomised?</span>
                                    <select value={form.vasectomised} onChange={set("vasectomised")}>
                                        <option value="no">No</option>
                                        <option value="yes">Yes</option>
                                    </select>
                                </label>
                            )}
                        </div>

                        {/* Birth Date (once the database has them; blank:
                            unknown, Approx?: a guess) and Birth Year, side by
                            side. With a date, the year is its season (from 1
                            July), filled in and fixed */}
                        <div className="MonkeyForm-row is-pair">
                            {/* (Approx? can be ticked first: it only counts
                                once there's a date) */}
                            {form.birthDate !== undefined && (
                                <div className="MonkeyForm-field">
                                    <span className="MonkeyForm-labelRow">
                                        <label htmlFor="MonkeyForm-birthDate">Birth Date</label>
                                        <label className="MonkeyForm-approx">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(form.birthDateApprox)}
                                                onChange={(e) => setForm({ ...form, birthDateApprox: e.target.checked })}
                                            />
                                            Approx?
                                        </label>
                                    </span>
                                    <input
                                        id="MonkeyForm-birthDate"
                                        type="date"
                                        value={form.birthDate}
                                        max={todayText()}
                                        onChange={(e) => {
                                            const date = e.target.value;
                                            // (born here: their arrival date too)
                                            setForm({
                                                ...withBirthDate(form, date),
                                                ...(bornHere && linkDates && { arrivalDate: date }),
                                            });
                                        }}
                                        aria-invalid={Boolean(errors.birthDate)}
                                        aria-describedby={describedBy("birthDate")}
                                    />
                                    {errorFor("birthDate")}
                                </div>
                            )}
                            <label className="MonkeyForm-field">
                                <span>Birth year</span>
                                {/* This year back to 1997 (or further, if this
                                    monkey's recorded year is older) */}
                                <select
                                    value={form.year}
                                    onChange={set("year")}
                                    disabled={Boolean(form.birthDate)}
                                    aria-invalid={Boolean(errors.year)}
                                    aria-describedby={describedBy("year")}
                                >
                                    <option value="">Unknown</option>
                                    {birthYears(form.year).map((y) => (
                                        <option key={y} value={y}>
                                            {y}
                                        </option>
                                    ))}
                                </select>
                                {errorFor("year")}
                            </label>
                        </div>

                        {/* (a new arrival has no chip yet: saved as No Chip, added later with Edit) */}
                        {!rescue && (
                        // (with Status: side by side on phones too, as a pair)
                        <div className={showStatus ? "MonkeyForm-row is-pair" : "MonkeyForm-row"}>
                            {/* While the box (or the button) has focus, the name
                                has "Unknown?" beside it, or "Clear" once chosen
                                (back to blank: no chip) */}
                            <div
                                className="MonkeyForm-field"
                                onFocus={() => setChipFocused(true)}
                                onBlur={(event) => {
                                    if (!event.currentTarget.contains(event.relatedTarget)) {
                                        setChipFocused(false);
                                    }
                                }}
                            >
                                <span className="MonkeyForm-labelRow">
                                    <label htmlFor="MonkeyForm-chip">Chip</label>
                                    {chipLocked && !addingChip && (
                                        <span className="MonkeyForm-chipIcons">
                                            <button type="button" className="MonkeyForm-chipIcon" aria-label="Correct Number" title="Correct Number" onClick={correctChip}>
                                                <IconPencil size={16} aria-hidden="true" />
                                            </button>
                                            <button type="button" className="MonkeyForm-chipIcon is-add" aria-label="Add New Microchip" title="Add New Microchip" onClick={() => setAddingChip(true)}>
                                                <IconPlus size={16} aria-hidden="true" />
                                            </button>
                                        </span>
                                    )}
                                    {!chipLocked && chipFocused && (
                                        <button
                                            type="button"
                                            className="MonkeyForm-unknown"
                                            // Keeps focus in the box, so a tap
                                            // doesn't hide the button first
                                            onPointerDown={(event) => event.preventDefault()}
                                            onClick={form.chipUnknown ? clearChipUnknown : chooseChipUnknown}
                                        >
                                            {form.chipUnknown ? "Clear" : "Unknown?"}
                                        </button>
                                    )}
                                </span>
                                <input
                                    id="MonkeyForm-chip"
                                    ref={chipRef}
                                    // Digits plus , or . to separate two chips
                                    inputMode="decimal"
                                    readOnly={chipLocked}
                                    tabIndex={chipLocked ? -1 : undefined}
                                    placeholder={form.chipUnknown ? "Unknown" : "No Chip"}
                                    value={form.chip}
                                    onChange={(event) =>
                                        setForm({ ...form, chip: event.target.value, chipUnknown: false })
                                    }
                                    aria-invalid={Boolean(errors.chip)}
                                    aria-describedby={
                                        describedBy("chip") ?? (chipFocused ? "MonkeyForm-chip-hint" : undefined)
                                    }
                                />
                                {/* Hints only while typing; a problem always shows */}
                                {errorFor("chip") || (!chipLocked && chipFocused && (
                                    <ul className="MonkeyForm-hint MonkeyForm-hintList" id="MonkeyForm-chip-hint">
                                        <li>{form.chipUnknown ? "Press Clear if no chip" : "Leave blank if no chip"}</li>
                                        <li>More than one? e.g. 1011,1604</li>
                                    </ul>
                                ))}
                            </div>
                            {/* Status (admins, the Full Profile's Edit), beside the chip */}
                            {showStatus && (
                                <label className="MonkeyForm-field">
                                    <span>Status</span>
                                    <select
                                        value={status.value}
                                        onChange={(e) =>
                                            setStatus({
                                                ...status,
                                                value: e.target.value,
                                                date: e.target.value === "sanctuary" ? "" : status.date || todayText(),
                                                lastSeen:
                                                    e.target.value === "missing" && !status.lastSeen && seen.record?.lastSeen
                                                        ? seen.record.lastSeen
                                                        : status.lastSeen,
                                            })
                                        }
                                    >
                                        <option value="sanctuary">{isWild(monkey) ? "Wild" : "In Sanctuary"}</option>
                                        {/* (a Wild Bandit can't escape: nothing to escape from) */}
                                        {ARCHIVE_STATUSES.filter((s) => !(isWild(monkey) && s === "escaped")).map((s) => (
                                            <option key={s} value={s}>
                                                {STATUS_WORDS[s]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                        </div>
                        )}
                        {addingChip && <AddChip monkeyId={monkey.id} onAdded={chipAdded} onCancel={() => setAddingChip(false)} />}
                        {/* Status (admins, the Full Profile's Edit): In
                            Sanctuary, or no longer here (to the Monkey Archive,
                            on Save: what that means, its date and details) */}
                        {showStatus && status.value !== "sanctuary" && (
                            // (in its own highlighted box: it takes the monkey out of the app)
                            <div className="MonkeyForm-statusMore" role="group" aria-label="Status Update">
                                <p className="StatusUpdate-warning">
                                    <IconAlertTriangle size={18} aria-hidden="true" />
                                    <span>{removeWarning(monkey.name)}</span>
                                </p>
                                <div className="MonkeyForm-row is-pair">
                                    <div className="MonkeyForm-field">
                                        <label htmlFor="MonkeyForm-statusDate">Date</label>
                                        <input
                                            id="MonkeyForm-statusDate"
                                            type="date"
                                            value={status.date}
                                            max={todayText()}
                                            aria-invalid={Boolean(errors.statusDate)}
                                            aria-describedby={describedBy("statusDate")}
                                            onChange={(e) => setStatus({ ...status, date: e.target.value })}
                                        />
                                        {errorFor("statusDate")}
                                    </div>
                                    <div className="MonkeyForm-field">
                                        <label htmlFor="MonkeyForm-statusLastSeen">Last Seen (optional)</label>
                                        <input
                                            id="MonkeyForm-statusLastSeen"
                                            type="date"
                                            value={status.lastSeen}
                                            max={todayText()}
                                            aria-invalid={Boolean(errors.statusLastSeen)}
                                            aria-describedby={describedBy("statusLastSeen")}
                                            onChange={(e) => setStatus({ ...status, lastSeen: e.target.value })}
                                        />
                                        {errorFor("statusLastSeen")}
                                    </div>
                                </div>
                                <div className="MonkeyForm-field">
                                    <label htmlFor="MonkeyForm-statusDetails">Details</label>
                                    <textarea
                                        id="MonkeyForm-statusDetails"
                                        rows={3}
                                        value={status.details}
                                        maxLength={MAX_STATUS_DETAILS}
                                        placeholder={DETAILS_HINTS[status.value]}
                                        aria-invalid={Boolean(errors.statusDetails)}
                                        aria-describedby={describedBy("statusDetails")}
                                        onChange={(e) => setStatus({ ...status, details: e.target.value })}
                                    />
                                    {errorFor("statusDetails")}
                                </div>
                            </div>
                        )}
                    </>
                    )}

                    {/* Photos: both Edits (the quick one too: adding photos
                        and choosing the primary one) */}
                    <PhotosField
                        ref={photosRef}
                        photos={form.photos}
                        onChange={(update) => setForm((f) => ({ ...f, photos: update(f.photos) }))}
                        // Saved in the folder of its troop or introcage
                        uploadTo={() => ({ troop: chosenIntrocage(form, choices)?.name ?? form.troop, name: form.name })}
                        uploadedHere={uploadedHere}
                        uploading={uploading}
                        onUploadingChange={setUploading}
                        error={errors.photos}
                        hint={
                            <>
                                The primary photo (★) is shown on the card and in the
                                Profile Book; use ⋮ to change it or delete a photo.
                                {form.photos.length === 0 && " None yet: the placeholder photo will be used."}
                            </>
                        }
                        full={`${MAX_PHOTOS} photos is the most a monkey can have. Delete one (⋮ → Delete photo) to add another.`}
                    />

                    {/* Bio: every monkey, except a new arrival being added
                        (its Arrival Info is all that's needed: the Bio comes
                        later, with Edit). Without Arrival Info (not staff,
                        or the database hasn't got it): the Bio, as before */}
                    {!(isNew && rescue && showArrival) && (
                        <label className="MonkeyForm-field">
                            <span>Bio</span>
                            <textarea rows={4} value={form.bio} onChange={set("bio")} />
                        </label>
                    )}

                    {/* A new arrival's arrival details: staff only, up to 2000
                        characters (not in the quick Edit: the Bio's enough there) */}
                    {showArrival && !quick && (
                        <label className="MonkeyForm-field">
                            <span>Arrival Info <em>(staff only)</em></span>
                            <textarea rows={5} value={arrival} maxLength={2000} onChange={(e) => setArrival(e.target.value)} />
                        </label>
                    )}

                    <label className="MonkeyForm-field">
                        <span>Distinctive features / behaviours</span>
                        <textarea rows={3} value={form.desc} onChange={set("desc")} />
                    </label>

                    {/* Feeding (introcage monkeys), at the bottom: who feeds it, and its AM
                        plates and PM bowls if it's fed by Mainfeed (the areas that feed: Mainfeed
                        or Sickbay) */}
                    {showFeeding && (
                        <fieldset className="MonkeyForm-feeding">
                            <legend>Feeding</legend>
                            <div className="MonkeyForm-row MonkeyForm-feedRow">
                                <label className="MonkeyForm-field">
                                    <span>Fed By</span>
                                    <select value={form.feeding.fedBy} onChange={(e) => setFeeding("fedBy", e.target.value)}>
                                        <option value="localTeam">Mainfeed</option>
                                        <option value="sickbay">Sickbay</option>
                                    </select>
                                </label>
                            </div>
                            {monkey?.inSickbay && (
                                <p className="MonkeyForm-hint">
                                    Currently in Sickbay, so fed by Sickbay until {he} {he === "they" ? "return" : "returns"}. This setting applies
                                    again then.
                                </p>
                            )}
                            {form.feeding.fedBy === "sickbay" ? (
                                <p className="MonkeyForm-hint">
                                    Sickbay delivers {his} plates (Special Plates on the AM Plates List).
                                </p>
                            ) : (
                                <>
                                    <div className="MonkeyForm-row MonkeyForm-feedRow">
                                        {/* A baby's feed is fixed (see BABY_FEEDING): shown, but locked */}
                                        <label className="MonkeyForm-field">
                                            <span>AM Plates</span>
                                            <select
                                                value={baby ? BABY_FEEDING.amPlates : form.feeding.amPlates}
                                                disabled={baby}
                                                onChange={(e) => setFeeding("amPlates", Number(e.target.value))}
                                            >
                                                <option value={1}>1 Plate</option>
                                                <option value={2}>2 Plates</option>
                                            </select>
                                        </label>
                                        <div className="MonkeyForm-checks" role="group" aria-label="AM plate extras">
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={lockedPlate || form.feeding.amCutSmall}
                                                    disabled={lockedPlate}
                                                    onChange={(e) => setFeeding("amCutSmall", e.target.checked)}
                                                />
                                                Cut Small
                                            </label>
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={lockedPlate || form.feeding.amFruit}
                                                    disabled={lockedPlate}
                                                    onChange={(e) => setFeeding("amFruit", e.target.checked)}
                                                />
                                                Add Fruit
                                            </label>
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={form.feeding.amMetalPlate}
                                                    onChange={(e) => setFeeding("amMetalPlate", e.target.checked)}
                                                />
                                                Metal Plate
                                            </label>
                                        </div>
                                    </div>
                                    {withBaby && (
                                        <p className="MonkeyForm-hint">Cut small + fruit while in with a baby.</p>
                                    )}
                                    <div className="MonkeyForm-row MonkeyForm-feedRow">
                                        <label className="MonkeyForm-field">
                                            <span>PM Bowls</span>
                                            <select
                                                value={baby ? BABY_FEEDING.pmBowls : form.feeding.pmBowls}
                                                disabled={baby}
                                                onChange={(e) => setFeeding("pmBowls", Number(e.target.value))}
                                            >
                                                <option value={1}>1 Bowl</option>
                                                <option value={2}>2 Bowls</option>
                                            </select>
                                        </label>
                                    </div>
                                </>
                            )}
                        </fieldset>
                    )}

                    {/* Monitoring (editors and admins), at the very bottom: for the Troop Monitoring Notes */}
                    {monitoringInfo.available && (
                        <fieldset className="MonkeyForm-feeding MonkeyForm-monitoring">
                            <legend>Monitoring</legend>
                            <div className="MonkeyForm-checks">
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={monitoring.conditionCheck}
                                        onChange={(e) => setMonitoring({ ...monitoring, conditionCheck: e.target.checked })}
                                    />
                                    Priority Check
                                </label>
                                {/* (beside it: admins, the Full Profile's Edit) */}
                                {showMute && (
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={monitoring.alertsMuted}
                                            onChange={(e) => setMonitoring({ ...monitoring, alertsMuted: e.target.checked })}
                                        />
                                        Mute Alerts
                                    </label>
                                )}
                            </div>
                            <p className="MonkeyForm-hint">
                                Priority: listed under &ldquo;Priority Checks&rdquo; on the Troop Monitoring Notes.
                                {showMute &&
                                    " Mute: never flagged as missing (e.g. hard to tell apart), still counted in sessions."}
                            </p>
                            <label className="MonkeyForm-field">
                                <span>Notes for Monitoring</span>
                                <textarea
                                    rows={3}
                                    value={monitoring.notes}
                                    maxLength={1000}
                                    placeholder="e.g. Check she's eating ok and her interactions"
                                    onChange={(e) => setMonitoring({ ...monitoring, notes: e.target.value })}
                                />
                            </label>
                        </fieldset>
                    )}

                </div>

                <p className="MonkeyForm-problem" role="alert">
                    {problem ??
                        (Object.keys(errors).length > 0 && "Please fix the highlighted details.")}
                </p>

                <div className="MonkeyForm-footer">
                    {/* The new home: a small form over the form, just above
                        Save, like Quick Actions' (saying so if it's away for
                        now): its date and why */}
                    {moveStep && (
                        <div className="MonkeyForm-movePanel" role="group" aria-label="Change home location">
                            <div className="Modal-sickbayForm">
                                <div>
                                    {awayIn(monkey) ? (
                                        <>
                                            <p className="Modal-confirmText">
                                                {moveStep.values.name} is temporarily in {awayIn(monkey)}, change home location to{" "}
                                                {homeLabel(moveStep.values)}?
                                            </p>
                                            <p className="MonkeyForm-hint MonkeyForm-moveHint">
                                                <IconAlertCircle size={14} aria-hidden="true" />
                                                Use Quick Actions in the monkey card to log temporary movements.
                                            </p>
                                        </>
                                    ) : (
                                        <>
                                            <p className="Modal-confirmText">
                                                Move {moveStep.values.name} to a new home location at {homeLabel(moveStep.values)}?
                                            </p>
                                            <p className="MonkeyForm-hint MonkeyForm-moveHint">
                                                <IconAlertCircle size={14} aria-hidden="true" />
                                                Updates {moveStep.values.name}&rsquo;s home location. Use Quick Actions to update current location.
                                            </p>
                                        </>
                                    )}
                                </div>
                                <label>
                                    <span>Date Moved</span>
                                    <input
                                        ref={moveDateRef}
                                        type="date"
                                        value={moveStep.on}
                                        max={todayText()}
                                        onChange={(e) => setMoveStep({ ...moveStep, on: e.target.value })}
                                    />
                                </label>
                                <label>
                                    <span>Reason (optional)</span>
                                    <input
                                        type="text"
                                        value={moveStep.reason}
                                        maxLength={200}
                                        placeholder="e.g. integrated into the troop"
                                        onChange={(e) => setMoveStep({ ...moveStep, reason: e.target.value })}
                                    />
                                </label>
                                <div className="Modal-sickbayActions">
                                    <button
                                        type="button"
                                        className="Modal-edit is-confirm"
                                        onClick={() => save(moveStep.values, { on: moveStep.on, reason: moveStep.reason })}
                                        disabled={busy || !moveStep.on}
                                    >
                                        {busy ? "Saving…" : "Confirm"}
                                    </button>
                                    {/* Cancel: back to the form, nothing saved */}
                                    <button type="button" className="Modal-edit is-cancel" onClick={() => setMoveStep(null)} disabled={busy}>
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                    {confirmingDelete ? (
                        <>
                            <span className="MonkeyForm-confirm">Delete {monkey.name}?</span>
                            <button type="button" className="Modal-edit is-cancel" onClick={() => setConfirmingDelete(false)} disabled={busy}>
                                Cancel
                            </button>
                            <button type="button" className="Modal-edit is-danger" onClick={handleDelete} disabled={busy}>
                                {busy ? "Deleting…" : "Delete"}
                            </button>
                        </>
                    ) : (
                        <>
                            {/* Only admins can delete (the database enforces it
                                too); not in the quick Edit */}
                            {!isNew && isAdmin && !quick && (
                                <button
                                    type="button"
                                    className="Modal-edit is-danger-outline"
                                    onClick={() => setConfirmingDelete(true)}
                                    disabled={busy}
                                >
                                    Delete
                                </button>
                            )}
                            <span className="MonkeyForm-spacer" />
                            <button type="button" className="Modal-edit is-cancel" onClick={requestClose} disabled={busy}>
                                Cancel
                            </button>
                            {/* Not while a photo is still uploading */}
                            <button type="submit" className="Modal-edit is-confirm" disabled={busy || Boolean(uploading) || addingChip}>
                                {busy ? "Saving…" : isNew ? "Add Monkey" : "Save"}
                            </button>
                        </>
                    )}
                </div>
            </motion.form>

        </div>
    );
}

export default MonkeyForm;
