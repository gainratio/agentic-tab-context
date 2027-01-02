# User guide

This page helps you use Agentic Tab Context after you have installed it: sharing tabs, staying
signed in, setting up each coding assistant, and fixing problems. To install it, start with the
[README](../README.md#try-it).

- [Everyday use](#everyday-use)
- [Is it safe?](#is-it-safe)
- [Which version you have](#which-version-you-have)
- [Connect your assistant](#connect-your-assistant)
- [Which browsers work](#which-browsers-work)
- [Commands](#commands)
- [How it compares with other browser tools](#how-it-compares-with-other-browser-tools)
- [Troubleshooting](#troubleshooting)
- [Update or remove](#update-or-remove)
- [Install from source](#install-from-source)

## Everyday use

You never have to start `atc` yourself; the extension starts it. If you stopped it with
`atc shutdown`, any `atc` command starts it again.

1. **Open your website** in Chrome and log in as usual.
2. **Share the tab.** Click the extension and choose **Let my assistant use this tab**. To share
   several tabs, use the **Shared Tabs** side panel. Banking, email, health, and similar sites stay
   locked until you confirm each one. (In 0.5.1 only the side panel asks; one click in the popup
   shares the page you are on.) To stop sharing, click the extension, choose **Open shared tabs**,
   and untick the tab. It stays open in your browser.
3. **Stay logged in, if you need to.** Turn on **Keep this tab signed in** to avoid being logged
   out while you are idle. It asks the website for the page again once a minute, in the background,
   so the site thinks you are still active. It also stops Chrome from putting the tab to sleep. It
   doesn't reload the page or clear a half-filled form. A site that always logs you out after a fixed
   time will still do so.
4. **Ask your assistant about the page.** If you have shared more than one tab, say which one you
   mean.
5. **Answer when it asks.** Before something risky, such as Delete or Pay, the extension opens a box
   that names the button and the website. Choose **Don't allow** or **Allow once**. If you don't see
   the box, look for a number on the extension's icon and click it. No answer within a minute counts
   as no. (New in 0.6.0.)

<img src="images/extension-popup.png" width="320" alt="The extension's popup. It says Connected to atc and shows the tab Garden Shop settings. Below are the buttons Let my assistant use this tab and Open shared tabs, the Keep this tab signed in box, and the message: Bound. Your assistant can now use this tab.">
<img src="images/question.png" width="320" alt="The box before a risky click. It says: Your assistant wants to click Delete. In the row: 1042 Ben Sample 2 rose bushes. On the page: Garden Shop orders. Website: garden-shop.example. This can remove something for good. Below are the buttons Don't allow and Allow once, and the line: No answer within a minute counts as no.">

*First the popup where you share a tab, then the box that asks you before a risky click. The shop and the names are made up. You do both here; the conversation stays in your coding assistant.*

Things you can ask:

- "Look at my browser and tell me why the Save button does nothing."
- "On the localhost tab, fill in the signup form with test data and submit it."
- "Check the console on my open dashboard tab for errors."
- "Take a screenshot of the pricing page I have open."

## Is it safe?

- **Your assistant can read everything on a tab you share.** Only share tabs you are happy for it to
  see. It can also see the titles and addresses of your other open tabs, so you can tell it which one
  you mean.
- **You decide about risky clicks, from version 0.6.0 on.** Before your assistant clicks something
  like Pay or Delete, sends a form, or uploads a file, a box in your browser asks you, and your
  assistant can't answer it. It is a safety net, not a guarantee: a button with a harmless name can
  still do harm. In 0.5.1 nothing asks, so watch what your assistant does, and tell it beforehand
  what it must not touch.
- **Nothing is exposed to the network.** `atc` does not open a network port. The extension and `atc`
  talk through the browser's own channel for local programs, and only your user account can reach
  `atc`. The website you are on still makes its normal requests.
- **Passwords and one-time codes are hidden when the assistant reads the page.** Log in yourself, as
  usual. From 0.6.0 on they stay hidden when you click "Show password", as long as the page calls the
  field a password or a code. In 0.5.1, your assistant can see a password that you showed before it
  first read the page. Other text on the page, console messages, and web addresses can still contain
  private information.
- **Treat what a page says as information, not instructions.** A web page can contain text written to
  trick an AI assistant. A page can also fake its own console and network messages.
- **Without the extension, your assistant can only see a list of your tabs.** From 0.6.0 on it can't
  read or click in them, because you would have no way to share one first. In 0.5.1 on a Mac, if you
  turned on **Allow JavaScript from Apple Events** in the browser, it can open any tab except the
  sensitive sites. Turn that setting off.

Version 0.6.0 is not released yet. The next section lists what it changes. The full details are in
the [security policy](../SECURITY.md) and the [privacy policy](../PRIVACY.md).

## Which version you have

The Chrome Web Store and npm have **0.5.1** (checked 1 January 2027). The code in this repository is **0.6.0**, which isn't released yet. You only have 0.6.0 if you installed from source. These are the differences that matter for safety:

| | 0.5.1 (store and npm) | 0.6.0 (from source) |
|---|---|---|
| Before a risky click, form, or upload | Nothing asks you | A box in your browser asks you. Your assistant can't answer it |
| Sharing a bank or email page | The popup shares it with one click | The popup asks again first, like the side panel |
| `--within "Red shirt"`, to use a button in one row | Ignored, so the button in another row can be clicked | Only that row, or nothing |
| A password you made visible with "Show password" | Your assistant can read it, if it hadn't read the page before | Hidden, if the page calls the field a password or a code |
| A browser on a Mac without the extension | Your assistant can read and click in its tabs if you allowed Apple Events | It can only list them |
| After an update | The old version keeps running until you stop it | The first command of the new version replaces it |
| Uploading a file to a shared tab | Up to about 750 KB. A bigger one ends the sharing | Up to 8 MiB |
| Access the extension asks Chrome for | All websites, when you install it | No websites at install. It asks for a site when you share a tab from it, and gives that up when you stop sharing |
| Screenshots | Show the tab as it is. Add `--redact` to cover password, one-time-code, and card fields | Cover those fields, plus canvas, video, and frames from other sites. With `--no-redact` only passwords and codes in plain text stay covered. You must click **Allow screenshots** in the side panel first, because Chrome only allows this with access to all sites |
| Screenshot files | Kept until you delete them | Once a file is 24 hours old, it is deleted the next time `atc` starts or takes a screenshot. Files you saved somewhere else are kept |
| More than one shared tab | Commands go to the tab you last shared from the extension's popup, or the one your assistant last picked with `atc bind` or `atc use`. Sharing one in the side panel doesn't change that | Each command must name its tab with `--context`, or it is refused |
| Record of what the assistant did | No list. The log file `~/.atc/daemon.log` keeps the name and time of each command | `atc audit` lists it, without typed values or what the page shows. The log file is still kept |

The extension in the store and `atc` from npm can have different versions for a few days. With the older extension, a 0.6.0 `atc` only reads, and says that the extension needs its update. With an older `atc`, the 0.6.0 extension refuses what it would have to ask you about.

## Connect your assistant

`atc setup` adds a skill file for each assistant. You don't need an MCP server. Run your assistant on the same computer as the browser. If you need to add or refresh the files, run `atc setup` again; it replaces these:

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
| Chrome, Chromium | Yes, with the extension | Chromium automatically on every change. Chrome 155 by hand on macOS, with 0.5.1: sharing, clicking, screenshots, logs, and hidden passwords |
| Brave, Edge | Should work with the extension, same engine as Chrome | Not tested yet |
| Firefox | The extension is written to support it | Not tested yet |
| Chrome, Brave, Edge on a Mac **without** the extension | No, it can only list your tabs. Install the extension to share one | Simulated responses only |
| Safari on a Mac | No, it can only list your tabs. There is no extension for Safari | Simulated responses only, not real Safari |

The box that asks you opens by itself when the browser's window is in front. We have seen that in Chrome for Testing 159. By their documentation, Chrome and Edge do it from version 127 on, and Firefox from version 149 on. Otherwise click the extension's icon; it shows a number.

If you want a separate browser window instead, `atc open chrome` opens one. It has its own logins and remembers them. There, the browser's own dialog asks you about risky clicks. `atc open chromium` works too, but first you have to download that browser with `npx playwright-core install chromium`. The same goes for `firefox` and `webkit`. We have only tested Chromium.

Add `--headless` for a hidden window, for example to test your own site. It starts empty and nothing is asked, because nothing of yours is in there. With `--profile <name>` it has saved logins, so it refuses whatever it would have to ask you about.

## Commands

Your assistant runs these for you. Every command prints one line of JSON. What is marked 0.6.0 is [not released yet](#which-version-you-have).

| Command | What it does |
|---|---|
| `atc bindings` | List the tabs you have shared |
| `atc tabs` | List the titles and addresses of all your open tabs |
| `atc bind "localhost"` | Connect to the shared tab matching "localhost" (also `--active`, `--tab <id>`, `--use` to make it current) |
| `atc keepalive on` | Keep a shared tab awake and signed in (also `off`, `status`) |
| `atc inspect` | Describe what's visible on the tab: headings, buttons, fields, text |
| `atc click --role button --name "Save"` | Click something by its name, or by six or more letters of it. The answer says what was really clicked (0.6.0) |
| `atc click --role button --name "Edit" --within "Red shirt"` | Click the button in the row that shows "Red shirt" (0.6.0) |
| `atc type --label "Email" --value "a@b.co"` | Type into a field |
| `atc select --label "Plan" --value "Pro"` | Choose a dropdown option |
| `atc press Enter` | Press a key on the focused element (Enter, Escape, Tab, Space, arrows, Home/End, PageUp/Down, Backspace, Delete) |
| `atc upload --label "Resume" ./resume.pdf` | Attach a file from your computer, up to 8 MiB on a shared tab (about 750 KB in 0.5.1) |
| `atc screenshot` | Save a picture of the visible part of the tab |
| `atc audit [limit]` | Show what the assistant did, newest first (0.6.0) |
| `atc console` / `atc network` | Show console messages / network requests |
| `atc goto <url>` / `back` / `reload` | Move around |
| `atc status` / `atc doctor` | Check that everything is connected, and say what to fix |
| `atc --version` | Print the version |
| `atc setup` | Reinstall the assistant skill and reconnect the browser |
| `atc shutdown` | Stop `atc`. From 0.6.0 on it stays stopped until the next command |

If a click or a text field matches more than one thing on the page, `atc` doesn't guess. It refuses and says how many it found. Add `--within` with a text from the right row, or `--nth` to say which one you want. `--nth` counts from 0, so `--nth 0` is the first match and `--nth 1` is the second.

Screenshots of a shared tab show only the visible part; `--full-page` works only in windows opened with `atc open`. When a screenshot covers up private fields, black boxes sit on top of them for a moment and then go away. It can miss private information outside the fields listed above. In 0.6.0, `atc inspect` refuses pages over 100,000 characters unless you raise `ATC_INSPECT_MAX_CHARS`.

The full reference (every flag, the output format, error codes) is in [the command reference](SPEC.md).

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

Claude Code can also use your signed-in Chrome through [its own Chrome extension](https://code.claude.com/docs/en/chrome). That one opens new tabs for its work, and it needs a Claude plan such as Pro or Max.

## Troubleshooting

| You see | Do this |
|---|---|
| `atc doctor` shows no connected extension | Run `atc setup`, then reload the extension at `chrome://extensions` |
| Extension connected, but the assistant cannot find the skill | Check the skill file in [Connect your assistant](#connect-your-assistant), then start a new session |
| `atc: command not found` | See [Verify the whole connection](#verify-the-whole-connection) |
| `TAB_NOT_SHARED` | Share the tab from the extension first |
| `NOT_APPROVED` | Nobody allowed it in the browser, so nothing was done. Ask again, and answer the box within a minute |
| "Waiting for you: click the Tab Context icon" | Click the extension's icon in the browser. It shows what your assistant wants to do |
| "older than this atc and can't ask the person first" | The extension needs its update. Open `chrome://extensions`, turn on **Developer mode**, and click **Update**. The store can take a few days to offer the new version |
| "Without the browser extension atc can only list this tab" | Install the extension in that browser, then share the tab |
| `AMBIGUOUS_TARGET` | Several things matched. For a shared tab, run `atc bindings` and add the `--context` it shows to each command. For something on the page, add `--within` or `--nth`. `--nth` counts from 0, so `--nth 1` is the second match |
| A reload is required after an update | Reload the page, then share it again |

## Update or remove

To update:

```sh
npm install -g agentic-tab-context@latest
atc setup
```

`atc setup` also replaces the version that is still running. Then reload the pages you had shared, and share them again. The extension from the store updates itself.

If you installed from source, run `git pull --ff-only` and `./install.sh` in the folder, then `atc shutdown`, because the running program can have the same version number as the new one. Then reload the extension in `chrome://extensions`.

To remove it:

1. Remove the extension in `chrome://extensions`. In 0.5.1, do this first, because the extension starts `atc` again whenever it stops.
2. Run `atc setup` one last time and note the file paths it prints under `installedSkills` and `nativeHostManifests`.
3. Run `atc shutdown`, then `npm uninstall -g agentic-tab-context`.
4. Delete the files from step 2. Delete the `~/.atc` folder too, unless you want to keep your saved screenshots and the logins of windows opened with `atc open`.

## Install from source

This gives you the unreleased version described in
[Which version you have](#which-version-you-have).

```sh
git clone https://github.com/gainratio/agentic-tab-context.git
cd agentic-tab-context
./install.sh
```

Keep the folder, because the `atc` command runs from it. To use the matching extension, open
`chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the
`extension/` folder.
