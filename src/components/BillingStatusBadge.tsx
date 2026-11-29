import type { BillingStatus } from "@/lib/billing";

const STYLES: Record<BillingStatus, { label: string; className: string }> = {
  trial: { label: "Free trial", className: "bg-blue-50 text-blue-700 border-blue-200" },
  active: { label: "Active", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  grace: { label: "Payment overdue", className: "bg-amber-50 text-amber-800 border-amber-200" },
  lapsed: { label: "Expired", className: "bg-red-50 text-red-700 border-red-200" },
};

export function BillingStatusBadge({ status }: { status: BillingStatus }) {
  const s = STYLES[status];
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${s.className}`}>
      {s.label}
    </span>
  );
}
