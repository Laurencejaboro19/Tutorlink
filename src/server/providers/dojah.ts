import "server-only";
import { callService, dojahSandbox, json, type ServiceKey } from "@/server/services";

/** Dojah (docs.dojah.io): NIN with selfie, face against ID photo, single-picture liveness, and text messages. */
const base = () => (dojahSandbox() ? "https://sandbox.dojah.io" : "https://api.dojah.io");
const headers = () => ({ Authorization: process.env.DOJAH_SECRET_KEY ?? "", AppId: process.env.DOJAH_APP_ID ?? "", "Content-Type": "application/json" });
const post = <T>(service: ServiceKey, what: string, path: string, body: unknown) => callService(service, "dojah", what, (signal) => json<{ entity?: T }>(base() + path, { method: "POST", headers: headers(), body: JSON.stringify(body), signal }).then((r) => (r.entity ?? {}) as T));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

export async function ninWithSelfie(nin: string, selfie: Buffer, threshold: number) {
  const e = await post<{ firstname?: string; first_name?: string; surname?: string; last_name?: string; middlename?: string; birthdate?: string; date_of_birth?: string; selfie_verification?: { confidence_value?: number; match?: boolean } }>("identity", "nin", "/api/v1/kyc/nin/verify", { nin, selfie_image: selfie.toString("base64"), threshold });
  const score = n(e.selfie_verification?.confidence_value);
  // Written day first. Only the age is used, and it is not kept.
  const [d, m, y] = (e.birthdate ?? e.date_of_birth ?? "").split(/[-/]/).map(Number);
  const born = y > 1900 ? new Date(Date.UTC(y, m - 1, d)) : null;
  const age = born ? Math.floor((Date.now() - born.getTime()) / (365.25 * 86_400_000)) : null;
  return { age, names: [e.firstname ?? e.first_name, e.middlename, e.surname ?? e.last_name].filter((x): x is string => !!x), score, matched: e.selfie_verification?.match === true && score !== null && score >= threshold };
}

export async function faceToDocument(selfie: Buffer, document: Buffer, threshold: number) {
  const e = await post<{ selfie?: { confidence_value?: number; match?: boolean } }>("identity", "face", "/api/v1/face/compare/document", { face: { image: selfie.toString("base64"), image_type: "base64" }, document: { image: document.toString("base64"), image_type: "base64" } });
  const score = n(e.selfie?.confidence_value);
  return { score, matched: e.selfie?.match === true && score !== null && score >= threshold };
}

export async function liveness(selfie: Buffer) {
  const e = await post<{ face?: { face_detected?: boolean; multiface_detected?: boolean }; liveness?: { liveness_check?: boolean; liveness_probability?: number } }>("liveness", "liveness", "/api/v1/ml/liveness", { image: selfie.toString("base64") });
  return { score: n(e.liveness?.liveness_probability), live: e.liveness?.liveness_check === true && e.face?.face_detected === true && e.face?.multiface_detected !== true };
}

/** We make the code ourselves, so only its hash is stored here and the service just delivers it. */
export async function sendCode(phone: string, code: string, minutes: number) {
  await post("sms", "code", "/api/v1/messaging/otp", { sender_id: process.env.DOJAH_SENDER_ID, destination: phone.replace("+", ""), channel: "sms", length: code.length, expiry: minutes, priority: true, otp: Number(code) });
}
