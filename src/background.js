/*
 * Kadran — arka plan (service worker, module değil).
 * Görevler: yenileme alarmı → açık claude.ai sekmesine "yenile" mesajı; gelen sonucu kaydetme;
 * dinamik simge + rozet; bildirimler; "Açılınca haber ver" alarmı.
 * claude.ai dışında hiçbir adrese istek atmaz.
 */
/* global importScripts, UT, UT_I18N */
importScripts('i18n.js', 'core.js');

const K = {
  state: 'ut_state', history: 'ut_history', samples: 'ut_samples', notify: 'ut_notify', settings: 'ut_settings'
};
const ALARM_REFRESH = 'ut-refresh', ALARM_BADGE = 'ut-badge', ALARM_OPEN = 'ut-open';
const BADGE = { calm: '#5F6368', warn: '#B4401A', crit: '#C5221F', full: '#3A3935' };

async function getSettings() {
  const o = await chrome.storage.sync.get(K.settings);
  return Object.assign({}, UT.DEFAULT_SETTINGS, o[K.settings] || {});
}
async function getStore() {
  const o = await chrome.storage.local.get([K.state, K.history, K.samples]);
  return { state: Object.assign(UT.defaultState(), o[K.state] || {}), history: o[K.history] || [], samples: o[K.samples] || [] };
}
function tFor(settings) {
  const lang = UT_I18N.resolve(settings.lang, (self.navigator && navigator.language) || 'en');
  return { lang, t: UT_I18N.get(lang), sx: UT.sfxFor(lang) };
}

// ---------------------------------------------------------------- alarmlar
async function ensureAlarms(force) {
  const settings = await getSettings();
  const { state } = await getStore();
  const baseMs = (settings.interval || UT.DEFAULT_SETTINGS.interval) * 1000;
  const eff = Math.max(30000, state.intervalMs || baseMs);
  const period = eff / 60000;
  const cur = await chrome.alarms.get(ALARM_REFRESH);
  if (force || !cur || Math.abs(cur.periodInMinutes - period) > 1e-6) {
    await chrome.alarms.create(ALARM_REFRESH, { periodInMinutes: period, delayInMinutes: period });
  }
  if (!(await chrome.alarms.get(ALARM_BADGE))) await chrome.alarms.create(ALARM_BADGE, { periodInMinutes: 1 });
}

async function scheduleOpenAlarm() {
  const o = await chrome.storage.local.get(K.notify);
  const n = o[K.notify];
  await chrome.alarms.clear(ALARM_OPEN);
  if (n && n.at && n.at > Date.now()) await chrome.alarms.create(ALARM_OPEN, { when: n.at });
}

/** Açık bir claude.ai sekmesine yenile mesajı gönder (önce etkin sekme). */
async function requestRefresh(reason) {
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' }); } catch (e) { return false; }
  tabs.sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'ut-refresh', reason });
      return true;
    } catch (e) { /* bu sekmede içerik betiği yok; sıradakini dene */ }
  }
  return false;
}

// ---------------------------------------------------------------- simge ve rozet
/** Kadran kadranı: 100×100 birimlik geometri, size px'e ölçeklenir. Değişken parçalar UT.kadranParts'tan. */
function drawKadran(size, pct, level) {
  const c = new OffscreenCanvas(size, size);
  const g = c.getContext('2d');
  const k = UT.kadranParts(pct, level), K0 = UT.KADRAN;
  const rad = (deg) => (deg - 90) * Math.PI / 180; // saat 12'den saat yönünde → canvas açısı
  g.scale(size / 100, size / 100);
  g.fillStyle = K0.bg;
  g.beginPath();
  if (g.roundRect) g.roundRect(0, 0, 100, 100, 22);
  else { g.moveTo(22, 0); g.arcTo(100, 0, 100, 100, 22); g.arcTo(100, 100, 0, 100, 22); g.arcTo(0, 100, 0, 0, 22); g.arcTo(0, 0, 100, 0, 22); g.closePath(); }
  g.fill();
  g.lineWidth = 10; g.lineCap = 'butt';
  for (let i = 0; i < 5; i++) {
    g.strokeStyle = k.segColors[i];
    g.beginPath();
    g.arc(50, 63, 30, rad(-90 + 36 * i + 3), rad(-90 + 36 * (i + 1) - 3));
    g.stroke();
  }
  g.lineCap = 'round';
  g.strokeStyle = k.horizonColor; g.lineWidth = 5;
  g.beginPath(); g.moveTo(17, 76); g.lineTo(83, 76); g.stroke();
  const a = rad(k.needleDeg);
  g.strokeStyle = '#FFFFFF'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(50, 63); g.lineTo(50 + 21 * Math.cos(a), 63 + 21 * Math.sin(a)); g.stroke();
  g.fillStyle = '#FFFFFF';
  g.beginPath(); g.arc(50, 63, 6, 0, Math.PI * 2); g.fill();
  return g.getImageData(0, 0, size, size);
}

/** Veri eski mi: son başarılı okuma, etkin aralığın 3 katından (en az 15 dk) eskiyse. */
function isStale(state, settings, now) {
  if (!state.lastOk) return true;
  const base = (settings.interval || UT.DEFAULT_SETTINGS.interval) * 1000;
  const eff = Math.max(base, state.intervalMs || base);
  return now - state.lastOk > Math.max(15 * 60 * 1000, 3 * eff);
}

const STATIC_ICON = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' };

async function updateIcon() {
  const settings = await getSettings();
  const { state, history, samples } = await getStore();
  const now = Date.now();
  const hasData = state.usage && !(state.error && state.error.code === 'auth');
  const m = hasData ? UT.computeModel(state.usage, history, samples, now) : null;
  try {
    if (!m) {
      await chrome.action.setIcon({ path: STATIC_ICON });
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    const pct = m.si.pct;
    let text = '';
    if (settings.icon === 'time') text = m.si.resetsAt ? UT.hm(m.si.resetsAt - now) : '';
    else if (settings.icon === 'week') text = m.top ? String(m.top.pct) : '';
    else text = String(pct);
    // ibre rozette yazan yüzdeyi gösterir (süre kipinde rozet yüzde değil; o zaman oturum yüzdesi)
    const needle = settings.icon === 'week' && m.top ? m.top.pct : pct;
    if (isStale(state, settings, now)) await chrome.action.setIcon({ path: STATIC_ICON });
    else await chrome.action.setIcon({ imageData: { 16: drawKadran(16, needle, m.level), 32: drawKadran(32, needle, m.level) } });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color: BADGE[m.level] });
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
    const { t } = tFor(settings);
    await chrome.action.setTitle({ title: 'Kadran · ' + t.session + ' ' + t.pct(pct) });
  } catch (e) { /* simge güncellenemedi */ }
}

// ---------------------------------------------------------------- bildirimler
function notify(id, title, message) {
  try {
    chrome.notifications.create(id, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon-128.png'), title, message, priority: 0 });
  } catch (e) { /* bildirim gösterilemedi */ }
}
function canNotify(settings) { return settings.notify && !((settings.snoozeUntil || 0) > Date.now()); }

function showEvents(events, settings) {
  if (!canNotify(settings)) return;
  const { t, sx } = tFor(settings);
  for (const ev of events) {
    if (ev.type === 'threshold') {
      const name = ev.key === 'session' ? t.session : ev.wkey === 'all' ? t.weekly : t.wkModel(ev.name);
      notify('ut-th-' + ev.key + '-' + ev.th + '-' + ev.resetsAt, t.nThTitle(name, t.pct(ev.th)), t.nThBody(UT.clock(ev.resetsAt), sx(ev.resetsAt, 'loc')));
    } else if (ev.type === 'tempo') {
      notify('ut-tempo-' + ev.resetsAt, t.nTempoTitle, t.nTempoBody(UT.clock(ev.fillAt), sx(ev.fillAt, 'loc'), UT.fmtDur(ev.resetsAt - ev.fillAt, t)));
    }
  }
}

// ---------------------------------------------------------------- sonuç işleme (sıralı)
let chain = Promise.resolve();
function handleResult(result) {
  chain = chain.then(async () => {
    const settings = await getSettings();
    const store = await getStore();
    const out = UT.applyResult(store, result, Date.now(), (settings.interval || UT.DEFAULT_SETTINGS.interval) * 1000);
    await chrome.storage.local.set({ [K.state]: out.state, [K.history]: out.history, [K.samples]: out.samples });
    showEvents(out.events, settings);
    await ensureAlarms(false);
    await updateIcon();
  }).catch(() => {});
  return chain;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === 'ut-result') { handleResult(msg.result).then(() => sendResponse({ ok: true })); return true; }
  if (msg.type === 'ut-refresh-now') { requestRefresh('popup').then((ok) => sendResponse({ ok })); return true; }
  return false;
});

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === ALARM_REFRESH) { await requestRefresh('alarm'); await updateIcon(); }
  else if (a.name === ALARM_BADGE) await updateIcon();
  else if (a.name === ALARM_OPEN) {
    const settings = await getSettings();
    const o = await chrome.storage.local.get(K.notify);
    const n = o[K.notify];
    if (n && canNotify(settings)) {
      const { t } = tFor(settings);
      notify('ut-open-' + n.at, n.kind === 'weekly' ? t.nOpenWkTitle : t.nOpenTitle, n.kind === 'weekly' ? t.toastWk : t.toast);
    }
    await chrome.storage.local.set({ [K.notify]: null });
    await requestRefresh('reopen');
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes[K.settings]) {
    const a = changes[K.settings].oldValue || {}, b = changes[K.settings].newValue || {};
    if (a.interval !== b.interval) {
      // yeni temel aralık: geri çekilme sıfırlanır
      getStore().then(({ state }) => chrome.storage.local.set({ [K.state]: Object.assign(state, { intervalMs: null }) })).then(() => ensureAlarms(true));
    }
    if (a.icon !== b.icon || a.lang !== b.lang) updateIcon();
  }
  if (area === 'local' && changes[K.notify]) scheduleOpenAlarm();
});

chrome.runtime.onInstalled.addListener(async () => {
  const o = await chrome.storage.sync.get(K.settings);
  await chrome.storage.sync.set({ [K.settings]: Object.assign({}, UT.DEFAULT_SETTINGS, o[K.settings] || {}) });
  await ensureAlarms(true);
  await updateIcon();
  requestRefresh('install');
});
chrome.runtime.onStartup.addListener(async () => { await ensureAlarms(false); await updateIcon(); });
