# Microsoft (Entra ID) sign-in

Status: LIVE since 18 Dec 2026 (tested end to end by Jordan). Azure, Supabase and `NEXT_PUBLIC_MICROSOFT_LOGIN=on` in Vercel are all set. Password sign-in is unchanged and stays alongside it.

What it took in practice: an Entra administrator had to grant tenant-wide admin consent for the app (the IMS admin account is not an Entra admin, so the consent screen said "Approval required"). The optional `email` claim was not needed. The client secret expires on **13 Dec 2028**: before then create a new secret in Azure and update it in Supabase (no code change).

## How it works

1. The login page shows **Sign in with Microsoft** (only when `NEXT_PUBLIC_MICROSOFT_LOGIN=on`). It calls Supabase `signInWithOAuth({ provider: "azure", scopes: "email" })`.
2. Microsoft signs the person in and returns to Supabase, which returns to `/auth/microsoft/callback` (`app/auth/microsoft/callback/route.ts`).
3. The callback swaps the code for a session, then looks the person up in **People** by email (`src/lib/microsoftLogin.ts`). An active person gets in and goes to the page they asked for. Anyone else is signed straight back out and sent to `/login` with a plain reason (not in People, deactivated, no email shared, or failed).
4. The People register is therefore the list of who may use the IMS. Adding a person in People is enough for them to sign in with Microsoft; no invite email or password is needed. Their module access still comes from their IMS role and access settings as before.

`/auth/microsoft/callback` is let through the sign-in check in `src/lib/supabase/middleware.ts` (the person is not signed in yet). Only in-site return paths are accepted (`safeNextPath`).

## App registration (Azure)

- Display name: Enshore IMS
- Application (client) ID: `22f46180-587b-4e87-8b1c-61703e32e9f2`
- Object ID: `74b51f1a-26f6-4577-bf6b-fa88ba1845ab`
- Directory (tenant) ID: `cd4f7f54-76b0-4f55-b69c-bfbf46fc6e62`
- The client SECRET is never written here or in the repo. It lives only in Supabase.

Settings that must be in place in Azure:
- Authentication, Web platform, redirect URI: `https://dpctovkggeywrttgagxl.supabase.co/auth/v1/callback`
- Certificates and secrets: one client secret (copy its Value straight into Supabase; note its expiry date and renew before it runs out, or sign-in stops).
- API permissions (Microsoft Graph, delegated): `openid`, `profile`, `email`.
- Token configuration: add the optional claim `email` to the ID token (Azure does not always send it otherwise, and the IMS needs it to match People).
- Supported account types: this organisation only (single tenant).

## Supabase

- Authentication, Providers, Azure: enabled. Application (client) ID as above, the secret, and Azure Tenant URL `https://login.microsoftonline.com/cd4f7f54-76b0-4f55-b69c-bfbf46fc6e62`.
- Authentication, URL Configuration: the site URL and `https://asset-quality-dashboard.vercel.app/**` in the redirect URLs.

## Vercel

- Environment variable `NEXT_PUBLIC_MICROSOFT_LOGIN` = `on`, then redeploy (it is read at build time).

## Behaviour to know

- A Microsoft account that is not in People still creates an empty sign-in record in Supabase Authentication, then is signed out by the callback. It has no access; an Admin can delete the record. Turning off "Allow new users to sign up" in Supabase would stop this but would also stop first-time sign-in for people who have no password account yet, so leave it on.
- Existing password users: Supabase links the Microsoft identity to the existing account when the email matches. Confirmed on 18 Dec 2026: the admin account shows one row with "Azure, Email" in Supabase Authentication, Users, and keeps its access.
- A person who leaves is blocked at Microsoft by disabling their Entra account. The IMS-side Deactivated check (see PEOPLE_MANAGEMENT_HANDOVER.md "Parked Work") is still parked.
- The bulk "invite everyone" button stays unbuilt. With this route it may not be needed: People plus Microsoft sign-in replaces the invite.

## Not yet checked

- Phone browsers and the installed home-screen app (the redirect leaves the page and comes back).
