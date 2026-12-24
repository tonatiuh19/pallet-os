import { useAppSelector } from "@/store/hooks";

export type Role = "owner" | "admin" | "warehouse" | "sales";

/** Mirrors assertRole() lists in api/index.ts. Keep in sync when a route's roles change. */
export const ABILITIES = {
  manageSettings: ["owner", "admin"],
  manageTeam: ["owner", "admin"],
  manageOwners: ["owner"],
  manageProducts: ["owner", "admin"],
  moveStock: ["owner", "admin", "warehouse"],
  managePurchases: ["owner", "admin"],
  manageSubcontractors: ["owner", "admin", "warehouse"],
  fulfillOrders: ["owner", "admin", "warehouse"],
  manageOrders: ["owner", "admin", "warehouse", "sales"],
  manageCustomers: ["owner", "admin", "sales"],
  manageContacts: ["owner", "admin", "sales"],
  manageTemplates: ["owner", "admin", "sales"],
  manageConversations: ["owner", "admin", "sales"],
  managePhone: ["owner", "admin"],
  manageBlockedNumbers: ["owner", "admin", "sales"],
} as const satisfies Record<string, readonly Role[]>;

export type Ability = keyof typeof ABILITIES;

export function can(user: { role?: Role; superAdmin?: boolean } | null | undefined, ability: Ability) {
  if (!user) return false;
  if (user.superAdmin) return true;
  return Boolean(user.role && (ABILITIES[ability] as readonly Role[]).includes(user.role));
}

export function useCan() {
  const user = useAppSelector((state) => state.auth.user);
  return (ability: Ability) => can(user as { role?: Role; superAdmin?: boolean } | null, ability);
}
