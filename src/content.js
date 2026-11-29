/*
 * Kadran — claude.ai sayfasındaki şerit ve veri okuma.
 * Yükleme sırası (manifest): src/i18n.js, src/core.js, src/sound.js, src/content.js
 * İstekler yalnız aynı kökene (claude.ai) gider; credentials: 'include'.
 */
(function () {
  'use strict';
  if (window.__utUsageTracker) return;
  window.__utUsageTracker = true;

  const UT = globalThis.UT, I18N = globalThis.UT_I18N, SND = globalThis.UT_SOUND;
  const K = {
    state: 'ut_state', history: 'ut_history', samples: 'ut_samples', notify: 'ut_notify',
    celebrated: 'ut_celebrated', sound: 'ut_sound', lastFetch: 'ut_lastFetch', settings: 'ut_settings'
  };
  const CREDITS_URL = 'https://claude.ai/settings/usage';
  const Z = 2147483000;

  const S = {
    settings: Object.assign({}, UT.DEFAULT_SETTINGS),
    state: UT.defaultState(), history: [], samples: [],
    notify: null, celebrated: null, soundKey: null
  };
  const ui = {
    open: false, menu: false, compact: 0, place: null, noBox: false, card: null,
    noCardSince: 0, cel: null, copied: false, href: location.href
  };

  // ------------------------------------------------------------ yardımcılar
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const visible = () => document.visibilityState === 'visible';
  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const snoozed = () => (S.settings.snoozeUntil || 0) > Date.now();
  function lang() { return I18N.resolve(S.settings.lang, navigator.language); }
  function T() { return I18N.get(lang()); }

  // ------------------------------------------------------------ DOM yaması (animasyonları bozmadan güncelle)
  function morph(parent, html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    patchChildren(parent, tpl.content);
  }
  function patchChildren(from, to) {
    const fc = Array.from(from.childNodes), tc = Array.from(to.childNodes);
    for (let i = 0; i < tc.length; i++) {
      const f = fc[i], t = tc[i];
      if (!f) { from.appendChild(t); continue; }
      if (f.nodeType !== t.nodeType || f.nodeName !== t.nodeName ||
        (f.nodeType === 1 && f.getAttribute('data-k') !== t.getAttribute('data-k'))) { from.replaceChild(t, f); continue; }
      if (f.nodeType !== 1) { if (f.nodeValue !== t.nodeValue) f.nodeValue = t.nodeValue; continue; }
      for (const a of Array.from(t.attributes)) if (f.getAttribute(a.name) !== a.value) f.setAttribute(a.name, a.value);
      for (const a of Array.from(f.attributes)) if (!t.hasAttribute(a.name)) f.removeAttribute(a.name);
      patchChildren(f, t);
    }
    for (let i = tc.length; i < fc.length; i++) from.removeChild(fc[i]);
  }

  // ------------------------------------------------------------ veri okuma
  let inFlight = false, orgCache = null, pendingTimer = null;

  async function readUsage() {
    const now = () => Date.now();
    if (!orgCache) {
      const r = await fetch('/api/organizations', { credentials: 'include', headers: { accept: 'application/json' } });
      if (!r.ok) return { ok: false, status: r.status };
      let j = null;
      try { j = await r.json(); } catch (e) { return { ok: false, status: r.status, format: true, diag: UT.diagnose(null, r.status, now()) }; }
      const org = UT.pickOrg(j);
      if (!org) return { ok: false, status: r.status, format: true, diag: UT.diagnose(j, r.status, now()) };
      orgCache = org;
    }
    const r = await fetch('/api/organizations/' + encodeURIComponent(orgCache.uuid) + '/usage', { credentials: 'include', headers: { accept: 'application/json' } });
    if (!r.ok) {
      if (r.status === 404 || r.status === 403) orgCache = null;
      return { ok: false, status: r.status };
    }
    let j = null;
    try { j = await r.json(); } catch (e) { return { ok: false, status: r.status, format: true, diag: UT.diagnose(null, r.status, now()) }; }
    const p = UT.parseUsage(j);
    if (!p.ok) return { ok: false, status: r.status, format: true, diag: UT.diagnose(j, r.status, now()) };
    return { ok: true, status: 200, usage: p.usage, org: orgCache };
  }

  /** Tek uçuş kilidi + iki istek arası en az 10 sn (sekmeler arası ortak). */
  async function refresh(reason, pre) {
    if (!alive()) return;
    if (inFlight) return;
    let last = 0;
    try { last = (await chrome.storage.local.get(K.lastFetch))[K.lastFetch] || 0; } catch (e) { return; }
    const gap = Date.now() - last;
    if (gap < UT.MIN_GAP_MS) {
      if (reason !== 'alarm') {
        clearTimeout(pendingTimer);
        pendingTimer = setTimeout(() => refresh(reason, pre), UT.MIN_GAP_MS - gap + 50);
      }
      return;
    }
    inFlight = true;
    let result;
    try {
      await chrome.storage.local.set({ [K.lastFetch]: Date.now() });
      result = await readUsage();
    } catch (e) {
      result = { ok: false, network: true };
    } finally {
      inFlight = false;
    }
    if (pre) result.pre = pre;
    try { await chrome.runtime.sendMessage({ type: 'ut-result', result }); } catch (e) { /* uzantı yeniden yüklendi */ }
  }

  // ------------------------------------------------------------ gönderim ve yanıt bitişi
  let watch = null;
  function isStreaming() {
    return !!document.querySelector('[data-is-streaming="true"], button[aria-label*="Stop" i], button[aria-label*="Durdur" i], [data-testid="stop-button"]');
  }
  function onSubmit() {
    const sess = S.state.usage && S.state.usage.session;
    const pre = sess ? { pct: sess.pct, resetsAt: sess.resetsAt } : null;
    endWatch();
    watch = { at: Date.now(), pre, saw: false };
    watch.fallback = setTimeout(() => { if (watch && !watch.saw) finishWatch(0); }, 20000);
    watch.cap = setTimeout(() => finishWatch(0), 10 * 60 * 1000);
    watch.poll = setInterval(checkStreaming, 500);
  }
  function checkStreaming() {
    if (!watch) return;
    if (isStreaming()) watch.saw = true;
    else if (watch.saw) finishWatch(3000);
  }
  function endWatch() {
    if (!watch) return;
    clearTimeout(watch.fallback); clearTimeout(watch.cap); clearInterval(watch.poll);
    watch = null;
  }
  function finishWatch(delay) {
    const w = watch;
    endWatch();
    if (w) setTimeout(() => refresh('after-reply', w.pre), delay);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (ui.open || ui.menu)) { ui.open = false; ui.menu = false; render(); return; }
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const t = e.target;
    if (t && t.closest && t.closest('[contenteditable="true"], textarea')) {
      const txt = (t.closest('[contenteditable="true"]') || t).textContent || t.value || '';
      if (txt.trim()) onSubmit();
    }
  }, true);
  document.addEventListener('click', (e) => {
    const path = e.composedPath();
    if ((ui.open || ui.menu) && host && !path.includes(host)) { ui.open = false; ui.menu = false; render(); }
    const b = e.target && e.target.closest && e.target.closest('button');
    if (!b || (host && path.includes(host))) return;
    const lab = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '')).toLowerCase();
    if (/send|gönder|submit/.test(lab) || (b.type === 'submit' && b.closest('form'))) onSubmit();
  }, true);

  // ------------------------------------------------------------ yerleşim
  let host = null, shadow = null, rootEl = null, cardRO = null, bandRO = null;
  ui.band = null; ui.pad = null; ui.bandSc = null; ui.ustFallback = false;

  function ensureHost() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'ut-usage-tracker';
    host.setAttribute('data-ut', '1');
    shadow = host.attachShadow({ mode: 'open' });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('src/shelf.css');
    link.addEventListener('load', () => layout());
    rootEl = document.createElement('div');
    rootEl.className = 'sim';
    shadow.append(link, rootEl);
    shadow.addEventListener('click', onShadowClick);
    shadow.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.getAttribute && e.target.getAttribute('data-act') === 'toggle') {
        e.preventDefault(); onShadowClick(e);
      }
    });
    cardRO = new ResizeObserver(() => { alignToCard(); layout(); });
  }

  function isTransparent(c) { return !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c); }
  function findCard() {
    const eds = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((e) => {
      if (host && host.contains(e)) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!eds.length) return null;
    eds.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    let el = eds[0].parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      if (el === host) return null;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const border = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none' && !isTransparent(cs['border' + s + 'Color']));
      const sh = cs.boxShadow && cs.boxShadow !== 'none';
      if ((border || sh) && r.width >= 400) return el;
      el = el.parentElement;
    }
    return null;
  }

  function restoreCard() {
    const c = ui.card;
    if (!c) return;
    if (c.dataset.utSaved) {
      try {
        const s = JSON.parse(c.dataset.utSaved);
        for (const k of Object.keys(s)) c.style.setProperty(k, s[k].v, s[k].p);
      } catch (e) { /* yok say */ }
      delete c.dataset.utSaved;
    }
    if (cardRO) cardRO.unobserve(c);
    ui.card = null;
  }

  function attachKutu(card) {
    ensureHost();
    clearPad();
    if (ui.card !== card) {
      restoreCard();
      ui.card = card;
      const cs = getComputedStyle(card);
      const props = ['border-top-left-radius', 'border-top-right-radius', 'border-top-width'];
      const saved = {};
      for (const p of props) saved[p] = { v: card.style.getPropertyValue(p), p: card.style.getPropertyPriority(p) };
      card.dataset.utSaved = JSON.stringify(saved);
      ui.cardRadius = parseFloat(cs.borderTopLeftRadius) || 16;
      card.style.setProperty('border-top-left-radius', '0px', 'important');
      card.style.setProperty('border-top-right-radius', '0px', 'important');
      card.style.setProperty('border-top-width', '0px', 'important');
      cardRO.observe(card);
    }
    if (host.parentNode !== card.parentNode || host.nextElementSibling !== card) {
      card.parentNode.insertBefore(host, card);
    }
    ui.hostCss = null;
    host.style.cssText = 'display:block;position:relative;margin:0;padding:0;box-sizing:border-box;max-width:none;min-width:0;flex:none;z-index:auto;';
    ui.place = 'kutu';
    alignToCard();
  }

  function alignToCard() {
    if (!host || ui.place !== 'kutu' || !ui.card || !ui.card.isConnected) return;
    const card = ui.card;
    host.style.width = card.getBoundingClientRect().width + 'px';
    const hr = host.getBoundingClientRect(), cr = card.getBoundingClientRect();
    const dx = cr.left - hr.left;
    if (Math.abs(dx) > 0.5) host.style.marginLeft = ((parseFloat(host.style.marginLeft) || 0) + dx) + 'px';
    const gap = cr.top - hr.bottom;
    if (Math.abs(gap) > 0.5) host.style.marginBottom = ((parseFloat(host.style.marginBottom) || 0) - gap) + 'px';
  }

  function attachTop(place) {
    ensureHost();
    restoreCard();
    if (host.parentNode !== document.documentElement) document.documentElement.appendChild(host);
    const was = ui.place;
    ui.place = place;
    if (place === 'ust') positionBand();
    else {
      clearPad();
      const css = 'display:block;position:fixed;top:0;left:0;right:0;margin:0;padding:0;z-index:' + Z + ';';
      if (was !== place || ui.hostCss !== css) { host.style.cssText = css; ui.hostCss = css; }
    }
  }

  // ------------------------------------------------------------ üst bant konumu ("ust"): sohbetin kaydırma alanına bağlı
  function chatColumn() {
    return document.querySelector('main') || (ui.card && ui.card.isConnected ? ui.card : null);
  }
  function chatX() {
    const c = chatColumn();
    if (c) { const r = c.getBoundingClientRect(); if (r.width > 0) return r.left + r.width / 2; }
    return window.innerWidth / 2;
  }
  const inHost = (el) => !!(host && (el === host || host.contains(el)));
  function isScroller(el) {
    const oy = getComputedStyle(el).overflowY;
    return (oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight;
  }
  /** (x, y) noktasındaki ilk kaydırılabilir ata; şeridin kendi öğeleri (ayrıntı kutusu, menü) atlanır. */
  function scrollerAt(x, y) {
    const first = document.elementsFromPoint(x, y).find((el) => !inHost(el));
    for (let el = first; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (isScroller(el)) return el;
    }
    return null;
  }
  /** Sohbetin kaydırma alanı: sohbet sütununun ortasındaki kaydırılabilir kap. Bağlı olan hâlâ geçerliyse o korunur. */
  function chatScroller() {
    const x = chatX(), y = window.innerHeight / 2;
    const cur = ui.bandSc;
    if (cur && cur.isConnected && isScroller(cur)) {
      const r = cur.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return cur;
    }
    return scrollerAt(x, y);
  }
  function clearPad() {
    const p = ui.pad;
    if (!p) return;
    if (p.el.isConnected) p.el.style.setProperty('padding-top', p.v, p.pr);
    ui.pad = null;
  }
  function observeScroller(sc) {
    if (!bandRO) {
      let raf = 0;
      // gözlemci içinde boyut değiştirmemek için bir sonraki kareye ertelenir
      bandRO = new ResizeObserver(() => {
        if (raf || !(ui.place === 'ust' || ui.ustFallback)) return;
        raf = requestAnimationFrame(() => { raf = 0; ensurePlacement(); layout(); });
      });
      bandRO.observe(document.documentElement);
    }
    if (sc === ui.bandSc) return;
    if (ui.bandSc) bandRO.unobserve(ui.bandSc);
    ui.bandSc = sc || null;
    if (sc) bandRO.observe(sc); // kenar çubuğu açılıp kapanınca kaydırma alanının genişliği değişir
  }
  function positionBand() {
    if (!host || ui.place !== 'ust') { clearPad(); return; }
    const sc = chatScroller();
    observeScroller(sc);
    // kaydırma alanı yoksa (yalnız "kutu" seçiliyken kart bulunamadığında buraya gelinir) eski tam genişlik
    const r = UT.bandRect(sc ? sc.getBoundingClientRect() : null) || { top: 8, left: 0, width: document.documentElement.clientWidth };
    const css = 'display:block;position:fixed;top:' + r.top + 'px;left:' + r.left + 'px;width:' + r.width + 'px;margin:0;padding:0;box-sizing:border-box;z-index:' + Z + ';';
    if (ui.hostCss !== css || host.style.position !== 'fixed') { host.style.cssText = css; ui.hostCss = css; }
    ui.band = r;
    // bant ilk mesajı örtmesin: kaydırma alanına bant yüksekliği kadar üst boşluk
    if (ui.pad && ui.pad.el !== sc) clearPad();
    if (!sc) return;
    const hb = host.getBoundingClientRect();
    if (!hb.height) return;
    const base = ui.pad ? ui.pad.base : parseFloat(getComputedStyle(sc).paddingTop) || 0;
    if (!ui.pad) ui.pad = { el: sc, v: sc.style.getPropertyValue('padding-top'), pr: sc.style.getPropertyPriority('padding-top'), base };
    const want = (base + Math.round(hb.height)) + 'px';
    if (sc.style.paddingTop !== want) sc.style.setProperty('padding-top', want);
  }

  function detach() {
    restoreCard();
    clearPad();
    if (host && host.parentNode) host.parentNode.removeChild(host);
    ui.place = null;
  }

  function wantShelf() {
    const st = S.state;
    if (!S.settings.inpage) return false;
    if (st.error && st.error.code === 'auth') return false;
    return !!st.usage;
  }

  function ensurePlacement() {
    const chatChanged = location.href !== ui.href;
    if (chatChanged) { ui.href = location.href; ui.noCardSince = 0; ui.open = false; ui.menu = false; clearPad(); ui.bandSc = null; }
    if (!wantShelf()) { detach(); ui.ustFallback = false; return; }
    const want = S.settings.place || 'kutu';
    if (want === 'ust') {
      ui.noBox = false;
      if (chatScroller()) { ui.ustFallback = false; attachTop('ust'); return; }
      // kaydırma alanı yok (ör. yeni, boş sohbet): o an mesaj kutusunun üstünde; seçim "ust" kalır
      ui.ustFallback = true;
      const card = findCard();
      if (card) attachKutu(card);
      else if (ui.place) detach();
      return;
    }
    ui.ustFallback = false;
    if (want === 'kutu') {
      const card = findCard();
      if (card) {
        ui.noCardSince = 0;
        ui.noBox = false;
        attachKutu(card);
        return;
      }
      if (!ui.noCardSince) ui.noCardSince = Date.now();
      if (Date.now() - ui.noCardSince >= 8000) { ui.noBox = true; attachTop('ust'); }
      else if (ui.place === 'kutu') detach();
      return;
    }
    ui.noBox = false;
    attachTop(want);
  }

  let moTimer = null;
  const mo = new MutationObserver(() => {
    if (moTimer) return;
    moTimer = setTimeout(() => {
      moTimer = null;
      const before = ui.place, beforeCard = ui.card;
      ensurePlacement();
      if (before !== ui.place || beforeCard !== ui.card) layout();
      checkStreaming();
    }, 150);
  });

  // ------------------------------------------------------------ renkler
  const LV_LIGHT = {
    calm: { bg: '#F5F4EE', border: '#E3E0D5', ring: '#E0703F', track: '#EDE3DA', bar: '#E0703F', msgColor: '#5E5D59' },
    warn: { bg: '#FBF1E8', border: '#EBC3A6', ring: '#E0703F', track: '#F3DACB', bar: '#E0703F', msgColor: '#9A3F1F' },
    crit: { bg: '#FCEAE6', border: '#E8A49A', ring: '#C5221F', track: '#F3CFC9', bar: '#C5221F', msgColor: '#A51D1A' },
    full: { bg: '#EEECE6', border: '#D6D3CA', ring: '#8A877F', track: '#DAD7CF', bar: '#8A877F', msgColor: '#5E5D59' }
  };
  const LV_DARK = {
    calm: { bg: '#1F1E1C', border: '#3A3935', ring: '#E0703F', track: '#3A2E27', bar: '#E0703F', msgColor: '#B7B3AA' },
    warn: { bg: '#2E2219', border: '#6B4128', ring: '#E0703F', track: '#4A3326', bar: '#E0703F', msgColor: '#F0A57E' },
    crit: { bg: '#33201D', border: '#7A3530', ring: '#C5221F', track: '#4D2A26', bar: '#C5221F', msgColor: '#F28B82' },
    full: { bg: '#2A2926', border: '#4A4843', ring: '#8A877F', track: '#3A3935', bar: '#8A877F', msgColor: '#B7B3AA' }
  };
  const P_LIGHT = {
    tx: '#1F1E1C', tx2: '#3A3935', tx3: '#5E5D59', barBg: '#E4E1D8', pop: '#FFFFFF', popBd: '#E3E0D5', soft: '#F0EEE6',
    hover: '#ECEAE2', menuSel: '#FBEDE5', radioOn: '#B4401A', radioOff: '#B9B6AA', celBg: '#EAF6EE', pctWarn: '#9A3F1F', pctCrit: '#A51D1A',
    chipBg: '#FBE0D1', chipTx: '#7A2A10', chipDot: '#D9622F', mark: '#1F1E1C', lockBg: '#5E5D59', notifyBg: '#FFFFFF', notifyBd: '#CFCBC1',
    creditsBg: '#1F1E1C', creditsTx: '#FFFFFF', fullCd: '#3A3935', line: '#F0EEE6', lineProj: '#F2B79C', slotPast: '#7C9BE0', slotRest: '#E8E6DC',
    boxWarnBg: '#FBE6DC', boxWarnTx: '#7A2A10', boxRedBg: '#FCEAE6', boxRedTx: '#A51D1A', boxOkBg: '#EAF6EE', boxOkTx: '#1E6B3A', wkRing: '#E4E1D8'
  };
  const P_DARK = {
    tx: '#EDEBE6', tx2: '#EDEBE6', tx3: '#B7B3AA', barBg: '#33312D', pop: '#262624', popBd: '#3A3935', soft: '#33312D',
    hover: '#33312D', menuSel: '#3A2A20', radioOn: '#E0703F', radioOff: '#6B6861', celBg: '#1C3326', pctWarn: '#F0A57E', pctCrit: '#F28B82',
    chipBg: '#4A2A1C', chipTx: '#F6C2A8', chipDot: '#E0703F', mark: '#EDEBE6', lockBg: '#5E5D59', notifyBg: '#262624', notifyBd: '#4A4843',
    creditsBg: '#EDEBE6', creditsTx: '#1F1E1C', fullCd: '#D9D6CE', line: '#33312D', lineProj: '#7A4A30', slotPast: '#5B7FD1', slotRest: '#33312D',
    boxWarnBg: '#3A2A20', boxWarnTx: '#F6C2A8', boxRedBg: '#3D201D', boxRedTx: '#F4A9A0', boxOkBg: '#1C3326', boxOkTx: '#A8DDB9', wkRing: '#33312D'
  };
  const WK_COLORS = ['#3A6FD8', '#1C8C86', '#8064C9', '#D99A1E', '#2F9D55'];

  function isDark() {
    let el = ui.place === 'kutu' && ui.card ? ui.card : document.body;
    while (el && el.nodeType === 1) {
      const bg = getComputedStyle(el).backgroundColor;
      const m = bg && bg.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const p = m[1].split(',').map((x) => parseFloat(x));
        if (p.length < 4 || p[3] > 0.05) return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255 < 0.4;
      }
      el = el.parentElement;
    }
    return false;
  }

  // ------------------------------------------------------------ HTML parçaları
  const ICON = {
    gear: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"></path><circle cx="16" cy="6" r="2"></circle><circle cx="10" cy="12" r="2"></circle><circle cx="18" cy="18" r="2"></circle></svg>',
    up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"></path></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>',
    lock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>',
    arrow: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"></path><path d="M8 7h9v9"></path></svg>',
    bell: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"></path></svg>',
    check: (s) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg>'
  };

  let confettiStyles = null;
  function confetti(up) {
    if (!confettiStyles) {
      const cols = ['#E0703F', '#3A6FD8', '#8064C9', '#2F9D55', '#F2B84B', '#D9622F'];
      confettiStyles = [];
      for (let i = 0; i < 44; i++) {
        const a = (i * 137.5) % 360, r = 0.55 + ((i * 53) % 45) / 100;
        const dx = Math.round(Math.cos(a * Math.PI / 180) * 140 * r);
        const dy = Math.round(-180 - ((i * 71) % 260));
        confettiStyles.push({ i, dx, dy, col: cols[i % 6] });
      }
    }
    return confettiStyles.map((c) => '<span class="cf" style="left: ' + (8 + (c.i * 37) % 84) + '%; background: ' + c.col + '; --dx: ' + c.dx + 'px; --dy: ' + (up ? c.dy : -c.dy) + 'px; --r: ' + (180 + (c.i * 97) % 540) + 'deg; animation-delay: ' + ((c.i % 7) * 0.03).toFixed(2) + 's' + (up ? '' : '; bottom: auto; top: 20px') + '"></span>').join('');
  }

  function weeklyResetLabel(ms, now, t) {
    if (!ms) return '';
    const a = new Date(now), b = new Date(ms);
    if (a.toDateString() === b.toDateString()) return UT.clock(ms);
    return t.days[b.getDay()] + ' ' + UT.clock(ms);
  }

  /** Şerit içeriği (kutu ve üst bant için ortak; prova sim-*). */
  function shelfInner(ctx) {
    const { m, t, lg, P, LV, cel, now, band } = ctx;
    const sx = UT.sfxFor(lg);
    const lv = LV[cel ? 'calm' : m.level];
    const si = m.si;
    let h = '';
    h += '<span aria-hidden="true" style="position: absolute; inset: 0; border-radius: inherit; overflow: hidden; pointer-events: none"><span class="sheen"></span>' +
      (cel && cel.fx === 'dalga' ? '<span class="wave" data-k="w' + cel.id + '"></span>' : '') + '</span>';
    if (m.level !== 'full' || cel) {
      const p = si.pct;
      const ringOff = (69.1 * (1 - Math.min(p, 100) / 100)).toFixed(1);
      const cd = si.resetsAt ? UT.hm(si.resetsAt - now) : '–:––';
      h += '<span style="display: flex; align-items: center; gap: 7px; flex-shrink: 0; position: relative">';
      if (cel && cel.fx === 'halka') h += '<span class="rp" data-k="r1' + cel.id + '" style="left: -2px; top: -2px"></span><span class="rp" data-k="r2' + cel.id + '" style="left: -2px; top: -2px; animation-delay: .25s"></span><span class="rp" data-k="r3' + cel.id + '" style="left: -2px; top: -2px; animation-delay: .5s"></span>';
      if (cel) h += '<span class="chk" style="width: 18px; height: 18px; border-radius: 99px; background: #2F9D55; display: flex; align-items: center; justify-content: center">' + ICON.check(11) + '</span>';
      else h += '<svg class="ring-ic" width="18" height="18" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="' + lv.track + '" stroke-width="4"></circle><circle cx="14" cy="14" r="11" fill="none" stroke="' + lv.ring + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="69.1" stroke-dashoffset="' + ringOff + '" transform="rotate(-90 14 14)"></circle></svg>';
      h += '<span class="mono" style="font-size: 12.5px; font-weight: 700">' + esc(cd) + '</span></span>';

      // oturum çubuğu
      const fc = (m.driver === 'weekly' && m.sessLv === 'calm') ? '#E0703F' : lv.bar;
      const projW = (cel || m.level === 'full' || !si.resetsAt) ? 0 : Math.max(0, si.projEnd - p);
      const elapsed = (si.elapsed * 100).toFixed(1);
      h += '<span style="display: flex; align-items: center; gap: 8px; font-size: 12px; flex: ' + (band ? '0 1 auto' : '1 1 auto') + '; min-width: min-content">' +
        '<span class="sess-name" style="color: ' + P.tx2 + '; font-weight: 600; white-space: nowrap">' + esc(t.session) + '</span>' +
        '<span title="' + esc(t.session) + '" style="position: relative; flex: ' + (band ? '0 1 220px; width: 220px' : '1 1 auto') + '; min-width: 56px; height: 10px; border-radius: 99px; background: ' + P.barBg + '">' +
        '<span style="position: absolute; top: 0; bottom: 0; border-radius: 0 99px 99px 0; left: ' + Math.min(p, 100) + '%; width: ' + projW.toFixed(1) + '%; background: repeating-linear-gradient(90deg, ' + fc + '66 0 4px, transparent 4px 7px)"></span>' +
        '<span class="fill" style="position: absolute; left: 0; top: 0; bottom: 0; border-radius: 99px; width: ' + Math.min(p, 100) + '%; background: ' + fc + '"></span>' +
        (si.resetsAt ? '<span style="position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 2px; background: ' + P.mark + '; left: ' + elapsed + '%"></span>' : '') +
        '</span>' +
        '<span class="mono" style="font-size: 13.5px; font-weight: 700; white-space: nowrap; color: ' + (m.sessLv === 'crit' ? P.pctCrit : P.tx) + '">' + esc(t.pct(p)) + '</span></span>';
      if (m.weekly.length) h += '<span style="width: 1px; height: 18px; background: ' + lv.border + '; flex-shrink: 0"></span>';
      // şeritte haftalık · tümü + en çok 2 model limiti; fazlası yalnız panelde/ayrıntıda
      let models = 0;
      const shown = m.weekly.filter((w) => w.key === 'all' || models++ < 2);
      shown.forEach((w) => {
        const i = m.weekly.indexOf(w);
        const col = w.pct >= 95 ? '#C5221F' : w.pct >= 80 ? '#E0703F' : WK_COLORS[i % WK_COLORS.length];
        const pc = w.pct >= 95 ? P.pctCrit : w.pct >= 80 ? P.pctWarn : P.tx;
        const off = (37.7 * (1 - Math.min(w.pct, 100) / 100)).toFixed(1);
        const extra = m.top && w.key !== m.top.key ? ' wk-extra' : '';
        h += '<span class="wk' + extra + '" style="display: flex; align-items: center; gap: 5px; font-size: 12px; flex-shrink: 0">' +
          '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" style="flex-shrink: 0"><circle cx="8" cy="8" r="6" fill="none" stroke="' + P.wkRing + '" stroke-width="3"></circle><circle cx="8" cy="8" r="6" fill="none" stroke="' + col + '" stroke-width="3" stroke-dasharray="37.7" stroke-dashoffset="' + off + '" transform="rotate(-90 8 8)"></circle></svg>' +
          '<span class="wk-name" style="color: ' + P.tx3 + '; white-space: nowrap">' + esc(UT.limitName(t, w)) + '</span>' +
          '<span class="mono" style="font-weight: 700; white-space: nowrap; color: ' + pc + '">' + esc(t.pct(w.pct)) + '</span></span>';
      });
      if (band) h += '<span style="flex-grow: 1"></span>';
      if (m.showMsgs || (cel && m.msgs != null)) {
        h += '<span class="msgs" style="flex-shrink: 0; white-space: nowrap; font-size: 12px; color: ' + lv.msgColor + '; font-weight: 600">' + esc(t.msgs(m.msgs)) + '</span>';
      }
      if (m.chip && !cel) {
        const crit = m.level === 'crit';
        const short = m.chip.kind === 'left' ? '≈ ' + m.chip.n : UT.clock(m.chip.at);
        h += '<span class="chip" style="display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; flex-shrink: 0; background: ' + (crit ? '#C5221F' : P.chipBg) + '; color: ' + (crit ? '#FFFFFF' : P.chipTx) + '">' +
          '<span class="blink" style="width: 7px; height: 7px; border-radius: 99px; background: ' + (crit ? '#FFFFFF' : P.chipDot) + '"></span>' +
          '<span class="chip-long">' + esc(UT.chipText(m, t, lg)) + '</span><span class="chip-short" style="display: none">' + esc(short) + '</span></span>';
      }
    } else {
      const at = m.fullAt;
      const fullText = m.driver === 'weekly' ? t.wkFull(UT.clock(at), sx(at, 'loc')) : t.full(UT.clock(at), sx(at, 'loc'));
      const notified = !!(S.notify && S.notify.at === at);
      h += '<span style="width: 22px; height: 22px; border-radius: 7px; background: ' + P.lockBg + '; display: flex; align-items: center; justify-content: center; flex-shrink: 0">' + ICON.lock + '</span>' +
        '<span style="font-size: 12.5px; font-weight: 700; white-space: nowrap; flex-shrink: 0"><span class="full-long">' + esc(fullText) + '</span><span class="full-short" style="display: none">' + esc(UT.clock(at)) + '</span></span>' +
        '<span class="mono full-cd" style="font-size: 13px; font-weight: 700; color: ' + P.fullCd + '; flex-shrink: 0">' + esc(at ? UT.hms(at - now) : '') + '</span>' +
        '<span style="flex-grow: 1"></span>' +
        '<a href="' + CREDITS_URL + '" target="_blank" rel="noopener" style="display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; text-decoration: none; background: ' + P.creditsBg + '; color: ' + P.creditsTx + '; flex-shrink: 0" aria-label="' + esc(t.credits) + '">' + ICON.arrow + '<span class="btn-txt-c">' + esc(t.credits) + '</span></a>' +
        '<button data-act="notify" aria-pressed="' + notified + '" aria-label="' + esc(notified ? t.notified : t.notify) + '" style="display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; flex-shrink: 0; ' +
        (notified ? 'background: #2F9D55; color: #FFFFFF; border: 1px solid #2F9D55' : 'background: ' + P.notifyBg + '; color: ' + P.tx + '; border: 1px solid ' + P.notifyBd) + '">' + ICON.bell + '<span class="btn-txt-n">' + esc(notified ? t.notified : t.notify) + '</span></button>';
    }
    return h;
  }

  function gearBtn(P, t) {
    return '<button data-act="menu" aria-label="' + esc(t.changePlace) + '" aria-expanded="' + ui.menu + '" style="width: 30px; height: 30px; border-radius: 8px; border: 0; background: ' + (ui.menu ? P.hover : 'transparent') + '; color: ' + P.tx3 + '; display: flex; align-items: center; justify-content: center; padding: 0; flex-shrink: 0; margin-left: -4px">' + ICON.gear + '</button>';
  }

  function detailBox(ctx, pos) {
    const { m, t, lg, P, now } = ctx;
    const si = m.si, sx = UT.sfxFor(lg);
    let h = '<div class="' + (pos.up ? 'popup' : 'pop') + '" role="dialog" aria-label="' + esc(t.detail) + '" style="position: fixed; ' + pos.css + '; width: 360px; max-width: calc(100vw - 16px); background: ' + P.pop + '; color: ' + P.tx + '; border: 1px solid ' + P.popBd + '; border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 12px; box-shadow: 0 12px 32px rgba(20,20,19,0.14); z-index: ' + (Z + 2) + '; box-sizing: border-box">';
    h += '<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">' +
      '<span style="font-size: 13px; font-weight: 700">' + esc(t.session) + ' · ' + (si.resetsAt ? '<span class="mono">' + esc(UT.hms(si.resetsAt - now)) + '</span> ' + esc(t.leftWord) : esc(t.notStarted)) + '</span>' +
      '<button data-act="close" aria-label="' + esc(t.closeDetail) + '" style="width: 28px; height: 28px; border: 0; border-radius: 8px; background: ' + P.soft + '; color: ' + P.tx3 + '; display: flex; align-items: center; justify-content: center; padding: 0; flex-shrink: 0">' + ICON.close + '</button></div>';
    const sl = UT.sessionSlots(S.history, si, now);
    if (sl) {
      h += '<div style="display: flex; flex-direction: column; gap: 4px"><div style="display: flex; align-items: flex-end; gap: 2px; height: 44px; position: relative">';
      for (const s of sl.slots) {
        const past = s.kind === 'past' || s.kind === 'recent';
        const hh = past ? Math.max(10, s.h) : s.kind === 'proj' ? 70 : 10;
        const bg = past ? (s.kind === 'recent' ? '#E0703F' : P.slotPast) : s.kind === 'proj' ? 'transparent' : P.slotRest;
        h += '<div style="flex: 1 1 0; min-width: 0; box-sizing: border-box; border-radius: 2px; height: ' + hh.toFixed(1) + '%; background: ' + bg + '; border: ' + (s.kind === 'proj' ? '1.5px dashed #E0703F' : '0') + '"></div>';
      }
      h += '<div style="position: absolute; left: ' + (sl.nowFrac * 100).toFixed(1) + '%; top: -3px; bottom: -3px; width: 2px; background: ' + P.mark + '; border-radius: 2px"></div>';
      if (sl.fillFrac != null) h += '<div style="position: absolute; left: ' + (sl.fillFrac * 100).toFixed(1) + '%; top: -3px; bottom: -3px; border-left: 2px dashed #B4401A"></div>';
      h += '</div><div style="position: relative; height: 14px; font-size: 10.5px; color: ' + P.tx3 + '"><span style="position: absolute; left: 0">' + UT.clock(si.start) + '</span>' +
        (sl.nowFrac > 0.12 && sl.nowFrac < 0.88 ? '<span style="position: absolute; left: ' + (sl.nowFrac * 100).toFixed(1) + '%; transform: translateX(-50%); color: ' + P.tx + '; font-weight: 600">' + esc(t.now) + '</span>' : '') +
        '<span style="position: absolute; right: 0">' + UT.clock(si.resetsAt) + '</span></div></div>';
    }
    const rows = [{ name: t.session, pct: si.pct, col: si.pct >= 100 ? '#8A877F' : si.pct >= 90 ? '#C5221F' : '#E0703F', reset: si.resetsAt ? UT.clock(si.resetsAt) : t.notStarted }];
    m.weekly.forEach((w, i) => rows.push({ name: UT.limitName(t, w), pct: w.pct, col: w.pct >= 95 ? '#C5221F' : w.pct >= 80 ? '#E0703F' : WK_COLORS[i % WK_COLORS.length], reset: weeklyResetLabel(w.resetsAt, now, t) }));
    for (const r of rows) {
      h += '<div style="display: grid; grid-template-columns: 70px minmax(0, 1fr) 40px 74px; gap: 10px; align-items: center; font-size: 12px">' +
        '<span style="color: ' + P.tx3 + '; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">' + esc(r.name) + '</span>' +
        '<span style="height: 8px; border-radius: 99px; background: ' + P.soft + '; overflow: hidden"><span style="display: block; height: 100%; border-radius: 99px; width: ' + Math.min(100, r.pct) + '%; background: ' + r.col + '"></span></span>' +
        '<span class="mono" style="font-weight: 700; text-align: right">' + esc(t.pct(r.pct)) + '</span>' +
        '<span style="color: ' + P.tx3 + '; font-size: 11px; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">' + esc(r.reset) + '</span></div>';
    }
    let box;
    const near = m.weekly.filter((w) => w.pct >= 80).sort((a, b) => b.pct - a.pct)[0];
    if (m.level === 'full') {
      const at = m.fullAt;
      box = { bg: P.boxRedBg, tx: P.boxRedTx, html: esc(m.driver === 'weekly' ? t.detWkFull(UT.clock(at), sx(at, 'loc')) : t.detFull(UT.clock(at), sx(at, 'loc'))) };
    } else if (si.warn) {
      const parts = t.detWarn(UT.clock(si.fillAt), sx(si.fillAt, 'loc'), UT.fmtDur(si.resetsAt - si.fillAt, t));
      box = { bg: P.boxWarnBg, tx: P.boxWarnTx, html: esc(parts[0]) + '<b>' + esc(parts[1]) + '</b>' + esc(parts[2]) };
    } else if (near) {
      box = { bg: P.boxWarnBg, tx: P.boxWarnTx, html: esc(t.detWkNear(UT.limitName(t, near), t.pct(near.pct), UT.clock(near.resetsAt), sx(near.resetsAt, 'loc'))) };
    } else {
      box = { bg: P.boxOkBg, tx: P.boxOkTx, html: esc(si.resetsAt ? t.detCalm : t.notStarted) };
    }
    h += '<div style="font-size: 12px; color: ' + box.tx + '; background: ' + box.bg + '; padding: 8px 10px; border-radius: 10px; line-height: 1.4">' + box.html + '</div>';
    return h + '</div>';
  }

  function placeMenu(ctx, pos) {
    const { t, P } = ctx;
    const cur = S.settings.place || 'kutu';
    let h = '<div class="' + (pos.up ? 'popup' : 'pop') + '" role="menu" aria-label="' + esc(t.placeTitle) + '" style="position: fixed; ' + pos.css + '; width: 270px; box-sizing: border-box; background: ' + P.pop + '; color: ' + P.tx + '; border: 1px solid ' + P.popBd + '; border-radius: 14px; padding: 6px; display: flex; flex-direction: column; gap: 2px; box-shadow: 0 12px 32px rgba(20,20,19,0.14); z-index: ' + (Z + 3) + '">';
    h += '<div style="font-size: 11px; color: ' + P.tx3 + '; padding: 6px 8px 4px">' + esc(t.placeTitle) + '</div>';
    if (ui.noBox) h += '<div role="note" style="font-size: 11px; line-height: 1.35; color: ' + P.boxWarnTx + '; background: ' + P.boxWarnBg + '; border-radius: 8px; padding: 6px 8px; margin: 0 2px 4px">' + esc(t.noBox) + '</div>';
    for (const id of ['kutu', 'ust', 'cizgi']) {
      const sel = cur === id;
      h += '<button class="tap" role="menuitemradio" aria-checked="' + sel + '" data-act="place" data-v="' + id + '" style="display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px; border: 0; border-radius: 10px; background: ' + (sel ? P.menuSel : 'transparent') + '; color: inherit">' +
        '<span style="width: 16px; height: 16px; border-radius: 99px; box-sizing: border-box; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border: 2px solid ' + (sel ? P.radioOn : P.radioOff) + '"><span style="display: block; width: 6px; height: 6px; border-radius: 99px; background: ' + (sel ? P.radioOn : 'transparent') + '"></span></span>' +
        '<span style="display: flex; flex-direction: column; gap: 1px; text-align: left; min-width: 0"><span style="font-size: 12.5px; font-weight: 600; color: ' + P.tx + '">' + esc(t.places[id][0]) + '</span><span style="font-size: 11px; color: ' + P.tx3 + '">' + esc(t.places[id][1]) + '</span></span></button>';
    }
    return h + '</div>';
  }

  // ------------------------------------------------------------ çizim
  function model(now) {
    return UT.computeModel(S.state.usage, S.history, S.samples, now);
  }

  function render() {
    if (!host || !host.isConnected || !rootEl || !ui.place) return;
    const now = Date.now();
    const m = model(now);
    if (!m) return;
    const lg = lang(), t = T();
    const dark = isDark();
    const P = dark ? P_DARK : P_LIGHT, LV = dark ? LV_DARK : LV_LIGHT;
    const cel = ui.cel && ui.cel.until > now ? ui.cel : null;
    if (ui.cel && !cel) ui.cel = null;
    const fx = reducedMotion() ? 'sakin' : (S.settings.fx || 'nabiz');
    const et = UT.effectTimes(S.settings);
    const lvName = cel ? 'calm' : m.level;
    const lv = LV[lvName];
    const ctx = { m, t, lg, P, LV, cel, now, band: ui.place === 'ust' };
    let comp = '';
    for (let i = 1; i <= ui.compact; i++) comp += ' c' + i; // kademeler birikimli
    rootEl.className = 'sim fx-' + fx + ' lv-' + lvName + (dark ? ' dark' : '') + comp;
    rootEl.setAttribute('data-compact', String(ui.compact));
    rootEl.setAttribute('style', '--dw: ' + et.dw + 's; --dc: ' + et.dc.toFixed(2) + 's; --hover: ' + P.hover + '; --tx: ' + P.tx + ';');
    rootEl.setAttribute('lang', lg);

    let h = '';
    const hr = host.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let detailPos, menuPos;

    if (ui.place === 'kutu') {
      const r = ui.cardRadius || 16;
      h += '<div class="shelf" data-act="toggle" role="button" tabindex="0" aria-expanded="' + ui.open + '" aria-label="' + esc(t.openDetail) + '" style="position: relative; display: flex; align-items: center; gap: 11px; height: 42px; padding: 0 6px 0 12px; border: 1px solid ' + lv.border + '; border-bottom: 0; border-radius: ' + r + 'px ' + r + 'px 0 0; background: ' + (cel ? P.celBg : lv.bg) + '; overflow: visible; cursor: pointer; color: ' + P.tx + '">' +
        shelfInner(ctx) + gearBtn(P, t) + '</div>';
      const right = Math.max(8, vw - hr.right);
      const bottom = Math.max(8, vh - hr.top + 8);
      detailPos = { up: true, css: 'right: ' + right + 'px; bottom: ' + bottom + 'px' };
      menuPos = detailPos;
    } else if (ui.place === 'ust') {
      h += '<div class="shelf" data-act="toggle" role="button" tabindex="0" aria-expanded="' + ui.open + '" aria-label="' + esc(t.openDetail) + '" style="position: relative; display: flex; align-items: center; gap: 11px; height: 46px; padding: 0 10px 0 16px; border-bottom: 1px solid ' + lv.border + '; background: ' + (cel ? P.celBg : lv.bg) + '; overflow: visible; cursor: pointer; color: ' + P.tx + '">' +
        shelfInner(ctx) + gearBtn(P, t) +
        '<button data-act="toLine" aria-label="' + esc(t.toLine) + '" style="width: 30px; height: 30px; border-radius: 8px; border: 0; background: transparent; color: ' + P.tx3 + '; display: flex; align-items: center; justify-content: center; padding: 0; flex-shrink: 0">' + ICON.up + '</button></div>';
      // bandın yeni yerine göre: sol kenarından 16 px içeride, altından aşağı açılır
      const left = Math.max(8, Math.min(hr.left + 16, vw - 368));
      detailPos = { up: false, css: 'left: ' + left + 'px; top: ' + Math.round(hr.bottom + 6) + 'px' };
      menuPos = { up: false, css: 'right: ' + Math.max(8, Math.round(vw - hr.right + 10)) + 'px; top: ' + Math.round(hr.bottom - 2) + 'px' };
    } else {
      const p = m.si.pct, pe = m.si.projEnd || p;
      h += '<button class="shelf" data-act="toUst" aria-label="' + esc(t.lineAria(p)) + '" style="display: block; width: 100%; height: 6px; border: 0; padding: 0; margin: 0; background: ' + P.line + '; position: relative; cursor: pointer">' +
        '<span style="position: absolute; left: 0; top: 0; bottom: 0; width: ' + Math.min(100, p) + '%; background: ' + lv.bar + '"></span>' +
        '<span style="position: absolute; left: ' + Math.min(100, p) + '%; top: 0; bottom: 0; width: ' + Math.max(0, pe - p).toFixed(1) + '%; background: repeating-linear-gradient(90deg, ' + P.lineProj + ' 0 4px, transparent 4px 8px)"></span></button>';
    }

    if (ui.open && ui.place !== 'cizgi') h += detailBox(ctx, detailPos);
    if (ui.menu && ui.place !== 'cizgi') h += placeMenu(ctx, menuPos);

    if (cel) {
      h += '<div class="toast" role="status" data-k="t' + cel.id + '" style="position: fixed; top: 18px; left: 50%; z-index: ' + (Z + 5) + '; display: flex; align-items: center; gap: 10px; padding: 10px 16px 10px 12px; border-radius: 99px; background: #14301F; color: #E3F5E9; font-size: 13px; font-weight: 600; box-shadow: 0 10px 30px rgba(20,48,31,.3); white-space: nowrap">' +
        '<span class="chk" style="width: 24px; height: 24px; border-radius: 99px; background: #2F9D55; display: flex; align-items: center; justify-content: center">' + ICON.check(13) + '</span>' + esc(cel.kind === 'weekly' ? t.toastWk : t.toast) + '</div>';
      if (cel.fx === 'konfeti') {
        const up = ui.place === 'kutu';
        const top = up ? hr.top - 1 : hr.bottom;
        h += '<div aria-hidden="true" data-k="c' + cel.id + '" style="position: fixed; left: ' + hr.left + 'px; width: ' + hr.width + 'px; top: ' + top + 'px; height: 1px; z-index: ' + (Z + 4) + '; pointer-events: none">' + confetti(up) + '</div>';
      }
    }
    morph(rootEl, h);
  }

  function overflowing() {
    const sh = rootEl && rootEl.querySelector('.shelf');
    if (!sh || ui.place === 'cizgi') return false;
    if (sh.scrollWidth > sh.clientWidth + 1) return true;
    // bir bölüm kendi içeriğinden dar sıkıştıysa da taşma say
    return Array.from(sh.children).some((k) => k.getClientRects().length && getComputedStyle(k).position !== 'absolute' && k.scrollWidth > k.clientWidth + 1);
  }
  /** Dar pencerede taşmayı önlemek için sıkıştırma kademesini seç. */
  function layout() {
    if (!host || !ui.place) return;
    alignToCard();
    for (let c = 0; c <= 4; c++) {
      ui.compact = c;
      render();
      if (!overflowing()) break;
    }
    if (ui.place === 'ust') positionBand(); // bant yüksekliği belli olunca üst boşluk
  }

  function onShadowClick(e) {
    const path = e.composedPath ? e.composedPath() : [e.target];
    const el = path.find((n) => n && n.getAttribute && n.getAttribute('data-act'));
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act !== 'toggle') e.stopPropagation();
    if (act === 'toggle') { ui.open = !ui.open; ui.menu = false; }
    else if (act === 'close') ui.open = false;
    else if (act === 'menu') { ui.menu = !ui.menu; ui.open = false; }
    else if (act === 'place') { setSetting({ place: el.getAttribute('data-v') }); ui.menu = false; ui.open = false; }
    else if (act === 'toLine') { setSetting({ place: 'cizgi' }); ui.menu = false; ui.open = false; }
    else if (act === 'toUst') { setSetting({ place: 'ust' }); }
    else if (act === 'notify') {
      const m = model(Date.now());
      const on = !(S.notify && m && S.notify.at === m.fullAt);
      S.notify = on && m ? { kind: m.driver, at: m.fullAt } : null;
      try { chrome.storage.local.set({ [K.notify]: S.notify }); } catch (err) { /* yok say */ }
      layout();
      return;
    }
    render();
  }

  function setSetting(patch) {
    Object.assign(S.settings, patch);
    try { chrome.storage.sync.set({ [K.settings]: S.settings }); } catch (e) { /* yok say */ }
    ensurePlacement();
    layout();
  }

  // ------------------------------------------------------------ açılış efekti ve ses
  function maybeCelebrate() {
    const c = S.state.celebrate;
    if (!c || c.id === S.celebrated) return;
    if (Date.now() - c.at > 10 * 60 * 1000) return;
    if (!visible() || !ui.place) return;
    S.celebrated = c.id;
    try { chrome.storage.local.set({ [K.celebrated]: c.id }); } catch (e) { /* yok say */ }
    const party = reducedMotion() ? 'kapali' : (S.settings.party || 'konfeti');
    ui.cel = { kind: c.kind, fx: party, id: String(c.at), until: Date.now() + 3600 };
    if (S.settings.sound && !snoozed()) SND.chime();
    layout();
    setTimeout(() => layout(), 3700);
  }

  function maybeWarnSound() {
    if (!S.settings.sound || snoozed() || !visible() || !ui.place) return;
    const m = model(Date.now());
    if (!m || (m.level !== 'warn' && m.level !== 'crit')) return;
    const key = m.driver + '|' + (m.driver === 'weekly' ? (m.top && m.top.resetsAt) : m.si.resetsAt);
    if (S.soundKey === key) return;
    S.soundKey = key;
    try { chrome.storage.local.set({ [K.sound]: key }); } catch (e) { /* yok say */ }
    SND.warn();
  }

  // ------------------------------------------------------------ yazı tipleri (belge düzeyinde, "UT " önekli adlarla)
  async function injectFonts() {
    if (document.getElementById('ut-usage-tracker-fonts')) return;
    try {
      const base = chrome.runtime.getURL('fonts/');
      const css = await (await fetch(base + 'fonts.css')).text();
      const st = document.createElement('style');
      st.id = 'ut-usage-tracker-fonts';
      st.textContent = css.replace(/url\("/g, 'url("' + base).replace(/font-family:"/g, 'font-family:"UT ');
      (document.head || document.documentElement).appendChild(st);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => layout());
    } catch (e) { /* sistem yazı tipine düş */ }
  }

  // ------------------------------------------------------------ olaylar
  function applyStore(obj) {
    if (obj[K.settings]) S.settings = Object.assign({}, UT.DEFAULT_SETTINGS, obj[K.settings]);
    if (obj[K.state] !== undefined) S.state = Object.assign(UT.defaultState(), obj[K.state] || {});
    if (obj[K.history] !== undefined) S.history = obj[K.history] || [];
    if (obj[K.samples] !== undefined) S.samples = obj[K.samples] || [];
    if (obj[K.notify] !== undefined) S.notify = obj[K.notify] || null;
    if (obj[K.celebrated] !== undefined) S.celebrated = obj[K.celebrated] || null;
    if (obj[K.sound] !== undefined) S.soundKey = obj[K.sound] || null;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    const o = {};
    for (const k of Object.keys(changes)) o[k] = changes[k].newValue;
    if (area === 'sync' && !o[K.settings]) return;
    applyStore(o);
    if (o[K.state] !== undefined || o[K.settings] || o[K.history] !== undefined || o[K.samples] !== undefined) {
      ensurePlacement();
      layout();
      maybeCelebrate();
      maybeWarnSound();
    } else if (o[K.notify] !== undefined) layout();
    else render();
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'ut-refresh') { refresh(msg.reason || 'alarm'); sendResponse({ ok: true }); }
    return false;
  });

  document.addEventListener('visibilitychange', () => {
    if (visible()) { refresh('visible'); maybeCelebrate(); }
  });
  window.addEventListener('resize', () => { ensurePlacement(); positionBand(); layout(); });
  window.addEventListener('popstate', () => { ensurePlacement(); layout(); });
  // claude.ai sohbet değiştirirken history.pushState kullanır; adres değişimini yakala
  setInterval(() => { if (location.href !== ui.href && alive()) { ensurePlacement(); layout(); } }, 500);

  async function init() {
    try {
      const [sy, lo] = await Promise.all([
        chrome.storage.sync.get(K.settings),
        chrome.storage.local.get([K.state, K.history, K.samples, K.notify, K.celebrated, K.sound])
      ]);
      applyStore(Object.assign({}, lo, { [K.settings]: sy[K.settings] || {} }));
    } catch (e) { return; }
    injectFonts();
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true });
    ensurePlacement();
    observeScroller(ui.place === 'ust' ? ui.bandSc : null);
    layout();
    refresh('load');
    setInterval(() => {
      if (!alive()) return;
      if (ui.place === null || ui.ustFallback || (ui.place === 'ust' && ui.noBox) || (S.settings.place === 'kutu' && ui.place === 'kutu' && (!ui.card || !ui.card.isConnected))) {
        const before = ui.place;
        ensurePlacement();
        if (before !== ui.place) layout();
      }
      render();
    }, 1000);
  }

  // test ortamı için küçük kanca
  window.__utDebug = { S, ui, positionBand, layout, render, refresh, ensurePlacement, onSubmit, celebrate: maybeCelebrate };

  init();
})();
