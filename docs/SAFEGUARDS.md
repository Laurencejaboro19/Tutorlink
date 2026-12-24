# Safeguards

In December 2026 the way into Admin went missing during a large build. Nothing had been deleted, but
nobody noticed, because nothing checked. These rules and checks exist so that it cannot happen again.
They apply to every change, by a person or an AI.

## The ten rules

1. Look at the running app and the code before changing anything.
2. List the parts the change will touch.
3. Use what is there. One role system, one permission list, one menu, one settings page.
4. Extend, don't replace.
5. Look for clashes with existing features first.
6. Show a short plan to the owner before a large change.
7. Show the database plan before changing tables. Migrations only add. Never edit one that has run.
8. Make a restore point: a commit to go back to, and a copy of any table a migration changes
   (`src/db/backup.ts`).
9. Work in small steps that each go live on their own.
10. Test what was there before, not only what is new.

**Nothing that works is removed or hidden without the owner's clear yes.** In the summary of a change,
say what is new, what was changed, what was left alone, and what (if anything) is being retired.

## Checks that enforce this

`.github/workflows/checks.yml` runs all of these on every push. Run them yourself first:

| Command | What it covers |
| --- | --- |
| `npm run typecheck` and `npm run lint` | The code fits together |
| `npm test` | The rules, on a real database |
| `npm run e2e:build` then `npm run e2e` | Screens, in a real browser, on a local database named `tutorlink_e2e` |

| Area | Where it is checked |
| --- | --- |
| No page disappears | `src/__tests__/routes.test.ts` against `src/__tests__/routes.txt` |
| Signing in and out, two-step, devices | `e2e/admin-entry`, `e2e/sign-out`, `e2e/settings`, `security.test.ts`, `settings.test.ts` |
| Roles and permissions | `e2e/access` (every admin page, every role), `admin-access.test.ts`, `admin.test.ts`, `admin-console.test.ts` |
| Menus on every screen size | `e2e/menu`, `e2e/desktop-nav`, `navigation.test.ts` |
| Payments, payouts, refunds | `payments.test.ts`, with a pretend Flutterwave. Never test on the live site. |
| Bookings | `bookings.test.ts` |
| Verification | `access.test.ts`, `services.test.ts`, `guardians.test.ts` |
| Profile and photos | `e2e/profile`, `profile.test.ts`, `profile-images.test.ts` |
| Messages, support, newsletters | `chat-support.test.ts`, `notifications.test.ts`, `moments-newsletters.test.ts` |
| TutorLink 365, marketplace | `engagement.test.ts`, `growth.test.ts`, `marketplace.test.ts`, `printed.test.ts` |

## When something is retired on purpose

With the owner's yes, delete its line from `routes.txt` in the same commit and say so in the commit
message. If an address moves, leave a redirect behind.

## Going back

1. In Vercel, open Deployments, pick the last good one and choose Instant Rollback. The database is not touched.
2. Migration 0019 has a matching undo in `drizzle/rollback/`. It is only for a database whose app was rolled back too.
3. The copy made before 0019 is in the schema `backup_before_0019` for 60 days.
