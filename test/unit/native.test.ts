/**
 * Native messaging: frame codec, line framing, the browser<->daemon relay, and
 * native host registration (`atc setup`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { type Server, type Socket, createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runSetup } from "../../src/cli/setup.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import { doctorReport } from "../../src/daemon/doctor.js";
import { extensionIdFromKey, extensionManifest, installNativeHost, parseExtensionIds } from "../../src/native/install.js";
import { NativeRelay } from "../../src/native/relay.js";
import { FrameDecoder, MAX_INBOUND_FRAME_BYTES, MAX_OUTBOUND_FRAME_BYTES, OversizedFrame, encodeFrame } from "../../src/transport/frames.js";
import { type Part, inParts } from "../../src/transport/parts.js";
import { LineSplitter } from "../../src/transport/lines.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atc-nm-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** What a browser sends for command 12 when the answer has this many bytes. */
function hugeFrame(bytes: number): Buffer {
  const frame = Buffer.alloc(4 + bytes, "A");
  frame.writeUInt32LE(bytes, 0);
  frame.write('{"type":"result","id":12,"ok":true,"result":"', 4);
  return frame;
}

describe("frames", () => {
  it("round-trips messages split at arbitrary chunk boundaries", () => {
    const bytes = Buffer.concat([encodeFrame({ a: 1 }), encodeFrame({ b: "two" })]);
    const decoder = new FrameDecoder();
    const out = [...bytes].flatMap((byte) => decoder.push(Buffer.from([byte])));
    expect(out).toEqual([{ a: 1 }, { b: "two" }]);
  });

  it("refuses to send a message larger than browsers accept", () => {
    expect(() => encodeFrame("x".repeat(MAX_OUTBOUND_FRAME_BYTES))).toThrow(RangeError);
  });

  it("throws an inbound message above the 16 MiB cap away, and reads the ones after it (S-25)", () => {
    expect(MAX_INBOUND_FRAME_BYTES).toBe(16 * 1024 * 1024);
    const stream = Buffer.concat([encodeFrame({ a: 1 }), hugeFrame(MAX_INBOUND_FRAME_BYTES + 1), encodeFrame({ b: 2 })]);
    const decoder = new FrameDecoder();
    const out: unknown[] = [];
    const anyChunk = 65_521;
    for (let at = 0; at < stream.length; at += anyChunk) out.push(...decoder.push(stream.subarray(at, at + anyChunk)));
    expect(out).toEqual([{ a: 1 }, expect.any(OversizedFrame), { b: 2 }]);
    expect(out[1]).toMatchObject({ bytes: MAX_INBOUND_FRAME_BYTES + 1, start: expect.stringMatching(/^\{"type":"result","id":12,/) });
  });

  it("sends a message that is too big for one in parts that fit", () => {
    const worst = { text: "\"\\é漢😀".repeat(200_000) };
    const parts = inParts(worst);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(() => encodeFrame(part)).not.toThrow();
    expect(JSON.parse(parts.map((part) => (part as Part).text).join(""))).toEqual(worst);
    expect(parts.map((part) => (part as Part).last)).toEqual([...parts.slice(1).map(() => false), true]);
    expect(inParts({ a: 1 })).toEqual([{ a: 1 }]);
  });
});

describe("LineSplitter", () => {
  it("emits complete non-blank lines and reports overflow once", () => {
    const lines: string[] = [];
    let overflows = 0;
    const splitter = new LineSplitter(8, { onLine: (l) => lines.push(l), onOverflow: () => (overflows += 1) });
    splitter.push("ab\n\ncd");
    splitter.push("\n0123456789");
    expect(lines).toEqual(["ab", "cd"]);
    expect(overflows).toBe(1);
  });
});

/** A stand-in daemon on a Unix socket that records lines and lets the test push lines back. */
class FakeDaemon {
  readonly connections: Socket[] = [];
  readonly lines: unknown[] = [];
  private constructor(private readonly server: Server) {}

  static async start(path: string): Promise<FakeDaemon> {
    let daemon: FakeDaemon | undefined;
    const server = createServer((socket) => daemon?.accept(socket));
    daemon = new FakeDaemon(server);
    await new Promise<void>((resolve) => server.listen(path, resolve));
    return daemon;
  }

  private accept(socket: Socket): void {
    this.connections.push(socket);
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => chunk.split("\n").filter(Boolean).forEach((l) => this.lines.push(JSON.parse(l))));
  }

  close(): Promise<void> {
    this.connections.forEach((s) => s.destroy());
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  expect(check()).toBe(true);
}

describe("NativeRelay", () => {
  it("relays both ways, reports daemon reachability, and replays identity after a daemon restart", async () => {
    const socketPath = join(dir, "x.sock");
    const daemon = await FakeDaemon.start(socketPath);
    const toBrowser: unknown[] = [];
    const decoder = new FrameDecoder();
    const relay = new NativeRelay({
      writeToBrowser: (frame) => toBrowser.push(...decoder.push(frame)),
      connectToDaemon: () => createConnection(socketPath),
      schedule: (task) => setTimeout(task, 1),
    });
    relay.start();
    await until(() => daemon.connections.length === 1);
    relay.fromBrowser(Buffer.concat([encodeFrame({ type: "hello", browser: "chrome", instance: "0a1b2c3d" }), encodeFrame({ type: "tabs", tabs: [] })]));
    await until(() => daemon.lines.length === 2);
    daemon.connections[0]?.write(`${JSON.stringify({ type: "command", id: 1 })}\n`);
    await until(() => toBrowser.some((m) => (m as { type?: string }).type === "command"));
    expect(toBrowser[0]).toEqual({ type: "daemon", connected: true });

    daemon.connections[0]?.destroy();
    await until(() => toBrowser.some((m) => JSON.stringify(m) === JSON.stringify({ type: "daemon", connected: false })));
    await until(() => daemon.connections.length === 2 && daemon.lines.length === 4);
    expect(daemon.lines.slice(2).map((m) => (m as { type: string }).type)).toEqual(["hello", "tabs"]);
    daemon.connections[1]?.destroy();
    await daemon.close();
  });

  it("injects the per-install token into hello only", async () => {
    const socketPath = join(dir, "auth.sock");
    const daemon = await FakeDaemon.start(socketPath);
    const decoder = new FrameDecoder();
    const relay = new NativeRelay({
      writeToBrowser: (frame) => decoder.push(frame),
      connectToDaemon: () => createConnection(socketPath),
      schedule: (task) => setTimeout(task, 1),
      authToken: "fixture-token",
    });
    relay.start();
    await until(() => daemon.connections.length === 1);
    relay.fromBrowser(Buffer.concat([
      encodeFrame({ type: "hello", browser: "chrome", instance: "0a1b2c3d" }),
      encodeFrame({ type: "tabs", tabs: [] }),
    ]));
    await until(() => daemon.lines.length === 2);
    expect(daemon.lines[0]).toMatchObject({ type: "hello", auth: "fixture-token" });
    expect(daemon.lines[1]).toEqual({ type: "tabs", tabs: [] });
    daemon.connections[0]?.destroy();
    await daemon.close();
  });

  it("answers a command itself when the browser's answer is too big to read, and stays connected", async () => {
    const socketPath = join(dir, "big.sock");
    const daemon = await FakeDaemon.start(socketPath);
    const relay = new NativeRelay({ writeToBrowser: () => undefined, connectToDaemon: () => createConnection(socketPath), schedule: () => undefined });
    relay.start();
    await until(() => daemon.connections.length === 1);
    relay.fromBrowser(Buffer.concat([hugeFrame(MAX_INBOUND_FRAME_BYTES + 1), encodeFrame({ type: "result", id: 13, ok: true })]));
    await until(() => daemon.lines.length === 2);
    expect(daemon.lines).toEqual([
      { type: "result", id: 12, ok: false, error: "ACTION_FAILED", message: expect.stringContaining("16777217 bytes") },
      { type: "result", id: 13, ok: true },
    ]);
    await daemon.close();
  });

  it("auto-starts the daemon when the socket is absent and reads a newly created auth token", async () => {
    const socketPath = join(dir, "auto.sock");
    let daemon: FakeDaemon | undefined;
    let token: string | undefined;
    let spawns = 0;
    const decoder = new FrameDecoder();
    const relay = new NativeRelay({
      writeToBrowser: (frame) => decoder.push(frame),
      connectToDaemon: () => createConnection(socketPath),
      schedule: (task) => setTimeout(task, 5),
      readAuthToken: () => token,
      ensureDaemon: async () => {
        spawns += 1;
        token = "fresh-daemon-token";
        daemon = await FakeDaemon.start(socketPath);
      },
    });
    relay.fromBrowser(encodeFrame({ type: "hello", browser: "chrome", instance: "0a1b2c3d" }));
    relay.start();
    await until(() => daemon !== undefined && daemon.lines.length === 1);
    expect(spawns).toBe(1);
    expect(daemon!.lines[0]).toMatchObject({ type: "hello", auth: "fresh-daemon-token" });
    daemon!.connections[0]?.destroy();
    await daemon!.close();
  });
});

describe("native host registration", () => {
  it("derives the extension id from the manifest key exactly as Chrome does", () => {
    expect(extensionIdFromKey(extensionManifest().key)).toMatch(/^[a-p]{32}$/);
    expect(extensionIdFromKey(extensionManifest().key)).toBe("aecjddiglfcfcghkkoccljblamebifgd");
  });

  it("registers only with browsers that are installed, allowing only our extension", () => {
    const home = join(dir, "home");
    const support = join(home, "Library", "Application Support");
    mkdirSync(join(support, "Google", "Chrome"), { recursive: true });
    mkdirSync(join(support, "Mozilla"), { recursive: true });
    const paths = resolvePaths({ ATC_HOME: join(dir, "atc") });
    const storeId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const written = installNativeHost({ paths, home, platform: "darwin", extraExtensionIds: [storeId] });
    expect(written).toHaveLength(2);
    const chrome = JSON.parse(readFileSync(join(support, "Google", "Chrome", "NativeMessagingHosts", "com.gainratio.atc.json"), "utf8"));
    expect(chrome).toMatchObject({ name: "com.gainratio.atc", type: "stdio", path: paths.nativeHost });
    expect(chrome.allowed_origins).toEqual([
      "chrome-extension://aecjddiglfcfcghkkoccljblamebifgd/",
      "chrome-extension://bdjnjipgnacnpgomkcbabgabejmjkllb/",
      `chrome-extension://${storeId}/`,
    ]);
    const firefox = JSON.parse(readFileSync(join(support, "Mozilla", "NativeMessagingHosts", "com.gainratio.atc.json"), "utf8"));
    expect(firefox.allowed_extensions).toEqual([extensionManifest().geckoId]);
  });

  it("writes an owner-only launcher that pins node and ATC_HOME", () => {
    const paths = resolvePaths({ ATC_HOME: join(dir, "it's home") });
    installNativeHost({ paths, home: join(dir, "empty"), platform: "linux", extraExtensionIds: [] });
    const script = readFileSync(paths.nativeHost, "utf8");
    expect(script).toContain(`ATC_HOME='${join(dir, "it'\\''s home")}'`);
    expect(script).toContain(`'${process.execPath}'`);
    expect(statSync(paths.nativeHost).mode & 0o777).toBe(0o700);
  });

  it("installs the skill where Claude Code, Codex and Antigravity look for it", () => {
    const home = join(dir, "home");
    const result = runSetup({ HOME: home, ATC_HOME: join(dir, "atc") }, "linux");
    expect(result.installedSkills).toEqual([
      join(home, ".claude", "skills", "agentic-tab-context", "SKILL.md"),
      join(home, ".agents", "skills", "agentic-tab-context", "SKILL.md"),
      join(home, ".gemini", "config", "skills", "agentic-tab-context", "SKILL.md"),
    ]);
  });

  it("strictly validates ATC_EXTENSION_IDS and reports validated IDs in setup and doctor (S-18)", () => {
    const validChrome = "cccccccccccccccccccccccccccccccc";
    const validFirefox = "custom-atc@gainratio.com";
    expect(parseExtensionIds(`${validChrome}, ${validFirefox}`)).toEqual([validChrome, validFirefox]);
    expect(() => parseExtensionIds("not-an-extension-id")).toThrow(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    expect(() => parseExtensionIds("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")).toThrow(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    const paths = resolvePaths({ ATC_HOME: join(dir, "atc-doc") });
    const report = doctorReport({
      paths,
      env: { ATC_EXTENSION_IDS: `${validChrome},${validFirefox}` },
      tabs: [],
      openContexts: 0,
      current: null,
    });
    expect((report.extension as { allowedIds: string[] }).allowedIds).toEqual([
      extensionIdFromKey(extensionManifest().key),
      "bdjnjipgnacnpgomkcbabgabejmjkllb",
      validChrome,
      validFirefox,
    ]);
    const dedup = doctorReport({
      paths,
      env: { ATC_EXTENSION_IDS: "bdjnjipgnacnpgomkcbabgabejmjkllb" },
      tabs: [],
      openContexts: 0,
      current: null,
    });
    expect((dedup.extension as { allowedIds: string[] }).allowedIds).toEqual([
      extensionIdFromKey(extensionManifest().key),
      "bdjnjipgnacnpgomkcbabgabejmjkllb",
    ]);
  });
});
