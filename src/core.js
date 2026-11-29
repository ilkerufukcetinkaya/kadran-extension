/*
 * Kadran — saf hesap çekirdeği.
 * Tarayıcı API'si kullanmaz (yalnız Date/Math); globalThis.UT altında dışa verir.
 * background (importScripts), popup (<script>), content script ve Node testleri aynı dosyayı yükler.
 */
(function (root) {
  'use strict';
  const VERSION = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) ? chrome.runtime.getManifest().version : '';

  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const SESSION_MS = 5 * HOUR, WEEK_MS = 7 * DAY;
  const MIN_GAP_MS = 10 * SEC;            // iki istek arası en az
  const MAX_BACKOFF_MS = 5 * MIN;         // 429 geri çekilme tavanı
  const RK = { calm: 0, warn: 1, crit: 2, full: 3 };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = (n) => String(n).padStart(2, '0');

  // ---------------------------------------------------------------- saat / ekler

  /** Dakikaya yuvarlanmış yerel saat (24 sa). */
  function roundMin(ms) { return Math.round(ms / MIN) * MIN; }
  function clock(ms) { const d = new Date(roundMin(ms)); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function minuteOfDay(ms) { const d = new Date(roundMin(ms)); return d.getHours() * 60 + d.getMinutes(); }

  // Türkçe sayı okunuşuna göre ekler: [bulunma, yönelme, iyelik]
  const TR_UNIT = { 1: ['de', 'e', 'i'], 2: ['de', 'ye', 'si'], 3: ['te', 'e', 'ü'], 4: ['te', 'e', 'ü'], 5: ['te', 'e', 'i'], 6: ['da', 'ya', 'sı'], 7: ['de', 'ye', 'si'], 8: ['de', 'e', 'i'], 9: ['da', 'a', 'u'] };
  const TR_TEN = { 10: ['da', 'a', 'u'], 20: ['de', 'ye', 'si'], 30: ['da', 'a', 'u'], 40: ['ta', 'a', 'ı'], 50: ['de', 'ye', 'si'], 60: ['ta', 'a', 'ı'], 70: ['te', 'e', 'i'], 80: ['de', 'e', 'i'], 90: ['da', 'a', 'ı'] };
  const TR_ZERO = ['da', 'a', 'ı'], TR_HUNDRED = ['de', 'e', 'ü'];
  const KIND = { loc: 0, dat: 1, poss: 2 };

  /** Bir sayının Türkçe okunuşuna göre eki. kind: loc | dat | poss */
  function trNumSuffix(n, kind) {
    const k = KIND[kind || 'loc'];
    n = Math.abs(Math.round(n));
    if (n === 0) return TR_ZERO[k];
    const r = n % 100;
    if (r === 0) return TR_HUNDRED[k];
    if (r % 10) return TR_UNIT[r % 10][k];
    return TR_TEN[r][k];
  }
  /** Saat eki (prova loc() ile birebir): dakika 0 değilse dakikanın, 0 ise saatin okunuşu. */
  function trClockSuffix(ms, kind) {
    const m = minuteOfDay(ms), h = Math.floor(m / 60), mi = m % 60;
    return trNumSuffix(mi !== 0 ? mi : h, kind);
  }

  function hms(ms, padHours) {
    const left = Math.max(0, Math.round(ms / SEC));
    const H = Math.floor(left / 3600), M = Math.floor(left % 3600 / 60), S = left % 60;
    return (padHours ? pad(H) : H) + ':' + pad(M) + ':' + pad(S);
  }
  function hm(ms) {
    const left = Math.max(0, Math.round(ms / SEC));
    return Math.floor(left / 3600) + ':' + pad(Math.floor(left % 3600 / 60));
  }
  function fmtDur(ms, t) {
    const mins = Math.max(0, Math.round(ms / MIN));
    const h = Math.floor(mins / 60), m = mins % 60;
    return h ? t.durHM(h, m) : t.durM(m);
  }

  // ---------------------------------------------------------------- ayrıştırma

  const MODEL_NAMES = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
  function modelName(x) {
    const k = String(x || '').toLowerCase();
    if (MODEL_NAMES[k]) return MODEL_NAMES[k];
    const s = k.replace(/_/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '?';
  }

  function toMs(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number' && isFinite(v)) return v < 1e12 ? v * 1000 : v;
    if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? undefined : t; }
    return undefined;
  }

  function readLimit(o) {
    if (o === null || o === undefined) return null;
    if (typeof o !== 'object' || Array.isArray(o)) return undefined;
    const u = Number(o.utilization);
    if (o.utilization === null || o.utilization === undefined || !isFinite(u)) return undefined;
    const r = toMs(o.resets_at);
    if (r === undefined) return undefined;
    return { pct: Math.round(clamp(u, 0, 100)), resetsAt: r };
  }

  /**
   * /api/organizations/{uuid}/usage yanıtını savunmacı biçimde okur.
   * five_hour → oturum, seven_day → "Tüm modeller", seven_day_<x> (null değilse) → ayrı haftalık sınır.
   * @returns {{ok:true, usage:{session, weekly:[]}} | {ok:false}}
   */
  function parseUsage(json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return { ok: false };
    const fromList = parseLimits(json.limits);
    if (fromList) return { ok: true, usage: fromList };
    const hasFive = Object.prototype.hasOwnProperty.call(json, 'five_hour');
    const hasSeven = Object.prototype.hasOwnProperty.call(json, 'seven_day');
    if (!hasFive && !hasSeven) return { ok: false };
    let session = null;
    if (hasFive) {
      const s = readLimit(json.five_hour);
      if (s === undefined) return { ok: false };
      session = s || { pct: 0, resetsAt: null };
    }
    const weekly = [];
    if (hasSeven) {
      const w = readLimit(json.seven_day);
      if (w === undefined) return { ok: false };
      if (w) weekly.push({ key: 'all', name: null, pct: w.pct, resetsAt: w.resetsAt });
    }
    for (const k of Object.keys(json)) {
      const m = /^seven_day_(.+)$/.exec(k);
      if (!m) continue;
      const w = readLimit(json[k]);
      if (!w) continue; // null, eksik ya da okunamayan model satırı gösterilmez
      weekly.push({ key: m[1].toLowerCase(), name: modelName(m[1]), pct: w.pct, resetsAt: w.resetsAt });
    }
    return { ok: true, usage: { session, weekly } };
  }

  /** limits[] öğesinden {pct, resetsAt}; okunamazsa undefined. */
  function readListLimit(o) {
    const u = Number(o.percent);
    if (o.percent === null || o.percent === undefined || !isFinite(u)) return undefined;
    const r = toMs(o.resets_at);
    if (r === undefined) return undefined;
    return { pct: Math.round(clamp(u, 0, 100)), resetsAt: r };
  }
  function scopeName(sc) {
    const pick = (x) => (x && typeof x === 'object' && typeof x.display_name === 'string' && x.display_name.trim()) ? x.display_name.trim() : null;
    return (sc && typeof sc === 'object' && (pick(sc.model) || pick(sc.surface))) || 'Model';
  }
  /**
   * Yeni biçim: "limits" listesi. session → oturum, weekly_all → haftalık · tümü, weekly_scoped → model limiti.
   * Bilinmeyen kind ve okunamayan öğeler atlanır. Liste yok/boş ya da hiç tanınan öğe yoksa null (eski yönteme düşülür).
   */
  function parseLimits(list) {
    if (!Array.isArray(list) || !list.length) return null;
    let session = null, all = null, any = false;
    const scoped = [], keys = new Set(['all']);
    for (const o of list) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
      if (o.kind !== 'session' && o.kind !== 'weekly_all' && o.kind !== 'weekly_scoped') continue;
      const v = readListLimit(o);
      if (!v) continue;
      any = true;
      if (o.kind === 'session') { if (!session) session = v; }
      else if (o.kind === 'weekly_all') { if (!all) all = { key: 'all', name: null, pct: v.pct, resetsAt: v.resetsAt }; }
      else {
        const name = scopeName(o.scope);
        const base = name.toLowerCase().replace(/[^a-z0-9ğüşöçı]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
        let key = base, n = 2;
        while (keys.has(key)) key = base + '_' + n++;
        keys.add(key);
        scoped.push({ key, name, pct: v.pct, resetsAt: v.resetsAt });
      }
    }
    if (!any) return null;
    return { session: session || { pct: 0, resetsAt: null }, weekly: (all ? [all] : []).concat(scoped) };
  }

  function planName(o) {
    if (!o || typeof o !== 'object') return null;
    const hay = [].concat(o.capabilities || [], o.rate_limit_tier || [], o.billing_type || [], o.plan || [], o.subscription_tier || [])
      .filter((x) => typeof x === 'string').join(' ').toLowerCase();
    if (/\bmax\b|claude_max|_max_|max_/.test(hay)) return 'Max';
    if (/enterprise/.test(hay)) return 'Enterprise';
    if (/\bteam\b|claude_team|raven/.test(hay)) return 'Team';
    if (/\bpro\b|claude_pro/.test(hay)) return 'Pro';
    return null;
  }

  /** Sohbet yetkili kuruluş, yoksa ilki. */
  function pickOrg(list) {
    if (!Array.isArray(list) || !list.length) return null;
    const o = list.find((x) => x && Array.isArray(x.capabilities) && x.capabilities.includes('chat')) || list[0];
    if (!o || typeof o.uuid !== 'string') return null;
    return { uuid: o.uuid, plan: planName(o) };
  }

  /** Teşhis: yalnız anahtar ağacı + değer türleri + HTTP durumu + saat. Değer, e-posta, uuid kopyalanmaz. */
  function diagnose(json, status, now) {
    const safeKey = (k) => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(k) || /@/.test(k) || /\d{6,}/.test(k)) ? '<id>' : k;
    const shape = (v, d) => {
      if (v === null) return 'null';
      if (Array.isArray(v)) return d > 4 ? 'array' : ['array(' + v.length + ')', v.length ? shape(v[0], d + 1) : 'empty'];
      if (typeof v === 'object') {
        if (d > 4) return 'object';
        const o = {};
        for (const k of Object.keys(v).slice(0, 60)) o[safeKey(k)] = shape(v[k], d + 1);
        return o;
      }
      return typeof v;
    };
    return JSON.stringify({ tool: 'Kadran ' + VERSION, http: status, at: new Date(now).toISOString(), shape: shape(json, 0) }, null, 1);
  }

  // ---------------------------------------------------------------- geçmiş

  function snapshotOf(usage, now) {
    const weekly = {};
    for (const w of usage.weekly || []) weekly[w.key] = w.pct;
    return { t: now, s: usage.session ? usage.session.pct : null, weekly };
  }

  /** Dakikada en fazla 1; son 48 saat tam, eskisi 15 dk'ya sıkıştırılır, 35 günden eskisi silinir. */
  function addSnapshot(history, snap) {
    const h = Array.isArray(history) ? history.slice() : [];
    const last = h[h.length - 1];
    if (!last || snap.t - last.t >= MIN) h.push(snap);
    return compactHistory(h, snap.t);
  }

  function compactHistory(history, now) {
    const drop = now - 35 * DAY, full = now - 48 * HOUR, Q = 15 * MIN;
    const out = [];
    let lastBucket = null;
    for (const p of history) {
      if (p.t < drop) continue;
      if (p.t < full) {
        const b = Math.floor(p.t / Q);
        if (b === lastBucket) { out[out.length - 1] = p; continue; }
        lastBucket = b;
      }
      out.push(p);
    }
    return out;
  }

  /** a→b artışı; sınır sıfırlandıysa (düşüş) yeni değer artış sayılır. */
  function inc(a, b) {
    if (a == null || b == null) return 0;
    if (b >= a) return b - a;
    return a - b > 5 ? b : 0;
  }

  // ---------------------------------------------------------------- tempo / seviyeler

  /** Oturum temposu (%/sa): son 60 dk artışı; 15 dk'dan az veri varsa pencere ortalaması. */
  function sessionTempo(history, now, windowStart, pctNow) {
    const from = Math.max(windowStart, now - HOUR);
    const pts = (history || []).filter((p) => p.t >= from && p.t <= now && p.s != null);
    if (pts.length && now - pts[0].t >= 15 * MIN) {
      return Math.max(0, (pctNow - pts[0].s) / ((now - pts[0].t) / HOUR));
    }
    const el = now - windowStart;
    if (el < MIN) return 0;
    return Math.max(0, pctNow / (el / HOUR));
  }

  function sessionInfo(session, history, now) {
    if (!session) return null;
    const pct = session.pct;
    if (session.resetsAt == null) {
      return { pct, resetsAt: null, notStarted: true, start: null, elapsed: 0, tempo: 0, avgTempo: 0, fillAt: null, warn: false, projEnd: pct, leftMs: null };
    }
    const resetsAt = session.resetsAt, start = resetsAt - SESSION_MS;
    const elapsed = clamp((now - start) / SESSION_MS, 0, 1);
    const tempo = sessionTempo(history, now, start, pct);
    const elH = Math.max(0, now - start) / HOUR;
    const avgTempo = elH > 1 / 60 ? pct / elH : 0;
    const fillAt = pct >= 100 ? null : tempo > 0 ? now + (100 - pct) / tempo * HOUR : null;
    const warn = fillAt !== null && fillAt < resetsAt;
    const leftMs = Math.max(0, resetsAt - now);
    const projEnd = Math.min(100, pct + tempo * leftMs / HOUR);
    return { pct, resetsAt, notStarted: false, start, elapsed, tempo, avgTempo, fillAt, warn, projEnd, leftMs };
  }

  function weeklyInfo(w, now) {
    if (!w.resetsAt) return Object.assign({}, w, { start: null, elapsed: 0, tempo: 0, fillAt: null });
    const start = w.resetsAt - WEEK_MS;
    const elapsed = clamp((now - start) / WEEK_MS, 0, 1);
    const elH = Math.max(0, now - start) / HOUR;
    const tempo = elH > 0.1 ? w.pct / elH : 0;
    const fillAt = w.pct >= 100 ? null : tempo > 0 ? now + (100 - w.pct) / tempo * HOUR : null;
    return Object.assign({}, w, { start, elapsed, tempo, fillAt });
  }

  function sessionLevel(s, warn) { return s >= 100 ? 'full' : s >= 90 ? 'crit' : (s >= 70 || warn) ? 'warn' : 'calm'; }
  function weeklyLevel(m) { return m >= 100 ? 'full' : m >= 95 ? 'crit' : m >= 80 ? 'warn' : 'calm'; }
  function worse(a, b) { return RK[b] > RK[a] ? b : a; }

  function median(arr) {
    const a = arr.slice().sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  /** "≈ N mesaj": son 10 örneğin ortancası; 3 örnekten azsa yok. */
  function msgEstimate(samples, pct) {
    const s = (samples || []).slice(-10);
    if (s.length < 3) return null;
    const med = median(s);
    if (!(med > 0)) return null;
    return Math.max(0, Math.floor((100 - pct) / med));
  }

  /** 429 geri çekilmesi: iki katına (en çok 5 dk); başarıda temel aralığa dön. */
  function nextInterval(baseMs, curMs, status) {
    if (status === 429) return Math.min(MAX_BACKOFF_MS, Math.max(baseMs, Math.max(curMs || baseMs, baseMs) * 2));
    if (status === 200) return baseMs;
    return Math.max(baseMs, curMs || baseMs);
  }

  // ---------------------------------------------------------------- görünüm modeli

  /**
   * Şerit/panel için ortak model.
   * @returns null (veri yoksa) ya da { si, weekly[], top, sessLv, wkLv, level, driver, msgs, chip, showMsgs, fullAt }
   */
  function computeModel(usage, history, samples, now) {
    if (!usage) return null;
    const session = usage.session || { pct: 0, resetsAt: null };
    const si = sessionInfo(session, history, now);
    const weekly = (usage.weekly || []).map((w) => weeklyInfo(w, now));
    let top = null;
    for (const w of weekly) if (!top || w.pct >= top.pct) top = w;
    const m = top ? top.pct : 0;
    const sessLv = sessionLevel(si.pct, si.warn);
    const wkLv = weeklyLevel(m);
    const byWeek = RK[wkLv] > RK[sessLv];
    const level = byWeek ? wkLv : sessLv;
    const driver = byWeek ? 'weekly' : 'session';
    const msgs = msgEstimate(samples, si.pct);
    let chip = null;
    if (level !== 'full') {
      if (byWeek) chip = { kind: 'wk', key: top.key, name: top.name, pct: top.pct, at: top.resetsAt };
      else if (sessLv === 'crit' || sessLv === 'warn') {
        if (sessLv === 'crit' && msgs !== null) chip = { kind: 'left', n: msgs };
        else if (si.warn) chip = { kind: 'fill', at: si.fillAt };
      }
    }
    // dolu durumda açılış anı: sürücü sınırın sıfırlanması
    let fullAt = null;
    if (level === 'full') {
      if (driver === 'weekly') {
        const fulls = weekly.filter((w) => w.pct >= 100 && w.resetsAt);
        fullAt = fulls.length ? Math.max.apply(null, fulls.map((w) => w.resetsAt)) : null;
      } else fullAt = si.resetsAt;
    }
    return { si, weekly, top, sessLv, wkLv, level, driver, msgs, chip, showMsgs: !chip && level !== 'full' && msgs !== null, fullAt };
  }

  function sfxFor(lang) {
    return (ms, kind) => (lang === 'tr' ? trClockSuffix(ms, kind) : '');
  }
  function pctText(t, n) { return t.pct(Math.round(n)); }
  function limitName(t, w) { return w.key === 'all' ? t.weekly : w.name; }

  function chipText(model, t, lang) {
    const c = model && model.chip;
    if (!c) return '';
    const sx = sfxFor(lang);
    if (c.kind === 'wk' && (model.level === 'crit' || model.level === 'full')) return t.wkLimitSoon(c.key === 'all' ? t.weekly : c.name);
    if (c.kind === 'wk') return t.wkSoon(c.key === 'all' ? t.weekly : c.name, pctText(t, c.pct), clock(c.at), sx(c.at, 'loc'));
    if (c.kind === 'left') return t.left(c.n);
    if (c.kind === 'fill') return t.fill(clock(c.at), sx(c.at, 'loc'));
    return '';
  }

  /** 20 dilimli (15 dk) oturum zaman çizelgesi. */
  function sessionSlots(history, si, now) {
    if (!si || si.start == null) return null;
    const Q = SESSION_MS / 20;
    const pts = (history || []).filter((p) => p.t >= si.start - Q && p.t <= now && p.s != null).sort((a, b) => a.t - b.t);
    const slots = [];
    let maxInc = 0;
    for (let i = 0; i < 20; i++) {
      const ss = si.start + i * Q, se = ss + Q;
      let kind;
      if (ss <= now) kind = ss >= now - HOUR ? 'recent' : 'past';
      else if (si.warn ? ss + Q / 2 < si.fillAt : true) kind = 'proj'; // dilimin ortası doluştan önceyse tahmin
      else kind = 'rest';
      let v = 0;
      if (kind === 'past' || kind === 'recent') {
        for (let j = 1; j < pts.length; j++) if (pts[j].t >= ss && pts[j].t < se) v += inc(pts[j - 1].s, pts[j].s);
        // şu anki dilim: son kayıttan bu yana olan artış da sayılır
        if (se > now && pts.length) { const lp = pts[pts.length - 1]; if (lp.t >= si.start) v += inc(lp.s, si.pct); }
        maxInc = Math.max(maxInc, v);
      }
      slots.push({ kind, v });
    }
    for (const s of slots) s.h = (s.kind === 'past' || s.kind === 'recent') ? (maxInc > 0 ? s.v / maxInc * 100 : 0) : 0;
    return {
      slots,
      nowFrac: clamp((now - si.start) / SESSION_MS, 0, 1),
      fillFrac: si.warn ? clamp((si.fillAt - si.start) / SESSION_MS, 0, 1) : null
    };
  }

  /** Hafta sekmesi: haftanın gerçek başlangıcından 7 gün; günlük artış ("Tüm modeller"). */
  function weekDays(history, wAll, now, sessionHistoryKey) {
    if (!wAll || !wAll.resetsAt) return null;
    const start = wAll.resetsAt - WEEK_MS;
    const key = wAll.key || 'all';
    const all = (history || []).slice().sort((a, b) => a.t - b.t);
    const inWeek = all.filter((p) => p.t >= start && p.t <= now && p.weekly && p.weekly[key] != null);
    const before = all.filter((p) => p.t < start && p.weekly && p.weekly[key] != null).pop();
    const days = [];
    let anyData = inWeek.length > 0;
    let prev = before ? { t: start, v: 0 } : null;
    const usedPer = [0, 0, 0, 0, 0, 0, 0], peak = [null, null, null, null, null, null, null], has = [false, false, false, false, false, false, false];
    for (const p of inWeek) {
      const i = clamp(Math.floor((p.t - start) / DAY), 0, 6);
      const v = p.weekly[key];
      if (prev) usedPer[i] += inc(prev.v, v);
      prev = { t: p.t, v };
      has[i] = true;
      if (p.s != null) peak[i] = Math.max(peak[i] == null ? 0 : peak[i], p.s);
    }
    const elapsedDays = Math.max((now - start) / DAY, 1 / 24);
    const perDay = wAll.pct / elapsedDays;
    for (let i = 0; i < 7; i++) {
      const ds = start + i * DAY, de = ds + DAY;
      const status = de <= now ? 'past' : ds <= now ? 'today' : 'future';
      days.push({
        i, ds, de, status,
        used: Math.round(usedPer[i]), has: has[i], peak: peak[i],
        proj: status === 'future' ? Math.min(100, perDay) : null
      });
    }
    return { start, days, anyData, perDay, ended: now >= wAll.resetsAt };
  }

  /** Yenilenme anının göreli adı: bu gece / bugün / yarın / gün adı. */
  function relDay(ms, now, t) {
    const a = new Date(now), b = new Date(ms);
    const day0 = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
    const diff = Math.floor((new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() - day0) / DAY + 0.5);
    const h = b.getHours();
    if ((diff === 0 && h < 6) || (diff === 1 && h < 6 && a.getHours() >= 18)) return 'tonight';
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    return 'day';
  }

  // ---------------------------------------------------------------- sonuç işleme (background)

  function defaultState() {
    return { usage: null, org: null, lastOk: 0, lastTry: 0, error: null, intervalMs: null, notified: {}, levels: {}, celebrate: null };
  }

  /**
   * content.js'ten gelen bir okuma sonucunu depoya uygular.
   * result: { ok, status, usage?, org?, diag?, network?, pre?:{pct,resetsAt} }
   * @returns { state, history, samples, events: [] }
   */
  function applyResult(store, result, now, baseIntervalMs) {
    const state = Object.assign(defaultState(), store.state || {});
    state.notified = Object.assign({}, state.notified || {});
    let history = store.history || [];
    let samples = store.samples || [];
    const events = [];
    state.lastTry = now;
    const base = baseIntervalMs || MIN;

    if (!result || !result.ok) {
      const st = result && result.status;
      if (result && result.network) state.error = { code: 'network', at: now };
      else if (st === 401 || st === 403) state.error = { code: 'auth', status: st, at: now };
      else if (st === 429) { state.error = { code: 'rate', status: st, at: now }; state.intervalMs = nextInterval(base, state.intervalMs, 429); }
      else if (result && result.format) state.error = { code: 'format', status: st, at: now, diag: result.diag || null };
      else state.error = { code: 'http', status: st, at: now };
      return { state, history, samples, events };
    }

    const prev = state.usage;
    const prevLevels = state.levels || {};
    const usage = result.usage;
    state.usage = usage;
    if (result.org) state.org = result.org;
    state.lastOk = now;
    state.error = null;
    state.intervalMs = nextInterval(base, state.intervalMs, 200);
    history = addSnapshot(history, snapshotOf(usage, now));

    // mesaj başı artış örneği
    const pre = result.pre;
    if (pre && usage.session && pre.resetsAt != null && pre.resetsAt === usage.session.resetsAt) {
      const d = usage.session.pct - pre.pct;
      if (d >= 0 && d <= 50) samples = samples.concat([d]).slice(-10);
    }

    // eşik bildirimleri (%80, %95; her pencerede bir kez)
    const limits = [];
    if (usage.session && usage.session.resetsAt) limits.push({ key: 'session', name: null, pct: usage.session.pct, resetsAt: usage.session.resetsAt });
    for (const w of usage.weekly || []) if (w.resetsAt) limits.push({ key: 'wk:' + w.key, wkey: w.key, name: w.name, pct: w.pct, resetsAt: w.resetsAt });
    for (const L of limits) {
      let hit = null;
      for (const th of [95, 80]) {
        const k = L.key + '|' + L.resetsAt + '|' + th;
        if (L.pct >= th && !state.notified[k]) { state.notified[k] = now; if (!hit) hit = th; }
      }
      if (hit) events.push({ type: 'threshold', key: L.key, wkey: L.wkey || null, name: L.name, th: hit, resetsAt: L.resetsAt });
    }

    // tempo uyarısı (pencerede bir kez, doluşa ≥10 dk varken)
    const si = sessionInfo(usage.session, history, now);
    if (si && si.warn && si.fillAt - now >= 10 * MIN) {
      const k = 'tempo|' + si.resetsAt;
      if (!state.notified[k]) { state.notified[k] = now; events.push({ type: 'tempo', fillAt: si.fillAt, resetsAt: si.resetsAt }); }
    }

    // açılış (kutlama): warn+ olan bir sınırın resets_at anı geçti ve yüzde ≥30 puan düştü
    if (prev) {
      const cand = [];
      if (prev.session && usage.session) cand.push({ kind: 'session', old: prev.session, neu: usage.session, lv: prevLevels.session || sessionLevel(prev.session.pct, false) });
      for (const ow of prev.weekly || []) {
        const nw = (usage.weekly || []).find((x) => x.key === ow.key);
        if (nw) cand.push({ kind: 'weekly', old: ow, neu: nw, lv: weeklyLevel(ow.pct) });
      }
      for (const c of cand) {
        if (RK[c.lv] >= RK.warn && c.old.resetsAt && now >= c.old.resetsAt && c.neu.pct <= c.old.pct - 30) {
          const ev = { type: 'celebrate', kind: c.kind, at: now, id: c.kind + '|' + c.old.resetsAt };
          if (!events.some((e) => e.type === 'celebrate')) events.push(ev);
          else if (c.kind === 'weekly') events[events.findIndex((e) => e.type === 'celebrate')] = ev;
        }
      }
      const cel = events.find((e) => e.type === 'celebrate');
      if (cel) state.celebrate = { kind: cel.kind, at: cel.at, id: cel.id };
    }

    state.levels = { session: sessionLevel(si ? si.pct : 0, si ? si.warn : false) };
    // eski bildirim anahtarlarını temizle
    for (const k of Object.keys(state.notified)) if (now - state.notified[k] > 9 * DAY) delete state.notified[k];
    return { state, history, samples, events };
  }

  /**
   * "ust" bandının yeri: sohbetin kaydırma alanının üst kenarı, sol kenarı ve genişliği (position fixed).
   * scrollRect: kaydırma alanının getBoundingClientRect() sonucu; yoksa null.
   */
  function bandRect(scrollRect) {
    if (!scrollRect) return null;
    return { top: Math.round(scrollRect.top), left: Math.round(scrollRect.left), width: Math.round(scrollRect.width) };
  }

  // ---------------------------------------------------------------- araç çubuğu simgesi (Kadran kadranı)

  const KADRAN = {
    bg: '#13203A', off: '#2C3A57', red: '#F87171', horizon: '#FCD34D',
    seg: ['#FDE68A', '#FCD34D', '#FBBF24', '#FB923C', '#F87171']
  };
  /**
   * Kadran simgesinin değişken parçaları. Açılar saat 12 yönünden saat yönünde derece.
   * @returns {{lit, needleDeg, segColors[5], horizonColor}}
   */
  function kadranParts(pct, level) {
    const p = clamp(Number(pct) || 0, 0, 100);
    const lit = p <= 0 ? 0 : Math.min(5, Math.ceil(p / 20));
    const red = level === 'crit' || level === 'full';
    const segColors = KADRAN.seg.map((c, i) => (i < lit ? (red ? KADRAN.red : c) : KADRAN.off));
    return { lit, needleDeg: -90 + 180 * Math.min(p, 100) / 100, segColors, horizonColor: red ? KADRAN.red : KADRAN.horizon };
  }

  const DEFAULT_SETTINGS = {
    lang: 'auto', fx: 'nabiz', party: 'konfeti', speed: 'normal', ramp: false,
    interval: 300, icon: 'off', notify: true, inpage: true, sound: false,
    snoozeUntil: 0, place: 'kutu'
  };
  /** Rozet metni ve ibre yüzdesi. İbre her kipte oturum yüzdesini gösterir; 'off' kipinde rozet boş. */
  function badgeFor(mode, m, now) {
    const needle = m.si.pct;
    let text = '';
    if (mode === 'pct') text = String(m.si.pct);
    else if (mode === 'time') text = m.si.resetsAt ? hm(m.si.resetsAt - now) : '';
    else if (mode === 'week') text = m.top ? String(m.top.pct) : '';
    return { text, needle, angle: kadranParts(needle).needleDeg };
  }
  /** a < b mi (x.y.z, sayısal karşılaştırma). */
  function semverLess(a, b) {
    const pa = String(a || '0').split('.').map(Number), pb = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x < y;
    }
    return false;
  }
  /** onInstalled geçişi: 0.4.0 öncesinden güncellemede rozeti bir kez kapatır. */
  function migrateSettings(details, stored) {
    const out = Object.assign({}, DEFAULT_SETTINGS, stored || {});
    if (details && details.reason === 'update' && semverLess(details.previousVersion, '0.4.0')) out.icon = 'off';
    return out;
  }
  const SPEEDS = { yavas: 3.2, normal: 2.2, hizli: 1.3 };
  function effectTimes(settings) {
    const dw = SPEEDS[settings.speed] || SPEEDS.normal;
    const dc = settings.ramp ? dw * 0.55 : dw;
    return { dw, dc: Math.round(dc * 100) / 100 };
  }

  root.UT = {
    SEC, MIN, HOUR, DAY, SESSION_MS, WEEK_MS, MIN_GAP_MS, MAX_BACKOFF_MS, RK,
    clamp, pad, clock, minuteOfDay, roundMin, trNumSuffix, trClockSuffix, hms, hm, fmtDur,
    modelName, parseUsage, parseLimits, planName, pickOrg, diagnose,
    snapshotOf, addSnapshot, compactHistory, inc,
    sessionTempo, sessionInfo, weeklyInfo, sessionLevel, weeklyLevel, worse, median, msgEstimate, nextInterval,
    computeModel, chipText, sfxFor, pctText, limitName, sessionSlots, weekDays, relDay,
    defaultState, applyResult, bandRect, KADRAN, kadranParts, DEFAULT_SETTINGS, SPEEDS, effectTimes,
    badgeFor, semverLess, migrateSettings
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
