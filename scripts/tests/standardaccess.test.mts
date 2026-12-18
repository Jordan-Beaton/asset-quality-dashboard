import { STANDARD_ROLE_DEFAULTS, planStandardAccess, type StandardAccessPerson } from "../../src/lib/standardAccess";
import { check, section } from "./harness";

const person = (id: string, over: Partial<StandardAccessPerson> = {}): StandardAccessPerson => ({
  id, name: `Person ${id}`, email: `${id}@enshoresubsea.com`, active: true, access_status: "Active", system_role: "Viewer", permission_override: "Role Default", ...over,
});

section("Standard access: who is moved");
const plan = planStandardAccess({
  people: [
    person("new"),
    person("blank-role", { system_role: null, permission_override: null }),
    person("custom", { permission_override: "Custom" }),
    person("own-setting", { quality_access: "Full" }),
    person("admin", { system_role: "Admin", is_master_admin: true }),
    person("area", {}),
    person("signed-in", {}),
    person("invited-only", { access_status: "Invited" }),
    person("deactivated", { access_status: "Deactivated" }),
    person("inactive", { active: false }),
    person("no-email", { email: "" }),
    person("hse", { system_role: "HSE Officer" }),
  ],
  authUsers: [
    { email: "SIGNED-IN@enshoresubsea.com", last_sign_in_at: "2026-12-01T10:00:00Z" },
    { email: "invited-only@enshoresubsea.com", last_sign_in_at: null },
  ],
  areaPermissionEmails: ["Area@Enshoresubsea.com"],
});
const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);
check("people never set up are moved", ids(plan.change), ["new", "blank-role", "invited-only"]);
check("a custom setting keeps the person as they are", ids(plan["has-own-access"]), ["custom", "own-setting", "admin"]);
check("someone with area permissions is left alone (email case ignored)", ids(plan["has-area-access"]), ["area"]);
check("someone who has signed in is left alone (email case ignored)", ids(plan["has-signed-in"]), ["signed-in"]);
check("a different role is left alone", ids(plan["other-role"]), ["hse"]);
check("deactivated and inactive people are left alone", ids(plan.deactivated), ["deactivated", "inactive"]);
check("someone with no email cannot sign in, so is left alone", ids(plan["no-email"]), ["no-email"]);
check("every person lands in exactly one group", Object.values(plan).reduce((n, list) => n + list.length, 0), 12);

section("Standard access: the defaults");
check("quality, HSE and actions are full", [STANDARD_ROLE_DEFAULTS.quality_access, STANDARD_ROLE_DEFAULTS.hse_access, STANDARD_ROLE_DEFAULTS.action_access], ["Full", "Full", "Full"]);
check("documents are view only", STANDARD_ROLE_DEFAULTS.document_access, "Read");
check("assets, risk, management review, people and admin are closed", [STANDARD_ROLE_DEFAULTS.asset_access, STANDARD_ROLE_DEFAULTS.risk_access, STANDARD_ROLE_DEFAULTS.management_review_access, STANDARD_ROLE_DEFAULTS.people_access, STANDARD_ROLE_DEFAULTS.admin_access], ["None", "None", "None", "None", "None"]);
