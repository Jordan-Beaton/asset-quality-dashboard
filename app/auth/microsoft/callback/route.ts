import { NextResponse } from "next/server";
import { createClient } from "../../../../src/lib/supabase/server";
import { escapeLike, microsoftAccess, safeNextPath } from "../../../../src/lib/microsoftLogin";

export const runtime = "nodejs";

// Where Microsoft sends people back to (through Supabase). It swaps the sign-in code for a session, then checks the
// People register: only an active person gets in. Anyone else is signed straight back out and told why on the login page.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"));
  const toLogin = (reason: string) => {
    const target = new URL("/login", url.origin);
    target.searchParams.set("microsoft", reason);
    if (next !== "/") target.searchParams.set("redirect", next);
    return NextResponse.redirect(target);
  };

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return toLogin("failed");

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return toLogin("failed");

    const { data: userData } = await supabase.auth.getUser();
    const email = (userData.user?.email || "").trim();
    let person: { active: boolean | null } | null = null;
    if (email) {
      const { data } = await supabase.from("people").select("active").ilike("email", escapeLike(email)).limit(1).maybeSingle();
      person = (data as { active: boolean | null } | null) ?? null;
    }

    const access = microsoftAccess(email, person);
    if (access !== "ok") {
      await supabase.auth.signOut();
      return toLogin(access);
    }
    return NextResponse.redirect(new URL(next, url.origin));
  } catch (error) {
    console.error("Microsoft sign-in failed", error);
    return toLogin("failed");
  }
}
