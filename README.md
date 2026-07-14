# ADHD Stop — Focus Blocker

A dead-simple Chrome extension that blocks the websites you open on autopilot, so you stop mindlessly scrolling.

Click the toolbar button to **arm** it. When it's on, visiting any site on your block list shows a blank page with a reminder you wrote yourself — instead of the endless feed you reflexively typed in.

No accounts, no tracking, no servers. Everything lives in your browser.

## Features

- **One-click toggle** — arm/disarm blocking straight from the toolbar button. A red **ON** badge shows when it's active.
- **Custom block list** — add or remove domains from the options page. Blocking a domain also covers its subdomains (e.g. `youtube.com` catches `m.youtube.com`).
- **Your own reminder** — set the message shown on the blocked page. Defaults to a gentle *"Please don't get distracted."*
- **Timed breaks** — the block page has a **Take a break** button that unblocks *just that one site* for a set duration (default 5 min, editable). A floating countdown sits in the bottom-right with an **End** button to stop early, the page gradually turns grayscale as the break runs down, and once time's up a dimming layer fades in — harder and harder to read, but never a hard cutoff. Closing the tab or navigating to another site ends the break immediately; reloading or clicking around within the site keeps it running.
- **Fully local** — uses Chrome's `declarativeNetRequest` and local storage. Nothing leaves your machine.

## Install (from source)

Until it's on the Chrome Web Store, load it unpacked:

1. Download or clone this repo:
   ```bash
   git clone https://github.com/korhanes/adhd-stop.git
   ```
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select the **`src`** folder inside this repo.

The <img src="src/icons/icon16.png" width="14" height="14" alt=""> icon appears in your toolbar.

## Usage

- **Turn blocking on/off** — click the toolbar button. Red **ON** badge = active.
- **Manage your block list & message** — right-click the button → **Options** (or find it on `chrome://extensions` → *Details* → *Extension options*).
  - Type a domain like `reddit.com` and click **Add**.
  - Click **Remove** next to any domain to drop it.
  - Edit the reminder message; it saves automatically.

## How it works

| File | Role |
| --- | --- |
| `src/manifest.json` | Manifest V3 config, permissions, entry points. |
| `src/background.js` | Service worker. Owns the on/off state and rewrites the redirect rules whenever the state or block list changes. |
| `src/blocked.html` / `blocked.js` | The page shown in place of a blocked site; renders your custom message and the "Take a break" button. |
| `src/overlay.html` *(none)* / `overlay.js` / `overlay.css` | Content script injected on every page; draws the break countdown, grayscale ramp, and dimming layer. |
| `src/options.html` / `options.js` | Settings UI for the block list, message, and break length. |
| `src/icons/` | Toolbar icons. |

Settings live in `chrome.storage.local` (`enabled`, `domains`, `message`, `breakMinutes`). Active breaks live in `chrome.storage.session` (`{ domain: endTimeMs }`), so they survive the service worker sleeping but reset when the browser closes. Blocking is done with dynamic `declarativeNetRequest` rules that redirect `main_frame` navigations for listed domains to the local `blocked.html`; starting a break drops that domain's rule and sets a `chrome.alarms` timer to restore it when the break ends.

## Contributing

Issues and PRs welcome. This is intentionally small and dependency-free — no build step, no framework. Edit the files in `src/`, reload the extension on `chrome://extensions`, and you're testing.

## License

[MIT](LICENSE)
