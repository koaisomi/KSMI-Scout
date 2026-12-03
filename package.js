// Builds dist/ksmi-scout-v<version>.zip with only the files Chrome needs (plus README/LICENSE).
// Usage: node package.js            (needs the `zip` command, built into macOS)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const EXCLUDE = new Set(['test', 'dist', 'docs', '_metadata', 'package.js', '.git', '.gitignore', '.DS_Store']);
const files = fs.readdirSync(root).filter((f) => !EXCLUDE.has(f) && !f.startsWith('.'));

const out = path.join(root, 'dist', `ksmi-scout-v${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.rmSync(out, { force: true });
execFileSync('zip', ['-r', '-q', '-X', out, ...files, '-x', '*.DS_Store'], { cwd: root });
console.log(`${path.relative(root, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB): ${files.join(', ')}`);
