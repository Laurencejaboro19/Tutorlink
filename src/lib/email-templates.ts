import { APP_NAME } from "./brand";
import { appUrl } from "./email";
import { categoryMeta, type CategoryKey } from "./notification-prefs";

/**
 * One plain HTML layout for every notification email, plus the plain-text alternative
 * generated from the same content.
 *
 * Deliberate constraints (email clients are not browsers, and privacy matters):
 *   - inline styles only, single column, max-width 560px, no <style> block, no media queries
 *   - the wordmark is text in the brand colours; no remote images, so nothing to block
 *   - no tracking pixel, no redirect wrapper: links point straight at the app
 *   - every interpolated value is escaped and defaulted, so "undefined" can never render
 */

export const ORG_NAME = APP_NAME;
const BRAND = "#024EA2";
const TEAL = "#01A09C";
const INK = "#1f2733";
const MUTED = "#5b6676";
const BORDER = "#e4e8ee";
const PREFS_PATH = "/settings/notifications";

export type NotificationEmailInput = {
  user: { fullName?: string | null; displayName?: string | null; email?: string | null };
  title: string;
  body: string;
  href?: string | null;
  category: CategoryKey;
};

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** First name for the greeting; falls back to a neutral greeting rather than a blank. */
export function firstName(user: { fullName?: string | null; displayName?: string | null }): string {
  const source = (user.displayName ?? "").trim() || (user.fullName ?? "").trim();
  const first = source.split(/\s+/)[0] ?? "";
  return first || "there";
}

/** Absolute URL for a notification href. Relative paths are resolved against the app URL. */
function linkFor(href?: string | null): string | null {
  const h = (href ?? "").trim();
  if (!h) return null;
  if (/^https?:\/\//i.test(h)) return h;
  return appUrl(h.startsWith("/") ? h : `/${h}`);
}

/** Paragraph-aware body: blank lines split paragraphs, single newlines become <br>. */
function bodyHtml(body: string) {
  return body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px;color:${INK};font-size:15px;line-height:1.55">${escapeHtml(p).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function ctaLabel(href: string) {
  if (/\/bookings?/.test(href)) return "View the session";
  if (/\/earnings|\/payments|\/credits/.test(href)) return "View the details";
  if (/\/profile/.test(href)) return "Open your profile";
  return "Open TutorLink-NG";
}

export function renderNotificationEmail(input: NotificationEmailInput): RenderedEmail {
  const title = (input.title ?? "").trim() || `${ORG_NAME} update`;
  const body = (input.body ?? "").trim();
  const name = firstName(input.user);
  const link = linkFor(input.href);
  const prefsUrl = appUrl(PREFS_PATH);
  const meta = categoryMeta(input.category);

  const button = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px">
              <tr>
                <td align="center" bgcolor="${BRAND}" style="border-radius:8px">
                  <a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(ctaLabel(link))}</a>
                </td>
              </tr>
            </table>
            <p style="margin:8px 0 0;color:${MUTED};font-size:12px;line-height:1.5">If the button does not work, copy this link into your browser:<br /><span style="color:${MUTED}">${escapeHtml(link)}</span></p>`
    : "";

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f5f7fa">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(body.slice(0, 120))}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5f7fa">
      <tr>
        <td align="center" style="padding:24px 12px">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#ffffff;border:1px solid ${BORDER};border-radius:12px;font-family:Arial,Helvetica,sans-serif">
            <tr>
              <td style="padding:20px 24px 0">
                <span style="font-size:20px;font-weight:bold;letter-spacing:-0.2px;color:${BRAND}">Tutor</span><span style="font-size:20px;font-weight:bold;letter-spacing:-0.2px;color:${TEAL}">Link</span>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px 24px">
                <h1 style="margin:0 0 12px;color:${INK};font-size:19px;line-height:1.35">${escapeHtml(title)}</h1>
                <p style="margin:0 0 12px;color:${INK};font-size:15px;line-height:1.55">Hi ${escapeHtml(name)},</p>
                ${bodyHtml(body)}
                ${button}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px 20px;border-top:1px solid ${BORDER}">
                <p style="margin:0 0 6px;color:${MUTED};font-size:12px;line-height:1.5">You are getting this because “${escapeHtml(meta.label)}” emails are on for your account.<br /><a href="${escapeHtml(prefsUrl)}" style="color:${BRAND};text-decoration:underline">Change your email preferences</a></p>
                <p style="margin:0;color:${MUTED};font-size:12px;line-height:1.5">${escapeHtml(ORG_NAME)} · Nigeria</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `${ORG_NAME}`,
    "",
    title,
    "",
    `Hi ${name},`,
    "",
    body,
    ...(link ? ["", `${ctaLabel(link)}: ${link}`] : []),
    "",
    "—",
    `You are getting this because "${meta.label}" emails are on for your account.`,
    `Change your email preferences: ${prefsUrl}`,
    `${ORG_NAME} · Nigeria`,
    "",
  ].join("\n");

  return { subject: title, html, text };
}
