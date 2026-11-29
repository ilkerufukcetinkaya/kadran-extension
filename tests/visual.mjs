// Görsel test: Playwright Chromium + chrome API taklidi + sabit saat (2026-11-29 00:19 +03:00).
// Çalıştır: npm run visual   (Chromium yoksa: npx playwright install chromium)
// Çıktı: tests/out/*.png, tests/out/karsilastir-*.png (prova ile yan yana), tests/out/rapor.json
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', 'out');
const PROVA = path.join(ROOT, 'prova', 'ekranlar');
fs.mkdirSync(OUT, { recursive: true });

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = Date.parse('2026-11-29T00:19:00+03:00');
const at = (hhmm, d = 0) => Date.parse('2026-11-29T' + hhmm + ':00+03:00') + d * DAY;
const SR = at('02:11'), WR = at('02:00');
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const ORGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/organizations.json'), 'utf8'));

// ------------------------------------------------------------------ yerel sunucu
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('yok'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;

// ------------------------------------------------------------------ veri üretimi
function usageJson(s, w, f, sr = SR, wr = WR) {
  return {
    five_hour: { utilization: s, resets_at: iso(sr) },
    seven_day: { utilization: w, resets_at: iso(wr) },
    seven_day_oauth_apps: null,
    seven_day_opus: null,
    seven_day_fable: { utilization: f, resets_at: iso(wr) }
  };
}
/** Prova ile aynı biçimde geçmiş: haftalık günlük [9,15,18,7,12,14,9], oturumda son 1 saatte +25 puan. */
function buildHistory(s, w, f, sr = SR, wr = WR) {
  const ws = wr - 7 * DAY, D = [9, 15, 18, 7, 12, 14, 9], sum = 84;
  const peaks = [40, 72, 91, 35, 66, 80, 50];
  const wAt = (t) => {
    if (t < ws) return 70;
    const i = Math.min(6, Math.floor((t - ws) / DAY));
    const ds = ws + i * DAY;
    const frac = i === 6 ? Math.min(1, (t - ds) / Math.max(1, NOW - ds)) : (t - ds) / DAY;
    let v = 0;
    for (let k = 0; k < i; k++) v += D[k];
    return (v + D[i] * frac) * w / sum;
  };
  const sStart = sr - 5 * HOUR;
  const pre = Math.max(0, s - 25);
  const SL = [2, 4, 3, 5, 6, 4, 2, 1, 3], slTot = SL.reduce((a, b) => a + b, 0);
  const RC = [5, 6, 7, 7];
  const sAt = (t) => {
    if (t >= sStart) {
      if (t <= NOW - HOUR) {
        const span = (NOW - HOUR) - sStart, q = span / SL.length;
        const k = Math.min(SL.length - 1, Math.floor((t - sStart) / q));
        let v = 0;
        for (let j = 0; j < k; j++) v += SL[j];
        v += SL[k] * ((t - sStart - k * q) / q);
        return pre * v / slTot;
      }
      const q = HOUR / 4, k = Math.min(3, Math.floor((t - (NOW - HOUR)) / q));
      let v = 0;
      for (let j = 0; j < k; j++) v += RC[j];
      v += RC[k] * ((t - (NOW - HOUR) - k * q) / q);
      return Math.min(s, pre + (s - pre) * v / 25);
    }
    const d = new Date(t), h = d.getHours() + d.getMinutes() / 60;
    const di = Math.max(0, Math.min(6, Math.floor((t - ws) / DAY)));
    return h >= 14 && h < 19 ? peaks[di] * (h - 14) / 5 : 0;
  };
  const out = [];
  for (let t = ws - HOUR; t <= NOW - MIN; t += t < NOW - 48 * HOUR ? 15 * MIN : MIN) {
    const wa = wAt(t);
    out.push({ t, s: Math.round(sAt(t) * 10) / 10, weekly: { all: Math.round(wa * 10) / 10, fable: Math.round(wa * f / Math.max(1, w) * 10) / 10 } });
  }
  return out;
}

// ------------------------------------------------------------------ chrome API taklidi (sayfada çalışır)
function chromeMock(cfg) {
  const L = { storage: [], msg: [] };
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const area = (name) => {
    const data = clone(cfg[name] || {});
    return {
      _data: data,
      get(keys) {
        const ks = keys == null ? Object.keys(data) : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
        const o = {};
        for (const k of ks) if (k in data) o[k] = clone(data[k]);
        return Promise.resolve(o);
      },
      set(obj) {
        const ch = {};
        for (const k of Object.keys(obj)) { ch[k] = { oldValue: clone(data[k]), newValue: clone(obj[k]) }; data[k] = clone(obj[k]); }
        setTimeout(() => L.storage.forEach((f) => f(clone(ch), name)), 0);
        return Promise.resolve();
      }
    };
  };
  const local = area('local'), sync = area('sync');
  window.__utEvents = [];
  window.__utFixture = cfg.fixture;
  window.chrome = {
    storage: { local, sync, onChanged: { addListener: (f) => L.storage.push(f) } },
    runtime: {
      id: 'test',
      getManifest: () => ({ version: '0.3.0' }),
      getURL: (p) => location.origin + '/' + p,
      onMessage: { addListener: (f) => L.msg.push(f) },
      sendMessage: async (msg) => {
        if (msg && msg.type === 'ut-result') {
          const o = await local.get(['ut_state', 'ut_history', 'ut_samples']);
          const out = globalThis.UT.applyResult({ state: o.ut_state, history: o.ut_history, samples: o.ut_samples }, msg.result, Date.now(), 60000);
          window.__utEvents.push(...out.events);
          await local.set({ ut_state: out.state, ut_history: out.history, ut_samples: out.samples });
          return { ok: true };
        }
        return { ok: false };
      }
    }
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/api/organizations')) {
      const f = window.__utFixture || {};
      const body = /\/usage$/.test(u) ? f.usage : f.orgs;
      return new Response(JSON.stringify(body), { status: /\/usage$/.test(u) ? (f.status || 200) : 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
}

const DEF = { lang: 'auto', fx: 'nabiz', party: 'konfeti', speed: 'normal', ramp: false, interval: 300, icon: 'pct', notify: true, inpage: true, sound: false, snoozeUntil: 0, place: 'kutu' };

// ------------------------------------------------------------------ kontroller (sayfada çalışır)
function checkShelfInPage() {
  const issues = [];
  const host = document.getElementById('ut-usage-tracker');
  if (!host || !host.shadowRoot) return ['şerit yok'];
  const root = host.shadowRoot;
  const sh = root.querySelector('.shelf');
  if (!sh) return ['.shelf yok'];
  const desc = (el) => el.tagName.toLowerCase() + (el.className && el.className.baseVal === undefined && el.className ? '.' + String(el.className).split(' ').join('.') : '') + ' "' + (el.textContent || '').trim().slice(0, 30) + '"';
  const R = sh.getBoundingClientRect();
  if (R.left < -0.5 || R.right > document.documentElement.clientWidth + 0.5) issues.push('şerit görünüm alanı dışında');
  if (sh.scrollWidth > sh.clientWidth + 1) issues.push('şerit taşıyor ' + sh.scrollWidth + '>' + sh.clientWidth);
  const deco = (el) => el.closest('[aria-hidden="true"]') || el.classList.contains('rp');
  for (const el of sh.querySelectorAll('*')) {
    if (deco(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    if (r.left < R.left - 1 || r.right > R.right + 1) issues.push('şerit dışına taşan: ' + desc(el));
    if (cs.display !== 'inline' && el.children.length === 0 && (el.textContent || '').trim() && el.scrollWidth > el.clientWidth + 1) issues.push('kırpılan metin: ' + desc(el));
  }
  const kids = Array.from(sh.children).filter((k) => { const cs = getComputedStyle(k); return cs.position !== 'absolute' && cs.display !== 'none' && k.getClientRects().length; });
  for (const k of kids) if (k.scrollWidth > k.clientWidth + 1) issues.push('içeriği taşan bölüm: ' + desc(k));
  // görünür öğeler birbirinin üstüne binmesin (yaprak düzeyinde)
  const leaves = Array.from(sh.querySelectorAll('span, a, button, svg')).filter((el) => {
    if (deco(el) || el.closest('svg') !== null && el.tagName.toLowerCase() !== 'svg') return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'absolute' || !el.getClientRects().length) return false;
    return el.tagName.toLowerCase() === 'svg' || (el.children.length === 0 && (el.textContent || '').trim());
  });
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
    const a = leaves[i].getBoundingClientRect(), b = leaves[j].getBoundingClientRect();
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 1 && oy > 1) issues.push('üst üste binen: ' + desc(leaves[i]) + ' / ' + desc(leaves[j]));
  }
  for (let i = 0; i + 1 < kids.length; i++) {
    const a = kids[i].getBoundingClientRect(), b = kids[i + 1].getBoundingClientRect();
    if (a.width && b.width && a.right > b.left + 0.5) issues.push('üst üste binen: ' + desc(kids[i]) + ' / ' + desc(kids[i + 1]));
  }
  for (const b of root.querySelectorAll('button, a')) {
    if (!b.getClientRects().length || getComputedStyle(b).display === 'none') continue;
    if (b.scrollWidth > b.clientWidth + 1) issues.push('düğme yazısı taşıyor: ' + desc(b));
  }
  for (const box of root.querySelectorAll('[role="dialog"], [role="menu"]')) {
    const r = box.getBoundingClientRect();
    if (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5 || r.top < -0.5) issues.push('açılır kutu görünüm alanı dışında: ' + box.getAttribute('role'));
    for (const el of box.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || !el.getClientRects().length) continue;
      const q = el.getBoundingClientRect();
      if (q.width && (q.left < r.left - 1 || q.right > r.right + 1)) issues.push('kutu dışına taşan: ' + desc(el));
      if (cs.display !== 'inline' && el.children.length === 0 && (el.textContent || '').trim() && el.scrollWidth > el.clientWidth + 1) issues.push('kutuda kırpılan metin: ' + desc(el));
    }
  }
  return issues;
}
function checkPopupInPage() {
  const issues = [];
  const app = document.getElementById('app');
  const W = app.getBoundingClientRect().right;
  const desc = (el) => el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 34) + '"';
  for (const el of app.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.right > W + 0.5) issues.push('panel dışına taşan: ' + desc(el));
    const p = el.parentElement;
    if (p && p !== app && r.width) {
      const pr = p.getBoundingClientRect(), pcs = getComputedStyle(p);
      if (pcs.overflowX !== 'visible' && (r.right > pr.right + 1 || r.left < pr.left - 1)) issues.push('kırpılan: ' + desc(el));
    }
    if (cs.display !== 'inline' && el.children.length === 0 && (el.textContent || '').trim() && el.scrollWidth > el.clientWidth + 1) issues.push('kırpılan metin: ' + desc(el));
  }
  for (const b of app.querySelectorAll('button, a')) if (b.scrollWidth > b.clientWidth + 1) issues.push('düğme yazısı taşıyor: ' + desc(b));
  // grafik etiketleri üst üste binmesin
  for (const row of app.querySelectorAll('div[style*="height: 14px"]')) {
    const sp = Array.from(row.children).map((c) => c.getBoundingClientRect());
    for (let i = 0; i + 1 < sp.length; i++) if (sp[i].right > sp[i + 1].left + 0.5) issues.push('zaman etiketleri üst üste');
  }
  return issues;
}

// ------------------------------------------------------------------ karşılaştırma görüntüsü
function label(text, w) {
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="44"><rect width="100%" height="100%" fill="#1C1B19"/><text x="14" y="29" font-family="Helvetica, Arial" font-size="22" font-weight="700" fill="#EDEBE6">' + text + '</text></svg>');
}
async function sideBySide(name, a, b, la = 'PROVA', lb = 'ÜRÜN (test)') {
  const H = 900;
  const ia = await sharp(a).resize({ height: H }).png().toBuffer({ resolveWithObject: true });
  const ib = await sharp(b).resize({ height: H }).png().toBuffer({ resolveWithObject: true });
  const W = ia.info.width + ib.info.width + 20;
  await sharp({ create: { width: W, height: H + 44, channels: 3, background: '#888888' } })
    .composite([
      { input: label(la, ia.info.width), left: 0, top: 0 }, { input: ia.data, left: 0, top: 44 },
      { input: label(lb, ib.info.width), left: ia.info.width + 20, top: 0 }, { input: ib.data, left: ia.info.width + 20, top: 44 }
    ]).png().toFile(path.join(OUT, 'karsilastir-' + name + '.png'));
}
/** Şerit: üstte iki kırpıntı alt alta (aynı ölçek), altta tam görüntüler yan yana. */
async function shelfCompare(name, provaFile, mineFile, mineCrop) {
  const pc = await sharp(provaFile).extract({ left: 1000, top: 1180, width: 1480, height: 440 }).png().toBuffer();
  const mc = await sharp(mineFile).extract(mineCrop).resize(1480, 440, { fit: 'contain', background: '#888888' }).png().toBuffer();
  const pf = await sharp(provaFile).resize({ width: 730 }).png().toBuffer({ resolveWithObject: true });
  const mf = await sharp(mineFile).resize({ width: 730 }).png().toBuffer({ resolveWithObject: true });
  const fullH = Math.max(pf.info.height, mf.info.height);
  const H = 44 + 440 + 44 + 440 + 20 + 44 + fullH;
  await sharp({ create: { width: 1480, height: H, channels: 3, background: '#888888' } })
    .composite([
      { input: label('PROVA — şerit', 1480), left: 0, top: 0 }, { input: pc, left: 0, top: 44 },
      { input: label('ÜRÜN (test) — şerit', 1480), left: 0, top: 528 }, { input: mc, left: 0, top: 572 },
      { input: label('tam görüntü: solda prova, sağda ürün', 1480), left: 0, top: 1032 },
      { input: pf.data, left: 0, top: 1076 }, { input: mf.data, left: 750, top: 1076 }
    ]).png().toFile(path.join(OUT, 'karsilastir-' + name + '.png'));
}

// ------------------------------------------------------------------ çalıştırma
const browser = await chromium.launch();
const report = { sayfalar: [], sorunlar: [], konsol: [] };
const addIssues = (name, list) => { for (const i of list) report.sorunlar.push(name + ': ' + i); report.sayfalar.push({ ad: name, sorun: list.length }); };

async function newPage({ locale = 'tr-TR', viewport = { width: 1104, height: 700 }, cfg, reduced = false }) {
  const ctx = await browser.newContext({ locale, timezoneId: 'Europe/Istanbul', viewport, deviceScaleFactor: 2, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  page.__errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page.__errors.push(m.text()); });
  page.on('pageerror', (e) => page.__errors.push(String(e)));
  await page.clock.setFixedTime(NOW);
  await ctx.addInitScript(chromeMock, cfg);
  return { ctx, page };
}
async function finish(name, page, ctx) {
  for (const e of page.__errors) report.konsol.push(name + ': ' + e);
  await ctx.close();
}

function chatCfg({ s, w, f, lang = 'tr', place = 'kutu', settings = {}, sr = SR, wr = WR, state = null, history = null, samples = [0.8, 0.8, 0.8], notify = null, status = 200, usage = null }) {
  return {
    local: { ut_history: history || buildHistory(s, w, f, sr, wr), ut_samples: samples, ...(state ? { ut_state: state } : {}), ...(notify ? { ut_notify: notify } : {}) },
    sync: { ut_settings: Object.assign({}, DEF, { lang, place }, settings) },
    fixture: { orgs: ORGS, usage: usage || usageJson(s, w, f, sr, wr), status }
  };
}
async function openChat(cfg, opts = {}) {
  const { ctx, page } = await newPage({ locale: opts.locale || 'tr-TR', viewport: opts.viewport, cfg, reduced: opts.reduced });
  await page.goto(BASE + '/tests/fixture-chat.html' + (opts.query || ''));
  if (opts.lang === 'en') await page.evaluate(() => { document.querySelector('.ed').dataset.placeholder = 'Write a message…'; document.documentElement.lang = 'en'; });
  if (opts.noWait) return { ctx, page };
  await page.waitForFunction(() => { const h = document.getElementById('ut-usage-tracker'); return h && h.shadowRoot && h.shadowRoot.querySelector('.shelf'); }, null, { timeout: 8000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200); // dolgu geçişi 0,9 sn
  return { ctx, page };
}
async function hostBox(page) {
  return page.evaluate(() => { const r = document.getElementById('ut-usage-tracker').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
}

const SIM = [
  ['01', 'sakin', 45, 40, 35], ['02', 'dikkat', 78, 60, 55], ['03', 'kritik', 93, 70, 66], ['04', 'oturum-doldu', 100, 70, 66],
  ['05', 'haber-verilecek', 100, 70, 66], ['06', 'haftalik-yakin', 38, 84, 85], ['07', 'haftalik-doldu', 38, 100, 100]
];

// 1) Şerit: 7 durum × tr/en
for (const lang of ['tr', 'en']) {
  for (const [no, ad, s, w, f] of SIM) {
    const name = 'serit-' + no + '-' + ad + '-' + lang;
    const { ctx, page } = await openChat(chatCfg({ s, w, f, lang }), { lang, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
    if (ad === 'haber-verilecek') {
      await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="notify"]').click());
      await page.waitForTimeout(300);
    }
    const file = path.join(OUT, name + '.png');
    await page.screenshot({ path: file });
    addIssues(name, await page.evaluate(checkShelfInPage));
    const hb = await hostBox(page);
    const crop = { left: Math.max(0, Math.round((hb.x - 20) * 2)), top: Math.max(0, Math.round((hb.y - 62) * 2)), width: 1480, height: 440 };
    crop.width = Math.min(crop.width, 2208 - crop.left);
    crop.height = Math.min(crop.height, 1400 - crop.top);
    const provaName = lang === 'tr' ? 'sim-' + no + '-' + { sakin: 'sakin', dikkat: 'dikkat', kritik: 'kritik', 'oturum-doldu': 'oturum-doldu', 'haber-verilecek': 'haber-verilecek', 'haftalik-yakin': 'haftalik-yakin', 'haftalik-doldu': 'haftalik-doldu' }[ad] + '.png' : (ad === 'dikkat' ? 'sim-11-en.png' : null);
    if (provaName) await shelfCompare(lang === 'tr' ? 'sim-' + no : 'sim-11-en', path.join(PROVA, provaName), file, crop);
    await finish(name, page, ctx);
  }
}

// 2) Açılış efektleri (konfeti haftalık / dalga ve halka oturum)
{
  const cases = [
    ['08', 'konfeti', 'weekly'], ['09', 'dalga', 'session'], ['10', 'halka', 'session']
  ];
  for (const [no, party, kind] of cases) {
    const name = 'serit-' + no + '-acilis-' + party;
    let prevUsage, newUsage;
    if (kind === 'weekly') {
      prevUsage = { session: { pct: 38, resetsAt: SR }, weekly: [{ key: 'all', name: null, pct: 100, resetsAt: NOW - MIN }, { key: 'fable', name: 'Fable', pct: 100, resetsAt: NOW - MIN }] };
      newUsage = usageJson(0, 0, 0, NOW + 5 * HOUR - MIN, NOW + 7 * DAY);
    } else {
      prevUsage = { session: { pct: 100, resetsAt: NOW - MIN }, weekly: [{ key: 'all', name: null, pct: 60, resetsAt: WR }, { key: 'fable', name: 'Fable', pct: 55, resetsAt: WR }] };
      newUsage = usageJson(0, 60, 55, NOW + 5 * HOUR, WR);
    }
    const state = { usage: prevUsage, org: null, lastOk: NOW - 2 * MIN, lastTry: NOW - 2 * MIN, error: null, intervalMs: null, notified: {}, levels: { session: kind === 'session' ? 'full' : 'calm' }, celebrate: null };
    const cfg = chatCfg({ s: 0, w: 0, f: 0, settings: { party }, state, history: [], usage: newUsage });
    const { ctx, page } = await openChat(cfg, { noWait: true });
    await page.waitForFunction(() => { const h = document.getElementById('ut-usage-tracker'); return h && h.shadowRoot && h.shadowRoot.querySelector('.toast'); }, null, { timeout: 8000 });
    await page.waitForTimeout(party === 'konfeti' ? 450 : party === 'halka' ? 500 : 650);
    const file = path.join(OUT, name + '.png');
    await page.screenshot({ path: file });
    const ev = await page.evaluate(() => window.__utEvents.filter((e) => e.type === 'celebrate').map((e) => e.kind));
    if (ev[0] !== kind) report.sorunlar.push(name + ': açılış tetiği beklenen ' + kind + ', gelen ' + JSON.stringify(ev));
    const toast = await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.toast').textContent);
    report.sayfalar.push({ ad: name, toast });
    const hb = await hostBox(page);
    await shelfCompare('sim-' + no, path.join(PROVA, 'sim-' + no + '-acilis-' + party + '.png'), file, { left: Math.max(0, Math.round((hb.x - 20) * 2)), top: Math.max(0, Math.round((hb.y - 62) * 2)), width: Math.min(1480, 2208 - Math.max(0, Math.round((hb.x - 20) * 2))), height: Math.min(440, 1400 - Math.max(0, Math.round((hb.y - 62) * 2))) });
    await finish(name, page, ctx);
  }
  // görünmeyen sekme: tetik yok; görünür olunca oynar (10 dk içinde) — davranış birim testte ve kodda; burada yalnız azaltılmış hareket
  const prevUsage = { session: { pct: 100, resetsAt: NOW - MIN }, weekly: [{ key: 'all', name: null, pct: 60, resetsAt: WR }] };
  const state = { usage: prevUsage, org: null, lastOk: NOW - 2 * MIN, lastTry: NOW - 2 * MIN, error: null, intervalMs: null, notified: {}, levels: { session: 'full' }, celebrate: null };
  const { ctx, page } = await openChat(chatCfg({ s: 0, w: 60, f: 55, state, history: [], usage: usageJson(0, 60, 55, NOW + 5 * HOUR, WR) }), { noWait: true, reduced: true });
  await page.waitForFunction(() => { const h = document.getElementById('ut-usage-tracker'); return h && h.shadowRoot && h.shadowRoot.querySelector('.toast'); }, null, { timeout: 8000 });
  const conf = await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelectorAll('.cf, .rp, .wave').length);
  if (conf) report.sorunlar.push('hareketi-azalt: efekt oynadı (' + conf + ' öğe)');
  report.sayfalar.push({ ad: 'serit-hareketi-azalt', efektOgesi: conf });
  await finish('serit-hareketi-azalt', page, ctx);
}

// 3) Yerleşimler, ayrıntı, menü, ince çizgi, kart silme, kart yok, dar pencere, karanlık tema
{
  const yerVp = { width: 1280, height: 672 };
  const base = { s: 64, w: 38, f: 52 };
  for (const lang of ['tr', 'en']) {
    const lc = lang === 'tr' ? 'tr-TR' : 'en-US';
    // ayrıntı kutusu (kutu)
    let { ctx, page } = await openChat(chatCfg({ ...base, lang }), { viewport: yerVp, query: '?app=1', lang, locale: lc });
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').click());
    await page.waitForTimeout(400);
    let file = path.join(OUT, 'yer-01-ayrinti-' + lang + '.png');
    await page.screenshot({ path: file });
    addIssues('yer-01-ayrinti-' + lang, await page.evaluate(checkShelfInPage));
    if (lang === 'tr') await sideBySide('yer-01', path.join(PROVA, 'yer-01-ayrinti-kutusu.png'), file);
    // Esc kapatır
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if (await page.evaluate(() => !!document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[role="dialog"]'))) report.sorunlar.push('yer-01-' + lang + ': Esc ayrıntıyı kapatmadı');
    // dışarı tık kapatır
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').click());
    await page.mouse.click(300, 200);
    await page.waitForTimeout(200);
    if (await page.evaluate(() => !!document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[role="dialog"]'))) report.sorunlar.push('yer-01-' + lang + ': dışarı tık ayrıntıyı kapatmadı');
    // menü
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="menu"]').click());
    await page.waitForTimeout(400);
    file = path.join(OUT, 'yer-02-menu-' + lang + '.png');
    await page.screenshot({ path: file });
    addIssues('yer-02-menu-' + lang, await page.evaluate(checkShelfInPage));
    if (lang === 'tr') await sideBySide('yer-02', path.join(PROVA, 'yer-02-yerlesim-menusu.png'), file);
    // üst bant
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="place"][data-v="ust"]').click());
    await page.waitForTimeout(600);
    file = path.join(OUT, 'yer-03-ust-' + lang + '.png');
    await page.screenshot({ path: file });
    addIssues('yer-03-ust-' + lang, await page.evaluate(checkShelfInPage));
    const fixedTop = await page.evaluate(() => { const h = document.getElementById('ut-usage-tracker'); return getComputedStyle(h).position === 'fixed' && h.getBoundingClientRect().top === document.getElementById('scroll').getBoundingClientRect().top && Math.round(h.shadowRoot.querySelector('.shelf').getBoundingClientRect().height) === 46; });
    if (!fixedTop) report.sorunlar.push('yer-03-' + lang + ': üst bant 46 px sabit değil ya da kaydırma alanının tepesinde değil');
    if (lang === 'tr') await sideBySide('yer-03', path.join(PROVA, 'yer-03-ust-serit.png'), file);
    // üstte ayrıntı aşağı açılır
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').click());
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'yer-03b-ust-ayrinti-' + lang + '.png') });
    addIssues('yer-03b-ust-ayrinti-' + lang, await page.evaluate(checkShelfInPage));
    await page.keyboard.press('Escape');
    // ince çizgi
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="toLine"]').click());
    await page.waitForTimeout(600);
    file = path.join(OUT, 'yer-04-cizgi-' + lang + '.png');
    await page.screenshot({ path: file });
    const lineH = await page.evaluate(() => Math.round(document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').getBoundingClientRect().height));
    if (lineH !== 6) report.sorunlar.push('yer-04-' + lang + ': ince çizgi yüksekliği ' + lineH);
    if (lang === 'tr') await sideBySide('yer-04', path.join(PROVA, 'yer-04-ince-cizgi.png'), file);
    // çizgiden dönüş
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="toUst"]').click());
    await page.waitForTimeout(500);
    const back = await page.evaluate(() => Math.round(document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').getBoundingClientRect().height));
    if (back !== 46) report.sorunlar.push('yer-04-' + lang + ': ince çizgiden üst banda dönmedi (' + back + ')');
    report.sayfalar.push({ ad: 'cizgiden-donus-' + lang, yukseklik: back });
    await finish('yer-' + lang, page, ctx);

    // kart silinip geri eklenince raf geri gelir
    ({ ctx, page } = await openChat(chatCfg({ ...base, lang }), { lang, locale: lc }));
    await page.evaluate(() => { const c = document.getElementById('composer'); window.__cl = c.cloneNode(true); c.remove(); });
    await page.waitForTimeout(500);
    const gone = await page.evaluate(() => !document.getElementById('ut-usage-tracker') || !document.getElementById('ut-usage-tracker').isConnected);
    await page.evaluate(() => document.querySelector('.wrap').appendChild(window.__cl));
    await page.waitForTimeout(600);
    const backOk = await page.evaluate(() => { const h = document.getElementById('ut-usage-tracker'); return !!h && h.isConnected && h.nextElementSibling === document.getElementById('composer'); });
    if (!backOk) report.sorunlar.push('kart-geri-' + lang + ': raf geri eklenmedi');
    report.sayfalar.push({ ad: 'kart-sil-geri-ekle-' + lang, silinince_kalkti: gone, geri_geldi: backOk });
    await page.screenshot({ path: path.join(OUT, 'yer-kart-geri-' + lang + '.png') });
    addIssues('yer-kart-geri-' + lang, await page.evaluate(checkShelfInPage));
    await finish('kart-geri-' + lang, page, ctx);

    // kart yokken 8 sn sonra geçici "ust"
    ({ ctx, page } = await openChat(chatCfg({ ...base, lang }), { lang, locale: lc, query: '?nocard=1', noWait: true }));
    await page.waitForTimeout(1500);
    const early = await page.evaluate(() => !!document.getElementById('ut-usage-tracker') && document.getElementById('ut-usage-tracker').isConnected);
    await page.clock.setFixedTime(NOW + 9000);
    await page.waitForTimeout(1600);
    const tmp = await page.evaluate(() => { const h = document.getElementById('ut-usage-tracker'); return !!h && h.isConnected && getComputedStyle(h).position === 'fixed'; });
    if (early || !tmp) report.sorunlar.push('kart-yok-' + lang + ': geçici üst bant beklenmedi davranış (erken=' + early + ', ust=' + tmp + ')');
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="menu"]').click());
    await page.waitForTimeout(400);
    const note = await page.evaluate(() => (document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[role="note"]') || {}).textContent || '');
    if (!note) report.sorunlar.push('kart-yok-' + lang + ': menüde "Mesaj kutusu bulunamadı" notu yok');
    report.sayfalar.push({ ad: 'kart-yok-' + lang, not: note });
    await page.screenshot({ path: path.join(OUT, 'yer-kart-yok-' + lang + '.png') });
    addIssues('yer-kart-yok-' + lang, await page.evaluate(checkShelfInPage));
    await finish('kart-yok-' + lang, page, ctx);

    // dar pencere (760 px) — her durum
    for (const [no, ad, s, w, f] of SIM) {
      const name = 'dar-' + no + '-' + ad + '-' + lang;
      ({ ctx, page } = await openChat(chatCfg({ s, w, f, lang }), { lang, locale: lc, viewport: { width: 760, height: 672 } }));
      const file2 = path.join(OUT, name + '.png');
      if (ad === 'haber-verilecek') { await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="notify"]').click()); await page.waitForTimeout(300); }
      await page.screenshot({ path: file2 });
      addIssues(name, await page.evaluate(checkShelfInPage));
      if (lang === 'tr' && no === '02') await sideBySide('yer-05', path.join(PROVA, 'yer-05-dar-pencere.png'), file2);
      await finish(name, page, ctx);
    }

    // çok dar kutu (520 px pencere, kart ≈ 470 px): sıkıştırma kademeleri
    for (const [no, ad, s, w, f] of SIM) {
      const name = 'cokdar-' + no + '-' + ad + '-' + lang;
      ({ ctx, page } = await openChat(chatCfg({ s, w, f, lang }), { lang, locale: lc, viewport: { width: 520, height: 600 } }));
      const comp = await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.sim').getAttribute('data-compact'));
      if (ad === 'haber-verilecek') { await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="notify"]').click()); await page.waitForTimeout(300); }
      await page.screenshot({ path: path.join(OUT, name + '.png') });
      addIssues(name, await page.evaluate(checkShelfInPage));
      report.sayfalar.push({ ad: name, sikistirma: Number(comp) });
      report.sikistirma = Object.assign(report.sikistirma || {}, { [name]: Number(comp) });
      await finish(name, page, ctx);
    }

    // karanlık tema
    for (const [no, ad, s, w, f] of [SIM[1], SIM[2], SIM[5]]) {
      const name = 'karanlik-' + no + '-' + ad + '-' + lang;
      ({ ctx, page } = await openChat(chatCfg({ s, w, f, lang }), { lang, locale: lc, query: '?dark=1' }));
      const isDark = await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.sim').classList.contains('dark'));
      if (!isDark) report.sorunlar.push(name + ': karanlık tema algılanmadı');
      await page.screenshot({ path: path.join(OUT, name + '.png') });
      addIssues(name, await page.evaluate(checkShelfInPage));
      await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').click());
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, name + '-ayrinti.png') });
      addIssues(name + '-ayrinti', await page.evaluate(checkShelfInPage));
      await finish(name, page, ctx);
    }
  }
  // şerit kapalı / oturum yok → hiçbir şey çizilmez
  for (const [nm, cfg] of [['serit-kapali', chatCfg({ ...base, settings: { inpage: false } })], ['oturum-yok', chatCfg({ ...base, status: 401 })]]) {
    const { ctx, page } = await openChat(cfg, { noWait: true });
    await page.waitForTimeout(1500);
    const drawn = await page.evaluate(() => !!document.getElementById('ut-usage-tracker') && document.getElementById('ut-usage-tracker').isConnected);
    if (drawn) report.sorunlar.push(nm + ': sayfaya şerit çizildi');
    report.sayfalar.push({ ad: nm, cizildi: drawn });
    await finish(nm, page, ctx);
  }
  // gönderim → yanıt bitişi algılama (akış göstergesi kaybolunca 3 sn sonra yenile)
  {
    const { ctx, page } = await openChat(chatCfg({ ...base }));
    await page.evaluate(() => {
      window.__fetches = [];
      const f = window.fetch;
      window.fetch = (u, o) => { if (String(u).includes('/usage')) window.__fetches.push(String(u)); return f(u, o); };
    });
    await page.clock.setFixedTime(NOW + 15000);
    await page.click('.ed');
    await page.keyboard.type('merhaba');
    await page.keyboard.press('Enter');
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'strm'; d.setAttribute('data-is-streaming', 'true'); document.body.appendChild(d); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => document.getElementById('strm').remove());
    await page.waitForTimeout(4200);
    const n = await page.evaluate(() => window.__fetches.length);
    if (n < 1) report.sorunlar.push('yanit-bitisi: yanıt bitince yenileme yapılmadı');
    report.sayfalar.push({ ad: 'yanit-bitisi', yenileme: n });
    await finish('yanit-bitisi', page, ctx);
  }
}

// 3b) "Sohbetin üst kenarında": bant kaydırma alanına bağlı (sahte claude.ai düzeni: 260 px fixed kenar çubuğu, 56 px sticky başlık)
{
  const vp = { width: 1280, height: 672 };
  const base = { s: 64, w: 38, f: 52 };
  const geo = () => {
    const R = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const h = document.getElementById('ut-usage-tracker');
    const sc = document.getElementById('scroll');
    return {
      band: h && h.isConnected ? R(h) : null, pos: h ? getComputedStyle(h).position : null,
      shelfH: h && h.shadowRoot.querySelector('.shelf') ? Math.round(h.shadowRoot.querySelector('.shelf').getBoundingClientRect().height) : 0,
      scroll: R(sc), logo: R(document.getElementById('logo')), hdr: R(document.getElementById('hdr')), composer: R(document.getElementById('composer')),
      padInline: sc.style.paddingTop, padCs: getComputedStyle(sc).paddingTop,
      nextIsComposer: !!h && h.nextElementSibling === document.getElementById('composer'),
      dialog: h && h.shadowRoot.querySelector('[role="dialog"]') ? R(h.shadowRoot.querySelector('[role="dialog"]')) : null,
      menu: h && h.shadowRoot.querySelector('[role="menu"]') ? R(h.shadowRoot.querySelector('[role="menu"]')) : null
    };
  };
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const near = (a, b) => Math.abs(a - b) <= 0.5;
  for (const lang of ['tr', 'en']) {
    const lc = lang === 'tr' ? 'tr-TR' : 'en-US';
    const nm = 'ust-kenar-' + lang;
    const bad = (msg) => report.sorunlar.push(nm + ': ' + msg);
    const { ctx, page } = await openChat(chatCfg({ ...base, lang, place: 'ust' }), { viewport: vp, query: '?app=1', lang, locale: lc });
    let g = await page.evaluate(geo);
    if (g.pos !== 'fixed' || g.shelfH !== 46) bad('bant 46 px fixed değil (' + g.pos + ', ' + g.shelfH + ')');
    if (hit(g.band, g.logo)) bad('bant kenar çubuğu logosunu örtüyor');
    if (hit(g.band, g.hdr)) bad('bant sohbet başlığını örtüyor');
    if (!near(g.band.left, g.scroll.left)) bad('bant left ' + g.band.left + ' ≠ kaydırma alanı left ' + g.scroll.left);
    if (!near(g.band.top, g.scroll.top) || !near(g.band.width, g.scroll.width)) bad('bant top/genişlik kaydırma alanıyla aynı değil');
    if (g.padCs !== (26 + 46) + 'px') bad('kaydırma alanına üst boşluk eklenmedi (' + g.padCs + ')');
    await page.screenshot({ path: path.join(OUT, nm + '.png') });
    addIssues(nm, await page.evaluate(checkShelfInPage));
    report.sayfalar.push({ ad: nm + '-konum', bant: g.band, kaydirma: g.scroll });
    // ayrıntı ve menü yeni konuma göre açılır
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('.shelf').click());
    await page.waitForTimeout(400);
    g = await page.evaluate(geo);
    if (!g.dialog || g.dialog.left < g.band.left || g.dialog.top < g.band.bottom) bad('ayrıntı kutusu bandın altında/içinde açılmadı');
    await page.screenshot({ path: path.join(OUT, nm + '-ayrinti.png') });
    addIssues(nm + '-ayrinti', await page.evaluate(checkShelfInPage));
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="menu"]').click());
    await page.waitForTimeout(400);
    g = await page.evaluate(geo);
    if (!g.menu || g.menu.right > g.band.right + 0.5 || g.menu.top < g.band.bottom - 4 || g.menu.left < g.band.left) bad('menü bandın sağ altında açılmadı');
    const desc = await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-v="ust"]').textContent);
    if (!desc.includes(lang === 'tr' ? 'Sohbet alanının tepesinde ince bant' : 'Thin band at the top of the chat')) bad('menü açıklaması: ' + desc);
    await page.screenshot({ path: path.join(OUT, nm + '-menu.png') });
    addIssues(nm + '-menu', await page.evaluate(checkShelfInPage));
    await page.keyboard.press('Escape');
    // kenar çubuğu kapanınca bant sola kayar (ResizeObserver)
    await page.evaluate(() => document.documentElement.classList.add('noside'));
    await page.waitForTimeout(400);
    g = await page.evaluate(geo);
    if (!near(g.band.left, 0) || !near(g.band.left, g.scroll.left) || !near(g.band.width, g.scroll.width)) bad('kenar çubuğu kapanınca bant kaymadı (left ' + g.band.left + ', genişlik ' + g.band.width + '/' + g.scroll.width + ')');
    await page.screenshot({ path: path.join(OUT, nm + '-kenar-kapali.png') });
    addIssues(nm + '-kenar-kapali', await page.evaluate(checkShelfInPage));
    await page.evaluate(() => document.documentElement.classList.remove('noside'));
    await page.waitForTimeout(400);
    g = await page.evaluate(geo);
    if (!near(g.band.left, 260)) bad('kenar çubuğu açılınca bant geri kaymadı (left ' + g.band.left + ')');
    // yerleşim değişince eski üst boşluk geri konur
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="menu"]').click());
    await page.waitForTimeout(200);
    await page.evaluate(() => document.getElementById('ut-usage-tracker').shadowRoot.querySelector('[data-act="place"][data-v="kutu"]').click());
    await page.waitForTimeout(500);
    g = await page.evaluate(geo);
    if (g.padInline !== '' || g.padCs !== '26px' || !g.nextIsComposer) bad('kutuya geçince üst boşluk geri konmadı ya da raf kutuda değil (' + g.padInline + ', ' + g.padCs + ')');
    await finish(nm, page, ctx);

    // kaydırma alanı yok (boş sohbet): o an mesaj kutusunun üstünde; kaydırma alanı belirince üst kenara döner
    const nm2 = 'ust-kaydirma-yok-' + lang;
    const bad2 = (msg) => report.sorunlar.push(nm2 + ': ' + msg);
    const r2 = await openChat(chatCfg({ ...base, lang, place: 'ust' }), { viewport: vp, query: '?app=1&noscroll=1', lang, locale: lc });
    g = await r2.page.evaluate(geo);
    if (!g.band || g.pos === 'fixed' || !g.nextIsComposer || g.band.bottom > g.composer.top + 1) bad2('bant mesaj kutusunun üstünde değil (' + g.pos + ')');
    if (g.padInline !== '') bad2('kaydırma alanı yokken üst boşluk eklendi');
    const keep = await r2.page.evaluate(() => window.chrome.storage.sync._data.ut_settings.place);
    if (keep !== 'ust') bad2('kullanıcı seçimi değişti: ' + keep);
    await r2.page.screenshot({ path: path.join(OUT, nm2 + '.png') });
    addIssues(nm2, await r2.page.evaluate(checkShelfInPage));
    await r2.page.evaluate(() => document.documentElement.classList.remove('noscroll'));
    await r2.page.waitForTimeout(1500);
    g = await r2.page.evaluate(geo);
    if (g.pos !== 'fixed' || !near(g.band.top, g.scroll.top) || !near(g.band.left, g.scroll.left)) bad2('kaydırma alanı belirince üst kenara dönmedi (' + g.pos + ')');
    await r2.page.screenshot({ path: path.join(OUT, nm2 + '-sonra.png') });
    report.sayfalar.push({ ad: nm2, sonra: g.band });
    await finish(nm2, r2.page, r2.ctx);
  }
}

// 3c) Araç çubuğu simgesi (Kadran kadranı) — background.js'teki çizim, 16/32 px ve büyütülmüş önizleme
{
  const bg = fs.readFileSync(path.join(ROOT, 'src/background.js'), 'utf8');
  const fn = bg.slice(bg.indexOf('function drawKadran('), bg.indexOf('/** Veri eski mi'));
  const { ctx, page } = await newPage({ viewport: { width: 400, height: 200 }, cfg: { local: {}, sync: {}, fixture: {} } });
  await page.goto(BASE + '/tests/fixture-chat.html?nocard=1');
  const cases = [[0, 'calm'], [8, 'calm'], [38, 'calm'], [72, 'warn'], [93, 'crit'], [100, 'full']];
  const pngs = await page.evaluate(async ({ src, cases }) => {
    // eslint-disable-next-line no-new-func
    const drawKadran = new Function('UT', src + '; return drawKadran;')(globalThis.UT);
    const out = [];
    for (const [p, lv] of cases) for (const size of [16, 32, 128]) {
      const img = drawKadran(size, p, lv);
      const c = new OffscreenCanvas(size, size); c.getContext('2d').putImageData(img, 0, 0);
      const b = await c.convertToBlob();
      out.push({ p, lv, size, data: Array.from(new Uint8Array(await b.arrayBuffer())) });
    }
    return out;
  }, { src: fn, cases });
  for (const x of pngs) fs.writeFileSync(path.join(OUT, 'simge-' + x.p + '-' + x.lv + '-' + x.size + '.png'), Buffer.from(x.data));
  report.sayfalar.push({ ad: 'arac-cubugu-simgesi', adet: pngs.length });
  await finish('arac-cubugu-simgesi', page, ctx);
}

// 4) Panel (popup 380×600)
async function openPopup({ lang = 'auto', locale = 'tr-TR', s = 64, w = 84, f = 85, state, settings = {}, history }) {
  const st = state !== undefined ? state : { usage: { session: { pct: s, resetsAt: SR }, weekly: [{ key: 'all', name: null, pct: w, resetsAt: WR }, { key: 'fable', name: 'Fable', pct: f, resetsAt: WR }] }, org: { uuid: 'x', plan: 'Max' }, lastOk: NOW - 20 * 1000, lastTry: NOW - 20 * 1000, error: null, intervalMs: null, notified: {}, levels: {}, celebrate: null };
  const cfg = { local: { ut_state: st, ut_history: history || buildHistory(s, w, f), ut_samples: [0.8, 0.8, 0.8] }, sync: { ut_settings: Object.assign({}, DEF, { lang }, settings) }, fixture: { orgs: ORGS, usage: usageJson(s, w, f) } };
  const { ctx, page } = await newPage({ locale, viewport: { width: 380, height: 600 }, cfg });
  await page.goto(BASE + '/popup/popup.html');
  await page.waitForSelector('[role="tablist"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return { ctx, page };
}
const shot = async (page, name) => { const file = path.join(OUT, name + '.png'); await page.screenshot({ path: file }); addIssues(name, await page.evaluate(checkPopupInPage)); return file; };
const tab = (page, id) => page.click('[data-act="tab"][data-v="' + id + '"]');

for (const lang of ['tr', 'en']) {
  const locale = lang === 'tr' ? 'tr-TR' : 'en-US';
  const { ctx, page } = await openPopup({ lang: lang === 'tr' ? 'auto' : 'en', locale });
  let file = await shot(page, 'panel-01-oturum-' + lang);
  if (lang === 'tr') await sideBySide('panel-01', path.join(PROVA, 'panel-01-oturum.png'), file);
  await tab(page, 'hafta'); await page.waitForTimeout(200);
  file = await shot(page, 'panel-02-hafta-' + lang);
  if (lang === 'tr') await sideBySide('panel-02', path.join(PROVA, 'panel-02-hafta.png'), file);
  await page.click('[data-act="day"][data-v="2"]'); await page.waitForTimeout(150);
  file = await shot(page, 'panel-03-hafta-gun-' + lang);
  if (lang === 'tr') await sideBySide('panel-03', path.join(PROVA, 'panel-03-hafta-gun-secili.png'), file);
  await tab(page, 'ayar'); await page.waitForTimeout(200);
  file = await shot(page, 'panel-04-ayarlar-ust-' + lang);
  if (lang === 'tr') await sideBySide('panel-04', path.join(PROVA, 'panel-04-ayarlar-ust.png'), file);
  await page.click('[data-act="langs"]'); await page.waitForTimeout(150);
  file = await shot(page, 'panel-05-dil-listesi-' + lang);
  if (lang === 'tr') await sideBySide('panel-05', path.join(PROVA, 'panel-05-dil-listesi.png'), file);
  await page.click('[data-act="langs"]'); await page.waitForTimeout(150);
  // orta ve alt
  await page.evaluate(() => { const c = document.querySelector('.scroll'); const card = document.querySelector('[data-act="iv"]').parentElement.parentElement; c.scrollTop += card.getBoundingClientRect().top - 134; });
  await page.waitForTimeout(150);
  file = await shot(page, 'panel-07-ayarlar-orta-' + lang);
  if (lang === 'tr') await sideBySide('panel-07', path.join(PROVA, 'panel-07-ayarlar-orta.png'), file);
  await page.evaluate(() => { const c = document.querySelector('.scroll'); c.scrollTop = c.scrollHeight; });
  await page.waitForTimeout(150);
  file = await shot(page, 'panel-08-ayarlar-alt-' + lang);
  if (lang === 'tr') await sideBySide('panel-08', path.join(PROVA, 'panel-08-ayarlar-alt.png'), file);
  // her seçenek
  const opts = [
    ...['nabiz', 'isik', 'kalp', 'sakin'].map((v) => ['[data-act="set"][data-k2="fx"][data-v="' + v + '"]', 'fx-' + v]),
    ...['konfeti', 'dalga', 'halka', 'kapali'].map((v) => ['[data-act="set"][data-k2="party"][data-v="' + v + '"]', 'acilis-' + v]),
    ...['yavas', 'normal', 'hizli'].map((v) => ['[data-act="set"][data-k2="speed"][data-v="' + v + '"]', 'hiz-' + v]),
    ['[data-act="ramp"]', 'kritikte-hizlan'],
    ...['30', '60', '300'].map((v) => ['[data-act="iv"][data-v="' + v + '"]', 'aralik-' + v]),
    ...['pct', 'time', 'week'].map((v) => ['[data-act="set"][data-k2="icon"][data-v="' + v + '"]', 'simge-' + v]),
    ['[data-act="tg-notify"]', 'anahtar-bildirim'], ['[data-act="tg-inpage"]', 'anahtar-serit'], ['[data-act="tg-sound"]', 'anahtar-ses'],
    ['[data-act="snooze"]', 'sustur']
  ];
  for (const [sel, nm] of opts) {
    await page.click(sel);
    await page.waitForTimeout(120);
    await page.locator(sel).scrollIntoViewIfNeeded();
    await shot(page, 'panel-secenek-' + nm + '-' + lang);
  }
  const saved = await page.evaluate(() => window.chrome.storage.sync._data.ut_settings);
  report.sayfalar.push({ ad: 'panel-ayarlar-kaydedildi-' + lang, ayarlar: saved });
  if (!(saved.snoozeUntil > 0) || saved.fx !== 'sakin' || saved.interval !== 300) report.sorunlar.push('panel-' + lang + ': ayarlar storage.sync\'e yazılmadı');
  await page.click('[data-act="snooze"]');
  await finish('panel-' + lang, page, ctx);
}
// dil İngilizce seçilince (panel-06)
{
  const { ctx, page } = await openPopup({ lang: 'auto', locale: 'tr-TR' });
  await tab(page, 'ayar');
  await page.click('[data-act="langs"]');
  await page.click('[data-act="lang"][data-v="en"]');
  await page.waitForTimeout(200);
  const file = await shot(page, 'panel-06-ayarlar-en');
  await sideBySide('panel-06', path.join(PROVA, 'panel-06-ayarlar-en.png'), file);
  await finish('panel-06', page, ctx);
}
// boş / hata durumları
for (const [nm, st] of [
  ['bos', null],
  ['oturum-acik-degil', { usage: null, error: { code: 'auth', status: 401, at: NOW } }],
  ['bicim-okunamadi', { usage: null, error: { code: 'format', status: 200, at: NOW, diag: '{"shape":{}}' } }],
  ['bicim-okunamadi-veriyle', null]
]) {
  for (const lang of ['tr', 'en']) {
    let state = st;
    if (nm === 'bicim-okunamadi-veriyle') state = { usage: { session: { pct: 64, resetsAt: SR }, weekly: [{ key: 'all', name: null, pct: 84, resetsAt: WR }] }, org: { uuid: 'x', plan: 'Pro' }, lastOk: NOW - 30 * MIN, error: { code: 'format', status: 200, at: NOW, diag: '{}' } };
    const { ctx, page } = await openPopup({ lang, locale: lang === 'tr' ? 'tr-TR' : 'en-US', state: state ? Object.assign({ org: null, lastOk: 0, lastTry: 0, intervalMs: null, notified: {}, levels: {}, celebrate: null }, state) : null, history: [] });
    await shot(page, 'panel-durum-' + nm + '-' + lang);
    await tab(page, 'hafta');
    await shot(page, 'panel-durum-' + nm + '-hafta-' + lang);
    await finish('panel-durum-' + nm + '-' + lang, page, ctx);
  }
}

await browser.close();
server.close();
fs.writeFileSync(path.join(OUT, 'rapor.json'), JSON.stringify(report, null, 2));
console.log('Sayfa/durum:', report.sayfalar.length);
console.log('Sorun:', report.sorunlar.length);
for (const s of report.sorunlar) console.log('  ✗', s);
console.log('Konsol hatası:', report.konsol.length);
for (const s of report.konsol) console.log('  ✗', s);
process.exitCode = report.sorunlar.length || report.konsol.length ? 1 : 0;
