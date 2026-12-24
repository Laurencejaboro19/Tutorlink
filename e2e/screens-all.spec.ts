import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { as } from "./helpers";

const routes = readFileSync(path.join(__dirname, "../src/__tests__/routes.txt"), "utf8").trim().split("\n");
// Pages that need a record in their address are opened in the tests about that record.
const plain = routes.filter((r) => !r.includes("[") && !r.startsWith("/api") && !/\/(export|start|get)$|^\/n\//.test(r));

for (const part of [0, 1, 2, 3]) {
  test(`every page opens and fits the smallest phone (${part + 1} of 4)`, async ({ browser }) => {
    test.setTimeout(120_000);
    const wrong: string[] = [];
    for (const r of plain.filter((_, i) => i % 4 === part)) {
      const { page, context } = await as(browser, r.startsWith("/admin") || r.startsWith("/publishing") ? "super" : /^\/tutor(\/|$)/.test(r) ? "tutor" : "both", { width: 320, height: 640 });
      const status = (await page.goto(r))?.status() ?? 0;
      // Phones use different fonts, some wider than ours. The page has to have that much room to spare.
      await page.addStyleTag({ content: "* { font-family: DejaVu Sans, Verdana !important; letter-spacing: 0.3px !important }" });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (status >= 400 || over > 0) wrong.push(`${r}: ${status >= 400 ? `error ${status}` : `${over}px too wide`}`);
      await context.close();
    }
    expect(wrong).toEqual([]);
  });
}
