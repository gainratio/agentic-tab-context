# Agentic Tab Context

**Let your coding assistant use the browser tab you already have open.**

You are logged in to a website and something on the page is broken. You ask Claude Code or Codex to
look. The assistant opens its own empty browser, where it isn't logged in, so it can't see what you
see.

Agentic Tab Context lets it use your tab instead. You add a browser extension and install a small
command-line program called `atc`. When you want help with a page, click the extension and share
that tab. Your assistant can then read the page, click, type, and take a screenshot in it, still
logged in as you. It can't read or change a tab you haven't shared.

It is free, and it works with Claude Code, Codex, and Antigravity on macOS and Linux. The two parts
talk to each other on your computer, and neither sends the page anywhere. Your assistant does see
what it reads, so its own privacy terms apply.

![A tab is shared from the side panel, the assistant reads the page with the password field hidden, and then clicks a button in the same tab](docs/assets/live-demo.gif)

**[Install from Chrome Web Store](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)** · **[npm package](https://www.npmjs.com/package/agentic-tab-context)** · **[Watch the 1080p walkthrough](https://open-source.gainratio.com/agentic-tab-context/)** · **[30-second Safe Local Agents overview](https://open-source.gainratio.com/safe-local-agents/)**

## Install it once

You need macOS or Linux, [Node.js](https://nodejs.org) 22 or newer with npm, and Chrome. Open Chrome at least once before you start, so setup can find its settings folder. Windows is not supported.

**1. Add the Chrome extension**

Add **[Agentic Tab Context from the Chrome Web Store](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)**.

**2. Install the `atc` program**

```sh
npm install -g agentic-tab-context
atc setup
```

`atc setup` does two things. It connects `atc` to the extension, and it adds a skill (a short instruction file) that teaches Claude Code, Codex, and Antigravity how to use `atc`.

<details>
<summary>Install from source instead</summary>

This gives you the unreleased version described in [Which version you have](#which-version-you-have).

```sh
git clone https://github.com/gainratio/agentic-tab-context.git
cd agentic-tab-context
./install.sh
```

Keep the folder, because the `atc` command runs from it. To use the matching extension, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the `extension/` folder.
</details>

**3. Share a tab and ask**

Open any page, click the extension, and choose **Let my assistant use this tab**. Then start a new chat with your assistant and ask:

> "Look at my browser. The checkout page shows an error after I click Pay. What's wrong?"

If that doesn't work, run `atc status` in a terminal. It says what is missing and what to do next. You never have to start `atc` yourself; the extension starts it.

## Everyday use

1. **Open your website** in Chrome and log in as usual.
2. **Share the tab.** Click the extension and choose **Let my assistant use this tab**. To share several tabs, use the **Shared Tabs** side panel. Banking, email, health, and similar sites stay locked until you confirm each one. You can stop sharing at any time without closing the tab.
3. **Stay logged in, if you need to.** Turn on **Keep this tab signed in** to avoid being logged out while you are idle. It also stops Chrome from putting the tab to sleep. It doesn't reload the page or clear a half-filled form. A site that always logs you out after a fixed time will still do so.
4. **Ask your assistant about the page.** If you have shared more than one tab, say which one you mean.

<img src="docs/images/extension-popup.png" width="320" alt="Actual Agentic Tab Context popup showing Connected to atc, the Example app settings tab, the Let my assistant use this tab button, and successful connection feedback.">

*The extension's popup, shown with a demo page. You pick the page here; the conversation stays in your coding assistant.*

## Things you can ask

- "Look at my browser and tell me why the Save button does nothing."
- "On the localhost tab, fill in the signup form with test data and submit it."
- "Check the console on my open dashboard tab for errors."
- "Take a screenshot of the pricing page I have open."

## Is it safe?

- **Your assistant can read everything on a tab you share.** Only share tabs you are happy for it to see. It can also see the titles and addresses of your other open tabs, so you can tell it which one you mean.
- **Nothing is exposed to the network.** `atc` does not open a network port. The extension and `atc` talk through the browser's own channel for local programs, and only your user account can reach `atc`. The website you are on still makes its normal requests.
- **Passwords are hidden when the assistant reads the page.** Log in yourself, as usual. Other text on the page, console messages, and web addresses can still contain private information.
- **Treat what a page says as information, not instructions.** A web page can contain text written to trick an AI assistant. A page can also fake its own console and network messages.
- **Without the extension, there is no sharing step.** On a Mac you can skip the extension and turn on a browser setting instead (see [Which browsers work](#which-browsers-work)). Your assistant can then open any tab except the sensitive sites that stay locked.

Version 0.5.2, not released yet, adds more protection. The next section lists it.

## Which version you have

The Chrome Web Store and npm have **0.5.1** (checked 1 January 2027). The code in this repository is **0.5.2**, which isn't released yet. You only have 0.5.2 if you installed from source. These are the differences that matter for safety:

| | 0.5.1 (store and npm) | 0.5.2 (from source) |
|---|---|---|
| Access the extension asks Chrome for | All websites, when you install it | No websites at install. It asks for a site when you share a tab from it, and gives that up when you stop sharing |
| Clicking things like Delete, Pay, Send, or Submit, uploading a file, or typing into a password or card field | Happens straight away | Waits until you approve it. The assistant shows you what it is about to do, then runs `atc confirm <id>` or `atc deny <id>`. A request expires after two minutes |
| Screenshots | Show the tab as it is. Add `--redact` to cover password, one-time-code, and card fields | Cover those fields, plus canvas, video, and frames from other sites. `--no-redact` turns that off. You must click **Allow screenshots** in the side panel first, because Chrome only allows this with access to all sites |
| Screenshot files | Kept until you delete them | Deleted after 24 hours, unless you saved them somewhere else |
| More than one shared tab | Commands go to the tab picked with `atc use` | Each command must name its tab with `--context`, or it is refused |
| Record of what the assistant did | None | `atc audit` lists it, without page text or typed values |

## Connect your assistant

`atc setup` adds a skill file for each assistant. Run your assistant on the same computer as the browser. If you need to add or refresh the files, run `atc setup` again; it replaces these:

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

3. Check that it runs `atc` and describes the right page. If the command is missing, restart Claude Code and check that the skill file above exists.

If you installed from source, you can also load the folder as a Claude Code plugin for one session:

```sh
claude --plugin-dir /absolute/path/to/agentic-tab-context
```

The command is then `/agentic-tab-context:agentic-tab-context`. You don't need this if the skill works, and we have not tested it. See Claude Code's [skills](https://code.claude.com/docs/en/skills) and [local plugin loading](https://code.claude.com/docs/en/plugins/install) documentation.

### Codex

1. Start a new local Codex chat after installation. If the skill is missing, restart Codex.
2. In Codex CLI or the IDE extension, use `/skills` or type `$` and select `agentic-tab-context`. You can invoke it directly with:

   ```text
   $agentic-tab-context Look at my browser and describe the page I have open.
   ```

3. Check that Codex runs `atc` and describes the right page. In the desktop app, ask it to use `agentic-tab-context`.

See the official [Codex skills documentation](https://developers.openai.com/codex/skills).

### Antigravity

1. Start a new local Antigravity conversation after installation; restart the app if the skill is missing.
2. In the standalone IDE, check **Customizations** in the agent side panel for `agentic-tab-context`. In the Antigravity App, invoke `/agentic-tab-context`, or ask in any surface:

   ```text
   Use the agentic-tab-context skill to describe the page I have open in my browser.
   ```

3. Check that it runs `atc` and describes the right page.

We put the skill where Antigravity's documentation says to, but we have not tested it in Antigravity itself. See the official [Antigravity skills documentation](https://antigravity.google/docs/skills/).

### Verify the whole connection

Share a tab, then ask your assistant to run `atc doctor`, list the shared tabs with `atc bindings`, and read the page with `atc inspect`. It works if the assistant reports that page's real title and content.

If it says `atc: command not found`, the folder where npm puts programs is not on your assistant's PATH. Run `npm prefix -g`, add `/bin` to the end of what it prints, put that folder on your PATH, and restart the assistant.

## Which browsers work

| Browser | Can use your open tabs? | How it has been tested |
|---|---|---|
| Chrome, Chromium | Yes, with the extension | Chromium automatically on every change. Chrome 155 by hand on macOS: sharing, clicking, screenshots, logs, and hidden passwords |
| Brave, Edge | Should work with the extension, same engine as Chrome | Not tested yet |
| Firefox | The extension is written to support it | Not tested yet |
| Chrome, Brave, Edge on a Mac **without** the extension | Yes, after you turn on the setting below. No screenshots | Simulated responses only |
| Safari on a Mac | Can only list your tabs, because Safari gives no reliable way to tell them apart | Simulated responses only, not real Safari |

The Mac setting is **View > Developer > Allow JavaScript from Apple Events**. You only need it if you don't install the extension.

If you want a separate, clean browser window instead, `atc open chromium` (or `firefox`, `webkit`) opens one that remembers its own logins.

## Commands

Your assistant runs these for you. Every command prints one line of JSON. The ones marked 0.5.2 are [not released yet](#which-version-you-have).

| Command | What it does |
|---|---|
| `atc bindings` | List the tabs you have shared |
| `atc tabs` | List the titles and addresses of all your open tabs |
| `atc bind "localhost"` | Connect to the shared tab matching "localhost" (also `--active`, `--tab <id>`, `--use` to make it current) |
| `atc keepalive on` | Keep a shared tab awake and signed in (also `off`, `status`) |
| `atc inspect` | Describe what's visible on the tab: headings, buttons, fields, text |
| `atc click --role button --name "Save"` | Click something, matched by its exact name |
| `atc type --label "Email" --value "a@b.co"` | Type into a field |
| `atc select --label "Plan" --value "Pro"` | Choose a dropdown option |
| `atc press Enter` | Press a key on the focused element (Enter, Escape, Tab, Space, arrows, Home/End, PageUp/Down, Backspace, Delete) |
| `atc click --role button --name "Delete" --within "row text"` | Click the one inside the part of the page that contains that text |
| `atc upload --label "Resume" ./resume.pdf` | Attach a file from your computer (8 MiB at most) |
| `atc screenshot` | Save a picture of the visible part of the tab |
| `atc confirm <id>` / `atc deny <id>` | Approve or cancel an action that is waiting (0.5.2) |
| `atc audit [limit]` | Show what the assistant did, newest first (0.5.2) |
| `atc console` / `atc network` | Show console messages / network requests |
| `atc goto <url>` / `back` / `reload` | Move around |
| `atc status` / `atc doctor` | Check that everything is connected, and say what to fix |
| `atc --version` | Print the version |
| `atc setup` | Reinstall the assistant skill and reconnect the browser |

If a click or a text field matches more than one thing on the page, the command is refused and lists the matches instead of guessing. Screenshots of a shared tab show only the visible part; `--full-page` works only in windows opened with `atc open`. The cover-up in a screenshot is for the picture only, the page itself doesn't change, and it can miss private information outside the fields listed above. In 0.5.2, `atc inspect` refuses pages over 100,000 characters unless you raise `ATC_INSPECT_MAX_CHARS`.

The full reference (every flag, the output format, error codes) is in [docs/SPEC.md](docs/SPEC.md).

## How it compares with other browser tools

[Playwright MCP](https://github.com/microsoft/playwright-mcp) and [Chrome DevTools for agents](https://github.com/ChromeDevTools/chrome-devtools-mcp) also let an assistant control a browser, and both can now connect to a browser you already have open. From their documentation on 1 January 2027:

| | Agentic Tab Context | Playwright MCP | Chrome DevTools for agents |
|---|---|---|---|
| What you get by default | The tabs you share | A separate browser window with its own logins | A separate Chrome profile with its own logins |
| Using your open browser | This is all it does | Add the Playwright extension and the `--extension` option, then pick the tabs | Chrome 144 or newer: turn on remote debugging and use `--autoConnect`. It can reach every window of that profile |
| Hides passwords when reading a page | Yes | Only values you list in a secrets file | Not mentioned |
| Keeps a tab signed in while you are idle | Yes | Not mentioned | Not mentioned |
| A good fit for | Help with the page in front of you | Browser tests and repeatable scripts | Performance traces and deep debugging |

You can install them next to this one. They don't share tabs with each other, so check that each tool is on the page you mean. We have not tested them together.

---

## Under the hood (for developers)

### How the parts connect

```mermaid
flowchart LR
  A["Your assistant"] -->|"runs atc commands"| B["atc"]
  B -->|"local socket, only your user"| C["atc background program"]
  C <-->|"the browser's channel for local programs"| D["atc extension in your browser"]
  D --> E["The tab you're using"]
  C -.->|"Mac only, without the extension"| F["Safari / Chrome via macOS automation"]
```

The first `atc` command, or a click on the extension, starts a small background program on your computer (the daemon). It listens on a local socket file, `~/.atc/daemon.sock`, and each request must carry a secret token made at install time (`~/.atc/auth-token`). It remembers which tabs you shared in `~/.atc/state.json`, so separate `atc` commands keep working on the same tab. The extension (Chrome's Manifest V3) connects to it through Chrome Native Messaging, under the name `com.gainratio.atc`. Inside a shared tab it reads the page, clicks and types, keeps the tab awake, and takes screenshots.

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

You don't need to configure anything for normal use. `atc` reads real environment variables only and does **not** load `.env` files automatically. [`.env.example`](.env.example) lists the supported variables (including `ATC_HOME`, `ATC_SCREENSHOT_TTL_MS`, and `ATC_INSPECT_MAX_CHARS`); copy it and export the values into the environment that starts the daemon, for example `set -a; . ./.env; set +a`. The native-host launcher pins `ATC_HOME` when `atc setup` runs, so re-run `atc setup` if you change it. Secrets and IPC tokens are never configured through environment variables.

## Troubleshooting

| You see | Do this |
|---|---|
| `atc doctor` shows no connected extension | Run `atc setup`, then reload the extension at `chrome://extensions` |
| Extension connected, but the assistant cannot find the skill | Check the skill file in [Connect your assistant](#connect-your-assistant), then start a new session |
| `atc: command not found` | See [Verify the whole connection](#verify-the-whole-connection) |
| `TAB_NOT_SHARED` | Share the tab from the extension first |
| "blocks page access from other apps" | Install the extension, or turn on the Apple Events setting above |
| `AMBIGUOUS_TARGET` | Several things matched. For tabs, run `atc bindings` and add `--context <ctx>`. For something on the page, add `--nth 1` |
| Safari binding is unsupported | Safari can only list tabs. Use Chrome |
| A reload is required after an update | Reload the page, then share it again |

## Update or remove

To update:

```sh
atc shutdown
npm install -g agentic-tab-context@latest
atc setup
```

If you installed from source, run `atc shutdown`, `git pull --ff-only`, and `./install.sh` in the folder, then reload the extension in `chrome://extensions`. Reload the pages you had shared.

To remove it:

1. Run `atc shutdown`, then `npm uninstall -g agentic-tab-context`.
2. Remove the extension in `chrome://extensions`.
3. Delete the skill files listed in [Connect your assistant](#connect-your-assistant), and `com.gainratio.atc.json` in your browser's `NativeMessagingHosts` folder. `atc setup` prints the full path as `nativeHostManifests`.
4. Delete `~/.atc` if you don't want to keep saved screenshots and the logins of windows opened with `atc open`.

## Contributing

```sh
npm run gate               # build, type-check, and run all tests (including a real browser)
dagger call quality sync   # the same gate inside a pinned container, as CI runs it
```
