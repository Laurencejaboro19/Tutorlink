import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { markFile, markLine, mediaTail } from "@/lib/file-marks";
import { FILE_TYPES } from "@/lib/product-files";
import { parseRange } from "@/lib/stream-response";
import { inspectPackage, packagePart, packageRoot, preparePage } from "@/lib/web-package";

const typeOf = (ext: string) => Object.entries(FILE_TYPES).find(([, t]) => t.ext === ext)![0];
const zip = (parts: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))));
const m = { name: "Ade & Ola", reference: "TLP-1" };
const safe = markLine(m).replace("&", "&amp;");
const CORE = '<cp:coreProperties xmlns:cp="c"><dc:title xmlns:dc="d">T</dc:title></cp:coreProperties>';
const open = (b: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(b)).map(([k, v]) => [k, strFromU8(v)]));

describe("the buyer's name in a copy", () => {
  it("shows in Word, before the page settings, which must stay last", () => {
    const o = open(markFile(zip({ "word/document.xml": "<w:document><w:body><w:p><w:r/></w:p><w:sectPr><w:pgSz/></w:sectPr></w:body></w:document>", "docProps/core.xml": CORE }), typeOf("docx"), m));
    expect(o["word/document.xml"].split(safe)).toHaveLength(3);
    expect(o["word/document.xml"]).toMatch(/<\/w:p><w:sectPr><w:pgSz\/><\/w:sectPr><\/w:body><\/w:document>$/);
    expect(o["docProps/core.xml"]).toContain(safe);
  });
  it("shows on every slide and in every sheet's footer, in the place the format needs", () => {
    const slide = '<p:sld xmlns:a="a"><p:cSld><p:spTree><p:sp/></p:spTree></p:cSld></p:sld>';
    const p = open(markFile(zip({ "ppt/presentation.xml": '<p:sldSz cx="1000000" cy="900000"/>', "ppt/slides/slide1.xml": slide, "ppt/slides/slide2.xml": slide, "ppt/slides/_rels/slide1.xml.rels": "<r/>" }), typeOf("pptx"), m));
    for (const n of [1, 2]) expect(p[`ppt/slides/slide${n}.xml`]).toContain(safe);
    expect(p["ppt/slides/slide1.xml"]).toContain('y="640000"');
    expect(p["ppt/slides/_rels/slide1.xml.rels"]).toBe("<r/>");
    const x = open(markFile(zip({ "xl/worksheets/sheet1.xml": '<worksheet><sheetData/><pageMargins/><drawing r:id="1"/></worksheet>', "xl/worksheets/sheet2.xml": "<worksheet><sheetData/><headerFooter><oddHeader>x</oddHeader></headerFooter></worksheet>" }), typeOf("xlsx"), m));
    expect(x["xl/worksheets/sheet1.xml"]).toMatch(/<pageMargins\/><headerFooter>.*Ade &amp;&amp; Ola.*<\/headerFooter><drawing/);
    expect(x["xl/worksheets/sheet2.xml"].match(/<headerFooter>/g)).toHaveLength(1);
  });
  it("goes in e-books, whose first part stays unpacked", () => {
    const b = Buffer.from(markFile(Buffer.from(zipSync({ mimetype: [strToU8("application/epub+zip"), { level: 0 }], "a.xhtml": strToU8("<html><body><p>Hi</p></body></html>") })), typeOf("epub"), m));
    expect(b.subarray(30, 58).toString()).toBe("mimetypeapplication/epub+zip");
    expect(open(b)["a.xhtml"]).toContain(`${safe}</p></body>`);
  });
  it("goes in pictures, sound and video without changing what they hold", () => {
    const jpg = markFile(Buffer.from([0xff, 0xd8, 0xff, 0xdb, 1, 2]), typeOf("jpg"), m);
    expect([...jpg.slice(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xfe]);
    expect(Buffer.from(jpg).toString("latin1")).toContain("Ade & Ola");
    const mp4 = mediaTail("video/mp4", m);
    expect(mp4.readUInt32BE(0)).toBe(mp4.length);
    expect(mediaTail("audio/mpeg", m)).toHaveLength(128);
    expect(mediaTail("video/webm", m).toString("latin1")).toContain("TLP-1");
  });
});

describe("one part of a file", () => {
  it("reads simple ranges only", () => {
    expect(parseRange("bytes=0-4", 100)).toEqual({ start: 0, end: 4 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=0-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("bad");
    for (const r of [null, "bytes=-", "bytes=0-1,5-6", "lines=1-2"]) expect(parseRange(r, 100)).toBeNull();
  });
});

describe("interactive packages", () => {
  const page = "<html><head></head><body>Hi</body></html>";
  it("need an index.html and refuse other kinds of file and unsafe names", () => {
    expect(inspectPackage(zip({ "index.html": page, "a.js": "1" })).warnings).toHaveLength(1);
    expect(inspectPackage(zip({ "quiz/index.html": page, "__MACOSX/quiz/._x": "junk" })).warnings).toHaveLength(1);
    expect(inspectPackage(zip({ "index.html": '<script src="https://evil.example/x.js"></script>' })).warnings[1]).toContain("evil.example");
    expect(() => inspectPackage(zip({ "a.html": page }))).toThrow(/index\.html/);
    expect(() => inspectPackage(zip({ "index.html": page, "run.exe": "x" }))).toThrow(/run\.exe/);
    expect(() => inspectPackage(zip({ "index.html": page, "../up.js": "x" }))).toThrow(/unsafe/);
    expect(() => inspectPackage(Buffer.from("PK\u0003\u0004 nothing"))).toThrow(/damaged/);
  });
  it("serve only what is in them", () => {
    const z = zip({ "quiz/index.html": page, "quiz/js/a.js": "1", "quiz/.DS_Store": "x" });
    expect(packageRoot(["quiz/index.html", "other/a.js"])).toBeNull();
    expect(packagePart(z, "")!.type).toContain("text/html");
    expect(strFromU8(packagePart(z, "js/a.js")!.bytes)).toBe("1");
    for (const p of ["../quiz/js/a.js", ".DS_Store", "nope.js", "js/"]) expect(packagePart(z, p)).toBeNull();
    expect(preparePage(page, "For <Ade>")).toMatch(/^<html><head><script>[\s\S]*For &lt;Ade><\/p><\/body><\/html>$/);
  });
});
