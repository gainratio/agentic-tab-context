# Privacy policy: Agentic Tab Context

_Last updated: 2027-01-01_

Agentic Tab Context ("the extension") connects your browser to the `atc` program running on your own computer, so your coding assistant can work in a tab you choose.

> **Which version this describes.** This page describes version 0.6.0, which is not released yet. Version 0.5.1, the one in the Chrome Web Store and on npm today, is different in these ways:
>
> - It asks for access to all websites when you install it, and has no **Allow screenshots** step.
> - Your assistant can read a password if you clicked "Show password" before it first read the page.
> - In a browser on a Mac without the extension, your assistant can read tabs you never shared, if you turned on **Allow JavaScript from Apple Events**.
> - It can save a screenshot outside its own folder without `--allow-outside`, and keeps saved screenshots until you delete them.
> - It does not write an `audit.log`.
> - After `atc shutdown` the extension starts `atc` again within seconds.

## What the extension accesses

- **The titles and addresses of all your open tabs**, so you can pick one. Your assistant can see them too, also for tabs you haven't shared.
- **The content of a tab you share**, only while you share it, to read the page, click, type, take screenshots, and read that tab's console and network activity. Your assistant can't share a tab for you.
- **Optional site access**, requested per origin when you share a tab; screenshots need a separate explicit **Allow screenshots** click because Chrome's capture API requires all-sites access.

## Where it goes

- **Only to `atc` on the same computer**, over the browser's native messaging channel. The extension makes no web requests of its own, with one exception. While **Keep this tab signed in** is on, it asks the website in that tab for the same address again once a minute, so that the site doesn't log you out. That request goes only to that website.
- Nothing is sent to us or to any third party. There is no analytics, tracking or advertising.
- What your coding assistant does with information you let it read is governed by that assistant's own terms.

## What is stored

- A random identifier for this browser profile is kept in local extension storage. The list of tabs you shared uses session storage and does not survive a browser restart.
- No page content is persisted to extension storage. While a tab is shared, the page keeps bounded in-memory console and network buffers (up to 500 entries per kind). Unsharing the tab or navigation clears these buffers and stops that capture session.
- `atc` keeps a list of the tabs you shared in `state.json`, with each tab's title and address. Parts of an address that look like a secret, such as the value after `token=`, are taken out first. Closed tabs older than 24 hours are cleared from the list when `atc` starts or you share another tab.
- Passwords and one-time codes in their fields are left out when your assistant reads the page, also after someone clicked "Show password". This works when the page calls the field a password or a code somewhere: in its type, name, label, or the words in front of it. Other returned page content and logs can contain sensitive information. The local atc program stores screenshots and managed-browser profiles under `ATC_HOME`. A screenshot in the managed `screenshots/` folder is deleted once it is 24 hours old, the next time `atc` starts or takes a screenshot. `--out` paths outside that folder require `--allow-outside` and are kept until you remove them. Removing the extension does not delete those files.
- `daemon.log` keeps the name and time of each command, whether it worked, and how long it took. If `atc` crashes, it keeps the crash message too. `atc` never clears this file. You can delete it.
- `audit.log` keeps what your assistant did: the time, the kind of action, the website's name, the button or field it asked for, how it ended, and whether you allowed it. It never records typed values, what the page shows, or full addresses. `atc` never clears this file. You can delete it.

## Your control

- Remove the extension at any time from your browser's extensions page.
- Stop sharing a tab at any time in the **Shared Tabs** side panel. The tab stays open.
- Run `atc shutdown` to stop the local program. It stays stopped until you or your assistant run an `atc` command again.

## Contact

https://github.com/gainratio/agentic-tab-context/issues
