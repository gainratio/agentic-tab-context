# How the extension and the background program talk

The browser starts `atc`'s native host, and the host passes messages between the extension and the background program (the daemon). The extension decides what is allowed. The daemon only asks, because any program on the computer could send the same messages in its place.

The types are in [`src/contracts/extension.ts`](../src/contracts/extension.ts).

## Versions

The extension's first message is `hello`, with its protocol number and version. Every command from the daemon carries the daemon's protocol number. Protocol 3 (version 0.6.0) is the first in which the extension asks a person before a risky action. The store and npm don't update on the same day, so each side copes with an older other half:

| | `atc` 0.5.1 | `atc` 0.6.0 |
|---|---|---|
| **Extension 0.5.1** | As before: nothing asks | Reading works. Clicks, typing and page changes are refused with `UNSUPPORTED_ACTION` and a message that asks for the extension's update |
| **Extension 0.6.0** | Harmless actions work. A risky one is refused, and the message asks for `atc`'s update | Everything works |

## Commands: daemon → extension

```ts
| { type: "command"; protocol: number; id: number; tabId: number; action: string; payload: object }
```

- The extension keeps the list of shared tabs itself, in session storage. Only a click in the popup or the side panel adds a tab. Every command except `unwatch` (the end of a share) is checked against that list, and is refused with `TAB_NOT_SHARED` if the tab isn't on it.
- A sensitive site needs its own yes. If a shared tab is at one that the person didn't say yes to, or a command would take it there, the command is refused with `ACTION_BLOCKED_SENSITIVE`.
- Each command gets one `result`. An action, field or kind of target that the extension doesn't know is an error, never ignored.

## The question before a risky action

```ts
| { type: "asking"; id: number }   // extension → daemon: command `id` waits for the person
```

1. The extension looks at the button, the key or the address itself, right before it would act (`extension/page-agent-risk.js`). If the action is risky, it doesn't act.
2. It sends `asking`, so that `atc` gives the person their time and prints where to look. It puts a number on its icon, brings the window to the front, and opens its popup. An open side panel shows the same question.
3. Only the popup and the side panel that the browser itself opens can answer, and only with a real click. The same page in a tab can't, and neither can a script, a website, or a message from `atc`.
4. After a yes, the extension looks again. It acts only if the question would still be the same. A yes counts once.
5. After 60 seconds without an answer, or a no, the command fails with `NOT_APPROVED`. While a question is open, nothing else happens in that tab.

**When the popup opens by itself.** We checked this on 1 January 2027. In all other cases the number on the icon and the line that `atc` prints show the person where to click.

| Browser | Popup opens without a click | How we know |
|---|---|---|
| Chrome and Chromium, from version 127 on | Yes, in the window that is in front | Tried in Chrome for Testing 159 on macOS. Older ones by [Chrome's documentation](https://developer.chrome.com/docs/extensions/reference/api/action#method-openPopup) |
| Chrome 118 to 126 | Only for extensions that a company's policy installed | Chrome's documentation |
| Edge, from version 127 on | Same as Chrome | [Edge's list of supported APIs](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/api-support), not tried |
| Brave | Should be the same as Chrome, same engine | Not tried |
| Firefox, from version 149 on | Yes, in the window that is in front | [MDN's compatibility data](https://raw.githubusercontent.com/mdn/browser-compat-data/main/webextensions/api/action.json), not tried |

## Big messages

The browser ends the connection when one message to the extension is larger than 1 MiB. So the daemon cuts a large message into parts, and the extension puts them together:

```ts
| { type: "part"; text: string; last: boolean }
```

A single message that is still too big fails alone; the connection stays. In the other direction the limit is our own 16 MiB.

## Requests from the popup and the side panel: extension → daemon

```ts
| { type: "bindings"; id: number }
| { type: "pin"; id: number; tabId: number }
| { type: "share"; id: number; tabId: number }
| { type: "unshare"; id: number; context: string }
| { type: "activate"; id: number; context: string }
| { type: "keepalive"; id: number; context: string; enabled: boolean }
```

`id` is a positive integer chosen by the extension; each request gets exactly one response.

## Answers: daemon → extension

```ts
| { type: "bindings"; id: number; ok: boolean; current: string | null; bindings: BindingView[]; message?: string }
| { type: "pinned"; id: number; ok: boolean; context?: string; message?: string }
| { type: "shared"; id: number; ok: boolean; context?: string; message?: string }
| { type: "unshared"; id: number; ok: boolean; context?: string; message?: string }
| { type: "activated"; id: number; ok: boolean; context?: string; message?: string }
| { type: "keepalive"; id: number; ok: boolean; context?: string; keepAlive?: boolean; message?: string }
```

## Semantics

- **bindings**: read-only snapshot of every open context. Shape matches `atc bindings`.
- **share**: the side panel's share. The extension has already put the tab on its own list. Creates/reuses a context but does **not** change the active context. Sensitive URLs are allowed only through this user-initiated path.
- **pin**: the popup's share. The same, and it makes the context active.
- **unshare**: closes the context connection; the browser tab remains open.
- **activate**: makes an existing context current. It does not bind or navigate.
- **keepalive**: enables or disables non-destructive session keep-alive (`autoDiscardable: false` + 1-minute MV3 alarm pulse) on an open context; cleared automatically on `unshare` or tab close.
- A tab that closes in the browser closes its context through the existing `tabs` reconciliation and disappears from the next `bindings` response. `onReplaced` forgets the removed tab (capture membership, keep-alive, and host access) and lets the next `tabs` push close the stale context; `onMoved`/`onAttached`/`onDetached` refresh tab identity and active state. A moved tab keeps its stable id and context; a replacement requires a new user share.
- `share`/`activate` operate on the extension's own tab ids/contexts; reject unknown ids.

## Security constraints

- The extension installs with no host access. The user's share click is the consent point for optional access to the selected origins; the daemon still refuses unshared tabs. Chrome's `captureVisibleTab` cannot run from per-origin grants, so screenshots require a separate explicit **Allow screenshots** click in the side panel, which requests `<all_urls>` and keeps it only while tabs stay shared.
- Inspect output and console/network capture carry `provenance: "untrusted-page"`. Console/network capture is page-world and can be forged by the page.
- The CLI/agent path (`atc bind`) rejects sensitive origins with `ACTION_BLOCKED_SENSITIVE`.
- Only the extension UI paths (`share` and `pin`) may share a sensitive origin, and both must ask for an explicit confirmation first. The side panel also shows a lock.
- `bindings` never includes page content, only tab identity and title/url.
- New message types are parsed strictly; malformed messages are dropped.
