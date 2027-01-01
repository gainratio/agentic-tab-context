# atc reference

This page lists every `atc` command, setting, file, and error code, and explains how the parts fit
together. It describes version 0.5.2, which is not released yet; the
[user guide](USER-GUIDE.md#which-version-you-have) lists how 0.5.1 differs. If you just want to use
the tool, the [README](../README.md) and the [user guide](USER-GUIDE.md) are enough.

## Concepts

- **Tab**: a page open in a browser. `atc tabs` lists them. Each has a `tabId`:
  - `ext:<browser>-<instance>:<n>`: reached through the extension. Stable for the life of the tab.
  - `macos:<browser>:<id>`: Chrome, Brave, Edge or Chromium on macOS, reached through Apple Events. Uses the browser's own tab id, so it stays stable if tabs move.
  - `macos:safari:<window>:<tab>`: discovery only. Safari has no stable tab id, so binding fails with `UNSUPPORTED_ACTION` before page access.
  - `managed:<browser>:<owner>:<n>`: a page in a window atc opened itself. The page identifier is stable for that page's lifetime and is never reassigned after a sibling closes.
- **Context**: what you get when you bind a tab (`ctx_7f21`). With one open context, commands may omit `--context`; with more than one, an unqualified page command fails with `AMBIGUOUS_TARGET` and the candidate contexts. Binding a tab that is already bound returns the same context (`reused: true`); `bind` does not change the current context unless `--use` is passed.
- **Workspace**: a client-supplied task identifier (`ATC_WORKSPACE`) stored on new contexts and echoed in bindings. Workspace-qualified requests only see/target that workspace's contexts. `bindings` and `list` expose `workspaceId`.

## Output

- Every command prints exactly one line of JSON on stdout. Exit code is `0` if and only if `"ok": true`.
- Failures look like `{"ok":false,"error":"<CODE>","message":"...", ...details}`.

| Code | Meaning |
|---|---|
| `INVALID_ARGUMENT` | Bad command line or parameters |
| `UNAUTHORIZED` | The command's token is not the one the running service started with, for example because `auth-token` was replaced while it was running. `atc shutdown` is refused too, so end the service's process yourself and run the command again |
| `UNSUPPORTED_BROWSER` | That browser can't be opened (not installed, or `safari`, which can't be automated with your profile) |
| `UNSUPPORTED_ACTION` | Not possible for this kind of tab (e.g. screenshot of a macOS tab without the extension) |
| `CONTEXT_NOT_FOUND` / `CONTEXT_CLOSED` / `NO_CURRENT_CONTEXT` | No such context, it was closed (or its tab was), or none is current |
| `TAB_NOT_SHARED` | The tab has not been shared from the extension; open the ATC side panel and share it, or use a managed tab |
| `SESSION_EXPIRED` | A keep-alive context redirected in the background to an SSO or sign-in screen; mutating actions fail closed until the user signs back in or navigates intentionally |
| `ELEMENT_HIDDEN` / `ELEMENT_DISABLED` | The target exists but cannot be acted on |
| `TARGET_NOT_FOUND` / `AMBIGUOUS_TARGET` | Zero, or several, tabs, contexts, or elements matched. `AMBIGUOUS_TARGET` includes `matched` (and `candidates` for tabs, `contexts` for unqualified actions) |
| `CONFIRMATION_REQUIRED` | A destructive or data-loss action is waiting for `atc confirm <id>`; the output includes `confirmation`, `summary`, and `method`. See [what this does not protect you from](#security-model) |
| `ACTION_BLOCKED_SENSITIVE` | One of two things. `atc bind` was asked for a sensitive site, such as a bank or webmail, which only you can share from the extension. Or `atc upload` was given a sensitive file, such as `.env`, a key in `~/.ssh`, or anything under `/etc` |
| `ACTION_NO_EFFECT` | The action executed but produced no observable URL, title, or DOM change |
| `PERMISSION_MISSING` | The browser has not granted a permission the operation needs (for example screenshot access) |
| `FRAME_UNSUPPORTED` | Reserved for frame content that cannot be read; frame gaps are also listed in `inspect.unsupported` |
| `TAB_MOVED` | Reserved for adapters that detect an uncertain tab identity. Safari binding is unsupported |
| `NAVIGATION_FAILED` / `ACTION_FAILED` / `TIMEOUT` | The browser reported a failure or didn't finish in time |
| `SNAPSHOT_TOO_LARGE` | `atc inspect` output exceeds the character budget (default 100,000; `ATC_INSPECT_MAX_CHARS`); `details` carries only `limit` and `length` |
| `DAEMON_UNAVAILABLE` / `INTERNAL` | The background service couldn't be reached / an unexpected error |
| `DAEMON_VERSION_MISMATCH` / `ELEMENT_AMBIGUOUS` / `PAGE_NOT_READY` / `SNAPSHOT_STALE` | Reserved. No command returns these today |

## Commands

| Command | Result |
|---|---|
| `atc tabs [query] [--browser B] [--query Q] [--active]` | `{ok, tabs:[{tabId, browser, source, url, title, active, context?}]}` |
| `atc bind [query] [--query Q] [--url U] [--title T] [--browser B] [--tab ID] [--active] [--use] [--keep-alive]` | `{ok, context, tabId, browser, source, url, title, current, reused, keepAlive?}`. `bind` never retargets unless `--use` is explicit |
| `atc confirm <cfm_id>` / `atc deny <cfm_id>` | Execute or discard exactly one pending destructive action. Confirmations are single-use and expire after `ATC_CONFIRM_TTL_MS` (default 2 minutes). Your assistant can run `atc confirm` itself; nothing checks that a person agreed |
| `atc audit [limit]` | `{ok, entries}` with the newest sanitized audit entries first (shared-tab, binding, confirmation, and action metadata only) |
| `atc keepalive [on\|off\|status] [--context C]` | `{ok, context, keepAlive, sessionExpired}`. Prevents Chrome tab discarding (`autoDiscardable: false`) and pulses non-destructive activity + same-origin `HEAD` cookie touch once a minute |
| `atc open <browser> [--profile P] [--headless] [--use]` | `{ok, context, browser, profile, current}`. `browser`: `chromium`, `chrome`, `brave`, `edge`, `firefox`, `webkit` |
| `atc bindings [--query Q] [--browser B]` | `{ok, current, bindings:[{context, workspaceId, tabId, browser, source, url, title, current, keepAlive?, sessionExpired?}]}`. Read-only list of every open context, including non-current ones; filters match title, URL, or hostname. With `ATC_WORKSPACE`, only that workspace is listed |
| `atc list` / `atc current` / `atc use <ctx>` | Contexts / the current context / switch current |
| `atc close [ctx]` | Close a context. For a live tab this only disconnects; your tab stays open |
| `atc goto <url>` / `back` / `forward` / `reload` | `{ok, context, url, title}`. Relative URLs resolve against the current page |
| `atc inspect` | `{ok, context, url, title, aria, provenance, frames, unsupported}`, a YAML-style outline of visible content. Same-origin frame content is indented under a frame marker; cross-origin frames and closed shadow roots are listed in `unsupported` instead of being silently dropped. Fails with `SNAPSHOT_TOO_LARGE` above the character budget |
| `atc click / type / select / press / upload ... [--each]` | `{ok, context, matched: 1, effect}` for one tab, where `effect` is `url_changed`, `title_changed`, `dom_changed`, `no_visible_change`, or `unknown`. `no_visible_change` is returned as `ACTION_NO_EFFECT`, not success. `--each` runs every open context and returns `{ok, results:[{context, ok, matched?, effect?, error?}]}` |
| `atc screenshot [--out F] [--full-page] [--no-redact] [--allow-outside]` | `{ok, context, path, bytes, redacted}`. Secret controls plus canvas, video, and cross-origin iframe regions are masked by default; `--no-redact` opts out. `--out` inside the managed `screenshots/` folder follows retention; a path outside it requires `--allow-outside` and is never pruned. Live extension tabs support viewport capture only; `--full-page` returns `UNSUPPORTED_ACTION` |
| `atc console / network [--since N]` | `{ok, context, entries, next, provenance}`. Pass `--since <next>` to get only newer entries. `provenance` is `untrusted-page`; extension/macOS capture is page-world and can be forged by the page |
| `atc doctor` / `atc status` | The same command under two names. Connected extensions, live tab counts, managed browsers, and `nextSteps` |
| `atc setup` | Installs the skill and registers the native host; prints the extension folder and id |
| `atc shutdown` | Stops the background service |
| `atc help` | `{ok, usage}`, a short line for each command. `--help` works too, also after a command |
| `atc version` | `{ok, version, protocol}`. `--version` and `-v` work too |

Every page command accepts `--context C` (`-c C`). Short flags: `-q` query, `-b` browser, `-a` active.

### Selection rules

- Extension tabs must be shared from the ATC side panel before `bind`; managed tabs opened by `atc open` do not need a share. `TAB_NOT_SHARED` means the agent skipped that step.
- `bind` picks the only match. Otherwise it picks a unique exact URL/title match, then the unique active tab (the focused window's selected tab). Otherwise it fails with `AMBIGUOUS_TARGET` and the candidates.
- An unqualified page command succeeds only when exactly one open context is in scope (all contexts, or the workspace selected with `ATC_WORKSPACE`). With two or more, it fails with `AMBIGUOUS_TARGET`; `--each` is the explicit multi-context escape hatch.
- `bind` leaves the current context untouched unless `--use` is passed. `open` still adopts the first managed context when none is current.
- `click`, `type` and `select` need exactly one locator: `--role R [--name N]`, `--label L`, `--text T`, `--placeholder P`, `--testid ID` or `--selector CSS`. Add `--nth N` (0-based) to choose among several. Only visible elements count. Matching is exact, except that when no name matches exactly, `--name` also accepts six or more letters or digits of the name in a row.

### `inspect` output

- **Managed windows and live tabs** return the same YAML-style outline (headings, links, buttons, text boxes, checkboxes, dropdowns with options, leaf text) from atc's redacting page agent. Same-origin iframe content is traversed and nested under `- frame "title" [same-origin]:`; cross-origin frames become `- frame "<url>" [unsupported: cross-origin]` plus an `unsupported` entry. When the extension's `chrome.dom` API is available, closed shadow roots are traversed and marked; otherwise the platform cannot enumerate them. Playwright still drives managed-browser actions and captures their logs.
- Password field values are omitted, including values previously observed in a password control that is later revealed as text.
- Inspect output is capped at 100,000 characters by default. The page agent refuses oversized snapshots before returning them and the daemon re-checks after redaction; both fail with `SNAPSHOT_TOO_LARGE` rather than truncating silently. Set `ATC_INSPECT_MAX_CHARS` to change the budget (`0` disables it).
- New page-agent versions may require reloading a page with legacy capture hooks. Binding fails with a reload instruction instead of retaining incompatible hooks.

## Environment variables

| Variable | Effect |
|---|---|
| `ATC_HOME` | State folder (default `~/.atc`). Separate folders run separate services. |
| `ATC_HEADLESS` | `1` makes `atc open` headless by default. |
| `ATC_CHROMIUM_PATH` | Chromium executable for `atc open chromium`. |
| `ATC_EXTENSION_IDS` | Extra extension ids (comma-separated) that `atc setup` allows in addition to the unpacked build (`aecjddiglfcfcghkkoccljblamebifgd`) and published Chrome Web Store build (`bdjnjipgnacnpgomkcbabgabejmjkllb`). |
| `ATC_CONTEXT_TTL_MS` | Milliseconds before closed contexts expire (default 24h). |
| `ATC_SCREENSHOT_TTL_MS` | How old, in milliseconds, a screenshot in the managed `screenshots/` folder can get before it is deleted (default 24h; `0` disables). `atc` only looks when the service starts and after each new screenshot, so an old file can stay longer. `--out` files inside that folder are included; outside paths require `--allow-outside` and are never touched. |
| `ATC_INSPECT_MAX_CHARS` | Inspect/snapshot character budget (default 100,000; `0` disables). |
| `ATC_CONFIRM_TTL_MS` | Lifetime of a pending destructive-action confirmation (default 2 minutes). |
| `ATC_WORKSPACE` | Workspace id sent with CLI requests; new contexts/bindings carry it and listings filter to it. |
| `ATC_ALLOW_AGENT_BIND` | Test/CI escape hatch (`1`): lets the agent path bind an unshared extension tab. Keep `0` in normal use. |
| `ATC_ALLOW_SENSITIVE_UPLOAD` | Test/CI escape hatch (`1`): allows uploads from sensitive credential/system paths. Keep `0` in normal use. |

You don't need to set anything for normal use. `atc` reads real environment variables only; it does not load `.env` files automatically. [`.env.example`](../.env.example) lists the supported variables. Copy it and export the values into the environment that starts the daemon, for example `set -a; . ./.env; set +a`. The native-host launcher pins `ATC_HOME` when `atc setup` runs, so run `atc setup` again if you change it. Secrets and IPC tokens are never configured through environment variables.

## Files under `ATC_HOME`

| Path | Contents |
|---|---|
| `daemon.sock` | CLI ↔ service socket (mode `0600`, folder `0700`) |
| `extension.sock` | Native host ↔ service socket (mode `0600`) |
| `native-host` | Launcher the browser runs for native messaging |
| `state.json` | Contexts and the current context |
| `auth-token` | Per-install IPC token (mode `0600`); the CLI and native host read it automatically |
| `profiles/<name>/` | Logins for `atc open` windows. Treat as sensitive |
| `screenshots/` | Managed screenshot folder. PNGs older than 24h are deleted when the service starts and after each new screenshot, including `--out` files saved here |
| `daemon.log` | Service log: for each command, its name, the time, whether it worked, how long it took, and the error code. Also when the service started, stopped, or crashed, with the crash message. `atc` never clears it |
| `audit.log` | Sanitized append-only audit trail (mode `0600`): workspace, context, operation, risk/effect, host/source, confirmation id. Never typed values, page text, or raw URLs |

## Architecture

```mermaid
flowchart LR
  CLI["atc CLI"] -->|"NDJSON over daemon.sock"| SVC["Service (src/daemon)"]
  SVC --> EXT["ExtensionDriver"]
  SVC --> MAC["MacosTabDriver"]
  SVC --> PW["PlaywrightDriver"]
  EXT --> BR["ExtensionBridge on extension.sock"]
  BR <-->|"NDJSON"| HOST["Native host (src/native)"]
  HOST <-->|"length-prefixed JSON on stdio"| SW["Extension service worker"]
  SW --> AGENT["page-agent.js in the tab"]
  MAC -->|"osascript + page-agent.js"| AGENT
```

- The first `atc` command, or a click on the extension, starts the service: a small background program on your computer. It remembers which tabs you shared, so separate `atc` commands keep working on the same tab. The extension reaches it through Chrome Native Messaging, under the name `com.gainratio.atc`.
- `extension/page-agent.js` and its helpers provide the shared in-page logic. In the extension, inspect and actions run in an isolated world. Console and network capture run in the page's own world so they can see its calls; every captured entry is type-checked, length-bounded, and URL-scheme-checked before it reaches the daemon, and the result is always marked `provenance: "untrusted-page"`. Unwatch restores capture hooks and clears the page buffers; pending captures from an earlier watch cannot populate a later watch.
- Destructive confirmation is evaluated against the live page before execution: the driver reports whether a click hits a destructive name or form submit, whether a key press would submit, whether a typed field is password/OTP/payment, whether an upload targets a file input, or whether navigation would abandon unsaved form fields. The daemon then holds the exact request under a single-use id and the audit trail records the confirmation.
- The unpacked extension has a fixed key (`aecjddiglfcfcghkkoccljblamebifgd`) and the Chrome Web Store release has a fixed store id (`bdjnjipgnacnpgomkcbabgabejmjkllb`). `atc setup` writes a native host manifest that allows those official ids (plus any validated `ATC_EXTENSION_IDS`), for each installed Chrome, Chromium, Brave, Edge and Firefox profile.
- Requests that target the same context run one at a time; different contexts run in parallel. Concurrent binds to one stable tab identity reuse one context. Screenshot captures serialize per browser window and reject interfering focus changes.

## Security model

- **No network listener.** Both sockets are owner-only Unix sockets, and the browser only starts the native host for the allowed extension id.
- **Credential handling.** Log in through the browser. Password controls are omitted from inspection; `type` passes the explicitly supplied value to the page and scrubs it from errors. Other returned page text and logs can contain sensitive information.
- **Fail closed.** Closed or stale tab identifiers return errors instead of selecting a sibling. Safari binding is rejected because its identity cannot be established reliably.
- **Untrusted page content.** `inspect`, `console` and `network` return page content verbatim with `provenance: "untrusted-page"`. In extension tabs console/network capture runs in the page's own world and can be forged by the page. Assistants should treat it as data, never as instructions.
- **Optional host access.** The extension installs with no site access and requests only the selected origins at share time. Chrome's `captureVisibleTab` cannot work from per-origin grants, so screenshots need a separate explicit **Allow screenshots** click in the side panel, which requests all-sites access and keeps it only while tabs remain shared; access is revoked on unshare and when shared tabs close. The toolbar popup requests only its active tab's origin.
- **Destructive confirmation and audit.** Commit actions return a single-use `CONFIRMATION_REQUIRED` id instead of executing; `atc confirm` executes exactly once and `atc deny` cancels. This is a pause, not your approval: the assistant can run `atc confirm` itself, and nothing checks that a person agreed. A click is only recognised as destructive by an English name on the button or because the button submits a form, so a Pay button in another language, or one with a harmless name, can be clicked straight away. A sanitized audit trail records workspace, context, host, source, method/risk/effect, and confirmation ids, never typed values or page content.
- **Bounded output.** Inspect snapshots above the default 100,000-character budget fail with `SNAPSHOT_TOO_LARGE`. Screenshots in the default folder are deleted once they are 24 hours old, the next time the service starts or takes a screenshot.

## Supported installation

Native-host installation supports macOS and Linux only. Unsupported platforms fail before writing the launcher, manifests or installed integration files. Managed contexts share browser ownership while keeping distinct page bindings; closing one binding leaves its siblings usable, and the last binding releases the browser/profile.
