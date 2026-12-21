export const SETTINGS_KEYS = Object.freeze(["owner", "repo", "branch", "token"]);
export const DEFAULT_BRANCH = "main";

const OWNER_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;
const REPO_PATTERN = /^[a-z0-9._-]{1,100}$/;
const BRANCH_ALLOWED = /^[A-Za-z0-9._/-]+$/;
const MAX_BRANCH_LENGTH = 255;
const FORBIDDEN_BRANCH_FRAGMENTS = ["..", "//", "@{"];

function asString(value) {
  return typeof value === "string" ? value : "";
}

function validateOwner(owner) {
  if (owner.length === 0) {
    return "Owner is required.";
  }
  if (!OWNER_PATTERN.test(owner)) {
    return "Owner must be 1-39 lowercase letters, digits, or hyphens, with no leading or trailing hyphen.";
  }
  return null;
}

function validateRepo(repo) {
  if (repo.length === 0) {
    return "Repository is required.";
  }
  if (repo === "." || repo === "..") {
    return "Repository name is not valid.";
  }
  if (!REPO_PATTERN.test(repo)) {
    return "Repository must be 1-100 lowercase letters, digits, '.', '_', or '-'.";
  }
  return null;
}

function validateBranch(branch) {
  if (branch.length === 0) {
    return "Branch is required.";
  }
  if (branch.length > MAX_BRANCH_LENGTH) {
    return `Branch must be at most ${MAX_BRANCH_LENGTH} characters.`;
  }
  if (!BRANCH_ALLOWED.test(branch)) {
    return "Branch may contain only letters, digits, '.', '_', '-', and '/'.";
  }
  if (
    branch.startsWith("/") ||
    branch.endsWith("/") ||
    branch.startsWith(".") ||
    branch.endsWith(".") ||
    branch.endsWith(".lock") ||
    FORBIDDEN_BRANCH_FRAGMENTS.some((fragment) => branch.includes(fragment))
  ) {
    return "Branch name is not valid.";
  }
  return null;
}

export function normalizeAndValidateSettings(input, { existingToken = false } = {}) {
  const source = input ?? {};
  const owner = asString(source.owner).trim().toLowerCase();
  const repo = asString(source.repo).trim().toLowerCase();
  const branch = asString(source.branch).trim();
  const token = asString(source.token).trim();

  const errors = {
    owner: validateOwner(owner),
    repo: validateRepo(repo),
    branch: validateBranch(branch),
    token: token.length > 0 || existingToken ? null : "Token is required.",
  };

  const hasError = SETTINGS_KEYS.some((key) => errors[key] !== null);
  return {
    errors,
    values: hasError
      ? null
      : {
          owner,
          repo,
          branch,
          token: token.length > 0 ? token : null,
        },
  };
}
