import { requireProvider } from "@/lib/adminAuth";
import { getUnderReviewCount } from "@/lib/dashboardCounts";
import { AppShell, type NavItem } from "@/components/AppShell";
import { providerNavItems } from "@/lib/providerNav";

export default async function RequestsLayout({ children }: { children: React.ReactNode }) {
  const { supabase, provider } = await requireProvider();
  const reviewCount = await getUnderReviewCount(supabase);

  const navItems: NavItem[] = providerNavItems(provider.role);

  return (
    <AppShell navItems={navItems} reviewCount={reviewCount}>
      {children}
    </AppShell>
  );
}
