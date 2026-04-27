import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("manifest sidebar resources", () => {
  it("exposes sidebar assets as web accessible resources", () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const manifest = JSON.parse(readFileSync(resolve(testDir, "../manifest.json"), "utf8"));
    const resources = manifest.web_accessible_resources ?? [];

    expect(resources.length).toBeGreaterThan(0);
    expect(resources[0].resources).toContain("manager.html");
    expect(resources[0].resources).toContain("popup.css");
    expect(resources[0].resources).toContain("popup.js");
  });
});
