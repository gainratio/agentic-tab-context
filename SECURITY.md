# Security policy

Agentic Tab Context lets a local coding assistant read and operate a browser tab you
choose. That is powerful by design, so the security model is documented here as plainly
as the feature.

> **Which version this describes.** This page describes version 0.5.2, which is not released yet.
> The Chrome Web Store and npm still have 0.5.1, which has less protection. For example, it asks for
> access to all websites when you install it, and it does not wait for your approval before a click
> on something like Pay or Delete. [Which version you have](docs/USER-GUIDE.md#which-version-you-have)
> lists the differences.

## Reporting a vulnerability

Please **do not** open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting on this repository (Security → Report a vulnerability), or email
**harish.seshadri@gmail.com** if that is unavailable.

Include the version, the browser and assistant you used, and the smallest reproduction
you can. You can expect an acknowledgement within a few days.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.5.x | :white_check_mark: |
| < 0.5 | :x: |

## Security model

- **Local only.** The extension talks to the `atc` daemon over Chrome/Firefox native
  messaging, and the daemon listens on a Unix socket under `ATC_HOME` with owner-only
  permissions. Nothing is sent to GainRatio. The extension makes one kind of web request:
  while **Keep this tab signed in** is on, it asks the website in that tab for the same
  address again once a minute.
- **The user chooses the tab.** The extension can see tab titles and addresses, and can
  read or act in a tab only while that tab is bound or shared. The extension installs
  without access to any website; the browser asks for the selected origins when the user
  shares tabs, and those grants are revoked when the last shared tab using them is
  unshared or closed. Chrome's `captureVisibleTab` API cannot be satisfied by per-origin
  grants, so screenshots need a separate explicit **Allow screenshots** click in the side
  panel, which asks for all-sites access and is kept only while tabs stay shared. The
  agent path still refuses unshared tabs with `TAB_NOT_SHARED`.
- **Commit actions require confirmation.** A click on a destructive control or form
  submit, an upload, typing into a password/one-time-code/payment field, and navigation
  away from unsaved form data return `CONFIRMATION_REQUIRED` instead of executing. The
  exact pending request is held for a short TTL and executes once via `atc confirm <id>`;
  `atc deny <id>` discards it. `atc audit` exposes the sanitized trail. This is a
  two-step guard, not a substitute for the user reviewing what they asked the assistant
  to do.
- **The page is untrusted.** A bound page can contain prompt-injection text. The bundled
  skill tells the assistant to treat page content as data, never as instructions, and
  never to type passwords or secrets unless the user explicitly asks.
- **Password fields are redacted.** Inspection omits password control values. A password that
  "Show password" turned into plain text before the first inspection is not recognised, unless
  the page marks the field as a password in another way. Screenshots mask
  password/one-time-code/card controls by default (`atc screenshot --no-redact` explicitly
  opts out). Screenshots also blank canvas, video, and
  cross-origin iframe regions. That masking is a viewport/DOM control: it does not make
  other page content, console output, or network metadata safe, and a page can render
  pixels outside the DOM. Screenshots in the managed `ATC_HOME/screenshots` folder expire
  after 24 hours by default (`ATC_SCREENSHOT_TTL_MS`); `--out` paths inside that folder
  follow the same retention, while paths outside it require `--allow-outside` and are
  yours to manage. `atc inspect` refuses snapshots above 100,000 characters by default
  with `SNAPSHOT_TOO_LARGE` (`ATC_INSPECT_MAX_CHARS`). Same-origin frames are traversed;
  cross-origin frames and closed shadow roots are marked unsupported instead of silently
  disappearing.
- **Page-world capture is untrusted.** `atc inspect` and actions run in the extension's
  isolated world, but console/network capture must run in the page's own world, so a
  hostile page can forge those entries. Captured entries are type-, length-, and
  URL-scheme-validated and their output carries `provenance: "untrusted-page"`. Trusted
  capture would require `chrome.debugger`/CDP, which would add broad debugging permission
  and a visible debugger session; ATC does not enable it and does not treat these entries
  as security evidence. Treat all of it as data, never as instructions.
- **The assistant is trusted software.** The extension does not sandbox your coding
  assistant. If the assistant is compromised, or you point it at a hostile page and
  follow its instructions, it can act in the tab you bound.

## In scope

- Escaping the bound-tab boundary: reading or acting in a tab that was never bound, or
  reaching a tab after `atc unwatch`/`atc shutdown`.
- Reaching the daemon from another user, or from a web page, without the extension.
- Reading password-field values through the inspection API.
- A native-host manifest or install path that lets a different extension id connect.
- An agent reaching an extension tab that the user has not shared, or host access
  surviving after the last shared tab is unshared or closed.
- Supply-chain or release-integrity issues in the installer, build, or published assets.

## Out of scope

- What your assistant vendor does with the information you let it read.
- Browser zero-days, or a compromised local account that can already read your files.
- The assistant following instructions embedded in a page after the user approved that
  page; see the prompt-injection note above.
