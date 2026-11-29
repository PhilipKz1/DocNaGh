import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { laterOf } from "@/lib/billing";

type PaymentInput = {
  clinicId: string;
  method: "paddle" | "momo" | "bank_transfer" | "other";
  amountMinor: number;
  currency: string;
  reference: string | null;
  paddleTransactionId: string | null;
  periodStart: Date;
  periodEnd: Date;
  recordedBy: string | null;
};

/**
 * Records a payment and extends the clinic's paid_until. Idempotent per
 * Paddle transaction: payments.paddle_transaction_id is unique, so a redelivered
 * webhook (or a webhook racing an admin's "mark as paid") inserts nothing
 * and extends nothing. paid_until only ever moves forward.
 *
 * Returns true if this call recorded the payment, false if it already existed.
 */
export async function recordPayment(input: PaymentInput): Promise<boolean> {
  const supabase = createServiceRoleClient();

  const row = {
    clinic_id: input.clinicId,
    method: input.method,
    amount_minor: input.amountMinor,
    currency: input.currency.toLowerCase(),
    reference: input.reference,
    paddle_transaction_id: input.paddleTransactionId,
    period_start: input.periodStart.toISOString(),
    period_end: input.periodEnd.toISOString(),
    recorded_by: input.recordedBy,
  };

  const { data: inserted, error: insertError } = input.paddleTransactionId
    ? await supabase
        .from("payments")
        .upsert(row, { onConflict: "paddle_transaction_id", ignoreDuplicates: true })
        .select("id")
    : await supabase.from("payments").insert(row).select("id");

  if (insertError) throw new Error(`Failed to record payment: ${insertError.message}`);
  if (!inserted || inserted.length === 0) return false;

  const { data: clinic, error: clinicError } = await supabase
    .from("clinics")
    .select("paid_until")
    .eq("id", input.clinicId)
    .single();
  if (clinicError) throw new Error(`Clinic not found: ${clinicError.message}`);

  const newPaidUntil = laterOf(clinic.paid_until, input.periodEnd).toISOString();
  const { error: updateError } = await supabase
    .from("clinics")
    .update({ paid_until: newPaidUntil })
    .eq("id", input.clinicId);
  if (updateError) throw new Error(`Failed to extend paid_until: ${updateError.message}`);

  await logAuditEvent({
    clinicId: input.clinicId,
    actorType: "system",
    eventType: "payment_recorded",
    metadata: {
      method: input.method,
      amountMinor: input.amountMinor,
      currency: row.currency,
      paddleTransactionId: input.paddleTransactionId,
      paidUntil: newPaidUntil,
      recordedByAdmin: input.recordedBy !== null,
    },
  });

  return true;
}
