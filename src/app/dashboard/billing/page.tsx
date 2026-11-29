import { requireClinicAdmin } from "@/lib/adminAuth";
import { getUnderReviewCount } from "@/lib/dashboardCounts";
import { AppShell } from "@/components/AppShell";
import { providerNavItems } from "@/lib/providerNav";
import { getBillingState } from "@/lib/billing";
import { BillingStatusBadge } from "@/components/BillingStatusBadge";
import { PaymentHistory } from "@/components/PaymentHistory";
import { isPaddleConfigured, openInvoices } from "@/lib/paddle";

const dateFmt = (d: Date) => d.toLocaleDateString("en-GB", { dateStyle: "long" });

type OpenInvoice = { number: string | null; checkoutUrl: string | null };

/** The clinic's unpaid Paddle invoice, if any. Card details are entered on Paddle's checkout, never here. */
async function findOpenInvoice(customerId: string | null): Promise<OpenInvoice | null> {
  if (!customerId || !isPaddleConfigured()) return null;
  try {
    const [tx] = await openInvoices(customerId);
    return tx ? { number: tx.invoiceNumber, checkoutUrl: tx.checkout?.url ?? null } : null;
  } catch (err) {
    console.error("[billing] failed to load open invoice", err);
    return null;
  }
}

export default async function BillingPage() {
  const { supabase, provider } = await requireClinicAdmin();

  const [{ data: clinic }, { data: payments }, reviewCount] = await Promise.all([
    supabase
      .from("clinics")
      .select("name, trial_ends_at, paid_until, billing_email, paddle_customer_id")
      .eq("id", provider.clinic_id)
      .single(),
    supabase
      .from("payments")
      .select("id, method, amount_minor, currency, reference, period_start, period_end, created_at")
      .order("created_at", { ascending: false }),
    getUnderReviewCount(supabase),
  ]);

  const state = clinic ? getBillingState(clinic) : null;
  const openInvoice = await findOpenInvoice(clinic?.paddle_customer_id ?? null);

  const priceLabel = process.env.BILLING_PRICE_LABEL;
  const momoNumber = process.env.BILLING_MOMO_NUMBER;
  const momoName = process.env.BILLING_MOMO_NAME;

  return (
    <AppShell navItems={providerNavItems(provider.role)} reviewCount={reviewCount}>
      <div className="max-w-2xl mx-auto p-6 sm:p-8 space-y-8">
        <h1 className="text-xl font-semibold">Billing</h1>

        {state && (
          <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-1 text-sm">
            <p className="flex items-center gap-2">
              Status: <BillingStatusBadge status={state.status} />
            </p>
            <p>
              {state.status === "trial" ? "Free trial ends" : state.status === "active" ? "Paid until" : "Expired on"}:{" "}
              <strong>{dateFmt(state.periodEndsAt)}</strong>
            </p>
            {state.status === "grace" && (
              <p>New requests pause on <strong>{dateFmt(state.accessEndsAt)}</strong> unless payment is received.</p>
            )}
            {priceLabel && <p>Plan: yearly — {priceLabel}</p>}
            {clinic?.billing_email && <p className="text-slate-500">Invoices are sent to {clinic.billing_email}.</p>}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">How to pay</h2>
          <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            <strong>Protect yourself from fraud:</strong> MedSwyft never changes payment or bank details by email,
            phone or message. Only pay using the details on your Paddle invoice, or the &quot;Pay by card&quot; button
            on this page. If anyone asks you to pay somewhere else, contact us before paying.
          </p>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm">
            {openInvoice ? (
              <div className="space-y-2">
                <p>
                  Invoice <strong>{openInvoice.number ?? ""}</strong> is waiting for payment. Pay by card online, or
                  by bank transfer using the account details printed on the invoice (they&apos;re unique to this
                  invoice, so your payment is matched automatically).
                </p>
                <div className="flex flex-wrap gap-2">
                  {openInvoice.checkoutUrl && (
                    <a
                      href={openInvoice.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700"
                    >
                      Pay by card
                    </a>
                  )}
                  <a
                    href="/api/billing/invoice"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:border-slate-400"
                  >
                    Download invoice (bank details)
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">
                No invoice is waiting for payment. Each year&apos;s invoice is emailed to your billing contact, with
                options to pay by card or bank transfer.
              </p>
            )}
            {momoNumber && (
              <div>
                <p className="font-medium">MTN MoMo (if agreed with us)</p>
                <p>
                  Send to <strong>{momoNumber}</strong>
                  {momoName && <> ({momoName})</>}. Use your invoice number as the reference and email the
                  transaction ID to us. We&apos;ll confirm once received.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Payment history</h2>
          <PaymentHistory payments={payments ?? []} />
        </section>
      </div>
    </AppShell>
  );
}
