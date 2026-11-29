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

test('üst şerit konumu: üst çubuk bottom=56 → 64; yok → 8', () => {
  const pos = (el) => el.pos, bottom = (el) => el.bottom;
  const bar = { pos: 'sticky', bottom: 56, parentElement: null };
  const inner = { pos: 'static', bottom: 40, parentElement: bar };
  assert.equal(UT.bandTop([inner, bar], pos, bottom), 64);
  const plain = { pos: 'static', bottom: 900, parentElement: { pos: 'relative', bottom: 900, parentElement: null } };
  assert.equal(UT.bandTop([plain], pos, bottom), 8);
  assert.equal(UT.bandTop([], pos, bottom), 8);
  // tam ekranı kaplayan sabit kap sayılmaz; içindeki fixed üst çubuk bulunur
  const app = { pos: 'fixed', bottom: 900, parentElement: null };
  const hdr = { pos: 'fixed', bottom: 56, parentElement: app };
  assert.equal(UT.bandTop([{ pos: 'static', bottom: 20, parentElement: hdr }, app], pos, bottom), 64);
  assert.equal(UT.bandTop([app], pos, bottom), 8);
});
