# Security policy

Agentic Tab Context lets a local coding assistant read and operate a browser tab you
choose. That is powerful by design, so the security model is documented here as plainly
as the feature.

> **Which version this describes.** This page describes version 0.6.0, which is not released yet.
> The Chrome Web Store and npm still have 0.5.1, which has less protection. For example, nothing asks
> you before your assistant clicks something like Pay or Delete.
> [Which version you have](docs/USER-GUIDE.md#which-version-you-have) lists the differences.

## Reporting a vulnerability

Please **do not** open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting on this repository (Security → Report a vulnerability), or email
**harish.seshadri@gmail.com** if that is unavailable.

Include the version, the browser and assistant you used, and the smallest reproduction
you can. You can expect an acknowledgement within a few days.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.6.x | :white_check_mark: |
| 0.5.x | Until 0.6.0 is released |
| < 0.5 | :x: |

## Security model

- **Local only.** The extension talks to the `atc` daemon over Chrome/Firefox native
  messaging, and the daemon listens on a Unix socket under `ATC_HOME` with owner-only
  permissions. Nothing is sent to GainRatio. The extension makes one kind of web request:
  while **Keep this tab signed in** is on, it asks the website in that tab for the same
  address again once a minute.
- **The user chooses the tab.** The extension can see the titles and addresses of all open
  tabs, and passes them to the assistant. It can read or act in a tab only while that tab
  is shared. The extension keeps the list of shared tabs and checks every request against
  it. Only a click in the popup or the side panel puts a tab on the list; nothing that
  arrives from `atc` can. Sensitive sites, such as banking and email, need a second click,
  and lock again when a shared tab goes to one. The extension installs
  without access to any website; the browser asks for the selected origins when the user
  shares tabs, and those grants are revoked when the last shared tab using them is
  unshared or closed. Chrome's `captureVisibleTab` API cannot be satisfied by per-origin
  grants, so screenshots need a separate explicit **Allow screenshots** click in the side
  panel, which asks for all-sites access and is kept only while tabs stay shared.
- **Without the extension there is nothing to share, so `atc` only lists tabs.** On macOS it
  can list the tabs of Safari, and of Chrome, Brave and Edge without the extension. It
  refuses to read them, click in them, or send them to another page.
- **A person decides about risky actions.** Before `atc` pays, deletes, sends a form, uploads
  a file, types into a password, code or card field, or leaves a page with unsaved input,
  somebody has to allow it in the browser. In a shared tab the extension asks in its popup
  and side panel. In a visible window that `atc open` started, the browser's own dialog
  asks. No answer within 60 seconds means no. A yes counts once, and only while it is still
  the same button on the same page. A hidden window (`--headless`) can't ask: with a saved
  profile it refuses, and without one it goes ahead, because none of your logins are in it.
  - **The assistant can't answer.** No `atc` command does it. The extension takes an answer
    only from a real click in its own popup or side panel. It ignores clicks by scripts, key
    presses sent by `atc`, messages from a page, and its own popup opened in a tab.
  - **It is a safety net, not a guarantee.** It looks at what the page's code says (the form,
    its fields, payment frames and known payment sites, delete requests) and at the words on
    the button in 23 languages. A button whose name and code both look harmless is clicked
    without a question.
  - **It can't stop an assistant that controls your whole computer.** A program that moves
    your mouse, or changes the extension's files, can also answer the question.
- **The page is untrusted.** A bound page can contain prompt-injection text. The bundled
  skill tells the assistant to treat page content as data, never as instructions, and
  never to type passwords or secrets unless the user explicitly asks.
- **Passwords and one-time codes are hidden.** Inspection leaves out the value of a field that
  is a password or code field, or that the page calls one: in its `autocomplete`, name, id,
  label, placeholder, or the words in front of it, in the same 23 languages. That also works
  while "Show password" is on. A field in plain text that nothing names can't be recognised,
  unless `atc` saw it before it was shown. Neither can a password that the page prints as
  ordinary text. Screenshots cover password/one-time-code/card controls by default. With
  `atc screenshot --no-redact`, only passwords and codes in plain text stay covered.
  Screenshots also blank canvas, video, and
  cross-origin iframe regions. That masking is a viewport/DOM control: it does not make
  other page content, console output, or network metadata safe, and a page can render
  pixels outside the DOM. Screenshots in the managed `ATC_HOME/screenshots` folder are
  deleted once they are 24 hours old (`ATC_SCREENSHOT_TTL_MS`), but `atc` only looks when it
  starts and after each new screenshot; `--out` paths inside that folder follow the same
  rule, while paths outside it require `--allow-outside` and are yours to manage.
  `atc inspect` refuses snapshots above 100,000 characters by default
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
  assistant. If the assistant is compromised, or follows instructions from a hostile page,
  it can act in the tabs you share, up to what you have to allow yourself.

## In scope

- Reading or acting in a tab that was never shared, or reaching a tab after you stopped
  sharing it.
- Answering the question before a risky action without a person: from the command line, from
  a page, or with a message to the extension.
- Reaching the daemon from another user, or from a web page, without the extension.
- Reading password-field values through the inspection API.
- A native-host manifest or install path that lets a different extension id connect.
- Host access surviving after the last shared tab is unshared or closed.
- Supply-chain or release-integrity issues in the installer, build, or published assets.

## Out of scope

- What your assistant vendor does with the information you let it read.
- Browser zero-days, or a compromised local account that can already read your files.
- The assistant following instructions embedded in a page after the user approved that
  page; see the prompt-injection note above.
