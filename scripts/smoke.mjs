/**
 * End-to-end smoke check against a real browser.
 *
 * Verifies the things that can be verified without a photograph of a person:
 * the app boots, the MediaPipe wasm and models load from this origin, a photo
 * runs through segmentation without throwing, the UI renders a result, and —
 * the claim that matters most — no request goes to any other host.
 *
 * It does NOT verify that the measurements are meaningful on real hair. That
 * needs real photographs and a human who can say whether the hairline looks
 * right. See README.
 *
 * Usage: node scripts/smoke.mjs [url]
 */

import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:5173';
const origin = new URL(url).origin;

// A minimal PNG to push through the pipeline. Real hair is not expected to be
// found in it; the point is that the pipeline runs rather than throws.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAAaklEQVR4nO3QMQEAAAjAoNm/9DK4' +
  'DwEoTZKq+2sAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOA1A0S9AAGXaJhCAAAAAElFTkSuQmCC';

// Use the browser already present in this environment rather than downloading
// one; the npm package's pinned build and the installed build need not match.
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
});
const context = await browser.newContext();
const page = await context.newPage();

const external = [];
const failures = [];
const consoleErrors = [];

page.on('request', (request) => {
  const target = new URL(request.url());
  if (target.origin !== origin && target.protocol !== 'data:' && target.protocol !== 'blob:') {
    external.push(request.url());
  }
});
page.on('requestfailed', (request) => failures.push(`${request.url()} ${request.failure()?.errorText}`));
page.on('response', (response) => {
  if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
});
page.on('console', (message) => {
  // MediaPipe logs its TensorFlow Lite banner at error level. It is
  // informational and says the runtime started correctly.
  const text = message.text();
  if (message.type() !== 'error') return;
  if (text.startsWith('INFO:')) return;
  consoleErrors.push(text);
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));

await page.goto(url, { waitUntil: 'networkidle' });

const title = await page.textContent('h1');
console.log('loaded:', title);

const dir = mkdtempSync(join(tmpdir(), 'hairline-'));
const file = join(dir, 'sample.png');
writeFileSync(file, Buffer.from(PNG_BASE64, 'base64'));

await page.setInputFiles('input[type=file]', file);

// The toolbar only appears once segmentation has finished.
await page.waitForSelector('.toolbar', { timeout: 90_000 });
console.log('pipeline ran, UI rendered');

const loadedModels = await page.evaluate(() =>
  performance
    .getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => name.includes('/models/') || name.includes('/wasm/')),
);
console.log('local assets loaded:', loadedModels.length);
for (const name of loadedModels) console.log('  ', new URL(name).pathname);

await page.screenshot({ path: 'smoke.png', fullPage: true });

await browser.close();

let bad = false;
if (external.length > 0) {
  console.error('\nFAIL: requests left this origin:');
  for (const request of external) console.error('  ', request);
  bad = true;
}
if (failures.length > 0) {
  console.error('\nFAIL: failed requests:');
  for (const failure of failures) console.error('  ', failure);
  bad = true;
}
if (consoleErrors.length > 0) {
  console.error('\nFAIL: console errors:');
  for (const error of consoleErrors) console.error('  ', error);
  bad = true;
}
if (loadedModels.length === 0) {
  console.error('\nFAIL: no model or wasm assets were loaded from this origin');
  bad = true;
}

console.log(bad ? '\nSMOKE FAILED' : '\nSMOKE PASSED — nothing left the device');
process.exit(bad ? 1 : 0);
