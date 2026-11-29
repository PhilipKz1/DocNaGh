import type { NavItem } from "@/components/AppShell";

/** Sidebar items for signed-in clinic staff; Team and Billing are admin-only. */
export function providerNavItems(role: string): NavItem[] {
  return [
    { href: "/dashboard", label: "Overview", icon: "grid" },
    ...(role === "admin"
      ? [
          { href: "/dashboard/team", label: "Team", icon: "team" as const },
          { href: "/dashboard/billing", label: "Billing", icon: "billing" as const },
        ]
      : []),
    { href: "/account", label: "Account", icon: "account" },
  ];
}
