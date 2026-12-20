# TabCull

Chrome extension that automatically closes duplicate tabs. There are no buttons or settings: install it and it runs on its own.

## How it works

- When you open a tab whose URL is already open in the same window, TabCull closes the new tab. If the new tab was in front, it switches you to the existing one.
- When it is installed and each time Chrome starts, it also closes duplicates that are already open.
- URLs that differ only by a `#hash` or a trailing `/` count as the same page. A different `?query` (for example `?v=111` and `?v=222`) counts as a different page.
- Pinned tabs and browser pages such as `chrome://` are never closed.
- Tabs in different windows are not compared.

## Install

1. Go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked** and select the `extension/` folder

No build step is needed. After changing the code, click the reload icon on the TabCull card in `chrome://extensions`.

## Tests

```bash
npm test
```

## Permissions

Only `tabs`. Nothing is sent anywhere.
