import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const EXTENSION = path.join(ROOT, 'extension');
const manifestPath = path.join(EXTENSION, 'manifest.json');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readManifest() {
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function findMetaWithName(html, name) {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    const nameMatch = tag.match(/\bname\s*=\s*(["'])(.*?)\1/i);
    if (nameMatch && nameMatch[2].toLowerCase() === name) {
      const contentMatch = tag.match(/\bcontent\s*=\s*(["'])(.*?)\1/i);
      return contentMatch ? contentMatch[2] : '';
    }
  }
  return null;
}

function assertPngFile(relativePath) {
  const absolutePath = path.join(EXTENSION, relativePath);
  assert.ok(existsSync(absolutePath), `icon file missing: ${relativePath}`);
  assert.ok(statSync(absolutePath).isFile(), `icon path is not a file: ${relativePath}`);
  const bytes = readFileSync(absolutePath);
  assert.ok(bytes.length >= PNG_SIGNATURE.length, `icon too small: ${relativePath}`);
  assert.deepEqual(bytes.subarray(0, PNG_SIGNATURE.length), PNG_SIGNATURE, `not a PNG: ${relativePath}`);
}

test('manifest is MV3 with stable identity fields', () => {
  const manifest = readManifest();
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Bookmark Share');
  assert.equal(typeof manifest.description, 'string');
  assert.ok(manifest.description.length > 0);
  assert.equal(manifest.version, '0.1.0');
});

test('manifest keeps gecko desktop settings and adds gecko_android compatibility', () => {
  const manifest = readManifest();
  const geo = manifest.browser_specific_settings?.gecko;
  assert.ok(geo, 'browser_specific_settings.gecko missing');
  assert.equal(geo.id, 'bookmark-share@lesserraptor.github.io');
  assert.equal(geo.strict_min_version, '140.0');

  const android = manifest.browser_specific_settings?.gecko_android;
  assert.ok(android, 'browser_specific_settings.gecko_android missing');
  assert.equal(android.strict_min_version, '142.0');
});

test('manifest declares exactly the data collection categories this extension uses', () => {
  const manifest = readManifest();
  const required = manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required;
  assert.deepEqual(required, ['browsingActivity', 'websiteContent', 'authenticationInfo']);
  assert.equal(required.includes('bookmarksInfo'), false);
  assert.equal(required.includes('none'), false);
});

test('manifest permissions and host permissions are minimal and exact', () => {
  const manifest = readManifest();
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://api.github.com/*']);
  assert.equal(Object.hasOwn(manifest, 'background'), false);
});

test('manifest action popup and options_ui point to real files', () => {
  const manifest = readManifest();
  assert.equal(manifest.action?.default_popup, 'popup/popup.html');
  assert.ok(existsSync(path.join(EXTENSION, manifest.action.default_popup)));
  assert.equal(manifest.options_ui?.page, 'options/options.html');
  assert.ok(existsSync(path.join(EXTENSION, manifest.options_ui.page)));
  assert.equal(manifest.options_ui?.open_in_tab, true);
});

test('manifest icon references exist and are PNG images', () => {
  const manifest = readManifest();
  const iconPaths = new Set([
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ]);
  assert.ok(iconPaths.size >= 4, 'expected popup and action icons');
  for (const iconPath of iconPaths) {
    assertPngFile(iconPath);
  }
});

test('popup html has a mobile viewport meta', () => {
  const html = readFileSync(path.join(EXTENSION, 'popup/popup.html'), 'utf8');
  const viewport = findMetaWithName(html, 'viewport');
  assert.notEqual(viewport, null, 'popup viewport meta missing');
  assert.match(viewport, /width=device-width/i);
});

test('options html keeps a mobile viewport meta', () => {
  const html = readFileSync(path.join(EXTENSION, 'options/options.html'), 'utf8');
  const viewport = findMetaWithName(html, 'viewport');
  assert.notEqual(viewport, null, 'options viewport meta missing');
  assert.match(viewport, /width=device-width/i);
});
