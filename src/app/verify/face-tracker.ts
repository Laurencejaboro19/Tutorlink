/**
 * Real-time face tracking for the camera check (MediaPipe Face Landmarker, self-hosted).
 * Runs in the person's browser. No face template is made or sent: only the pictures and the
 * step timings leave the device. See server/liveness.ts for what this does and does not prove.
 */
import type { FaceLandmarker, FaceLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type FaceReading = {
  faces: number;
  centred: boolean;
  sizeOk: boolean;
  /** Nose position between the cheeks: about 0.5 straight on, higher when turning to one's own left. */
  yaw: number;
  /** Nose position between forehead and chin: lower when looking up. */
  pitch: number;
  blink: number;
  smile: number;
  points: { x: number; y: number }[];
};

const NOSE = 1;
const RIGHT_CHEEK = 234;
const LEFT_CHEEK = 454;
const FOREHEAD = 10;
const CHIN = 152;
/** Points spread over the face, used to tell a turning head from a turning photograph. */
const SHAPE = [1, 4, 10, 152, 234, 454, 33, 263, 61, 291, 168, 5, 107, 336, 50, 280, 199];

export async function loadTracker(): Promise<FaceLandmarker> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks("/vision/wasm");
  const options = (delegate: "GPU" | "CPU") => ({
    baseOptions: { modelAssetPath: "/vision/face_landmarker.task", delegate },
    runningMode: "VIDEO" as const,
    numFaces: 2,
    outputFaceBlendshapes: true,
  });
  try {
    return await FaceLandmarker.createFromOptions(files, options("GPU"));
  } catch {
    return FaceLandmarker.createFromOptions(files, options("CPU"));
  }
}

export function read(result: FaceLandmarkerResult): FaceReading | null {
  const lm: NormalizedLandmark[] | undefined = result.faceLandmarks[0];
  if (!lm) return null;
  const left = lm[RIGHT_CHEEK].x;
  const right = lm[LEFT_CHEEK].x;
  const top = lm[FOREHEAD].y;
  const bottom = lm[CHIN].y;
  const w = right - left || 1e-6;
  const h = bottom - top || 1e-6;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const shape = new Map((result.faceBlendshapes[0]?.categories ?? []).map((c) => [c.categoryName, c.score]));
  const pair = (a: string, b: string) => Math.min(shape.get(a) ?? 0, shape.get(b) ?? 0);
  return {
    faces: result.faceLandmarks.length,
    centred: Math.abs(cx - 0.5) < 0.16 && Math.abs(cy - 0.5) < 0.2,
    sizeOk: h > 0.32 && h < 0.95,
    yaw: (lm[NOSE].x - left) / w,
    pitch: (lm[NOSE].y - top) / h,
    blink: pair("eyeBlinkLeft", "eyeBlinkRight"),
    smile: pair("mouthSmileLeft", "mouthSmileRight"),
    points: SHAPE.map((i) => ({ x: lm[i].x, y: lm[i].y })),
  };
}

/** Watches for one movement. `update` returns true once it has been seen. */
export function stepWatcher(step: string, base: FaceReading | null) {
  let straightSince = 0;
  let closed = false;
  let blinks = 0;
  let smileSince = 0;
  return (r: FaceReading, now: number): boolean => {
    const dy = r.yaw - (base?.yaw ?? 0.5);
    const dp = r.pitch - (base?.pitch ?? 0.58);
    switch (step) {
      case "look_straight":
        if (!(r.centred && r.sizeOk && Math.abs(r.yaw - 0.5) < 0.1)) {
          straightSince = 0;
          return false;
        }
        straightSince ||= now;
        return now - straightSince > 700;
      case "turn_left":
        return dy > 0.16;
      case "turn_right":
        return dy < -0.16;
      case "look_up":
        return dp < -0.06;
      case "look_down":
        return dp > 0.06;
      case "blink":
        if (!closed && r.blink > 0.45) closed = true;
        else if (closed && r.blink < 0.25) {
          closed = false;
          blinks++;
        }
        return blinks >= 2;
      case "smile":
        if (r.smile < 0.4) {
          smileSince = 0;
          return false;
        }
        smileSince ||= now;
        return now - smileSince > 250;
      default:
        return false;
    }
  };
}

/**
 * How solid the face looked: fit the turned face to the straight one as if both were a flat
 * card (an affine map) and measure what is left over. A photograph fits almost exactly.
 * 0 = flat, 1 = clearly solid. Only a hint for the reviewer.
 */
export function depthSignal(base: FaceReading["points"], turned: FaceReading["points"]): number {
  const n = base.length;
  const mean = (p: { x: number; y: number }[], k: "x" | "y") => p.reduce((s, q) => s + q[k], 0) / n;
  const [bx, by, tx, ty] = [mean(base, "x"), mean(base, "y"), mean(turned, "x"), mean(turned, "y")];
  let sxx = 0, sxy = 0, syy = 0, ux = 0, uy = 0, vx = 0, vy = 0;
  for (let i = 0; i < n; i++) {
    const x = base[i].x - bx;
    const y = base[i].y - by;
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
    ux += x * (turned[i].x - tx);
    uy += y * (turned[i].x - tx);
    vx += x * (turned[i].y - ty);
    vy += y * (turned[i].y - ty);
  }
  const det = sxx * syy - sxy * sxy || 1e-9;
  const [a, b] = [(ux * syy - uy * sxy) / det, (uy * sxx - ux * sxy) / det];
  const [c, d] = [(vx * syy - vy * sxy) / det, (vy * sxx - vx * sxy) / det];
  let err = 0;
  for (let i = 0; i < n; i++) {
    const x = base[i].x - bx;
    const y = base[i].y - by;
    err += (turned[i].x - tx - a * x - b * y) ** 2 + (turned[i].y - ty - c * x - d * y) ** 2;
  }
  const size = Math.max(...base.map((p) => p.y)) - Math.min(...base.map((p) => p.y)) || 1;
  return Math.max(0, Math.min(1, Math.sqrt(err / n) / size / 0.05));
}
