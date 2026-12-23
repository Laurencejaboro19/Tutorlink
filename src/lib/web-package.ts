import { strFromU8, unzipSync } from "fflate";
import { DomainError } from "./result";

/**
 * Interactive packages: a ZIP of a small website (an exercise, a simulation, a quiz) with an
 * index.html in it. They run inside a sealed frame, so what goes in is limited here and what it
 * can reach is limited by the headers in app/api/library/app.
 */
export const PACKAGE_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", xml: "application/xml; charset=utf-8", xsd: "application/xml; charset=utf-8", vtt: "text/vtt; charset=utf-8", map: "application/json; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", wasm: "application/wasm",
};
const MB = 1024 * 1024;
const MAX_PARTS = 1500;
const MAX_OPEN = 120 * MB;
const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
/** Things computers add to a ZIP by themselves. */
const junk = (name: string) => /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\.git\/)/i.test(name);

/** What is inside, read from the ZIP's own list without unpacking it. */
export function packageParts(zip: Uint8Array): { name: string; size: number }[] {
  const parts: { name: string; size: number }[] = [];
  try {
    unzipSync(zip, { filter: (f) => (parts.push({ name: f.name, size: f.originalSize }), false) });
  } catch {
    throw new DomainError("This ZIP is damaged and cannot be opened.");
  }
  return parts;
}

/** The folder index.html is in: the top, or the one folder everything was zipped from. */
export function packageRoot(names: string[]): string | null {
  if (names.includes("index.html")) return "";
  const tops = new Set(names.filter((n) => !junk(n)).map((n) => n.split("/")[0]));
  const [top] = tops;
  return tops.size === 1 && names.includes(`${top}/index.html`) ? `${top}/` : null;
}

export function inspectPackage(zip: Uint8Array): { warnings: string[] } {
  const parts = packageParts(zip).filter((p) => !junk(p.name) && !p.name.endsWith("/"));
  if (parts.length > MAX_PARTS) throw new DomainError(`A package can hold up to ${MAX_PARTS} files.`);
  if (parts.reduce((n, p) => n + p.size, 0) > MAX_OPEN) throw new DomainError("This package is too big once it is unpacked.");
  for (const { name } of parts) {
    if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..") || name.includes("\0")) throw new DomainError("This ZIP has a file with an unsafe name in it.");
    if (!PACKAGE_TYPES[extOf(name)]) throw new DomainError(`This package has a kind of file we do not accept: ${name.split("/").pop()!.slice(0, 60)}. Use web pages, scripts, pictures, sound, video and fonts only.`);
  }
  if (packageRoot(parts.map((p) => p.name)) === null) throw new DomainError("Put a page called index.html at the top of the ZIP. That is the page that opens first.");
  const hosts = new Set<string>();
  const texts = unzipSync(zip, { filter: (f) => /\.(html?|m?js|css)$/i.test(f.name) && !junk(f.name) && f.originalSize < 5 * MB });
  for (const t of Object.values(texts)) for (const m of strFromU8(t).matchAll(/(?:src|href|url\(|fetch\(|import)\s*[=(]?\s*["'`]?\s*https?:\/\/([a-z0-9.-]+)/gi)) hosts.add(m[1].toLowerCase());
  return { warnings: ["Runs its own code, inside a sealed frame", ...(hosts.size ? [`Asks for things from other websites, which will not load: ${[...hosts].slice(0, 5).join(", ")}`] : [])] };
}

/** One part, unpacked. Paths are looked up in the ZIP's own list, so nothing outside it can be named. */
export function packagePart(zip: Uint8Array, path: string): { bytes: Uint8Array; type: string } | null {
  const names = packageParts(zip).map((p) => p.name);
  const root = packageRoot(names);
  if (root === null) return null;
  const name = root + (path || "index.html");
  const type = PACKAGE_TYPES[extOf(name)];
  if (!type || junk(name) || !names.includes(name)) return null;
  const bytes = unzipSync(zip, { filter: (f) => f.name === name && f.originalSize <= MAX_OPEN })[name];
  return bytes ? { bytes, type } : null;
}

/** A sealed frame has no storage of its own, and many packages stop when they find none. This gives them one that lasts until the page closes. */
export const STORAGE_SHIM = `<script>(function(){function s(){var m=new Map();return{getItem:function(k){k=String(k);return m.has(k)?m.get(k):null},setItem:function(k,v){m.set(String(k),String(v))},removeItem:function(k){m.delete(String(k))},clear:function(){m.clear()},key:function(i){return Array.from(m.keys())[i]||null},get length(){return m.size}}}["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:s(),configurable:true})}catch(x){}}})})()</script>`;

export function preparePage(html: string, line: string): string {
  const head = /<head[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : (/<html[^>]*>/i.exec(html)?.index ?? 0);
  const withShim = head ? html.slice(0, at) + STORAGE_SHIM + html.slice(at) : STORAGE_SHIM + html;
  const mark = `<p style="margin:16px 0 0;padding:8px;font:11px sans-serif;color:#64748b;text-align:center">${line.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`;
  const end = withShim.toLowerCase().lastIndexOf("</body>");
  return end < 0 ? withShim + mark : withShim.slice(0, end) + mark + withShim.slice(end);
}
