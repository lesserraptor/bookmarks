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
│   ├── lib/                      # schema.js (validation rules), github.js (Contents API client)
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

`--base-url` is required; `--data <dir>` defaults to `data/`, `--out <dir>` defaults to `_site/`. The build writes `index.html`, `feed.xml`, `app.js`, and `styles.css` into the output directory (clearing it first). `_site/` is listed in `.gitignore` and never committed. The workflow passes the Pages base URL from `actions/configure-pages` to `--base-url`, so the deployed page and feed link back to https://lesserraptor.github.io/bookmarks/.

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

The extension is not prebuilt; load it from source. It targets Firefox 140+ (`extension/manifest.json`).

### Temporary load (development)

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

### Permanent install (optional)

Firefox release builds only run signed extensions. To install permanently:

1. Zip the contents of `extension/` as an `.xpi` and sign it through the [addons.mozilla.org developer hub](https://addons.mozilla.org/developers/) as **unlisted** ("On your own" / self-distributed).
2. Install the signed `.xpi`.
3. Keep the Gecko ID `bookmark-share@lesserraptor.github.io` stable and bump the `version` in `extension/manifest.json` for each signed update.

Data collected, matching the manifest's `data_collection_permissions`: the active tab's URL and title (browsing activity, website content), the bookmark records you create (bookmark info), and your GitHub token (authentication info). The extension sends the bookmark fields and token only to `https://api.github.com/*` when you click **Save bookmark**, and stores settings and token in `storage.local`. Nothing is sent anywhere else.

## Operations and limits

- **Token rotation:** rotate the PAT before it expires, then update it in the extension's Options page.
- **Backup:** mirror the repository with `git clone --mirror https://github.com/lesserraptor/bookmarks.git bookmark-backup.git`.
- **URL stability:** do not rename the repository; it changes the Pages and feed URLs.
- **Public by design:** all bookmark data and git history are permanently public. Deleted bookmarks remain in history, clones, caches, and readers.
- **Never store secrets:** do not save tokens, passwords, or authenticated/tokenized URLs as bookmarks (the validator also rejects URLs with embedded credentials).
- **Eventual updates:** a change appears only after the Action run, the Pages deploy, CDN cache refresh, and your reader's next poll.
- **Free plan limit:** on GitHub Free, the Pages site must be public.
- **Token blast radius:** the extension's PAT can add, modify, and delete repository files and assets, but it cannot modify workflows (no Workflows permission).

## Privacy and security

- Everything in this repository — bookmark records, edit history, and deleted files — is public.
- The extension stores your settings and PAT in Firefox's extension storage (`storage.local`), which is not encrypted. Anyone with access to your Firefox profile can read them.
- Scope the token to this single repository with the minimum permissions above, set a short expiry, and rotate it.
- If the token is exposed, revoke it in GitHub settings right away and create a new one.
- Do not bookmark private or sensitive URLs; they will be public and copied by feed readers and mirrors.
