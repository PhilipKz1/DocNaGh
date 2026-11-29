import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { getBillingState, type BillingState } from "@/lib/billing";

/** Billing state for the caller's clinic (RLS limits the read to their own clinic). */
export async function getClinicBillingState(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clinicId: string
): Promise<BillingState | null> {
  const { data } = await supabase
    .from("clinics")
    .select("trial_ends_at, paid_until")
    .eq("id", clinicId)
    .maybeSingle();
  return data ? getBillingState(data) : null;
}
