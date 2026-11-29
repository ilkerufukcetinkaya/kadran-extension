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
const RING = { calm: '#E0703F', warn: '#E0703F', crit: '#C5221F', full: '#8A877F' };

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
function drawRing(size, pct, color) {
  const c = new OffscreenCanvas(size, size);
  const g = c.getContext('2d');
  const lw = size * 0.16, r = size / 2 - lw / 2 - size * 0.03;
  g.lineWidth = lw;
  g.strokeStyle = '#DADCE0';
  g.beginPath(); g.arc(size / 2, size / 2, r, 0, Math.PI * 2); g.stroke();
  if (pct != null && pct > 0) {
    g.strokeStyle = color;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(size / 2, size / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(pct, 100) / 100);
    g.stroke();
  }
  return g.getImageData(0, 0, size, size);
}

async function updateIcon() {
  const settings = await getSettings();
  const { state, history, samples } = await getStore();
  const now = Date.now();
  const hasData = state.usage && !(state.error && state.error.code === 'auth');
  const m = hasData ? UT.computeModel(state.usage, history, samples, now) : null;
  try {
    if (!m) {
      await chrome.action.setIcon({ imageData: { 16: drawRing(16, null), 32: drawRing(32, null) } });
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    const pct = m.si.pct;
    await chrome.action.setIcon({ imageData: { 16: drawRing(16, pct, RING[m.level]), 32: drawRing(32, pct, RING[m.level]) } });
    let text = '';
    if (settings.icon === 'time') text = m.si.resetsAt ? UT.hm(m.si.resetsAt - now) : '';
    else if (settings.icon === 'week') text = m.top ? String(m.top.pct) : '';
    else text = String(pct);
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
