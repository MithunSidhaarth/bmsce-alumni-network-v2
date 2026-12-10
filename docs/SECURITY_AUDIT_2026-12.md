# Security audit and hardening, December 2026

Run as a red team vs blue team exercise: an offensive reviewer attacked the app and production Supabase catalogs (read-only), a defensive reviewer verified or refuted each claim and designed fixes, the red team then attacked those fixes, and the blue team implemented the agreed result. No production data rows were read and nothing was written to production.

The fix is migration `0048_v2_security_hardening` plus the app changes in the same PR.

**Note on PR #22 (user_type default 'student'):** its migration assumes `handle_new_user()` inserts profiles without `user_type`. It does not: it sets `'student'` for `@bmsce.ac.in` and `'alumni'` for everything else, so the column default is never used by sign-ups. Users pick alum or student in onboarding (the choice locks once onboarded).

## Findings (both teams)

Status key: FIXED-IN-MIGRATION / FIXED-IN-CODE / NEEDS-OWNER / DEFERRED.

| ID | Finding | Final severity | Status |
|---|---|---|---|
| R1 (rows) | Unverified accounts read every verified profile | HIGH | FIXED-IN-MIGRATION (§1) + FIXED-IN-CODE (directory gating) |
| R1 (columns) / RR2.1 | Peers read moderation notes, linkedin_url, last_seen_at, hidden company/city over REST | MEDIUM | PARTIAL: member_card() shipped and wired; masked in UI and facets; column revoke DEFERRED (Phase 2: admin pages must read notes via profile_notes() first) |
| R2 | onboarded toggle → verified alum becomes verified student | HIGH | FIXED-IN-MIGRATION (§4) |
| R3 | check_rate_limit poisons other users' buckets | MEDIUM | FIXED-IN-MIGRATION (§10, plus allowlist/length RR1.13) |
| R4 | Poster re-points resume_url | MEDIUM | FIXED-IN-MIGRATION (§8) + FIXED-IN-CODE (C2) |
| R5 | newsletter_subscribe anon-callable, resurrects opt-outs | MEDIUM | FIXED-IN-MIGRATION (§12) |
| R6 | Secret-gated server RPCs granted to anon | LOW | PARTIAL: PUBLIC/authenticated trimmed (§14); anon revoke NEEDS-OWNER (add server-only SUPABASE_SERVICE_ROLE_KEY, switch serverClient(), then revoke) |
| R7 | Session cookie not httpOnly | INFO | DEFERRED (by design of @supabase/ssr browser client; keep the no-dangerouslySetInnerHTML invariant, consider eslint react/no-danger) |
| B1 | Forged/re-pointed accepted mentorship → contacts of anyone | CRITICAL | FIXED-IN-MIGRATION (§7) |
| B2 | Forged moderation reports / fake DM transcripts | HIGH | FIXED-IN-MIGRATION (§9) |
| B3 / RR1.1 / RR2.4 | College auto-verify without mailbox proof (CRITICAL if Confirm-email OFF) | HIGH (CRITICAL if OFF) | FIXED-IN-MIGRATION (§3, §5); NEEDS-OWNER: confirm "Confirm email" ON, record in config.toml |
| B4 / RR1.6 | Self-awarded LinkedIn badge | MEDIUM | FIXED-IN-MIGRATION (admin-only) |
| B5 | Forgeable college_email in approval queue | MEDIUM | FIXED-IN-MIGRATION (§6) |
| B6 | Forms force user_type='student' for college sign-ins | MEDIUM | FIXED-IN-CODE; NEEDS-OWNER: correct the 2 admin labels via admin_set_membership |
| B7 | Refreshed cookies not forwarded to RSCs | MEDIUM | FIXED-IN-CODE |
| B8 | UI ignores privacy (directory, DM header, chapter list) | MEDIUM | FIXED-IN-CODE |
| B9 | verification_proof_files leaks others' counts | LOW | FIXED-IN-MIGRATION |
| B10 | directory_facets open to unverified, ignores privacy | LOW | FIXED-IN-MIGRATION |
| B11 / RR1.16 | Volunteer form flooding | LOW | FIXED-IN-MIGRATION (dedupe + cap); DEFERRED: server action + BotID |
| B12 / RR1.17 | TRUNCATE etc. granted to API roles | INFO | FIXED-IN-MIGRATION (incl. default privileges) |
| B13 | Login dashboard settings (leaked-password, reauth, secure email change, manual linking) | MEDIUM | NEEDS-OWNER |
| B14 | Anti-scraping | MEDIUM | FIXED-IN-CODE (gating, 300/h budget, page cap) + NEEDS-OWNER (API max rows 50); DEFERRED: directory_search RPC |
| B15a | closePosting audit call fails for posters | LOW | FIXED-IN-CODE |
| B15b | admin/review loads all pending; signin-method badges vanish past 200 | LOW | DEFERRED (8 accounts today; paginate when the queue grows) |
| B15c | report_dm_message drops deleted senders' lines | LOW | FIXED-IN-MIGRATION |
| B15d | Suspended members listed in directory | LOW | FIXED-IN-MIGRATION + FIXED-IN-CODE |
| RR1.2 | Bootstrap-admin re-registration | MEDIUM | FIXED-IN-MIGRATION (only when zero admins + proven mailbox); NEEDS-OWNER (optional): delete the config row by hand |
| RR1.3 | Auth trigger errors block sign-in | LOW-MEDIUM | FIXED-IN-MIGRATION |
| RR1.4 | Post-verification edits of USN/batch/branch/degree; no unique USN | HIGH | FIXED-IN-MIGRATION + FIXED-IN-CODE (forms don't send locked fields) |
| RR1.5 | Students dodge graduation via passing_out_date | MEDIUM | FIXED-IN-MIGRATION; NEEDS-OWNER: set dates for the 2 verified students with none |
| RR1.8 | ::boolean cast on user JSON can break facets/PYMK/share card | LOW-MEDIUM | FIXED-IN-MIGRATION |
| RR1.9 | shares_application_with / shares_mentorship_with expose full rows; role visible | LOW | DEFERRED (Phase 2) |
| RR1.10 | Mentorship pair spam, suspended accept, contacts after suspension | LOW | FIXED-IN-MIGRATION |
| RR1.11 | Apply after deadline via REST | LOW | FIXED-IN-MIGRATION + FIXED-IN-CODE |
| RR1.12 | Reports with no real subject | LOW | FIXED-IN-MIGRATION + FIXED-IN-CODE (message) |
| RR1.13 | Limiter table growth / truncation | LOW | FIXED-IN-MIGRATION |
| RR1.18 | Phase 2 would 42501 anon pages | — | FIXED in the (commented) Phase 2 SQL |
| RR3.1 | No DB-side write limits; DM push-bombing | MEDIUM | FIXED-IN-MIGRATION (zz_rate_limit on 8 tables; push coalescing) |
| RR3.2 | photo_url tracking beacon (+ posts.media, found by blue) | LOW | FIXED-IN-MIGRATION; CSP img-src tightening REJECTED (breaks Instagram wall + blog images) |
| RR3.3 | Prod drift (0045/0046/0047 not in ledger; 0047 not on master) | — | NEEDS-OWNER |
| RR3.4 | posts_guard depth early exit | INFO | DEFERRED (note only) |

Known limitation introduced: the photo/media host CHECKs name the prod project ref plus the local `supabase start` origin. A Supabase preview branch or a custom domain needs its origin added to `allowed_photo_url()` / `allowed_post_media()` (and to `isAllowedPhotoUrl()`).

## Owner runbook (exact order)

0. **Today, before anything else:** Dashboard → Auth → Providers → Email → "Confirm email" must be ON. Add `supabase/config.toml` with `[auth.email] enable_confirmations = true` so drift shows in the repo.
1. Ledger repair (CLI, linked to prod):
   `supabase migration repair --status applied 20261210180000 20261210190000`
   Commit the out-of-band "0047 user_type default 'student'" migration file to master (it must sort before 20261210210000) and mark it applied too: `supabase migration repair --status applied <its version>`.
   Check: `supabase migration list` shows 0045/0046/0047 as applied remotely, 0048 pending.
2. Apply 0048: `supabase db push` (or paste the file into the SQL editor as one transaction — it has no begin/commit of its own). It is idempotent; re-running is safe.
3. Deploy the app (this branch) to Vercel. The migration must be live first (the profile page calls `member_card()`); the old app keeps working against the new schema in between.
4. Dashboard toggles: Auth → leaked-password protection ON, min length 8 with letters+digits; secure email change ON; "secure password change" (reauthentication) ON; review "Allow manual linking" (needed only by the Link-LinkedIn button, which no longer awards a badge — consider turning it off); API settings → Max rows 50 (check admin lists first).
5. Data fixes by an admin, in the app: fix the two admin `user_type` labels (admin_set_membership); set passing-out dates for the 2 verified students who have none (admin_set_passing_out_date). Optional: `delete from private.app_config where key = 'bootstrap_admin_emails';`
6. Run `npm run verify` locally with the test accounts in .env.local, then the smoke tests below.
7. Follow-ups (not in this change): service-role key + revoke anon on push_claim/push_prune/message_email_claim/digest_*/ig_*; Phase 2 column hiding (move admin note reads to profile_notes() first); directory_search RPC; volunteer form via server action + BotID; admin/review pagination.

## Post-deploy smoke tests
Logged-in browser checks:
- [ ] Google sign-in with a @bmsce.ac.in account → lands in onboarding as verified student; with a gmail account → pending review.
- [ ] Email/password sign-up with a college address → confirmation mail → after clicking, verified student.
- [ ] Magic link and password sign-in for an existing member; stay signed in across an hour (token refresh, B7).
- [ ] /profile/edit as a verified alum: year/branch disabled, type shown read-only; change city, bio, photo upload → saves. Change name → saves (admin sees `member.name_change` in the audit log).
- [ ] /profile/edit ProfileSettings: change privacy toggles → saves; USN field disabled once set.
- [ ] Onboarding wizard for a brand-new alum and a brand-new student (passing-out date within 6 years) → completes.
- [ ] Directory as verified member: list, filters, search by name, open a profile; LinkedIn shows only if the member opted in. As a pending account: "waiting for review".
- [ ] Member with show_work off: company hidden on card, profile, DM header, chapter list, and not found by the company filter.
- [ ] Post with a photo, comment, react, RSVP, DM back and forth, report a post → all work; admin can resolve the report.
- [ ] Mentorship: request a mentor, mentor accepts, mentee sees contact details; second request to same mentor → friendly "already pending".
- [ ] Careers: apply with resume upload; poster opens the resume (signed URL); poster changes status; poster closes posting.
- [ ] Admin: approve a pending member, warn/suspend/ban from a report, change a member's passing-out date and membership.
- [ ] Push notification for a DM still arrives; cron digest/instagram/push flush still run (check Vercel cron logs).
Direct API checks (PostgREST with a normal member JWT):
- [ ] `rpc/check_rate_limit {"p_bucket":"post:<other uid>",...}` → error.
- [ ] `POST mentorship_requests {"status":"accepted",...}` → RLS error.
- [ ] `PATCH profiles {"onboarded":false}` / `{"linkedin_verified":true}` / `{"graduation_year":1990}` on own verified row → error.
- [ ] `PATCH profiles {"photo_url":"https://example.com/x.gif"}` → check violation.
- [ ] anon `rpc/newsletter_subscribe` → permission denied.
