# TutorLink-NG: what changed and how to run it

This file sums up the December 2026 upgrade of TutorLink into TutorLink-NG. The app is
the same Next.js + Postgres codebase; every change is additive and covered by migrations
0005 to 0008. No user data was deleted.

## Phases

| Phase | Commit | What it added |
| --- | --- | --- |
| 1 | 5f88986 | Brand from env vars, light/dark/system themes with no flash, security headers (CSP, COOP/CORP), safer redirects, sign-in rate limits, escaped email templates, `npm audit` clean |
| 2 | df3bf2f | Nine admin roles over 28 permissions, TOTP two-step sign-in for admins with step-up codes, Super Admin command centre, admins and overrides, premium grants and codes, emergency switches, security page |
| 3 | 27c1436 | Database-driven course catalogue (Academia / Non-Academia / Technical, Primary 1 to doctoral), guardian accounts and wards, adult learner profile, camera identity check with a human review queue, tutor teaching methods/skills/starting fee |
| 4 | d2fff3a | Private tutor ↔ student/guardian chat, structured price offers and agreements, support inbox, report-gated chat investigation |
| 5 | see git log | Analytics dashboard with CSV export, platform health page, daily health alerts, guardian and unread shortcuts on the dashboard, docs |

## Environment variables

Required: `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`.

Payments: `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH` (must equal the secret hash
in the Flutterwave dashboard, live mode), `FLUTTERWAVE_MODE` (`live` or `test`),
`PAYOUTS_ENABLED` (keep `false` until payouts are tested).

Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (or `RESEND_API_KEY`).

Files: `BLOB_READ_WRITE_TOKEN` (Vercel Blob, private).

Brand: `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_SUPPORT_EMAIL`. The domain TutorLink.ng is not
bought; once it is, set `NEXT_PUBLIC_APP_URL` to it and add it in Vercel → Domains.

Admin bootstrap: `ADMIN_BOOTSTRAP_EMAIL` becomes Super Admin on first sign-in.

## Things that need an outside account

The page `/admin/services` shows the state of each one and has a Try it button and a switch.
Every service is off until its keys are in the deployment settings AND it is switched on.
Code: `src/server/services.ts` (what exists, on or off, call log), `src/server/providers/`.

| Service | Company | Settings names | Until then |
|---|---|---|---|
| Phone codes | Termii | `TERMII_API_KEY`, `TERMII_SENDER_ID`, `TERMII_BASE_URL` (`TERMII_CHANNEL`, default dnd) | Staff call the number |
| Phone codes | or Dojah | `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `DOJAH_SENDER_ID` | |
| NIN check, face match | Dojah | `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` (`DOJAH_ENV=sandbox` for practice) | Staff compare by eye |
| Live-person check | AWS Rekognition | `REKOGNITION_REGION`, `REKOGNITION_ACCESS_KEY_ID`, `REKOGNITION_SECRET_ACCESS_KEY` | Our camera step, judged by staff |
| Live-person check | or Dojah | the same Dojah keys | |
| Virus scan | Cloudmersive | `CLOUDMERSIVE_API_KEY` | Files that can run programs are refused; no scan |
| Bulk email | Resend | `RESEND_API_KEY`, `NEWSLETTER_FROM`, `RESEND_WEBHOOK_SECRET` (webhook `/api/webhooks/email`, events delivered, bounced, complained) | The mailbox, in small numbers |
| Payouts | Flutterwave | `PAYOUTS_ENABLED=true`, and `PAYOUTS_PROXY_URL` because transfers need a fixed server address | Finance pays by bank and records the reference |

- The AWS user needs `rekognition:CreateFaceLivenessSession`, `rekognition:GetFaceLivenessSessionResults`,
  `rekognition:StartFaceLivenessSession`, `rekognition:CompareFaces` and `sts:GetFederationToken`.
  `REKOGNITION_REGION` is read when the site is built (it opens the page's security policy), so redeploy after setting it.
- Automatic identity checks only accept the identity step on a full pass (live person, face matches the ID
  photo and the national record, same name, number not used elsewhere, 18 or older). Everything else goes to a
  person with the results. They never reject anybody and never give final approval.
- `ADMIN_INVITES="email:role"` makes a waiting admin invitation at the next release. It is honoured once, for a confirmed email.
- **Off-site backups.** The database is on Neon through Vercel. Neon keeps point-in-time
  history for a limited window depending on the plan. For a separate copy, schedule
  `pg_dump` to storage you control (for example a GitHub Action with the database URL as a
  secret, writing to an S3/R2 bucket), and test a restore.
- **Outside monitoring.** `/admin/health` and the daily alert only see what the app can see.
  An uptime monitor (for example Better Stack or UptimeRobot on `/api/health`) and error
  tracking (for example Sentry) would catch the site being down.

## Where things live

- Permissions: `src/lib/permissions.ts`; admin guard `requireAdmin` / `assertAdmin` in `src/lib/auth.ts`.
- Two-step sign-in: `src/lib/totp.ts`, `src/server/mfa.ts`, `/security/two-step`.
- Emergency switches: `src/lib/features.ts`, `/admin/emergency`.
- Catalogue: `src/server/catalogue.ts`, `/admin/courses`, `/courses`.
- Guardians: `src/server/learners.ts`, `/dashboard/learners`.
- Identity checks: `src/server/verification.ts`, `/verify`, `/admin/verification`.
- Chat and offers: `src/server/chat.ts`, `/messages`, `/book/[packageId]?agreement=…`.
- Support: `src/server/support.ts`, `/support`, `/admin/support`.
- Analytics and health: `src/server/analytics.ts`, `src/server/monitoring.ts`, `/admin/analytics`, `/admin/health`.
- Daily job (`/api/cron/daily`): holds, payments, subscriptions, ranks, emails, ID frame purge (30 days after a decision), expired verifications (2 years), stale offers, health alerts.

- Central verification: `src/server/access.ts`, row policies in `src/db/row-security.ts`, `/admin/verification/people`, `/admin/verification/rules`.
- TutorLink 365: `src/server/engagement.ts`, `src/server/credits.ts`, `/dashboard/365`, `/admin/365`.
- Moments: `src/lib/moments.ts`, `src/server/moments.ts`, `/admin/moments`.
- Newsletters: `src/server/newsletter.ts`, `src/lib/newsletter-blocks.ts`, `/admin/newsletters`.
- Marketplace: `src/server/products.ts` (life of a product), `src/server/product-orders.ts` (sales, refunds, reports), `src/server/product-files.ts` (uploads, versions, library links, watermark), `/materials`, `/library`, `/tutor/marketplace`, `/admin/marketplace`.
- TutorLink Originals: `src/server/originals.ts`, `/originals`, `/publishing`.

## Marketplace and Originals in short

- The database guards refuse a product, a price or a publication that breaks the rules, even when
  the app is bypassed (`drizzle/0015_marketplace_guards.sql`).
- Only a verified tutor with Premium+ can add or change products. When the plan ends, products stay on
  sale for `marketplace.lapse_grace_days` and are then hidden. Buyers keep what they bought.
- A live product is never edited in place. Changes wait as a new version until a reviewer approves them.
- Sales use the same payments, commission, ledger, refund and payout tables as sessions.
  An earning can be withdrawn after `marketplace.hold_days`, later while a problem is open.
- Files are private. A download needs the buyer's session and a link signed for that buyer, which runs
  out after 10 minutes (4 hours for watching).
- Every file a buyer opens or downloads carries their name and order number (`src/lib/file-marks.ts`):
  PDFs on each page, Word, PowerPoint, Excel and e-books in a visible line, pictures, audio and video
  inside the file. The on-page video player also shows the name. It names the source of a shared copy;
  it does not stop copying.
- Interactive packages (`src/lib/web-package.ts`): a ZIP with an `index.html`, up to 25 MB. It runs at
  `/play/...` in a frame with no session, no access to our pages and no connection to other sites.
- Printed goods (`src/server/deliveries.ts`): copies are set aside at checkout, the seller enters the
  courier, the buyer confirms arrival (or it counts as arrived after `marketplace.arrive_days`), and only
  then do the hold days start. No commission on the delivery cost. Addresses are erased after 90 days.
- Types and contents are checked, a virus scan runs when that service is on, and a person opens each file before approval.
- An Original cannot be published until its rights are on record. A commissioned work needs the signed
  transfer or licence uploaded. Paying for it is not enough.
- Payment tests use a stand-in. Never point them at the live key.

## Checks

```
npx next typegen && npx tsc --noEmit && npx eslint src --max-warnings=0
npm test        # needs a Postgres test database, see README
npm run build
```
