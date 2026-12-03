#!/usr/bin/env node
// Fetches Acu361 at a pinned commit into vendor/acu361 (data CC BY-SA 4.0, code MIT).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ACU361_REPO = 'https://github.com/Elwyn921/Acu361';
export const ACU361_COMMIT = 'f5cd195b03e65f3fb99c383fae91040ee964830c';
const dir = path.resolve('vendor/acu361');
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();

if (fs.existsSync(path.join(dir, '.git'))) {
  if (git('rev-parse', 'HEAD') === ACU361_COMMIT) { console.log(`vendor/acu361 already at ${ACU361_COMMIT}`); process.exit(0); }
} else {
  fs.mkdirSync(dir, { recursive: true });
  git('init', '-q'); git('remote', 'add', 'origin', ACU361_REPO);
}
git('fetch', '--depth', '1', 'origin', ACU361_COMMIT);
git('checkout', '-q', '--detach', 'FETCH_HEAD');
console.log(`vendor/acu361 at ${git('rev-parse', 'HEAD')}`);
