import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/validation";
import { THEME_BOOT_SCRIPT } from "@/lib/theme-script";

describe("safeRedirectPath (open-redirect protection)", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectPath("/dashboard")).toBe("/dashboard");
    expect(safeRedirectPath("/tutors?subject=maths#top")).toBe("/tutors?subject=maths#top");
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\\/evil.example", "\\\\evil", "javascript:alert(1)", "/ok\n//x", "", null, undefined])("rejects %s", (v) => {
    expect(safeRedirectPath(v as string)).toBeNull();
  });
});

describe("theme boot script", () => {
  it("only reads a whitelisted value and never throws", () => {
    expect(THEME_BOOT_SCRIPT).toContain("try{");
    expect(THEME_BOOT_SCRIPT).toContain("p!=='light'&&p!=='dark'");
  });
});
