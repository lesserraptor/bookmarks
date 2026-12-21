#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDataDir } from './lib/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  let dataDir = path.join(ROOT, 'data');
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--data') {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0) {
        throw new Error('--data requires a directory path');
      }
      dataDir = path.resolve(value);
      index += 1;
    } else if (arg.startsWith('--data=')) {
      const value = arg.slice('--data='.length);
      if (value.length === 0) {
        throw new Error('--data requires a directory path');
      }
      dataDir = path.resolve(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dataDir };
}

async function main() {
  let dataDir;
  try {
    ({ dataDir } = parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  let result;
  try {
    result = await loadDataDir(dataDir);
  } catch (error) {
    console.error(`Failed to validate ${dataDir}: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (result.errors.length > 0) {
    for (const error of result.errors) {
      console.error(`${error.path}: ${error.message}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`Validated ${result.records.length} bookmark(s) in ${dataDir}`);
}

await main();
