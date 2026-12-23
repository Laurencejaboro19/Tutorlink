import "server-only";
import { callService, json, ServiceError } from "@/server/services";

/** Cloudmersive virus scan (api.cloudmersive.com). The file is sent for the scan under a made-up name. */
export async function scanBytes(bytes: Buffer, ext: string): Promise<{ clean: boolean; found: string[] }> {
  return callService(
    "scan",
    "cloudmersive",
    "file",
    async (signal) => {
      const form = new FormData();
      form.append("inputFile", new Blob([new Uint8Array(bytes)]), `upload.${ext}`);
      const r = await json<{ CleanResult?: boolean; FoundViruses?: { VirusName?: string }[] | null }>("https://api.cloudmersive.com/virus/scan/file", { method: "POST", headers: { Apikey: process.env.CLOUDMERSIVE_API_KEY ?? "" }, body: form, signal });
      if (typeof r.CleanResult !== "boolean") throw new ServiceError("The service gave an answer we could not read.", true);
      return { clean: r.CleanResult, found: (r.FoundViruses ?? []).map((v) => v.VirusName ?? "unknown") };
    },
    50_000,
  );
}
