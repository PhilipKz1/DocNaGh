import Link from "next/link";
import type { BillingState } from "@/lib/billing";

const dateFmt = (d: Date) => d.toLocaleDateString("en-GB", { dateStyle: "long" });

/** Shown on the dashboard when the trial/subscription needs attention. */
export function BillingBanner({ state, isAdmin }: { state: BillingState; isAdmin: boolean }) {
  let tone: "info" | "warn" | "error";
  let text: string;

  if (state.status === "lapsed") {
    tone = "error";
    text = "Your clinic's subscription has expired. You can still view and download existing documents, but new requests are paused until payment is received.";
  } else if (state.status === "grace") {
    tone = "warn";
    text = `Your subscription payment is overdue. New requests will pause on ${dateFmt(state.accessEndsAt)}.`;
  } else if (state.status === "trial" && state.daysUntilPeriodEnd <= 14) {
    tone = "info";
    text = `Your free trial ends in ${state.daysUntilPeriodEnd} day${state.daysUntilPeriodEnd === 1 ? "" : "s"} (${dateFmt(state.periodEndsAt)}).`;
  } else if (state.status === "active" && state.daysUntilPeriodEnd <= 30) {
    tone = "info";
    text = `Your yearly subscription renews on ${dateFmt(state.periodEndsAt)}.`;
  } else {
    return null;
  }

  const toneClass = {
    info: "border-blue-200 bg-blue-50 text-blue-900",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
    error: "border-red-200 bg-red-50 text-red-900",
  }[tone];

  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm ${toneClass}`}>
      <span>{text}</span>
      {isAdmin ? (
        <Link href="/dashboard/billing" className="font-medium underline underline-offset-2">
          View billing
        </Link>
      ) : (
        <span className="text-xs">Ask your clinic admin to renew.</span>
      )}
    </div>
  );
}
