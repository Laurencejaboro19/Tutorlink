/** Browser tests run on their own local database, never on a real one. */
export const E2E_ENV: Record<string, string> = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://postgres@localhost:5432/tutorlink_e2e?host=/tmp",
  NEXT_PUBLIC_APP_URL: "http://localhost:3100",
  AUTH_SECRET: "e2e-secret-00000000000000000000000000000000000",
  FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-fake",
  FLUTTERWAVE_WEBHOOK_HASH: "e2e-webhook-hash",
  FLUTTERWAVE_MODE: "test",
  PAYOUTS_ENABLED: "false",
  CRON_SECRET: "e2e-cron-secret",
  ADMIN_BOOTSTRAP_EMAIL: "first.owner@e2e.local",
  EMAIL_DEBUG_LINKS: "true",
};
if (!/tutorlink_e2e\b/.test(E2E_ENV.DATABASE_URL)) throw new Error("Browser tests only run on a database called tutorlink_e2e.");
Object.assign(process.env, E2E_ENV);
