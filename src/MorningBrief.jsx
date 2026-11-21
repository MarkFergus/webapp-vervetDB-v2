import { useEffect, useState } from "react";
import { IconMail } from "@tabler/icons-react";
import { useAuth } from "./auth";
import ReportInclude from "./ReportInclude";
import { emailMorningBrief, loadBriefSettings, loadMorningBrief, saveBriefSettings } from "./morningBriefData";
import { BRIEF_SECTIONS, DEFAULT_BRIEF_SETTINGS, briefFor, nextBriefText } from "./morningBriefRules";
import "./MaintenanceRecordsPage.css";
import "./WeeklyReports.css";

// The Morning Brief (#admin/brief, admins only): your own daily email at
// 06:50, on or off, and what's in it (each section, and the groups in it:
// ReportInclude.jsx). Each admin sets their own; off until they turn it on,
// and then everything but Camelot: Must See. Under it: today's brief, as
// your ticks have it.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export default function MorningBrief() {
    const { user } = useAuth();
    // null while loading; then { brief } or { problem }
    const [state, setState] = useState(null);
    // null: loading; { problem }: couldn't load
    const [saved, setSaved] = useState(null);
    const [form, setForm] = useState(DEFAULT_BRIEF_SETTINGS);
    // null, "saving", "saved" or { problem }
    const [status, setStatus] = useState(null);
    const [sending, setSending] = useState(false);
    // { sent: true } or { problem }
    const [email, setEmail] = useState(null);

    useEffect(() => {
        let cancelled = false;
        loadMorningBrief()
            .then((brief) => !cancelled && setState({ brief }))
            .catch((error) => {
                console.error("Loading the Morning Brief failed:", error);
                if (!cancelled) setState({ problem: "Couldn't load the Morning Brief. Please try again in a moment." });
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const userId = user?.id;
    useEffect(() => {
        if (!userId) return;
        let cancelled = false;
        loadBriefSettings(userId)
            .then((settings) => {
                if (cancelled) return;
                setSaved(settings ?? DEFAULT_BRIEF_SETTINGS);
                setForm(settings ?? DEFAULT_BRIEF_SETTINGS);
            })
            .catch((error) => !cancelled && setSaved({ problem: error.message }));
        return () => {
            cancelled = true;
        };
    }, [userId]);

    const change = (values) => {
        setForm((f) => ({ ...f, ...values }));
        setStatus(null);
        setEmail(null);
    };
    const changed = saved && !saved.problem && !same(form, saved);

    async function save() {
        if (form.enabled && !form.sections.length) return setStatus({ problem: "Please tick at least one section to include." });
        setStatus("saving");
        try {
            await saveBriefSettings(user.id, form);
            setSaved(form);
            setStatus("saved");
        } catch (error) {
            setStatus({ problem: error.message });
        }
    }

    async function send() {
        setSending(true);
        setEmail(null);
        try {
            await emailMorningBrief();
            setEmail({ sent: true });
        } catch (error) {
            setEmail({ problem: error.message });
        } finally {
            setSending(false);
        }
    }

    const settingsCard =
        saved === null ? (
            <p className="Admin-note">Loading…</p>
        ) : saved.problem ? (
            <p className="Admin-note is-error">{saved.problem}</p>
        ) : (
            <section className="Admin-card Weekly" aria-labelledby="Brief-settingsTitle">
                <h2 id="Brief-settingsTitle">Morning Brief Email</h2>
                <p className="Admin-note">
                    Emailed to <b>{user.email}</b> every day at 06:50. Only you see these settings.
                </p>
                <div className="MaintenancePage-types" role="group" aria-label="Morning Brief Email">
                    <button type="button" aria-pressed={!form.enabled} onClick={() => change({ enabled: false })}>
                        Off
                    </button>
                    <button type="button" aria-pressed={form.enabled} onClick={() => change({ enabled: true })}>
                        On
                    </button>
                </div>
                <p className="Weekly-next">{form.enabled ? `Next email: ${nextBriefText()}` : "Off: no emails are sent."}</p>
                <ReportInclude
                    sections={BRIEF_SECTIONS}
                    value={form}
                    onChange={({ sections, hidden }) => change({ sections, hidden })}
                />
                {status?.problem && (
                    <p className="Admin-note is-error" role="alert">
                        {status.problem}
                    </p>
                )}
                <div className="Weekly-actions">
                    {/* Saved! while the settings are as saved; Save once anything changes */}
                    <button
                        type="button"
                        className="Modal-edit is-confirm"
                        disabled={status === "saving"}
                        onClick={() => changed && save()}
                    >
                        {status === "saving" ? "Saving…" : changed ? "Save" : "Saved!"}
                    </button>
                </div>
            </section>
        );

    if (!state) return <>{settingsCard}<p className="Admin-note" role="status">Loading…</p></>;
    if (state.problem) return <>{settingsCard}<p className="Admin-note is-error" role="alert">{state.problem}</p></>;
    // (as your ticks have it, saved or not)
    const brief = briefFor(state.brief, form);
    return (
        <>
            {settingsCard}
            <section className="Admin-card Weekly" aria-label="Morning Brief">
                <h2>{brief.title}</h2>
                {brief.allClear && <p className="Admin-note">All clear ✓</p>}
                {brief.sections.map((section) => (
                    <section key={section.id} className="Weekly-reportSection" aria-label={section.title}>
                        <h4>{section.title}</h4>
                        {section.groups.map((group) => (
                            <div key={group.title} className="Weekly-group">
                                <h5>{group.title}</h5>
                                <ul className="Weekly-lines">
                                    {group.lines.map((line) => (
                                        <li key={line.text} className={line.alert ? "is-alert" : line.toDo ? "is-toDo" : undefined}>
                                            {line.text}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </section>
                ))}
                <div className="Weekly-actions">
                    <button type="button" className="Modal-edit is-soft" disabled={sending || changed} onClick={send}>
                        <IconMail size={16} aria-hidden="true" />
                        Email Me
                    </button>
                </div>
                {changed && <p className="Admin-note">Save your settings first to email this brief.</p>}
                {email?.sent && <p className="Admin-note" role="status">Sent. It should arrive in a minute or so.</p>}
                {email?.problem && <p className="Admin-note is-error" role="alert">{email.problem}</p>}
            </section>
        </>
    );
}
