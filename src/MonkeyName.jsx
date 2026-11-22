import { archivedProfileHash, STATUS_WORDS } from "./monkeyStatus";

// A monkey's name in a records list: plain, or for one who's left
// (archived) a link to their Full Profile (looking only), in blue as Vet
// Visits'. className: the list's own name style.
export default function MonkeyName({ monkey, className = "RecordsPage-name", as: Tag = "span", ...rest }) {
    if (!monkey?.archived) return <Tag className={className} {...rest}>{monkey?.name ?? ""}</Tag>;
    return (
        <a className={`${className} RecordsPage-archivedLink`} href={archivedProfileHash(monkey)} {...rest}>
            {monkey.name}
        </a>
    );
}

// Where they are, or for one who's left their status ("Deceased")
export const leftWords = (monkey) => STATUS_WORDS[monkey.status] ?? "Archived";
