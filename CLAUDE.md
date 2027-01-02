# CLAUDE.md — Agentic Tab Context (`atc`)

Canonical agent instructions for `gainratio/agentic-tab-context`.

## Status & Portfolio Pointers

- **Package version:** `0.6.0` (`package.json`, Node `>=22`, MIT; tag/publish pending)
- **Portfolio hub:** `https://open-source.gainratio.com/agentic-tab-context/`
- **Portfolio engineering standard §8 (WASM):** Not applicable — Node.js CLI/daemon + Manifest V3 WebExtension + Playwright managed-browser driver; zero WASM modules.
- **Portfolio engineering standard §3.1–§3.4:**
  - **§3.1 (Trust gate):** Tested in `test/unit` and `test/e2e` — per-install IPC socket token auth, `0600` permissions, explicit user tab-sharing consent (`TAB_NOT_SHARED`), a person's yes in the browser before risky actions (`NOT_APPROVED`), sensitive upload path refusal (`assertSafeUploadPath`), password and one-time-code redaction in DOM inspection and default-on screenshot masking (`--no-redact` opts out), optional host permissions requested only at share time, an inspect character budget (`SNAPSHOT_TOO_LARGE`), and MV3 CSP without `eval`.
  - **§3.2–§3.4:** N/A (no LLM draft structuring, public numeric scores, or generated PDF reports).

## Stack & Layout

- **Language / Toolchain:** TypeScript (`strict`), Node `>=22`, Vitest 4 (`test/unit` + real Chromium `test/e2e`), `playwright-core`, Dagger CI (`.dagger/`).
- **Source tree:**
  - `bin/atc.js` — CLI entrypoint.
  - `src/cli/` — argument parsing, `setup`, and Unix-socket daemon client.
  - `src/contracts/` — protocol schemas, typed `AtcError` codes, path safety policy, and `ATC_HOME` layout.
  - `src/daemon/` — `DaemonService`, `ContextRegistry`, `state.json` persistence, and `atc doctor`.
  - `src/drivers/` — Chrome extension bridge driver, Playwright managed-browser driver, and the macOS list of tabs without the extension (JXA; it lists and never reads).
  - `src/native/` — Chrome Native Messaging host manifest installer (`com.gainratio.atc.json`).
  - `src/transport/` — line-delimited JSON Unix domain socket server/client.
  - `extension/` — Manifest V3 Chrome extension (service worker, toolbar popup, multi-tab side panel, the question box, content page agent). Files named in `extension/sw/page-files.js` are classic scripts that run in the page again and again: no top-level `const`, everything on `globalThis.__atc*`.
  - `skills/agentic-tab-context/SKILL.md` — bundled skill installed for Claude Code, Codex, and Antigravity.

## Core Invariants

1. **No network listening ports.** Communication uses local user-only Unix sockets under `ATC_HOME` (`~/.atc`) authenticated by a per-install token and Chrome Native Messaging.
2. **Explicit per-tab user consent.** An agent cannot read or use an unshared live browser tab (`TAB_NOT_SHARED`) unless the user shares it in the side panel or popup. The extension keeps the share list and checks it; the daemon is never trusted to. The extension installs with no site access; its optional host scope is requested at share time and revoked when sharing ends.
3. **A person answers, never the assistant.** Risky actions wait for a real click in the extension's popup or side panel (or the browser's own dialog in a window `atc` opened). No command, message, page or key press may answer, and no answer means no.
4. **Nothing is dropped silently.** A parameter, target field or page operation that a part doesn't know is refused, in the daemon and in the page agent.
5. **Secret redaction by default.** Password and one-time-code fields are redacted from `atc inspect` and `atc screenshot` (managed and extension viewport captures), also while the page shows them; `--no-redact` opts out of the covers, but never for a password in plain text. They are redacted from error output too; sensitive local dotfile paths are refused by `atc upload`.
6. **Single-line JSON CLI contract.** Every `atc` command emits one deterministic JSON line (`ok: true` or typed `AtcError` code).

## Quality Gates (Non-Negotiable)

Run `npm run gate` locally (mirrors Dagger CI `dagger call quality sync`):

- **Scar (unshared-tab bind):** Early builds let an agent bind arbitrary open tabs without user confirmation. `binding.test.ts` and `extension-side-panel.test.ts` enforce `TAB_NOT_SHARED` unless shared by the user.
- **Scar (dropped `--within`):** `atc click --name Delete --within "Red shirt"` deleted the Blue shirt. The CLI sent the field and the page agent knew it, but the daemon dropped it on the way, and each end was tested alone. `every-parameter.test.ts` sends every CLI flag through the daemon's parsing, and `within.test.ts` and `rows.test.ts` go through a real browser.
- **Scar (self-approval):** the first risky-click guard was answered with `atc confirm`, so the assistant approved its own request. `cheating.test.ts` holds one test for each way to answer without a person.
- **Scar (Unix socket path length):** macOS/Linux cap Unix domain socket paths near ~104 bytes; `unix-server.ts` fails closed with an actionable `ATC_HOME` message (`server.test.ts`).

## Commands

```sh
npm run build          # compile TypeScript to dist/
npm run typecheck      # strict tsc across src/ and test/
npm run test:unit      # fast unit suite
npm run test:e2e       # real Chromium extension + CLI end-to-end suite
npm run gate           # full local gate: build + typecheck + unit + e2e
node scripts/perf-baseline.mjs   # publishable latency/memory baseline (after build)
```
