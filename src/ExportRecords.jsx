import { useEffect, useState } from "react";
import { IconFileSpreadsheet } from "@tabler/icons-react";
import { loadExport } from "./exportData";
import { EXPORT_SHEETS, exportFileName, exportLists, exportSummary, exportTitle, exportYears } from "./exportRules";
import { longDate } from "./intakeReport";
import { downloadBlob } from "./canvasHelpers";
import "./Modal.css"; // the buttons
import "./MonkeyIntake.css";
import "./WeeklyReports.css";
import "./ExportRecords.css";

// Export Records (Admin Dashboard → Records, #admin/export): a calendar
// year's records as one Excel file (exportRules.js): a sheet for each tick
// box ticked (all, to start with): the Summary first, then the lists, each
// with how many records it has. The Summary's numbers on the page too.

// The tick boxes: the Summary, then each list
const OPTIONS = [{ id: "summary", sheet: "Summary" }, ...EXPORT_SHEETS];

// (loaded once the page opens, so a tap downloads straight away)
const loadExcel = () => import("./exportExcel");

export default function ExportRecords() {
    const years = exportYears();
    const [year, setYear] = useState(years[0]);
    // null (loading), { lists, summary } or { problem }
    const [state, setState] = useState(null);
    const [chosen, setChosen] = useState(OPTIONS.map((s) => s.id));
    const [making, setMaking] = useState(false);
    const [problem, setProblem] = useState(null);

    useEffect(() => {
        let current = true;
        setState(null);
        loadExport(year)
            .then((data) => {
                if (!current) return;
                const lists = exportLists(year, data);
                setState({ lists, summary: exportSummary(year, lists, data) });
            })
            .catch((error) => current && setState({ problem: error.message }));
        return () => {
            current = false;
        };
    }, [year]);

    useEffect(() => {
        loadExcel().catch(() => {});
    }, []);

    const toggle = (id) => setChosen((list) => OPTIONS.map((s) => s.id).filter((s) => (s === id ? !list.includes(id) : list.includes(s))));

    async function download() {
        setMaking(true);
        setProblem(null);
        try {
            const { exportExcel } = await loadExcel();
            const lists = state.lists.filter((l) => chosen.includes(l.id));
            downloadBlob(await exportExcel(lists, chosen.includes("summary") ? state.summary : null, year, longDate(new Date())), exportFileName(year));
        } catch (error) {
            console.error(error);
            setProblem("Couldn't make the file. Check your internet connection, then try again.");
        } finally {
            setMaking(false);
        }
    }

    const ready = Boolean(state?.lists) && !making && chosen.length > 0;
    const rowsOf = (id) => state?.lists?.find((l) => l.id === id)?.rows.length;
    return (
        <>
            <div className="Intake-bar">
                <label className="Intake-year">
                    <span>Year</span>
                    <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                        {years.map((y) => (
                            <option key={y} value={y}>
                                {y}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            <section className="Admin-card Weekly" aria-label="Sheets">
                <fieldset className="Weekly-include Export-sheets">
                    <legend>Sheets</legend>
                    <div className="Weekly-ticks">
                        {OPTIONS.map((s) => (
                            <label key={s.id}>
                                <input type="checkbox" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} />
                                {s.sheet}
                                {rowsOf(s.id) !== undefined && <span className="Intake-count">{rowsOf(s.id)}</span>}
                            </label>
                        ))}
                    </div>
                </fieldset>
                <div className="Export-download">
                    <button type="button" className="Modal-edit is-blue-outline" disabled={!ready} onClick={download}>
                        <IconFileSpreadsheet size={16} aria-hidden="true" />
                        {making ? "Making…" : "Download Excel"}
                    </button>
                </div>
                {problem && (
                    <p className="Admin-note is-error" role="alert">
                        {problem}
                    </p>
                )}
            </section>
            {state === null ? (
                <p className="Admin-note">Loading…</p>
            ) : state.problem ? (
                <p className="Admin-note is-error" role="alert">
                    {state.problem}
                </p>
            ) : (
                <section className="Admin-card Export-summary" aria-label={`${exportTitle(year)}: Summary`}>
                    <h2>Summary {year}</h2>
                    <div className="Export-groups">
                        {state.summary.map((group) => (
                            <div key={group.title} className="Export-group">
                                <h3 className="Export-groupTitle">{group.title}</h3>
                                <dl>
                                    {group.figures.map(([label, n]) => (
                                        <div key={label} className={`Export-figure${/^\s/.test(label) ? " is-part" : ""}${/^Total|^In minus/.test(label) ? " is-total" : ""}`}>
                                            <dt>{label.trim()}</dt>
                                            <dd>{n}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </>
    );
}
