"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Field, Input, Select } from "@/components/ui";
import { startIdentityCheckAction, submitIdentityCheckAction } from "@/server/verification-actions";

type Role = "tutor" | "student" | "guardian";
type Capture = { step: string; blob: Blob; url: string; brightness: number; sharpness: number; faceInOval: boolean | null };

const STEP_TEXT: Record<string, string> = {
  look_straight: "Look straight at the camera",
  turn_left: "Turn your head slowly to your left",
  turn_right: "Turn your head slowly to your right",
  look_up: "Tilt your chin up a little",
  look_down: "Tilt your chin down a little",
  blink: "Blink twice",
  smile: "Smile",
};

const DOC_TYPES = [
  ["nin", "National Identity Number (NIN) slip or card"],
  ["passport", "International passport"],
  ["drivers_licence", "Driver's licence"],
  ["voters_card", "Permanent voter's card"],
] as const;

// Vercel caps a request at about 4.5 MB, so the document is kept well under that.
const MAX_DOC_BYTES = 3_500_000;

/** Average luminance and a simple sharpness score (variance of a Laplacian) on a small grey copy. */
function measure(canvas: HTMLCanvasElement): { brightness: number; sharpness: number } {
  const w = 160;
  const h = Math.round((canvas.height / canvas.width) * w);
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { brightness: 0, sharpness: 0 };
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    g[i] = v;
    sum += v;
  }
  let lapSum = 0;
  let lapSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      lapSum += l;
      lapSq += l * l;
      n++;
    }
  }
  const mean = lapSum / n;
  return { brightness: Math.round(sum / (w * h)), sharpness: Math.round(lapSq / n - mean * mean) };
}

async function faceInOval(canvas: HTMLCanvasElement): Promise<boolean | null> {
  // The Shape Detection API exists only in some browsers; when absent the reviewer decides.
  const FD = (window as unknown as { FaceDetector?: new () => { detect(src: CanvasImageSource): Promise<{ boundingBox: DOMRectReadOnly }[]> } }).FaceDetector;
  if (!FD) return null;
  try {
    const faces = await new FD().detect(canvas);
    if (faces.length !== 1) return false;
    const b = faces[0].boundingBox;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return Math.abs(cx - canvas.width / 2) < canvas.width * 0.2 && Math.abs(cy - canvas.height / 2) < canvas.height * 0.2 && b.width > canvas.width * 0.2;
  } catch {
    return null;
  }
}

async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 1_500_000) return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

export function VerifyFlow({ roles }: { roles: { value: Role; label: string }[] }) {
  const router = useRouter();
  const [role, setRole] = useState<Role>(roles[0]?.value ?? "student");
  const [agreed, setAgreed] = useState(false);
  const [phase, setPhase] = useState<"intro" | "camera" | "document" | "done">("intro");
  const [challenge, setChallenge] = useState<{ id: string; nonce: string; steps: string[] } | null>(null);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);
  useEffect(() => stopCamera, [stopCamera]);

  async function begin() {
    setError(null);
    setBusy(true);
    const res = await startIdentityCheckAction(role);
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.ok ? "Could not start the check." : res.error);
      return;
    }
    setChallenge(res.data);
    setCaptures([]);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      streamRef.current = stream;
      setPhase("camera");
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setError("We could not open your camera. Allow camera access for this site in your browser settings, then try again. You can also use your phone.");
    }
  }

  async function captureStep() {
    const video = videoRef.current;
    if (!video || !challenge) return;
    setWarning(null);
    for (let s = 3; s > 0; s--) {
      setCountdown(s);
      await new Promise((r) => setTimeout(r, 900));
    }
    setCountdown(null);
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * 480) || 360;
    c.getContext("2d")?.drawImage(video, 0, 0, c.width, c.height);
    const m = measure(c);
    const face = await faceInOval(c);
    if (m.brightness < 45) return setWarning("It is too dark. Face a window or a lamp and try this step again.");
    if (m.brightness > 225) return setWarning("There is too much light behind or on you. Move out of direct light and try again.");
    if (m.sharpness < 25) return setWarning("The picture is blurry. Hold still and try again.");
    if (face === false) return setWarning("Keep one face inside the oval and try again.");
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
    if (!blob) return setWarning("Could not take the picture. Try again.");
    const step = challenge.steps[captures.length];
    const next = [...captures, { step, blob, url: URL.createObjectURL(blob), ...m, faceInOval: face }];
    setCaptures(next);
    if (next.length === challenge.steps.length) {
      stopCamera();
      setPhase("document");
    }
  }

  async function submit(form: HTMLFormElement) {
    if (!challenge) return;
    setError(null);
    const fd = new FormData(form);
    const doc = fd.get("document");
    if (doc instanceof File && doc.size > 0) {
      const small = await shrinkImage(doc);
      if (small.size > MAX_DOC_BYTES) return setError("That file is too large. Use a photo of the document, or a PDF under 3.5 MB.");
      fd.set("document", small);
    }
    fd.set("requestId", challenge.id);
    fd.set("nonce", challenge.nonce);
    captures.forEach((c, i) => fd.append("frames", new File([c.blob], `frame-${i + 1}.jpg`, { type: "image/jpeg" })));
    fd.set("captureChecks", JSON.stringify(captures.map(({ step, brightness, sharpness, faceInOval }) => ({ step, brightness, sharpness, faceInOval }))));
    setBusy(true);
    const res = await submitIdentityCheckAction(fd);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPhase("done");
    router.refresh();
  }

  if (phase === "done") {
    return (
      <Alert tone="success" title="Submitted for review">
        A verification officer will compare your camera pictures with your document. We will notify you when it is decided.
      </Alert>
    );
  }

  if (phase === "intro") {
    return (
      <div className="space-y-4">
        {roles.length > 1 && (
          <Field label="Verify as" name="role">
            <Select id="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {roles.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-700">
          <li>We take 4 still pictures while you follow on-screen movements. Each check uses a new random order.</li>
          <li>Then you add a photo of your NIN slip, passport, driver&apos;s licence or voter&apos;s card, and its number.</li>
          <li>A trained person on our team compares them. Your document number is stored encrypted, and the camera pictures are deleted 30 days after a decision.</li>
        </ul>
        <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} label="I am 18 or older, this is my own identity, and I agree to these pictures being taken and reviewed for verification." />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button onClick={begin} disabled={!agreed || busy} loading={busy}>
          Start camera check
        </Button>
      </div>
    );
  }

  if (phase === "camera" && challenge) {
    const step = challenge.steps[captures.length];
    return (
      <div className="space-y-4">
        <p className="text-sm font-medium text-ink-600">
          Step {captures.length + 1} of {challenge.steps.length}
        </p>
        <p className="text-xl font-bold text-ink-900" aria-live="polite">
          {STEP_TEXT[step] ?? step}
        </p>
        <div className="relative mx-auto aspect-[4/3] w-full max-w-md overflow-hidden rounded-[var(--radius-lg)] bg-black">
          <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" aria-label="Your camera" />
          <svg viewBox="0 0 400 300" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <defs>
              <mask id="oval-mask">
                <rect width="400" height="300" fill="white" />
                <ellipse cx="200" cy="145" rx="82" ry="108" fill="black" />
              </mask>
            </defs>
            <rect width="400" height="300" fill="rgba(0,0,0,0.55)" mask="url(#oval-mask)" />
            <ellipse cx="200" cy="145" rx="82" ry="108" fill="none" stroke="white" strokeWidth="3" strokeDasharray="6 6" />
          </svg>
          {countdown !== null && <span className="absolute inset-0 flex items-center justify-center text-6xl font-bold text-white" aria-live="assertive">{countdown}</span>}
        </div>
        <p className="text-center text-sm text-ink-600">Keep your face inside the oval, in good light, with nothing covering it.</p>
        {warning && <Alert tone="warning">{warning}</Alert>}
        <div className="flex justify-center gap-3">
          <Button onClick={captureStep} disabled={countdown !== null}>
            {countdown !== null ? "Hold still…" : "Take picture"}
          </Button>
        </div>
        {captures.length > 0 && (
          <div className="flex justify-center gap-2" aria-label="Pictures taken">
            {captures.map((c, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={c.url} alt={`Picture ${i + 1}`} className="h-14 w-14 rounded object-cover" />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <Alert tone="success">Camera step done. Now add your document.</Alert>
      <Field label="Document type" name="documentType" required>
        <Select id="documentType" name="documentType" defaultValue="nin" required>
          {DOC_TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Document number" name="documentNumber" required help="Exactly as printed. A NIN is 11 digits.">
        <Input id="documentNumber" name="documentNumber" autoComplete="off" maxLength={30} required />
      </Field>
      <Field label="Photo or scan of the document" name="document" required help="The whole document, all four corners visible, no glare. JPG, PNG or PDF.">
        <Input id="document" name="document" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" required />
      </Field>
      <Checkbox name="consent" value="1" required label="This document is mine and the details are accurate." />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" loading={busy} disabled={busy}>
          Submit for review
        </Button>
        <Button type="button" variant="outline" onClick={() => { setPhase("intro"); setCaptures([]); setChallenge(null); }}>
          Start again
        </Button>
      </div>
    </form>
  );
}
