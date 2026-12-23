import "server-only";

/**
 * Adapter for an outside identity / liveness provider (for example Smile ID, Dojah,
 * Youverify or Prembly). None is wired in yet: those services need an account, keys and a
 * signed agreement, which are the platform owner's to set up. Until then every case is
 * decided by a person in the admin verification queue.
 *
 * The browser step does not prove liveness by itself: see server/liveness.ts. Its report goes
 * to a reviewer, who decides. A provider that is connected later fills `result` and may set
 * the liveness and face-match fields; final approval still follows the role's rules.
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

/**
 * What was compared (December 2026, from each company's own pages). Dedicated
 * presentation-attack detection comes first; MediaPipe finds and tracks faces but makes no
 * spoof decision, so it is used only to run the movement steps and inform the reviewer.
 */
export const IDENTITY_PROVIDERS = [
  { key: "aws", name: "AWS Rekognition Face Liveness (recommended first)", summary: "Passed iBeta Level 1 and 2 attack testing (ISO/IEC 30107-3). Returns a 0 to 100 score and a clear face picture that its CompareFaces service can match to the ID photo. Has a web (React) kit.", needs: "an AWS account with a card in the company's name, access keys on the server, and the Amplify web kit added to the camera step. Charged per check." },
  { key: "azure", name: "Azure AI Face liveness", summary: "Passed iBeta Level 1 and 2 on web and mobile. Can check liveness and match the ID photo in one call. Works in a browser.", needs: "an Azure account, and possibly Microsoft's approval for face features. Charged per check." },
  { key: "facetec", name: "FaceTec", summary: "The strongest attack testing of the four, including video injection, plus photo ID scanning and matching. Runs on your own servers.", needs: "a commercial contract with a monthly minimum (or a partner), and a separate server to run it. It cannot run on the current hosting." },
  { key: "mediapipe", name: "MediaPipe Face Landmarker", summary: "Built in now. Free, runs on the person's own device, tracks the face and confirms each random movement. It is not an anti-spoofing product, so a person always decides.", needs: "nothing" },
  { key: "smileid", name: "Smile ID, Dojah, Youverify or Prembly", summary: "Nigerian services that check a NIN against the national record and compare the selfie with its photo.", needs: "a business account, a signed data agreement and keys on the server." },
] as const;

export const SUPPORTED_PROVIDERS = ["aws", "azure", "facetec", "smileid", "dojah", "youverify", "prembly"] as const;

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
