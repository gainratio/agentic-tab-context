# ATC side panel ↔ daemon contract (phase 1)

This is the message contract for the real side panel. It is additive to the existing native-messaging protocol.

## Extension → daemon

```ts
| { type: "bindings"; id: number }
| { type: "share"; id: number; tabId: number }
| { type: "unshare"; id: number; context: string }
| { type: "activate"; id: number; context: string }
| { type: "keepalive"; id: number; context: string; enabled: boolean }
```

`id` is a positive integer chosen by the extension; each request gets exactly one response.

## Daemon → extension

```ts
| { type: "bindings"; id: number; ok: boolean; current: string | null; bindings: BindingView[]; message?: string }
| { type: "shared"; id: number; ok: boolean; context?: string; message?: string }
| { type: "unshared"; id: number; ok: boolean; context?: string; message?: string }
| { type: "activated"; id: number; ok: boolean; context?: string; message?: string }
| { type: "keepalive"; id: number; ok: boolean; context?: string; keepAlive?: boolean; message?: string }
```

## Semantics

- **bindings**: read-only snapshot of every open context. Shape matches `atc bindings`.
- **share**: user-initiated bind of a tab. Creates/reuses a context but does **not** change the active context. Sensitive URLs are allowed only through this user-initiated path.
- **unshare**: closes the context connection; the browser tab remains open.
- **activate**: makes an existing context current. It does not bind or navigate.
- **keepalive**: enables or disables non-destructive session keep-alive (`autoDiscardable: false` + 2-minute MV3 alarm pulse) on an open context; cleared automatically on `unshare` or tab close.
- A tab that closes in the browser closes its context through the existing `tabs` reconciliation and disappears from the next `bindings` response. `onReplaced` forgets the removed tab (capture membership, keep-alive, and host access) and lets the next `tabs` push close the stale context; `onMoved`/`onAttached`/`onDetached` refresh tab identity and active state. A moved tab keeps its stable id and context; a replacement requires a new user share.
- `share`/`activate` operate on the extension's own tab ids/contexts; reject unknown ids.

## Security constraints

- The extension installs with no host access. The user's share click is the consent point for optional access to the selected origins; the daemon still refuses unshared tabs. Chrome's `captureVisibleTab` cannot run from per-origin grants, so screenshots require a separate explicit **Allow screenshots** click in the side panel, which requests `<all_urls>` and keeps it only while tabs stay shared.
- Inspect output and console/network capture carry `provenance: "untrusted-page"`. Console/network capture is page-world and can be forged by the page.
- The CLI/agent path (`atc bind`) rejects sensitive origins with `ACTION_BLOCKED_SENSITIVE`.
- Only the extension UI path (`share`) may share a sensitive origin, and the UI must show a lock and require explicit confirmation.
- `bindings` never includes page content, only tab identity and title/url.
- New message types are parsed strictly; malformed messages are dropped.
