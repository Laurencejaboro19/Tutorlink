import "server-only";
import { callService, json, ServiceError } from "@/server/services";

/** Termii (developers.termii.com). The base address is shown on each account's own dashboard. */
export async function sendText(phone: string, text: string) {
  const base = (process.env.TERMII_BASE_URL ?? "").trim().replace(/\/+$/, "");
  await callService("sms", "termii", "code", async (signal) => {
    if (!/^https:\/\/([a-z0-9-]+\.)*termii\.com$/.test(base)) throw new ServiceError("TERMII_BASE_URL is not a Termii address.", false);
    const r = await json<{ code?: string }>(`${base}/api/sms/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: process.env.TERMII_API_KEY, to: phone.replace("+", ""), from: process.env.TERMII_SENDER_ID, sms: text, type: "plain", channel: process.env.TERMII_CHANNEL || "dnd" }),
      signal,
    });
    if (r.code !== "ok") throw new ServiceError("The service did not accept the message.", false);
  });
}
