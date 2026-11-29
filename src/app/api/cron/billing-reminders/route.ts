import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { dueReminder, getBillingState } from "@/lib/billing";
import { sendEmail, renderBrandedEmail, escapeHtml } from "@/lib/email";
import { getAppUrl } from "@/lib/appUrl";

/**
 * Daily renewal reminders to clinic admins (and the billing contact) before
 * the trial or paid year ends. Same CRON_SECRET auth as the retention job.
 * A billing_reminders row is claimed *before* sending, so overlapping runs
 * can't double-send.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceRoleClient();
  const { data: clinics, error } = await supabase
    .from("clinics")
    .select("id, name, trial_ends_at, paid_until, billing_email, providers(email, role)");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const appUrl = getAppUrl();
  let sent = 0;

  for (const clinic of clinics ?? []) {
    const state = getBillingState(clinic);
    const periodKey = state.periodEndsAt.toISOString();

    const { data: sentRows } = await supabase
      .from("billing_reminders")
      .select("days_before")
      .eq("clinic_id", clinic.id)
      .eq("period_ends_at", periodKey);
    const daysBefore = dueReminder(state, (sentRows ?? []).map((r) => r.days_before));
    if (daysBefore === null) continue;

    const { data: claimed } = await supabase
      .from("billing_reminders")
      .upsert(
        { clinic_id: clinic.id, period_ends_at: periodKey, days_before: daysBefore },
        { onConflict: "clinic_id,period_ends_at,days_before", ignoreDuplicates: true }
      )
      .select("clinic_id");
    if (!claimed || claimed.length === 0) continue;

    const recipients = new Set(
      clinic.providers.filter((p) => p.role === "admin").map((p) => p.email.toLowerCase())
    );
    if (clinic.billing_email) recipients.add(clinic.billing_email.toLowerCase());

    const endDate = state.periodEndsAt.toLocaleDateString("en-GB", { dateStyle: "long" });
    const what = state.status === "trial" ? "free trial" : "yearly subscription";
    const heading =
      state.status === "grace"
        ? `Your MedSwyft subscription has expired`
        : `Your MedSwyft ${what} ends on ${endDate}`;
    const body =
      state.status === "grace"
        ? `<p>The subscription for ${escapeHtml(clinic.name)} ended on ${endDate}. You can keep creating requests until ${state.accessEndsAt.toLocaleDateString("en-GB", { dateStyle: "long" })}; after that, new requests are paused until payment is received. Your existing data stays available.</p>`
        : `<p>The ${what} for ${escapeHtml(clinic.name)} ends on ${endDate}. To keep creating document requests without interruption, please arrange payment of your annual invoice.</p>`;

    for (const to of recipients) {
      await sendEmail({
        to,
        subject: heading,
        html: renderBrandedEmail({
          heading,
          bodyHtml: `${body}<p>You can pay your invoice by card or bank transfer - see the Billing page for details.</p><p style="color:#92400e;font-size:13px;"><strong>Fraud warning:</strong> MedSwyft never changes payment or bank details by email. Only pay using the details on your Paddle invoice or the Billing page in the app. If anyone asks you to pay somewhere else, contact us first.</p>`,
          ctaText: "View billing",
          ctaUrl: `${appUrl}/dashboard/billing`,
        }),
      });
    }
    sent++;
  }

  return NextResponse.json({ clinicsReminded: sent });
}
