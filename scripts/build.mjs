#!/usr/bin/env node
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDataDir } from './lib/data.js';
import { generateFeed, normalizeBaseUrl } from './lib/feed.js';
import { renderPage } from './lib/page.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'Usage: node scripts/build.mjs --base-url <url> [--data <dir>] [--out <dir>]';

function parseArgs(argv) {
  let baseUrl;
  let dataDir = path.join(ROOT, 'data');
  let outDir = path.join(ROOT, '_site');
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--base-url') {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0) {
        throw new Error('--base-url requires a URL');
      }
      baseUrl = value;
      index += 1;
    } else if (arg.startsWith('--base-url=')) {
      baseUrl = arg.slice('--base-url='.length);
    } else if (arg === '--data') {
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
    } else if (arg === '--out') {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0) {
        throw new Error('--out requires a directory path');
      }
      outDir = path.resolve(value);
      index += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value.length === 0) {
        throw new Error('--out requires a directory path');
      }
      outDir = path.resolve(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (baseUrl === undefined || baseUrl.length === 0) {
    throw new Error('Missing required --base-url');
  }
  return { baseUrl, dataDir, outDir };
}

function assertSafeOutDir(outDir) {
  const resolvedRoot = path.resolve(ROOT);
  const resolvedOut = path.resolve(outDir);
  const rootDir = path.parse(resolvedOut).root;
  if (
    resolvedOut === rootDir ||
    resolvedOut === resolvedRoot ||
    resolvedRoot.startsWith(`${resolvedOut}${path.sep}`)
  ) {
    throw new Error(`Refusing to clean unsafe output directory: ${resolvedOut}`);
  }
  const relative = path.relative(resolvedRoot, resolvedOut);
  const isOutside =
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative);
  if (isOutside) {
    return;
  }
  if (relative === '_site' || relative.startsWith(`_site${path.sep}`)) {
    return;
  }
  throw new Error(`Refusing to clean unsafe output directory: ${resolvedOut}`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  let baseUrl;
  try {
    baseUrl = normalizeBaseUrl(options.baseUrl);
  } catch (error) {
    console.error(`Invalid --base-url: ${error.message}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  let data;
  try {
    data = await loadDataDir(options.dataDir);
  } catch (error) {
    console.error(`Failed to load data: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (data.errors.length > 0) {
    for (const error of data.errors) {
      console.error(`${error.path}: ${error.message}`);
    }
    process.exitCode = 1;
    return;
  }

  let indexHtml;
  let feedXml;
  let appBytes;
  let stylesBytes;
  let faviconBytes;
  try {
    assertSafeOutDir(options.outDir);
    const config = JSON.parse(await readFile(path.join(ROOT, 'site', 'config.json'), 'utf8'));
    indexHtml = renderPage({ records: data.records, config });
    feedXml = generateFeed(data.records, { baseUrl, config });
    appBytes = await readFile(path.join(ROOT, 'site', 'app.js'));
    stylesBytes = await readFile(path.join(ROOT, 'site', 'styles.css'));
    faviconBytes = await readFile(path.join(ROOT, 'site', 'favicon.ico'));
  } catch (error) {
    console.error(`Failed to prepare build output: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  try {
    await rm(options.outDir, { recursive: true, force: true });
    await mkdir(options.outDir, { recursive: true });
    await Promise.all([
      writeFile(path.join(options.outDir, 'index.html'), indexHtml, 'utf8'),
      writeFile(path.join(options.outDir, 'feed.xml'), feedXml, 'utf8'),
      writeFile(path.join(options.outDir, 'app.js'), appBytes),
      writeFile(path.join(options.outDir, 'styles.css'), stylesBytes),
      writeFile(path.join(options.outDir, 'favicon.ico'), faviconBytes),
    ]);
  } catch (error) {
    console.error(`Failed to write build output: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Built ${data.records.length} bookmark(s) into ${options.outDir}`);
}

await main();
