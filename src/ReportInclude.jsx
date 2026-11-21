import { groupKey, toggled } from "./reportOptions";
import "./WeeklyReports.css";

// A report email's Include list (Morning Brief and Weekly Reports settings):
// each section's tick box, and under it a small list of its groups' tick
// boxes (greyed out while the section's not ticked).
//   sections: [{ id, title, sub?, groups: [{ id, title }] }]
//   value: { sections (ids ticked), hidden (groupKeys left out) }
//   onChange({ sections, hidden })

export default function ReportInclude({ sections, value, onChange, label = "Include" }) {
    const order = sections.map((s) => s.id);
    const keys = sections.flatMap((s) => s.groups.map((g) => groupKey(s.id, g.id)));
    const toggleSection = (id) => onChange({ ...value, sections: toggled(value.sections, id, order) });
    const toggleGroup = (key) => onChange({ ...value, hidden: toggled(value.hidden, key, keys) });
    return (
        <fieldset className="Weekly-include">
            <legend>{label}</legend>
            {sections.map((s) => {
                const on = value.sections.includes(s.id);
                return (
                    <div key={s.id} className="Weekly-option">
                        <label className="Weekly-section">
                            <input type="checkbox" checked={on} onChange={() => toggleSection(s.id)} />
                            <span>
                                <b>{s.title}</b>
                                {s.sub && <span className="Weekly-sub">{s.sub}</span>}
                            </span>
                        </label>
                        <div className="Weekly-subTicks" role="group" aria-label={`${s.title}: what's included`}>
                            {s.groups.map((g) => {
                                const key = groupKey(s.id, g.id);
                                return (
                                    <label key={key} className={on ? undefined : "is-off"}>
                                        <input
                                            type="checkbox"
                                            disabled={!on}
                                            checked={!value.hidden.includes(key)}
                                            onChange={() => toggleGroup(key)}
                                        />
                                        {g.title}
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                );
            })}
        </fieldset>
    );
}
