import { formatMoney, PAYMENT_METHOD_LABELS } from "@/lib/billing";

const dateFmt = (d: string) => new Date(d).toLocaleDateString("en-GB", { dateStyle: "medium" });

export function PaymentHistory({
  payments,
}: {
  payments: { id: string; method: string; amount_minor: number; currency: string; reference: string | null; period_start: string; period_end: string; created_at: string }[];
}) {
  if (payments.length === 0) return <p className="text-sm text-slate-500">No payments yet.</p>;
  return (
    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-sm">
      {payments.map((p) => (
        <li key={p.id} className="px-4 py-3 flex flex-wrap justify-between gap-2">
          <div>
            <span className="font-medium">{formatMoney(p.amount_minor, p.currency)}</span>
            <span className="text-slate-500"> · {PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span>
            {p.reference && <span className="block text-xs text-slate-500">Ref: {p.reference}</span>}
          </div>
          <div className="text-xs text-slate-500 text-right">
            Covers {dateFmt(p.period_start)} – {dateFmt(p.period_end)}
            <span className="block">Recorded {dateFmt(p.created_at)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
