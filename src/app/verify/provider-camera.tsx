"use client";

import "./provider-camera.css";
import { FaceLivenessDetectorCore } from "@aws-amplify/ui-react-liveness";

export type ProviderSession = { sessionId: string; region: string; keys: { accessKeyId: string; secretAccessKey: string; sessionToken: string; expiration: string } };

/** AWS's own camera step. It sends the short video to AWS itself; our server then reads the result. */
export default function ProviderCamera({ session, onDone, onFail }: { session: ProviderSession; onDone: () => void; onFail: (message: string) => void }) {
  return (
    <FaceLivenessDetectorCore
      sessionId={session.sessionId}
      region={session.region}
      onAnalysisComplete={async () => onDone()}
      onUserCancel={() => onFail("The camera check was cancelled.")}
      onError={(e) => (console.warn("camera check", e.state, e.error?.message), onFail(/CAMERA/.test(String(e.state)) ? "We could not open your camera. Allow camera access for this site in your browser settings, then try again." : "The camera check stopped. Try again in even light, with a steady connection."))}
      config={{ credentialProvider: async () => ({ ...session.keys, expiration: new Date(session.keys.expiration) }) }}
    />
  );
}
