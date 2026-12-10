# Team Workflow: 1 Coordinator + 3 Builders + 1 Reviewer

A playbook for running this project with several Claude threads in parallel. Use it to recreate the same setup in a fresh account.

## Roles at a glance

| Role | Count | Writes code? | Main job |
|---|---|---|---|
| Coordinator | 1 | No | Talks to the person, splits requests into tasks, routes them, keeps threads unblocked |
| Builder | 3 | Yes | Each owns an area of the app and opens its own PR per change |
| Reviewer | 1 | Fixes only | Reviews all open PRs, resolves conflicts, merges to `master` in a sensible order |

## 1. Coordinator (project-level Claude)

The coordinator is the project-level Claude that the person talks to. It:

- Splits incoming requests into discrete tasks.
- Routes each task to the right thread.
- Keeps threads unblocked.
- Relays decisions and results back to the person.
- Handles cross-thread coordination, such as migration numbering and merge order.
- **Does not write code itself.**

## 2. Builder threads (3)

Each builder is a Claude in its own thread, with the repo cloned and its tools available. Work is divided evenly **by area** so the builders rarely touch the same files. Each builder opens **its own PR per change**.

The division used so far:

1. **Builder 1: frontend/UI.** Testimonials carousel, share button, small UI fixes.
2. **Builder 2: profiles + admin/moderation.** LinkedIn opt-in, hiding sections, bans, reports.
3. **Builder 3: general features + auth + signup/onboarding + email notifications.**

## 3. Reviewer thread (1)

One Claude dedicated to reviewing all open PRs. It:

- Checks for errors: build, type-check, lint.
- Resolves merge conflicts.
- Fixes cross-PR issues, such as migration-number collisions.
- Merges to `master` in a sensible order.
- **Does not apply DB migrations to production.** That is the person's call.

## Key practices

- **Match model to task.** Use lighter models for simple changes and stronger models for complex ones, to conserve usage.
- **One migration number per PR.** Coordinate numbering across threads so PRs don't collide.
  - *Collision we hit:* two migrations were both numbered `0040`. It was fixed by renumbering them into a strict, ordered set.
- **The person applies migrations to Supabase.** They are not auto-applied. This matters most for migrations with bulk data effects, for example a digest auto-subscribe backfill.
- **Keep auth/config env-driven.** The backend (Supabase project) can then be swapped without code changes.
- **Visual polish and security count as "done."** They are part of finishing a change, not afterthoughts.

## Setting it up in a fresh account

1. Create a project and connect the GitHub repo (`bmsce-alumni-network-v2`, default branch `master`).
2. Start the coordinator as the project chat. Give it the role description above, including that it never writes code.
3. Start three builder threads. Assign each one area from section 2 and tell it to open one PR per change.
4. Start one reviewer thread. Tell it to review all open PRs, fix conflicts and numbering, merge in order, and never apply production migrations.
5. Have the coordinator track migration numbers and merge order across threads from the start.
6. Review and apply any new migrations to Supabase yourself, after the reviewer merges.
