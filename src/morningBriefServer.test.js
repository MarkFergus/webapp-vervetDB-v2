// The Morning Brief's email function (scripts/morningBriefServer.js): one
// brief, worked out once, sent to each admin it's due for as their own
// settings have it
import { supabase } from "./supabase";
import { handle } from "../scripts/morningBriefServer";

vi.mock("./morningBriefData", () => ({
    loadMorningBrief: vi.fn(async () => ({
        title: "Morning Brief · Thu 5 Nov",
        allClear: false,
        sections: [
            {
                id: "monitoring",
                title: "Monitoring",
                groups: [
                    { id: "must_see", title: "Must See", lines: [{ text: "Malawi: not seen", alert: true }] },
                    { id: "camelot", title: "Camelot: Must See", lines: [{ text: "Not seen in 2 sessions: Merlin" }] },
                ],
            },
        ],
    })),
}));

afterEach(() => vi.restoreAllMocks());

test("each admin due gets theirs: Camelot only for whoever ticked it", async () => {
    const sent = [];
    vi.spyOn(supabase, "rpc").mockImplementation(async (name, args) => {
        if (name === "morning_briefs_due") {
            return {
                data: [
                    { person: "a", kind: "daily", sections: ["monitoring"], hidden: ["monitoring/camelot"] },
                    { person: "b", kind: "test", sections: ["monitoring"], hidden: [] },
                ],
                error: null,
            };
        }
        sent.push(args);
        return { data: true, error: null };
    });
    const response = await handle();
    expect(await response.json()).toEqual({ message: "Sent 2" });
    expect(sent.map((s) => [s.person, s.brief_kind])).toEqual([
        ["a", "daily"],
        ["b", "test"],
    ]);
    expect(sent[0].body_text).not.toContain("Merlin");
    expect(sent[1].body_text).toContain("Merlin");
});

test("nobody due: nothing worked out or sent", async () => {
    const rpc = vi.spyOn(supabase, "rpc").mockResolvedValue({ data: [], error: null });
    const response = await handle();
    expect(await response.json()).toEqual({ message: "Not due" });
    expect(rpc).toHaveBeenCalledTimes(1);
});
