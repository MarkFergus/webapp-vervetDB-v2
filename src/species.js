// A monkey's species (supabase/species.sql, bushbabies.sql): its name on the
// page and in the form, in the form's order
export const SPECIES = {
    vervet: "Vervet Monkey",
    samango: "Samango Monkey",
    lesser_bushbaby: "Lesser Bushbaby",
    greater_bushbaby: "Greater Bushbaby",
    // (before bushbabies.sql: one for both; still shown, not offered)
    bush_baby: "Bush Baby",
};
const OLD = ["bush_baby"];

// The form's choices: the old one only for a monkey who still has it
export const speciesChoices = (current) => Object.entries(SPECIES).filter(([key]) => !OLD.includes(key) || key === current);
