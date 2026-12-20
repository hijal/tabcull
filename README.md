# TabCull

Small Chrome extension for keeping browser tabs under control. It automatically closes duplicate tabs and groups open tabs by topic.

Built with Manifest V3 and Svelte 5.

## What it does

- **Auto-close duplicates:** Runs in the background (enabled by default). When a duplicate URL opens in the same window, it closes the new tab and switches back to the existing one. Trailing slashes and `#hash` fragments are ignored, and pinned or `chrome://` tabs are left alone.
- **Tidy & group tabs:** Sorts open tabs into colored Chrome tab groups based on domain and title rules, reusing any existing group with the same name.
- **Manual control:** Pause or resume auto-closing anytime from the popup, or run a manual cleanup with one click.

## Setup

```bash
npm install
npm run build
```

Then load it in Chrome:

1. Go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked** and select the generated `chrome-v1.1.0/` folder

Running `npm run build` bumps the patch version automatically (`chrome-v1.1.0`, `chrome-v1.1.1`, etc.) and keeps `public/manifest.json` and `package.json` in sync. To bump a minor or major version, update `public/manifest.json` before building.

## Editing categories

All category rules live in `src/lib/categories.js`. You can add domains (`linear.app`), path prefixes (`google.com/maps`), or title keywords, and use any Chrome tab group color (`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`).

## Commands

- `npm run dev` - preview the popup locally
- `npm run build` - build the next `chrome-vX.Y.Z/` folder
- `npm test` - run unit tests

## Permissions

Only uses `tabs`, `tabGroups`, and `storage` (to save the auto-close toggle and closed-tab count locally).
