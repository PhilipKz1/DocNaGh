"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getPaddle, isPaddleConfigured, openInvoices } from "@/lib/paddle";
import { recordPayment } from "@/lib/billingServer";
import { nextPaidPeriod } from "@/lib/billing";
import { logAuditEvent } from "@/lib/audit";

type Result = { error: string | null; message?: string };

const clinicIdSchema = z.string().uuid();
const INVOICE_PAYMENT_TERMS_DAYS = 30;

function revalidate(clinicId: string) {
  revalidatePath("/harbor");
  revalidatePath(`/harbor/clinics/${clinicId}/billing`);
}

export async function updateBillingEmail(_prev: Result, formData: FormData): Promise<Result> {
  await requirePlatformAdmin();
  const clinicId = clinicIdSchema.safeParse(formData.get("clinicId"));
  const email = z.string().trim().toLowerCase().email().safeParse(formData.get("billingEmail"));
  if (!clinicId.success) return { error: "Invalid clinic" };
  if (!email.success) return { error: "Enter a valid email address" };

  const supabase = createServiceRoleClient();
  const { data: clinic, error } = await supabase
    .from("clinics")
    .update({ billing_email: email.data })
    .eq("id", clinicId.data)
    .select("paddle_customer_id")
    .single();
  if (error) return { error: error.message };

  if (clinic.paddle_customer_id && isPaddleConfigured()) {
    try {
      await getPaddle().customers.update(clinic.paddle_customer_id, { email: email.data });
    } catch (err) {
      console.error("[updateBillingEmail] Paddle update failed", err);
      return { error: "Saved here, but Paddle rejected the new email. Update it in the Paddle dashboard." };
    }
  }

  revalidate(clinicId.data);
  return { error: null, message: "Billing email saved." };
}

/**
 * Issues the clinic's first yearly invoice through Paddle (manual collection:
 * the clinic pays by card on Paddle's hosted checkout or by bank transfer to
 * the account printed on the invoice - card details never touch our servers).
 * Once it's paid, Paddle creates a yearly subscription and invoices each
 * renewal automatically. Payment is picked up by the webhook.
 */
const invoiceAddressSchema = z.object({
  clinicId: clinicIdSchema,
  firstLine: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(100),
  region: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
});

export async function sendPaddleInvoice(_prev: Result, formData: FormData): Promise<Result> {
  const { user } = await requirePlatformAdmin();
  const parsed = invoiceAddressSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: "Paddle invoices need the clinic's full address: street, city, region and postal code (GhanaPost digital address)." };
  }
  const { clinicId, ...address } = parsed.data;
  if (!isPaddleConfigured()) return { error: "Paddle isn't configured (PADDLE_API_KEY / PADDLE_PRICE_ID)." };

  const supabase = createServiceRoleClient();
  const { data: clinic, error } = await supabase
    .from("clinics")
    .select("id, name, billing_email, paddle_customer_id, paddle_address_id, paddle_subscription_id")
    .eq("id", clinicId)
    .single();
  if (error || !clinic) return { error: "Clinic not found" };
  if (!clinic.billing_email) return { error: "Set a billing email first." };
  if (clinic.paddle_subscription_id) {
    return { error: "This clinic already has a subscription; Paddle sends each year's invoice automatically." };
  }

  const paddle = getPaddle();
  try {
    let customerId = clinic.paddle_customer_id;
    if (!customerId) {
      const existing = await paddle.customers.list({ email: [clinic.billing_email] }).next();
      customerId =
        existing[0]?.id ??
        (await paddle.customers.create({ email: clinic.billing_email, name: clinic.name })).id;
    }

    // Invoices are legal documents: Paddle requires a full address on
    // manually-collected transactions. Country drives the Ghana tax calculation.
    const addressBody = { countryCode: "GH" as const, ...address };
    const addressId = clinic.paddle_address_id
      ? (await paddle.addresses.update(customerId, clinic.paddle_address_id, addressBody)).id
      : (await paddle.addresses.create(customerId, addressBody)).id;

    const { error: saveError } = await supabase
      .from("clinics")
      .update({ paddle_customer_id: customerId, paddle_address_id: addressId })
      .eq("id", clinic.id);
    if (saveError) return { error: saveError.message };

    if ((await openInvoices(customerId)).length > 0) {
      return { error: "This clinic already has an unpaid invoice in Paddle." };
    }

    const draft = await paddle.transactions.create({
      items: [{ priceId: process.env.PADDLE_PRICE_ID!, quantity: 1 }],
      customerId,
      addressId,
      collectionMode: "manual",
      billingDetails: {
        enableCheckout: true,
        paymentTerms: { interval: "day", frequency: INVOICE_PAYMENT_TERMS_DAYS },
      },
      customData: { clinic_id: clinic.id },
    });
    // Moving to "billed" issues the invoice (number, PDF, bank details).
    const issued = await paddle.transactions.update(draft.id, { status: "billed" });

    await logAuditEvent({
      clinicId: clinic.id,
      actorType: "system",
      actorId: user.id,
      eventType: "invoice_sent",
      metadata: { paddleTransactionId: issued.id, invoiceNumber: issued.invoiceNumber },
    });

    revalidate(clinicId);
    return {
      error: null,
      message: `Invoice ${issued.invoiceNumber ?? issued.id} issued to ${clinic.billing_email}.`,
    };
  } catch (err) {
    console.error(`[sendPaddleInvoice] ${clinicId}`, err);
    return { error: err instanceof Error ? err.message : "Paddle request failed" };
  }
}

const manualPaymentSchema = z.object({
  clinicId: clinicIdSchema,
  method: z.enum(["momo", "bank_transfer", "other"]),
  amount: z.coerce.number().positive().max(10_000_000),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  reference: z.string().trim().min(1).max(200),
  months: z.coerce.number().int().min(1).max(36),
});

/**
 * Fallback for a payment received outside Paddle (e.g. MTN MoMo via a local
 * partner). Note: outside Paddle, Paddle is NOT the seller, so Ghana VAT on
 * that payment is your responsibility - see TODO.md.
 */
export async function recordManualPayment(_prev: Result, formData: FormData): Promise<Result> {
  const { user } = await requirePlatformAdmin();
  const parsed = manualPaymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Check the form: amount, 3-letter currency and reference are required." };
  const input = parsed.data;

  const supabase = createServiceRoleClient();
  const { data: clinic, error } = await supabase
    .from("clinics")
    .select("id, paid_until")
    .eq("id", input.clinicId)
    .single();
  if (error || !clinic) return { error: "Clinic not found" };

  const period = nextPaidPeriod(clinic.paid_until, input.months);
  try {
    await recordPayment({
      clinicId: clinic.id,
      method: input.method,
      amountMinor: Math.round(input.amount * 100),
      currency: input.currency,
      reference: input.reference,
      paddleTransactionId: null,
      periodStart: period.start,
      periodEnd: period.end,
      recordedBy: user.id,
    });
  } catch (err) {
    console.error(`[recordManualPayment] ${input.clinicId}`, err);
    return { error: err instanceof Error ? err.message : "Failed to record payment" };
  }

  revalidate(input.clinicId);
  return { error: null, message: "Payment recorded." };
}
