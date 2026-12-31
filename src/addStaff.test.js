// Add Staff's steps on the server (supabase/functions/add-staff/addStaff.js)
import { addStaff } from "../supabase/functions/add-staff/addStaff.js";

const SITE = "https://vervetdb.com/";
const BODY = { name: " Sam  Smith ", email: " Sam@Example.com ", role: "limited" };

// steps: what was asked for, in order. fail: { step: error }
function setup({ isAdmin = true, fail = {} } = {}) {
    const steps = [];
    const answer = (step, data = null) => {
        steps.push(step[0]);
        return Promise.resolve(fail[step[0]] ? { data: null, error: fail[step[0]] } : { data, error: null });
    };
    const caller = { rpc: vi.fn((name) => answer([name], name === "is_admin" ? isAdmin : null)) };
    const admin = {
        createUser: vi.fn(() => answer(["create"], { user: { id: "new-1" } })),
        inviteUserByEmail: vi.fn(() => answer(["invite"], {})),
        deleteUser: vi.fn(() => answer(["delete"], {})),
    };
    return { steps, caller, admin, add: (body = BODY) => addStaff({ caller, admin, body, site: SITE }) };
}
beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

test("the account, its user type and name, and only then the email", async () => {
    const { steps, caller, admin, add } = setup();
    expect(await add()).toEqual({ status: 200, body: { userId: "new-1" } });
    expect(steps).toEqual(["is_admin", "create", "set_staff_role", "set_staff_name", "invite"]);
    expect(admin.createUser).toHaveBeenCalledWith({ email: "sam@example.com", email_confirm: false });
    expect(caller.rpc).toHaveBeenCalledWith("set_staff_role", { target: "new-1", new_role: "limited" });
    expect(caller.rpc).toHaveBeenCalledWith("set_staff_name", { target: "new-1", new_name: "Sam Smith" });
    expect(admin.inviteUserByEmail).toHaveBeenCalledWith("sam@example.com", { redirectTo: SITE });
});

test("not an admin, or the check failing: nothing's made", async () => {
    for (const options of [{ isAdmin: false }, { isAdmin: null }, { fail: { is_admin: { message: "bad sign-in" } } }]) {
        const { steps, add } = setup(options);
        expect((await add()).status).toBe(403);
        expect(steps).toEqual(["is_admin"]);
    }
});

test("nothing's made without a name, a proper email and a user type; never an admin", async () => {
    for (const change of [{ name: "  " }, { name: "x".repeat(81) }, { email: "sam" }, { email: "" }, { role: "admin" }, { role: undefined }]) {
        const { steps, add } = setup();
        expect((await add({ ...BODY, ...change })).status).toBe(400);
        expect(steps).toEqual(["is_admin"]);
    }
    expect((await setup().add(null)).status).toBe(400);
});

test("an email that has an account already: says so, and that account's left alone", async () => {
    const { steps, add } = setup({ fail: { create: { code: "email_exists", message: "" } } });
    const result = await add();
    expect(result.status).toBe(409);
    expect(result.body.error).toMatch(/already has an account/);
    expect(steps).toEqual(["is_admin", "create"]);
});

test("a later step failing: the new account's removed, so it can be tried again", async () => {
    for (const [step, error, message] of [
        ["set_staff_role", { message: "no" }, /user type/],
        ["set_staff_name", { code: "PGRST202" }, /staff-names\.sql/],
        ["invite", { status: 429 }, /Too many emails/],
        ["invite", { status: 500 }, /Couldn't send the invitation/],
    ]) {
        const { steps, admin, add } = setup({ fail: { [step]: error } });
        expect((await add()).body.error).toMatch(message);
        expect(steps.at(-1)).toBe("delete");
        expect(admin.deleteUser).toHaveBeenCalledWith("new-1");
    }
    const stuck = await setup({ fail: { invite: { status: 500 }, delete: { message: "no" } } }).add();
    expect(stuck.body.error).toMatch(/delete it in Supabase/);
});
