import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/**
 * Every address the app answers is written down in routes.txt, so none can go missing unnoticed.
 * Added a page? Add its line. Retiring one needs the owner's yes: see docs/SAFEGUARDS.md.
 */
it("no page or address has disappeared, and new ones are written down", () => {
  const app = path.resolve(__dirname, "../app");
  const now = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((f) => /(^|\/)(page\.tsx|route\.ts)$/.test(f.split(path.sep).join("/")))
    .map((f) => "/" + f.split(path.sep).slice(0, -1).filter((s) => !/^\(.*\)$/.test(s)).join("/"));
  const listed = readFileSync(path.join(__dirname, "routes.txt"), "utf8").trim().split("\n");
  expect({ missing: listed.filter((r) => !now.includes(r)), notWrittenDown: now.filter((r) => !listed.includes(r)) }).toEqual({ missing: [], notWrittenDown: [] });
});
