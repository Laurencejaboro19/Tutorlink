/**
 * What was compared (December 2026, from each company's own pages). Dedicated
 * presentation-attack detection comes first; MediaPipe finds and tracks faces but makes no
 * spoof decision, so it is used only to run the movement steps and inform the reviewer.
 */
export const IDENTITY_PROVIDERS = [
  { key: "aws", name: "AWS Rekognition Face Liveness (recommended first)", summary: "Passed iBeta Level 1 and 2 attack testing (ISO/IEC 30107-3). Returns a 0 to 100 score and a clear face picture that its CompareFaces service can match to the ID photo. Has a web (React) kit.", needs: "an AWS account with a card on it and three values in the deployment settings. The camera step for it is already built." },
  { key: "azure", name: "Azure AI Face liveness", summary: "Passed iBeta Level 1 and 2 on web and mobile. Can check liveness and match the ID photo in one call. Works in a browser.", needs: "an Azure account, and possibly Microsoft's approval for face features. Charged per check." },
  { key: "facetec", name: "FaceTec", summary: "The strongest attack testing of the four, including video injection, plus photo ID scanning and matching. Runs on your own servers.", needs: "a commercial contract with a monthly minimum (or a partner), and a separate server to run it. It cannot run on the current hosting." },
  { key: "mediapipe", name: "MediaPipe Face Landmarker", summary: "Built in now. Free, runs on the person's own device, tracks the face and confirms each random movement. It is not an anti-spoofing product, so a person always decides.", needs: "nothing" },
  { key: "smileid", name: "Smile ID, Dojah, Youverify or Prembly", summary: "Nigerian services that check a NIN against the national record and compare the selfie with its photo.", needs: "a business account, a signed data agreement and keys in the deployment settings. The Dojah connection is already built." },
] as const;
