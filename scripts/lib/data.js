import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  LIMITS,
  deriveDataPath,
  matchesRecordPath,
  validateId,
  validateRecord,
  validateTimestamp,
} from '../../extension/lib/schema.js';

const STRUCTURAL_PATH = /^\d{4}\/(?:0[1-9]|1[0-2])\/[^/]+\.json$/;
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

export function compareRecords(a, b) {
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

async function readRegularFile(fullPath, relativePath, size, errors, records) {
  if (size > LIMITS.maxFileBytes) {
    errors.push({
      path: relativePath,
      message: `file size ${size} exceeds the maximum of ${LIMITS.maxFileBytes} bytes`,
    });
    return;
  }
  let bytes;
  try {
    bytes = await readFile(fullPath);
  } catch (error) {
    errors.push({ path: relativePath, message: `could not read file: ${error.message}` });
    return;
  }
  let text;
  try {
    text = UTF8_DECODER.decode(bytes);
  } catch {
    errors.push({ path: relativePath, message: 'file is not valid UTF-8' });
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    errors.push({ path: relativePath, message: `invalid JSON: ${error.message}` });
    return;
  }
  const validation = validateRecord(parsed);
  if (!validation.ok) {
    for (const message of validation.errors) {
      errors.push({ path: relativePath, message });
    }
  }
  let pathMatches = false;
  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const idValid = validateId(parsed.id).ok;
    const createdValid = validateTimestamp(parsed.created_at).ok;
    if (idValid && createdValid) {
      pathMatches = matchesRecordPath(relativePath, parsed.created_at, parsed.id);
      if (!pathMatches) {
        errors.push({
          path: relativePath,
          message: `path does not match created_at and id: expected ${deriveDataPath(parsed.created_at, parsed.id)}`,
        });
      }
    }
  }
  if (validation.ok && pathMatches) {
    records.push(parsed);
  }
}

async function walkDirectory(directory, relativeDirectory, errors, records) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    errors.push({
      path: relativeDirectory === '' ? '.' : relativeDirectory,
      message: `could not read directory: ${error.message}`,
    });
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    const relativePath = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
    const info = await lstat(fullPath);
    if (info.isSymbolicLink()) {
      errors.push({ path: relativePath, message: 'symlink is not allowed in data directory' });
      continue;
    }
    if (info.isDirectory()) {
      await walkDirectory(fullPath, relativePath, errors, records);
      continue;
    }
    if (!info.isFile()) {
      errors.push({ path: relativePath, message: 'not a regular file or directory' });
      continue;
    }
    if (!STRUCTURAL_PATH.test(relativePath)) {
      errors.push({ path: relativePath, message: 'stray file: expected YYYY/MM/<id>.json' });
      continue;
    }
    await readRegularFile(fullPath, relativePath, info.size, errors, records);
  }
}

export async function loadDataDir(dataDir) {
  const records = [];
  const errors = [];
  let rootInfo;
  try {
    rootInfo = await lstat(dataDir);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { records, errors };
    }
    errors.push({ path: '.', message: `could not access data directory: ${error.message}` });
    return { records, errors };
  }
  if (rootInfo.isSymbolicLink()) {
    errors.push({ path: '.', message: 'data directory must not be a symlink' });
    return { records, errors };
  }
  if (!rootInfo.isDirectory()) {
    errors.push({ path: '.', message: 'data path is not a directory' });
    return { records, errors };
  }
  await walkDirectory(dataDir, '', errors, records);
  records.sort(compareRecords);
  return { records, errors };
}
