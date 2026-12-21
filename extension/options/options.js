import { DEFAULT_BRANCH, SETTINGS_KEYS, normalizeAndValidateSettings } from "../lib/settings.js";

const API_ORIGIN = "https://api.github.com/*";

const form = document.getElementById("settings-form");
const ownerInput = document.getElementById("owner");
const repoInput = document.getElementById("repo");
const branchInput = document.getElementById("branch");
const tokenInput = document.getElementById("token");
const ownerError = document.getElementById("owner-error");
const repoError = document.getElementById("repo-error");
const branchError = document.getElementById("branch-error");
const tokenError = document.getElementById("token-error");
const tokenState = document.getElementById("token-state");
const saveButton = document.getElementById("save");
const clearButton = document.getElementById("clear");
const statusElement = document.getElementById("status");
const permissionElement = document.getElementById("permission");

const state = {
  tokenSaved: false,
  saving: false,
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

function updateTokenState() {
  if (state.tokenSaved) {
    tokenInput.placeholder = "Token saved — enter a new token to replace it";
    tokenState.textContent = "A token is saved. It is not shown again; leave blank to keep it.";
    return;
  }
  tokenInput.placeholder = "GitHub fine-grained personal access token";
  tokenState.textContent = "No token saved.";
}

function validateInputs() {
  const result = normalizeAndValidateSettings(
    {
      owner: ownerInput.value,
      repo: repoInput.value,
      branch: branchInput.value,
      token: tokenInput.value,
    },
    { existingToken: state.tokenSaved },
  );

  setFieldError(ownerError, result.errors.owner);
  setFieldError(repoError, result.errors.repo);
  setFieldError(branchError, result.errors.branch);
  setFieldError(tokenError, result.errors.token);

  return result.values;
}

async function refreshPermissionState() {
  try {
    const granted = await browser.permissions.contains({ origins: [API_ORIGIN] });
    if (granted) {
      permissionElement.textContent = "API access: granted for https://api.github.com/*.";
      permissionElement.className = "permission permission--granted";
    } else {
      permissionElement.textContent = "API access: not granted. Click Save / Grant API access to request it.";
      permissionElement.className = "permission permission--missing";
    }
  } catch {
    permissionElement.textContent = "API access: could not determine permission status.";
    permissionElement.className = "permission";
  }
}

async function handleSave(event) {
  event.preventDefault();
  if (state.saving) {
    return;
  }
  const values = validateInputs();
  if (values === null) {
    setStatus("Fix the highlighted fields before saving.", "error");
    return;
  }

  state.saving = true;
  saveButton.disabled = true;
  setStatus(null, "success");

  try {
    const granted = await browser.permissions.request({ origins: [API_ORIGIN] });
    if (!granted) {
      setStatus("API access was not granted, so settings were not saved. Click Save / Grant API access again and allow access to api.github.com.", "error");
      return;
    }
    const toStore = { owner: values.owner, repo: values.repo, branch: values.branch };
    if (values.token !== null) {
      toStore.token = values.token;
      state.tokenSaved = true;
    }
    await browser.storage.local.set(toStore);
    tokenInput.value = "";
    updateTokenState();
    setStatus("Settings saved and API access granted.", "success");
  } catch {
    setStatus("Could not save settings. Check the extension's permissions and try again.", "error");
  } finally {
    state.saving = false;
    saveButton.disabled = false;
    await refreshPermissionState();
  }
}

async function handleClear() {
  if (state.saving) {
    return;
  }
  try {
    await browser.storage.local.remove(SETTINGS_KEYS);
  } catch {
    setStatus("Could not clear settings. Try again.", "error");
    return;
  }
  ownerInput.value = "";
  repoInput.value = "";
  branchInput.value = DEFAULT_BRANCH;
  tokenInput.value = "";
  state.tokenSaved = false;
  updateTokenState();
  setFieldError(ownerError, null);
  setFieldError(repoError, null);
  setFieldError(branchError, null);
  setFieldError(tokenError, null);
  setStatus("Settings cleared.", "success");
}

async function init() {
  let stored = {};
  try {
    stored = await browser.storage.local.get(SETTINGS_KEYS);
  } catch {
    setStatus("Could not load saved settings.", "error");
  }
  ownerInput.value = typeof stored.owner === "string" ? stored.owner : "";
  repoInput.value = typeof stored.repo === "string" ? stored.repo : "";
  branchInput.value = typeof stored.branch === "string" && stored.branch.length > 0 ? stored.branch : DEFAULT_BRANCH;
  state.tokenSaved = typeof stored.token === "string" && stored.token.trim().length > 0;
  updateTokenState();
  await refreshPermissionState();
}

form.addEventListener("submit", handleSave);
clearButton.addEventListener("click", handleClear);
ownerInput.addEventListener("input", () => setFieldError(ownerError, null));
repoInput.addEventListener("input", () => setFieldError(repoError, null));
branchInput.addEventListener("input", () => setFieldError(branchError, null));
tokenInput.addEventListener("input", () => setFieldError(tokenError, null));

init();
