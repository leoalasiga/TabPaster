import { describe, expect, it } from "vitest";
import { summarizePasteResults } from "../lib/mappers.js";

describe("summarizePasteResults", () => {
  it("summarizes mixed fill results", () => {
    const summary = summarizePasteResults([
      { targetFieldId: "a", status: "success" },
      { targetFieldId: "b", status: "not-found" },
      { targetFieldId: "c", status: "unsupported" }
    ]);

    expect(summary.successCount).toBe(1);
    expect(summary.failureCount).toBe(2);
  });
});
