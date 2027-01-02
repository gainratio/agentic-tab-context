# Changelog

All notable changes to Agentic Tab Context (`atc`) are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

This section is prepared as `0.6.0`; it has not been tagged, published to npm, or submitted to the Chrome Web Store. The live store and npm version is `0.5.1`.

### Removed

These stop working when you update:

- **Reading and clicking on a Mac without the browser extension.** `atc` now only lists those tabs and says how to add the extension. Without it you have no way to share a tab first, so your assistant could open any of them.
- **`ATC_ALLOW_AGENT_BIND`.** It let an assistant share a tab for itself. Only a person can do that now, in the popup or the side panel.
- **`atc confirm` and `atc deny`.** They were only in builds from source. The assistant could answer its own question with them.
- **Saved logins in a hidden window.** `atc open --headless` now starts empty. Add `--profile <name>` to use saved logins.
- **`atc bind "text"` when the text fits several tabs.** It used to take the one in front. Now it lists them and does nothing.
- **Selectors that aren't CSS.** In windows that `atc` opens, `--selector` also took `text=…` and XPath, which the help never said. Use `--text`, `--role` or CSS.

### Security

- **A person decides about risky clicks.** Before a delete, a payment, a submitted form, an upload, typing into a password or card field, or leaving unsaved input, a box in your browser names the button and the website. Only a real click there counts, and no answer within a minute means no. It goes by what the page's code says and by words in 23 languages. It is a safety net, not a guarantee.
- **The extension keeps the list of shared tabs itself** and checks every request against it. It used to do whatever `atc` sent.
- **The popup asks again before it shares a sensitive site**, such as a bank or your email, as the side panel already did. A shared tab locks again when it goes to one.
- **Passwords and one-time codes stay hidden while "Show password" is on**, if the page calls the field a password or a code. In screenshots they stay covered even with `--no-redact`.
- **A hidden password can't be guessed with a selector.** Many pages keep a typed password in their own code, where `--selector 'input[value^="a"]'` could spell it out letter by letter. On such a page, `atc` now refuses a selector that asks for a `value`.
- **A newer `atc` replaces an older one that is still running.** A security fix used to have no effect until you stopped the old one yourself. `atc shutdown` now stays shut until the next command.

### Added

- Every click, typed text, choice and upload says which control was used: its role, its name, and the row it is in.
- `atc audit [limit]` and a sanitized append-only `audit.log` for shared-tab, binding, and action events.
- Workspace ids (`ATC_WORKSPACE`) on contexts/bindings, workspace-scoped targeting and listings, and structured `inspect.frames` / `inspect.unsupported` metadata for same-origin frames and unsupported content.
- `ACTION_NO_EFFECT`: an action that changes no URL, title, or DOM/control value is no longer reported as success; effects now distinguish `dom_changed` from `no_visible_change`.
- `atc screenshot --allow-outside` for explicit `--out` paths outside the managed screenshots folder.
- Included the published Chrome Web Store extension ID (`bdjnjipgnacnpgomkcbabgabejmjkllb`) in `atc setup` and `atc doctor`'s default native-host allowlist so Chrome Web Store installs connect automatically without setting `ATC_EXTENSION_IDS` (#40).
- Added a reproducible latency/memory baseline (`scripts/perf-baseline.mjs`), a regression-guard test, and published numbers in `docs/ATC-PERFORMANCE.md`.
- Added a real-extension unshared-consent end-to-end test and MV2/MV3 manifest-parity coverage.
- Added `ATC_SCREENSHOT_TTL_MS` (default 24h) for screenshots in `${ATC_HOME}/screenshots`, with startup and per-capture pruning.
- Added `ATC_INSPECT_MAX_CHARS` (default 100,000) and the typed `SNAPSHOT_TOO_LARGE` error for oversized inspect snapshots.

### Changed

- An older half keeps working as far as it is safe. With the 0.5.1 extension, `atc` 0.6.0 only reads and asks for the extension's update. With `atc` 0.5.1, the new extension refuses what it would have to ask about.
- `atc screenshot` now masks password, one-time-code, and card controls **plus canvas, video, and cross-origin iframe regions** by default for extension and managed viewport captures; `--no-redact` explicitly opts out. `--out` inside the managed screenshots folder follows the 24h retention policy; paths outside it need `--allow-outside` and are never auto-pruned. The CLI and bundled skill docs were updated.
- Extension host access moved from install-time `host_permissions` to `optional_host_permissions`: the share click now requests only the selected origins, and access is revoked on unshare or when shared tabs close. Chrome's `captureVisibleTab` cannot work from per-origin grants, so screenshots require an explicit **Allow screenshots** side-panel click that requests `<all_urls>` only while tabs stay shared; the toolbar popup requests only its active tab's origin. `tabs` and `scripting` remain.
- Unqualified page commands now fail with `AMBIGUOUS_TARGET` when more than one context is in scope; `atc bind` no longer retargets without `--use`, and `open extension` no longer falls back to the first tab.
- Console and network responses now carry `provenance: "untrusted-page"` and every page-world entry is type-, length-, and URL-scheme-validated before it reaches the daemon; page-world capture remains documented as forgeable and is not security evidence.
- Tab lifecycle reconciliation now handles `onReplaced` by forgetting the removed tab and `onAttached`/`onDetached`/`onMoved` by refreshing identity and active state; a moved tab keeps its context.
- Release status is now truthful: Chrome Web Store `0.5.1` is live (2026-11-20), npm `0.5.1` was published after tag `v0.5.1`, and tag `v0.5.1` lacks #40 and #43.
- README source map now includes `src/transport`; the unsupported Cursor claim was removed; `.env.example` uses `auth-token` and `extension.sock` and documents that `atc` does not auto-load `.env` files.
- Updated the supported versions in `SECURITY.md` and corrected `.claude-plugin/plugin.json` to the current version.

### Fixed

- **`--within` works.** `atc click --role button --name Delete --within "Red shirt"` deleted the Blue shirt, because the background program dropped the row on the way to the page. Now it clicks only in the row, card or titled section that shows the text, and does nothing if there is none or more than one.
- **Nothing you send is dropped without a word.** A parameter that some part of the tool doesn't know is refused. `--each` with `--context` used to act in every tab and is refused now. `atc bind <text> --query <text>` used to ignore one of the two and is refused as well. `atc list`, `use` and `current` now follow `ATC_WORKSPACE`.
- **You can upload files of up to 8 MiB to a shared tab.** From about 750 KB on, an upload used to end all sharing. A message that is too big now fails alone.
- `atc type` refuses what doesn't take text. In a shared tab it used to rename buttons and change lists.
- The side panel said that only shared tabs are visible. It now says that your assistant can see the title and address of every open tab.
- Popup "Let my assistant use this tab" now routes its pin request through the auto-connecting daemon client with a bounded timeout (#43).
- Refreshed `playwright-core` and `@types/node` within their declared ranges.

## [0.5.1] - 2026-11-20

### Added
- Auto-started the local `atc` daemon directly from the browser native messaging host with dynamic auth-token reads so users no longer need to start `atc` in a terminal before clicking Share/Bind in Chrome (#38).
- Added a direct **"Keep this tab signed in"** switch in the toolbar popup, tightened the MV3 keep-alive alarm cadence to 1 minute, preserved keep-alive across daemon restarts and navigations, alternated pointer/mouse activity coordinates, and added a read-only `GET` fallback when same-origin session-touch endpoints return `405`/`501` (#38).
- Added `atc --version` / `-v` / `version` (zero daemon required) and `atc status` (alias for `doctor`), auto-targeted the sole open shared tab when `current` is null, and included live `bindings` inside multi-tab `NO_CURRENT_CONTEXT` errors (#38).

## [0.5.0] - 2026-11-11

### Added
- Multi-tab Chrome side panel workspace: search open tabs, share/unshare without closing tabs, switch active target, and gate sensitive sites (#19, #20, #22).
- `atc bindings` and `atc use <ctx>` commands backed by a shared daemon/extension context registry (#19).
- Explicit `--each` multi-tab action execution and daemon-extension protocol version handshake (#20, #21).
- Added bound-tab session keep-alive (`atc bind --keep-alive`, `atc keepalive [on|off|status]`, and the Side Panel **Keep alive** toggle + `Keep alive` / `Sign-in needed` badges) combining `autoDiscardable: false`, a 2-minute MV3 `chrome.alarms` synthetic activity pulse, same-origin `HEAD` sliding-cookie touch, and a fail-closed `SESSION_EXPIRED` guard on background SSO redirects.
- Added deterministic `npm run pack:store` packaging (`store/agentic-tab-context-0.5.0.zip`), CI drift verification (`test/unit/store-package.test.ts`), and refreshed `0.5.0` Chrome Web Store / Firefox Add-ons submission docs.
- Exposed daemon protocol version through `atc ping` and `atc doctor` (#30).
- Added `.env.example`, `CLAUDE.md`, `CHANGELOG.md`, `package.json` keywords, and the developer architecture/configuration section in `README.md`.

### Security
- Tightened socket authentication, file path rules, hiding of sensitive fields in screenshots, and the list of allowed extensions (#24, #28, #29, #31).
- Required explicit user tab sharing via the side panel or toolbar popup before an agent can bind an extension tab (`TAB_NOT_SHARED`, #28).
- Authenticated both local Unix IPC sockets (`daemon.sock` and `bridge.sock`) with a per-install token (#29).
- Redacted password and secret controls in extension viewport screenshots (#24).
- Enforced thin Dagger CI ingress and removed legacy shell workflows.

### Fixed
- Reported hidden and disabled action targets with typed actionable errors (#23).
- Verified tab identity preservation across create, move, replace, and close lifecycle events (#26, #27).

## [0.4.1] - 2026-10-26

### Changed
- Removed `eval` / dynamic code evaluation from the Manifest V3 browser extension for Chrome Web Store compliance (#18).
- Prepared the 0.4.x Chrome Web Store submission package and updated minor/patch npm dependencies (#10, #17).
