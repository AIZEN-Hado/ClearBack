// Who can do what. Pure, so the dashboard can hide what a role can't use; the backend still enforces it.

export type Role = "owner" | "admin" | "finance" | "viewer";
export type Permission = "view" | "test" | "export" | "payouts" | "offers" | "developers" | "settings" | "team";

const CAN: Record<Role, Permission[]> = {
  owner: ["view", "test", "export", "payouts", "offers", "developers", "settings", "team"],
  admin: ["view", "test", "export", "payouts", "offers", "developers", "settings", "team"],
  finance: ["view", "export", "payouts"],
  viewer: ["view"],
};
export const can = (role: Role, p: Permission) => CAN[role].includes(p);
