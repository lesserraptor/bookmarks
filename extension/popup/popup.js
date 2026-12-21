import {
  LIMITS,
  buildRecord,
  deriveDataPath,
  parseTags,
  validateNote,
  validateTitle,
  validateUrl,
} from "../lib/schema.js";
import { putBookmark } from "../lib/github.js";

const API_ORIGIN = "https://api.github.com/*";
const SETTINGS_KEYS = Object.freeze(["owner", "repo", "branch", "token"]);
const MAX_DISPLAY_MESSAGE_LENGTH = 200;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;

const setupPanel = document.getElementById("setup-panel");
const setupMessage = document.getElementById("setup-message");
const openOptionsButton = document.getElementById("open-options");
const unsupportedPanel = document.getElementById("unsupported-panel");
const unsupportedMessage = document.getElementById("unsupported-message");
const form = document.getElementById("bookmark-form");
const urlInput = document.getElementById("url");
const titleInput = document.getElementById("title");
const titleError = document.getElementById("title-error");
const noteInput = document.getElementById("note");
const noteError = document.getElementById("note-error");
const tagsInput = document.getElementById("tags");
const tagsError = document.getElementById("tags-error");
const saveButton = document.getElementById("save");
const statusElement = document.getElementById("status");

const state = {
  settings: null,
  url: null,
  submitting: false,
  saved: false,
};

function setFieldError(element, message) {
  if (message === null) {
    element.hidden = true;
    element.textContent = "";
    return;
  }
  element.textContent = message;
  element.hidden = false;
}

function setStatus(message, variant) {
  if (message === null) {
    statusElement.hidden = true;
    statusElement.textContent = "";
    statusElement.className = "status";
    return;
  }
  statusElement.textContent = message;
  statusElement.className = `status status--${variant}`;
  statusElement.hidden = false;
}

function showOnly(panel) {
  setupPanel.hidden = panel !== "setup";
  unsupportedPanel.hidden = panel !== "unsupported";
  form.hidden = panel !== "form";
}

function showSetup(message) {
  setupMessage.textContent = message;
  showOnly("setup");
}

function showUnsupported(message) {
  unsupportedMessage.textContent = message;
  showOnly("unsupported");
}

function readSettings(stored) {
  if (stored === null || typeof stored !== "object") {
    return null;
  }
  const pick = (key) => (typeof stored[key] === "string" ? stored[key].trim() : "");
  const owner = pick("owner");
  const repo = pick("repo");
  const branch = pick("branch");
  const token = pick("token");
  if (owner.length === 0 || repo.length === 0 || branch.length === 0 || token.length === 0) {
    return null;
  }
  return { owner, repo, branch, token };
}

function initialTitle(tabTitle, url) {
  const fallback = new URL(url).hostname;
  const truncatedFallback = Array.from(fallback).slice(0, LIMITS.maxTitleLength).join("");
  if (typeof tabTitle !== "string") {
    return validateTitle(truncatedFallback).ok ? truncatedFallback : "Untitled";
  }
  const cleaned = tabTitle.replace(CONTROL_CHARS, " ").trim();
  const candidate = cleaned.length > 0 ? cleaned : fallback;
  const truncated = Array.from(candidate).slice(0, LIMITS.maxTitleLength).join("");
  if (validateTitle(truncated).ok) {
    return truncated;
  }
  return validateTitle(truncatedFallback).ok ? truncatedFallback : "Untitled";
}

function validateForm() {
  const titleResult = validateTitle(titleInput.value);
  const noteResult = validateNote(noteInput.value);
  const tagsResult = parseTags(tagsInput.value);

  setFieldError(titleError, titleResult.ok ? null : titleResult.error);
  setFieldError(noteError, noteResult.ok ? null : noteResult.error);
  setFieldError(tagsError, tagsResult.ok ? null : tagsResult.error);

  const valid = titleResult.ok && noteResult.ok && tagsResult.ok && state.url !== null;
  saveButton.disabled = !valid || state.submitting || state.saved;
  if (!valid) {
    return null;
  }
  return { title: titleResult.value, note: noteResult.value, tags: tagsResult.value };
}

function boundedMessage(value) {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length <= MAX_DISPLAY_MESSAGE_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_DISPLAY_MESSAGE_LENGTH)}…`;
}

function describeFailure(result) {
  const kind = result && typeof result.kind === "string" ? result.kind : "unknown";
  const message = boundedMessage(result && result.message);
  const detail = message.length > 0 ? `: ${message}` : "";

  switch (kind) {
    case "auth":
      return "Your token is invalid, expired, or revoked. Update it in options.";
    case "forbidden":
      return "Your token lacks Contents: write permission for this repository.";
    case "not-found":
      return "Repository not found. Check owner, repo, and branch in options and that your token can access the repository.";
    case "conflict":
      return "A bookmark at that path already exists, so nothing was overwritten. Save again to create a new bookmark id.";
    case "invalid":
      return `GitHub rejected the bookmark${detail}. Check the title, note, and tags.`;
    case "rate-limit": {
      const retryAfter = result && result.retryAfterSeconds;
      const wait =
        typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0
          ? ` Try again in ${Math.ceil(retryAfter)} seconds.`
          : " Try again later.";
      return `GitHub rate limit reached; nothing was saved.${wait}`;
    }
    case "server":
    case "timeout":
    case "network":
      return `Save outcome unknown (${kind}). The bookmark may or may not have been saved; check the repository before retrying.`;
    default: {
      const status = result && typeof result.status === "number" ? ` (status ${result.status})` : "";
      return `Save failed${status}${detail}. The outcome is unknown; check the repository before retrying.`;
    }
  }
}

async function handleOpenOptions() {
  try {
    await browser.runtime.openOptionsPage();
  } catch {
    setupMessage.textContent = "Could not open the options page. Open it from the browser's extensions list.";
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  if (state.submitting || state.saved || state.settings === null || state.url === null) {
    return;
  }
  const fields = validateForm();
  if (fields === null) {
    return;
  }

  let record;
  try {
    record = buildRecord(
      { url: state.url, title: fields.title, note: fields.note, tags: fields.tags },
      { id: crypto.randomUUID(), now: new Date() },
    );
  } catch (error) {
    setStatus(`Could not prepare bookmark: ${boundedMessage(error && error.message)}`, "error");
    return;
  }

  state.submitting = true;
  saveButton.disabled = true;
  setStatus("Saving…", "pending");

  let result;
  try {
    result = await putBookmark({
      fetchImpl: fetch,
      owner: state.settings.owner,
      repo: state.settings.repo,
      branch: state.settings.branch,
      token: state.settings.token,
      record,
    });
  } catch {
    state.submitting = false;
    saveButton.disabled = false;
    setStatus("Save outcome unknown (unexpected error). The bookmark may or may not have been saved; check the repository before retrying.", "error");
    return;
  }

  state.submitting = false;

  if (result && result.ok) {
    const reportedPath = typeof result.path === "string" && result.path.length > 0 ? result.path : deriveDataPath(record.created_at, record.id);
    const displayPath = reportedPath.startsWith("data/") ? reportedPath : `data/${reportedPath}`;
    state.saved = true;
    setStatus(`Saved to ${displayPath}\nSite and feed update shortly (minutes).`, "success");
    saveButton.disabled = true;
    return;
  }

  setStatus(describeFailure(result), "error");
  saveButton.disabled = false;
}

async function loadActiveTab() {
  let tab;
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    tab = tabs[0];
  } catch {
    showUnsupported("Could not read the active tab. Close the popup and try again.");
    return;
  }
  const urlResult = validateUrl(tab ? tab.url : undefined);
  if (!urlResult.ok) {
    showUnsupported("Only http and https pages can be bookmarked. This page is not supported.");
    return;
  }
  state.url = urlResult.value;
  urlInput.value = urlResult.value;
  titleInput.value = initialTitle(tab.title, urlResult.value);
  noteInput.value = "";
  tagsInput.value = "";
  showOnly("form");
  validateForm();
}

async function init() {
  let settings;
  let granted;
  try {
    const [stored, hasAccess] = await Promise.all([
      browser.storage.local.get(SETTINGS_KEYS),
      browser.permissions.contains({ origins: [API_ORIGIN] }),
    ]);
    settings = readSettings(stored);
    granted = hasAccess;
  } catch {
    showSetup("Could not read extension settings. Open options to configure Bookmark Share.");
    return;
  }
  if (settings === null) {
    showSetup("Setup needed: enter your GitHub owner, repository, branch, and token in options.");
    return;
  }
  if (!granted) {
    showSetup("Setup needed: grant Bookmark Share access to the GitHub API in options.");
    return;
  }
  state.settings = settings;
  await loadActiveTab();
}

form.addEventListener("submit", handleSubmit);
titleInput.addEventListener("input", validateForm);
noteInput.addEventListener("input", validateForm);
tagsInput.addEventListener("input", validateForm);
openOptionsButton.addEventListener("click", handleOpenOptions);
init();
