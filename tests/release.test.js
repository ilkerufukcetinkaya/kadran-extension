// node --test tests/ — mağaza paketi kapıları: manifest, ad, ikonlar, zip, üst şerit konumu
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync, execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
require('../src/core.js');
const UT = globalThis.UT;

test('manifest.json geçerli JSON; name ≤ 75, description ≤ 132', () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.ok(m.name.length <= 75, 'name ' + m.name.length);
  assert.ok(m.description.length <= 132, 'description ' + m.description.length);
  assert.equal(m.short_name, 'Kadran');
  for (const s of ['16', '32', '48', '128']) {
    assert.equal(m.icons[s], 'icons/icon-' + s + '.png');
    assert.equal(m.action.default_icon[s], 'icons/icon-' + s + '.png');
  }
});

test('"usage tracker" görünen metinlerde yok', () => {
  let out = '';
  try { out = execSync('grep -rn -i "usage tracker" manifest.json src popup', { cwd: root, encoding: 'utf8' }); } catch (e) { out = e.stdout || ''; }
  assert.equal(out.trim(), '');
});

test('4 PNG: 16/32/48/128; icon-128 köşesi şeffaf, ortası dolu', async () => {
  const sharp = require('sharp');
  for (const s of [16, 32, 48, 128]) {
    const meta = await sharp(path.join(root, 'icons', 'icon-' + s + '.png')).metadata();
    assert.equal(meta.width, s); assert.equal(meta.height, s);
  }
  const { data, info } = await sharp(path.join(root, 'icons', 'icon-128.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = (x, y) => data[(y * info.width + x) * info.channels + 3];
  assert.equal(alpha(0, 0), 0);
  assert.ok(alpha(64, 64) > 0);
});

test('npm run zip: kökte manifest.json, yasak dosya yok', () => {
  execSync('npm run -s zip', { cwd: root, stdio: 'pipe' });
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const list = execFileSync('unzip', ['-Z1', path.join(root, 'dist', 'kadran-' + version + '.zip')], { encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(list.includes('manifest.json'));
  for (const f of list) {
    assert.ok(/^(manifest\.json|src\/|popup\/|fonts\/|icons\/[^/]+\.png$)/.test(f), 'izinsiz: ' + f);
    assert.ok(!/(^|\/)(tests|scripts|node_modules|dist|\.git)(\/|$)|\.md$|\.svg$/i.test(f), 'yasak: ' + f);
  }
  for (const s of [16, 32, 48, 128]) assert.ok(list.includes('icons/icon-' + s + '.png'));
});

test('üst bant konumu: bandRect kaydırma alanının üst/sol kenarı ve genişliği; yoksa null', () => {
  assert.deepEqual(UT.bandRect({ top: 56, left: 260, width: 900 }), { top: 56, left: 260, width: 900 });
  assert.deepEqual(UT.bandRect({ top: 56.4, left: 259.6, width: 900.2, height: 500, bottom: 556 }), { top: 56, left: 260, width: 900 });
  assert.equal(UT.bandRect(null), null);
  assert.equal(UT.bandTop, undefined);
});

test('Kadran simgesi geometrisi: kadranParts (sarı karo)', () => {
  const Y = '#FBBF24', R = '#F87171';
  let k = UT.kadranParts(0, 'calm');
  assert.equal(k.fillToDeg, null); assert.equal(k.needleDeg, -90); assert.equal(k.tileColor, Y);
  k = UT.kadranParts(38, 'calm');
  assert.ok(Math.abs(k.needleDeg - -21.6) < 1e-9); assert.equal(k.fillToDeg, k.needleDeg);
  assert.equal(UT.kadranParts(72, 'warn').tileColor, Y);
  assert.equal(UT.kadranParts(93, 'crit').tileColor, R);
  k = UT.kadranParts(100, 'full');
  assert.equal(k.needleDeg, 90); assert.equal(k.tileColor, R);
  assert.equal(UT.kadranParts(50, 'calm').needleDeg, 0);
});

test('icon-16 zemini sarı, icon-128 köşesi şeffaf', async () => {
  const sharp = require('sharp');
  const px = async (s, x, y) => { const { data, info } = await sharp(path.join(root, 'icons', 'icon-' + s + '.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const i = (y * info.width + x) * info.channels; return [...data.slice(i, i + 4)]; };
  // (8,8) ibrenin üstüne düşer (koyu); karo zemini için üst orta piksel (8,1)
  const [r, g, b] = await px(16, 8, 1);
  assert.ok(r > 200 && g > 150 && b < 100, 'icon-16 (8,1) = ' + [r, g, b]);
  assert.equal((await px(128, 0, 0))[3], 0);
});
