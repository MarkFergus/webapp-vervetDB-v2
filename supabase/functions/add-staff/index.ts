// Add Staff (Admin Dashboard → Staff Access): makes an account and emails its
// invitation. Creating accounts needs Supabase's secret key, which only
// exists here, given by Supabase itself: never in the app or this repository.
// Admins only: checked by the database, with the sign-in of the person
// asking. Deploy: npm run staff:deploy
import { createClient } from "npm:@supabase/supabase-js@2";
import { addStaff } from "./addStaff.js";

const SITE = "https://vervetdb.com";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const auth = { persistSession: false, autoRefreshToken: false };
const service = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth });

const CORS = {
    "Access-Control-Allow-Origin": SITE,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST",
    "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    // (the app's own public key and the person's sign-in, passed on as they are)
    const apikey = request.headers.get("apikey");
    const Authorization = request.headers.get("Authorization");
    if (!apikey || !Authorization) return json({ error: "Please sign in first." }, 401);
    try {
        const caller = createClient(URL_, apikey, { auth, global: { headers: { Authorization } } });
        const body = await request.json().catch(() => null);
        const result = await addStaff({ caller, admin: service.auth.admin, body, site: `${SITE}/` });
        return json(result.body, result.status);
    } catch (error) {
        console.error("Add Staff failed:", error);
        return json({ error: "Couldn't add them right now. Please try again in a moment." }, 500);
    }
});
