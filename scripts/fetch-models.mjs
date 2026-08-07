// Vendors the MediaPipe model + wasm binaries into public/ so the app runs
// entirely offline. Nothing here is committed (see .gitignore) — the binaries are
// ~55MB and belong in a setup step, not in git history.
//
// Run via `npm run setup`.

import { mkdir, copyFile, readdir, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const MODELS = [
  {
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
    dest: 'public/models/selfie_multiclass_256x256.tflite',
  },
  {
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task',
    dest: 'public/models/face_landmarker.task',
  },
];

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function fetchModel({ url, dest }) {
  const target = join(root, dest);
  if (await exists(target)) {
    console.log(`  skip  ${dest} (already present)`);
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} fetching ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(target));
  const { size } = await stat(target);
  console.log(`  ok    ${dest} (${(size / 1e6).toFixed(1)} MB)`);
}

// The wasm runtime ships inside the npm package; copying beats re-downloading it,
// and guarantees the runtime matches the installed @mediapipe/tasks-vision version.
async function copyWasm() {
  const from = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
  const to = join(root, 'public/wasm');
  if (!(await exists(from))) {
    throw new Error('@mediapipe/tasks-vision not installed — run `npm install` first');
  }
  await mkdir(to, { recursive: true });
  for (const file of await readdir(from)) {
    await copyFile(join(from, file), join(to, file));
  }
  console.log(`  ok    public/wasm/ (${(await readdir(to)).length} files)`);
}

console.log('Vendoring MediaPipe assets…');
for (const model of MODELS) await fetchModel(model);
await copyWasm();
console.log('Done. The app now runs with no network access.');
