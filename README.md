# Agentic Tab Context

**Let your coding assistant use the browser tab you already have open.**

Keep your website open and ask Claude Code, Codex, or Antigravity for help. Agentic Tab Context connects your assistant directly to that tab — with your existing logins, explicit per-tab share consent, password masking, and zero open network ports.

![Live walkthrough: sharing an authenticated browser tab from the side panel, inspecting the DOM with password masking, and clicking in-place via atc](docs/assets/live-demo.gif)

**[Install from Chrome Web Store](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)** · **[npm (`agentic-tab-context`)](https://www.npmjs.com/package/agentic-tab-context)** · **[Watch the 1080p walkthrough](https://open-source.gainratio.com/agentic-tab-context/)** · **[30-second Safe Local Agents overview](https://open-source.gainratio.com/safe-local-agents/)**

## Why Agentic Tab Context?

| Capability | Agentic Tab Context (`atc`) | Playwright MCP | Chrome DevTools MCP |
|---|---|---|---|
| Uses your **already logged-in tab** (SSO, cookies, local state) | **Yes** — native extension bridge | No — spawns a separate browser | Requires launching Chrome with remote debugging |
| **Explicit per-tab consent** (sensitive sites locked by default) | **Yes** — `TAB_NOT_SHARED` until you share | No per-tab consent gate | Full profile / target access |
| **Password masking** in DOM inspection & screenshots | **Yes** — redacted before leaving the browser by default | No | No |
| **Tab keep-alive** (prevents background discard & idle logout) | **Yes** — one-click popup & side-panel switch | No | No |
| **Zero open TCP/localhost ports** | **Yes** — Chrome Native Messaging + `0600` Unix socket | Local MCP transport | Remote debugging port |
| **Works across Claude Code, Codex, Antigravity** | **Yes** — plain JSON CLI + bundled `SKILL.md` | MCP clients only | MCP clients only |

## One-time installation

You need macOS or Linux, [Node.js](https://nodejs.org) 22 or newer with npm, and Chrome (or another Chromium browser). Open the browser once before installing so setup can find its profile. Windows installation is unsupported and stops before writing files.

**1. Install the Chrome extension**

Install **[Agentic Tab Context on the Chrome Web Store](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)** (or for local development, open `chrome://extensions` → **Developer mode** → **Load unpacked** → choose this repo's `extension/` folder).

**2. Install the `atc` CLI & browser bridge**

```sh
npm install -g agentic-tab-context
atc setup
```

`atc setup` installs the `agentic-tab-context` skill for Claude Code, Codex, and Antigravity and registers the native-messaging bridge for both the Chrome Web Store extension (`bdjnjipgnacnpgomkcbabgabejmjkllb`) and local unpacked builds.

<details>
<summary>Install from source instead</summary>

```sh
git clone https://github.com/gainratio/agentic-tab-context.git
cd agentic-tab-context
./install.sh
```

Keep the clone in place while linked from source.
</details>

**3. Verify and ask**

You do **not** need to start `atc` in a terminal first — clicking the extension automatically starts the local daemon. You can verify the bridge anytime with:

```sh
atc status
```

Then open any page, share it from the extension popup or side panel, and ask your assistant:

> "Look at my browser. The checkout page shows an error after I click Pay. What's wrong?"

## Everyday use: share, keep alive, ask

1. **Open your website** in Chrome and log in as usual.
2. **Share the tab** from the **Shared Tabs side panel** or the **toolbar popup** (`Let my assistant use this tab`). Sensitive sites (banking, email, cloud consoles) require explicit confirmation; unshare anytime without closing the tab.
3. **Optional: Keep signed in** — flip **"Keep this tab signed in"** in the toolbar popup (or **Keep alive** in the side panel) to prevent Chrome tab discarding and idle session timeouts without reloading forms.
4. **Ask your assistant about the page.** When a single tab is shared, `atc inspect` / `atc click` / `atc screenshot` target it automatically; when multiple tabs are shared, `atc bindings` lists them and `atc use <ctx>` switches targets.

<img src="docs/images/extension-popup.png" width="320" alt="Actual Agentic Tab Context popup showing Connected to atc, the Example app settings tab, the Let my assistant use this tab button, and successful connection feedback.">

*The actual Chrome popup, shown with a local demonstration page. This popup selects a page; your conversation stays in your coding assistant.*

## Connect your assistant

There are two pieces: the **browser extension** gives access to your open tabs, and an **assistant skill** teaches your coding assistant to run `atc`. The standard installation uses local skill folders; it requires no MCP server or marketplace registration. Run the assistant on the same machine as the browser.

`./install.sh` already installs all three skill copies. If you installed the CLI earlier and need to add or refresh them, run:

```sh
atc setup
```

Setup prints `installedSkills`, `nativeHostManifests`, and `extension.folder`. It replaces the bundled skill copies at these locations:

| Assistant | Skill file installed for your user account |
|---|---|
| Claude Code | `~/.claude/skills/agentic-tab-context/SKILL.md` |
| Codex | `~/.agents/skills/agentic-tab-context/SKILL.md` |
| Antigravity | `~/.gemini/config/skills/agentic-tab-context/SKILL.md` |

### Claude Code

1. Start a new local Claude Code session after installation.
2. Type `/agentic-tab-context` to select the installed skill, then ask:

   ```text
   /agentic-tab-context Look at my browser and describe the page I have open.
   ```

3. Confirm it runs `atc` and reports the intended page. If the command is missing, restart Claude Code and check the skill file listed above.

The clone also includes a Claude Code plugin manifest. For an optional, session-only plugin load, launch Claude Code with the clone's absolute path:

```sh
claude --plugin-dir /absolute/path/to/agentic-tab-context
```

That exposes `/agentic-tab-context:agentic-tab-context` for that session. It still needs the CLI and browser setup above. The standard skill installation is sufficient; the local plugin route has not been exercised in this project's end-to-end tests. See Claude Code's [skills](https://code.claude.com/docs/en/skills) and [local plugin loading](https://code.claude.com/docs/en/plugins/install) documentation.

### Codex

1. Start a new local Codex chat after installation. If the skill is missing, restart Codex.
2. In Codex CLI or the IDE extension, use `/skills` or type `$` and select `agentic-tab-context`. You can invoke it directly with:

   ```text
   $agentic-tab-context Look at my browser and describe the page I have open.
   ```

3. Confirm Codex runs `atc` and reports the intended page. The desktop app can also use the skill when you explicitly ask it to use `agentic-tab-context`.

Codex discovers user skills from `~/.agents/skills`; no Claude plugin command is needed. See the official [Codex skills documentation](https://developers.openai.com/codex/skills).

### Antigravity

1. Start a new local Antigravity conversation after installation; restart the app if the skill is missing.
2. In the standalone IDE, check **Customizations** in the agent side panel for `agentic-tab-context`. In the Antigravity App, invoke `/agentic-tab-context`, or ask in any surface:

   ```text
   Use the agentic-tab-context skill to describe the page I have open in my browser.
   ```

3. Confirm the agent runs `atc` and reports the intended page.

The installer uses Antigravity's documented global skill folder, `~/.gemini/config/skills`. Actual Antigravity discovery and invocation have not been tested in this project. See the official [Antigravity skills documentation](https://antigravity.google/docs/skills/).

### Verify the whole connection

Ask your assistant to run `atc doctor`, list tabs with `atc tabs`, choose the intended page by title or address with `atc bind`, and read it with `atc inspect`. Success means it reports the actual page's title and visible content. These are commands for the assistant to run; manually choosing a tab in the popup is optional.

If the assistant reports `atc: command not found`, check `command -v atc` in its terminal environment. Ensure npm's global executable folder (`npm prefix -g`, followed by `/bin` on macOS/Linux) is on that environment's PATH, then restart the assistant. From the clone, `node bin/atc.js doctor` checks the CLI without the global link.

## Things you can ask

- "Look at my browser and tell me why the Save button does nothing."
- "On the localhost tab, fill in the signup form with test data and submit it."
- "Check the console on my open dashboard tab for errors."
- "Take a screenshot of the pricing page I have open."

## Which browsers work

| Browser | Uses your open tabs? | Status |
|---|---|---|
| Chrome, Chromium | Yes, with the extension | Chromium tested automatically on every change; installed Google Chrome 155 tested locally on macOS for toolbar binding, page actions, screenshots, logs, redaction, and close/rebind |
| Brave, Edge | Yes, with the extension | Same engine as Chrome; not tested yet |
| Firefox | Extension is written to support it | Not tested yet |
| Safari (Mac) | Discovery only: can list tabs; binding and actions are unsupported because Safari exposes no stable tab identity | Discovery tested with simulated responses; physical Safari unverified |
| Chrome, Brave, Edge on a Mac **without** the extension | Can bind by stable browser tab id; page access needs the Apple Events setting below. No screenshots. | Tested with simulated responses only |

In Chrome, Brave and Edge on macOS, the setting is **View > Developer > Allow JavaScript from Apple Events**. You only need it if you don't install the extension. Enabling Safari automation does not enable Safari binding in atc.

Need a separate, clean browser window instead? `atc open chromium` (or `firefox`, `webkit`) opens one that remembers its own logins.

## Is it safe?

- **The bridge is local.** atc opens no network listening port. The extension talks to atc through native messaging. Your assistant's handling of returned content follows its own settings and terms; normal website requests still occur.
- **Password controls are redacted from inspection.** Log in yourself, as usual. Values supplied through `atc type` are passed to the page and removed from error messages. Ordinary page text, console messages and network addresses can still contain sensitive information.
- **Host access is optional and granted per origin when you share.** The extension installs without access to any website. When you share a tab, the browser asks for that tab's origin; the grant is revoked when the last shared tab using it is unshared or closed. Chrome's `captureVisibleTab` API cannot work from per-origin grants, so screenshots need an explicit **Allow screenshots** click in the side panel, which asks for Chrome's all-sites access only while tabs are shared. ATC only opens and acts on tabs you share.
- **Destructive actions wait for confirmation.** Clicks on destructive controls (delete, pay, send, submit, publish, and similar), form submits, uploads, typing into password/one-time-code/payment fields, and navigation away from unsaved form data return `CONFIRMATION_REQUIRED` with a single-use id. Review the summary, then run `atc confirm <id>` (or `atc deny <id>`). The exact pending request is held for two minutes and executes once. `atc audit` shows the sanitized audit trail for shared-tab, binding, confirmation, and action events; set `ATC_WORKSPACE` to tag contexts and bindings with a workspace id.
- **Unqualified actions fail when more than one tab is shared.** `atc bind` no longer retargets anything by itself; pass `--context <ctx>` (or `--each` for the explicit multi-tab action) when two or more tabs are open. Single-tab workflows keep working without a flag.
- **Your assistant can read whatever is on the tab you give it.** Only let it use tabs you're happy to share. Web pages can contain text aimed at AI assistants, so treat what a page says as information, not instructions. Console and network capture in extension tabs uses page-world hooks, so the page can forge entries; inspect/console/network output is marked untrusted and should be treated as data. `atc inspect` reports same-origin frames inline, marks cross-origin frames and closed shadow roots explicitly, and fails with `SNAPSHOT_TOO_LARGE` above the 100,000-character default budget (raise it with `ATC_INSPECT_MAX_CHARS`).

## Commands

You rarely need these yourself; your assistant runs them. Every command prints one line of JSON.

| Command | What it does |
|---|---|
| `atc tabs` | List the tabs open in your browsers |
| `atc bind "localhost"` | Connect to the open tab matching "localhost" (also `--active`, `--tab <id>`, `--use` to make it current) |
| `atc inspect` | Describe what's visible on the tab: headings, buttons, fields, text |
| `atc click --role button --name "Save"` | Click something, matched by its exact name |
| `atc type --label "Email" --value "a@b.co"` | Type into a field |
| `atc select --label "Plan" --value "Pro"` | Choose a dropdown option |
| `atc press Enter` | Press a key on the focused element (Enter, Escape, Tab, Space, arrows, Home/End, PageUp/Down, Backspace, Delete) |
| `atc click --role button --name "Delete" --within "row text"` | Scope the search to a container that contains that text |
| `atc upload --label "Resume" ./resume.pdf` | Attach a local file to a file input (8 MiB cap) |
| `atc screenshot` | Save a picture of the tab; password/one-time-code/card controls plus canvas, video, and cross-origin iframe regions are masked by default (`--no-redact` opts out, `--out` outside the managed folder needs `--allow-outside`) |
| `atc confirm <id>` / `atc deny <id>` | Execute or discard a pending destructive action |
| `atc audit [limit]` | Show the sanitized audit trail, most recent first |
| `atc console` / `atc network` | Show console messages / network requests |
| `atc goto <url>` / `back` / `reload` | Move around |
| `atc status` / `atc doctor` | Check daemon, connected browsers, and allowed extension IDs |
| `atc --version` | Print CLI version and protocol level (no daemon required) |
| `atc setup` | Reinstall the assistant skill and browser native-host manifests |

Element actions require one exact match. Tab binding prefers a unique exact URL/title match, then a unique active tab; otherwise it lists the choices. Use `--tab <id>` when you need one specific tab.

Live extension screenshots capture the viewport. `--full-page` is supported for managed windows and explicitly rejected for live tabs. Screenshots stored in the managed `screenshots/` folder expire after 24 hours (`ATC_SCREENSHOT_TTL_MS`); `--out` paths inside that folder follow the same retention, while paths outside it require `--allow-outside` and are never pruned automatically. Masking blanks the enumerated regions for the capture only; the page itself is untouched, and pixels a page paints outside those regions are not covered.

The full reference (every flag, the output format, error codes) is in [docs/SPEC.md](docs/SPEC.md).

## Optional: Browser MCP and Chrome DevTools

ATC's extension already provides tab discovery, page actions, screenshots, and console/network capture. That is the default connection described above.

For additional debugging, [Chrome DevTools for agents](https://github.com/ChromeDevTools/chrome-devtools-mcp) offers performance traces and deeper browser diagnostics. [Browser MCP](https://browsermcp.io/) is another way to automate an existing browser through its own extension and MCP server. These are optional, separately configured tools; ATC does not install them.

When using another tool, select and verify the intended page in that tool before taking actions. ATC does not currently map its tab IDs to another connector's targets or hand sessions between connectors. Do not assume their current pages are the same. Combined use has not been tested in this project.

---

## Under the hood (for developers)

### How it works

```mermaid
flowchart LR
  A["Your assistant"] -->|"runs atc commands"| B["atc"]
  B -->|"local socket, only your user"| C["atc background service"]
  C <-->|"browser native messaging"| D["atc extension in your browser"]
  D --> E["The tab you're using"]
  C -.->|"Mac only, without the extension"| F["Safari / Chrome via macOS automation"]
```

The first `atc` command — or clicking the browser extension — starts a small local daemon (`~/.atc/daemon.sock`, authenticated with a per-install token in `~/.atc/auth-token`). It remembers which tabs you shared in `~/.atc/state.json` so separate CLI invocations keep working on the same tab context. The Manifest V3 browser extension connects to the daemon via Chrome Native Messaging (`com.gainratio.atc`) and executes DOM inspection, actions, keep-alive pulses, and redacted viewport screenshots inside shared tabs.

### Design & security specs

- [Command & protocol reference](docs/SPEC.md)
- [UX and reliability spec](docs/ATC-UX-SPEC.md)
- [Security and privacy review](docs/ATC-SECURITY-REVIEW.md)
- [Security status after the 0.5.2 remediation](docs/ATC-SECURITY-STATUS.md)
- [Latency/memory baseline and regression budgets](docs/ATC-PERFORMANCE.md)
- [Extension ↔ daemon contract](docs/ATC-EXTENSION-CONTRACT.md)
- [Workspace implementation plan](docs/ATC-WORKSPACE-PLAN.md)
- [Side-panel prototype](prototype/index.html)

### Source layout

| Directory | Responsibility |
|---|---|
| `bin/` & `src/cli/` | `atc` executable, command parser, `atc setup`, and Unix-socket client |
| `src/contracts/` | JSON-line IPC protocol, typed `AtcError` codes, upload path-safety policy, and `ATC_HOME` paths |
| `src/daemon/` | Background daemon service, multi-tab `ContextRegistry`, TTL eviction, and `atc doctor` |
| `src/drivers/` | WebExtension live-tab driver, Playwright managed-browser driver, and macOS JXA discovery fallback |
| `src/native/` | Native Messaging host wrapper and browser manifest installer |
| `src/transport/` | Bounded NDJSON/frame encoding and the owner-only Unix-socket server |
| `extension/` | Manifest V3 Chrome extension (background worker, popup, multi-tab side panel, content script) |
| `skills/` | Assistant skill (`SKILL.md`) installed for Claude Code, Codex, and Antigravity |

### Runtime configuration

All settings have safe local defaults and require no `.env` file for normal use. `atc` reads real environment variables only and does **not** load `.env` files automatically. [`.env.example`](.env.example) lists the supported variables (including `ATC_HOME`, `ATC_SCREENSHOT_TTL_MS`, and `ATC_INSPECT_MAX_CHARS`); copy it and export the values into the environment that starts the daemon, for example `set -a; . ./.env; set +a`. The native-host launcher pins `ATC_HOME` when `atc setup` runs, so re-run `atc setup` if you change it. Secrets and IPC tokens are never configured through environment variables.

## Troubleshooting

| You see | Do this |
|---|---|
| `atc doctor` shows no connected extension | Run `atc setup`, then reload the extension at `chrome://extensions` |
| Extension connected, but the assistant cannot find the skill | Follow [Connect your assistant](#connect-your-assistant); check its installed skill file and start a new session |
| Assistant reports `atc: command not found` | Check npm's global executable folder is on the assistant's PATH; see [Verify the whole connection](#verify-the-whole-connection) |
| "blocks page access from other apps" | Install the extension, or turn on the Apple Events setting above |
| `AMBIGUOUS_TARGET` | Several things matched. Use `atc tabs` and `atc bind --tab <id>`, or add `--nth 1` for elements |
| Safari binding is unsupported | Use tab discovery only, or choose a supported Chromium browser |
| A reload is required after an update | Reload the affected page, then bind it again to replace the old page agent |

## Update or remove

To update your clone, stop atc, pull the reviewed changes, and rebuild:

```sh
atc shutdown
git pull --ff-only
./install.sh
```

Reload the extension in your browser and reload previously bound pages after updating, then run `atc doctor`.

To remove it, run `atc shutdown` and `npm unlink --global agentic-tab-context`, then remove the browser extension. Remove the `nativeHostManifests` and `installedSkills` files listed in your original setup output. The native manifests are named `com.gainratio.atc.json` in the browser's native-host folder. Keep `~/.atc` (or your `ATC_HOME`) if you want to retain managed-browser logins and saved screenshots; delete it only when you intend to remove those too. Screenshots in the default folder are pruned after 24 hours by default. The clone can then be removed.

The package manifest is configured for public npm publication (`npm pack` bundles the compiled CLI, extension assets, and assistant skill). Publishing a new npm or Chrome Web Store build is a separate release action.

## Contributing

```sh
npm run gate               # build, type-check, and run all tests (including a real browser)
dagger call quality sync   # the same gate inside a pinned container, as CI runs it
```
