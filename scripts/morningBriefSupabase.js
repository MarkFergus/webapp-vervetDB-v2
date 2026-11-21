// The Morning Brief function's database connection, in place of
// src/supabase.js: Supabase gives its functions these two values itself. The
// key never leaves Supabase, and isn't in this repository.
import { createClient } from "npm:@supabase/supabase-js@2";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
export const supabase = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
});

// (as src/supabase.js has them for the website's sign-ins: the function has
// none, so a sign-in never runs out and there's nothing to wait for)
export const isExpiredSignIn = () => false;
export async function signInRenewed() {}
