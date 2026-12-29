// Paste this into HTTP Shortcuts > shortcut editor > Scripting >
// "Run before Execution".
//
// Expected global variables:
//   shared_text  - shared text/URL, with Allow Receiving Value from Share Dialog
//   shared_title - shared title/subject, with Allow Receiving Value from Share Dialog
//   github_token - fine-grained GitHub PAT used in the Authorization header
//
// The request URL and body use these local variables:
//   {{year}}, {{month}}, {{id}}, {{content}}

function canonicalizeHttpUrl(value) {
  const input = String(value || "").trim();
  if (/[\s\u0000-\u001f\u007f]/.test(input)) {
    throw new Error("URL contains whitespace or control characters");
  }
  const match = input.match(/^(https?):\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i);
  if (!match) {
    throw new Error("URL must start with http:// or https://");
  }
  const scheme = match[1].toLowerCase();
  const authority = match[2];
  let path = match[3] || "";
  const query = match[4] || "";
  const hash = match[5] || "";
  if (authority.indexOf("@") !== -1) {
    throw new Error("URL must not contain credentials");
  }
  let host = "";
  let port = "";
  if (authority.charAt(0) === "[") {
    const end = authority.indexOf("]");
    if (end === -1) throw new Error("Invalid IPv6 host");
    host = authority.slice(0, end + 1).toLowerCase();
    if (authority.charAt(end + 1) === ":") {
      port = authority.slice(end + 2);
    } else if (end + 1 !== authority.length) {
      throw new Error("Invalid host");
    }
  } else {
    const colon = authority.lastIndexOf(":");
    if (colon !== -1) {
      host = authority.slice(0, colon);
      port = authority.slice(colon + 1);
    } else {
      host = authority;
    }
    host = host.toLowerCase();
  }
  if (!host || /[\s\/?#@\[\]]/.test(host)) {
    throw new Error("Invalid host");
  }
  if (port !== "") {
    if (!/^\d+$/.test(port) || Number(port) > 65535) {
      throw new Error("Invalid port");
    }
    port = String(Number(port));
    if ((scheme === "http" && port === "80") || (scheme === "https" && port === "443")) {
      port = "";
    }
  }
  if (!path) {
    path = "/";
  }
  const parts = path.split("/");
  const normalized = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === ".") {
      if (i === parts.length - 1) normalized.push("");
      continue;
    }
    if (part === "..") {
      if (normalized.length > 1) normalized.pop();
      if (i === parts.length - 1) normalized.push("");
      continue;
    }
    normalized.push(part);
  }
  path = normalized.join("/");
  if (path.charAt(0) !== "/") path = "/" + path;
  const result = scheme + "://" + host + (port ? ":" + port : "") + path + query + hash;
  if (result.length > 2048) {
    throw new Error("URL is too long");
  }
  return result;
}

function normalizeTags(input) {
  const tags = [];
  const seen = {};
  const pieces = String(input || "").split(",");
  for (let i = 0; i < pieces.length; i++) {
    const tag = pieces[i].trim().toLowerCase().replace(/\s+/g, " ");
    if (!tag) continue;
    if (/[\u0000-\u001f\u007f-\u009f]/.test(tag)) {
      throw new Error("Tags cannot contain control characters");
    }
    if (Array.from(tag).length > 50) {
      throw new Error('Tag "' + tag + '" is longer than 50 characters');
    }
    if (Object.prototype.hasOwnProperty.call(seen, tag)) continue;
    seen[tag] = true;
    tags.push(tag);
  }
  if (tags.length > 20) {
    throw new Error("Use at most 20 tags");
  }
  return tags;
}

const sharedText = String(getVariable("shared_text") || "");
const match = sharedText.match(/https?:\/\/[^\s<>"']+/i);
if (!match) {
  showDialog("No URL found in the shared text.");
  abort();
  throw new Error("No URL found");
}

let url;
try {
  url = canonicalizeHttpUrl(match[0].replace(/[),.;!?]+$/, ""));
} catch (error) {
  showDialog("Invalid link: " + error.message);
  abort();
  throw error;
}

let title = String(getVariable("shared_title") || "").trim();
if (!title) {
  title = sharedText.replace(match[0], "").trim();
}
if (!title) {
  const hostMatch = url.match(/^https?:\/\/([^\/?#]+)/i);
  title = hostMatch ? hostMatch[1].replace(/^www\./i, "") : "Untitled";
}
title = title
  .replace(/[\u0000-\u001f\u007f]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();
title = Array.from(title).slice(0, 300).join("") || "Untitled";

const tagsInput = prompt("Tags (comma separated, optional)", "");
if (tagsInput === null) {
  abort();
  throw new Error("Cancelled");
}
let tags;
try {
  tags = normalizeTags(tagsInput);
} catch (error) {
  showDialog(error.message);
  abort();
  throw error;
}

const noteInput = prompt("Note (optional)", "", { multiline: true });
if (noteInput === null) {
  abort();
  throw new Error("Cancelled");
}
const note = String(noteInput).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
if (Array.from(note).length > 2000) {
  showDialog("Note must be 2000 characters or fewer.");
  abort();
  throw new Error("Note too long");
}

const id = uuidv4();
const now = new Date().toISOString();
const record = {
  id: id,
  url: url,
  title: title,
  note: note,
  tags: tags,
  created_at: now,
  updated_at: now
};

setVariable("id", id);
setVariable("year", now.slice(0, 4));
setVariable("month", now.slice(5, 7));
setVariable("content", base64encode(JSON.stringify(record, null, 2) + "\n"));
