import { requireProvider } from "@/lib/adminAuth";
import { NewRequestForm } from "./NewRequestForm";
import { getClinicBillingState } from "@/lib/clinicBilling";
import { BillingBanner } from "@/components/BillingBanner";

export default async function NewRequestPage() {
  // RLS scopes request_templates to the caller's own clinic already - see
  // the 0007 migration's policy.
  const { supabase, provider } = await requireProvider();

  const billing = await getClinicBillingState(supabase, provider.clinic_id);
  if (billing && !billing.canCreateRequests) {
    return (
      <div className="mx-auto max-w-2xl p-6 sm:p-8">
        <BillingBanner state={billing} isAdmin={provider.role === "admin"} />
      </div>
    );
  }

  const { data: templates } = await supabase
    .from("request_templates")
    .select("id, name, request_template_documents(label)")
    .order("name", { ascending: true });

  const formattedTemplates = (templates ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    labels: t.request_template_documents?.map((d) => d.label) ?? [],
  }));

  return <NewRequestForm templates={formattedTemplates} />;
}
