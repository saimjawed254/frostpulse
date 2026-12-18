import type { AdminTier, UserProfile } from "@/types/frostpulse";

export const DEMO_ZONE = "zone_kankarbagh";
export const DEMO_CAMP = "shl_01";

export const DEMO_ROLES = {
  citizen: { route: "/app", title: "Citizen", persona: "citizen", tier: "HQ", scopeId: null },
  volunteer: { route: "/app", title: "Responder", persona: "volunteer", tier: "HQ", scopeId: null },
  ward: { route: "/admin", title: "Ward coordinator", persona: "admin", tier: "WARD", scopeId: DEMO_ZONE },
  camp: { route: "/admin", title: "Shelter desk", persona: "admin", tier: "CAMP", scopeId: DEMO_CAMP },
  hq: { route: "/admin", title: "City HQ", persona: "admin", tier: "HQ", scopeId: null },
} as const satisfies Record<string, {
  route: string; title: string; persona: "admin" | "citizen" | "volunteer"; tier: AdminTier; scopeId: string | null;
}>;

export type DemoRole = keyof typeof DEMO_ROLES;

export function parseDemoRole(value: string | null): DemoRole | undefined {
  return value && Object.hasOwn(DEMO_ROLES, value) ? value as DemoRole : undefined;
}

export function demoHref(role: DemoRole) {
  return `${DEMO_ROLES[role].route}?demo=${role}`;
}

export function roleForDemoUser(user: UserProfile): DemoRole {
  if (user.role === "member") return user.volunteerMode ? "volunteer" : "citizen";
  if (user.adminTier === "WARD") return "ward";
  if (user.adminTier === "CAMP") return "camp";
  return "hq";
}
