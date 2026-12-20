# TabCull

Small Chrome extension for keeping browser tabs under control. It automatically closes duplicate tabs and groups open tabs by website.

Built with Manifest V3 and Svelte 5.

## What it does

- **Auto-close duplicates:** Runs in the background (enabled by default). When a duplicate URL opens in the same window, it closes the new tab and switches back to the existing one. Trailing slashes and `#hash` fragments are ignored, and pinned or `chrome://` tabs are left alone.
- **Tidy & group tabs:** Groups open tabs automatically by root domain (`github.com`, `google.com`, `daraz.com.bd`, `localhost`, etc.) with no hardcoded site lists. Only sites with 2 or more open tabs get grouped so single tabs stay ungrouped, and existing groups with the same name are reused.
- **Manual control:** Pause or resume auto-closing anytime from the popup, or run a manual cleanup with one click.

## Setup

```bash
npm install
npm run build
```

Then load it in Chrome:

1. Go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked** and select the generated `chrome-vX.Y.Z/` folder

Running `npm run build` bumps the patch version automatically (`chrome-v1.1.0`, `chrome-v1.1.1`, etc.) and keeps `public/manifest.json` and `package.json` in sync. To bump a minor or major version, update `public/manifest.json` before building.

## Commands

- `npm run dev` - preview the popup locally
- `npm run build` - build the next `chrome-vX.Y.Z/` folder
- `npm test` - run unit tests

## Permissions

Only uses `tabs`, `tabGroups`, and `storage` (to save the auto-close toggle and closed-tab count locally).
