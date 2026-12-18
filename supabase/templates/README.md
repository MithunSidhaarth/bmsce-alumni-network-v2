# Supabase Auth email templates

Branded templates for the five Supabase Auth emails. Every link goes to
`/auth/confirm` with a **token hash**, not to Supabase's `{{ .ConfirmationURL }}`:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<type>&redirect_to={{ .RedirectTo }}
```

| File | Dashboard template | `type` |
|---|---|---|
| `confirm-signup.html` | Confirm signup | `email` |
| `magic-link.html` | Magic Link | `email` |
| `reset-password.html` | Reset Password | `recovery` |
| `invite.html` | Invite user | `invite` |
| `email-change.html` | Change Email Address | `email_change` |

## Why token hash

`{{ .ConfirmationURL }}` sends the member through Supabase and back to
`/auth/callback` with a PKCE code. That code only finishes in the browser
that asked for it, so a link opened in the Gmail or Outlook in-app browser,
or on a phone after asking on a laptop, fails ("That sign-in did not work").
A token hash is verified by our server in whichever browser opens it.

## What `/auth/confirm` does

- **GET** never signs anyone in. It shows a one-button "Continue" page. This
  stops login CSRF (a link or `<img>` that silently signs a visitor into
  someone else's account) and stops mail scanners that prefetch links from
  using up the one-time token.
- **POST** (from that button, same origin only) runs `verifyOtp`, then routes
  exactly like `/auth/callback`: banned → `/banned`; not onboarded →
  `/onboarding?as=…&next=…`; onboarded → the verification step if it is
  required and not done (never for a check-in) → `next`. Recovery goes to
  `/reset-password`, keeping `next` for afterwards.
- `next` and `as` are read from the link itself or from `redirect_to`
  (the `/auth/callback?as=…&next=…` URL the app passed as `emailRedirectTo`),
  and only when `redirect_to` is on this site. `next` is re-sanitised with
  `safeNextPath`.
- An expired, used or malformed link goes to `/login?error=expired`, keeping
  `next` and `as`.

## Applying them

```sh
SUPABASE_ACCESS_TOKEN=sbp_... node scripts/auth-emails.mjs apply   # uploads templates + subjects
SUPABASE_ACCESS_TOKEN=sbp_... node scripts/auth-emails.mjs check   # prints what still needs fixing
```

Or paste each file into the matching template under Authentication → Email
Templates. Then, under Authentication → URL Configuration:

- **Site URL**: `https://bmscealumni.org` (the templates build links from it).
- **Redirect URLs**: exactly
  ```
  https://bmscealumni.org/auth/callback
  https://bmscealumni.org/auth/callback?**
  https://bmscealumni.org/auth/confirm?**
  https://bmscealumni.org/onboarding/verify**
  ```
  No `*.vercel.app` wildcard and no `localhost` on the production project:
  anyone can deploy to a `vercel.app` subdomain and receive sign-in codes.

The templates load the logo from `https://bmscealumni.org/brand/logo-white.png`,
so keep that file deployed. In Resend, turn **click tracking off** for the
sending domain, or it rewrites these links.
