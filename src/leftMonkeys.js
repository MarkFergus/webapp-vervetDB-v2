import { useEffect, useState } from "react";
import { loadLeftMonkeys } from "./monkeyData";

// Monkeys who've left (released, deceased, escaped, missing) for history
// lists and season totals, so their records stay as they were (#62): loaded
// once while the app's open. "Now" lists (current injuries, Enter lists,
// alerts) leave them out.
//   useLeftMonkeys(enabled)   [] until loaded (or if they can't be read:
//                             visitors, offline), then them (archived: true)
//   withLeft(monkeys, left)   everyone, for finding a record's monkey

let loading = null;

export function useLeftMonkeys(enabled = true) {
    const [left, setLeft] = useState([]);
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        // (any problem: none, and the page carries on)
        loading ??= Promise.resolve()
            .then(() => loadLeftMonkeys())
            .catch((error) => {
                console.error("Loading the monkeys who've left failed:", error);
                loading = null;
                return [];
            });
        loading.then((list) => !cancelled && setLeft(list));
        return () => {
            cancelled = true;
        };
    }, [enabled]);
    return left;
}

export const withLeft = (monkeys, left) => (left.length ? [...monkeys, ...left.filter((l) => !monkeys.some((m) => m.id === l.id))] : monkeys);

// (tests: start again)
export const forgetLeftMonkeys = () => {
    loading = null;
};
