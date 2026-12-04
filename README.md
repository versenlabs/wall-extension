# The Wall — browser companion

A Chrome extension that enforces [The Wall for Windows](https://github.com/versenlabs/wall-desktop)
inside the browser:

- **Walled sites** get a block page with a STARE button. The stare happens in the desktop
  app; once it opens the site, the block page returns you to where you were.
- **Open tabs** are swept: when an unlock runs out, a tab already on that site is walled
  within about 30 seconds. The hosts file alone can't do that.
- **Filter**: searches containing your keywords, and adult sites, are walled with no way
  through. A keyword counts in a site's name or in what you searched for, not in an
  article that merely mentions it.

Works in Chrome, Edge, Brave and other Chromium browsers. It needs The Wall for Windows
running on the same computer; without it, the extension blocks nothing on its own,
except the filter, which keeps the last list the app sent.

## Install

1. Download `wall-extension-<version>.zip` from the
   [Releases page](https://github.com/versenlabs/wall-extension/releases) and unzip it
   somewhere it can stay.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.

## Privacy

- It talks to the desktop app at `127.0.0.1:8737`, on your own computer.
- With the adult filter on, it asks AdGuard's public family DNS resolver
  (`family.adguard-dns.com`) whether a hostname is adult. Only the hostname is sent,
  and each answer is cached for a day.
- Nothing else leaves the browser. No analytics, no account. Full policy: [PRIVACY.md](PRIVACY.md).

## Permissions

| Permission | Why |
|---|---|
| `tabs` | Send a walled tab to the block page, and sweep open tabs |
| `webNavigation` | Catch a walled site before it loads, including in-page navigation |
| `alarms` | Check with the desktop app every 30 seconds |
| `storage` | Remember the filter and the last state between restarts |
| `127.0.0.1:8737` | The desktop app |
| `family.adguard-dns.com` | The adult-site check |

## Tests

The filter's tests live in wall-desktop (`tests/filter-test.js`). Clone this repo next to
`wall-desktop` as `wall-extension` and run them from there.

## License

GPL-3.0-or-later. See `LICENSE`.
