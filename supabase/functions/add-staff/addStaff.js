// Add Staff's steps, apart from the server around them (index.ts), so they
// can be tested (src/addStaff.test.js).
//   caller: the database as the person asking (their own sign-in), so its own
//           rules decide: admins only, and nobody can be made an admin
//   admin:  Supabase's account tools (creating an account and inviting it)
//   body:   { name, email, role }
// → { status, body: { userId } or { error (a message to show) } }

const ROLES = ["editor", "maintenance", "limited"];
const problem = (status, error) => ({ status, body: { error } });

export async function addStaff({ caller, admin, body, site }) {
    const name = String(body?.name ?? "").trim().replace(/\s+/g, " ");
    const email = String(body?.email ?? "").trim().toLowerCase();
    const role = body?.role;

    // First, before anything's said about the rest
    const { data: isAdmin, error: notChecked } = await caller.rpc("is_admin");
    if (notChecked || isAdmin !== true) return problem(403, "Only admins can add staff. Are you still signed in as an admin?");

    if (!name || name.length > 80) return problem(400, "Please give their full name (up to 80 characters).");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return problem(400, "Please check the email address.");
    if (!ROLES.includes(role)) return problem(400, "Please choose a user type.");

    // The account, with nothing sent yet
    const { data, error } = await admin.createUser({ email, email_confirm: false });
    if (error) {
        if (error.code === "email_exists" || /already.*registered/i.test(error.message ?? "")) {
            return problem(409, "That email already has an account. If their invitation ran out, they can use “Forgot Password?” to sign in.");
        }
        console.error("Creating the account failed:", error);
        return problem(500, "Couldn't create the account. Please try again in a moment.");
    }
    const userId = data.user.id;

    // Anything going wrong from here: the new account goes again (only ever
    // the one just made), so it can simply be tried again
    const undo = async (status, message, why) => {
        console.error(message, why);
        const { error: stays } = await admin.deleteUser(userId);
        if (!stays) return problem(status, message);
        console.error("Removing the unfinished account failed:", stays);
        return problem(status, `${message} (Their account was left unfinished: delete it in Supabase first.)`);
    };

    // Their user type and name (a new account starts as an editor), before
    // the email, so they never have more access than they should
    const typed = await caller.rpc("set_staff_role", { target: userId, new_role: role });
    if (typed.error) return undo(500, "Couldn't set their user type, so they weren't added. Please try again.", typed.error);
    const named = await caller.rpc("set_staff_name", { target: userId, new_name: name });
    if (named.error) {
        const message =
            named.error.code === "PGRST202"
                ? "Add Staff isn't ready yet: supabase/staff-names.sql needs to be run."
                : "Couldn't save their name, so they weren't added. Please try again.";
        return undo(500, message, named.error);
    }

    const invited = await admin.inviteUserByEmail(email, { redirectTo: site });
    if (invited.error) {
        const message =
            invited.error.status === 429
                ? "Too many emails have been sent recently, so they weren't added. Please try again in an hour."
                : "Couldn't send the invitation, so they weren't added. Please check the email address and try again.";
        return undo(invited.error.status === 429 ? 429 : 502, message, invited.error);
    }
    return { status: 200, body: { userId } };
}
