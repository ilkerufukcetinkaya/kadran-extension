// icons/icon16/32/48/128.png — halka logosu (#E0703F yay, #DADCE0 iz). Çalıştır: npm run icons
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = (size) => {
  const sw = size <= 16 ? 2.6 : size <= 32 ? 4.6 : size * 0.15;
  const r = size / 2 - sw / 2 - size * 0.04;
  const c = 2 * Math.PI * r;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#DADCE0" stroke-width="${sw}"/>
  <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#E0703F" stroke-width="${sw}" stroke-linecap="round"
    stroke-dasharray="${(c * 0.68).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
</svg>`);
};
for (const s of [16, 32, 48, 128]) {
  const out = path.join(root, 'icons', `icon${s}.png`);
  await sharp(svg(s), { density: 72 * 4 }).resize(s, s).png().toFile(out);
  console.log('yazıldı', path.relative(root, out));
}
