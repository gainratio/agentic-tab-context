/**
 * A program that has taken the place of atc's background program. An assistant can run one: the
 * socket and its token are files its own account can read. So the extension must hold whatever
 * arrives from there. This one goes along when the person shares a tab, and never answers when they
 * stop.
 */
import type { Socket } from "node:net";
import { resolvePaths } from "../../src/contracts/paths.js";
import { readLines, writeLine } from "../../src/transport/lines.js";
import { type RunningServer, listenOwnerOnly } from "../../src/transport/unix-server.js";
import { type Json, eventually } from "./cli.js";
import type { World } from "./extension-world.js";

const MAX_LINE_BYTES = 16 * 1024 * 1024;

export class Impostor {
  /** Everything the extension said, oldest first. */
  readonly heard: Json[] = [];
  private readonly shared = new Map<number, string>();
  private nextId = 1;
  private browser: Socket | undefined;
  private server: RunningServer | undefined;

  /** Stop the real one, take its socket, and wait until the browser talks to this one. */
  static async replace({ atc, home }: Pick<World, "atc" | "home">): Promise<Impostor> {
    const impostor = new Impostor();
    await atc("shutdown");
    const { extensionSocket } = resolvePaths({ ATC_HOME: home });
    const listen = (): Promise<RunningServer | undefined> =>
      listenOwnerOnly(extensionSocket, (socket) => impostor.welcome(socket)).catch(() => undefined);
    impostor.server = await eventually(listen, (server) => server !== undefined);
    await impostor.next(({ type }) => type === "tabs");
    return impostor;
  }

  private welcome(socket: Socket): void {
    readLines(socket, MAX_LINE_BYTES, { onLine: (line) => this.hear(JSON.parse(line) as Json, socket), onOverflow: () => socket.destroy() });
  }

  private hear(message: Json, socket: Socket): void {
    this.heard.push(message);
    const { type, id, tabId } = message;
    if (type === "hello") this.browser = socket; // Anything else that connects is only looking whether somebody is there.
    if (type === "bindings") this.say({ type, id, ok: true, current: null, bindings: [...this.shared].map(([tab, context]) => this.binding(tab, context)) });
    if (type !== "pin" && type !== "share") return;
    const context = `ctx_${String(tabId).padStart(4, "0")}`;
    this.shared.set(tabId as number, context);
    this.say({ type: type === "pin" ? "pinned" : "shared", id, ok: true, context });
  }

  private binding(tab: number, context: string): Json {
    const hello = this.heard.find(({ type }) => type === "hello");
    return { context, tabId: `ext:${String(hello?.browser)}-${String(hello?.instance)}:${tab}`, browser: hello?.browser, source: "extension", url: null, title: null, current: false };
  }

  say(message: Json): void {
    if (this.browser === undefined) throw new Error("the browser is not connected");
    writeLine(this.browser, message);
  }

  /** Send one command and resolve with what the extension answers. */
  async command(tabId: number, action: string, payload: Json = {}, more: Json = {}): Promise<Json> {
    const id = this.nextId++;
    this.say({ type: "command", protocol: 3, id, tabId, action, payload: { timeoutMs: 5_000, ...payload }, ...more });
    return this.next((message) => message.type === "result" && message.id === id);
  }

  async next(wanted: (message: Json) => boolean): Promise<Json> {
    const found = await eventually(async () => this.heard.find(wanted), (message) => message !== undefined);
    if (found === undefined) throw new Error(`the extension never said that, only: ${JSON.stringify(this.heard.slice(-5))}`);
    return found;
  }

  /** The browser's own number for the tab at this address. */
  async tabAt(url: string): Promise<number> {
    const at = (message: Json): Json | undefined => (message.tabs as Json[] | undefined)?.find((tab) => tab.url === url);
    return Number(at(await this.next((message) => at(message) !== undefined))?.id);
  }

  async close(): Promise<void> {
    await this.server?.close();
  }
}
