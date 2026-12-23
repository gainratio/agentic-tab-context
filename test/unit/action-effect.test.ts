import { describe, expect, it } from "vitest";
import { actionEffect } from "../../src/drivers/action-effect.js";

describe("actionEffect", () => {
  it("reports URL changes before title changes", () => {
    expect(actionEffect({ url: "https://a.test/", title: "A" }, { url: "https://a.test/next", title: "B" })).toBe("url_changed");
  });

  it("reports title-only changes", () => {
    expect(actionEffect({ url: "https://a.test/", title: "A" }, { url: "https://a.test/", title: "B" })).toBe("title_changed");
  });

  it("reports DOM-only changes when location is unchanged (S-22)", () => {
    expect(actionEffect({ url: "https://a.test/", title: "A", dom: "1" }, { url: "https://a.test/", title: "A", dom: "2" })).toBe("dom_changed");
    expect(actionEffect({ url: "https://a.test/", title: "A", dom: "1" }, { url: "https://a.test/", title: "A", dom: "1" })).toBe("no_visible_change");
  });

  it("reports no visible change when both are stable", () => {
    expect(actionEffect({ url: "https://a.test/", title: "A" }, { url: "https://a.test/", title: "A" })).toBe("no_visible_change");
  });
});
