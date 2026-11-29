import { requireProvider } from "@/lib/adminAuth";
import { getUnderReviewCount } from "@/lib/dashboardCounts";
import { AppShell, type NavItem } from "@/components/AppShell";
import { providerNavItems } from "@/lib/providerNav";
import { AccountSettings } from "./AccountSettings";

export default async function AccountPage() {
  const { supabase, provider } = await requireProvider();
  const reviewCount = await getUnderReviewCount(supabase);

  const navItems: NavItem[] = providerNavItems(provider.role);

  return (
    <AppShell navItems={navItems} reviewCount={reviewCount}>
      <div className="max-w-lg mx-auto p-6 sm:p-8">
        <AccountSettings />
      </div>
    </AppShell>
  );
}
