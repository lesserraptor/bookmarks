# Bookmark Share

A public bookmarks page — del.icio.us-style, self-hosted on GitHub Free with no server to run. Bookmarks are plain JSON files in this repository; a push-triggered GitHub Actions workflow validates them, builds a static page and an Atom feed, and deploys both to GitHub Pages.

- **Page:** https://lesserraptor.github.io/bookmarks/
- **Atom feed (1.0):** https://lesserraptor.github.io/bookmarks/feed.xml — subscribe in any RSS/Atom reader

## How it works

1. A Firefox MV3 extension popup captures the current tab's URL, title, note, and tags.
2. The extension writes the bookmark through the GitHub Contents API using a fine-grained personal access token (PAT) you enter yourself.
3. Each bookmark is one JSON file at `data/YYYY/MM/<uuid>.json` in this public repository.
4. A push to `main` that touches `data/`, `site/`, `scripts/`, or other build inputs triggers GitHub Actions (`.github/workflows/pages.yml`). The workflow runs `npm test`, builds `index.html` and `feed.xml` (the build fails on any invalid record), and deploys the output to GitHub Pages. It can also be run by hand via `workflow_dispatch`.

No server, no cron, no secrets in the repository, and no committed build output.

## Repository layout

```text
.
├── .github/workflows/pages.yml   # test, build, deploy to GitHub Pages
├── .gitignore                    # ignores _site/, dist/, node_modules/, *.zip, *.xpi
├── extension/
│   ├── manifest.json             # Firefox MV3 manifest (Gecko ID, permissions)
│   ├── lib/                      # schema.js (validation rules), github.js (Contents API client), settings.js (storage wrapper)
│   ├── popup/                    # popup.html, popup.js, popup.css
│   ├── options/                  # options.html, options.js, options.css
│   └── icons/                    # toolbar icons (16–128 px)
├── scripts/
│   ├── build.mjs                 # static site + Atom feed generator
│   ├── validate.mjs              # data/ validator
│   └── lib/                      # data loader, page/feed/HTML helpers
├── site/
│   ├── config.json               # title, description, author for page and feed
│   ├── index.template.html       # page template
│   ├── favicon.ico               # site favicon linked from the page head
│   ├── app.js                    # search, tag filter, sort
│   └── styles.css
├── test/                         # node:test suite, helpers, fixtures
├── data/                         # bookmark records, created on first save: data/YYYY/MM/<id>.json
├── package.json
└── README.md
```

## Bookmark record format

One JSON object per file, stored at `data/YYYY/MM/<id>.json` where `YYYY/MM` come from `created_at` in UTC and the filename is the bookmark's `id`.

```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "url": "https://example.com/page?x=1&y=2",
  "title": "Example page",
  "note": "Why this is worth keeping.",
  "tags": ["reference", "web dev"],
  "created_at": "2026-12-20T12:34:56.789Z",
  "updated_at": "2026-12-20T12:34:56.789Z"
}
```

Rules enforced by `extension/lib/schema.js` and `scripts/validate.mjs`:

- **Keys:** exactly `id`, `url`, `title`, `note`, `tags`, `created_at`, `updated_at` — all required, no unknown keys.
- **id:** lowercase UUID v4. The file path must match `created_at` and `id`.
- **url:** absolute `http://` or `https://` only, stored in canonical form (`new URL(url).href`), no embedded credentials, no whitespace or control characters, max 2048 characters.
- **title:** 1–300 characters, single line, no control characters or characters forbidden in XML.
- **note:** 0–2000 characters; may be empty.
- **tags:** at most 20 unique tags, each 1–50 characters, lowercase, trimmed, single-spaced, no commas.
- **created_at / updated_at:** canonical UTC ISO 8601 with milliseconds (`YYYY-MM-DDTHH:MM:SS.sssZ`), `updated_at` not earlier than `created_at`.
- **Files:** UTF-8 JSON, max 64 KiB. The validator rejects stray files (anything not at `data/YYYY/MM/<id>.json`) and symlinks.

## Local commands

Prerequisites: Node.js 24. There are no runtime dependencies, so no install step is needed.

| Command | What it does |
| --- | --- |
| `npm test` | Runs `node --test test/*.test.mjs` |
| `npm run validate` | Validates `data/` (`-- --data <dir>` to point elsewhere) |
| `npm run build` | Builds the site; requires `--base-url` (see below) |

Build into `_site/`:

```sh
node scripts/build.mjs --base-url https://lesserraptor.github.io/bookmarks --out _site
```

`--base-url` is required; `--data <dir>` defaults to `data/`, `--out <dir>` defaults to `_site/`. The build writes `index.html`, `feed.xml`, `app.js`, `styles.css`, and `favicon.ico` into the output directory (clearing it first). `_site/` is listed in `.gitignore` and never committed. The workflow passes the Pages base URL from `actions/configure-pages` to `--base-url`, so the deployed page and feed link back to https://lesserraptor.github.io/bookmarks/.

## GitHub setup

One-time configuration for the repository and Pages:

1. **Visibility:** make the repository **Public** (`lesserraptor/bookmarks`).
2. **Actions:** Settings → Actions → General → allow Actions and set Workflow permissions to **Read repository contents**.
3. **Pages:** Settings → Pages → Build and deployment → Source = **GitHub Actions**. Set this before the first push; otherwise the first deploy run fails. Also check that the `github-pages` environment has no required reviewers (Settings → Environments → `github-pages`), or the deploy will wait for approval.

### Fine-grained PAT

Create the token at GitHub → Settings → Developer settings → Fine-grained personal access tokens → Generate new token:

| Setting | Value |
| --- | --- |
| Repository access | Only select repositories → `lesserraptor/bookmarks` |
| Contents | **Read and write** |
| Metadata | **Read-only** (selected automatically) |
| All other permissions (Actions, Workflows, Administration, Pages, Secrets, …) | **No access** |
| Expiration | 90 days (or 30) |

Copy the token once and paste it into the extension's Options page. Never commit it or paste it in issues or pull requests. If it leaks, revoke it immediately in GitHub settings and create a replacement.

## Extension install and use

Requirements (`extension/manifest.json`):

- **Desktop Firefox 140+** (`browser_specific_settings.gecko.strict_min_version`).
- **Firefox for Android 142+** (`browser_specific_settings.gecko_android.strict_min_version`). The Android minimum is set separately; the desktop minimum is unaffected. The extension has no background script, so its MV3 code runs on Android as-is.

### Temporary load on desktop (development)

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on…** and select `extension/manifest.json`.
3. Pin the extension from the toolbar puzzle menu.
4. Open the extension's Options page — from the popup's **Open options** button, or `about:addons` → Bookmark Share → Options — and fill in:
   - Owner: `lesserraptor`
   - Repository: `bookmarks`
   - Branch: `main`
   - Token: the fine-grained PAT from above
5. Click **Save / Grant API access** and allow access to `https://api.github.com/*` in the Firefox prompt. If you decline the prompt, settings are not saved.
6. Visit any `http(s)` page, click the extension icon, edit Title, Note, and Tags, and click **Save bookmark**. The popup warns that the bookmark will be public, and rejects non-`http(s)` pages. On success it shows the created path (for example `Saved to data/2026/12/<id>.json`) and notes that the site and feed update shortly.
7. Verify the new file in the repository and check that the **Build and deploy bookmarks** workflow run (and Pages deploy) completed.

Notes:

- The token field is masked, and a saved token is never shown again; leave the field blank to keep it. **Clear settings** removes the stored owner, repository, branch, and token.
- Each save generates a new UUID, so an existing bookmark is never overwritten.
- A temporary add-on is removed when Firefox restarts; repeat the load step after a restart.

### Install on Android

Firefox for Android only runs signed extensions, so install a signed build — either from AMO or as a self-distributed `.xpi`.

**Listed on AMO (easiest, auto-updates):** install from [addons.mozilla.org/android](https://addons.mozilla.org/android), or in Firefox open the menu → **Add-ons/Extensions** and add Bookmark Share from there.

**Personal/permanent install via AMO "On your own" (unlisted, self-distributed):** works on desktop and Android.

1. Package the extension. `manifest.json` must sit at the ZIP root — archive the contents of `extension/`, not the `extension/` folder itself. From the repository root:

   ```sh
   mkdir -p dist
   (cd extension && zip -r ../dist/bookmark-share-0.1.0.zip manifest.json lib popup options icons)
   ```

   `dist/bookmark-share-0.1.0.zip` is the packaged artifact (ignored by git via `dist/` and `*.zip` in `.gitignore`) and can be uploaded to AMO directly.
2. In the [addons.mozilla.org developer hub](https://addons.mozilla.org/developers/), submit a new add-on and choose **On your own** (self-distributed / unlisted). Upload the ZIP and download the signed `.xpi` AMO returns.
3. Install the signed `.xpi`:
   - **Desktop:** open the `.xpi` link in Firefox and approve the install.
   - **Android:** copy the `.xpi` to the phone, then in Firefox open **Settings → About Firefox → tap the Firefox logo 5× → Settings → Install Extension from File**, select the `.xpi`, and tap **Add**. A desktop web page's automatic install prompt (`application/x-xpinstall`) does not work on Firefox for Android; use the file picker above.
   - Updating an unlisted add-on means downloading the newly signed `.xpi` and re-installing it.
4. Keep the Gecko ID `bookmark-share@lesserraptor.github.io` stable and bump the `version` in `extension/manifest.json` for each signed update.

**Temporary testing on Android (development):** enable USB debugging on the phone and **Remote debugging via USB** in Firefox for Android, then with [web-ext](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/) ≥7.12.0 and the phone connected over ADB:

```sh
web-ext run -t firefox-android --adb-device <serial> --firefox-apk org.mozilla.firefox
```

The temporary add-on disappears when Firefox restarts.

**AMO notes:**

- A privacy policy is required because the extension sends bookmark data and a token to GitHub.
- AMO reviews the `data_collection_permissions` declaration; keep it accurate (below).
- Bump `version` in `extension/manifest.json` for every submitted update.

Data collected, matching `data_collection_permissions.required` in `extension/manifest.json`: `browsingActivity` and `websiteContent` (the active tab's URL and title, and the title, note, and tags you enter in the popup) and `authenticationInfo` (your GitHub PAT). At your request — when you click **Save bookmark** — the extension sends the bookmark fields and token only to `https://api.github.com/*`, and stores settings and token in `storage.local`. Nothing else is collected or sent anywhere.

## Android share sheet with HTTP Shortcuts

To save links from other Android apps through the system **Share** sheet rather
than the Firefox toolbar popup, set up an HTTP Shortcuts shortcut that makes the
same GitHub Contents API request as the extension. Full setup instructions and
the before-execution script are in [`android-share/README.md`](android-share/README.md)
and [`android-share/before-execution.js`](android-share/before-execution.js).

## Operations and limits

- **Token rotation:** rotate the PAT before it expires, then update it in the extension's Options page and in the HTTP Shortcuts `github_token` global variable.
- **Backup:** mirror the repository with `git clone --mirror https://github.com/lesserraptor/bookmarks.git bookmark-backup.git`.
- **URL stability:** do not rename the repository; it changes the Pages and feed URLs.
- **Public by design:** all bookmark data and git history are permanently public. Deleted bookmarks remain in history, clones, caches, and readers.
- **Never store secrets:** do not save tokens, passwords, or authenticated/tokenized URLs as bookmarks (the validator also rejects URLs with embedded credentials).
- **Eventual updates:** a change appears only after the Action run, the Pages deploy, CDN cache refresh, and your reader's next poll.
- **Free plan limit:** on GitHub Free, the Pages site must be public.
- **Token blast radius:** the extension's PAT can add, modify, and delete repository files and assets, but it cannot modify workflows (no Workflows permission).
- **HTTP Shortcuts token storage:** the Android shortcut stores its PAT in HTTP Shortcuts' app storage. Enable **Treat value as secret** and **Exclude stored value from exports** on the `github_token` variable, and revoke the token if the phone is lost.

## Privacy and security

- Everything in this repository — bookmark records, edit history, and deleted files — is public.
- The extension stores your settings and PAT in Firefox's extension storage (`storage.local`), which is not encrypted. Anyone with access to your Firefox profile can read them. The HTTP Shortcuts setup similarly stores the PAT in the app's local storage; use the secret/exclude-from-exports options and revoke the token if the device is compromised.
- Scope the token to this single repository with the minimum permissions above, set a short expiry, and rotate it.
- If the token is exposed, revoke it in GitHub settings right away and create a new one.
- Do not bookmark private or sensitive URLs; they will be public and copied by feed readers and mirrors.
