// Copies the MediaPipe face-tracker runtime out of node_modules so it is served from our own
// origin (no third-party script hosts in the CSP). The model file is committed next to it.
import { copyFileSync, mkdirSync } from "node:fs";

const from = "node_modules/@mediapipe/tasks-vision/wasm";
const to = "public/vision/wasm";
mkdirSync(to, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) copyFileSync(`${from}/${f}`, `${to}/${f}`);
console.log("face tracker files ready");
