# Contributing

Thanks for taking a look. This is a small, security-sensitive tool; the rules are short.

## Development setup

You need Node.js 22 or newer, npm, and a Chromium browser.

```sh
git clone https://github.com/gainratio/agentic-tab-context.git
cd agentic-tab-context
npm ci
npm run gate            # build, type-check, unit tests, and the browser e2e suite
npm run test:unit       # faster loop
```

The CI gate also runs inside Dagger:

```sh
dagger call quality sync
```

CI also checks its own script in `.dagger/`: lint, types, and the tests in `.dagger/tests`.

Load `extension/` as an unpacked extension at `chrome://extensions` and run
`./install.sh` once to register the native host and the assistant skill.

## Where things are in the code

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

These pages explain the design:

- [Command reference](docs/SPEC.md), with a diagram of how the parts connect
- [How the extension and the background program talk](docs/ATC-EXTENSION-CONTRACT.md)
- [UX and reliability spec](docs/ATC-UX-SPEC.md) and the [side-panel prototype](prototype/index.html)
- [Security and privacy review](docs/ATC-SECURITY-REVIEW.md), and its
  [status after the 0.5.2 fixes](docs/ATC-SECURITY-STATUS.md)
- [Speed and memory measurements, and their limits](docs/ATC-PERFORMANCE.md)
- [Workspace implementation plan](docs/ATC-WORKSPACE-PLAN.md)

## Pull requests

- Keep the change focused; one concern per PR.
- Add or update a test for behavior changes. A bug fix needs a regression test.
- Do not add a browser permission, a host permission, a network call, or a new native
  message type without explaining the user-visible need in the PR. The extension's
  permissions are part of its privacy promise.
- Run `npm run gate` before opening the PR.
- Describe the security and privacy impact in the PR body, even when it is "none".

## Reporting security issues

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the MIT license in
[LICENSE](LICENSE).
