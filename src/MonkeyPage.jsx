import {
    deleteVasectomy,
    deleteVetVisit,
    loadChip,
    loadNamedBy,
    loadVasectomyByRecord,
    loadVetVisitByRecord,
    saveVasectomy,
    saveVetVisit,
} from "./monkeyData";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    IconAlertTriangle,
    IconArchive,
    IconBinoculars,
    IconCalendar,
    IconCalendarDue,
    IconCalendarEvent,
    IconClipboardList,
    IconCpu,
    IconGenderMale,
    IconDna2,
    IconEye,
    IconFirstAidKit,
    IconFlag,
    IconFriends,
    IconGenderBigender,
    IconHeartHandshake,
    IconHeartbeat,
    IconHome,
    IconId,
    IconMapPin,
    IconNotes,
    IconPencil,
    IconPill,
    IconPlaneArrival,
    IconReportMedical,
    IconScale,
    IconTimelineEvent,
    IconUserCircle,
    IconWorldPin,
    IconSignature,
} from "@tabler/icons-react";
import { BackLink, DetailRow, Fold, PhotoSlides, SectionNav, inPairs, jumpId } from "./EnclosuresPage";
import { useIntegration } from "./IntegrationReports";
import { useInjuries } from "./Injuries";
import { addCondition, addWeight, deleteCondition, loadDewormingCalendar, loadDewormingSheets, saveCondition } from "./monkeyData";
import { nextDeworming } from "./nextDeworming";
import { dayText as dayKey } from "./babyRecords";
import { IntegrationRecords, RecordList, otherRows, useConditions, useRecords, useWeights } from "./MonkeyRecords";
import useArrivalInfo from "./useArrivalInfo";
import { ageFromBirthDate, ageInYears } from "./ages";
import { fullName, homeName, staying } from "./places";
import PlaceName from "./PlaceName";
import BenchTreeIcon from "./BenchTreeIcon";
import { SPECIES } from "./species";
import { summaryDate } from "./feeding";
import { STATUS_WORDS, isArchived } from "./monkeyStatus";
import { ARRIVAL_CONDITIONS, ARRIVAL_REASONS, NOT_APPLICABLE, isBornHere } from "./arrival";
import StatusUpdate from "./StatusUpdate";
import useMonitoring from "./useMonitoring";
import { LastSeen, useMissing } from "./MarkSeen";
import { isNewArrival } from "./enclosures";
import { lastDeworming, noDeworming, weightText } from "./timelineRules";
import "./EnclosuresPage.css";
import "./MonkeyPage.css";

// A monkey's full page (#monkeys/<name>-<enclosure>), under the site's top
// bar, laid out like an enclosure's record: the name, a row of icons that
// stays at the top, then its parts:
//   Profile         photos, the main facts, bio and description
//   Arrival Info    arrival date, reason and area of origin, and (staff)
//                   the Arrival Info text, folding
//   Monitoring      staff only, folding (monkeys checked in monitoring
//                   sessions: not a new arrival in a care unit, looked after
//                   daily as part of its care): Last Seen (Mark As Seen when
//                   missing), Current Injuries, Latest Condition, Priority
//                   Check, Notes for Monitoring
//   Medical Info    folding, once there's something in it: Vasectomised?
//                   (boys)
//   Records         staff only, folding: tabs, like a browser's, each
//                   a list of records (MonkeyRecords.jsx)
//     Rehabilitation  movements, escapes, behaviour, integration
//     Medical         injuries, medicine, treatment, vet visits, observations
//     Integration     integration reports (moved here from the pop-up)
// The pop-up stays as the quick look; every record lives here.

const dayText = (date) => summaryDate(new Date(`${date}T00:00:00`));

// With a birth date: as precise as it's useful ("5 days old", "3 weeks
// old", "4 months old", then years: ageFromBirthDate). With only a birth
// year: "9 years old", "1 year old", "<1 year old". null: not known.
function ageWords(monkey) {
    if (monkey.birthDate) return ageFromBirthDate(monkey.birthDate);
    const age = ageInYears(monkey.year);
    if (age === null) return null;
    if (age === 0) return "<1 year old";
    return age === 1 ? "1 year old" : `${age} years old`;
}

const SEX_WORDS = { male: "Male", female: "Female" };

// Its home, in full: "Gismo Troop" or "Holt & Barrington C1" (a long name
// wraps after the "&", never part-way through: PlaceName)
const homeText = (monkey) =>
    monkey.introcage ? <PlaceName name={monkey.introcage} /> : <PlaceName name={monkey.troop} suffix=" Troop" />;

// (keys: the sections in MonkeyRecords.jsx, and its Integration reports)
const TABS = [
    { key: "rehabilitation", label: "Rehabilitation", icon: IconHeartHandshake },
    { key: "medical", label: "Medical", icon: IconReportMedical },
    { key: "integration", label: "Integration", icon: IconFriends },
];

// The tabs, like a browser's: the chosen one joins the list below it, each
// with how many records it has ("Medical (13)"; counts: by key, none while
// loading). Left / right arrow keys move between them.
function Tabs({ tab, onTab, counts = {} }) {
    const refs = useRef({});
    function onKeyDown(event) {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const i = TABS.findIndex((t) => t.key === tab);
        const next = TABS[(i + step + TABS.length) % TABS.length].key;
        onTab(next);
        refs.current[next]?.focus();
    }
    return (
        <div className="MonkeyPage-tabs" role="tablist" aria-label="Records">
            {TABS.map(({ key, label, icon: Icon }) => (
                <button
                    key={key}
                    ref={(el) => (refs.current[key] = el)}
                    type="button"
                    role="tab"
                    id={`MonkeyPage-tab-${key}`}
                    aria-selected={tab === key}
                    aria-controls="MonkeyPage-tabPanel"
                    tabIndex={tab === key ? 0 : -1}
                    className={`MonkeyPage-tab${tab === key ? " is-active" : ""}`}
                    onClick={() => onTab(key)}
                    onKeyDown={onKeyDown}
                >
                    <Icon size={18} stroke={1.75} aria-hidden="true" />
                    <span className="MonkeyPage-tabText">
                        {label}
                        {counts[key] !== undefined && (
                            <>
                                {" "}
                                <span className="MonkeyPage-tabCount">({counts[key]})</span>
                            </>
                        )}
                    </span>
                </button>
            ))}
        </div>
    );
}

// staff: { canSee, canAdd, userId, isAdmin } (staff, with the database
//   live), or null: Rehabilitation and Medical are staff only
// monkeys, enclosures: everyone, and where they live (for Next Deworming)
// onEdit(monkey): editors only (the Edit button)
// onOpenCard(monkey): View Card, its pop-up
// An archived monkey (the Monkey Archive, admins: AdminPage.jsx): back to
// the archive (back: { href, label, onClick? }), a banner with its status, and
// Status Update (onStatusUpdate(monkey, { status, date, details }), async;
// statusChoices: the statuses it can change to)
function MonkeyPage({ monkey, staff, onEdit, onOpenCard, inert, back, onStatusUpdate, statusChoices, places = [], monkeys = null, enclosures = null, timelineHref = null, onChipChanged, recordsVersion = 0 }) {
    // (a new page starts at the top)
    useEffect(() => {
        window.scrollTo?.(0, 0);
    }, [monkey?.id]);

    if (!monkey) {
        return (
            <div className="Enclosures MonkeyPage" inert={inert}>
                <BackLink href={back?.href ?? "#"} label={back?.label ?? "Monkeys"} onClick={back?.onClick} />
                <p className="Enclosures-missing">That monkey couldn't be found. It may have been renamed, or is no longer in the current records.</p>
            </div>
        );
    }
    return (
        <MonkeyRecord
            key={monkey.id ?? monkey.name}
            monkey={monkey}
            timelineHref={timelineHref}
            onChipChanged={onChipChanged}
            recordsVersion={recordsVersion}
            staff={staff}
            onEdit={onEdit}
            onOpenCard={onOpenCard}
            inert={inert}
            back={back}
            onStatusUpdate={onStatusUpdate}
            statusChoices={statusChoices}
            places={places}
            monkeys={monkeys}
            enclosures={enclosures}
        />
    );
}

// Their next deworming (staff; not once they're archived), from the Schedule
// and the lists → null while loading, "failed", or { next } (nextDeworming's)
function useNextDeworming(monkey, monkeys, enclosures, enabled) {
    const [loaded, setLoaded] = useState(null);
    useEffect(() => {
        if (!enabled) return undefined;
        let cancelled = false;
        Promise.all([loadDewormingCalendar(), loadDewormingSheets()])
            .then(([calendar, sheets]) => !cancelled && setLoaded({ events: calendar?.events ?? [], sheets }))
            .catch(() => !cancelled && setLoaded("failed"));
        return () => {
            cancelled = true;
        };
    }, [enabled]);
    return useMemo(() => {
        if (!enabled || !loaded || loaded === "failed") return loaded;
        return { next: nextDeworming(monkey, { monkeys, enclosures, ...loaded, today: dayKey(new Date()) }) };
    }, [enabled, loaded, monkey, monkeys, enclosures]);
}

// "6-Month · 7th Nov 2026", with "(est.)" when there's no date set yet, or
// "(overdue)"
function NextDeworming({ found }) {
    if (!found) return "Loading…";
    if (found === "failed") return "Couldn't load";
    const { next } = found;
    if (!next) return "Not scheduled yet";
    if (next.tooYoung) return "None due until 3 yrs old";
    return (
        <>
            {next.words}{" "}
            <span className="MonkeyPage-monitoringDate">
                · {dayText(next.date)}
                {next.late ? " (overdue)" : next.estimated ? " (est.)" : ""}
            </span>
        </>
    );
}

// An archived monkey's status, at the top: "Deceased · 3rd Oct 2026", and
// what happened
function StatusBanner({ monkey }) {
    return (
        <div className={`MonkeyPage-status is-${monkey.status}`} role="note">
            <IconArchive size={20} stroke={1.75} aria-hidden="true" />
            <div>
                <p className="MonkeyPage-statusLine">
                    <strong>{STATUS_WORDS[monkey.status] ?? monkey.status}</strong>
                    {monkey.statusOn && ` · ${dayText(monkey.statusOn)}`}
                    <span className="MonkeyPage-statusWhere"> · In the Monkey Archive</span>
                </p>
                {monkey.statusDetails && <p className="MonkeyPage-statusDetails">{monkey.statusDetails}</p>}
            </div>
        </div>
    );
}

function MonkeyRecord({ monkey, staff, onEdit, onOpenCard, inert, back, onStatusUpdate, statusChoices = [], places, monkeys, enclosures, timelineHref, onChipChanged, recordsVersion }) {
    const isStaff = Boolean(staff?.canSee);
    const integration = useIntegration(monkey.id, staff);
    const injuries = useInjuries(monkey.id, staff);
    // Its Arrival Info (staff; written in Add New Monkey or Edit): loaded
    // again whenever it's saved (Edit: a new monkey object)
    const arrival = useArrivalInfo(monkey.id, isStaff, monkey);
    // ...and who named them (staff; named-by.sql), in the Arrival section
    const namedBy = useArrivalInfo(monkey.id, isStaff, monkey, loadNamedBy);
    // Its weights (Baby Care's babies: the Records page), in Medical
    // (loaded again once one's added in Medical: weightsVersion)
    const [weightsVersion, setWeightsVersion] = useState(0);
    const weights = useWeights(monkey.id, isStaff, weightsVersion);
    // Its conditions (Monitoring), in Medical
    // (loaded again once one's added in Medical: conditionsVersion)
    const [conditionsVersion, setConditionsVersion] = useState(0);
    const conditions = useConditions(monkey.id, isStaff, conditionsVersion);
    // Medical's Injuries and Conditions, for admins: each in its own table
    const conditionsChanged = () => setConditionsVersion((v) => v + 1);
    const keptElsewhere = {
        ...(injuries.available && {
            injury: { add: injuries.add, update: injuries.update, remove: injuries.remove },
        }),
        condition: {
            add: (values) => addCondition(monkey.id, values).then(conditionsChanged),
            update: (id, values) =>
                saveCondition(id, values).then(conditionsChanged, (error) => {
                    // (deleted by someone else: the list loads again without it)
                    if (error.gone) conditionsChanged();
                    throw error;
                }),
            remove: (id) => deleteCondition(id).then(conditionsChanged),
        },
        // (a Weight: the weights table; one a day, changed in Records → Meds &
        // Sickbay → Weights)
        weight: {
            add: async (values) => {
                const that = weights.find((w) => w.date === values.date);
                if (that) throw new Error(`They already have a weight that day (${weightText(that.value)}). To change it, use Records → Meds & Sickbay → Weights.`);
                await addWeight(monkey.id, { date: values.date, grams: values.grams, notes: values.description ?? "" });
                setWeightsVersion((v) => v + 1);
            },
        },
    };
    // Monitoring (staff; monkeys in monitoring sessions): last seen (and
    // missing), Priority Check and Notes for Monitoring (again once saved)
    const monitored = isStaff && !isNewArrival(monkey) && !isArchived(monkey);
    const missing = useMissing(monkey, monitored);
    const monitoring = useMonitoring(monkey.id, monitored, monkey);
    const archived = isArchived(monkey);
    // (admins add them, an archived monkey's too: e.g. what's found out
    // afterwards)
    const records = useRecords(monkey.id, staff, recordsVersion);
    // Medical's Vet Visits and Vasectomies (boys), for admins: kept in
    // Meds & Sickbay's tables, which add the record (so they load again)
    // (a vasectomy just added: Vasectomised? Yes here at once)
    const [vasectomyAdded, setVasectomyAdded] = useState(false);
    const vetValues = (v) => ({ monkeyId: monkey.id, date: v.date, details: v.description ?? "" });
    const vetElsewhere = {
        vet_visit: {
            add: (v) =>
                saveVetVisit(null, { ...vetValues(v), practice: v.vet, practiceOther: v.vetOther, reason: v.vetReason, addVasectomy: v.addVasectomy }).then(() => {
                    if (v.vetReason === "vasectomy" && v.addVasectomy !== false) setVasectomyAdded(true);
                    records.reload();
                }),
            update: (id, v) =>
                saveVetVisit(id, { ...vetValues(v), practice: v.vet, practiceOther: v.vetOther, reason: v.vetReason }).then(records.reload),
            remove: (id) => deleteVetVisit(id).then(records.reload),
            find: loadVetVisitByRecord,
        },
        ...(monkey.sex === "male" && {
            vasectomy: {
                add: (v) =>
                    saveVasectomy(null, { ...vetValues(v), vet: v.vet, vetOther: v.vetOther }).then(() => {
                        setVasectomyAdded(true);
                        records.reload();
                    }),
                update: (id, v) => saveVasectomy(id, { ...vetValues(v), vet: v.vet, vetOther: v.vetOther }).then(records.reload),
                remove: (id) => deleteVasectomy(id).then(records.reload),
                find: loadVasectomyByRecord,
            },
        }),
    };
    // The Records tab showing
    const [tab, setTab] = useState("rehabilitation");
    // Status Update's form open (archived monkeys, admins)
    const [statusOpen, setStatusOpen] = useState(false);
    // Which folding parts are open: both to start with
    const [open, setOpen] = useState({ arrival: true, medicalInfo: true, monitoring: true, records: true });
    const foldProps = (key) => ({
        open: open[key],
        onToggle: () => setOpen((o) => ({ ...o, [key]: !o[key] })),
    });

    // How many records each tab has (its own, and the ones kept elsewhere:
    // its arrival, injuries, weights), once they've loaded
    const countFor = (section) =>
        records.entries.filter((e) => e.section === section).length + otherRows(section, { injuries, monkey, weights, conditions }).length;
    const counts = {
        ...(records.available && { rehabilitation: countFor("rehabilitation"), medical: countFor("medical") }),
        ...(integration.available && { integration: integration.entries.length }),
    };

    // Medical Info: its medical facts (boys: Vasectomised?, once the
    // database has it: vet-visits.sql; staff: the last completed deworming,
    // the next, and the last weight); the part shows once there's one
    const showNext = isStaff && !archived && Boolean(monkeys?.length && enclosures?.length);
    const nextDewormed = useNextDeworming(monkey, monkeys, enclosures, showNext);
    const lastDewormed = lastDeworming(records.entries);
    const lastWeight = weights.at(-1) ?? null;
    const weightRow = {
        icon: IconScale,
        label: "Last Weight",
        value: lastWeight ? (
            <>
                {weightText(lastWeight.value)} <span className="MonkeyPage-monitoringDate">· {dayText(lastWeight.date)}</span>
            </>
        ) : (
            "None on record"
        ),
    };
    const medicalRows = inPairs([
        ...(monkey.vasectomised !== undefined && monkey.sex === "male"
            ? [{ icon: IconGenderMale, label: "Vasectomised?", value: monkey.vasectomised || vasectomyAdded ? "Yes" : "No" }]
            : []),
        ...(isStaff && records.available
            ? [
                  {
                      icon: IconPill,
                      label: "Last Deworming",
                      value: lastDewormed ? (
                          <>
                              {lastDewormed.dewormer} <span className="MonkeyPage-monitoringDate">· {dayText(lastDewormed.date)}</span>
                          </>
                      ) : (
                          noDeworming(records.entries)
                      ),
                  },
              ]
            : []),
        ...(showNext ? [{ icon: IconCalendarDue, label: "Next Deworming", value: <NextDeworming found={nextDewormed} /> }] : []),
        ...(isStaff ? [weightRow] : []),
    ]);

    // In the page's order (Profile: the top of the page); Records: one
    // button for all its tabs
    const jumps = [
        { key: "profile", label: "Profile", icon: IconUserCircle },
        { key: "arrival", label: "Arrival Info", icon: IconPlaneArrival },
        ...(medicalRows.length > 0 ? [{ key: "medicalInfo", label: "Medical Info", icon: IconReportMedical }] : []),
        ...(monitored ? [{ key: "monitoring", label: "Monitoring", icon: IconBinoculars }] : []),
        ...(isStaff ? [{ key: "records", label: "Records", icon: IconClipboardList }] : []),
    ];
    // Scroll down to a part, opening it first if it's folded away
    function jump(key) {
        if (key in open) setOpen((o) => ({ ...o, [key]: true }));
        requestAnimationFrame(() => {
            const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
            if (key === "profile") window.scrollTo?.({ top: 0, behavior });
            else document.getElementById(jumpId(key))?.scrollIntoView?.({ behavior, block: "start" });
        });
    }
    // Where it lives: its enclosure ("Goliath"), where in it ("Goliath
    // Troop" or "Goliath A"), and where it is now; then the rest (phones:
    // two side by side)
    // (the Bandits: none. The built-in copy has no enclosures: its troop's)
    const enclosureName = "enclosure" in monkey ? monkey.enclosure : homeName(monkey);
    const profileRows = inPairs([
        { icon: BenchTreeIcon, label: "Enclosure", value: enclosureName ? <PlaceName name={enclosureName} /> : "None" },
        { icon: IconHome, label: "Home Location", value: homeText(monkey) },
        // Where it is now: Sickbay or the introcage it's staying in (Quick
        // Actions), else home
        {
            icon: IconMapPin,
            label: "Current Location",
            value: monkey.inSickbay ? "Sickbay" : staying(monkey) ? <PlaceName name={staying(monkey)} /> : homeText(monkey),
        },
        { icon: IconCalendarEvent, label: "Age", value: ageWords(monkey) },
        // (Birth Date and Birth Year next to each other: side by side on
        // phones. Once the database has birth dates: "14th Feb 2024", with a
        // grey "(approx.)" before it for a guess, "(app.)" after it on phones)
        {
            icon: IconCalendar,
            label: "Birth Date",
            value: monkey.birthDate ? (
                <>
                    {/* (computers: "(approx.)" before the date, so the
                        dates line up on the right; phones: "(app.)" after
                        it, so it fits) */}
                    {monkey.birthDateApprox && <span className="MonkeyPage-approx MonkeyPage-approxLong">(approx.) </span>}
                    {dayText(monkey.birthDate)}
                    {monkey.birthDateApprox && (
                        <span className="MonkeyPage-approx MonkeyPage-approxShort" aria-hidden="true">
                            {" "}
                            (app.)
                        </span>
                    )}
                </>
            ) : null,
        },
        { icon: IconCalendar, label: "Birth Year", value: monkey.year || null },
        { icon: IconGenderBigender, label: "Sex", value: SEX_WORDS[monkey.sex] ?? null },
        // (once the database has species: species.sql)
        { icon: IconDna2, label: "Species", value: SPECIES[monkey.species] ?? null },
        // (once the database has a status: Sanctuary or Released, so far)
        { icon: IconFlag, label: "Status", value: STATUS_WORDS[monkey.status] ?? null },
        {
            icon: IconCpu,
            label: "Microchip",
            value: monkey.chip === null ? null : monkey.chip ? String(monkey.chip) : "No Chip",
            wide: true,
        },
    ]);
    // Arrival: its date and reason (new arrivals, once the database has
    // them: arrival-details.sql); Area of Origin not recorded yet. (Where
    // they were first taken, arrival-place.sql, is kept but not shown here:
    // the Timeline and Statistics use it)
    // (born here: arrived on their birth date; the rest Not Applicable)
    const bornHere = isBornHere(monkey.arrivalReason);
    const notApplicable = <span className="Enclosures-unset">{NOT_APPLICABLE}</span>;
    const arrivedOn = monkey.arrivalDate || (bornHere ? monkey.birthDate : null);
    const detailRows = inPairs([
        { icon: IconCalendar, label: "Arrival Date", value: arrivedOn ? dayText(arrivedOn) : null },
        { icon: IconPlaneArrival, label: "Arrival Reason", value: ARRIVAL_REASONS[monkey.arrivalReason] ?? null },
        // (once the database has it: arrival-condition.sql)
        ...(monkey.arrivalCondition !== undefined
            ? [
                  {
                      icon: IconHeartbeat,
                      label: "Condition Received",
                      value: bornHere ? notApplicable : (ARRIVAL_CONDITIONS[monkey.arrivalCondition] ?? null),
                  },
              ]
            : []),
        { icon: IconWorldPin, label: "Area of Origin", value: bornHere ? notApplicable : null },
        // (once the database has it: the whole width, after the rest)
        ...(namedBy.available ? [{ icon: IconSignature, label: "Named By", value: namedBy.info || null, wide: true }] : []),
    ]);

    // Monitoring's rows, one each, the whole width
    const latestCondition = conditions[0] ?? null;
    const { conditionCheck, notes: monitoringNotes } = monitoring.value;
    const monitoringRows = [
        {
            icon: IconEye,
            label: "Last Seen",
            value: (
                <LastSeen
                    monkey={monkey}
                    // (Mute Alerts: never shown as missing)
                    record={
                        missing.record && monitoring.value.alertsMuted ? { ...missing.record, missed: 0 } : missing.record
                    }
                    muted={monitoring.value.alertsMuted}
                    canMark={Boolean(staff?.canAdd) && !staff?.readOnly}
                    onMarked={missing.reload}
                />
            ),
        },
        {
            icon: IconFirstAidKit,
            label: "Current Injuries",
            value: injuries.current.length ? (
                <ul className="MonkeyPage-monitoringList">
                    {injuries.current.map((injury) => {
                        const latest = [...(injury.updates ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0];
                        return (
                            <li key={injury.id}>
                                {injury.description} <span className="MonkeyPage-monitoringDate">· {dayText(injury.date)}</span>
                                {latest && (
                                    <span className="MonkeyPage-monitoringLatest">
                                        Latest Update: {latest.details} · {dayText(latest.date)}
                                    </span>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                "None"
            ),
        },
        {
            icon: IconHeartbeat,
            label: "Latest Condition",
            value: latestCondition ? (
                <>
                    {latestCondition.description}{" "}
                    <span className="MonkeyPage-monitoringDate">· {dayText(latestCondition.date)}</span>
                </>
            ) : null,
        },
        { icon: IconAlertTriangle, label: "Priority Check", value: monitoring.loaded ? (conditionCheck ? "Yes" : "No") : null },
        {
            icon: IconNotes,
            label: "Notes for Monitoring",
            value: monitoringNotes ? <span className="MonkeyPage-monitoringNotes">{monitoringNotes}</span> : null,
        },
    ];

    return (
        <div className="Enclosures MonkeyPage" inert={inert}>
            <article className="Enclosures-record">
                <div className="Enclosures-topRow">
                    <BackLink href={back?.href ?? "#"} label={back?.label ?? "Monkeys"} onClick={back?.onClick} />
                </div>
                <div className="Enclosures-heading">
                    <div className="Enclosures-titleRow">
                        <h1 className="Enclosures-recordTitle">{monkey.name}</h1>
                        {/* View Card (its pop-up), and Edit (editors), as icons */}
                        <div className="MonkeyPage-actions">
                            {/* (its label always shows: it's new, so people can see what it is) */}
                            {isStaff && timelineHref && (
                                <a href={timelineHref} className="Modal-edit is-soft Enclosures-edit MonkeyPage-timeline">
                                    <IconTimelineEvent size={18} aria-hidden="true" />
                                    <span>Timeline</span>
                                </a>
                            )}
                            {onOpenCard && (
                                <button type="button" className="Modal-edit is-soft is-icon Enclosures-edit" onClick={() => onOpenCard(monkey)} title="View Card">
                                    <IconId size={18} aria-hidden="true" />
                                    <span className="Modal-editLabel">View Card</span>
                                </button>
                            )}
                            {onEdit && (
                                <button type="button" className="Modal-edit is-blue is-icon Enclosures-edit" onClick={() => onEdit(monkey)} title="Edit">
                                    <IconPencil size={18} aria-hidden="true" />
                                    <span className="Modal-editLabel">Edit</span>
                                </button>
                            )}
                            {onStatusUpdate && statusChoices.length > 0 && (
                                <button
                                    type="button"
                                    className="Modal-edit is-soft is-icon Enclosures-edit"
                                    onClick={() => setStatusOpen((o) => !o)}
                                    aria-expanded={statusOpen}
                                    title="Status Update"
                                >
                                    <IconFlag size={18} aria-hidden="true" />
                                    <span className="Modal-editLabel">Status Update</span>
                                </button>
                            )}
                        </div>
                    </div>
                    {archived && <StatusBanner monkey={monkey} />}
                    {statusOpen && (
                        <div className="MonkeyPage-statusPanel">
                            <StatusUpdate
                                name={monkey.name}
                                choices={statusChoices}
                                home={monkey.introcage ? fullName(monkey.introcage) : monkey.troop ? `${fullName(monkey.troop)} Troop` : null}
                                lastSeen={missing.record?.lastSeen ?? null}
                                onSave={async (values) => {
                                    await onStatusUpdate(monkey, values);
                                    setStatusOpen(false);
                                }}
                                onCancel={() => setStatusOpen(false)}
                            />
                        </div>
                    )}
                </div>

                <SectionNav jumps={jumps} onJump={jump} refresh={tab} />

                {/* Profile: the photos beside the main facts (phones: the
                    photos first), then the bio and description */}
                <section className="Enclosures-info MonkeyPage-profile" id={jumpId("profile")}>
                    <h2>Profile</h2>
                    <div className="MonkeyPage-profileTop">
                        <div className="MonkeyPage-photos">
                            <PhotoSlides photos={monkey.img} name={monkey.name} />
                        </div>
                        <dl className="Enclosures-details MonkeyPage-facts">
                            {profileRows.map((row) => (
                                <DetailRow key={row.label} {...row} />
                            ))}
                        </dl>
                    </div>
                    <div className="Enclosures-about">
                        <h3 className="Enclosures-subhead">Bio</h3>
                        <p className={monkey.bio ? "MonkeyPage-text" : "Enclosures-none"}>{monkey.bio || "No bio yet."}</p>
                    </div>
                    <div className="Enclosures-about">
                        <h3 className="Enclosures-subhead">Description</h3>
                        <p className={monkey.desc ? "MonkeyPage-text" : "Enclosures-none"}>
                            {monkey.desc || "No description yet."}
                        </p>
                    </div>
                </section>

                {/* Arrival Info: (staff) the Arrival Info written about it
                    on the left, and the details on the right (phones: the
                    Arrival Info first) */}
                <Fold title="Arrival Info" jumpId={jumpId("arrival")} {...foldProps("arrival")}>
                    <div className={`MonkeyPage-arrival${arrival.available ? " has-text" : ""}`}>
                        {arrival.available && (
                            <div className="MonkeyPage-arrivalText">
                                <h3 className="Enclosures-subhead">Arrival Info</h3>
                                <p className={arrival.info ? "MonkeyPage-text" : "Enclosures-none"}>
                                    {arrival.info || (bornHere ? "No birth info yet." : "No arrival info yet.")}
                                </p>
                            </div>
                        )}
                        <dl className="Enclosures-details MonkeyPage-rows">
                            {detailRows.map((row) => (
                                <DetailRow key={row.label} {...row} />
                            ))}
                        </dl>
                    </div>
                </Fold>

                {/* Medical Info: its medical facts (once there's one) */}
                {medicalRows.length > 0 && (
                    <Fold title="Medical Info" jumpId={jumpId("medicalInfo")} {...foldProps("medicalInfo")}>
                        <dl className="Enclosures-details MonkeyPage-rows">
                            {medicalRows.map((row) => (
                                <DetailRow key={row.label} {...row} />
                            ))}
                        </dl>
                    </Fold>
                )}

                {/* Monitoring (staff; monkeys in monitoring sessions) */}
                {monitored && (
                    <Fold title="Monitoring" jumpId={jumpId("monitoring")} {...foldProps("monitoring")}>
                        <dl className="MonkeyPage-monitoring">
                            {monitoringRows.map(({ icon: Icon, label, value }) => (
                                <div key={label} className="MonkeyPage-monitoringRow">
                                    <dt>
                                        <Icon size={16} aria-hidden="true" />
                                        {label}
                                    </dt>
                                    <dd>{value ?? <span className="Enclosures-unset">Not recorded</span>}</dd>
                                </div>
                            ))}
                        </dl>
                    </Fold>
                )}

                {/* Records (staff): Rehabilitation and Medical, a tab each */}
                {isStaff && (
                    <Fold title="Records" jumpId={jumpId("records")} {...foldProps("records")}>
                        <Tabs tab={tab} onTab={setTab} counts={counts} />
                        <div
                            className="MonkeyPage-tabPanel"
                            id="MonkeyPage-tabPanel"
                            role="tabpanel"
                            aria-labelledby={`MonkeyPage-tab-${tab}`}
                        >
                            {tab === "integration" ? (
                                <IntegrationRecords integration={integration} />
                            ) : (
                                <RecordList
                                    key={tab}
                                    section={tab}
                                    records={records}
                                    others={otherRows(tab, { injuries, monkey, weights, conditions })}
                                    places={places}
                                    // (admins: Injuries and Conditions too,
                                    // added and changed where the pop-up's and
                                    // Monitoring's are)
                                    elsewhere={records.canAdd && tab === "medical" ? { ...keptElsewhere, ...vetElsewhere } : {}}
                                    // (a Microchip record: the number's on the monkey now)
                                    onChipAdded={() => loadChip(monkey.id).then((chip) => onChipChanged?.(monkey, chip)).catch(() => {})}
                                />
                            )}
                        </div>
                    </Fold>
                )}
            </article>
        </div>
    );
}

export default MonkeyPage;
