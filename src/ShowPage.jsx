import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    IconArrowBarToUp,
    IconAdjustmentsHorizontal,
    IconChevronDown,
    IconFilterOff,
    IconLayoutGrid,
    IconList,
    IconSearchOff,
    IconX,
} from "@tabler/icons-react";
import { BUILT_IN_DATA, bringInWild, loadCurrentInjuries, loadMonitoringFor, releaseWild, saveRelease, saveStatus, saveWhereabouts, troopHome } from "./monkeyData";
import { ARCHIVE_ROUTE, archivePageHash, archivedIdFromRoute, isArchived, isBandit, isWild } from "./monkeyStatus";
import { OpenMonkeyContext } from "./openMonkey";
import { monitoringNotes } from "./monitoringNotes";
import MonkeyCard from "./MonkeyCard";
import MonkeyRow, { MonkeyListHeader } from "./MonkeyRow";
import { preparePhotosForPdf } from "./pdfPhotos";
import Modal from "./Modal";
import MonkeyForm from "./MonkeyForm";
import QuickPhotos from "./QuickPhotos";
import { useAuth } from "./auth";
import Nav from "./Nav";
import { isMonkeyHash, isMonkeyPageRoute, isTimelineRoute, monkeyFromHash, monkeyFromPageRoute, monkeyHash, monkeyPageHash, monkeyTimelineHash } from "./monkeyLink";
import { fullName, homeName, inIntrocage, placeName, staying } from "./places";
import {
    enclosureFromRoute,
    introcageMonkeys,
    isInside,
    isNewArrival,
    showsInjuredRescue,
    showsNewArrival,
    inBabyCare,
    isEnclosuresRoute,
    placeHash,
    residents,
    stayChoices,
    troopMonkeys,
} from "./enclosures";
import EnclosuresPage from "./EnclosuresPage";
import MonkeyPage from "./MonkeyPage";
import { movementPlaces } from "./MonkeyRecords";
import Game from "./Game";
import UpdatesPage from "./UpdatesPage";
// (only loaded when it's opened: the rest of the app stays as quick)
const StatisticsPage = lazy(() => import("./StatisticsPage"));
const MonkeyTimeline = lazy(() => import("./MonkeyTimeline"));
const AdminPage = lazy(() => import("./AdminPage"));
const ArchivedProfile = lazy(() => import("./ArchivedProfile"));
const RecordsPage = lazy(() => import("./RecordsPage"));
const StaffDashboard = lazy(() => import("./StaffDashboard"));
import { isRecordsRoute } from "./babyRecords";
import MonkeysNavIcon from "./MonkeysNavIcon";
import { BABIES_BOOK, bookMonkeys, bookSections, bookTitle } from "./profileBook";
import { amSummary, summaryDate, troopFeeding } from "./feeding";
import { monitoredTroops, monitoringGroups } from "./monitoring";
import { SIGN_PARTS, signChoices, signFor, signPages } from "./introcageSigns";
import { ageOf } from "./ages";
import FilterPanel, { AGE_GROUPS, SEXES } from "./FilterPanel";
import { QUICK_FILTERS, inQuickFilters, inSection, quickSections } from "./sections";
import { downloadBlob } from "./canvasHelpers";
import OfflineModal from "./OfflineModal";
import SortMenu from "./SortMenu";
import useFavourites from "./favourites";
import LatestNewsPage from "./LatestNewsPage";
import ErrorBoundary from "./ErrorBoundary";
import "./ShowPage.css";

// Monkeys added at a time as the page scrolls (continuous scroll)
const MONKEYS_PER_PAGE = 100;

const byName = (a, b) => a.name.localeCompare(b.name);

// Ties (same troop, year or sex) fall back to alphabetical by name
const SEX_ORDER = { female: 0, male: 1 };
const compareBy = {
    name: byName,
    troop: (a, b) => placeName(a).localeCompare(placeName(b)) || byName(a, b),
    // Age: youngest first (the latest birth year)
    age: (a, b) => b.year - a.year || byName(a, b),
    sex: (a, b) => SEX_ORDER[a.sex] - SEX_ORDER[b.sex] || byName(a, b),
};

// Age categories (AGE_GROUPS, ages.js, the same as Statistics): ages use
// their birth date (else birth year); no age known is in none of them
const AGE_TESTS = Object.fromEntries(AGE_GROUPS.map((g) => [g.id, (age) => age !== null && g.test(age)]));
// In any of the chosen categories ([] = every monkey)
function inAgeGroups(monkey, groups) {
    if (groups.length === 0) return true;
    const age = ageOf(monkey);
    return groups.some((g) => AGE_TESTS[g](age));
}

const NO_FILTERS = {
    location: "all", // "troop" or "introcage": only those
    quick: [], // Quick Filter ids picked ([] = everyone)
    troop: "All Troops",
    year: "All Years",
    age: [], // age categories picked ([] = all)
    sex: "all",
};

// The list on screen is worked out from the search, filters and sort
// every time, so they always agree with each other.
function getVisibleMonkeys(monkeys, { searchValue, filters, sort, favourites }) {
    const { location, quick, troop: troopFilter, year: yearFilter, age, sex } = filters;
    const query = searchValue.trim().toLowerCase();
    const isChipSearch = /^\d+$/.test(query);

    const results = monkeys.filter((monkey) => {
        const matchesLocation = location === "all" || (location === "introcage") === inIntrocage(monkey);
        const matchesTroop =
            troopFilter === "All Troops" ||
            // Introcage monkeys aren't in the troop: the ones in the
            // introcages at that troop's enclosure (unless Introcage is off,
            // see matchesLocation)
            (inIntrocage(monkey)
                ? homeName(monkey).toLowerCase() === troopFilter.toLowerCase()
                : (monkey.troop ?? "").toLowerCase().includes(troopFilter.toLowerCase()));
        const matchesYear =
            yearFilter === "All Years" ||
            // Number() on both sides in case a year is entered as text
            Number(monkey.year) === Number(yearFilter);
        const matchesSearch =
            query === "" ||
            (isChipSearch
                ? String(monkey.chip ?? "").includes(query)
                : monkey.name.toLowerCase().includes(query));
        const matchesSex = sex === "all" || monkey.sex === sex;
        return (
            matchesLocation &&
            matchesTroop &&
            // (a monkey in Sickbay for now is also under Sickbay: it is
            // one monkey in the list whichever are chosen, shown and counted once)
            inQuickFilters(monkey, quick, undefined, favourites) &&
            matchesYear &&
            matchesSearch &&
            matchesSex &&
            inAgeGroups(monkey, age)
        );
    });

    // filter() returns a new array, so sorting it leaves the original data alone
    const compare = compareBy[sort.key];
    return results.sort((a, b) => {
        // Unknown birth years (or sexes) go last, whichever direction
        if (sort.key === "age" && !a.year !== !b.year) {
            return a.year ? -1 : 1;
        }
        const knownSex = (m) => m.sex in SEX_ORDER;
        if (sort.key === "sex" && knownSex(a) !== knownSex(b)) {
            return knownSex(a) ? -1 : 1;
        }
        return sort.ascending ? compare(a, b) : compare(b, a);
    });
}

// e.g. profile_book_Goliath_2026-09-30.pdf
// e.g. "profile_book_Goliath_2026-10-01.pdf", "profile_book_Orphans_Babies_…"
function pdfFilename(book) {
    const date = new Date().toISOString().slice(0, 10);
    return `profile_book_${book.replace(/[^a-z0-9]+/gi, "_")}_${date}.pdf`;
}

// monkeys / troops: the data to show (from the database, via App).
// Defaults to the built-in copy, e.g. in tests.
// editable: the data is live from the database, so editors may change it.
// onMonkeySaved / onMonkeyDeleted: tell App about a change, to update the list.
const VIEW_KEY = "vervetdb-view";

// route: "enclosures" or "enclosure/<id>" shows the Enclosures pages under
// the same top bar, in place of the monkey list (see EnclosuresPage)
function ShowPage({
    monkeys = BUILT_IN_DATA.monkeys,
    troops = BUILT_IN_DATA.troops,
    troopIds = BUILT_IN_DATA.troopIds,
    enclosures = BUILT_IN_DATA.enclosures,
    // places for maintenance only: the office, sheds, cabins… (buildings.sql)
    buildings = [],
    sections = BUILT_IN_DATA.sections,
    route = "",
    enclosuresLive = false,
    onEnclosureSaved = () => {},
    editable = false,
    fieldWork = false,
    onMonkeySaved = () => {},
    onMonkeyDeleted = () => {},
    // App's notes (offline, couldn't reach the database, Needs Attention):
    // under the top bar, beside the side rail, so they never push the bar down
    notices = null,
}) {
    const { user, role, ready, isEditor, isAdmin, canLogMaintenance, passwordSetup } = useAuth();
    // The ★ monkeys (favourites.js)
    const { favourites, toggle: toggleFavourite } = useFavourites();
    const canEdit = editable && isEditor;
    // Adding a monkey is for admins only (the database enforces it too)
    const canAdd = canEdit && isAdmin;
    // On the Enclosures pages (only once the database has enclosures)
    const enclosureEditing = {
        canEdit: canEdit && enclosuresLive,
        // the maintenance log: any role, maintenance accounts too (their own
        // entries to change or delete; admins: anyone's)
        canLog: editable && canLogMaintenance && enclosuresLive,
        canSeeMaintenance: Boolean(role),
        userId: user?.id ?? null,
        isAdmin,
        // enclosure details: admins only, for now
        canEditDetails: canEdit && enclosuresLive && isAdmin,
        canDelete: canEdit && enclosuresLive && isAdmin,
        live: enclosuresLive && editable,
        onSaved: onEnclosureSaved,
    };
    const [searchValue, setSearchValue] = useState("");
    // Filters: { location, quick, troop, year, age, sex } (see FilterPanel)
    const [filters, setFilters] = useState(NO_FILTERS);
    const troopFilter = filters.troop;
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filtersButtonRef = useRef(null);
    const [sort, setSort] = useState({ key: "name", ascending: true });
    // Photo cards ("grid") or a table-style list ("list"), remembered on
    // this device
    const [view, setView] = useState(() => {
        try {
            return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
        } catch {
            return "grid";
        }
    });
    function chooseView(next) {
        setView(next);
        try {
            localStorage.setItem(VIEW_KEY, next);
        } catch {
            // Not remembered this time
        }
    }
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedMonkey, setSelectedMonkey] = useState(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    // Monkeys opened lately (their ids, newest first), for Add Photos'
    // suggestions: each monkey opened goes to the front
    const recentIds = useRef([]);
    useEffect(() => {
        const id = isModalOpen ? selectedMonkey?.id : null;
        if (id == null) return;
        recentIds.current = [id, ...recentIds.current.filter((x) => x !== id)].slice(0, 10);
    }, [isModalOpen, selectedMonkey]);
    // Staff (any role, with the database live) see Injuries and a monkey's
    // page's Records; editors and admins add them (Quick Actions: Sickbay,
    // Introcage, Released, New Injury, Healed?; Integration Reports) and
    // change their own (admins: anyone's)
    // (limited accounts: see it all, change nothing, not even their own)
    // No signal: they still see what's saved on this phone, changing nothing
    // (canAdd), except Monitoring (canEnterOffline)
    const staff =
        role && (editable || fieldWork)
            ? {
                  canSee: true,
                  canAdd: canEdit,
                  canEnterOffline: isEditor && fieldWork,
                  offline: !editable,
                  userId: user?.id,
                  isAdmin: isAdmin && editable,
                  readOnly: role === "limited" || !editable,
              }
            : null;
    const [isPDFModalOpen, setIsPDFModalOpen] = useState(false);
    const [isAccountOpen, setIsAccountOpen] = useState(false);
    const [isAboutOpen, setIsAboutOpen] = useState(false);
    const [isOfflineOpen, setIsOfflineOpen] = useState(false);
    // Arrived from a password email link: open the account pop-up by itself
    useEffect(() => {
        if (passwordSetup) setIsAccountOpen(true);
    }, [passwordSetup]);
    // The edit / add form: null when closed, else { monkey } (null = adding)
    const [editing, setEditing] = useState(null);
    // Goes up with each new chip, so an open Full Profile lists its new record
    const [chipRecords, setChipRecords] = useState(0);
    // Goes up with each change to an archived monkey (its Edit, admins), so
    // the Monkey Archive reloads it. (Archived monkeys aren't in the app's
    // list, so a save never goes there)
    const [archiveVersion, setArchiveVersion] = useState(0);
    const editingArchived = isArchived(editing?.monkey);
    // Add Photos (staff): null when closed, else { files, current, place }
    // (see QuickPhotos). The photo picker is here, always on the page, so
    // the chosen photos arrive even after the menu that opened it has gone.
    const [quickPhotos, setQuickPhotos] = useState(null);
    const photoPickerRef = useRef(null);
    const photoContext = useRef(null);
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const [pdfProgress, setPdfProgress] = useState(null); // { done, total }
    const [pdfError, setPdfError] = useState(null);
    // The finished book, waiting for Save PDF: { blob, filename }
    const [pdfReady, setPdfReady] = useState(null);
    // Which Profile Book to make: a troop, or BABIES_BOOK
    const troopNames = troops.filter((t) => t !== "All Troops");
    // A Movement record's From and To (the Full Profile's Records)
    // Every place maintenance can be logged on (the Interactive Map, Records
    // → Maintenance): the enclosures and the buildings
    const maintenanceSpots = useMemo(() => [...enclosures, ...buildings], [enclosures, buildings]);
    const recordPlaces = useMemo(
        () => movementPlaces(troops.filter((t) => t !== "All Troops"), enclosures, troopHome),
        [troops, enclosures]
    );
    const [pdfBook, setPdfBook] = useState(troopNames[0] ?? BABIES_BOOK);
    // The book's monkeys, in sections, in book order
    const pdfSections = useMemo(
        () => bookSections(bookMonkeys(monkeys, pdfBook)),
        [monkeys, pdfBook]
    );
    const pdfMonkeyCount = pdfSections.reduce((n, s) => n + s.monkeys.length, 0);
    // Which PDF: null (not chosen yet), "profileBook", or "amPlates" (the
    // AM Plates List). Chosen afresh each time the pop-up opens.
    const [pdfReport, setPdfReport] = useState(null);
    // The AM Plates List's groups, and its Mainfeed plates
    const amGroups = useMemo(() => amSummary(monkeys, enclosures), [monkeys, enclosures]);
    const pdfPlateCount = amGroups.reduce((n, g) => n + g.plates, 0);
    // (one row per introcage with Mainfeed plates)
    const pdfPlateIntrocages = amGroups.reduce((n, g) => n + g.rows.length + g.babyRows.length, 0);
    const pdfPlateMonkeys = amGroups.reduce((n, g) => n + g.monkeys, 0);
    // The troops that are monitored (not the Bandits), and the Troop
    // Monitoring Sheet's monkeys (the troop chosen for a book)
    const monitorTroops = useMemo(
        () => monitoredTroops(troops.filter((t) => t !== "All Troops"), enclosures, troopHome),
        [troops, enclosures]
    );
    const monitoring = useMemo(() => monitoringGroups(monkeys, pdfBook, new Date(), troopHome(pdfBook) ?? pdfBook), [monkeys, pdfBook]);
    const pdfMonitoringCount = monitoring.reduce((n, g) => n + g.monkeys.length, 0);
    // Troop Monitoring: the Sheet and / or the Monitoring Notes (staff only:
    // its details are staff only, from the live database)
    const pdfCanNotes = Boolean(role && editable);
    const [pdfMonitoringParts, setPdfMonitoringParts] = useState({ sheet: true, notes: true });
    // Introcage Signs: the introcages to choose from, the ones chosen (kept
    // while the app's open, so closing the pop-up doesn't lose the list),
    // and the pages they make
    const pdfSignChoices = useMemo(() => signChoices(enclosures, sections, monkeys), [enclosures, sections, monkeys]);
    const [pdfSignList, setPdfSignList] = useState([]);
    // (what's on them: the monkeys, the additional information)
    const [pdfSignParts, setPdfSignParts] = useState(SIGN_PARTS);
    const pdfSignPages = useMemo(() => {
        const signs = pdfSignList
            .map((id) => enclosures.find((e) => e.id === id))
            .filter(Boolean)
            .map((introcage) => signFor(introcage, monkeys, enclosures, new Date(), pdfSignParts));
        return signPages(signs);
    }, [pdfSignList, enclosures, monkeys, pdfSignParts]);
    // Changing the list: the finished PDF (if any) no longer applies
    function changeSignList(change) {
        setPdfSignList(change);
        setPdfReady(null);
    }

    // Only recalculated when the data, search, a filter or the sort changes
    const visibleMonkeys = useMemo(
        () =>
            getVisibleMonkeys(monkeys, { searchValue, filters, sort, favourites }),
        [monkeys, searchValue, filters, sort, favourites]
    );

    // The pop-up steps through the monkey list, or (opened from an
    // enclosure's page) that group of monkeys
    const onEnclosures = isEnclosuresRoute(route);
    // The game (#game): under the same top bar, without the search box
    const onGame = route === "game";
    // The Updates page (#updates): every version, from About
    const onUpdates = route === "updates";
    // The Statistics page (#statistics)
    const onStats = route === "statistics";
    // Latest News (#news): arrivals, releases, moves…
    const onNews = route === "news";
    // My Dashboard (#dashboard): staff only (any role)
    const onDashboard = route === "dashboard";
    const dashboardLocked = onDashboard && !role;
    useEffect(() => {
        if (dashboardLocked && ready) window.location.replace("#");
    }, [dashboardLocked, ready]);
    // The Admin Dashboard (#admin, and its parts: #admin/staff,
    // #admin/archive…): admins only; anyone else is sent home (once we know
    // who's signed in)
    const onAdmin = route === "admin" || route.startsWith("admin/");
    const adminLocked = onAdmin && !isAdmin;
    useEffect(() => {
        if (adminLocked && ready) window.location.replace("#");
    }, [adminLocked, ready]);
    // The Records page (#records…): staff only (any role); entering them:
    // editors and admins
    const onRecords = isRecordsRoute(route);
    const recordsLocked = onRecords && !role;
    useEffect(() => {
        if (recordsLocked && ready) window.location.replace("#");
    }, [recordsLocked, ready]);
    // A monkey's full page (#monkeys/<name>-<enclosure>)
    const onMonkeyPage = isMonkeyPageRoute(route);
    const pageMonkey = onMonkeyPage ? monkeyFromPageRoute(route, monkeys) : null;
    // The full profile is for staff only (any role): anyone else following
    // a link to one gets the monkey's pop-up instead (once we know who's
    // signed in)
    const pageLocked = onMonkeyPage && !role;
    useEffect(() => {
        if (!pageLocked || !ready) return;
        window.location.replace(pageMonkey ? monkeyHash(pageMonkey) : "#");
    }, [pageLocked, ready, pageMonkey]);
    // An archived monkey's Full Profile, looking only (#archived/<name>-<id>):
    // staff only (any role); admins go to their page in the Monkey Archive
    const archivedId = archivedIdFromRoute(route);
    const onArchived = archivedId !== null;
    const archivedLocked = onArchived && (!role || isAdmin);
    useEffect(() => {
        if (!archivedLocked || !ready) return;
        window.location.replace(isAdmin ? `#${ARCHIVE_ROUTE}/${route.slice("archived/".length)}` : "#");
    }, [archivedLocked, ready, isAdmin, route]);
    // Another page than the monkey list (going home goes back to it)
    const offList =
        onEnclosures || onGame || onUpdates || onMonkeyPage || onStats || onNews || onAdmin || onRecords || onDashboard || onArchived;
    // The game starts at the top
    useEffect(() => {
        if (onGame || onUpdates || onStats || onNews || onDashboard) window.scrollTo?.(0, 0);
    }, [onGame, onUpdates, onStats, onNews, onDashboard]);
    const [modalList, setModalList] = useState(null);
    const neighbours = modalList ?? visibleMonkeys;
    const selectedIndex = neighbours.indexOf(selectedMonkey);
    const prevMonkey =
        selectedIndex === -1 ? null : neighbours[selectedIndex - 1] || null;
    const nextMonkey =
        selectedIndex === -1 ? null : neighbours[selectedIndex + 1] || null;

    const indexOfLastMonkey = currentPage * MONKEYS_PER_PAGE;
    const currentMonkeys = visibleMonkeys.slice(0, indexOfLastMonkey);

    // Clicking the current sort flips its direction; a new sort starts ascending
    function sortBy(key) {
        setSort((prev) => ({
            key,
            ascending: prev.key === key ? !prev.ascending : true,
        }));
        setCurrentPage(1);
    }
    function setFilter(field, value) {
        setFilters((f) => {
            const next = { ...f, [field]: value };
            // A troop outside the newly chosen sections: back to all troops
            if (field === "quick" && !inSection(next.troop, quickSections(value))) next.troop = NO_FILTERS.troop;
            // A troop chosen (the Enclosures box): just that troop, so the
            // Quick Filters go off
            if (field === "troop" && value !== NO_FILTERS.troop) next.quick = NO_FILTERS.quick;
            // A birth year or an age category, not both (a year already
            // decides the category): choosing one clears the other
            if (field === "year" && value !== NO_FILTERS.year) next.age = NO_FILTERS.age;
            // (including "All Ages", which also means no year)
            if (field === "age") next.year = NO_FILTERS.year;
            return next;
        });
        setCurrentPage(1);
    }
    // The logo: back to the top, with the search and filters cleared
    function goHome() {
        if (offList) window.location.hash = "";
        setSearchValue("");
        setFilters(NO_FILTERS);
        setCurrentPage(1);
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo?.({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    }
    function clearFilters() {
        setFilters(NO_FILTERS);
        setCurrentPage(1);
    }
    // "No monkeys found": clear the search and the filters together
    function clearSearchAndFilters() {
        setSearchValue("");
        clearFilters();
    }
    function handleSearch(event) {
        // Searching from another page: the results are on the list
        if (offList) window.location.hash = "";
        setSearchValue(event.target.value);
        setCurrentPage(1);
    }
    function handleDelete() {
        setSearchValue("");
        setCurrentPage(1);
    }
    // The address shows the open monkey (e.g. #monkey/aroha-james), so it can
    // be shared, and Back (e.g. on a phone) closes the pop-up.
    // pushedAddress: we added the monkey's address to the history (so Back
    // takes it off again) rather than arriving from a link
    const pushedAddress = useRef(false);
    const pageAddress = () => window.location.pathname + window.location.search;

    function showInAddress(m) {
        // (on the Enclosures pages, a monkey's page, Latest News, Records and
        // My Dashboard, the address stays on that page)
        if (onEnclosures || onMonkeyPage || onNews || onRecords || onDashboard) return;
        const hash = monkeyHash(m);
        if (window.location.hash === hash) return;
        if (isMonkeyHash(window.location.hash)) {
            // Already showing a monkey (previous / next): swap it
            window.history.replaceState(null, "", hash);
        } else {
            window.history.pushState(null, "", hash);
            pushedAddress.current = true;
        }
    }
    function leaveAddress() {
        if (!isMonkeyHash(window.location.hash)) return;
        if (pushedAddress.current) {
            pushedAddress.current = false;
            window.history.back();
        } else {
            window.history.replaceState(null, "", pageAddress());
        }
    }

    // Arriving from a monkey's link, or Back / Forward: show what the address says
    useEffect(() => {
        function showFromAddress() {
            const hash = window.location.hash;
            const m = monkeyFromHash(hash, monkeys);
            if (m) {
                setSelectedMonkey(m);
                setIsModalOpen(true);
            } else if (isMonkeyHash(hash)) {
                // A link to a monkey that's since been renamed or deleted
                window.history.replaceState(null, "", pageAddress());
                setIsModalOpen(false);
            } else {
                pushedAddress.current = false;
                setIsModalOpen(false);
            }
        }
        showFromAddress();
        window.addEventListener("hashchange", showFromAddress);
        return () => window.removeEventListener("hashchange", showFromAddress);
    }, [monkeys]);

    // list: the monkeys to step through with previous / next (default: the
    // monkey list as searched, filtered and sorted)
    function openModal(m, list = null) {
        setModalList(list);
        showInAddress(m);
        setSelectedMonkey(m);
        setIsModalOpen(true);
    }
    function closeModal() {
        setIsModalOpen(false);
        leaveAddress();
    }
    function handlePrevNext(direction) {
        const m = direction === "prev" ? prevMonkey : nextMonkey;
        if (!m) return;
        showInAddress(m);
        setSelectedMonkey(m);
    }
    // The pop-up's Full Profile: the monkey's page in place of the pop-up (so
    // Back goes to wherever the pop-up was opened from)
    function openPage(m) {
        setIsModalOpen(false);
        const hash = monkeyPageHash(m);
        if (isMonkeyHash(window.location.hash)) {
            pushedAddress.current = false;
            window.location.replace(hash);
        } else {
            window.location.hash = hash;
        }
    }
    // quick: the pop-up's Edit (just what the pop-up shows); the Full
    // Profile's Edit has everything
    function startEdit(monkey, quick = false) {
        setIsModalOpen(false);
        leaveAddress();
        setEditing({ monkey, quick });
    }
    function startAdd() {
        setEditing({ monkey: null });
    }
    // Add Photos: the phone's photo picker (or a computer's files) opens
    // straight away. current: the monkey it's for (from its pop-up), or null.
    function startAddPhotos(current = null) {
        // The enclosure / introcage page it's opened on: its monkeys first
        const page = onEnclosures ? enclosureFromRoute(route, enclosures) : null;
        const place = page && {
            name: page.name,
            monkeys:
                isInside(page)
                    ? residents(page, monkeys)
                    : [...troopMonkeys(page, monkeys), ...introcageMonkeys(page, monkeys)],
        };
        photoContext.current = { current, place };
        photoPickerRef.current?.click();
    }
    function photosChosen(event) {
        const files = [...event.target.files];
        event.target.value = ""; // (so the same photos can be chosen again)
        if (!files.length) return;
        // From a monkey's pop-up: it closes, as for Edit
        if (isModalOpen) {
            setIsModalOpen(false);
            leaveAddress();
        }
        setQuickPhotos({ files, ...photoContext.current });
    }
    // Saved: update the list, then show the monkey (with its new details)
    function handleSaved(saved) {
        // An archived monkey: their page in the archive shows the change
        if (editingArchived) {
            setEditing(null);
            setArchiveVersion((n) => n + 1);
            return;
        }
        onMonkeySaved(saved);
        setEditing(null);
        // On its page: stay there (a new name: a new address)
        if (onMonkeyPage) {
            const hash = monkeyPageHash(saved);
            if (window.location.hash !== hash) window.location.replace(hash);
            return;
        }
        openModal(saved, modalList && modalList.map((m) => (m.id === saved.id ? saved : m)));
    }
    // A new chip (Edit's + or a Microchip record): saved straight away, so the
    // list and its Medical records catch up, whatever Edit does next
    function handleChipChanged(monkey, chip) {
        if (isArchived(monkey)) setArchiveVersion((n) => n + 1);
        else onMonkeySaved({ ...monkey, chip });
        setEditing((open) => open && (open.monkey?.id === monkey.id ? { ...open, monkey: { ...open.monkey, chip } } : open));
        setChipRecords((n) => n + 1);
    }
    // Move to Sickbay / Move to Introcage / Return: saved straight away, and
    // the pop-up stays open
    async function handleWhereabouts(monkey, details) {
        const saved = await saveWhereabouts(monkey.id, details);
        onMonkeySaved(saved);
        showInAddress(saved);
        setSelectedMonkey(saved);
        setModalList((list) => list && list.map((m) => (m.id === saved.id ? saved : m)));
    }
    // Released: kept on file but gone from the app, so the pop-up closes. A
    // Bandit goes back to Wild: still in the app, the pop-up stays open
    async function handleRelease(monkey, details) {
        if (isBandit(monkey)) {
            showChanged(await releaseWild(monkey.id, details));
            return;
        }
        await saveRelease(monkey.id, details);
        onMonkeyDeleted(monkey.id);
        setIsModalOpen(false);
        leaveAddress();
        setSelectedMonkey(null);
    }
    // Move to Sickbay (a Wild Bandit, trapped for treatment): In Sanctuary, in Sickbay; the pop-up stays open
    async function handleBringIn(monkey, details) {
        showChanged(await bringInWild(monkey.id, details));
    }
    // A monkey changed in the pop-up: the list, the address and the pop-up
    function showChanged(saved) {
        onMonkeySaved(saved);
        showInAddress(saved);
        setSelectedMonkey(saved);
        setModalList((list) => list && list.map((m) => (m.id === saved.id ? saved : m)));
    }
    // Status Update (admins): gone from the current records too, so the
    // pop-up closes. From its page (View Card): on to its archived page.
    async function handleStatusUpdate(monkey, details) {
        await saveStatus(monkey.id, details);
        onMonkeyDeleted(monkey.id);
        setIsModalOpen(false);
        setSelectedMonkey(null);
        if (onMonkeyPage) window.location.replace(archivePageHash(monkey));
        else leaveAddress();
    }
    // Restored from the Monkey Archive: back in the list, and on to its page
    function handleRestored(monkey) {
        onMonkeySaved(monkey);
        window.location.replace(monkeyPageHash(monkey));
    }
    function handleDeleted(id) {
        onMonkeyDeleted(id);
        // (its page has gone too: back to the list, or the Monkey Archive)
        if (editingArchived) {
            setArchiveVersion((n) => n + 1);
            window.location.hash = `#${ARCHIVE_ROUTE}`;
        } else if (onMonkeyPage) window.location.hash = "";
        setEditing(null);
        setSelectedMonkey(null);
    }
    function togglePDFModal() {
        // Opening it while looking at one troop: that troop to start with
        if (!isPDFModalOpen && troopNames.includes(troopFilter)) setPdfBook(troopFilter);
        if (!isPDFModalOpen) setPdfReport(null);
        setIsPDFModalOpen((open) => !open);
        setPdfError(null);
        setPdfReady(null);
    }
    // Choosing another book or PDF: the finished one (if any) no longer applies
    function choosePdfBook(book) {
        setPdfBook(book);
        setPdfReady(null);
    }
    function choosePdfReport(report) {
        setPdfReport(report);
        setPdfReady(null);
        // (Orphans/Babies is a Profile Book only, and the Bandits aren't
        // monitored: the first monitored troop instead)
        if (report === "monitoring" && !monitorTroops.includes(pdfBook)) setPdfBook(monitorTroops[0]);
    }
    // Troop Monitoring: the Sheet and / or the Monitoring Notes, in one PDF.
    // No photos, so quick; the Notes load the troop's monitoring and current
    // injuries first (staff only).
    async function createMonitoring() {
        const parts = pdfCanNotes ? pdfMonitoringParts : { sheet: true, notes: false };
        setIsGeneratingPDF(true);
        setPdfError(null);
        setPdfProgress({ done: 0, total: 0 });
        try {
            const [{ pdf }, { default: MonitoringDocument }] = await Promise.all([
                import("@react-pdf/renderer"),
                import("./MonitoringNotesPDF"),
            ]);
            const troop = fullName(pdfBook);
            let notes = null;
            if (parts.notes) {
                const ids = monitoring.flatMap((g) => g.monkeys.map((m) => m.id));
                let details;
                try {
                    details = await Promise.all([loadMonitoringFor(ids), loadCurrentInjuries(ids)]);
                } catch (err) {
                    console.error(err);
                    setPdfError("Couldn't load the Monitoring Notes. Check your internet connection, then try again.");
                    return;
                }
                const [byMonkey, injuries] = details;
                notes = {
                    title: `${troop} Monitoring Notes`,
                    date: summaryDate(),
                    notes: monitoringNotes({ groups: monitoring, monitoring: byMonkey, injuries }),
                    // (the troop's PM bowls and each introcage's totals)
                    feeding: troopFeeding(pdfBook, monkeys, enclosures),
                };
            }
            const sheet = parts.sheet ? { title: `${troop} Monitoring Sheet`, groups: monitoring } : null;
            const blob = await pdf(<MonitoringDocument sheet={sheet} notes={notes} />).toBlob();
            const date = new Date().toISOString().slice(0, 10);
            const kind = parts.sheet && parts.notes ? "monitoring" : parts.notes ? "monitoring_notes" : "monitoring_sheet";
            setPdfReady({ blob, filename: `${kind}_${pdfBook.replace(/[^a-z0-9]+/gi, "_")}_${date}.pdf` });
        } catch (err) {
            console.error(err);
            setPdfError("Couldn't create the PDF. Check your internet connection, then try again.");
        } finally {
            setIsGeneratingPDF(false);
            setPdfProgress(null);
        }
    }
    // Introcage Signs: no photos, so quick
    async function createSigns() {
        setIsGeneratingPDF(true);
        setPdfError(null);
        setPdfProgress({ done: 0, total: 0 });
        try {
            const [{ pdf }, { default: IntrocageSignPDF }] = await Promise.all([
                import("@react-pdf/renderer"),
                import("./IntrocageSignPDF"),
            ]);
            const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
            const blob = await pdf(<IntrocageSignPDF pages={pdfSignPages} date={date} />).toBlob();
            setPdfReady({ blob, filename: `introcage_signs_${new Date().toISOString().slice(0, 10)}.pdf` });
        } catch (err) {
            console.error(err);
            setPdfError("Couldn't create the PDF. Check your internet connection, then try again.");
        } finally {
            setIsGeneratingPDF(false);
            setPdfProgress(null);
        }
    }
    // The AM Plates List: no photos, so quick
    async function createAmPlates() {
        setIsGeneratingPDF(true);
        setPdfError(null);
        setPdfProgress({ done: 0, total: 0 });
        try {
            const [{ pdf }, { default: AmPlatesPDF }] = await Promise.all([
                import("@react-pdf/renderer"),
                import("./AmPlatesPDF"),
            ]);
            const blob = await pdf(<AmPlatesPDF groups={amGroups} date={summaryDate()} />).toBlob();
            setPdfReady({ blob, filename: `am_plates_${new Date().toISOString().slice(0, 10)}.pdf` });
        } catch (err) {
            console.error(err);
            setPdfError("Couldn't create the PDF. Check your internet connection, then try again.");
        } finally {
            setIsGeneratingPDF(false);
            setPdfProgress(null);
        }
    }
    // Builds the chosen Profile Book, then offers Save PDF. Saving needs its
    // own tap: some browsers (Firefox on Android) only allow a download
    // within a few seconds of a tap, and making a book takes longer.
    async function createPDF() {
        if (pdfReport === "amPlates") return createAmPlates();
        if (pdfReport === "monitoring") return createMonitoring();
        if (pdfReport === "introcageSign") return createSigns();
        const monkeys = pdfSections.flatMap((s) => s.monkeys);
        setIsGeneratingPDF(true);
        setPdfError(null);
        setPdfProgress({ done: 0, total: monkeys.length });
        try {
            // The PDF library is large, so it's only loaded when needed
            const [{ pdf }, { default: MonkeyPDF }] = await Promise.all([
                import("@react-pdf/renderer"),
                import("./MonkeyPDF"),
            ]);
            const prepared = await preparePhotosForPdf(monkeys, (done, total) =>
                setPdfProgress({ done, total })
            );
            // Back into sections, now with photos ready for the PDF
            let next = 0;
            const sections = pdfSections.map((s) => ({
                ...s,
                monkeys: prepared.slice(next, (next += s.monkeys.length)),
            }));
            const blob = await pdf(
                <MonkeyPDF
                    sections={sections}
                    title={bookTitle(pdfBook)}
                    showTroop={pdfBook === BABIES_BOOK}
                />
            ).toBlob();
            setPdfReady({ blob, filename: pdfFilename(pdfBook) });
        } catch (err) {
            console.error(err);
            setPdfError("Couldn't create the PDF. Check your internet connection, then try again.");
        } finally {
            setIsGeneratingPDF(false);
            setPdfProgress(null);
        }
    }
    function handleShowMore() {
        setCurrentPage((page) => page + 1);
    }

    // Continuous scroll: an invisible marker under the list loads the next
    // monkeys when it comes within 800px of the screen, before you reach the
    // end. Watched afresh after each load, so a tall screen keeps filling.
    // Browsers without IntersectionObserver get a Show More button instead.
    const hasMore = indexOfLastMonkey < visibleMonkeys.length;
    const canAutoLoad = typeof window.IntersectionObserver === "function";
    const loadMoreRef = useRef(null);
    useEffect(() => {
        const marker = loadMoreRef.current;
        if (!marker || !canAutoLoad) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    observer.disconnect();
                    handleShowMore();
                }
            },
            { rootMargin: "0px 0px 800px 0px" }
        );
        observer.observe(marker);
        return () => observer.disconnect();
    }, [currentPage, hasMore, canAutoLoad, view]);

    // "Back to top": shown once the Filters / sort row has scrolled out of
    // view (the header itself stays at the top)
    const toolbarRef = useRef(null);
    const [navOutOfView, setNavOutOfView] = useState(false);
    // Scrolled at all: a faint line under the pinned header
    const [scrolled, setScrolled] = useState(false);
    useEffect(() => {
        function check() {
            const toolbar = toolbarRef.current;
            // (no toolbar: another page, e.g. the game)
            setNavOutOfView(Boolean(toolbar) && toolbar.getBoundingClientRect().bottom < 0);
            setScrolled(window.scrollY > 0);
        }
        check();
        window.addEventListener("scroll", check, { passive: true });
        return () => window.removeEventListener("scroll", check);
    }, []);
    // Too tight for Filters, Sort, the count and the view switch on one
    // line (narrow phones, long sorts like "Age · Youngest first"): first
    // the count loses "monkeys" (.is-snug), then Filters loses its
    // word (.is-tight), then Sort becomes just an icon (.is-compact). Tried with all the words each time first, before the
    // screen is drawn, so it never flickers.
    useLayoutEffect(() => {
        const toolbar = toolbarRef.current;
        if (!toolbar) return;
        const tooWide = () => toolbar.scrollWidth > toolbar.clientWidth + 1;
        function fit() {
            toolbar.classList.remove("is-snug", "is-tight", "is-compact");
            if (tooWide()) toolbar.classList.add("is-snug");
            if (tooWide()) toolbar.classList.add("is-tight");
            if (tooWide()) toolbar.classList.add("is-compact");
        }
        fit();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(fit);
        observer.observe(toolbar);
        return () => observer.disconnect();
    }, [sort, filters, visibleMonkeys.length, searchValue, offList]);
    function scrollToTop() {
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
        // Keyboard users carry on from the top: the search box
        document
            .querySelector('input[aria-label="Search by name or chip number"]')
            ?.focus({ preventScroll: true });
    }

    const activeFilters = [
        // One chip per Quick Filter picked
        ...QUICK_FILTERS.filter((q) => filters.quick.includes(q.id)).map((q) => ({
            field: "quick",
            id: q.id,
            label: q.label(),
        })),
        filters.location !== NO_FILTERS.location && {
            field: "location",
            label: filters.location === "introcage" ? "In introcages" : "In troops",
        },
        filters.troop !== NO_FILTERS.troop && { field: "troop", label: fullName(filters.troop) },
        filters.year !== NO_FILTERS.year && { field: "year", label: `Born ${filters.year}` },
        // One chip per age category picked
        ...AGE_GROUPS.filter((g) => filters.age.includes(g.id)).map((g) => ({
            field: "age",
            id: g.id,
            label: g.label,
        })),
        filters.sex !== "all" && {
            field: "sex",
            label: SEXES.find((x) => x.id === filters.sex).label,
        },
    ].filter(Boolean);

    // No filters and no search: everyone
    const showingEveryone = activeFilters.length === 0 && !searchValue.trim();
    // The count beside Sort: every monkey showing, the same as the pop-up's
    // "3 of 711" (Statistics has the sanctuary's own total)
    const countedMonkeys = visibleMonkeys.length;

    // While a modal is open, the page behind it can't be tabbed to or clicked
    // ("inert"). The PDF modal lives inside the nav, so the nav handles that one.
    const isAnyModalOpen =
        isModalOpen ||
        isPDFModalOpen ||
        isAccountOpen ||
        isAboutOpen ||
        isOfflineOpen ||
        Boolean(editing) ||
        Boolean(quickPhotos);

    return (
        // (a monkey's photo anywhere inside: opens its pop-up, on its own)
        <OpenMonkeyContext.Provider value={(m) => openModal(m, [m])}>
        <div className="ShowPage">
            <div className="ShowPage-modal">
                <Modal
                    allMonkeys={monkeys}
                    onClose={closeModal}
                    isModalOpen={isModalOpen}
                    monkey={selectedMonkey}
                    handlePrevNext={handlePrevNext}
                    prevMonkey={prevMonkey}
                    nextMonkey={nextMonkey}
                    // (none for just one: e.g. View Card)
                    position={
                        selectedIndex === -1 || neighbours.length < 2
                            ? null
                            : { number: selectedIndex + 1, total: neighbours.length }
                    }
                    // (the quick Edit: just what the pop-up shows)
                    onEdit={canEdit ? (m) => startEdit(m, true) : undefined}
                    onAddPhotos={canEdit ? startAddPhotos : undefined}
                    // (see staff above)
                    staff={staff}
                    // The ☆ on its photo (favourites.js)
                    favourite={favourites.has(selectedMonkey?.id)}
                    onFavourite={selectedMonkey?.id == null ? undefined : () => toggleFavourite(selectedMonkey.id)}
                    // Recent Edits (staff, signed in, with the database live)
                    showRecentEdits={Boolean(staff && user && selectedMonkey?.id != null)}
                    // (staff only; not when opened from that page: View Card)
                    onOpenPage={role && !onMonkeyPage ? openPage : undefined}
                    // Released: new arrivals only (living in a care unit), once the
                    // database has a status; not Baby Care's babies (they stay at
                    // the sanctuary: only Sickbay's and Quarantine's are released)
                    // (and a Bandit in care: back to Wild)
                    onRelease={
                        canEdit &&
                        selectedMonkey?.status !== undefined &&
                        ((isNewArrival(selectedMonkey) && !inBabyCare(selectedMonkey)) ||
                            (isBandit(selectedMonkey) && selectedMonkey.status === "sanctuary"))
                            ? handleRelease
                            : undefined
                    }
                    // Move to Sickbay for a Wild Bandit (trapped for treatment)
                    onBringIn={canEdit && isBandit(selectedMonkey) && isWild(selectedMonkey) ? handleBringIn : undefined}
                    // (only once the database has Sickbay)
                    onWhereabouts={canEdit && selectedMonkey?.inSickbay !== undefined ? handleWhereabouts : undefined}
                    // (only once the database has stays: introcage-stays.sql)
                    stayChoices={
                        selectedMonkey?.stay !== undefined ? stayChoices(selectedMonkey, enclosures) : undefined
                    }
                    placeHref={selectedMonkey ? placeHash(selectedMonkey, enclosures) : null}
                />
            </div>
            <div
                className={scrolled ? "ShowPage-nav is-scrolled" : "ShowPage-nav"}
                inert={isModalOpen || Boolean(editing) || Boolean(quickPhotos)}
            >
                <Nav
                    enclosures={maintenanceSpots}
                    canIssues={enclosureEditing.canLog || (fieldWork && canLogMaintenance)}
                    monkeys={monkeys}
                    createPDF={createPDF}
                    isGeneratingPDF={isGeneratingPDF}
                    pdfProgress={pdfProgress}
                    pdfError={pdfError}
                    pdfMonkeyCount={pdfMonkeyCount}
                    pdfBook={pdfBook}
                    pdfTroops={troopNames}
                    onChoosePdfBook={choosePdfBook}
                    pdfReport={pdfReport}
                    onChoosePdfReport={choosePdfReport}
                    pdfPlateCount={pdfPlateCount}
                    pdfPlateIntrocages={pdfPlateIntrocages}
                    pdfPlateMonkeys={pdfPlateMonkeys}
                    pdfMonitoringCount={pdfMonitoringCount}
                    pdfMonitorTroops={monitorTroops}
                    pdfMonitoringParts={pdfMonitoringParts}
                    onChangeMonitoringParts={(parts) => {
                        setPdfMonitoringParts(parts);
                        setPdfReady(null);
                    }}
                    pdfCanNotes={pdfCanNotes}
                    pdfSignChoices={pdfSignChoices}
                    pdfSignList={pdfSignList}
                    pdfSignPageCount={pdfSignPages.length}
                    onAddSign={(id) => changeSignList((list) => (list.includes(id) ? list : [...list, id]))}
                    onRemoveSign={(id) => changeSignList((list) => list.filter((x) => x !== id))}
                    onClearSigns={() => changeSignList([])}
                    pdfSignParts={pdfSignParts}
                    onChangeSignParts={(parts) => {
                        setPdfSignParts(parts);
                        setPdfReady(null);
                    }}
                    pdfReady={pdfReady}
                    onSavePDF={() => {
                        downloadBlob(pdfReady.blob, pdfReady.filename);
                        setPdfReady(null);
                        setIsPDFModalOpen(false);
                    }}
                    searchValue={searchValue}
                    handleSearch={handleSearch}
                    handleDelete={handleDelete}
                    isPDFModalOpen={isPDFModalOpen}
                    isAccountOpen={isAccountOpen}
                    toggleAccount={() => setIsAccountOpen((open) => !open)}
                    isAboutOpen={isAboutOpen}
                    toggleAbout={() => setIsAboutOpen((open) => !open)}
                    isOfflineOpen={isOfflineOpen}
                    toggleOffline={() => setIsOfflineOpen((open) => !open)}
                    onAddMonkey={canAdd ? startAdd : undefined}
                    showAdmin={isAdmin}
                    showRecords={Boolean(role)}
                    onAddPhotos={canEdit ? () => startAddPhotos() : undefined}
                    recordsCircle={isEditor && fieldWork}
                    maintenanceCircle={role === "maintenance"}
                    togglePDFModal={togglePDFModal}
                    onHome={goHome}
                    page={onGame ? "game" : onEnclosures ? "enclosures" : onUpdates ? "updates" : onStats ? "statistics" : onNews ? "news" : onDashboard ? "dashboard" : onAdmin ? "admin" : onRecords ? "records" : "monkeys"}
                    showSearch={!onGame}
                    barsInert={isAnyModalOpen}
                />
            </div>
            {notices}
            {/* (a page that crashes: "Something went wrong" in its place, the
                bars still working; another page clears it) */}
            <ErrorBoundary page resetOn={route}>
            {onGame ? (
                <div inert={isAnyModalOpen}>
                    <Game monkeys={monkeys} troops={troops} />
                </div>
            ) : onUpdates ? (
                <UpdatesPage inert={isAnyModalOpen} />
            ) : onNews ? (
                // (a name opens its pop-up, on its own: no previous / next)
                <LatestNewsPage monkeys={monkeys} onOpenMonkey={(m) => openModal(m, [m])} inert={isAnyModalOpen} />
            ) : onDashboard ? (
                // (nothing while checking who's signed in, or leaving)
                dashboardLocked ? null : (
                    <Suspense fallback={<p className="ShowPage-loading">Loading…</p>}>
                        <StaffDashboard monkeys={monkeys} enclosures={enclosures} onOpenMonkey={(m) => openModal(m, [m])} inert={isAnyModalOpen} />
                    </Suspense>
                )
            ) : onStats ? (
                <Suspense fallback={<p className="ShowPage-loading">Loading statistics…</p>}>
                    <StatisticsPage monkeys={monkeys} enclosures={enclosures} sections={sections} staff={Boolean(role)} inert={isAnyModalOpen} />
                </Suspense>
            ) : onRecords ? (
                // (nothing while checking who's signed in, or leaving)
                recordsLocked ? null : (
                    <Suspense fallback={<p className="ShowPage-loading">Loading…</p>}>
                        <RecordsPage
                            route={route}
                            monkeys={monkeys}
                            enclosures={enclosures}
                            canEnter={canEdit}
                            canEnterBaby={canEdit || (isEditor && fieldWork)}
                            onEnclosureSaved={onEnclosureSaved}
                            onChipChanged={handleChipChanged}
                            maintenance={{
                                // (reports carry on with no signal; nothing's changed)
                                live: enclosureEditing.live || (fieldWork && Boolean(role)),
                                canLog: enclosureEditing.canLog || (fieldWork && canLogMaintenance),
                                me: { userId: enclosureEditing.userId ?? user?.id, isAdmin, offline: !editable },
                                places: maintenanceSpots,
                            }}
                            staff={staff}
                            inert={isAnyModalOpen}
                        />
                    </Suspense>
                )
            ) : onAdmin ? (
                // (nothing while checking who's signed in, or leaving)
                adminLocked ? null : (
                    <Suspense fallback={<p className="ShowPage-loading">Loading…</p>}>
                        <AdminPage
                            route={route}
                            staff={staff}
                            onRestored={handleRestored}
                            inert={isAnyModalOpen}
                            places={recordPlaces}
                            // (an archived monkey's Full Profile Edit, as for any monkey's)
                            onEdit={canEdit && isAdmin ? startEdit : undefined}
                            archiveVersion={archiveVersion}
                            onChipChanged={handleChipChanged}
                        />
                    </Suspense>
                )
            ) : onArchived ? (
                // (nothing while checking who's signed in, or leaving)
                archivedLocked ? null : (
                    <Suspense fallback={<p className="ShowPage-loading">Loading…</p>}>
                        <ArchivedProfile id={archivedId} staff={staff} inert={isAnyModalOpen} places={recordPlaces} />
                    </Suspense>
                )
            ) : onMonkeyPage ? (
                // (nothing while checking who's signed in, or leaving)
                pageLocked ? null : isTimelineRoute(route) ? (
                    <Suspense fallback={<p className="ShowPage-loading">Loading…</p>}>
                        <MonkeyTimeline monkey={pageMonkey} enclosures={enclosures} inert={isAnyModalOpen} />
                    </Suspense>
                ) : (
                    <MonkeyPage
                        monkey={pageMonkey}
                        timelineHref={pageMonkey ? monkeyTimelineHash(pageMonkey) : null}
                        staff={staff}
                        // (the Full Profile's Edit, everything: admins only.
                        // Editors use the pop-up's quick Edit, and Records)
                        onEdit={canEdit && isAdmin ? startEdit : undefined}
                        // View Card: its pop-up, on its own (no previous / next)
                        onOpenCard={(m) => openModal(m, [m])}
                        inert={isAnyModalOpen}
                        places={recordPlaces}
                        monkeys={monkeys}
                        enclosures={enclosures}
                        onChipChanged={handleChipChanged}
                        recordsVersion={chipRecords}
                    />
                )
            ) : onEnclosures ? (
                <EnclosuresPage
                    route={route}
                    monkeys={monkeys}
                    enclosures={enclosures}
                    sections={sections}
                    onOpenMonkey={openModal}
                    inert={isAnyModalOpen}
                    editing={enclosureEditing}
                />
            ) : (
            <>
            {/* Filters (pills, blue when active), sort (segmented control)
                and, for editors, Add Monkey */}
            <div className="ShowPage-toolbar" ref={toolbarRef} inert={isAnyModalOpen}>
                <div className="ShowPage-filtersWrap">
                    <button
                        type="button"
                        className={
                            activeFilters.length ? "ShowPage-filtersButton is-active" : "ShowPage-filtersButton"
                        }
                        ref={filtersButtonRef}
                        onClick={() => setFiltersOpen((open) => !open)}
                        aria-expanded={filtersOpen}
                        aria-controls="FilterPanel"
                        aria-label={
                            activeFilters.length ? `Filters (${activeFilters.length} on)` : "Filters"
                        }
                    >
                        <IconAdjustmentsHorizontal size={16} aria-hidden="true" />
                        {/* (hidden when the row's too tight: just the icon) */}
                        <span className="ShowPage-filtersLabel">Filters</span>
                        {activeFilters.length > 0 && (
                            <span className="ShowPage-filtersCount" aria-hidden="true">
                                {activeFilters.length}
                            </span>
                        )}
                        <IconChevronDown className="ShowPage-chevron" size={14} stroke={2} aria-hidden="true" />
                    </button>
                    <FilterPanel
                        open={filtersOpen}
                        onClose={() => setFiltersOpen(false)}
                        buttonRef={filtersButtonRef}
                        troops={troops}
                        filters={filters}
                        onChange={setFilter}
                        onClear={clearFilters}
                        count={visibleMonkeys.length}
                        anyOn={activeFilters.length > 0}
                    />
                </div>
                <SortMenu sort={sort} onSort={sortBy} />
                {/* How many monkeys are showing. (Screen readers hear the whole list's count from the status line
                    below, so this is for the eyes only) */}
                <span
                    className="ShowPage-count"
                    title={`${countedMonkeys} ${countedMonkeys === 1 ? "monkey" : "monkeys"}`}
                    aria-hidden="true"
                >
                    <MonkeysNavIcon size={16} aria-hidden="true" />
                    {countedMonkeys}
                    {/* Everyone (no filters, no search): say who is counted.
                        (Hidden when the row is too tight) */}
                    {showingEveryone && (
                        <span className="ShowPage-countLabel">
                            {countedMonkeys === 1 ? "monkey" : "monkeys"}
                        </span>
                    )}
                </span>
                {/* Cards or list, at the far right */}
                <div className="ShowPage-view" role="group" aria-label="View">
                    <button
                        type="button"
                        aria-pressed={view === "grid"}
                        aria-label="Grid view"
                        title="Grid view"
                        onClick={() => chooseView("grid")}
                    >
                        <IconLayoutGrid size={16} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        aria-pressed={view === "list"}
                        aria-label="List view"
                        title="List view"
                        onClick={() => chooseView("list")}
                    >
                        <IconList size={16} aria-hidden="true" />
                    </button>
                </div>
            </div>
            {/* The filters in use: tap one to remove it */}
            {activeFilters.length > 0 && (
                <div className="ShowPage-chips" inert={isAnyModalOpen}>
                    {activeFilters.map((f) => (
                        <button
                            key={f.id ?? f.field}
                            type="button"
                            className="ShowPage-chip"
                            onClick={() =>
                                // Age categories and Quick Filters come off one at a time
                                f.field === "age" || f.field === "quick"
                                    ? setFilter(f.field, filters[f.field].filter((x) => x !== f.id))
                                    : setFilter(f.field, NO_FILTERS[f.field])
                            }
                            aria-label={`Remove filter: ${f.label}`}
                        >
                            {f.label}
                            <IconX size={14} aria-hidden="true" />
                        </button>
                    ))}
                    {/* Clear All: the Filters panel's clear icon, in a pink
                        circle the chips' height */}
                    <button
                        type="button"
                        className="ShowPage-clearChips"
                        onClick={clearFilters}
                        aria-label="Clear All"
                        title="Clear All"
                    >
                        <IconFilterOff size={15} aria-hidden="true" />
                    </button>
                </div>
            )}
            {/* Read out by screen readers when the results change */}
            <p className="visually-hidden" role="status">
                Showing {visibleMonkeys.length}{" "}
                {visibleMonkeys.length === 1 ? "monkey" : "monkeys"}
            </p>
            {visibleMonkeys.length === 0 ? (
                <div className="ShowPage-empty" inert={isAnyModalOpen}>
                    <IconSearchOff size={40} aria-hidden="true" />
                    <h2>No monkeys found</h2>
                    <p>
                        {searchValue.trim()
                            ? `Nothing matches “${searchValue.trim()}”`
                            : "Nothing matches"}
                        {activeFilters.length > 0 && (searchValue.trim() ? " with these filters" : " these filters")}.
                    </p>
                    <button type="button" className="ShowPage-emptyClear" onClick={clearSearchAndFilters}>
                        {searchValue.trim() && activeFilters.length > 0
                            ? "Clear Search and Filters"
                            : searchValue.trim()
                              ? "Clear Search"
                              : "Clear Filters"}
                    </button>
                </div>
            ) : view === "list" ? (
                <div className="MonkeyList" inert={isAnyModalOpen}>
                    <MonkeyListHeader />
                    {currentMonkeys.map((m) => (
                        <MonkeyRow
                            key={m.id ?? `${m.name}-${m.chip}-${placeName(m)}`}
                            onClick={() => openModal(m)}
                            name={m.name}
                            sex={m.sex}
                            year={m.year}
                            birthDate={m.birthDate}
                            troop={placeName(m)}
                            inIntrocage={inIntrocage(m)}
                            inSickbay={m.inSickbay}
                            stayingIn={staying(m)}
                            newArrival={showsNewArrival(m)}
                            injuredRescue={showsInjuredRescue(m)}
                            chip={m.chip}
                            img={m.img[0]}
                        />
                    ))}
                </div>
            ) : (
                <div className="ShowPage-monkeys" inert={isAnyModalOpen}>
                    {currentMonkeys.map((m) => (
                        <MonkeyCard
                            key={m.id ?? `${m.name}-${m.chip}-${placeName(m)}`}
                            onClick={() => openModal(m)}
                            name={m.name}
                            sex={m.sex}
                            year={m.year}
                            birthDate={m.birthDate}
                            troop={placeName(m)}
                            inIntrocage={inIntrocage(m)}
                            inSickbay={m.inSickbay}
                            stayingIn={staying(m)}
                            newArrival={showsNewArrival(m)}
                            injuredRescue={showsInjuredRescue(m)}
                            img={m.img[0]}
                            favourite={favourites.has(m.id)}
                            onFavourite={m.id == null ? undefined : () => toggleFavourite(m.id)}
                        />
                    ))}
                </div>
            )}
            {hasMore && canAutoLoad && (
                <div ref={loadMoreRef} className="ShowPage-loadMore" aria-hidden="true"></div>
            )}
            {hasMore && !canAutoLoad && (
                <div className="ShowPage-showMore" inert={isAnyModalOpen}>
                    <button
                        type="button"
                        className="ShowPage-showMoreBtn"
                        onClick={handleShowMore}
                    >
                        Show More
                    </button>
                </div>
            )}
            </>
            )}
            </ErrorBoundary>
            {/* (the monkey list only: not the game or the enclosures) */}
            {navOutOfView && !offList && !isAnyModalOpen && (
                <button
                    type="button"
                    className="ShowPage-toTop"
                    onClick={scrollToTop}
                    aria-label="Back to top"
                    title="Back to top"
                >
                    <IconArrowBarToUp size={24} aria-hidden="true" />
                </button>
            )}
            <OfflineModal
                isOpen={isOfflineOpen}
                onClose={() => setIsOfflineOpen(false)}
                monkeys={monkeys}
                onSignIn={() => {
                    setIsOfflineOpen(false);
                    setIsAccountOpen(true);
                }}
            />
            {/* Add Photos' photo picker: photos already taken (or, on most
                phones, a new one) */}
            <input
                ref={photoPickerRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={photosChosen}
                data-testid="add-photos-picker"
            />
            {quickPhotos && (
                <QuickPhotos
                    files={quickPhotos.files}
                    monkeys={monkeys}
                    current={quickPhotos.current}
                    place={quickPhotos.place}
                    recent={recentIds.current.map((id) => monkeys.find((m) => m.id === id)).filter(Boolean)}
                    onSaved={onMonkeySaved}
                    onOpenMonkey={(m) => {
                        setQuickPhotos(null);
                        openModal(m);
                    }}
                    onClose={() => setQuickPhotos(null)}
                />
            )}
            {editing && (
                <MonkeyForm
                    // key: a fresh form for each monkey
                    key={editing.monkey?.id ?? "new"}
                    allMonkeys={monkeys}
                    monkey={editing.monkey}
                    troops={troops.filter((t) => t !== "All Troops")}
                    troopIds={troopIds}
                    enclosures={enclosures}
                    enclosuresLive={enclosuresLive}
                    defaultTroop={troopNames.includes(troopFilter) ? troopFilter : NO_FILTERS.troop}
                    onClose={() => setEditing(null)}
                    onSaved={handleSaved}
                    onDeleted={handleDeleted}
                    onChipChanged={handleChipChanged}
                    quick={Boolean(editing.quick)}
                    // Status Update (admins, once the database has a status): in
                    // the Full Profile's Edit (not Quick Actions: too important,
                    // and rare); the monkey goes to the Monkey Archive
                    onStatusUpdate={
                        // (an archived monkey: their page's own Status Update)
                        isAdmin && editing.monkey?.status !== undefined && !editingArchived
                            ? async (monkey, values) => {
                                  await handleStatusUpdate(monkey, values);
                                  setEditing(null);
                              }
                            : null
                    }
                />
            )}
        </div>
        </OpenMonkeyContext.Provider>
    );
}

export default ShowPage;
