// Saving your Morning Brief settings: only the columns report-options.sql
// lets the website change are sent (an upsert sets every column sent, so
// one that can't be changed, like user_id, has the whole save refused)
import { readFileSync } from "node:fs";
import { saveBriefSettings } from "./morningBriefData";
import { supabase } from "./supabase";

vi.mock("./supabase", async (original) => ({ ...(await original()), supabase: { from: vi.fn() } }));

test("sends only columns that may be changed, matched on whose they are", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    supabase.from.mockReturnValue({ upsert });
    await saveBriefSettings({ enabled: true, sections: ["to_do"], hidden: ["monitoring/camelot"] });
    expect(supabase.from).toHaveBeenCalledWith("morning_brief_settings");
    const [row, options] = upsert.mock.calls[0];
    expect(row).toEqual({ enabled: true, sections: ["to_do"], hidden_groups: ["monitoring/camelot"] });
    expect(options).toEqual({ onConflict: "user_id" });
    const sql = readFileSync(`${process.cwd()}/supabase/report-options.sql`, "utf8");
    const allowed = sql.match(/update \(([^)]*)\)\s+on public\.morning_brief_settings/)[1].split(", ");
    for (const column of Object.keys(row)) expect(allowed).toContain(column);
});
