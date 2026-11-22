// Export Records as one Excel file (exportRules.js): the Summary first
// (if chosen: summary null leaves it out), then a sheet for each list chosen, in Monkey Intake's look
// (intakeExcel.js). The library is only loaded when a file is made.
import { BAND, HEADING, sheetRows } from "./intakeExcel";
import { exportTitle } from "./exportRules";

const SUBTITLE = "Sanctuary Records";

// The Summary sheet's rows: the title, then each group's heading and its
// figures
export function summaryRows(summary, year, updated) {
    const rows = [
        [{ value: exportTitle(year), fontWeight: "bold", fontSize: 16, columnSpan: 2 }, null],
        [{ value: `Summary · Updated: ${updated}`, fontStyle: "italic", columnSpan: 2 }, null],
    ];
    for (const group of summary) {
        rows.push([null, null]);
        rows.push([
            { value: group.title, fontWeight: "bold", backgroundColor: BAND },
            { value: "Number", fontWeight: "bold", backgroundColor: BAND, align: "right" },
        ]);
        for (const [label, n] of group.figures) {
            const total = /^Total|^In minus/.test(label);
            rows.push([
                { value: label, ...(total ? { fontWeight: "bold" } : {}) },
                { value: n, type: Number, align: "right", ...(total ? { fontWeight: "bold", backgroundColor: HEADING } : {}) },
            ]);
        }
    }
    return rows;
}

// → an .xlsx Blob
export async function exportExcel(lists, summary, year, updated) {
    const { default: writeExcelFile } = await import("write-excel-file/browser");
    return writeExcelFile(
        [
            ...(summary ? [{ sheet: "Summary", data: summaryRows(summary, year, updated), columns: [{ width: 32 }, { width: 10 }] }] : []),
            ...lists.map((list) => ({
                sheet: list.sheet,
                orientation: "landscape",
                data: sheetRows(list, year, updated, { title: exportTitle(year), subtitle: SUBTITLE }),
                columns: list.columns.map((c) => ({ width: Math.round(c.width * 1.3) })),
            })),
        ],
        { fontFamily: "Calibri", fontSize: 11 }
    ).toBlob();
}
