// A new arrival's Arrival Reason (supabase/arrival-details.sql): its name
// on the page and in the form, in the form's order
export const ARRIVAL_REASONS = {
    orphaned: "Orphaned",
    injured: "Injured",
    confiscated: "Confiscated",
    surrendered: "Surrendered",
    // (born at the sanctuary: supabase/born-here.sql)
    born_here: "Born Here",
};

// Why a Wild monkey (a Bandit) was brought in (wild-status.sql)
export const WILD_REASONS = {
    injured: "Injured",
    vasectomy: "Vasectomy",
};
// Any arrival's reason in words (a monkey's, or a wild rescue's)
export const reasonWord = (reason) => ARRIVAL_REASONS[reason] ?? WILD_REASONS[reason] ?? "";

// The condition they arrived in, Condition Received (arrival-condition.sql)
export const ARRIVAL_CONDITIONS = {
    healthy: "Healthy",
    injured: "Injured",
    sick: "Sick",
};

// Born at the sanctuary: their Arrival Date is their Birth Date (each fills
// in the other in the forms), and the arrival fields that don't fit them
// (Condition Received, Area of Origin) say Not Applicable on
// their Full Profile and are left out of the forms
export const BORN_HERE = "born_here";
export const isBornHere = (reason) => reason === BORN_HERE;
export const NOT_APPLICABLE = "Not Applicable";
