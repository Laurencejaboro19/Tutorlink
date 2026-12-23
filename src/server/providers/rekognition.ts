import "server-only";
import { callService, httpProblem, ServiceError } from "@/server/services";

/**
 * AWS Rekognition Face Liveness and face comparison. Vercel reserves the usual AWS_ names, so
 * ours start with REKOGNITION_. The browser streams the short video to AWS itself with keys that
 * last 15 minutes and can do that one thing; the score is only ever read here, on the server.
 */
export const region = () => process.env.REKOGNITION_REGION?.trim() || "us-east-1";
const settings = () => ({ region: region(), credentials: { accessKeyId: process.env.REKOGNITION_ACCESS_KEY_ID!.trim(), secretAccessKey: process.env.REKOGNITION_SECRET_ACCESS_KEY!.trim() }, maxAttempts: 2 });

async function aws<T>(what: string, service: "liveness" | "identity", fn: () => Promise<T>): Promise<T> {
  return callService(service, "aws", what, async () => {
    try {
      return await fn();
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === "SessionNotFoundException") throw new ServiceError("That camera check has run out.", false);
      if (/InvalidParameter|InvalidImage/.test(err.name ?? "")) throw new ServiceError("No clear face was found in one of the pictures.", false);
      throw err.$metadata?.httpStatusCode ? httpProblem(err.$metadata.httpStatusCode) : e;
    }
  });
}

export type BrowserKeys = { accessKeyId: string; secretAccessKey: string; sessionToken: string; expiration: string };

export async function createSession(token: string): Promise<{ sessionId: string; region: string; keys: BrowserKeys }> {
  const [{ RekognitionClient, CreateFaceLivenessSessionCommand }, { STSClient, GetFederationTokenCommand }] = await Promise.all([import("@aws-sdk/client-rekognition"), import("@aws-sdk/client-sts")]);
  return aws("session", "liveness", async () => {
    const [s, k] = await Promise.all([
      new RekognitionClient(settings()).send(new CreateFaceLivenessSessionCommand({ ClientRequestToken: token.replace(/[^a-zA-Z0-9-_]/g, "").slice(0, 64) })),
      new STSClient(settings()).send(new GetFederationTokenCommand({ Name: "tutorlink-camera", DurationSeconds: 900, Policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "rekognition:StartFaceLivenessSession", Resource: "*" }] }) })),
    ]);
    const c = k.Credentials;
    if (!s.SessionId || !c?.AccessKeyId || !c.SecretAccessKey || !c.SessionToken) throw new ServiceError("The service gave an answer we could not read.", true);
    return { sessionId: s.SessionId, region: region(), keys: { accessKeyId: c.AccessKeyId, secretAccessKey: c.SecretAccessKey, sessionToken: c.SessionToken, expiration: (c.Expiration ?? new Date(Date.now() + 900_000)).toISOString() } };
  });
}

export async function sessionResult(sessionId: string): Promise<{ finished: boolean; score: number | null; picture: Buffer | null }> {
  const { RekognitionClient, GetFaceLivenessSessionResultsCommand } = await import("@aws-sdk/client-rekognition");
  return aws("result", "liveness", async () => {
    const r = await new RekognitionClient(settings()).send(new GetFaceLivenessSessionResultsCommand({ SessionId: sessionId }));
    const bytes = r.ReferenceImage?.Bytes;
    return { finished: r.Status === "SUCCEEDED", score: typeof r.Confidence === "number" ? Math.round(r.Confidence * 100) / 100 : null, picture: bytes?.length ? Buffer.from(bytes) : null };
  });
}

export async function compareFaces(selfie: Buffer, document: Buffer, threshold: number): Promise<{ score: number | null; matched: boolean }> {
  const { RekognitionClient, CompareFacesCommand } = await import("@aws-sdk/client-rekognition");
  return aws("face", "identity", async () => {
    const r = await new RekognitionClient(settings()).send(new CompareFacesCommand({ SourceImage: { Bytes: selfie }, TargetImage: { Bytes: document }, SimilarityThreshold: 0 }));
    const best = Math.max(0, ...(r.FaceMatches ?? []).map((m) => m.Similarity ?? 0));
    const score = Math.round(best * 100) / 100;
    return { score, matched: score >= threshold };
  });
}
