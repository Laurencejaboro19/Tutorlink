# TutorLink

Location-aware tutoring marketplace for Nigeria: students find verified tutors by **State → LGA → city** (or online), compare packages, book and pay through **Flutterwave**, review completed sessions, take **daily challenges**, climb **leaderboards**, earn **rewards and referral credits**. Tutors manage packages, availability, service areas, bookings, earnings, subscriptions (Free / Premium / Premium+) and their own challenges. Admins verify tutors, moderate, reconcile payments and approve rewards — every sensitive action is audited.

## Architecture

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **Next.js 16 (App Router), React 19, TypeScript strict** | One deployable: server components for data-heavy pages, server actions for mutations, route handlers for webhooks/cron. Vercel-native. |
| Styling | **Tailwind CSS v4** with brand tokens in `src/app/globals.css` (blue `#024EA2`, teal `#01A09C` taken from the logo) | Consistent, small, no component-library lock-in. |
| Database | **PostgreSQL 16 + Drizzle ORM** (`src/db/schema.ts`), SQL migrations in `/drizzle` | Relational integrity: FKs, unique/idempotency keys, CHECK constraints and a `btree_gist` **EXCLUDE** constraint that makes overlapping tutor bookings impossible at the database level. |
| Auth | Own implementation: argon2id password hashes, DB-backed sessions (httpOnly cookie, hashed token), one-time tokens for email verification/reset, DB-backed rate limiting | No third-party dependency on the critical path; every page/action authorises on the server (`requireUser/requireTutor/requireAdmin`, `assert*`). |
| Payments | **Flutterwave v3** Standard checkout, `/transactions/{id}/verify`, refunds, transfers (payouts, gated) | Server-initiated, server-verified, idempotent webhooks, auditable ledger. |
| Background jobs | **Vercel Cron** → `/api/cron/daily` and `/api/cron/cycles` (secured with `CRON_SECRET`, run-once keys in `cron_runs`) | Holds expire, sessions auto-complete, subscriptions expire, cycles finalize and rewards distribute without anyone opening the app. |
| Tests | **Vitest** against a real PostgreSQL test database | Business rules are tested where they live (services), not mocked away. |

Service boundaries live in `src/server/*.ts` (trusted code only): `payments`, `ledger`, `bookings`, `subscriptions`, `plans`, `credits`, `referrals`, `challenges`, `leaderboards`, `ranking`, `search`, `refunds`, `payouts`, `admin`. UI never computes prices, commissions, scores, balances or eligibility.

See `docs/CONVENTIONS.md` for engineering rules.

## Local setup

```bash
# 1. PostgreSQL (any 14+). Create two databases:
createdb tutorlink && createdb tutorlink_test

# 2. Environment
cp .env.example .env.local        # fill DATABASE_URL, AUTH_SECRET, ADMIN_BOOTSTRAP_EMAIL, Flutterwave TEST keys
#    .env.test is committed and points at tutorlink_test (no secrets)

# 3. Install, migrate, seed reference data (37 states, 774 LGAs, cities, subjects, exams, plans)
npm install
npm run db:migrate
npm run db:seed

# 4. Run
npm run dev          # http://localhost:3000
```

The first account registered with `ADMIN_BOOTSTRAP_EMAIL` becomes a **super admin**. Email verification links are logged to the server console (and shown in the UI outside production) until SMTP or Resend is configured (or while `EMAIL_DEBUG_LINKS=true`).

### Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` / `npm run build` / `npm start` | Next.js |
| `npm run db:generate` | Create a migration from schema changes (never edit applied migrations) |
| `npm run db:migrate` | Apply migrations (`drizzle/`) |
| `npm run db:seed` | Idempotent reference data (safe on every deploy) |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm test` | Vitest integration tests against `tutorlink_test` |
| `npm run check` | typecheck + lint + test |
| `npm run e2e:build` then `npm run e2e` | Browser tests against a local database named `tutorlink_e2e` |

Every push runs all of them (`.github/workflows/checks.yml`). The rules for changing this app safely are in `docs/SAFEGUARDS.md`.

## Environment variables

See `.env.example`. Required in production: `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `AUTH_SECRET` (≥32 random bytes), `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_PUBLIC_KEY`, `FLUTTERWAVE_WEBHOOK_HASH`, `CRON_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`. Optional: `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS` (e.g. Gmail App Password) or `RESEND_API_KEY`, plus `EMAIL_FROM` (email delivery); `EMAIL_DEBUG_LINKS=true` shows links on screen during first setup only, `PAYOUTS_ENABLED=true` (only after the go-live checklist), `FLUTTERWAVE_MODE=live`, `BLOB_READ_WRITE_TOKEN` (document storage, below).

### Document storage

Tutors upload identity and qualification evidence (PDF/JPG/PNG/WebP, max 8 MB) through `/tutor/profile`; the bytes go to Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set, and to `.uploads/` on the server's own disk when it is not. The `documents` table holds only metadata plus the storage key and blob URL, and the reference stored on the tutor's record is `doc:<uuid>` (older free-text references still render, labelled as declared by the tutor).

* **`BLOB_READ_WRITE_TOKEN`** — create a **private** Blob store in the Vercel dashboard (Storage → Blob) and connect it to the project; Vercel injects this variable. Set it in Production and Preview.
* **Private store** — the Blob store is created with private access and uploads use `access: "private"`, so a blob URL on its own does not open the file; reading needs the store token, which only the server holds. Keys still carry a random UUID and `addRandomSuffix`, the URL is stored server-side only and is never sent to a browser, and bytes are served exclusively through `/api/documents/[id]`, which re-checks the viewer (owner, or a `super`/`moderator` admin) against the database and audits every admin view of someone else's document.
* **Local fallback** — without the token, files are written under `.uploads/<uuid>/<name>` (git-ignored). This is for development only: the folder is not shared between serverless instances and does not survive a redeploy.
* Replacing an identity document resets verification to *pending* and soft-deletes the superseded file (row flagged, object removed from storage).

## Notification emails

Every event that writes an in-app notification can also be emailed. `notify()` (`src/lib/notify.ts`) stays
inside the caller's transaction: it writes the in-app row and decides `notifications.email_status`
(`queued` or `skipped`) — it never sends, because an SMTP round-trip inside a booking or payment
transaction would hold a database transaction open on the network.

**Categories** (`src/lib/notification-prefs.ts`) map each notification `type` to one switch, all ON by
default, each overridable per user in `users.email_prefs` (jsonb) from **Account settings → Notification
emails** (`/account#notifications`):

| Category | Covers |
| --- | --- |
| `bookings` | confirmations, cancellations, reschedules, reminders, dispute outcomes, new reviews |
| `payments` | payment results, refunds, payouts, credits, subscription changes |
| `account` | identity/qualification decisions, admin access, account reinstatement |
| `rewards` | referral milestones, leaderboard placements, reward decisions |
| `messages_admin` | report outcomes, listing removals, challenge review decisions |

A type that is **not** in the map stays in-app only — a new `notify()` call can never start emailing people
by accident. Rows are also marked `skipped` (with the reason in `email_error`) when the user turned the
category off, the address is not verified, or the account was deleted. There is no promotional category
because nothing here sends marketing email; a future one must default to OFF.

**Queue and workers.** `flushEmailQueue({ limit })` (`src/server/email-queue.ts`) claims queued rows
oldest-first with `SELECT … FOR UPDATE SKIP LOCKED`, incrementing `email_attempts` in the claiming
statement; that counter is also the backoff cursor (next attempt due at
`email_queued_at + [0, 5, 20, 60] minutes`), so two workers never send the same row twice. It renders the
shared layout (`src/lib/email-templates.ts` — inline styles, 560px, text wordmark, no remote images, no
tracking pixel, plain-text alternative), calls `sendEmail()`, and records `sent` or `failed` with the
provider's error. Up to **4 attempts**, then the row is left `failed`. It returns
`{ claimed, sent, failed, skipped, providerConfigured }`.

With **no provider configured** nothing is attempted: due rows become `skipped` with the reason and
`providerConfigured: false`, so an unconfigured deployment never builds a backlog of failures that never
happened. Preferences are enforced again at send time, so switching a category off stops mail that is
already queued. Admins see 7-day queued/sent/failed/skipped counts on the admin overview.

**Schedules.** `/api/cron/email` runs the flush (run key `email:<YYYY-MM-DDTHH:MM>Z`, so it may run many
times a day), and `/api/cron/daily` runs a flush as its last step (safety net, and the only email run on a
Hobby plan). `vercel.json` schedules `/api/cron/email` **daily** (`15 2 * * *`) because the Vercel **Hobby
plan only allows daily cron jobs**; on a **Pro plan** change that entry's schedule to `*/5 * * * *` for a
five-minute cadence. Either route can be run by hand:

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/email | jq
```

**Configuring a provider.** Set either SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — e.g. Gmail
with an App Password) **or** `RESEND_API_KEY`, plus `EMAIL_FROM` (`"TutorLink <no-reply@your-domain>"`). SMTP
wins when both are set. Verify your sending domain (SPF/DKIM) before going live. The account page and the
admin overview both state whether delivery is configured; neither ever shows the credentials.

## Payments: test mode vs live mode

* **Test mode** — keys contain `_TEST-`. Use Flutterwave's test cards; no money moves. This is the mode for every environment except production.
* **Live mode** — live keys, `FLUTTERWAVE_MODE=live`. Requires an approved Flutterwave merchant account, settlement bank account and a webhook secret hash. Payouts additionally need `PAYOUTS_ENABLED=true` and a funded Flutterwave balance.

Flow: `createPaymentIntent` → `/pay/[id]` asks Flutterwave for a hosted link (`POST /v3/payments`, unique `tx_ref`) → customer pays → Flutterwave redirects to `/payments/callback` **and** posts a webhook to `/api/webhooks/flutterwave`. Both paths call `GET /v3/transactions/{id}/verify` and converge in `applyVerification`, which locks the payment row and applies the result once (status, amount and currency must match). The redirect alone never confirms anything.

### Webhook configuration

Dashboard → Settings → Webhooks → URL `https://<your-domain>/api/webhooks/flutterwave`, secret hash = `FLUTTERWAVE_WEBHOOK_HASH`. Requests without a matching `verif-hash` header get **401**. Events are stored in `webhook_events` with a unique key (`event:id:status`), so duplicates and out-of-order deliveries are harmless; failed processing returns 500 so Flutterwave retries.

Two event types are handled:

* **`charge.completed`** — a booking or subscription payment. The transaction is re-verified with `GET /v3/transactions/{id}/verify` and settled by `applyVerification`.
* **`transfer.completed`** — a tutor payout. Flutterwave sends this for **both** outcomes, distinguished only by `data.status` (`SUCCESSFUL` / `FAILED`), so the transfer is read back with `GET /v3/transfers/{id}` and that result decides. A success closes the payout; a failure reverses the ledger debit and returns the money to the tutor's available balance. Both paths are idempotent and lock the payout row, so a replayed delivery cannot pay twice or refund twice. Until this webhook is configured, finance can still close payouts by hand in `/admin/payments/payouts`.

## Money model

* All amounts are NGN `numeric(12,2)`; arithmetic is done in kobo as `bigint` (`src/lib/money.ts`).
* `ledger_entries` is append-only. A ₦10,000 booking on the Free plan produces `payment_received +10000`, `processing_fee −fee`, `platform_commission +3000`, `tutor_earning +7000`. Premium: 2000/8000. Premium+: 1000/9000. The commission rate is **snapshotted on the booking** at booking time.
* Refunds post negative `refund` rows against commission and earning (proportional to the refund %) and a `refund` cash row when the provider refund completes. Nothing is ever rewritten.
* Platform **credits** (`credit_entries`) are separate from cash and from tutor earnings; the balance is the sum of `available` entries; redemptions are capped at 50% of a booking (configurable) and reversed automatically if the booking fails.
* Processing fees are absorbed on the platform side of the commission (configurable policy `payments.refund_fee_policy`).

## Performance

`scripts/bench.ts` measures the hot reads against a realistically sized database
(5,000 listed tutors, 15,000 published packages, 25,000 users, 60,000 completed bookings,
30,000 reviews — generated in seconds, see the script header). Measured on local
PostgreSQL 16:

| Query | median | p95 |
| --- | --- | --- |
| Tutor search, no filters | 22 ms | 35 ms |
| Tutor search, subject + state + format | 26 ms | 33 ms |
| Tutor search, physical in one LGA | 3 ms | 5 ms |
| Tutor search sorted by price | 33 ms | 53 ms |
| Leaderboard, nationwide top 50 | 3 ms | 3 ms |
| Leaderboard, by state | 3 ms | 5 ms |

Search carries a per-tutor `min(price)` so results can show "from ₦x" and be sorted by it;
`packages_tutor_price_idx` makes that index-only. Sorting by price is the slowest path
because the minimum has to be computed for every match before the page is taken — still
well inside a frame budget at this scale. No caching or read replica is needed yet; add
one only when a measurement says so, and re-run the benchmark first:

```bash
createdb tutorlink_load
DATABASE_URL=postgres://…/tutorlink_load npm run db:migrate && … npm run db:seed
DATABASE_URL=postgres://…/tutorlink_load npx tsx --require ./scripts/server-only-shim.cjs scripts/bench.ts
```

## Business rules you can change without code

`/admin/settings` (super admins) edits `platform_settings`; defaults are in `src/lib/settings.ts`: hold minutes, cancellation windows and refund %, free-plan package limit, referral amounts, credit redemption cap, challenge limits, leaderboard cycle length / top N / reward value / cash eligibility, tutor-reward thresholds, ranking priors, payout minimums.

Plan prices and commission rates are rows in `subscription_plans` (editable in `/admin/subscriptions`).

### Policies that are explicit defaults, not commitments

* Student cancellation ≥24h before start: 100% refund; later: 50%; after start: 0%. Tutor cancellation / tutor no-show: 100% refund and a ranking penalty.
* Upgrades start a new 30-day period immediately (no proration); renewals extend the current period; cancellation keeps benefits until period end; expiry never removes packages.
* Cash reward eligibility = a completed paid session ≥ ₦2,000 within the cycle; everyone else in the top 10 receives credit. Cash rewards are approved by finance and paid by bank transfer; they are never automatic.
* Premium+ tutors receive leaderboard recognition but no further plan reward.

## Tutor ranking (documented model)

`src/server/ranking.ts`: Bayesian rating (prior 4.2 with weight 5 so one 5★ review cannot beat an established tutor) 45%, completion rate 20%, response speed 10%, repeat students 10%, volume 5%, verification 5%, plus a fading 30-day new-tutor boost. Search adds location and subject relevance at query time. Paid plans add a small disclosed boost and results are labelled **Promoted** when a boost is in play.

## Security measures implemented

* Server-side authorisation on every page (layouts) and every server action (`assert*`), ownership re-checked against the database; admin roles `super | moderator | finance` with separate powers.
* argon2id hashes; sessions stored hashed; password reset revokes all sessions; login/registration/reset rate-limited per IP in Postgres.
* Prices, commissions, credit usage, scores and reward eligibility are computed only on the server; correct answers are never sent to the client before submission.
* Idempotency keys on ledger, credits, referral milestones, rewards, webhook events, cron runs; `FOR UPDATE` row locks around state transitions; DB CHECK + EXCLUDE constraints.
* Secrets never reach the browser; bank account numbers are AES-256-GCM encrypted; identity document references are visible only to moderators/super admins.
* Security headers (HSTS, nosniff, frame deny, referrer policy), `robots.txt` blocks private areas, soft-delete with data minimisation for NDPA.

## Deployment (Vercel)

1. Create a Postgres database (Neon via Vercel Marketplace, Supabase, or any managed Postgres) and copy its connection string.
2. Import the GitHub repo into Vercel. Build uses `vercel-build` (migrate → seed → `next build`), so `DATABASE_URL` must be set **before the first deploy**.
3. Add the environment variables above (Production + Preview). Set `NEXT_PUBLIC_APP_URL` to the production URL.
4. Deploy. Cron jobs come from `vercel.json`. Verify `https://<domain>/api/health` returns `{ ok: true }`.
5. Configure the Flutterwave webhook (above) and register your admin account with `ADMIN_BOOTSTRAP_EMAIL`.

### Backups and recovery

Use the database provider's point-in-time recovery / daily snapshots (Neon and Supabase include this). The application holds no state outside PostgreSQL. To restore: restore the database snapshot, redeploy the same commit, re-run `npm run db:seed` (idempotent).

### External accounts required

* GitHub (source), Vercel (hosting + cron), PostgreSQL provider, Flutterwave merchant account (test keys for staging, live keys + webhook hash for production), optional Resend (email).

## Status: implemented · tested · production-ready?

See the delivery report in the pull request / project notes for the per-feature matrix. In short: the marketplace, bookings, payment verification, ledger, subscriptions, referrals, challenges, leaderboards, rewards and admin console are implemented with automated tests; **live** payments and payouts require Flutterwave merchant approval and a production review of the policies above before launch.
