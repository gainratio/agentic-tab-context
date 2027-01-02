# Agentic Tab Context

A tool that lets your coding assistant use the browser tab you already have open, still logged in as you. For Claude Code and Codex.

**[Add it to Chrome](https://chromewebstore.google.com/detail/agentic-tab-context/bdjnjipgnacnpgomkcbabgabejmjkllb)** · **[User guide](docs/USER-GUIDE.md)** · **[npm](https://www.npmjs.com/package/agentic-tab-context)**

You are logged in to a website and something on the page is broken. You ask Claude Code or Codex to
look. It often opens its own empty browser, where it isn't logged in, so it can't see what you see.

With Agentic Tab Context, your assistant uses your tab instead. You add a browser extension and
click it on the page you want help with. Your assistant can then read that page, click, type, and
take a screenshot, still logged in as you. It is free, and it runs on macOS and Linux.

![Save does nothing on a settings page. After the tab is shared, the assistant reads it without the password, finds the error in the console, fixes the field, and saves.](docs/assets/live-demo.gif)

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

## Before you share a tab

- Your assistant can read everything on that tab, so only share tabs you are happy for it to see.
- It can also see the titles and addresses of your other open tabs. In a browser with the extension,
  it can't read or change them until you share them.
- Nothing asks you before your assistant clicks something like Pay or Delete. It just clicks, so
  watch what it does.
- Passwords are hidden when your assistant reads the page, unless you had already clicked "Show
  password".
- To stop sharing, click the extension, choose **Open shared tabs**, and untick the tab. It stays
  open in your browser.
- Nothing is sent to us. The extension and `atc` talk to each other on your computer. What your
  assistant does with the page is covered by its own privacy terms.

## When to use it

Use it when you want help with a page that is already open in your browser. It helps most with
pages you have to log in to, half-filled forms, and sites on your own computer.

If you want automated browser tests or scripts, use Playwright. If you want to find out why a page
is slow, use Chrome DevTools for agents. Here is
[how they compare](docs/USER-GUIDE.md#how-it-compares-with-other-browser-tools).

## What it does not do

- It doesn't work on Windows, and in Safari it can only list your tabs.
- Brave, Edge, and Firefox are [not tested yet](docs/USER-GUIDE.md#which-browsers-work). Neither is
  Antigravity, though `atc setup` adds the skill for it.
- It hides passwords, but no other private text. A screenshot shows everything visible in that tab.
- It can't tell when a page lies. A web page can contain text written to trick your assistant, so
  treat what a page says as information, not as instructions.

## Learn more

- [User guide](docs/USER-GUIDE.md): sharing several tabs, staying signed in, setting up each
  assistant, fixing problems, updating, and removing it.
- [Command reference](docs/SPEC.md): every `atc` command and setting, and how the parts fit
  together.
- [Privacy](PRIVACY.md) and [security](SECURITY.md).
- [Work on the code](CONTRIBUTING.md) and the [changelog](CHANGELOG.md).

MIT licensed. See [LICENSE](LICENSE).
