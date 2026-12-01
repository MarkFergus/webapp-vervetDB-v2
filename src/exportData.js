// Everything Export Records needs for a year (admins: monkeys who've left
// too): Monkey Intake's monkeys and notes, Baby Care's places (Orphan
// Arrivals) and Meds & Sickbay's records. A part that
// can't be read: a message to show.
import { supabase } from "./supabase";
import { loadBandits, loadIntake, loadMicrochips, loadVasectomies, loadVetVisits } from "./monkeyData";
import { babyCarePlaces } from "./yearEndData";

export async function loadExport(year) {
    const [intake, enclosures, vetVisits, vasectomies, microchips, bandits] = await Promise.all([
        loadIntake(year),
        supabase.from("enclosures").select("id, name, type, parent_id"),
        loadVetVisits(year),
        loadVasectomies(),
        loadMicrochips(`${year}-01-01`),
        loadBandits(),
    ]);
    if (enclosures.error) throw new Error("Couldn't read the enclosures just now. Please check your connection and try again.");
    return {
        monkeys: intake.monkeys,
        notes: intake.notes,
        rescues: intake.rescues ?? [],
        bandits,
        babyCarePlaces: babyCarePlaces(enclosures.data),
        vetVisits,
        vasectomies,
        microchips,
    };
}
