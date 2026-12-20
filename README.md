# TabCull

Small Chrome extension for keeping browser tabs under control. It automatically closes duplicate tabs, groups tabs by website, and gives you a vertical panel to browse them.

Built with Manifest V3 and Svelte 5.

## What it does

- **Auto-group by website:** When you open 2 or more tabs on the same site (like `facebook.com/hijal`, `facebook.com/settings`, or multiple `github.com` profiles), TabCull groups them automatically under a clean site name (`Facebook`, `Github`, `Daraz`, etc.). Single-tab sites stay ungrouped.
- **Vertical tab groups & hover preview:** Works in both the extension popup and Chrome's persistent Side Panel. Collapse any group to keep things tidy, hover over a collapsed group to peek at its tabs vertically by page title, and hover over any tab to reveal its full URL (truncated otherwise).
- **Auto-close duplicates:** Runs in the background (enabled by default). When a duplicate URL opens in the same window, it closes the new tab and switches back to the existing one. Trailing slashes and `#hash` fragments are ignored, and pinned or `chrome://` tabs are left alone.
- **Pause anytime:** Toggle auto-group or auto-dedup on/off from the popup or Side Panel whenever you want.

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

- `npm run dev` - preview the UI locally
- `npm run build` - build the next `chrome-vX.Y.Z/` folder
- `npm test` - run unit tests

## Permissions

Only uses `tabs`, `tabGroups`, `storage`, and `sidePanel` (all local, no external requests).
