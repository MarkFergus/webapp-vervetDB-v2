// The Morning Brief page (Admin Dashboard → Morning Brief, #admin/brief):
// each admin's own settings (report-options.sql), and today's brief as
// they're ticked
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MorningBrief from "./MorningBrief";
import { emailMorningBrief, loadBriefSettings, saveBriefSettings } from "./morningBriefData";

const ME = { id: "admin-1", email: "me@example.com" };
vi.mock("./auth", () => ({ useAuth: () => ({ user: ME }) }));
vi.mock("./morningBriefData", () => ({
    loadMorningBrief: vi.fn(async () => ({
        title: "Morning Brief · Thu 5 Nov",
        allClear: false,
        sections: [
            {
                id: "monitoring",
                title: "Monitoring",
                groups: [
                    { id: "must_see", title: "Must See", lines: [{ text: "Malawi (Gismo): not seen in 2 sessions", alert: true }] },
                    { id: "camelot", title: "Camelot: Must See", lines: [{ text: "Not seen in 2 sessions: Merlin" }] },
                ],
            },
            { id: "good_to_know", title: "Good To Know (Last 24 Hours)", groups: [{ id: "arrived", title: "Arrived", lines: [{ text: "Pip" }] }] },
        ],
    })),
    loadBriefSettings: vi.fn(async () => null),
    saveBriefSettings: vi.fn(async () => {}),
    emailMorningBrief: vi.fn(async () => {}),
}));

afterEach(() => vi.clearAllMocks());

const briefCard = async () => within(await screen.findByRole("region", { name: "Morning Brief" }));

test("off to start with; once on, everything ticked but Camelot: Must See, and the brief without it", async () => {
    const user = userEvent.setup();
    render(<MorningBrief />);
    expect(await screen.findByText("me@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "On" }));
    expect(screen.getByText(/^Next email: (today|tomorrow) at 06:50$/)).toBeInTheDocument();
    const monitoring = screen.getByRole("group", { name: "Monitoring: what's included" });
    expect(within(monitoring).getByRole("checkbox", { name: "Camelot: Must See" })).not.toBeChecked();
    expect(within(monitoring).getByRole("checkbox", { name: "Must See" })).toBeChecked();
    const card = await briefCard();
    expect(card.getByText(/^Malawi/)).toBeInTheDocument();
    expect(card.queryByText(/Merlin/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saveBriefSettings).toHaveBeenCalledWith("admin-1", {
        enabled: true,
        sections: ["to_do", "monitoring", "medical", "baby_care", "deworming", "maintenance", "good_to_know"],
        hidden: ["monitoring/camelot"],
    });
    expect(await screen.findByRole("button", { name: "Saved!" })).toBeInTheDocument();
});

test("Camelot ticked: in the brief; a section unticked: out of it, and its groups greyed out", async () => {
    const user = userEvent.setup();
    render(<MorningBrief />);
    const monitoring = await screen.findByRole("group", { name: "Monitoring: what's included" });
    await user.click(within(monitoring).getByRole("checkbox", { name: "Camelot: Must See" }));
    const card = await briefCard();
    expect(card.getByText(/Merlin/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Good To Know" }));
    expect(card.queryByText("Pip")).toBeNull();
    const good = screen.getByRole("group", { name: "Good To Know: what's included" });
    expect(within(good).getByRole("checkbox", { name: "Arrived" })).toBeDisabled();
});

test("your saved settings; Email Me waits until changes are saved", async () => {
    loadBriefSettings.mockResolvedValueOnce({ enabled: true, sections: ["monitoring"], hidden: [] });
    const user = userEvent.setup();
    render(<MorningBrief />);
    expect(await screen.findByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
    const card = await briefCard();
    expect(card.getByText(/Merlin/)).toBeInTheDocument();
    expect(card.queryByText("Pip")).toBeNull();
    await user.click(card.getByRole("button", { name: "Email Me" }));
    expect(emailMorningBrief).toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox", { name: "Medical" }));
    expect(card.getByRole("button", { name: "Email Me" })).toBeDisabled();
    expect(card.getByText("Save your settings first to email this brief.")).toBeInTheDocument();
});

test("before report-options.sql is run: says so", async () => {
    loadBriefSettings.mockRejectedValueOnce(new Error("Morning Brief settings aren't ready yet: supabase/report-options.sql needs to be run."));
    render(<MorningBrief />);
    expect(await screen.findByText(/report-options\.sql needs to be run/)).toBeInTheDocument();
    // (today's brief still shown)
    expect((await briefCard()).getByText(/^Malawi/)).toBeInTheDocument();
});
