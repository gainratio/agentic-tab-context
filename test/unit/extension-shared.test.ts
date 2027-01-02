/** The list of shared tabs inside the extension: who gets on it, for which site, and how they get off. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

type Reply = { ok: boolean };
interface SharedApi {
  share(tabId: number, confirmed: string | undefined, tellAtc: () => Promise<Reply>): Promise<Reply>;
  stopSharing(tabId: number): Promise<unknown>;
  stopSharingAll(): Promise<Map<number, string>>;
  sharedTabs(): Promise<Map<number, string>>;
  assertShared(tabId: number, destination?: string): Promise<void>;
  runPageOp(tabId: number, op: { op: string }): Promise<unknown>;
}

const source = (name: string): string =>
  readFileSync(join(import.meta.dirname, "../../extension", name), "utf8").replace(/^import .*;\n/gm, "").replace(/export /g, "");

function worker(address: (tabId: number) => string = () => "https://example.com/") {
  const stored: Record<string, unknown> = {};
  const scripts: unknown[] = [];
  const chrome = {
    storage: { session: { get: async () => ({ ...stored }), set: async (values: Record<string, unknown>) => void Object.assign(stored, values) } },
    tabs: { get: async (id: number) => ({ id, url: address(id) }) },
    scripting: { executeScript: async (script: unknown) => { scripts.push(script); return [{ result: { ok: true } }]; } },
  };
  const context = vm.createContext({ chrome, URL });
  const files = ["sidepanel/state.js", "sw/refusal.js", "sw/shared.js", "sw/page-files.js", "sw/page.js"];
  vm.runInContext(`${files.map(source).join("\n")}\nglobalThis.api = { share, stopSharing, stopSharingAll, sharedTabs, assertShared, runPageOp };`, context);
  return { ...(context.api as SharedApi), scripts };
}

const accepted = async (): Promise<Reply> => ({ ok: true });
const refused = async (): Promise<Reply> => ({ ok: false });

describe("the list of shared tabs", () => {
  it("keeps both tabs when two are shared at the same time", async () => {
    const w = worker();
    await Promise.all([w.share(1, "", accepted), w.share(2, "", accepted)]);
    expect([...(await w.sharedTabs()).keys()].sort()).toEqual([1, 2]);
  });

  it("has the tab on it before atc hears of it, because atc starts reading at once", async () => {
    const w = worker();
    let seen: number[] = [];
    await w.share(1, "", async () => { seen = [...(await w.sharedTabs()).keys()]; return { ok: true }; });
    expect(seen).toEqual([1]);
  });

  it("drops a tab that atc didn't accept, unless it was shared before", async () => {
    const w = worker();
    expect(await w.share(1, "", refused)).toEqual({ ok: false });
    await expect(w.assertShared(1)).rejects.toMatchObject({ code: "TAB_NOT_SHARED" });
    await w.share(1, "", accepted);
    await w.share(1, "", refused);
    await expect(w.assertShared(1)).resolves.toBeUndefined();
  });

  it("doesn't restart capture from a late page-load event once sharing has ended", async () => {
    const w = worker();
    await w.share(1, "", accepted);
    await w.stopSharing(1);
    await w.runPageOp(1, { op: "watch" });
    expect(w.scripts).toEqual([]);
  });

  it("ends everything after all changes that came before, and says which tabs those were", async () => {
    const w = worker();
    const shares = [w.share(1, "", accepted), w.share(2, "", accepted)];
    await Promise.all(shares);
    expect([...(await w.stopSharingAll()).keys()].sort()).toEqual([1, 2]);
    expect([...(await w.sharedTabs())]).toEqual([]);
  });
});

describe("a yes for a sensitive site", () => {
  it("counts only for the site the person was asked about", async () => {
    const w = worker(() => "https://www.paypal.com/home");
    expect(await w.share(1, undefined, accepted)).toMatchObject({ ok: false });
    expect(await w.share(1, "chase.com", accepted)).toMatchObject({ ok: false });
    expect([...(await w.sharedTabs())]).toEqual([]);
    expect(await w.share(1, "paypal.com", accepted)).toEqual({ ok: true });
  });

  it("reaches the whole listed site, and no other sensitive one", async () => {
    let address = "https://www.paypal.com/home";
    const w = worker(() => address);
    await w.share(1, "paypal.com", accepted);
    await expect(w.assertShared(1, "https://history.paypal.com/all")).resolves.toBeUndefined();
    await expect(w.assertShared(1, "https://example.com/")).resolves.toBeUndefined();
    for (const elsewhere of ["https://secure.chase.com/", "https://mail.google.com/", "file:///etc/hosts", "chrome://settings/"]) {
      await expect(w.assertShared(1, elsewhere), elsewhere).rejects.toMatchObject({ code: "ACTION_BLOCKED_SENSITIVE" });
    }
    address = "https://secure.chase.com/accounts?number=12345678";
    await expect(w.assertShared(1)).rejects.toMatchObject({ code: "ACTION_BLOCKED_SENSITIVE", message: expect.not.stringContaining("12345678") });
  });
});
