// node --test tests/ — saf hesap çekirdeği testleri
process.env.TZ = 'Europe/Istanbul';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('../src/i18n.js');
require('../src/core.js');
const UT = globalThis.UT;
const I = globalThis.UT_I18N;
const tr = I.get('tr'), en = I.get('en');
const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));

const NOW = Date.parse('2026-11-29T00:19:00+03:00');
const { MIN, HOUR, DAY } = UT;

/** now'dan geriye doğru sabit tempoda dakikalık oturum geçmişi üretir. */
function rampHistory(fromPct, toPct, minutes, now, weekly) {
  const h = [];
  for (let i = minutes; i >= 1; i--) h.push({ t: now - i * MIN, s: toPct - (toPct - fromPct) * i / minutes, weekly: weekly || {} });
  return h;
}

test('dinamik ayrıştırma: Opus null gizli, Fable var', () => {
  const r = UT.parseUsage(fx('usage-gercek.json'));
  assert.equal(r.ok, true);
  assert.equal(r.usage.session.pct, 38);
  assert.deepEqual(r.usage.weekly.map((w) => w.key), ['all', 'fable']);
  assert.equal(r.usage.weekly[1].name, 'Fable');
  assert.ok(!r.usage.weekly.some((w) => w.key === 'opus' || w.key === 'oauth_apps'));
});

test('bilinmeyen model: xyz → "Xyz", yüzdeler 0–100 kırpılır', () => {
  const r = UT.parseUsage(fx('usage-bilinmeyen-model.json'));
  assert.equal(r.ok, true);
  assert.equal(r.usage.session.pct, 100);
  assert.equal(r.usage.weekly[0].pct, 0);
  const x = r.usage.weekly.find((w) => w.key === 'xyz');
  assert.equal(x.name, 'Xyz');
  assert.equal(x.pct, 42);
  assert.equal(UT.modelName('opus'), 'Opus');
  assert.equal(UT.modelName('sonnet'), 'Sonnet');
  assert.equal(UT.modelName('new_thing'), 'New thing');
});

test('resets_at null → pencere başlamadı', () => {
  const r = UT.parseUsage(fx('usage-reset-null.json'));
  assert.equal(r.ok, true);
  assert.equal(r.usage.session.resetsAt, null);
  const m = UT.computeModel(r.usage, [], [], NOW);
  assert.equal(m.si.notStarted, true);
  assert.equal(m.level, 'calm');
  assert.equal(UT.sessionSlots([], m.si, NOW), null);
});

test('bozuk biçim okunmaz; teşhis değer/e-posta/uuid içermez', () => {
  const j = fx('usage-bozuk.json');
  assert.equal(UT.parseUsage(j).ok, false);
  assert.equal(UT.parseUsage(null).ok, false);
  assert.equal(UT.parseUsage([]).ok, false);
  assert.equal(UT.parseUsage({ five_hour: { utilization: 'x', resets_at: null } }).ok, false);
  const d = UT.diagnose(j, 200, NOW);
  assert.ok(!d.includes('someone@example.com'));
  assert.ok(!d.includes('0b9f3c1e'));
  assert.ok(!d.includes('38%'));
  assert.ok(!d.includes('soon'));
  assert.match(d, /"http": 200/);
  assert.match(d, /"used": "string"/);
});

test('kuruluş seçimi: sohbet yetkili olan, plan adı Max', () => {
  const o = UT.pickOrg(fx('organizations.json'));
  assert.equal(o.uuid, 'bbbbbbbb-0000-4000-8000-000000000002');
  assert.equal(o.plan, 'Max');
  assert.equal(UT.pickOrg([{ uuid: 'u1', capabilities: ['api'] }]).uuid, 'u1');
  assert.equal(UT.pickOrg([{ uuid: 'u1', capabilities: ['chat', 'claude_pro'] }]).plan, 'Pro');
  assert.equal(UT.pickOrg([{ uuid: 'u1' }]).plan, null);
  assert.equal(UT.pickOrg([]), null);
});

test('gerçek fixture: genel seviye warn, sürücü haftalık, çip "Fable %85 · 02:00\'de yenilenir"', () => {
  const u = UT.parseUsage(fx('usage-gercek.json')).usage;
  const hist = rampHistory(30, 38, 60, NOW, {});
  const m = UT.computeModel(u, hist, [], NOW);
  assert.equal(m.level, 'warn');
  assert.equal(m.driver, 'weekly');
  assert.equal(UT.chipText(m, tr, 'tr'), "Fable %85 · 02:00'de yenilenir");
  assert.equal(UT.chipText(m, en, 'en'), 'Fable 85% · resets 02:00');
  assert.equal(UT.clock(u.session.resetsAt), '02:20');
});

test('prova senaryosu: 00:19, %64, sıfırlanma 02:11, tempo %25/sa → doluş 01:45, 26 dk önce', () => {
  const resetsAt = Date.parse('2026-11-29T02:11:00+03:00');
  const u = { session: { pct: 64, resetsAt }, weekly: [{ key: 'all', name: null, pct: 38, resetsAt: resetsAt + 3 * DAY }] };
  const hist = rampHistory(39, 64, 60, NOW, {});
  const si = UT.sessionInfo(u.session, hist, NOW);
  assert.ok(Math.abs(si.tempo - 25) < 1e-9, 'tempo ' + si.tempo);
  assert.equal(UT.clock(si.fillAt), '01:45');
  assert.equal(si.warn, true);
  assert.equal(UT.fmtDur(resetsAt - si.fillAt, tr), '26 dk');
  assert.equal(UT.fmtDur(si.fillAt - NOW, tr), '1 sa 26 dk');
  const m = UT.computeModel(u, hist, [], NOW);
  assert.equal(m.sessLv, 'warn');
  assert.equal(m.driver, 'session');
  assert.equal(UT.chipText(m, tr, 'tr'), "01:45'te dolar");
  assert.equal(UT.chipText(m, en, 'en'), 'Full at 01:45');
  // pencere başı ve geçen kısım
  assert.equal(UT.clock(si.start), '21:11');
  assert.ok(Math.abs(si.elapsed - 188 / 300) < 1e-9);
  // 20 dilim: 13 geçmiş (son 4 turuncu), 5 tahmin, 2 boş
  const sl = UT.sessionSlots(hist, si, NOW);
  const kinds = sl.slots.map((s) => s.kind);
  assert.equal(kinds.filter((k) => k === 'past').length, 9);
  assert.equal(kinds.filter((k) => k === 'recent').length, 4);
  assert.equal(kinds.filter((k) => k === 'proj').length, 5);
  assert.equal(kinds.filter((k) => k === 'rest').length, 2);
});

test('tempo: 15 dk\'dan az veri varsa pencere ortalaması', () => {
  const resetsAt = NOW + 4 * HOUR; // pencere 1 saat önce başladı
  const si = UT.sessionInfo({ pct: 20, resetsAt }, [{ t: NOW - 5 * MIN, s: 18, weekly: {} }], NOW);
  assert.ok(Math.abs(si.tempo - 20) < 1e-9);
});

test('seviye eşikleri 79/80/94/95/99/100', () => {
  assert.equal(UT.weeklyLevel(79), 'calm');
  assert.equal(UT.weeklyLevel(80), 'warn');
  assert.equal(UT.weeklyLevel(94), 'warn');
  assert.equal(UT.weeklyLevel(95), 'crit');
  assert.equal(UT.weeklyLevel(99), 'crit');
  assert.equal(UT.weeklyLevel(100), 'full');
  assert.equal(UT.sessionLevel(69, false), 'calm');
  assert.equal(UT.sessionLevel(69, true), 'warn');
  assert.equal(UT.sessionLevel(70, false), 'warn');
  assert.equal(UT.sessionLevel(89, false), 'warn');
  assert.equal(UT.sessionLevel(90, false), 'crit');
  assert.equal(UT.sessionLevel(99, false), 'crit');
  assert.equal(UT.sessionLevel(100, false), 'full');
});

test('eşitlikte oturum sürücü; haftalık doldu → full + haftalık açılış saati', () => {
  const r = NOW + 112 * MIN, wr = Date.parse('2026-11-29T02:00:00+03:00');
  const u = { session: { pct: 78, resetsAt: r }, weekly: [{ key: 'all', pct: 85, resetsAt: wr }] };
  const m = UT.computeModel(u, rampHistory(53, 78, 60, NOW), [], NOW);
  assert.equal(m.level, 'warn');
  assert.equal(m.driver, 'session');
  const u2 = { session: { pct: 38, resetsAt: r }, weekly: [{ key: 'all', pct: 100, resetsAt: wr }, { key: 'fable', name: 'Fable', pct: 100, resetsAt: wr }] };
  const m2 = UT.computeModel(u2, [], [], NOW);
  assert.equal(m2.level, 'full');
  assert.equal(m2.driver, 'weekly');
  assert.equal(m2.fullAt, wr);
  assert.equal(m2.chip, null);
});

test('mesaj tahmini: 3 örnek altında yok; ortanca ile', () => {
  assert.equal(UT.msgEstimate([], 45), null);
  assert.equal(UT.msgEstimate([0.8, 0.8], 45), null);
  assert.equal(UT.msgEstimate([0.8, 0.8, 0.8], 45), 68);
  assert.equal(UT.msgEstimate([0, 0, 0], 45), null);
  assert.equal(UT.msgEstimate([5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 9, 9], 50), 50); // son 10 örnek
  const r = NOW + 112 * MIN;
  const u = { session: { pct: 93, resetsAt: r }, weekly: [{ key: 'all', pct: 70, resetsAt: r + DAY }] };
  const hist = rampHistory(68, 93, 60, NOW);
  assert.equal(UT.computeModel(u, hist, [0.8, 0.8], NOW).chip.kind, 'fill');
  const m = UT.computeModel(u, hist, [0.8, 0.8, 0.8], NOW);
  assert.equal(UT.chipText(m, tr, 'tr'), '≈ 8 mesaj kaldı');
  const calm = UT.computeModel({ session: { pct: 45, resetsAt: r }, weekly: [] }, rampHistory(20, 45, 60, NOW), [0.8, 0.8, 0.8], NOW);
  assert.equal(calm.chip, null);
  assert.equal(calm.showMsgs, true);
  assert.equal(calm.msgs, 68);
  assert.equal(UT.computeModel({ session: { pct: 45, resetsAt: r }, weekly: [] }, [], [0.8, 0.8], NOW).showMsgs, false);
});

// --- Türkçe saat ekleri: 00:00–23:59'un tümü ---
const SPEC = {
  1: ['de', 'e'], 2: ['de', 'ye'], 3: ['te', 'e'], 4: ['te', 'e'], 5: ['te', 'e'], 6: ['da', 'ya'], 7: ['de', 'ye'], 8: ['de', 'e'], 9: ['da', 'a'],
  10: ['da', 'a'], 20: ['de', 'ye'], 30: ['da', 'a'], 40: ['ta', 'a'], 50: ['de', 'ye'], 0: ['da', 'a']
};
function specSuffix(h, mi, kind) {
  const n = mi !== 0 ? mi : h;
  const row = n === 0 ? SPEC[0] : n % 10 ? SPEC[n % 10] : SPEC[n];
  return row[kind === 'dat' ? 1 : 0];
}
test('Türkçe saat ekleri 1440 dakikanın tümü için tabloyla aynı', () => {
  const base = Date.parse('2026-11-29T00:00:00+03:00');
  let n = 0;
  for (let h = 0; h < 24; h++) for (let mi = 0; mi < 60; mi++) {
    const ms = base + (h * 60 + mi) * MIN;
    assert.equal(UT.clock(ms), String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0'));
    assert.equal(UT.trClockSuffix(ms, 'loc'), specSuffix(h, mi, 'loc'), 'loc ' + h + ':' + mi);
    assert.equal(UT.trClockSuffix(ms, 'dat'), specSuffix(h, mi, 'dat'), 'dat ' + h + ':' + mi);
    n++;
  }
  assert.equal(n, 1440);
});
test('Türkçe ek örnekleri: 01:45\'te, 02:11\'de, 02:00\'de, 16:00\'da, 01:19\'a, 00:00\'da', () => {
  const at = (s) => Date.parse('2026-11-29T' + s + ':00+03:00');
  const f = (s, k) => UT.clock(at(s)) + "'" + UT.trClockSuffix(at(s), k);
  assert.equal(f('01:45', 'loc'), "01:45'te");
  assert.equal(f('02:11', 'loc'), "02:11'de");
  assert.equal(f('02:00', 'loc'), "02:00'de");
  assert.equal(f('16:00', 'loc'), "16:00'da");
  assert.equal(f('01:19', 'dat'), "01:19'a");
  assert.equal(f('00:00', 'loc'), "00:00'da");
  assert.equal(UT.trNumSuffix(97, 'poss'), 'si');
  assert.equal(UT.trNumSuffix(85, 'loc'), 'te');
  assert.equal(UT.trNumSuffix(91, 'dat'), 'e');
  assert.equal(UT.trNumSuffix(100, 'loc'), 'de');
});

test('yüzde biçimi: tr "%64", en "64%"', () => {
  assert.equal(tr.pct(64), '%64');
  assert.equal(en.pct(64), '64%');
});

// --- geçmiş ---
test('geçmiş: dakikada en fazla 1, 48 sa tam, eskisi 15 dk, 35 gün sonrası silinir', () => {
  let h = [];
  h = UT.addSnapshot(h, { t: NOW, s: 1, weekly: {} });
  h = UT.addSnapshot(h, { t: NOW + 30 * 1000, s: 2, weekly: {} });
  assert.equal(h.length, 1);
  h = UT.addSnapshot(h, { t: NOW + 60 * 1000, s: 3, weekly: {} });
  assert.equal(h.length, 2);

  const pts = [];
  for (let t = NOW - 40 * DAY; t <= NOW; t += MIN) pts.push({ t, s: 1, weekly: {} });
  const c = UT.compactHistory(pts, NOW);
  assert.ok(c.every((p) => p.t >= NOW - 35 * DAY), '35 günden eskisi yok');
  const recent = c.filter((p) => p.t >= NOW - 48 * HOUR);
  assert.equal(recent.length, pts.filter((p) => p.t >= NOW - 48 * HOUR).length, 'son 48 sa tam');
  const old = c.filter((p) => p.t < NOW - 48 * HOUR);
  const buckets = new Set(old.map((p) => Math.floor(p.t / (15 * MIN))));
  assert.equal(buckets.size, old.length, '15 dk başına 1 kayıt');
  assert.ok(old.length <= (33 * DAY) / (15 * MIN) + 2);
});

// --- 429 geri çekilmesi ---
test('429: aralık iki katına, en çok 5 dk; başarıda eski aralık', () => {
  const base = 60 * 1000;
  let cur = base;
  cur = UT.nextInterval(base, cur, 429); assert.equal(cur, 120000);
  cur = UT.nextInterval(base, cur, 429); assert.equal(cur, 240000);
  cur = UT.nextInterval(base, cur, 429); assert.equal(cur, 300000);
  cur = UT.nextInterval(base, cur, 429); assert.equal(cur, 300000);
  cur = UT.nextInterval(base, cur, 200); assert.equal(cur, base);
  assert.equal(UT.nextInterval(30000, null, 429), 60000);
  assert.equal(UT.nextInterval(300000, 300000, 429), 300000);
  // applyResult üzerinden
  let st = { state: UT.defaultState(), history: [], samples: [] };
  st = UT.applyResult(st, { ok: false, status: 429 }, NOW, base);
  assert.equal(st.state.intervalMs, 120000);
  assert.equal(st.state.error.code, 'rate');
  const u = UT.parseUsage(fx('usage-normal.json')).usage;
  st = UT.applyResult(st, { ok: true, status: 200, usage: u }, NOW + MIN, base);
  assert.equal(st.state.intervalMs, base);
  assert.equal(st.state.error, null);
});

test('hatalar: 401/403 → auth, ağ hatası son veriyi korur, biçim → format+teşhis', () => {
  const u = UT.parseUsage(fx('usage-normal.json')).usage;
  let st = UT.applyResult({}, { ok: true, status: 200, usage: u }, NOW, MIN);
  st = UT.applyResult(st, { ok: false, network: true }, NOW + MIN, MIN);
  assert.equal(st.state.error.code, 'network');
  assert.deepEqual(st.state.usage, u);
  assert.equal(UT.applyResult(st, { ok: false, status: 401 }, NOW, MIN).state.error.code, 'auth');
  assert.equal(UT.applyResult(st, { ok: false, status: 403 }, NOW, MIN).state.error.code, 'auth');
  const f = UT.applyResult(st, { ok: false, status: 200, format: true, diag: '{}' }, NOW, MIN);
  assert.equal(f.state.error.code, 'format');
});

test('applyResult: eşik bildirimi pencere başına bir kez, mesaj örneği, açılış tetiği', () => {
  const r = NOW + 112 * MIN, wr = NOW + 101 * MIN;
  const mk = (s, w, f, rr) => ({ session: { pct: s, resetsAt: rr || r }, weekly: [{ key: 'all', name: null, pct: w, resetsAt: wr }, { key: 'fable', name: 'Fable', pct: f, resetsAt: wr }] });
  let st = UT.applyResult({}, { ok: true, status: 200, usage: mk(38, 84, 85) }, NOW, MIN);
  const th = st.events.filter((e) => e.type === 'threshold');
  assert.deepEqual(th.map((e) => e.key + ':' + e.th).sort(), ['wk:all:80', 'wk:fable:80']);
  st = UT.applyResult(st, { ok: true, status: 200, usage: mk(38, 85, 86) }, NOW + MIN, MIN);
  assert.equal(st.events.filter((e) => e.type === 'threshold').length, 0, 'tekrar yok');
  st = UT.applyResult(st, { ok: true, status: 200, usage: mk(40, 85, 96), pre: { pct: 38, resetsAt: r } }, NOW + 2 * MIN, MIN);
  assert.deepEqual(st.events.filter((e) => e.type === 'threshold').map((e) => e.key + ':' + e.th), ['wk:fable:95']);
  assert.deepEqual(st.samples, [2]);
  // haftalık sıfırlandı → kutlama
  const after = wr + 2 * MIN;
  const u2 = { session: { pct: 40, resetsAt: r }, weekly: [{ key: 'all', name: null, pct: 0, resetsAt: wr + 7 * DAY }, { key: 'fable', name: 'Fable', pct: 0, resetsAt: wr + 7 * DAY }] };
  st = UT.applyResult(st, { ok: true, status: 200, usage: u2 }, after, MIN);
  const cel = st.events.find((e) => e.type === 'celebrate');
  assert.ok(cel);
  assert.equal(cel.kind, 'weekly');
  assert.equal(st.state.celebrate.kind, 'weekly');
});

test('applyResult: tempo uyarısı pencerede bir kez (doluşa ≥10 dk)', () => {
  const r = NOW + 112 * MIN;
  const hist = rampHistory(53, 78, 60, NOW - MIN);
  let st = UT.applyResult({ history: hist }, { ok: true, status: 200, usage: { session: { pct: 78, resetsAt: r }, weekly: [] } }, NOW, MIN);
  assert.equal(st.events.filter((e) => e.type === 'tempo').length, 1);
  st = UT.applyResult(st, { ok: true, status: 200, usage: { session: { pct: 79, resetsAt: r }, weekly: [] } }, NOW + 2 * MIN, MIN);
  assert.equal(st.events.filter((e) => e.type === 'tempo').length, 0);
});

test('hafta günleri: haftanın gerçek başlangıcından 7 sütun, günlük artış', () => {
  const wr = Date.parse('2026-11-29T02:00:00+03:00');
  const start = wr - 7 * DAY;
  const daily = [9, 15, 18, 7, 12, 14, 9];
  const hist = [{ t: start - HOUR, s: 10, weekly: { all: 70 } }];
  let acc = 0;
  for (let d = 0; d < 7; d++) {
    for (let k = 1; k <= 4; k++) {
      const t = start + d * DAY + k * 4 * HOUR;
      if (t > NOW) break;
      acc += daily[d] / 4;
      hist.push({ t, s: 20 + k * 10, weekly: { all: acc } });
    }
  }
  const wd = UT.weekDays(hist, { key: 'all', pct: 84, resetsAt: wr }, NOW);
  assert.equal(new Date(wd.days[0].ds).getDay(), 0, 'Pazar başlar');
  assert.deepEqual(wd.days.map((d) => d.status), ['past', 'past', 'past', 'past', 'past', 'past', 'today']);
  assert.deepEqual(wd.days.map((d) => d.used), daily);
  assert.equal(wd.days[2].peak, 60);
  assert.equal(UT.weekDays([], { key: 'all', pct: 10, resetsAt: wr }, NOW).anyData, false);
  // hafta bitmemişse gelecek günler tahmin
  const wd2 = UT.weekDays(hist, { key: 'all', pct: 30, resetsAt: NOW + 3 * DAY }, NOW);
  assert.ok(wd2.days.filter((d) => d.status === 'future').every((d) => d.proj > 0));
  assert.equal(UT.relDay(wr, NOW), 'tonight');
});

test('efekt hızları: kritikte hızlansın kapalıyken --dc = --dw', () => {
  assert.deepEqual(UT.effectTimes({ speed: 'normal', ramp: false }), { dw: 2.2, dc: 2.2 });
  assert.deepEqual(UT.effectTimes({ speed: 'normal', ramp: true }), { dw: 2.2, dc: 1.21 });
  assert.deepEqual(UT.effectTimes({ speed: 'yavas', ramp: false }), { dw: 3.2, dc: 3.2 });
  assert.deepEqual(UT.effectTimes({ speed: 'hizli', ramp: false }), { dw: 1.3, dc: 1.3 });
});

// ---------------------------------------------------------------- UT3: "limits" listesi
test('limits listesi: oturum 21, haftalık 9, Fable 5 (eski anahtarlar yok sayılır)', () => {
  const r = UT.parseUsage(fx('usage-limits-2026-11.json'));
  assert.equal(r.ok, true);
  assert.equal(r.usage.session.pct, 21);
  assert.equal(r.usage.session.resetsAt, Date.parse('2026-11-29T18:30:00.370454+00:00'));
  assert.deepEqual(r.usage.weekly.map((w) => [w.key, w.name, w.pct]), [['all', null, 9], ['fable', 'Fable', 5]]);
  assert.equal(r.usage.weekly[1].resetsAt, Date.parse('2026-12-05T23:00:00.370599+00:00'));
  const m = UT.computeModel(r.usage, [], [], NOW);
  assert.equal(m.level, 'calm');
});

test('limits yok ya da boş → eski yöntem aynen', () => {
  const old = fx('usage-gercek.json');
  const a = UT.parseUsage(old);
  const b = UT.parseUsage(Object.assign({}, old, { limits: [] }));
  assert.deepEqual(b, a);
  assert.deepEqual(a.usage.weekly.map((w) => w.key), ['all', 'fable']);
  // limits'te tanınan öğe yoksa da eski yönteme düşülür
  assert.deepEqual(UT.parseUsage(Object.assign({}, old, { limits: [{ kind: 'gizemli', percent: 50 }] })), a);
});

test('limits: Fable %96 → haftalık seviye crit, çip Fable\'ı gösterir', () => {
  const j = fx('usage-limits-2026-11.json');
  j.limits[2].percent = 96;
  const r = UT.parseUsage(j);
  const m = UT.computeModel(r.usage, [], [], NOW);
  assert.equal(m.wkLv, 'crit');
  assert.equal(m.level, 'crit');
  assert.equal(m.driver, 'weekly');
  assert.equal(m.chip.kind, 'wk');
  assert.equal(m.chip.name, 'Fable');
  assert.equal(UT.chipText(m, tr, 'tr'), 'Fable limiti dolmak üzere');
  assert.equal(UT.chipText(m, en, 'en'), 'Fable limit almost full');
});

test('limits: bilinmeyen kind atlanır; ad yoksa surface, o da yoksa "Model"', () => {
  const j = fx('usage-limits-2026-11.json');
  j.limits.push({ kind: 'monthly_magic', group: 'x', percent: 99, resets_at: '2026-12-05T23:00:00Z' });
  j.limits.push(null, 'x', { kind: 'weekly_scoped', percent: 'yok', resets_at: null });
  j.limits.push({ kind: 'weekly_scoped', percent: 12, resets_at: '2026-12-05T23:00:00Z', scope: { model: null, surface: { display_name: 'Claude Code' } } });
  j.limits.push({ kind: 'weekly_scoped', percent: 140, resets_at: '2026-12-05T23:00:00Z', scope: null });
  const r = UT.parseUsage(j);
  assert.equal(r.ok, true);
  assert.deepEqual(r.usage.weekly.map((w) => [w.name, w.pct]), [[null, 9], ['Fable', 5], ['Claude Code', 12], ['Model', 100]]);
  assert.equal(new Set(r.usage.weekly.map((w) => w.key)).size, 4);
  assert.equal(r.usage.session.pct, 21);
});

// ---------------------------------------------------------------- UT4: rozet kipleri ve geçiş
test('badgeFor: off boş, pct yüzde, time süre; ibre rozetteki yüzdeyi izler, yoksa oturum', () => {
  const now = 1_000_000_000;
  const m = { si: { pct: 26, resetsAt: now + 90 * 60 * 1000 }, top: { pct: 70 } };
  const off = UT.badgeFor('off', m, now), pct = UT.badgeFor('pct', m, now), time = UT.badgeFor('time', m, now), week = UT.badgeFor('week', m, now);
  assert.equal(off.text, '');
  assert.equal(pct.text, '26');
  assert.equal(time.text, UT.hm(90 * 60 * 1000));
  assert.equal(week.text, '70');
  for (const r of [off, pct, time]) { assert.equal(r.needle, 26); assert.equal(r.angle, UT.kadranParts(26).needleDeg); }
  assert.equal(week.needle, 70); assert.equal(week.angle, UT.kadranParts(70).needleDeg);
});
test('varsayılan rozet kipi Kapalı', () => assert.equal(UT.DEFAULT_SETTINGS.icon, 'off'));
test('semverLess', () => {
  assert.equal(UT.semverLess('0.3.0', '0.4.0'), true);
  assert.equal(UT.semverLess('0.10.0', '0.4.0'), false);
  assert.equal(UT.semverLess('0.4.0', '0.10.0'), true);
  assert.equal(UT.semverLess('0.4.0', '0.4.0'), false);
});
test('migrateSettings: 0.3.0 → off; 0.4.0 ve yeni kurulum dokunmaz', () => {
  assert.equal(UT.migrateSettings({ reason: 'update', previousVersion: '0.3.0' }, { icon: 'pct' }).icon, 'off');
  assert.equal(UT.migrateSettings({ reason: 'update', previousVersion: '0.4.0' }, { icon: 'pct' }).icon, 'pct');
  assert.equal(UT.migrateSettings({ reason: 'install' }, { icon: 'time' }).icon, 'time');
  assert.equal(UT.migrateSettings({ reason: 'install' }, undefined).icon, 'off');
});
