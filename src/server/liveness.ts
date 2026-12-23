import "server-only";
import { DomainError } from "@/lib/result";
import type { ChallengeStep } from "@/server/verification";

/**
 * What the camera step can and cannot prove.
 *
 * The browser runs MediaPipe face landmarks (self-hosted) to track one face in real time and
 * to see each randomised movement happen. That is active challenge-response: a printed photo
 * cannot blink or turn on request, and an old recording will not match an order the server
 * made up a minute ago. But everything here is reported by the person's own browser, so a
 * determined attacker could fake the report, and MediaPipe is a landmark detector, not a
 * certified presentation-attack detector. The result is therefore evidence for a human
 * reviewer and never a pass by itself. Certified detection needs an outside provider: see
 * server/identity-provider.ts.
 */
export type StepEvidence = { step: string; ms: number; auto: boolean };
export type LivenessEvidence = {
  engine: "mediapipe" | "manual";
  steps: StepEvidence[];
  faceLost: number; // times the face left the picture during the check
  multipleFaces: number; // times a second face was seen
  depthSignal: number | null; // how much the face behaved like a solid head when turning (0 flat … 1), null if no turn
  totalMs: number;
  flags: string[]; // plain-language points for the reviewer
};

const num = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

/** Parse and judge what the browser reported. Throws when it does not match the issued challenge. */
export function assessLiveness(raw: string | null | undefined, issued: string[], issuedAt: Date, now = new Date()): LivenessEvidence {
  let e: Record<string, unknown> = {};
  try {
    e = raw ? (JSON.parse(raw.slice(0, 4000)) as Record<string, unknown>) : {};
  } catch {
    e = {};
  }
  const engine = e.engine === "mediapipe" ? ("mediapipe" as const) : ("manual" as const);
  const steps: StepEvidence[] = (Array.isArray(e.steps) ? e.steps : []).slice(0, issued.length).map((s: Record<string, unknown>) => ({ step: String(s?.step ?? "").slice(0, 20), ms: num(s?.ms, 600_000), auto: s?.auto === true }));
  if (engine === "mediapipe" && (steps.length !== issued.length || steps.some((s, i) => s.step !== issued[i]))) {
    throw new DomainError("The camera check does not match the movements we asked for. Start it again.", "liveness_mismatch");
  }
  const totalMs = steps.reduce((n, s) => n + s.ms, 0);
  const elapsed = now.getTime() - issuedAt.getTime();
  if (elapsed < 3000) throw new DomainError("That was too quick for a real camera check. Start it again.", "liveness_speed");
  const depth = typeof e.depthSignal === "number" && Number.isFinite(e.depthSignal) ? Math.max(0, Math.min(1, Math.round(e.depthSignal * 100) / 100)) : null;
  const flags: string[] = [];
  if (engine === "manual") flags.push("Movements were not tracked on this device. Judge the pictures yourself.");
  if (engine === "mediapipe" && steps.some((s) => !s.auto)) flags.push(`Not seen automatically: ${steps.filter((s) => !s.auto).map((s) => s.step.replaceAll("_", " ")).join(", ")}.`);
  if (steps.some((s) => s.auto && s.ms < 250)) flags.push("A movement finished faster than people normally move.");
  if (totalMs > elapsed + 5000) flags.push("The reported times are longer than the check really took.");
  const lost = num(e.faceLost, 999);
  const multi = num(e.multipleFaces, 999);
  if (lost > 3) flags.push(`The face left the picture ${lost} times.`);
  if (multi > 0) flags.push("More than one face was seen.");
  if (depth !== null && depth < 0.15) flags.push("The face looked flat when it turned, as a photo or a screen would.");
  return { engine, steps, faceLost: lost, multipleFaces: multi, depthSignal: depth, totalMs, flags };
}

export const STEP_KEYS: ChallengeStep[] = ["look_straight", "turn_left", "turn_right", "look_up", "look_down", "blink", "smile"];
