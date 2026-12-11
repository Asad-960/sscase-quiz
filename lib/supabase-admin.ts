import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceOrAnonKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Server-only Supabase client (bypasses RLS when SUPABASE_SERVICE_ROLE_KEY is set)
export const supabaseAdmin = createClient(supabaseUrl, serviceOrAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});