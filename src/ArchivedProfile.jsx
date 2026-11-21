import { useEffect, useState } from "react";
import MonkeyPage from "./MonkeyPage";
import { loadArchivedMonkey } from "./monkeyData";

// An archived monkey's Full Profile for staff, looking only
// (#archived/<name>-<id>): from a list they're in (e.g. Vet Visits). Their
// status banner, details and records, with nothing to change: no Edit, no
// Status Update, no new records. Back: where they came from. (Admins go to
// their page in the Monkey Archive instead: ShowPage.)
//   id: theirs; staff: as MonkeyPage's; places: as MonkeyPage's
export default function ArchivedProfile({ id, staff, inert, places }) {
    // undefined: loading; null: not found (or couldn't be read)
    const [monkey, setMonkey] = useState(undefined);
    useEffect(() => {
        let cancelled = false;
        setMonkey(undefined);
        loadArchivedMonkey(id)
            .then((found) => !cancelled && setMonkey(found))
            .catch(() => !cancelled && setMonkey(null));
        return () => {
            cancelled = true;
        };
    }, [id]);

    if (monkey === undefined) return <p className="ShowPage-loading">Loading…</p>;
    // (back where they came from; opened on its own: the monkey list)
    const back = {
        href: "#",
        label: "Back",
        onClick: () => (window.history.length > 1 ? window.history.back() : window.location.assign("#")),
    };
    return (
        <MonkeyPage
            monkey={monkey}
            // (looking only: nothing to add or change)
            staff={staff && { ...staff, canAdd: false, readOnly: true }}
            back={back}
            inert={inert}
            places={places}
        />
    );
}
