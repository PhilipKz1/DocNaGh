/**
 * Pure billing rules - no I/O, unit-tested in billing.test.ts.
 *
 * Clinics/hospitals pay a yearly fee. A clinic may create new requests while
 *   now < accessEndsAt = paid_until ? max(trial_ends_at, paid_until + GRACE) : trial_ends_at
 * This must match clinic_access_ends_at() in supabase/migrations/0011_billing.sql,
 * which enforces the same rule at the database level.
 */

export const GRACE_DAYS = 30;
export const BILLING_PERIOD_MONTHS = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

export type BillingStatus = "trial" | "active" | "grace" | "lapsed";

export type BillingState = {
  status: BillingStatus;
  /** End of the trial or the paid period (before any grace). */
  periodEndsAt: Date;
  /** When new requests stop being allowed. */
  accessEndsAt: Date;
  /** Whole days until periodEndsAt (negative once past). */
  daysUntilPeriodEnd: number;
  canCreateRequests: boolean;
};

export function getBillingState(
  clinic: { trial_ends_at: string; paid_until: string | null },
  now: Date = new Date()
): BillingState {
  const trialEnd = new Date(clinic.trial_ends_at);
  const paidUntil = clinic.paid_until ? new Date(clinic.paid_until) : null;

  const isPaid = paidUntil !== null && paidUntil.getTime() >= trialEnd.getTime();
  const periodEndsAt = isPaid ? paidUntil : trialEnd;
  const accessEndsAt = isPaid
    ? new Date(paidUntil.getTime() + GRACE_DAYS * DAY_MS)
    : trialEnd;

  const canCreateRequests = now.getTime() < accessEndsAt.getTime();
  let status: BillingStatus;
  if (now.getTime() < periodEndsAt.getTime()) status = isPaid ? "active" : "trial";
  else status = canCreateRequests ? "grace" : "lapsed";

  return {
    status,
    periodEndsAt,
    accessEndsAt,
    daysUntilPeriodEnd: Math.ceil((periodEndsAt.getTime() - now.getTime()) / DAY_MS),
    canCreateRequests,
  };
}

/** Adds `months` to a date, clamping to the last day of the target month. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * Period covered by a new manual payment: starts where the current paid
 * period ends (so paying early never loses days), or now if it has lapsed.
 */
export function nextPaidPeriod(
  currentPaidUntil: string | null,
  months: number = BILLING_PERIOD_MONTHS,
  now: Date = new Date()
): { start: Date; end: Date } {
  const current = currentPaidUntil ? new Date(currentPaidUntil) : null;
  const start = current && current.getTime() > now.getTime() ? current : now;
  return { start, end: addMonths(start, months) };
}

/** paid_until only ever moves forward. */
export function laterOf(a: string | null, b: Date): Date {
  if (!a) return b;
  const current = new Date(a);
  return current.getTime() > b.getTime() ? current : b;
}

const PAID_REMINDER_DAYS = [60, 30, 7, 0];
const TRIAL_REMINDER_DAYS = [7, 0];

/**
 * Which reminder (if any) is due today. Returns the most urgent threshold
 * already crossed that hasn't been sent for this period - so a cron that
 * missed a day still sends one reminder, never a burst of them.
 */
export function dueReminder(
  state: BillingState,
  alreadySent: number[]
): number | null {
  if (state.status === "lapsed") return null;
  const thresholds = state.status === "trial" ? TRIAL_REMINDER_DAYS : PAID_REMINDER_DAYS;
  const crossed = thresholds.filter((d) => state.daysUntilPeriodEnd <= d);
  if (crossed.length === 0) return null;
  const mostUrgent = Math.min(...crossed);
  return alreadySent.includes(mostUrgent) ? null : mostUrgent;
}

export function formatMoney(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GH", { style: "currency", currency: currency.toUpperCase() }).format(
      amountMinor / 100
    );
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  paddle: "Paddle (card / bank transfer)",
  momo: "MTN MoMo",
  bank_transfer: "Bank transfer",
  other: "Other",
};
