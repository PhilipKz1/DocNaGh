import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { AppShell, type NavItem } from "@/components/AppShell";
import { getBillingState } from "@/lib/billing";
import { PaymentHistory } from "@/components/PaymentHistory";
import { isPaddleConfigured } from "@/lib/paddle";
import { BillingStatusBadge } from "@/components/BillingStatusBadge";
import { BillingEmailForm, RecordPaymentForm, SendInvoiceButton } from "./BillingAdminForms";

const NAV_ITEMS: NavItem[] = [{ href: "/harbor", label: "Clinics", icon: "clinics" }];

export const metadata: Metadata = { robots: { index: false, follow: false } };

const dateFmt = (d: Date | string) => new Date(d).toLocaleDateString("en-GB", { dateStyle: "medium" });

export default async function ClinicBillingAdminPage({ params }: { params: Promise<{ clinicId: string }> }) {
  await requirePlatformAdmin();
  const { clinicId } = await params;

  const supabase = createServiceRoleClient();
  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, trial_ends_at, paid_until, billing_email, paddle_customer_id, paddle_subscription_id")
    .eq("id", clinicId)
    .maybeSingle();
  if (!clinic) notFound();

  const { data: payments } = await supabase
    .from("payments")
    .select("id, method, amount_minor, currency, reference, period_start, period_end, created_at")
    .eq("clinic_id", clinicId)
    .order("created_at", { ascending: false });

  const state = getBillingState(clinic);
  const invoiceDisabledReason = !isPaddleConfigured()
    ? "Paddle isn't configured yet (PADDLE_API_KEY / PADDLE_PRICE_ID)."
    : !clinic.billing_email
      ? "Set a billing email first."
      : clinic.paddle_subscription_id
        ? "Subscription active - Paddle sends each year's invoice automatically."
        : null;

  return (
    <AppShell navItems={NAV_ITEMS}>
      <div className="max-w-2xl mx-auto p-6 sm:p-8 space-y-8">
        <div>
          <Link href="/harbor" className="text-xs text-teal-700 hover:underline">← All clinics</Link>
          <h1 className="mt-2 text-xl font-semibold">{clinic.name} — billing</h1>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-1 text-sm">
          <p className="flex items-center gap-2">Status: <BillingStatusBadge status={state.status} /></p>
          <p>
            {state.status === "trial" ? "Trial ends" : "Paid until"}: <strong>{dateFmt(state.periodEndsAt)}</strong>
          </p>
          <p>New requests allowed until: <strong>{dateFmt(state.accessEndsAt)}</strong></p>
          {clinic.paddle_subscription_id && (
            <p className="text-xs text-slate-500">Paddle subscription: {clinic.paddle_subscription_id}</p>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Invoice through Paddle (card or bank transfer, VAT handled by Paddle)</h2>
          <BillingEmailForm clinicId={clinic.id} billingEmail={clinic.billing_email} />
          <SendInvoiceButton clinicId={clinic.id} disabledReason={invoiceDisabledReason} />
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Record a payment outside Paddle</h2>
          <RecordPaymentForm clinicId={clinic.id} defaultCurrency={payments?.[0]?.currency?.toUpperCase() ?? "GHS"} />
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Payment history</h2>
          <PaymentHistory payments={payments ?? []} />
        </section>
      </div>
    </AppShell>
  );
}
