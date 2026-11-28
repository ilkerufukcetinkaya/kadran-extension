// node --test tests/ — sözlük testleri
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/i18n.js');
const I = globalThis.UT_I18N;

function flat(o, pre, out) {
  for (const k of Object.keys(o)) {
    const v = o[k], key = pre ? pre + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, key, out);
    else out[key] = v;
  }
  return out;
}

test('dil listesi sözlük nesnelerinden üretilir: tr ve en', () => {
  assert.deepEqual(I.codes, ['tr', 'en']);
  assert.deepEqual(I.list.map((l) => l.name), ['Türkçe', 'English']);
});

test('tr ve en anahtar kümesi aynı', () => {
  const a = Object.keys(flat(I.LANGS.tr, '', {})).sort();
  for (const code of I.codes) {
    const b = Object.keys(flat(I.LANGS[code], '', {})).sort();
    assert.deepEqual(b, a, code);
  }
});

test('boş metin yok; fonksiyon anahtarları iki dilde de fonksiyon; diziler aynı uzunlukta', () => {
  const ref = flat(I.LANGS.tr, '', {});
  for (const code of I.codes) {
    const d = flat(I.LANGS[code], '', {});
    for (const [k, v] of Object.entries(d)) {
      assert.equal(typeof v, typeof ref[k], code + '.' + k + ' türü');
      if (typeof v === 'string') assert.ok(v.trim().length > 0, code + '.' + k + ' boş');
      if (Array.isArray(v)) {
        assert.equal(v.length, ref[k].length, code + '.' + k + ' uzunluk');
        v.forEach((s, i) => assert.ok(String(s).trim(), code + '.' + k + '[' + i + '] boş'));
      }
      if (typeof v === 'function') {
        const out = v('A', 'b', 'C', 'd', 2);
        const s = Array.isArray(out) ? out.join('') : String(out);
        assert.ok(s.trim().length > 0, code + '.' + k + '() boş');
        assert.ok(!/undefined/.test(s), code + '.' + k + '() undefined');
      }
    }
  }
});

test('otomatik dil: tr ile başlıyorsa tr, değilse en', () => {
  assert.equal(I.resolve('auto', 'tr-TR'), 'tr');
  assert.equal(I.resolve('auto', 'tr'), 'tr');
  assert.equal(I.resolve('auto', 'en-US'), 'en');
  assert.equal(I.resolve('auto', 'de-DE'), 'en');
  assert.equal(I.resolve('auto', ''), 'en');
  assert.equal(I.resolve('en', 'tr-TR'), 'en');
  assert.equal(I.resolve('tr', 'en-US'), 'tr');
  assert.equal(I.resolve('xx', 'tr-TR'), 'tr');
});
