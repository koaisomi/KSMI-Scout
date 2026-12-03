// Builds dist/ksmi-scout-v<version>.zip with only the files Chrome needs (plus README/LICENSE).
// Uses `git archive`, so it works on Windows, macOS and Linux, and packs the last commit (not unsaved edits).
// Usage: node package.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const FILES = ['manifest.json', 'background.js', 'clean.js', 'content.js', 'place.js', 'format.js',
  'popup.html', 'popup.js', 'dashboard.html', 'dashboard.js', 'icons', 'README.md', 'LICENSE'];

const out = path.join(root, 'dist', `ksmi-scout-v${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.rmSync(out, { force: true });
execFileSync('git', ['archive', '--format=zip', '--prefix=ksmi-scout/', '-o', out, 'HEAD', '--', ...FILES], { cwd: root });
console.log(`${path.relative(root, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
