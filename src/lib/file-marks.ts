import { crc32 } from "node:zlib";
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { FILE_TYPES } from "./product-files";

/**
 * Puts the buyer's name and order number into a copy of a file. PDFs have their own stamp in
 * server/product-files.ts. Documents get a visible line; pictures, sound and video get a hidden
 * note inside the file, and the on-page player shows the name over a video. It does not stop
 * copying. It shows whose copy was shared.
 */
export type Mark = { name: string; reference: string };
export const markLine = (m: Mark) => `Licensed to ${m.name}. Order ${m.reference}. TutorLink-NG. Not for sharing or resale.`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PACKED = /\.(png|jpe?g|gif|webp|mp3|mp4|m4a|webm|ogg|woff2?|zip|emf|wmf)$/i;

/** Rebuild a zip with some text parts changed. Parts that are packed already are stored as they are, which is much faster. */
function rezip(bytes: Uint8Array, change: (name: string, text: () => string) => string | null, extra: Record<string, string> = {}): Uint8Array {
  const files = unzipSync(bytes);
  const out: Zippable = {};
  // An e-book must begin with its unpacked "mimetype" part.
  if (files.mimetype) out.mimetype = [files.mimetype, { level: 0 }];
  for (const [name, data] of Object.entries(files)) {
    if (name === "mimetype" || name.endsWith("/")) continue;
    const next = change(name, () => strFromU8(data));
    out[name] = [next === null ? data : strToU8(next), { level: PACKED.test(name) ? 0 : 6 }];
  }
  for (const [name, text] of Object.entries(extra)) out[name] = [strToU8(text), { level: 6 }];
  return zipSync(out);
}

const inserted = (s: string, at: number, x: string) => (at < 0 ? s : s.slice(0, at) + x + s.slice(at));
const core = (s: string, line: string) => {
  // The name space is declared on the part itself, because some programs do not declare it for the whole file.
  const part = `<dc:description xmlns:dc="http://purl.org/dc/elements/1.1/">${line}</dc:description>`;
  const old = /<dc:description[^>]*\/>|<dc:description[^>]*>[\s\S]*?<\/dc:description>/;
  return old.test(s) ? s.replace(old, () => part) : inserted(s, s.lastIndexOf("</cp:coreProperties>"), part);
};

function word(s: string, line: string) {
  if (!s.includes("<w:body>")) return s;
  const p = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${line}</w:t></w:r></w:p>`;
  const end = s.lastIndexOf("</w:body>");
  const sect = s.lastIndexOf("<w:sectPr", end);
  // The page settings of the last section must stay the last thing in the body.
  const at = sect > 0 && !/<w:(p|tbl)[ >]/.test(s.slice(sect, end)) ? sect : end;
  return inserted(s, at, p).replace("<w:body>", () => `<w:body>${p}`);
}

function slide(s: string, line: string, size: { w: number; h: number }) {
  if (!s.includes("<p:spTree>") || !s.includes("xmlns:a=")) return s;
  const h = 260_000;
  return inserted(s, s.lastIndexOf("</p:spTree>"), `<p:sp><p:nvSpPr><p:cNvPr id="990001" name="Licence"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="${size.h - h}"/><a:ext cx="${size.w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-GB" sz="800"><a:solidFill><a:srgbClr val="64748B"/></a:solidFill></a:rPr><a:t>${line}</a:t></a:r></a:p></p:txBody></p:sp>`);
}

function sheet(s: string, line: string) {
  if (!s.includes("</worksheet>")) return s;
  const footer = `<headerFooter><oddFooter>&amp;C&amp;8${line.replace(/&amp;/g, "&amp;&amp;")}</oddFooter></headerFooter>`;
  if (/<headerFooter[\s>/]/.test(s)) return s.replace(/<headerFooter[^>]*\/>|<headerFooter[\s\S]*?<\/headerFooter>/, () => footer);
  // The order of parts in a sheet is fixed, so the footer goes before the first part that must follow it.
  const from = Math.max(0, s.lastIndexOf("</sheetData>"), s.lastIndexOf("<sheetData/>"));
  const next = s.slice(from).search(/<(rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)[\s>/]/);
  return inserted(s, next < 0 ? s.lastIndexOf("</worksheet>") : from + next, footer);
}

const htmlLine = (line: string) => `<p style="margin:16px 0 0;padding:8px;font:11px sans-serif;color:#64748b;text-align:center">${line}</p>`;

function png(b: Buffer, line: string) {
  if (b.length < 33) return b;
  const body = Buffer.concat([Buffer.from("tEXtCopyright\0", "latin1"), Buffer.from(line, "latin1")]);
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(body.length - 4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([b.subarray(0, 33), len, body, crc, b.subarray(33)]);
}
function jpg(b: Buffer, line: string) {
  const text = Buffer.from(line, "latin1"), head = Buffer.from([0xff, 0xfe, 0, 0]);
  head.writeUInt16BE(text.length + 2, 2);
  // After the format's own first parts (JFIF, EXIF), which some programs expect right at the start.
  let at = 2;
  while (at + 4 < b.length && b[at] === 0xff && b[at + 1] >= 0xe0 && b[at + 1] <= 0xef) at += 2 + b.readUInt16BE(at + 2);
  if (at >= b.length) at = 2;
  return Buffer.concat([b.subarray(0, at), head, text, b.subarray(at)]);
}

/** A marked copy of a document, package or picture held in memory. */
export function markFile(bytes: Buffer, type: string, m: Mark): Uint8Array {
  const plain = markLine(m), line = esc(plain);
  switch (FILE_TYPES[type]?.ext) {
    case "docx":
      return rezip(bytes, (n, t) => (n === "word/document.xml" ? word(t(), line) : n === "docProps/core.xml" ? core(t(), line) : null));
    case "pptx": {
      const pres = unzipSync(bytes, { filter: (f) => f.name === "ppt/presentation.xml" })["ppt/presentation.xml"];
      const size = pres ? /<p:sldSz[^>]*?cx="(\d+)"[^>]*?cy="(\d+)"/.exec(strFromU8(pres)) : null;
      return rezip(bytes, (n, t) => (/^ppt\/slides\/slide\d+\.xml$/.test(n) ? slide(t(), line, { w: Number(size?.[1] ?? 12_192_000), h: Number(size?.[2] ?? 6_858_000) }) : n === "docProps/core.xml" ? core(t(), line) : null));
    }
    case "xlsx":
      return rezip(bytes, (n, t) => (/^xl\/worksheets\/[^/]+\.xml$/.test(n) ? sheet(t(), line) : n === "docProps/core.xml" ? core(t(), line) : null));
    case "epub":
      return rezip(bytes, (n, t) => (/\.x?html?$/i.test(n) ? ((s) => inserted(s, s.lastIndexOf("</body>"), htmlLine(line)))(t()) : null));
    case "zip":
      return rezip(bytes, (n, t) => (/\.html?$/i.test(n) ? ((s) => inserted(s, s.lastIndexOf("</body>"), htmlLine(line)))(t()) : null), { "LICENCE.txt": `${plain}\r\n` });
    case "png":
      return png(bytes, plain);
    case "jpg":
      return jpg(bytes, plain);
    default:
      return bytes;
  }
}

/** Sound and video can be hundreds of MB, so their note goes after the end, where players ignore it. */
export function mediaTail(type: string, m: Mark): Buffer {
  const line = Buffer.from(markLine(m), "latin1");
  if (type === "video/mp4") {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + 16 + line.length);
    head.write("uuid", 4, "latin1");
    return Buffer.concat([head, Buffer.from("7475746f726c696e6b2d6e672d6c6963", "hex"), line]);
  }
  if (type === "video/webm") return Buffer.concat([Buffer.from([0xec, 0x40 | (line.length >> 8), line.length & 0xff]), line]);
  if (type === "audio/mpeg") {
    const field = (s: string, n: number) => Buffer.from(s.slice(0, n).padEnd(n, "\0"), "latin1");
    return Buffer.concat([Buffer.from("TAG", "latin1"), field("TutorLink-NG", 30), field(m.name, 30), field("Not for sharing", 30), field("", 4), field(`Order ${m.reference}`, 30), Buffer.from([12])]);
  }
  return Buffer.alloc(0);
}
