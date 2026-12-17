import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    IconArrowRight,
    IconChevronLeft,
    IconCurrentLocation,
    IconEye,
    IconEyeOff,
    IconMap2,
    IconMapPinExclamation,
} from "@tabler/icons-react";
import useDialog from "./useDialog";
import CloseButton from "./CloseButton";
import PlaceName from "./PlaceName";
import MapZoom from "./MapZoom";
import useMapCamera, { MAX_ZOOM, wholeOf } from "./useMapCamera";
import { AIRLOCK, MAP_HEIGHT, MAP_WIDTH, loadMap, wholeMap } from "./SanctuaryMap";
import { placeCard, placesByLabel } from "./mapPlaces";
import { UNITS_PER_METRE, mapPointOf, onMap } from "./mapGeo";
import { enclosureHash, isInside } from "./enclosures";
import { fullName } from "./places";
import { thumbUrl } from "./photoPaths";
import { loadMaintenanceIssues } from "./monkeyData";
import { AddPhotosButton, IssueFixDialog, IssuePhotos, IssueReportDialog, UrgentBadge, WaitingBadge, reportedWords } from "./MaintenanceIssues";
import { isWaiting, issuePlace, openIssues, pinAt } from "./issueRules";
import { fallbackTo } from "./photoFallback";
import "./SanctuaryMap.css";
import "./WholeMap.css";

// The Interactive Map: the whole sanctuary map in a pop-up, in full colour,
// opened from Map in the side rail, bottom bar or ☰ menu. Starts with the
// whole map in view; drag to move around, and zoom with the slider and
// buttons in the title bar, the mouse wheel, a pinch, or the keyboard
// (+ / − / 0, arrows to move).
// Tapping an enclosure, introcage or area picks it out and shows a small
// card (photo, name, Open Page); tapping anywhere else puts it away.
// My Location (a round button floating on the map, bottom right): a blue
// dot where the phone is (mapGeo.js), with
// a circle for how sure it is. The position stays on the phone, and it's
// only followed while the map is open with My Location on.
// Staff (canIssues): open maintenance issues as pins, hidden until the eye
// (with how many, red with an urgent one) shows them,
// and Add Job: tap the spot (again to move it), then say what's wrong.

// The whole page, until the drawing on it has been measured (the map file
// is an A4 page with empty margins around the drawing)
const PAGE = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };
// Room left around the drawing (a share of its size)
const MARGIN = 0.015;

// A shape's Inkscape label (inkscape:label; written with another prefix by
// some browsers once the map is copied into the page)
export const inkscapeLabel = (el) => [...el.attributes].find((a) => a.name.endsWith(":label"))?.value;

const SVG = "http://www.w3.org/2000/svg";

// What My Location says when there's no dot to show
const LOCATION_MESSAGES = {
    finding: "Finding your location…",
    away: "You're not at the sanctuary right now",
    denied: "Location is turned off for vervetDB. Allow it in your browser's settings to see where you are.",
    unavailable: "Couldn't find your location. Try again outside, away from buildings.",
};
// When it's found you, the map moves to you, at least this close in
const FOUND_ZOOM = 3;

// Phones: the pop-up fills the screen (as in WholeMap.css)
const PHONE = "(max-width: 624px)";

// How long a card takes to slide back out (as in WholeMap.css)
const CARD_OUT_MS = 220;

// A pin, its tip on the spot; 1 unit is a screen pixel (see pinScale)
const PIN_PATH = "M0 0C-3-9-11-13-11-21A11 11 0 1 1 11-21C11-13 3-9 0 0Z";

//   enclosures, monkeys: the places to tap, and who lives there
//   canIssues: staff who can see and report maintenance issues
function WholeMap({ onClose, enclosures = [], monkeys = [], canIssues = false }) {
    const closeRef = useRef(null);
    const viewRef = useRef(null);
    const [markup, setMarkup] = useState(undefined); // null: couldn't load
    const [bounds, setBounds] = useState(PAGE);
    // Moving around and zooming (useMapCamera.js); a tap picks a place
    const map = useMapCamera(bounds, viewRef, { ready: Boolean(markup), onTap: tapAt });
    const { camera, setCamera, view, size } = map;
    const svgRef = useRef(null);
    // The place tapped (its card showing), or null
    const [picked, setPicked] = useState(null);
    // Its card sliding back out to the left (then it's gone)
    const [leaving, setLeaving] = useState(false);
    function closeCard() {
        if (!picked) return;
        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (still) setPicked(null);
        else setLeaving(true);
    }
    useEffect(() => {
        if (!leaving) return;
        // (as long as the slide out: WholeMap.css)
        const done = setTimeout(() => {
            setPicked(null);
            setLeaving(false);
        }, CARD_OUT_MS);
        return () => clearTimeout(done);
    }, [leaving]);
    const labels = useMemo(() => placesByLabel(enclosures), [enclosures]);

    // Maintenance issues: the open ones; whether their pins show; the pin
    // tapped; reporting: { point, place, nearby } (no point: waiting for a tap);
    // the pop-up: "report" or "fix"
    const [issues, setIssues] = useState([]);
    const [pinsOn, setPinsOn] = useState(false);
    const [pickedIssue, setPickedIssue] = useState(null);
    const [reporting, setReporting] = useState(null);
    const [issueDialog, setIssueDialog] = useState(null);
    useEffect(() => {
        if (!canIssues) return;
        let cancelled = false;
        loadMaintenanceIssues()
            .then((list) => !cancelled && setIssues(openIssues(list)))
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [canIssues]);
    const pins = canIssues && pinsOn ? issues.filter((i) => i.mapX != null) : [];
    // Its card sliding back out to the left (then it's gone), as a place's does
    const [issueLeaving, setIssueLeaving] = useState(false);
    function closeIssueCard() {
        if (!pickedIssue) return;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setPickedIssue(null);
        else setIssueLeaving(true);
    }
    useEffect(() => {
        if (!issueLeaving) return;
        const done = setTimeout(() => {
            setPickedIssue(null);
            setIssueLeaving(false);
        }, CARD_OUT_MS);
        return () => clearTimeout(done);
    }, [issueLeaving]);

    // My Location: following (on / off); where the phone is ({ x, y } on the
    // map and accuracy: metres); and what's happening ("finding", "here",
    // "away", "denied", "unavailable")
    const [following, setFollowing] = useState(false);
    const [here, setHere] = useState(null);
    const [locationStatus, setLocationStatus] = useState(null);
    useEffect(() => {
        if (!following) return;
        const gps = navigator.geolocation;
        if (!gps) {
            setLocationStatus("unavailable");
            setFollowing(false);
            return;
        }
        setLocationStatus("finding");
        let first = true;
        const watch = gps.watchPosition(
            ({ coords }) => {
                const [x, y] = mapPointOf(coords.latitude, coords.longitude);
                if (!onMap([x, y])) {
                    setHere(null);
                    setLocationStatus("away");
                    return;
                }
                setHere({ x, y, accuracy: coords.accuracy });
                setLocationStatus("here");
                // The first time: the map moves to you
                if (first) {
                    first = false;
                    setCamera((current) => ({ zoom: Math.max(current.zoom, FOUND_ZOOM), cx: x, cy: y }));
                }
            },
            (error) => {
                setHere(null);
                setLocationStatus(error.code === 1 ? "denied" : "unavailable");
                setFollowing(false);
            },
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
        );
        return () => gps.clearWatch(watch);
    }, [following]);
    function toggleLocation() {
        if (following) {
            setFollowing(false);
            setHere(null);
            setLocationStatus(null);
        } else {
            setFollowing(true);
        }
    }

    useDialog(true, closeRef, {
        // (Escape: a pop-up looks after itself; then reporting, the card, the map)
        onClose: () => {
            if (issueDialog) return;
            if (reporting) setReporting(null);
            else if (pickedIssue) closeIssueCard();
            else if (picked) closeCard();
            else onClose();
        },
        // (typing in a pop-up isn't moving the map)
        onKeyDown: (event) => !issueDialog && map.onKeyDown(event),
    });

    useEffect(() => {
        let cancelled = false;
        loadMap()
            .then((doc) => !cancelled && setMarkup(wholeMap(doc)))
            .catch(() => !cancelled && setMarkup(null));
        return () => {
            cancelled = true;
        };
    }, []);

    // The drawing's edges, with a little room around them, once it's on the
    // page (tests have no layout: the whole page)
    useLayoutEffect(() => {
        const svg = svgRef.current;
        if (!svg?.getBBox) return;
        const box = svg.getBBox();
        if (!box.width || !box.height) return;
        const pad = Math.max(box.width, box.height) * MARGIN;
        const drawn = { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
        setBounds(drawn);
    }, [markup]);

    // Where it starts, once the drawing and the view have been measured: the
    // whole map. Phones (a full-screen pop-up, taller than the map's shape):
    // the map filling the screen top to bottom, a little of each side off
    // screen (zoom out or Whole Map for all of it).
    const started = useRef(false);
    useEffect(() => {
        if (started.current || bounds === PAGE || size.width <= 1) return;
        started.current = true;
        const shape = size.width / size.height;
        const fill = window.matchMedia?.(PHONE).matches;
        const zoom = fill
            ? Math.max(bounds.width, bounds.height * shape) / Math.min(bounds.width, bounds.height * shape)
            : 1;
        setCamera({ ...wholeOf(bounds), zoom: Math.min(zoom, MAX_ZOOM) });
    }, [bounds, size]);

    // The places on the map: their shapes marked (data-place: the place's
    // id) so they can be tapped; everything else lets taps through to them.
    // Not their names written on the map (text, or a group of text, often
    // labelled the same, e.g. "Camelot troop"): a tap on a name goes through
    // to the shape under it. An introcage's airlock ("<introcage> airlock")
    // is part of it: tapped, it's the introcage (data-airlock: not picked
    // out). Not shapes in a hidden layer (the old gate boxes).
    useLayoutEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        for (const el of svg.querySelectorAll("*")) {
            if (el.closest("text") || el.querySelector("text") || el.closest('[style*="display:none"]')) continue;
            const label = inkscapeLabel(el) ?? "";
            const airlock = label.endsWith(AIRLOCK) && labels.get(label.slice(0, -AIRLOCK.length));
            const place = labels.get(label) ?? (airlock && isInside(airlock) ? airlock : null);
            if (!place) continue;
            el.setAttribute("data-place", place.id);
            if (place === airlock) el.setAttribute("data-airlock", "");
        }
    }, [markup, labels]);

    // The tapped place picked out with a glow (all its shapes: some
    // introcages have two). An introcage's or area's boxes are drawn again on
    // top of everything while it's picked: in the map file they're under the
    // enclosures and icons, which would hide most of the glow. (Not an
    // enclosure: it'd cover its own name, boxes and icons.)
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg || !picked) return;
        const shapes = [...svg.querySelectorAll("[data-place]:not([data-airlock])")].filter(
            (el) => el.getAttribute("data-place") === String(picked.id)
        );
        if (!shapes.length) return;
        if (!isInside(picked) || !svg.getScreenCTM) {
            shapes.forEach((el) => el.classList.add("is-picked"));
            return () => shapes.forEach((el) => el.classList.remove("is-picked"));
        }
        // Each copy placed as its original is: its parent's transform, in
        // the map's own units
        const toMap = svg.getScreenCTM().inverse();
        const lifted = document.createElementNS(SVG, "g");
        lifted.setAttribute("class", "WholeMap-lifted is-picked");
        for (const el of shapes) {
            const m = toMap.multiply(el.parentNode.getScreenCTM());
            const holder = document.createElementNS(SVG, "g");
            holder.setAttribute("transform", `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`);
            const copy = el.cloneNode(true);
            copy.removeAttribute("data-place");
            holder.appendChild(copy);
            lifted.appendChild(holder);
        }
        svg.appendChild(lifted);
        return () => lifted.remove();
    }, [picked, markup]);

    // The place whose shape is nearest a tap (screen pixels), or null
    function nearestPlace(x, y) {
        let best = null;
        let bestDistance = Infinity;
        for (const el of svgRef.current?.querySelectorAll("[data-place]") ?? []) {
            if (el.closest(".WholeMap-lifted")) continue;
            const box = el.getBoundingClientRect();
            const distance = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
            const place = enclosures.find((e) => e.id === Number(el.getAttribute("data-place")));
            if (place && distance < bestDistance) {
                best = place;
                bestDistance = distance;
            }
        }
        return best;
    }

    // A tap: reporting, the spot; a pin, its card; or the place under it (or
    // none: the card goes)
    function tapAt(x, y) {
        const shape = document.elementFromPoint?.(x, y)?.closest?.("[data-place]");
        const id = shape ? Number(shape.getAttribute("data-place")) : null;
        const place = enclosures.find((e) => e.id === id);
        const box = viewRef.current?.getBoundingClientRect();
        if (reporting) {
            if (!box?.width) return;
            const guess = place ? null : nearestPlace(x, y);
            setReporting({
                point: [view.x + ((x - box.left) / box.width) * view.width, view.y + ((y - box.top) / box.height) * view.height],
                place: issuePlace(place ?? guess, enclosures),
                nearby: !place && Boolean(guess),
            });
            return;
        }
        const pin = box ? pinAt(pins, x - box.left, y - box.top, view, { width: box.width, height: box.height }) : null;
        if (pin) {
            setPicked(null);
            setLeaving(false);
            setIssueLeaving(false);
            setPickedIssue(pin);
            return;
        }
        closeIssueCard();
        if (!place) return closeCard();
        // (another place: its card slides in, even if one was leaving)
        setLeaving(false);
        setPicked(place);
    }

    const card = picked && placeCard(picked, enclosures, monkeys);
    // (one screen pixel, in the map's units)
    const pinScale = view.width / size.width;
    const issueCardPlace = pickedIssue && enclosures.find((e) => e.id === pickedIssue.enclosureId);
    const issueDraft = reporting?.point ?? null;

    return createPortal(
        <div
            className="MapPopup WholeMap"
            role="dialog"
            aria-modal="true"
            aria-labelledby="WholeMap-title"
            // (the pop-up takes the drawing's shape: see WholeMap.css)
            style={{ "--map-aspect": bounds.width / bounds.height }}
        >
            <div className="MapPopup-overlay" onClick={onClose} />
            <div className="MapPopup-window WholeMap-window">
                <div className="MapPopup-header WholeMap-header">
                    <h2 id="WholeMap-title">Sanctuary Map</h2>
                    {/* Zoom Out, the slider, Zoom In, Whole Map (once the
                        map is in). The slider goes up in equal steps of
                        how many times bigger, so it feels even all the way */}
                    {markup && (
                        <div className="WholeMap-tools">
                            <MapZoom
                                map={map}
                                reset={() => setCamera(wholeOf(bounds))}
                                resetLabel="Whole Map"
                                atReset={camera.zoom === 1}
                            />
                        </div>
                    )}
                    <CloseButton className="MapPopup-close" ref={closeRef} onClick={onClose} />
                </div>
                {markup ? (
                    <div className="WholeMap-area">
                        <div
                            className="WholeMap-view"
                            ref={viewRef}
                            {...map.pointerHandlers}
                        >
                            <svg
                                ref={svgRef}
                                viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
                                // (the tapped place's glow: 5 screen pixels, in map units)
                                style={{ "--glow": `${(5 * view.width) / size.width}px` }}
                                role="img"
                                aria-label="The whole sanctuary map"
                                dangerouslySetInnerHTML={{ __html: markup }}
                            />
                            {/* You: a blue dot (the same size at any zoom), in a
                                pale circle as wide as how sure the phone is */}
                            {here && (
                                <svg
                                    className="WholeMap-here"
                                    viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
                                    aria-hidden="true"
                                >
                                    <circle
                                        className="WholeMap-hereAccuracy"
                                        cx={here.x}
                                        cy={here.y}
                                        r={here.accuracy * UNITS_PER_METRE}
                                    />
                                    <circle
                                        className="WholeMap-hereDot"
                                        cx={here.x}
                                        cy={here.y}
                                        r={(7 * view.width) / size.width}
                                        strokeWidth={(2.5 * view.width) / size.width}
                                    />
                                </svg>
                            )}
                            {/* Maintenance issues: pins, the same size at any zoom
                                (tapped through the map: see tapAt) */}
                            {(pins.length > 0 || issueDraft) && (
                                <svg
                                    className="WholeMap-here WholeMap-pins"
                                    viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
                                    aria-hidden="true"
                                >
                                    {!reporting &&
                                        pins.map((issue) => (
                                            <g
                                                key={issue.id}
                                                data-issue={issue.id}
                                                className={`WholeMap-pin${issue.urgent ? " is-urgent" : ""}${pickedIssue?.id === issue.id ? " is-picked-pin" : ""}`}
                                                transform={`translate(${issue.mapX} ${issue.mapY}) scale(${pinScale})`}
                                            >
                                                <path d={PIN_PATH} />
                                                {issue.urgent ? (
                                                    <path className="WholeMap-pinMark" d="M-1.6-27H1.6L1-20H-1ZM-1.7-17.5A1.7 1.7 0 1 0 1.7-17.5A1.7 1.7 0 1 0-1.7-17.5Z" />
                                                ) : (
                                                    <circle className="WholeMap-pinMark" cy={-21} r={4} />
                                                )}
                                            </g>
                                        ))}
                                    {issueDraft && (
                                        <g
                                            className="WholeMap-pin is-draft"
                                            transform={`translate(${issueDraft[0]} ${issueDraft[1]}) scale(${pinScale})`}
                                        >
                                            <path d={PIN_PATH} />
                                            <circle className="WholeMap-pinMark" cy={-21} r={4} />
                                        </g>
                                    )}
                                </svg>
                            )}
                        </div>
                        {/* What My Location is doing, when there's no dot */}
                        <p className={`WholeMap-location${canIssues ? " has-issues" : ""}`} role="status">
                            {LOCATION_MESSAGES[locationStatus] ?? ""}
                        </p>
                        {/* My Location: a round button floating on the map,
                            bottom right where a thumb finds it (as on Google
                            and Apple Maps); blue while it's following you */}
                        <button
                            type="button"
                            className={`WholeMap-locate${locationStatus === "finding" ? " is-finding" : ""}`}
                            onClick={toggleLocation}
                            aria-pressed={following}
                            aria-label="My Location"
                            title="My Location"
                        >
                            <IconCurrentLocation size={24} stroke={2} aria-hidden="true" />
                        </button>
                        {/* Staff: Add Job, and Issues to show or hide the
                            pins, bottom left */}
                        {canIssues && !reporting && (
                            <div className="WholeMap-issueTools">
                                <button
                                    type="button"
                                    className="Modal-edit is-action"
                                    onClick={() => {
                                        closeIssueCard();
                                        closeCard();
                                        setReporting({ point: null, place: null, nearby: false });
                                    }}
                                >
                                    <IconMapPinExclamation size={18} aria-hidden="true" />
                                    Add Job
                                </button>
                                {/* The pins: an eye, crossed out while they're hidden */}
                                <button
                                    type="button"
                                    className="Modal-edit is-soft is-icon WholeMap-issueToggle"
                                    aria-pressed={pinsOn}
                                    aria-label={`${pinsOn ? "Hide" : "Show"} Jobs (${issues.length})`}
                                    title={`${pinsOn ? "Hide" : "Show"} Jobs (${issues.length})`}
                                    onClick={() => {
                                        setPinsOn((on) => !on);
                                        closeIssueCard();
                                    }}
                                >
                                    {pinsOn ? <IconEye size={18} aria-hidden="true" /> : <IconEyeOff size={18} aria-hidden="true" />}
                                    {issues.length > 0 && (
                                        <span
                                            className={`WholeMap-issueCount${issues.some((i) => i.urgent) ? " is-urgent" : ""}`}
                                            aria-hidden="true"
                                        >
                                            {issues.length}
                                        </span>
                                    )}
                                </button>
                            </div>
                        )}
                        {/* Reporting: where it's up to */}
                        {reporting && (
                            <div className="WholeMap-reporting" role="status">
                                <p>
                                    {reporting.point ? (
                                        <>
                                            <b>{reporting.place ? fullName(reporting.place.name) : "Pin placed"}</b>
                                            {reporting.nearby && " (nearest)"}
                                            <br />
                                            Tap again to move the pin.
                                        </>
                                    ) : (
                                        "Tap the map where the job is."
                                    )}
                                </p>
                                <div>
                                    {reporting.point && (
                                        <button type="button" className="Modal-edit is-confirm" onClick={() => setIssueDialog("report")}>
                                            Continue
                                        </button>
                                    )}
                                    <button type="button" className="Modal-edit is-cancel" onClick={() => setReporting(null)}>
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}
                        {/* The tapped pin: what's wrong, who said, Job Done */}
                        {pickedIssue && (
                            <div className="WholeMap-cardSpot">
                                <div
                                    key={pickedIssue.id}
                                    className={`WholeMap-card WholeMap-issueCard${pickedIssue.urgent ? " is-urgent" : ""}${issueLeaving ? " is-leaving" : ""}`}
                                    role="region"
                                    aria-label={`Job: ${pickedIssue.details}`}
                                >
                                    {pickedIssue.urgent && <UrgentBadge />}
                                    <div className="WholeMap-cardText">
                                        <h3>{issueCardPlace ? fullName(issueCardPlace.name) : "Issue"}</h3>
                                        <p className="WholeMap-issueDetails">{pickedIssue.details}</p>
                                        <IssuePhotos paths={pickedIssue.photoPaths} />
                                        <p className="WholeMap-cardCount">
                                            {reportedWords(pickedIssue)}
                                            {isWaiting(pickedIssue) && <WaitingBadge />}
                                        </p>
                                        <div className="WholeMap-issueButtons">
                                            <button type="button" className="Modal-edit is-confirm" onClick={() => setIssueDialog("fix")}>
                                                Job Done
                                            </button>
                                            <AddPhotosButton
                                                issue={pickedIssue}
                                                onAdded={(changed) => {
                                                    setPickedIssue(changed);
                                                    setIssues((list) => list.map((i) => (i.id === changed.id ? changed : i)));
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="WholeMap-cardClose"
                                        onClick={closeIssueCard}
                                        aria-label="Close the job"
                                        title="Close"
                                    >
                                        <IconChevronLeft size={20} stroke={2} aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        )}
                        {/* The tapped place: its photo, name, what it is,
                            and the way to its page */}
                        {card && (
                            <div className="WholeMap-cardSpot">
                                {/* (keyed: another place's card slides in afresh) */}
                                <div
                                    key={picked.id}
                                    className={`WholeMap-card${leaving ? " is-leaving" : ""}`}
                                    role="region"
                                    aria-label={card.name}
                                >
                                    {card.photo ? (
                                        <img
                                            className="WholeMap-cardPhoto"
                                            src={thumbUrl(card.photo)}
                                            alt=""
                                            crossOrigin="anonymous"
                                            onError={fallbackTo(card.photo)}
                                        />
                                    ) : (
                                        <span className="WholeMap-cardPhoto is-empty" aria-hidden="true">
                                            <IconMap2 size={24} stroke={1.5} />
                                        </span>
                                    )}
                                    <div className="WholeMap-cardText">
                                        <h3>
                                            <PlaceName name={card.name} />
                                        </h3>
                                        <p>{card.kind}</p>
                                        {/* (a building: no monkeys, no page of its own) */}
                                        {card.count != null && (
                                            <>
                                                <p className="WholeMap-cardCount">
                                                    {card.count} {card.count === 1 ? "monkey" : "monkeys"}
                                                </p>
                                                <a className="WholeMap-cardLink" href={enclosureHash(picked)} onClick={onClose}>
                                                    Open Page
                                                    <IconArrowRight size={16} aria-hidden="true" />
                                                </a>
                                            </>
                                        )}
                                    </div>
                                    {/* Closes it: a chevron back the way it came */}
                                    <button
                                        type="button"
                                        className="WholeMap-cardClose"
                                        onClick={closeCard}
                                        aria-label={`Close ${card.name}`}
                                        title="Close"
                                    >
                                        <IconChevronLeft size={20} stroke={2} aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="SanctuaryMap is-empty WholeMap-area" aria-busy={markup === undefined}>
                        <IconMap2 size={36} stroke={1.5} aria-hidden="true" />
                        <span>{markup === undefined ? "Loading the map…" : "Couldn't load the map. Please try again."}</span>
                    </div>
                )}
            </div>
            {issueDialog === "report" && (
                <IssueReportDialog
                    enclosures={enclosures}
                    start={reporting}
                    onSaved={(issue) => {
                        setIssues((list) => openIssues([issue, ...list]));
                        setPinsOn(true);
                        setIssueDialog(null);
                        setReporting(null);
                    }}
                    onCancel={() => setIssueDialog(null)}
                />
            )}
            {issueDialog === "fix" && pickedIssue && (
                <IssueFixDialog
                    issue={pickedIssue}
                    enclosures={enclosures}
                    onDone={({ issue }) => {
                        setIssues((list) => list.filter((i) => i.id !== issue.id));
                        setIssueDialog(null);
                        setPickedIssue(null);
                    }}
                    onCancel={() => setIssueDialog(null)}
                />
            )}
        </div>,
        document.body
    );
}

export default WholeMap;
