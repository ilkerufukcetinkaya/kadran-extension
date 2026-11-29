// icons/kadran-toolbar.svg → icon-16/32/48.png (sarı karo, tüm kare); icons/kadran.svg → icon-128.png. Çalıştır: npm run icons
// 128: şeffaf 128×128 tuval, logo ortada 96×96 (Chrome Web Store kuralı).
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(path.join(root, 'icons', 'kadran.svg'));
const toolbar = readFileSync(path.join(root, 'icons', 'kadran-toolbar.svg'));
const render = (size, src = svg) => sharp(src, { density: Math.ceil((72 * size * 4) / 100) }).resize(size, size).png().toBuffer();

for (const s of [16, 32, 48]) {
  const out = path.join(root, 'icons', `icon-${s}.png`);
  await sharp(await render(s, toolbar)).png().toFile(out);
  console.log('yazıldı', path.relative(root, out));
}
const out128 = path.join(root, 'icons', 'icon-128.png');
await sharp({ create: { width: 128, height: 128, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: await render(96), left: 16, top: 16 }])
  .png().toFile(out128);
console.log('yazıldı', path.relative(root, out128));
