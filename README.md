# Agentic Tab Context

**Let your coding assistant use the browser tab you already have open.**

**[Add it to Chrome](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)** · **[Watch the video](https://open-source.gainratio.com/agentic-tab-context/)** · **[User guide](docs/USER-GUIDE.md)** · **[npm](https://www.npmjs.com/package/agentic-tab-context)**

You are logged in to a website and something on the page is broken. You ask Claude Code or Codex to
look. It opens its own empty browser, where it isn't logged in, so it can't see what you see.

With Agentic Tab Context, your assistant uses your tab instead. You add a browser extension and
click it on the page you want help with. Your assistant can then read that page, click, type, and
take a screenshot, still logged in as you. It can't read or change a tab you haven't shared.

It is free, and it runs on macOS and Linux. It works with Claude Code and Codex. It sets itself up
for Antigravity too, but we haven't tested that one yet.

![A tab is shared from the side panel, the assistant reads the page with the password field hidden, and then clicks a button in the same tab](docs/assets/live-demo.gif)

## Try it

You need Chrome and [Node.js](https://nodejs.org) 22 or newer. Open Chrome at least once first.

1. Add [the extension](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb) to Chrome.

2. Install `atc`, the small program that connects the extension to your assistant:

   ```sh
   npm install -g agentic-tab-context
   atc setup
   ```

3. Open any page, click the extension, and choose **Let my assistant use this tab**.

4. Start a new chat with your assistant and ask:

   > "Look at my browser. The checkout page shows an error after I click Pay. What's wrong?"

Your assistant answers about the page in front of you. If it doesn't, run `atc status`. It tells
you what is missing and what to do next.

## When to use it

Use it when you want help with a page that is already open in your browser. It helps most with
pages you have to log in to, half-filled forms, and sites running on your own computer.

If you want automated browser tests or scripts, use Playwright. If you want to find out why a page
is slow, use Chrome DevTools for agents. Here is
[how they compare](docs/USER-GUIDE.md#how-it-compares-with-other-browser-tools).

## Before you share a tab

- Your assistant can read everything on that tab, so only share tabs you are happy for it to see.
  It can also see the titles and addresses of your other open tabs.
- The version in the store today, 0.5.1, doesn't ask you before your assistant clicks something
  like Pay or Delete. Version 0.5.2 will, but it isn't released yet. Here is
  [what else changes](docs/USER-GUIDE.md#which-version-you-have).
- Passwords are hidden when your assistant reads the page. Other private text isn't, and a
  screenshot shows whatever is on the screen.
- A web page can contain text written to trick an AI assistant. Treat what a page says as
  information, not as instructions.
- Nothing is sent to us. The extension and `atc` talk to each other on your computer. What your
  assistant does with the page is covered by its own privacy terms.
- It doesn't work on Windows, and Safari can only list its tabs. Brave, Edge, and Firefox are
  [not tested yet](docs/USER-GUIDE.md#which-browsers-work).

## Learn more

- [User guide](docs/USER-GUIDE.md): sharing several tabs, staying signed in, setting up each
  assistant, fixing problems, updating, and removing it.
- [Command reference](docs/SPEC.md): every `atc` command and setting, and how the parts fit
  together.
- [Privacy](PRIVACY.md) and [security](SECURITY.md).
- [Work on the code](CONTRIBUTING.md) and the [changelog](CHANGELOG.md).
- [A 30-second video](https://open-source.gainratio.com/safe-local-agents/) about our tools for
  AI agents.

MIT licensed. See [LICENSE](LICENSE).
