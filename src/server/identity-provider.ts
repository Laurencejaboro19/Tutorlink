import "server-only";

/**
 * Adapter for an outside identity / liveness provider (for example Smile ID, Dojah,
 * Youverify or Prembly). None is wired in yet: those services need an account, keys and a
 * signed agreement, which are the platform owner's to set up. Until then every case is
 * decided by a person in the admin verification queue.
 *
 * The browser step does NOT prove liveness. It records frames while the person follows a
 * random, server-issued sequence of movements, and runs basic capture checks (light,
 * blur, face in the oval). A reviewer looks at those frames next to the document. That is
 * a human check, and the app says so to the user and to reviewers.
 */

export type ProviderSubmission = {
  requestId: string;
  userId: string;
  documentType: string;
  documentNumber: string;
  steps: string[];
};

export type ProviderOutcome = {
  /** Status the case moves to after submission. */
  status: "under_review" | "processing";
  providerRef?: string;
  result?: Record<string, unknown>;
};

export interface IdentityProvider {
  name: string;
  /** True only when the provider is fully configured and implemented. */
  automated: boolean;
  submit(s: ProviderSubmission): Promise<ProviderOutcome>;
}

const manualReview: IdentityProvider = {
  name: "manual",
  automated: false,
  async submit() {
    return { status: "under_review" };
  },
};

export const SUPPORTED_PROVIDERS = ["smileid", "dojah", "youverify", "prembly"] as const;

/**
 * The provider in use. IDENTITY_PROVIDER may name a supported provider, but until its
 * client is implemented and its keys are set this returns manual review, so nothing is
 * ever marked verified by a provider that is not really running.
 */
export function activeIdentityProvider(): IdentityProvider {
  const wanted = (process.env.IDENTITY_PROVIDER ?? "").trim().toLowerCase();
  if (wanted && !(SUPPORTED_PROVIDERS as readonly string[]).includes(wanted)) {
    console.warn(`IDENTITY_PROVIDER=${wanted} is not supported; using manual review.`);
  }
  return manualReview;
}

export function identityProviderStatus(): { configured: string | null; active: string; automated: boolean } {
  const wanted = (process.env.IDENTITY_PROVIDER ?? "").trim().toLowerCase() || null;
  const p = activeIdentityProvider();
  return { configured: wanted, active: p.name, automated: p.automated };
}
