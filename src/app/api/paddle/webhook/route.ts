import { NextResponse } from "next/server";
import { EventName, type EventEntity } from "@paddle/paddle-node-sdk";
import { getPaddle, isFromPaddle, minorUnits } from "@/lib/paddle";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { recordPayment } from "@/lib/billingServer";
import { nextPaidPeriod } from "@/lib/billing";
import { logAuditEvent } from "@/lib/audit";

/**
 * Paddle webhook. Security model:
 *  - Only Paddle's published IP ranges are accepted (src/lib/paddle.ts).
 *  - Every request's Paddle-Signature is verified (HMAC over the raw body,
 *    with replay protection) by the SDK before anything is read from it.
 *  - Events map to a clinic only via the Paddle customer id we stored when
 *    an admin created the customer - never via custom_data or request input.
 *  - Idempotent: paddle_events + unique payments.paddle_transaction_id, so a
 *    redelivered event never extends a clinic twice.
 *
 * Subscribe the notification destination to exactly: transaction.completed,
 * transaction.past_due, transaction.payment_failed, subscription.canceled,
 * adjustment.created.
 */
export async function POST(request: Request) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  const signature = request.headers.get("paddle-signature");
  if (!secret || !signature) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 400 });
  }

  if (!(await isFromPaddle(request))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.text();
  let event: EventEntity;
  try {
    event = await getPaddle().webhooks.unmarshal(body, secret, signature);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const supabase = createServiceRoleClient();
  const { data: seen } = await supabase
    .from("paddle_events")
    .select("id")
    .eq("id", event.eventId)
    .maybeSingle();
  if (seen) return NextResponse.json({ received: true, duplicate: true });

  try {
    await handleEvent(event);
  } catch (err) {
    // 500 makes Paddle retry; every handler is safe to re-run.
    console.error(`[paddle-webhook] ${event.eventType} ${event.eventId} failed`, err);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }

  await supabase
    .from("paddle_events")
    .upsert({ id: event.eventId, type: event.eventType }, { onConflict: "id", ignoreDuplicates: true });

  return NextResponse.json({ received: true });
}

async function clinicForCustomer(customerId: string | null) {
  if (!customerId) return null;
  const { data } = await createServiceRoleClient()
    .from("clinics")
    .select("id, paid_until")
    .eq("paddle_customer_id", customerId)
    .maybeSingle();
  return data;
}

async function handleEvent(event: EventEntity) {
  switch (event.eventType) {
    case EventName.TransactionCompleted: {
      const tx = event.data;
      const clinic = await clinicForCustomer(tx.customerId);
      if (!clinic) {
        console.warn(`[paddle-webhook] transaction ${tx.id} completed for unknown customer`);
        return;
      }
      const period = tx.billingPeriod
        ? { start: new Date(tx.billingPeriod.startsAt), end: new Date(tx.billingPeriod.endsAt) }
        : nextPaidPeriod(clinic.paid_until);

      await recordPayment({
        clinicId: clinic.id,
        method: "paddle",
        amountMinor: minorUnits(tx.details?.totals?.grandTotal ?? tx.details?.totals?.total),
        currency: tx.currencyCode,
        reference: tx.invoiceNumber ?? tx.id,
        paddleTransactionId: tx.id,
        periodStart: period.start,
        periodEnd: period.end,
        recordedBy: null,
      });

      // The first paid yearly invoice creates a subscription; Paddle then
      // issues each renewal invoice automatically.
      if (tx.subscriptionId) {
        await createServiceRoleClient()
          .from("clinics")
          .update({ paddle_subscription_id: tx.subscriptionId })
          .eq("id", clinic.id);
      }
      return;
    }

    case EventName.TransactionPastDue:
    case EventName.TransactionPaymentFailed: {
      const tx = event.data;
      const clinic = await clinicForCustomer(tx.customerId);
      await logAuditEvent({
        clinicId: clinic?.id ?? null,
        actorType: "system",
        eventType: event.eventType === EventName.TransactionPastDue ? "invoice_past_due" : "payment_failed",
        metadata: { paddleTransactionId: tx.id },
      });
      return;
    }

    case EventName.SubscriptionCanceled: {
      const sub = event.data;
      const { data: clinic } = await createServiceRoleClient()
        .from("clinics")
        .update({ paddle_subscription_id: null })
        .eq("paddle_subscription_id", sub.id)
        .select("id")
        .maybeSingle();
      // paid_until is left as-is: the clinic keeps the time it already paid for.
      await logAuditEvent({
        clinicId: clinic?.id ?? null,
        actorType: "system",
        eventType: "subscription_canceled",
        metadata: { paddleSubscriptionId: sub.id },
      });
      return;
    }

    case EventName.AdjustmentCreated: {
      // Refunds, credits and chargebacks. Not reversed automatically (could
      // be partial or goodwill) - flagged for a platform admin to review.
      const adj = event.data;
      const clinic = await clinicForCustomer(adj.customerId);
      console.error(`[paddle-webhook] ${adj.action} for clinic ${clinic?.id ?? "unknown"} - review billing`);
      await logAuditEvent({
        clinicId: clinic?.id ?? null,
        actorType: "system",
        eventType: "payment_adjusted",
        metadata: { action: adj.action, paddleTransactionId: adj.transactionId, adjustmentId: adj.id },
      });
      return;
    }

    default:
      return;
  }
}
