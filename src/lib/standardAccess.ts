// Standard access: the default permissions for everyone who has not been set up individually.
// They live on an IMS role called "Standard User" (see scripts/sql/ims_standard_user_role.sql), so anyone on that role gets them,
// and a person's own settings, where they have any, still win. This file decides WHO should be moved onto the role, so the
// rule can be tested and previewed without touching the database.

export const STANDARD_ROLE_NAME = "Standard User";

// What the role holds. Document Control is "Read" (view only): a role cannot hold Part Access, which needs per-person area rows.
export const STANDARD_ROLE_DEFAULTS = {
  quality_access: "Full",
  document_access: "Read",
  hse_access: "Full",
  asset_access: "None",
  risk_access: "None",
  action_access: "Full",
  people_access: "None",
  management_review_access: "None",
  admin_access: "None",
} as const;

const MODULE_FIELDS = [
  "quality_access", "hse_access", "asset_access", "risk_access", "document_access",
  "action_access", "people_access", "management_review_access", "admin_access",
] as const;

export type StandardAccessPerson = {
  id: string;
  name: string | null;
  email: string | null;
  active?: boolean | null;
  access_status?: string | null;
  system_role?: string | null;
  permission_override?: string | null;
  is_master_admin?: boolean | null;
} & Partial<Record<(typeof MODULE_FIELDS)[number], string | null>>;

export type StandardAccessAuthUser = { email: string; last_sign_in_at: string | null };

export type StandardAccessReason =
  | "change"
  | "deactivated"
  | "no-email"
  | "has-own-access"
  | "has-area-access"
  | "has-signed-in"
  | "other-role";

export type StandardAccessPlan = Record<StandardAccessReason, Array<{ id: string; name: string; email: string }>>;

const clean = (value: string | null | undefined) => (value || "").trim();

// Who moves to the Standard User role. Anyone already using the IMS, or already set up by hand, is left exactly as they are.
export function planStandardAccess(input: {
  people: StandardAccessPerson[];
  authUsers: StandardAccessAuthUser[];
  // Emails (any case) that have at least one per-area permission row.
  areaPermissionEmails: Iterable<string>;
}): StandardAccessPlan {
  const signedIn = new Set(input.authUsers.filter((user) => user.last_sign_in_at).map((user) => clean(user.email).toLowerCase()));
  const hasAreaRows = new Set([...input.areaPermissionEmails].map((email) => clean(email).toLowerCase()));
  const plan: StandardAccessPlan = { change: [], deactivated: [], "no-email": [], "has-own-access": [], "has-area-access": [], "has-signed-in": [], "other-role": [] };

  for (const person of input.people) {
    const email = clean(person.email);
    const key = email.toLowerCase();
    const entry = { id: person.id, name: clean(person.name) || email || "Unnamed", email };
    const role = clean(person.system_role).toLowerCase();
    const override = clean(person.permission_override).toLowerCase();
    const ownSettings = MODULE_FIELDS.some((field) => clean(person[field]));

    let reason: StandardAccessReason;
    if (person.active === false || clean(person.access_status).toLowerCase() === "deactivated") reason = "deactivated";
    else if (!email) reason = "no-email";
    else if (person.is_master_admin || (override && override !== "role default") || ownSettings) reason = "has-own-access";
    else if (hasAreaRows.has(key)) reason = "has-area-access";
    else if (signedIn.has(key)) reason = "has-signed-in";
    else if (role && role !== "viewer") reason = "other-role";
    else reason = "change";
    plan[reason].push(entry);
  }
  return plan;
}
