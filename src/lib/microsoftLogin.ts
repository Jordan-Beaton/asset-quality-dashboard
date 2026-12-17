// Rules for signing in with Microsoft (Entra ID) through Supabase's Azure provider.
// The People register is the list of who may use the IMS: a Microsoft account only gets in if its email matches an
// active person there. These helpers hold the rules so they can be tested without a browser or a database.

// Only ever return to a path inside this site. Anything else (another site, a protocol-relative link) becomes the home page.
export function safeNextPath(value: string | null | undefined) {
  const path = (value || "").trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || /[\r\n]/.test(path)) return "/";
  // The callback itself is never a place to land after signing in.
  if (path.startsWith("/auth/")) return "/";
  return path;
}

// Escapes the characters that act as wildcards in a Postgres ILIKE, so an email such as first_last@x.com matches only itself.
export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export type MicrosoftAccess = "ok" | "not-registered" | "deactivated" | "no-email";

export function microsoftAccess(email: string | null | undefined, person: { active?: boolean | null } | null | undefined): MicrosoftAccess {
  if (!(email || "").trim()) return "no-email";
  if (!person) return "not-registered";
  if (person.active === false) return "deactivated";
  return "ok";
}

export const MICROSOFT_LOGIN_MESSAGES: Record<string, string> = {
  "not-registered": "Your Microsoft account is not set up in the IMS yet. Ask an IMS Admin to add you to People, or use Request access.",
  deactivated: "Your IMS access has been deactivated. Contact an IMS Admin if this is a mistake.",
  "no-email": "Microsoft did not share an email address for your account, so the IMS cannot match you. Ask an IMS Admin to check the app's email setting.",
  failed: "Sign in with Microsoft did not complete. Please try again, or use your email and password.",
};
