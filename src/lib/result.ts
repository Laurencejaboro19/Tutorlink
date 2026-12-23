/** Uniform return shape for server actions used with useActionState. */
export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export function fail(error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

export function succeed<T>(data?: T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
}

export class DomainError extends Error {
  constructor(
    message: string,
    public code: string = "domain_error",
  ) {
    super(message);
  }
}

/** Convert thrown errors into ActionResult without leaking internals. */
export function toActionError(e: unknown): ActionResult<never> {
  if (e instanceof DomainError) return fail(e.message);
  const guard = databaseGuardMessage(e);
  if (guard) return fail(guard);
  if (e && typeof e === "object" && "status" in e && "message" in e) return fail(String((e as { message: unknown }).message));
  console.error(e);
  return fail("Something went wrong. Please try again.");
}

/**
 * The database refuses privileged writes for people who are not verified or not entitled
 * (SQLSTATE TLV01, see drizzle/0010_verification_guards.sql). The app checks first, so this
 * only shows when something skipped those checks; the message is safe to show.
 */
export function databaseGuardMessage(e: unknown): string | null {
  for (let x: unknown = e, i = 0; x && typeof x === "object" && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    if ((x as { code?: unknown }).code === "TLV01") return String((x as { message?: unknown }).message ?? "You cannot do that yet.");
  }
  return null;
}
