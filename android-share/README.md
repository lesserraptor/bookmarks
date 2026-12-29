# Android share sheet with HTTP Shortcuts

This setup saves bookmarks from any Android app's **Share** sheet, not just the
current tab in Firefox. It uses [HTTP Shortcuts](https://http-shortcuts.rmy.ch/)
to call the same GitHub Contents API endpoint as the Firefox extension, so there
is no server or Worker to run.

## Requirements

- Android phone with **HTTP Shortcuts** installed (Play Store or F-Droid).
- A fine-grained GitHub PAT for `lesserraptor/bookmarks` with **Contents: Read
  and write**. A separate token just for the phone is recommended so it can be
  revoked independently.
- Android 11 or newer for direct share-sheet access. On older versions, share
  to HTTP Shortcuts and then pick the shortcut.

## 1. Create the global variables

In HTTP Shortcuts, open the three-dot menu and choose **Global Variables**.
Create three variables, all of type **Static Variable**:

| Name | Value | Settings |
| --- | --- | --- |
| `github_token` | Paste the fine-grained PAT | Tick **Treat value as secret** and **Exclude stored value from exports**. Do **not** tick **Allow Receiving Value from Share Dialog**. |
| `shared_text` | Leave blank | Tick **Allow Receiving Value from Share Dialog** and choose **text**. |
| `shared_title` | Leave blank | Tick **Allow Receiving Value from Share Dialog** and choose **title/subject**. |

`shared_text` and `shared_title` are temporary placeholders for the text and
title supplied by Android's share sheet. They are not saved after the shortcut
finishes. `github_token` is the permanent token used by the request.

## 2. Create the HTTP Shortcut

Create a regular **HTTP Shortcut** named something like **Save bookmark**.

### Request

- **Method:** `PUT`
- **URL:**

  ```text
  https://api.github.com/repos/lesserraptor/bookmarks/contents/data/{{year}}/{{month}}/{{id}}.json
  ```

  The double-braced names are local variables filled by the script below.

### Request Headers

| Header | Value |
| --- | --- |
| `Accept` | `application/vnd.github+json` |
| `Authorization` | `Bearer {github_token}` |
| `X-GitHub-Api-Version` | `2022-11-28` |

Use single braces for the global token variable, and insert it with the `{}`
variable picker rather than typing it as literal text.

### Request Body / Parameters

- **Request Body Type:** `Custom Text`
- **Content-Type:** `application/json`
- **Request body:**

  ```json
  {
    "message": "Add bookmark {{id}}",
    "content": "{{content}}",
    "branch": "main"
  }
  ```

### Scripting

Open the **Scripting** section and paste the entire contents of
[`before-execution.js`](before-execution.js) into **Run before Execution**.

Do not use the app-wide **Global Scripting** setting for this. The shortcut's
before-execution script:

1. Extracts the first `http(s)` URL from the shared text and canonicalizes it.
2. Derives a clean title from the shared title, leftover shared text, or the
   website hostname.
3. Prompts for comma-separated tags and a multiline note. Canceling either
   prompt aborts the save.
4. Generates the UUID and UTC timestamps, builds the JSON record, and
   base64-encodes it.
5. Sets the local variables `id`, `year`, `month`, and `content` used by the
   URL and request body.

### Trigger and response

- In **Trigger & Execution Settings**, enable **Direct Share target** so the
  shortcut appears in Android's share sheet.
- In **Response Handling**, set **On Success** to a short message or toast such
  as `Bookmark saved`. For **On Failure**, showing the response is useful while
  setting up because GitHub returns validation details in its error body.

Save the shortcut.

## 3. Use it

In any app, tap **Share → Save bookmark**. Enter optional tags (comma-separated)
and an optional note, then let the request finish. A bookmark record is written
to `data/YYYY/MM/<uuid>.json`, the bookmarks workflow rebuilds the site/feed, and
the blog rebuild is dispatched.

Notes:

- Tags are trimmed, lowercased, deduplicated, and validated (50 characters max
  per tag, 20 tags max). Notes are limited to 2000 characters.
- A YouTube bookmark tagged `music` generates a blog music entry unless that
  video ID is already present in the blog's hand-written `_music` collection, in
  which case the hand-written entry takes precedence.
- If the phone is lost or the token leaks, revoke the token in GitHub settings
  and create a replacement.

## Troubleshooting

- **`URL is not defined`:** the script uses a pure-JavaScript URL parser because
  HTTP Shortcuts does not provide the browser `URL` constructor. Make sure the
  current `before-execution.js` is pasted in.
- **`401 Bad credentials`:** the token was missing, expired, revoked, copied
  with whitespace, or the header is malformed. Verify the header is
  `Authorization` = `Bearer {github_token}` with single braces, confirm
  `github_token` is not marked as receiving values from the share dialog,
  and test the token independently with `curl` if needed.
- **`422` validation error:** GitHub rejected the record. Check the response
  body for the field error, and confirm tags/note/title are within the limits
  listed above and that the latest script is installed.
- **Shortcut does not appear in the share sheet:** enable **Direct Share
  target** in the shortcut's Trigger & Execution Settings. On older Android
  versions, share to **HTTP Shortcuts** and pick **Save bookmark** manually.
