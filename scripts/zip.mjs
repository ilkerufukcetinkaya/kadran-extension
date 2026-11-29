// dist/kadran-<sürüm>.zip — Chrome Web Store paketi. Çalıştır: npm run zip (önce ikonları üretir).
// İçerik: manifest.json (kökte), src/, popup/, fonts/, icons/*.png. Test, betik, svg, md vb. girmez.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const out = path.join(root, 'dist', `kadran-${version}.zip`);
mkdirSync(path.dirname(out), { recursive: true });
rmSync(out, { force: true });
const pngs = readdirSync(path.join(root, 'icons')).filter((f) => f.endsWith('.png')).map((f) => 'icons/' + f);
execFileSync('zip', ['-r', '-X', '-q', out, 'manifest.json', 'src', 'popup', 'fonts', ...pngs,
  '-x', '*.md', '*.svg', '*.DS_Store', '*/.*'], { cwd: root, stdio: 'inherit' });
console.log('yazıldı', path.relative(root, out));
