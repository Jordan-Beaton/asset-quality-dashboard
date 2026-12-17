import { MICROSOFT_LOGIN_MESSAGES, escapeLike, microsoftAccess, safeNextPath } from "../../src/lib/microsoftLogin";
import { check, ok, section } from "./harness";

section("Microsoft login: where to go afterwards");
check("an in-site path is kept", safeNextPath("/hse/observations?selected=1"), "/hse/observations?selected=1");
check("nothing means home", safeNextPath(""), "/");
check("another site is refused", safeNextPath("https://evil.example/x"), "/");
check("a protocol-relative link is refused", safeNextPath("//evil.example"), "/");
check("a backslash trick is refused", safeNextPath("/\\evil.example"), "/");
check("the callback path is never a landing place", safeNextPath("/auth/microsoft/callback"), "/");
check("line breaks are refused", safeNextPath("/ok\r\nSet-Cookie: x"), "/");

section("Microsoft login: matching the People register");
check("underscores and percent signs cannot act as wildcards", escapeLike("first_last%x@enshore.com"), "first\\_last\\%x@enshore.com");
check("a registered active person gets in", microsoftAccess("a@b.com", { active: true }), "ok");
check("a person with no active flag set gets in", microsoftAccess("a@b.com", {}), "ok");
check("an unregistered account is refused", microsoftAccess("a@b.com", null), "not-registered");
check("a deactivated person is refused", microsoftAccess("a@b.com", { active: false }), "deactivated");
check("no email at all is refused", microsoftAccess("  ", { active: true }), "no-email");
ok("every refusal has a message", ["not-registered", "deactivated", "no-email", "failed"].every((key) => MICROSOFT_LOGIN_MESSAGES[key]));
