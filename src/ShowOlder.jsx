import { useState } from "react";
import { dayText } from "./babyRecords";

// The logs (Microchips, Vasectomies, Injuries Past, Maintenance History,
// Deworming Lists, Monitoring History: #65) show the last 6 months, newest
// first; Show Older adds the 6 months before, again and again, so nothing's
// ever out of reach.
//   useOlder()   { months, since ("2026-05-22"), within(date), older() }
//   <ShowOlder months hidden onOlder />   "Last 6 months" and, while
//       there's more (hidden: how many), Show Older (12)

export const WINDOW_MONTHS = 6;

// The day this many months before today ("2026-05-22" for "2026-11-22")
export function monthsBefore(today, months) {
    const [y, m, d] = today.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1 - months, 1));
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(d, last));
    return start.toISOString().slice(0, 10);
}

export function useOlder(today = dayText(new Date())) {
    const [months, setMonths] = useState(WINDOW_MONTHS);
    const since = monthsBefore(today, months);
    return {
        months,
        since,
        // (no date: shown, so nothing's lost)
        within: (date) => !date || date >= since,
        older: () => setMonths((n) => n + WINDOW_MONTHS),
    };
}

// "12 months" → "1 year", "18 months" → "18 months"
const span = (months) => (months % 12 === 0 ? (months === 12 ? "year" : `${months / 12} years`) : `${months} months`);

export default function ShowOlder({ months, hidden, onOlder }) {
    if (!hidden) return <p className="ShowOlder-note">Showing the last {span(months)}.</p>;
    return (
        <div className="ShowOlder">
            <span className="ShowOlder-note">Showing the last {span(months)}.</span>
            <button type="button" className="Modal-edit is-blue-outline" onClick={onOlder}>
                Show Older ({hidden})
            </button>
        </div>
    );
}
