import { describe, expect, it } from "vitest";
import { toEntries } from "../../src/drivers/log-entries.js";

describe("page-world log entry validation (S-06)", () => {
  it("keeps only well-formed console entries and bounds their fields", () => {
    const entries = toEntries([
      { seq: 1, type: "log", text: "hello", url: "https://example.com/", at: "t" },
      { seq: 2, type: "log", text: 5 },
      { seq: -1, type: "log", text: "bad seq" },
      { seq: 3, type: "warn", text: "x".repeat(5000), url: "javascript:alert(1)" },
      "not an object",
    ]);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ seq: 1, text: "hello", url: "https://example.com/" });
    expect(entries[1]).toMatchObject({ seq: 3 });
    expect((entries[1] as { text: string }).text.length).toBeLessThanOrEqual(4096);
    expect((entries[1] as { url?: string }).url).toBeUndefined();
  });

  it("rejects malformed network URLs and unsupported schemes", () => {
    const entries = toEntries([
      { seq: 1, method: "GET", url: "https://example.com/api", resourceType: "fetch", status: 200, at: "t" },
      { seq: 2, method: "GET", url: "javascript:alert(1)", resourceType: "fetch", at: "t" },
      { seq: 3, method: "POST", url: "not a url", resourceType: "fetch", at: "t" },
      { seq: 4, url: "https://example.com", at: "t" },
    ]);
    expect(entries).toEqual([
      expect.objectContaining({ seq: 1, method: "GET", url: "https://example.com/api", status: 200 }),
    ]);
  });

  it("drops non-array and oversized input safely", () => {
    expect(toEntries(undefined)).toEqual([]);
    expect(toEntries({ seq: 1 })).toEqual([]);
    const many = Array.from({ length: 600 }, (_, index) => ({ seq: index, type: "log", text: "x", at: "t" }));
    expect(toEntries(many)).toHaveLength(500);
  });
});
