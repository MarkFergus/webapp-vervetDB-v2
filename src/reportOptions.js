// What's in a report email (Morning Brief and Weekly Reports settings): the
// sections ticked, and under each one its groups (sub-options), each ticked
// or not. Plain JavaScript with no browser needs (the Morning Brief's email
// uses it on Supabase too).
//   groupKey(sectionId, groupId)   a group's key in `hidden`:
//                                  "monitoring/camelot"
//   trimReport(report, { sections, hidden })   the report with only the
//       sections ticked (all, without `sections`), less the groups hidden.
//       A group's id is its `id`, or else its title (the weekly report's).

export const groupKey = (sectionId, groupId) => `${sectionId}/${groupId}`;

export function trimReport(report, { sections = null, hidden = [] } = {}) {
    return {
        ...report,
        sections: report.sections
            .filter((s) => !sections || sections.includes(s.id))
            .map((s) => ({ ...s, groups: s.groups.filter((g) => !hidden.includes(groupKey(s.id, g.id ?? g.title))) })),
    };
}

// A list with `item` added or taken out, in `order`'s order
export const toggled = (list, item, order) =>
    order.filter((x) => (x === item ? !list.includes(item) : list.includes(x)));
