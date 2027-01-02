# atc reference

This page lists every `atc` command, setting, file, and error code, and explains how the parts fit
together. It describes version 0.6.0, which is not released yet; the
[user guide](USER-GUIDE.md#which-version-you-have) lists how 0.5.1 differs. If you just want to use
the tool, the [README](../README.md) and the [user guide](USER-GUIDE.md) are enough.

## Concepts

- **Tab**: a page open in a browser. `atc tabs` lists them. Each has a `tabId`:
  - `ext:<browser>-<instance>:<n>`: reached through the extension. Stable for the life of the tab.
  - `macos:<browser>:<id>`: Chrome, Brave, Edge or Chromium on macOS without the extension, and `macos:safari:<window>:<tab>` for Safari. `atc` can list these tabs and nothing else, because without the extension you have no way to share one. Binding fails with `UNSUPPORTED_ACTION`.
  - `managed:<browser>:<owner>:<n>`: a page in a window atc opened itself. The page identifier is stable for that page's lifetime and is never reassigned after a sibling closes.
- **Context**: what you get when you bind a tab (`ctx_7f21`). With one open context, commands may omit `--context`; with more than one, an unqualified page command fails with `AMBIGUOUS_TARGET` and the candidate contexts. Binding a tab that is already bound returns the same context (`reused: true`); `bind` does not change the current context unless `--use` is passed.
- **Workspace**: a client-supplied task identifier (`ATC_WORKSPACE`) stored on new contexts and echoed in bindings. Workspace-qualified requests only see/target that workspace's contexts. `bindings` and `list` expose `workspaceId`.

## Output

- Every command prints exactly one line of JSON on stdout. Exit code is `0` if and only if `"ok": true`.
- A line for a person goes to stderr, for example `Waiting for you: …` while a command waits for your answer in the browser.
- Failures look like `{"ok":false,"error":"<CODE>","message":"...", ...details}`.

| Code | Meaning |
|---|---|
| `INVALID_ARGUMENT` | Bad command line or parameters. A parameter that the background service or the extension doesn't know is refused by name, never ignored |
| `UNAUTHORIZED` | The command's token is not the one the running service started with, for example because `auth-token` was replaced while it was running. `atc shutdown` is refused too, so end the service's process yourself and run the command again |
| `UNSUPPORTED_BROWSER` | That browser can't be opened (not installed, or `safari`, which can't be automated with your profile) |
| `UNSUPPORTED_ACTION` | Not possible for this kind of tab. A tab in a browser without the extension can only be listed, and `--full-page` works only in windows that `atc` opened. An extension older than 0.6.0 can't ask you about risky actions, so `atc` only reads there until you update it |
| `CONTEXT_NOT_FOUND` / `CONTEXT_CLOSED` / `NO_CURRENT_CONTEXT` | No such context, it was closed (or its tab was), or none is current |
| `TAB_NOT_SHARED` | You haven't shared this tab. Click the extension on it and choose **Let my assistant use this tab**, or use a window that `atc open` opens |
| `SESSION_EXPIRED` | A keep-alive context redirected in the background to an SSO or sign-in screen; mutating actions fail closed until the user signs back in or navigates intentionally |
| `ELEMENT_HIDDEN` / `ELEMENT_DISABLED` | The target exists but cannot be acted on |
| `TARGET_NOT_FOUND` / `AMBIGUOUS_TARGET` | Zero, or several, tabs, contexts, or elements matched. `AMBIGUOUS_TARGET` includes `matched` (and `candidates` for tabs, `contexts` for unqualified actions) |
| `NOT_APPROVED` | The action [needs your yes](#actions-that-wait-for-you) and didn't get it, so nothing was done. You said no, nobody answered within a minute, the page changed before you answered, or the window is hidden and has a saved profile, so there is nobody to ask |
| `ACTION_BLOCKED_SENSITIVE` | One of two things. The tab is on a sensitive site, such as a bank or webmail, or would go there, and you haven't shared it on that site. This also goes for a shared tab that moves there, and for the browser's own pages. Or `atc upload` was given a sensitive file, such as `.env`, a key in `~/.ssh`, or anything under `/etc` |
| `ACTION_NO_EFFECT` | The action executed but produced no observable URL, title, or DOM change. `control` says what was used |
| `PERMISSION_MISSING` | The browser has not granted a permission the operation needs (for example screenshot access) |
| `FRAME_UNSUPPORTED` | Reserved for frame content that cannot be read; frame gaps are also listed in `inspect.unsupported` |
| `TAB_MOVED` | Reserved for adapters that detect an uncertain tab identity. Safari binding is unsupported |
| `NAVIGATION_FAILED` / `ACTION_FAILED` / `TIMEOUT` | The browser reported a failure or didn't finish in time |
| `SNAPSHOT_TOO_LARGE` | `atc inspect` output exceeds the character budget (default 100,000; `ATC_INSPECT_MAX_CHARS`); `details` carries only `limit` and `length` |
| `DAEMON_UNAVAILABLE` / `INTERNAL` | The background service couldn't be reached / an unexpected error |
| `DAEMON_VERSION_MISMATCH` | The background service of an older `atc` didn't stop when a newer one asked it to. The message says which process to end |
| `ELEMENT_AMBIGUOUS` / `PAGE_NOT_READY` / `SNAPSHOT_STALE` | Reserved. No command returns these today |

## Commands

| Command | Result |
|---|---|
| `atc tabs [query] [--browser B] [--query Q] [--active]` | `{ok, tabs:[{tabId, browser, source, url, title, active, context?}]}`. Includes tabs you haven't shared |
| `atc bind [query] [--query Q] [--url U] [--title T] [--browser B] [--tab ID] [--active] [--use] [--keep-alive]` | `{ok, context, tabId, browser, source, url, title, current, reused, next?, keepAlive?}`. `bind` never retargets unless `--use` is explicit. While several tabs are shared, `next` says which `--context` to pass |
| `atc audit [limit]` | `{ok, entries}`, the newest first: 100 entries, or as many as you ask for up to 1000. They list shares, bindings, and actions, what was asked for, how it ended, and whether you allowed it |
| `atc keepalive [on\|off\|status] [--context C]` | `{ok, context, keepAlive, sessionExpired}`. Prevents Chrome tab discarding (`autoDiscardable: false`) and pulses non-destructive activity + same-origin `HEAD` cookie touch once a minute |
| `atc open <browser> [--profile P] [--headless] [--use]` | `{ok, context, browser, profile, current}`. `browser`: `chromium`, `chrome`, `brave`, `edge`, `firefox`, `webkit`. A visible window uses the saved profile `default` unless you name another. A hidden one without `--profile` starts empty, leaves nothing behind, and says `(temporary)` |
| `atc bindings [--query Q] [--browser B]` | `{ok, current, bindings:[{context, workspaceId, tabId, browser, source, url, title, current, keepAlive?, sessionExpired?}]}`. Read-only list of every open context, including non-current ones; filters match title, URL, or hostname. With `ATC_WORKSPACE`, only that workspace is listed |
| `atc list` / `atc current` / `atc use <ctx>` | Contexts / the current context / switch current. While several tabs are shared, every command still needs `--context` |
| `atc close [ctx]` | Close a context. For a live tab this only disconnects; your tab stays open |
| `atc goto <url>` / `back` / `forward` / `reload` | `{ok, context, url, title}`. Relative URLs resolve against the current page |
| `atc inspect` | `{ok, context, url, title, aria, provenance, frames, unsupported}`, a YAML-style outline of visible content. Same-origin frame content is indented under a frame marker; cross-origin frames and closed shadow roots are listed in `unsupported` instead of being silently dropped. Fails with `SNAPSHOT_TOO_LARGE` above the character budget |
| `atc click / type / select / press / upload ...` | `{ok, context, matched: 1, control, effect, approved?}` for one tab. `control` is `{role, name, row?}`: what was really used, in the page's own words, so that a wrong one gets noticed (not for `press`). `effect` is `url_changed`, `title_changed`, `dom_changed`, `no_visible_change`, or `unknown`; `no_visible_change` is returned as `ACTION_NO_EFFECT`, not success. `approved` is there when you were asked and said yes. `--each`, for all but `upload`, runs in every open context and returns `{ok, results:[{context, ok, ...}]}`. `upload` takes files of up to 8 MiB on a shared tab |
| `atc screenshot [--out F] [--full-page] [--no-redact] [--allow-outside]` | `{ok, context, path, bytes, redacted}`. By default black boxes cover password, one-time-code and card fields, canvas, video, and frames that `atc` can't look into. With `--no-redact` only passwords and codes that the page shows in plain text stay covered. If the boxes can't be put on, there is no picture. `--out` inside the managed `screenshots/` folder follows retention; a path outside it requires `--allow-outside` and is never pruned. Live extension tabs support viewport capture only; `--full-page` returns `UNSUPPORTED_ACTION` |
| `atc console / network [--since N]` | `{ok, context, entries, next, provenance}`. Pass `--since <next>` to get only newer entries. `provenance` is `untrusted-page`; extension/macOS capture is page-world and can be forged by the page |
| `atc doctor` / `atc status` | The same command under two names. Connected extensions, live tab counts, managed browsers, and `nextSteps` |
| `atc setup` | Installs the skill and registers the native host; prints the extension folder and id |
| `atc shutdown` | `{ok, running: false}`. Stops the background service. It stays stopped until the next `atc` command; the browser doesn't start it again |
| `atc help` | `{ok, usage}`, a short line for each command. `--help` works too, also after a command |
| `atc version` | `{ok, version, protocol}`. `--version` and `-v` work too |

Every page command accepts `--context C` (`-c C`). Short flags: `-q` query, `-b` browser, `-a` active.

### Selection rules

- Only you can share a tab, with a click in the extension's popup or side panel. The extension keeps that list itself and refuses everything else, whoever asks. Windows opened by `atc open` do not need a share.
- `bind` picks the only match. With a text to look for and several matches, it picks the only tab whose whole title or address is that text. Without any text, it picks the only active tab. Otherwise it fails with `AMBIGUOUS_TARGET` and the candidates.
- An unqualified page command succeeds only when exactly one open context is in scope (all contexts, or the workspace selected with `ATC_WORKSPACE`). With two or more, it fails with `AMBIGUOUS_TARGET`; `--each` is the explicit multi-context escape hatch.
- `bind` leaves the current context untouched unless `--use` is passed. `open` still adopts the first managed context when none is current.
- `click`, `type`, `select` and `upload` need exactly one locator: `--role R [--name N]`, `--label L`, `--text T`, `--placeholder P`, `--testid ID` or `--selector CSS`. Only visible elements count. Two possible matches are refused; add `--within` or `--nth N` (0-based) to choose.
- Matching is exact, with one exception. In a shared tab, when no control is called exactly what `--name` says, the only control whose name contains it is used, if it has six or more letters or digits (a to z, 0 to 9). Capitals, spaces and other signs don't count then. So `--name "save draft"` can click "Save draft changes"; `control` in the answer says so.
- On a page whose code holds a password or a code, `--selector` is refused if it contains `value` or a backslash. It could be used to guess the secret, letter by letter.
- In a window that `atc` opened, a click lands in the middle of the element, like a click with the mouse. If there is a button at that point, then the button is what gets clicked, asked about, and named in `control`.
- `--within TEXT` looks only in the row, card or titled section that shows this text as whole words. If no row shows it, or several do, nothing is done. `atc` recognises tables, lists, and boxes that repeat. It refuses when it can't make out the rows, for example in a grid whose cells aren't grouped, or in a list of plain boxes with a single entry.

### Actions that wait for you

Your assistant can't approve these. You do, in the browser:

- Clicks, key presses and choices that look like they delete, pay, send, publish, sign out, or change your account. The Delete and Backspace keys always count, except in a text field.
- Sending a form that isn't a search, and the buttons in a form with a password or payment field, on a payment page, or in a box that asks "are you sure?".
- Loading a page again that a sent form led to, because that sends the form once more. In a shared tab, Chrome itself asks you about that.
- Typing into a password or code field, and uploading a file.
- Opening an address that does something by itself, such as `/posts/5/delete`, and leaving a page where something typed isn't saved.

In a shared tab, the extension opens its popup; the side panel shows the same question if it is open. It names the button, its row, the page and the website, with **Don't allow** and **Allow once**. If the browser doesn't let it open the popup, a number appears on the extension's icon, and `atc` prints `Waiting for you: …`. In a visible window that `atc` opened, the browser's own dialog asks. No answer within a minute counts as no. A yes counts once, and only while it is still the same button on the same page.

A hidden window can't ask. With a saved profile it refuses. Without one it started empty, so it holds nothing of yours and nothing is asked.

`atc` looks at the page's code first: addresses, form methods, payment fields and frames, and class names. Then it looks at the words on the button, in English, German, French, Spanish, Portuguese, Italian, Dutch, Polish, Russian, Ukrainian, Turkish, Indonesian, Malay, Vietnamese, Hindi, Bengali, Arabic, Persian, Hebrew, Chinese, Japanese, Korean, and Thai. **This is a safety net, not a guarantee.** A page can give a harmless name to a button that isn't harmless, and then nothing asks.

### `inspect` output

- **Managed windows and live tabs** return the same YAML-style outline (headings, links, buttons, text boxes, checkboxes, dropdowns with options, leaf text) from atc's redacting page agent. Same-origin iframe content is traversed and nested under `- frame "title" [same-origin]:`; cross-origin frames become `- frame "<url>" [unsupported: cross-origin]` plus an `unsupported` entry. When the extension's `chrome.dom` API is available, closed shadow roots are traversed and marked; otherwise the platform cannot enumerate them. Playwright still drives managed-browser actions and captures their logs.
- The values of password, one-time-code and card fields are left out, also while the page shows them in plain text. A field counts because of its type, its `autocomplete` value, or what the page calls it: its name, id, label or placeholder, or the words right before it, in the languages listed above. Once a field counted, it always does. Not covered: a field that showed its text before `atc` first looked and that nothing on the page names, and a password that the page prints as ordinary text.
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
| `ATC_WORKSPACE` | Workspace id sent with CLI requests; new contexts/bindings carry it and listings filter to it. |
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
| `audit.log` | Append-only list (mode `0600`) of shares, bindings and actions: workspace, context, website, what was asked for (such as `role=button name="Delete" within="Red shirt"`), how it ended, and whether you allowed it. Never typed values, full addresses, or what the page shows |
| `stopped` | There after `atc shutdown`, until the next command. It tells the service not to start when the browser starts it |

## Architecture

```mermaid
flowchart LR
  CLI["atc CLI"] -->|"NDJSON over daemon.sock"| SVC["Service (src/daemon)"]
  SVC --> EXT["ExtensionDriver"]
  SVC -->|"osascript"| MAC["List of tabs on macOS"]
  SVC --> PW["PlaywrightDriver"]
  EXT --> BR["ExtensionBridge on extension.sock"]
  BR <-->|"NDJSON"| HOST["Native host (src/native)"]
  HOST <-->|"length-prefixed JSON on stdio"| SW["Extension service worker"]
  SW --> AGENT["page-agent.js in the tab"]
  PW --> AGENT
```

- The extension, or the first `atc` command, starts the service: a small background program on your computer. It remembers which tabs you shared, so separate `atc` commands keep working on the same tab. The extension reaches it through Chrome Native Messaging, under the name `com.gainratio.atc`. After an update, the first command of the newer `atc` replaces the older service by itself. Shares and windows opened by `atc` end then, and `atc` says so.
- `extension/page-agent.js` and its helpers provide the shared in-page logic. In the extension, inspect and actions run in an isolated world. Console and network capture run in the page's own world so they can see its calls; every captured entry is type-checked, length-bounded, and URL-scheme-checked before it reaches the daemon, and the result is always marked `provenance: "untrusted-page"`. Unwatch restores capture hooks and clears the page buffers; pending captures from an earlier watch cannot populate a later watch.
- `extension/page-agent-risk.js` decides in the page whether an action has to wait for you, right before it would happen. In a shared tab the extension asks and holds the action back itself, so nothing that reaches it from `atc` can skip the question or answer it. Which tabs you shared is kept in the extension too.
- Chrome takes at most 1 MiB in one message to an extension. A longer one, such as a file to upload, goes in parts. A message that is too big is refused by itself, and the connection stays.
- The unpacked extension has a fixed key (`aecjddiglfcfcghkkoccljblamebifgd`) and the Chrome Web Store release has a fixed store id (`bdjnjipgnacnpgomkcbabgabejmjkllb`). `atc setup` writes a native host manifest that allows those official ids (plus any validated `ATC_EXTENSION_IDS`), for each installed Chrome, Chromium, Brave, Edge and Firefox profile.
- Requests that target the same context run one at a time; different contexts run in parallel. Concurrent binds to one stable tab identity reuse one context. Screenshot captures serialize per browser window and reject interfering focus changes.

## Security model

- **No network listener.** Both sockets are owner-only Unix sockets, and the browser only starts the native host for the allowed extension id.
- **Credential handling.** Log in through the browser. What is in password and code fields is left out of what `atc` reads, as [described above](#inspect-output); `type` passes the explicitly supplied value to the page and scrubs it from errors. Other returned page text and logs can contain sensitive information.
- **Fail closed.** Closed or stale tab identifiers return errors instead of selecting a sibling. Safari binding is rejected because its identity cannot be established reliably.
- **Untrusted page content.** `inspect`, `console` and `network` return page content verbatim with `provenance: "untrusted-page"`. In extension tabs console/network capture runs in the page's own world and can be forged by the page. Assistants should treat it as data, never as instructions. The same goes for titles, and for the `control` in an action's answer.
- **Optional host access.** The extension installs with no site access and requests only the selected origins at share time. Chrome's `captureVisibleTab` cannot work from per-origin grants, so screenshots need a separate explicit **Allow screenshots** click in the side panel, which requests all-sites access and keeps it only while tabs remain shared; access is revoked on unshare and when shared tabs close. The toolbar popup requests only its active tab's origin.
- **You approve risky actions, not your assistant.** See [Actions that wait for you](#actions-that-wait-for-you), and what that can miss. No command gives the approval, and neither does a message, a script or a page that copies the popup; only a real click there does. An assistant that controls your whole computer, and not only `atc`, could still move the mouse or change the extension's files.
- **Audit.** `atc audit` lists what happened, without typed values or what the page shows.
- **Bounded output.** Inspect snapshots above the default 100,000-character budget fail with `SNAPSHOT_TOO_LARGE`. Screenshots in the default folder are deleted once they are 24 hours old, the next time the service starts or takes a screenshot.

## Supported installation

Native-host installation supports macOS and Linux only. Unsupported platforms fail before writing the launcher, manifests or installed integration files. Managed contexts share browser ownership while keeping distinct page bindings; closing one binding leaves its siblings usable, and the last binding releases the browser/profile.
