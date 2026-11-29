import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { AppShell, type NavItem } from "@/components/AppShell";
import { CreateClinicForm } from "./CreateClinicForm";
import { DeleteClinicButton } from "./DeleteClinicButton";
import { ResendInviteButton } from "./ResendInviteButton";
import { getBillingState } from "@/lib/billing";
import { BillingStatusBadge } from "@/components/BillingStatusBadge";

const NAV_ITEMS: NavItem[] = [{ href: "/harbor", label: "Clinics", icon: "clinics" }];

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  await requirePlatformAdmin();

  const supabase = createServiceRoleClient();
  const { data: clinics } = await supabase
    .from("clinics")
    .select("id, name, created_at, trial_ends_at, paid_until, providers(id)")
    .order("created_at", { ascending: false });

  return (
    <AppShell navItems={NAV_ITEMS}>
      <div className="max-w-2xl mx-auto p-6 sm:p-8 space-y-10">
        <h1 className="text-xl font-semibold">Platform admin</h1>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Clinics</h2>
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {clinics?.map((clinic) => (
              <li key={clinic.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-medium">{clinic.name}</span>
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    {clinic.providers.length} provider(s)
                    <BillingStatusBadge status={getBillingState(clinic).status} />
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <a
                    href={`/harbor/clinics/${clinic.id}/billing`}
                    className="rounded text-xs font-medium text-teal-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-600 dark:text-teal-400"
                  >
                    Billing
                  </a>
                  <ResendInviteButton clinicId={clinic.id} />
                  <a
                    href={`/api/harbor/clinics/${clinic.id}/export`}
                    className="rounded text-xs font-medium text-teal-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-600 dark:text-teal-400"
                  >
                    Export data
                  </a>
                  <DeleteClinicButton clinicId={clinic.id} clinicName={clinic.name} />
                </div>
              </li>
            ))}
            {(!clinics || clinics.length === 0) && (
              <li className="px-4 py-3 text-sm text-slate-500">No clinics yet.</li>
            )}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">New clinic</h2>
          <CreateClinicForm />
        </section>
      </div>
    </AppShell>
  );
}
