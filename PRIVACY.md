# Privacy policy: Agentic Tab Context

_Last updated: 2027-01-01_

Agentic Tab Context ("the extension") connects your browser to the `atc` program running on your own computer, so your coding assistant can work in a tab you choose.

> **Which version this describes.** This page describes version 0.5.2, which is not released yet. Version 0.5.1, the one in the Chrome Web Store and on npm today, is different in these ways: it asks for access to all websites when you install it, it has no **Allow screenshots** step, it can save a screenshot outside its own folder without `--allow-outside`, it keeps saved screenshots until you delete them, and it does not write an `audit.log`.

## What the extension accesses

- **Your open tabs' titles and addresses**, so `atc` can show them and you can pick one.
- **The content of a tab you or your assistant bind**, only while bound, to read the page, click, type, take screenshots, and read that tab's console and network activity.
- **Optional site access**, requested per origin when you share a tab; screenshots need a separate explicit **Allow screenshots** click because Chrome's capture API requires all-sites access.

## Where it goes

- **Only to `atc` on the same computer**, over the browser's native messaging channel. The extension makes no web requests of its own, with one exception. While **Keep this tab signed in** is on, it asks the website in that tab for the same address again once a minute, so that the site doesn't log you out. That request goes only to that website.
- Nothing is sent to us or to any third party. There is no analytics, tracking or advertising.
- What your coding assistant does with information you let it read is governed by that assistant's own terms.

## What is stored

- A random identifier for this browser profile is kept in local extension storage. Watched tab identifiers use session storage and do not survive a browser restart.
- No page content is persisted to extension storage. While bound, the page keeps bounded in-memory console and network buffers (up to 500 entries per kind). Unwatch, closing the atc context, or navigation clears these buffers and stops that capture session.
- `atc` keeps a list of the tabs you shared in `state.json`, with each tab's title and address. Parts of an address that look like a secret, such as the value after `token=`, are taken out first. Closed tabs older than 24 hours are cleared from the list when `atc` starts or you share another tab.
- Passwords in password fields are left out when your assistant reads the page, unless someone clicked "Show password" before the first read. Other returned page content and logs can contain sensitive information. The local atc program stores screenshots and managed-browser profiles under `ATC_HOME`. A screenshot in the managed `screenshots/` folder is deleted once it is 24 hours old, the next time `atc` starts or takes a screenshot. `--out` paths outside that folder require `--allow-outside` and are kept until you remove them. Removing the extension does not delete those files.
- `daemon.log` keeps the name and time of each command, whether it worked, and how long it took. If `atc` crashes, it keeps the crash message too. `atc` never clears this file. You can delete it.
- A sanitized `audit.log` records workspace/context ids, operation and risk/effect metadata, host/source, and confirmation ids. It never records typed values, page text, or raw URLs.

## Your control

- Remove the extension at any time from your browser's extensions page.
- Run `atc shutdown` to stop the local program.

## Contact

https://github.com/gainratio/agentic-tab-context/issues
