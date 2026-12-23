import "server-only";
import { APP_NAME } from "./brand";

/**
 * Email delivery. Providers, in order of preference:
 *   1. SMTP (SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS) — e.g. Gmail with an App Password
 *   2. Resend (RESEND_API_KEY)
 * When neither is configured the message is logged server-side. The verification link is
 * returned to the UI only outside production, or when EMAIL_DEBUG_LINKS=true (a temporary
 * operator switch for first setup — turn it off once a provider is configured, because it
 * lets anyone complete verification without owning the inbox).
 * Delivery is never claimed when it has not happened.
 */
export type SentEmail = { delivered: boolean; debugLink?: string; error?: string; id?: string };

function debugLinksAllowed() {
  return process.env.NODE_ENV !== "production" || process.env.EMAIL_DEBUG_LINKS === "true";
}

/**
 * True when this deployment can actually hand a message to a provider. Used by the
 * notification queue (so an unconfigured deployment marks mail "skipped" instead of
 * collecting fake failures) and by the account page. Reports configuration only —
 * never the credentials themselves.
 */
export function emailProviderConfigured() {
  return Boolean((process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.RESEND_API_KEY);
}

/**
 * True when newsletters have a proper bulk sender: a Resend key plus a From address on a domain
 * verified there (NEWSLETTER_FROM). Without it they go through the ordinary mailbox, slowly.
 */
export const bulkSenderConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.NEWSLETTER_FROM);

export type OutgoingEmail = { to: string; subject: string; html: string; text: string; debugLink?: string; headers?: Record<string, string>; bulk?: boolean };

export async function sendEmail(opts: OutgoingEmail): Promise<SentEmail> {
  const viaBulk = !!opts.bulk && bulkSenderConfigured();
  const from = (viaBulk ? process.env.NEWSLETTER_FROM : process.env.EMAIL_FROM) ?? `${APP_NAME} <no-reply@localhost>`;
  const debugLink = debugLinksAllowed() ? opts.debugLink : undefined;

  if (!viaBulk && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const nodemailer = await import("nodemailer");
      const port = Number(process.env.SMTP_PORT ?? 465);
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      const info = await transport.sendMail({ from, to: opts.to, subject: opts.subject, text: opts.text, html: opts.html, headers: opts.headers });
      return { delivered: true, id: info.messageId };
    } catch (e) {
      console.error("[email:smtp] failed", e instanceof Error ? e.message : e);
      return { delivered: false, error: e instanceof Error ? e.message : "send failed", debugLink };
    }
  }

  const key = process.env.RESEND_API_KEY;
  if (key) {
    try {
      const { Resend } = await import("resend");
      const resend = new Resend(key);
      const res = await resend.emails.send({ from, to: opts.to, subject: opts.subject, html: opts.html, text: opts.text, headers: opts.headers });
      if (res.error) return { delivered: false, error: res.error.message, debugLink };
      return { delivered: true, id: res.data?.id };
    } catch (e) {
      return { delivered: false, error: e instanceof Error ? e.message : "send failed", debugLink };
    }
  }

  console.info(`[email:not-configured] to=${opts.to} subject="${opts.subject}"${opts.debugLink ? ` link=${opts.debugLink}` : ""}`);
  return { delivered: false, debugLink };
}

export function appUrl(path = "") {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return base + path;
}
