# Chrome Web Store listing: Agentic Tab Context

> Last updated: 2027-01-01

> [!IMPORTANT]
> **Release status (verified 2027-01-01)**
> - **Chrome Web Store:** `0.5.1` is **live** (listing updated 2026-11-20).
> - **npm:** `0.5.1` was published on 2026-11-20, **after** git tag `v0.5.1`.
> - **Tag drift:** `v0.5.1` predates #40, and #43 (popup pin requestDaemon) is in neither
>   published 0.5.1 artifact.
> - **Prepared, not submitted:** this checkout prepares `0.6.0` with #40, #43, the
>   2026-12 security remediation, and the question before risky clicks. No `0.6.0` git tag,
>   npm publish, or Chrome Web Store submission has been made.
>
> **Submission archive**: `store/agentic-tab-context-0.6.0.zip` (rebuilt deterministically via `npm run pack:store` with the unpacked-dev `key` stripped).
> The 1280×800 screenshot is in `store/screenshot-1.png`. The published Chrome Web Store ID
> (`bdjnjipgnacnpgomkcbabgabejmjkllb`) is included in `atc setup`'s default native-host allowlist
> alongside the unpacked development build (`aecjddiglfcfcghkkoccljblamebifgd`). Use
> `ATC_EXTENSION_IDS=<id>` only if you also run a custom or forked extension ID.

## Store listing

**Extension name**
Agentic Tab Context

**Short description**
A tool that lets your coding assistant use the browser tab you already have open, still logged in as you. For Claude Code and Codex.

**Detailed description**
Lets your coding assistant (Claude Code or Codex) work in the browser tab you already have open, still logged in as you, on the page you're looking at, without opening new windows.

What it does
- Share one or more open tabs from the toolbar popup or the Shared Tabs side panel
- Asks you again before you share a sensitive site (such as banking, email, or a cloud console), and lets you stop sharing at any time without closing the tab
- Lets your assistant read the page, click buttons, fill in forms, and choose options in shared tabs
- Asks you before your assistant does something risky, such as clicking Pay or Delete, sending a form, or uploading a file. Only you can answer, in the browser, and no answer means no. This is a safety net, not a guarantee, so keep an eye on what your assistant does
- Hides passwords and one-time codes from your assistant, also while "Show password" is on
- Takes pictures of the visible part of a shared tab (password, one-time-code, and card fields are covered by default) and reports its console errors and failed requests
- Optional "Keep this tab signed in" switch for each shared tab: the site doesn't log you out for being idle, Chrome doesn't put the tab to sleep, and forms are not reloaded

How to use it
1. Install the free `atc` command-line tool (`github.com/gainratio/agentic-tab-context`) and run `atc setup`
2. Open the page you want help with and click the toolbar icon (or open the Shared Tabs side panel) to share that tab
3. Ask your assistant to "look at my browser"

Privacy
Your assistant can see the title and address of every open tab. It can read or use a page only after you share that tab. The extension communicates directly with the `atc` program running on your own computer. It makes one kind of web request: while "Keep this tab signed in" is on, it asks the website in that tab for the same address once a minute. Your assistant's use of returned page content follows that assistant's settings and terms. Normal website requests still occur.

**Category**
Developer Tools

**Single purpose**
Connects a developer's explicitly shared browser tabs to their local coding assistant so it can read and operate those tabs.

**Primary language**
English

## Graphics and assets

| Asset | Dimensions | Status | File |
|---|---|---|---|
| Package ZIP | Manifest V3 (`0.6.0`, no `key`) | Prepared, not submitted | `store/agentic-tab-context-0.6.0.zip` |
| Store icon | 128×128 PNG | ✅ Ready | `extension/icons/icon-128.png` |
| Screenshot 1 | 1280×800 | ✅ Ready | `store/screenshot-1.png` |

## Permissions justification

| Permission | Type | Justification |
|---|---|---|
| `tabs` | permissions | Reads the title and address of open tabs, so the user can choose which tab to share in the popup or side panel, and so the local `atc` program can list the open tabs for the user's assistant. |
| `scripting` | permissions | Reads the visible content of explicitly shared tabs and performs the clicks and form entries the user's assistant requests in those tabs. |
| `nativeMessaging` | permissions | The only channel to the local `atc` program on the same computer. It does not use the network. |
| `storage` | permissions | Keeps a random per-profile identifier locally and the list of shared tabs for the current browser session. Shared tabs do not persist across browser restarts. |
| `alarms` | permissions | Retries the connection to the local `atc` program every 30 seconds if it isn't running yet, and drives the optional 1-minute session keep-alive pulse on tabs where the user enables Keep alive. |
| `sidePanel` | permissions | Hosts the Shared Tabs side panel where the user searches, shares, switches, and unshares tabs. |
| `<all_urls>` | optional_host_permissions | The extension installs with **no** site access. When the user shares a tab, the browser asks for optional host access; ATC only inspects or acts on tabs the user explicitly shares and revokes the grant when sharing ends. Chrome's `captureVisibleTab` requires `<all_urls>` (or `activeTab`) for viewport screenshots, so the optional grant is broader than a single origin; ATC only supports sharing http(s) tabs. |

## Privacy and data use

**Does the extension collect user data?** It handles web history (tab titles and addresses) and website content on user-shared tabs solely to pass them to the `atc` program on the user's own computer. Nothing is transmitted off the device by the extension.

- [x] Data is not sold to third parties
- [x] Data is not used for purposes unrelated to the extension's single purpose
- [x] Data is not used for creditworthiness or lending

**Privacy policy URL**
https://github.com/gainratio/agentic-tab-context/blob/main/PRIVACY.md

## Developer info

**Publisher**: GainRatio
**Homepage**: https://github.com/gainratio/agentic-tab-context
**Support**: https://github.com/gainratio/agentic-tab-context/issues

## Version history

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.6.0 | — | Prepared: a question before risky clicks that only a person can answer in the browser, the share list kept in the extension, a second click for sensitive sites in the popup too, clicks that stay in the row the assistant names, uploads up to 8 MiB, passwords hidden while "Show password" is on, optional host access requested at share and revoked on unshare/close, screenshots masked by default with `--no-redact` opt-out and a 24h retention TTL, inspect budget (`SNAPSHOT_TOO_LARGE`), page-world capture marked untrusted, real-extension consent and manifest-parity tests, chrome web store/npm release status corrected | **Prepared, not submitted** |
| 0.5.1 | 2026-11-20 | Native-host daemon auto-start, direct popup "Keep this tab signed in" switch with 1-minute keep-alive pulse and GET fallback, and coding-assistant CLI ergonomics (`--version`, `status`, sole-tab auto-targeting) | **Live on Chrome Web Store and npm (published 2026-11-20)** |
| 0.5.0 | 2026-11-10 | Multi-tab side panel, explicit tab-sharing consent, sensitive-tab gate, password-masked screenshots, protocol handshake, URL/log redaction | Superseded |
| 0.4.1 | 2026-10-26 | Removes `eval` from the extension so the store build contains no remote-code execution; `press`, `upload`, and `--within` remain | Superseded |
| 0.4.0 | 2026-10-25 | `press`, `upload`, `eval`, and `--within` scoped locators; normalized accessible-name fallback; page agent v3 | Superseded |
| 0.3.0 | 2026-10-22 | Native messaging replaces the localhost port; isolated-world page access; screenshots restore the user's tab | Superseded |
