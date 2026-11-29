/*
 * Kadran — araç çubuğu paneli (380×600).
 * Görünüm prova/kaynak/panel.dc.html ile birebir; sayılar chrome.storage'daki gerçek veriden.
 */
(function () {
  'use strict';
  const VERSION = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) ? chrome.runtime.getManifest().version : '';
  const UT = globalThis.UT, I18N = globalThis.UT_I18N;
  const K = { state: 'ut_state', history: 'ut_history', samples: 'ut_samples', settings: 'ut_settings' };
  const CREDITS_URL = 'https://claude.ai/settings/usage';
  const app = document.getElementById('app');

  const S = { settings: Object.assign({}, UT.DEFAULT_SETTINGS), state: UT.defaultState(), history: [], samples: [], loaded: false };
  const ui = { tab: 'oturum', day: null, langsOpen: false, copied: 0 };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lang = () => I18N.resolve(S.settings.lang, navigator.language);
  const T = () => I18N.get(lang());

  // ---------------------------------------------------------------- DOM yaması
  function morph(parent, html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    patch(parent, tpl.content);
  }
  function patch(from, to) {
    const fc = Array.from(from.childNodes), tc = Array.from(to.childNodes);
    for (let i = 0; i < tc.length; i++) {
      const f = fc[i], t = tc[i];
      if (!f) { from.appendChild(t); continue; }
      if (f.nodeType !== t.nodeType || f.nodeName !== t.nodeName || (f.nodeType === 1 && f.getAttribute('data-k') !== t.getAttribute('data-k'))) { from.replaceChild(t, f); continue; }
      if (f.nodeType !== 1) { if (f.nodeValue !== t.nodeValue) f.nodeValue = t.nodeValue; continue; }
      for (const a of Array.from(t.attributes)) if (f.getAttribute(a.name) !== a.value) f.setAttribute(a.name, a.value);
      for (const a of Array.from(f.attributes)) if (!t.hasAttribute(a.name)) f.removeAttribute(a.name);
      patch(f, t);
    }
    for (let i = tc.length; i < fc.length; i++) from.removeChild(fc[i]);
  }

  const chipBtn = (sel) => 'border-radius: 10px; font-size: 12px; font-weight: 600; ' + (sel ? 'background: #0F1729; color: #FFFFFF; border: 1px solid #0F1729' : 'background: #FFFFFF; color: #2B3446; border: 1px solid #E1E6EF');
  const card = 'background: #FFFFFF; border: 1px solid #E1E6EF; border-radius: 14px; padding: 12px; display: flex; flex-direction: column';
  const fmtRatio = (r, lg) => { const s = (Math.round(r * 10) / 10).toFixed(1); return lg === 'tr' ? s.replace('.', ',') : s; };

  // ---------------------------------------------------------------- başlık + sekmeler
  function header(t, now) {
    const st = S.state;
    const ivSec = S.settings.interval || UT.DEFAULT_SETTINGS.interval;
    const fresh = st.lastOk && (now - st.lastOk) <= 2 * Math.max(ivSec * 1000, st.intervalMs || 0);
    let live;
    if (st.lastOk && !fresh) live = '<span style="width: 7px; height: 7px; border-radius: 99px; background: #9AA6BC"></span><span>' + esc(t.stale(Math.max(1, Math.round((now - st.lastOk) / 60000)))) + '</span>';
    else live = '<span class="' + (fresh ? 'pulse' : '') + '" style="width: 7px; height: 7px; border-radius: 99px; background: ' + (fresh ? '#1F9D55' : '#9AA6BC') + '"></span><span>' + esc(t.live(t.ivEvery[ivSec] || t.ivEvery[UT.DEFAULT_SETTINGS.interval])) + '</span>';
    const plan = st.org && st.org.plan;
    return '<div style="display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px">' +
      '<div style="display: flex; align-items: center; gap: 8px">' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="22" height="22" aria-hidden="true" style="display: block; flex-shrink: 0"><rect x="0" y="0" width="100" height="100" rx="22" fill="#13203A"></rect><path d="M20.04 61.43A30 30 0 0 1 24.84 46.66" fill="none" stroke="#FDE68A" stroke-width="10" stroke-linecap="butt"></path><path d="M26.69 44.12A30 30 0 0 1 39.25 34.99" fill="none" stroke="#FCD34D" stroke-width="10" stroke-linecap="butt"></path><path d="M42.24 34.02A30 30 0 0 1 57.76 34.02" fill="none" stroke="#FBBF24" stroke-width="10" stroke-linecap="butt"></path><path d="M60.75 34.99A30 30 0 0 1 73.31 44.12" fill="none" stroke="#FB923C" stroke-width="10" stroke-linecap="butt"></path><path d="M75.16 46.66A30 30 0 0 1 79.96 61.43" fill="none" stroke="#2C3A57" stroke-width="10" stroke-linecap="butt"></path><path d="M50 63L57.18 43.27" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"></path><circle cx="50" cy="63" r="6" fill="#FFFFFF"></circle><path d="M17 76H83" fill="none" stroke="#FCD34D" stroke-width="5" stroke-linecap="round"></path></svg>' +
      '<span class="g" style="font-size: 15px; font-weight: 700; letter-spacing: -0.02em">Kadran</span>' +
      (plan ? '<span style="height: 20px; padding: 0 7px; border-radius: 6px; background: #E8ECF4; color: #2B3446; font-size: 11px; font-weight: 700; display: flex; align-items: center">' + esc(plan) + '</span>' : '') +
      '</div><div style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #4A5468">' + live + '</div></div>' +
      '<div role="tablist" aria-label="' + esc(t.tabsAria) + '" style="display: flex; gap: 6px; padding: 0 16px 12px">' +
      ['oturum', 'hafta', 'ayar'].map((id, i) => '<button role="tab" data-act="tab" data-v="' + id + '" aria-selected="' + (ui.tab === id) + '" style="height: 32px; padding: 0 14px; border-radius: 99px; font-size: 12.5px; font-weight: 600; ' + (ui.tab === id ? 'background: #0F1729; color: #FFFFFF; border: 1px solid #0F1729' : 'background: #FFFFFF; color: #2B3446; border: 1px solid #E1E6EF') + '">' + esc(t.tabs[i]) + '</button>').join('') +
      '</div>';
  }

  // ---------------------------------------------------------------- durum kutuları
  function diagText() {
    const e = S.state.error;
    if (e && e.diag) return e.diag;
    return JSON.stringify({ tool: 'Kadran ' + VERSION, error: e ? e.code : null, http: e ? e.status || null : null, at: new Date().toISOString(), hasData: !!S.state.usage, lastOk: S.state.lastOk ? new Date(S.state.lastOk).toISOString() : null }, null, 1);
  }
  function copyBtn(t, dark) {
    return '<button data-act="copy" style="height: 30px; padding: 0 12px; border-radius: 8px; font-size: 11.5px; font-weight: 700; white-space: nowrap; ' + (dark ? 'background: #0F1729; color: #FFFFFF; border: 1px solid #0F1729' : 'background: #FFFFFF; color: #0F1729; border: 1px solid #C9D1DE') + '">' + esc(ui.copied > Date.now() ? t.copied : t.copyDiag) + '</button>';
  }
  function emptyState(t) {
    const e = S.state.error;
    let title = t.emptyTitle, body = '', btn = '<a href="https://claude.ai/" target="_blank" rel="noopener" style="height: 30px; padding: 0 12px; border-radius: 8px; background: #0F1729; color: #FFFFFF; font-size: 11.5px; font-weight: 700; text-decoration: none; display: flex; align-items: center; white-space: nowrap">' + esc(t.openClaude) + '</a>';
    if (e && e.code === 'auth') { title = t.errAuth; body = t.errAuthBody; }
    else if (e && e.code === 'format') { title = t.errFormat; }
    else if (e && e.code === 'network') { body = t.errNet; }
    return '<div style="' + card + '; gap: 10px; padding: 16px">' +
      '<div style="font-size: 13px; font-weight: 600; line-height: 1.4">' + esc(title) + '</div>' +
      (body ? '<div style="font-size: 11.5px; color: #4A5468; line-height: 1.45">' + esc(body) + '</div>' : '') +
      '<div style="display: flex; gap: 8px; flex-wrap: wrap">' + btn + copyBtn(t, false) + '</div></div>';
  }
  function errorBanner(t) {
    const e = S.state.error;
    if (!e) return '';
    const msg = e.code === 'format' ? t.errFormat : e.code === 'auth' ? t.errAuth : e.code === 'rate' ? t.errRate : t.errNet;
    return '<div role="status" style="display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px; background: #FFF6E5; border: 1px solid #F1D49A; flex-shrink: 0">' +
      '<span style="font-size: 11.5px; color: #6B4A10; flex-grow: 1; line-height: 1.35">' + esc(msg) + '</span>' +
      (e.code === 'format' || e.code === 'auth' ? copyBtn(t, true) : '') + '</div>';
  }

  // ---------------------------------------------------------------- Oturum sekmesi
  function tabOturum(t, lg, now) {
    if (!S.state.usage) return '<div class="scroll" style="display: flex; flex-direction: column; gap: 12px; padding: 0 16px 16px; flex-grow: 1; min-height: 0; overflow-y: auto">' + emptyState(t) + '</div>';
    const m = UT.computeModel(S.state.usage, S.history, S.samples, now);
    const si = m.si, sx = UT.sfxFor(lg);
    let h = '<div class="scroll" style="display: flex; flex-direction: column; gap: 12px; padding: 0 16px 16px; flex-grow: 1; min-height: 0; overflow-y: auto">';
    h += errorBanner(t);

    // koyu kart
    h += '<div style="background: #0F1729; color: #FFFFFF; border-radius: 18px; padding: 16px; display: flex; flex-direction: column; gap: 14px; flex-shrink: 0">' +
      '<div style="display: flex; justify-content: space-between; align-items: flex-start">' +
      '<div style="display: flex; flex-direction: column; gap: 4px"><div style="font-size: 11.5px; color: #AEB8CC">' + esc(si.resetsAt ? t.untilReset : t.notStartedTitle) + '</div>' +
      '<div class="g" style="font-size: 40px; font-weight: 700; line-height: 1; letter-spacing: -0.02em">' + (si.resetsAt ? UT.hms(si.resetsAt - now, true) : '--:--:--') + '</div></div>' +
      '<div style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px"><div style="font-size: 11.5px; color: #AEB8CC">' + esc(t.used) + '</div>' +
      '<div class="g" style="font-size: 26px; font-weight: 700; line-height: 1; color: #FFB48F">' + esc(t.pct(si.pct)) + '</div></div></div>';
    const sl = UT.sessionSlots(S.history, si, now);
    if (sl) {
      h += '<div style="display: flex; flex-direction: column; gap: 6px"><div style="display: flex; align-items: flex-end; gap: 3px; height: 64px; position: relative">';
      for (const s of sl.slots) {
        const past = s.kind === 'past' || s.kind === 'recent';
        const hh = past ? s.h : s.kind === 'proj' ? 70 : 12;
        const bg = past ? (s.kind === 'recent' ? '#FF8A5C' : '#5B7FD1') : s.kind === 'proj' ? 'transparent' : '#26314A';
        h += '<div style="flex: 1 1 0; min-width: 0; box-sizing: border-box; border-radius: 3px; height: ' + Math.max(8, hh).toFixed(1) + '%; background: ' + bg + '; border: ' + (s.kind === 'proj' ? '1.5px dashed #FF8A5C' : '0') + '"></div>';
      }
      const nf = sl.nowFrac * 100;
      h += '<div style="position: absolute; left: ' + nf.toFixed(1) + '%; top: -6px; bottom: -4px; width: 2px; background: #FFFFFF; border-radius: 2px"></div>';
      if (sl.fillFrac != null) {
        const ff = sl.fillFrac * 100;
        h += '<div style="position: absolute; left: ' + ff.toFixed(1) + '%; top: -6px; bottom: -4px; border-left: 2px dashed #FF8A5C"></div>' +
          '<div style="position: absolute; right: ' + (100 - ff).toFixed(1) + '%; top: -10px; margin-right: 5px; font-size: 10px; font-weight: 600; color: #FFB48F; white-space: nowrap">' + esc(t.fillShort(UT.clock(si.fillAt))) + '</div>';
      }
      h += '</div><div style="position: relative; height: 14px; font-size: 10.5px; color: #AEB8CC">' +
        '<span style="position: absolute; left: 0">' + UT.clock(si.start) + '</span>' +
        (nf > 13 && nf < 87 ? '<span style="position: absolute; left: ' + nf.toFixed(1) + '%; transform: translateX(-50%); color: #FFFFFF">' + UT.clock(now) + '</span>' : '') +
        '<span style="position: absolute; right: 0">' + UT.clock(si.resetsAt) + '</span></div></div>';
    }
    h += '</div>';

    // tempo + kalan pay
    let ratioTxt = esc(t.paceNone), ratioCol = '#4A5468';
    if (si.tempo > 0 && si.avgTempo > 0) {
      const r = si.tempo / si.avgTempo;
      if (r >= 1.05) { ratioTxt = esc(t.paceRatio(fmtRatio(r, lg))); ratioCol = '#B4401A'; }
      else if (r < 0.95) ratioTxt = esc(t.paceBelow);
      else ratioTxt = esc(t.paceRatio(fmtRatio(r, lg)));
    }
    h += '<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; flex-shrink: 0">' +
      '<div style="' + card + '; gap: 4px"><div style="font-size: 11px; color: #4A5468">' + esc(t.pace1h) + '</div>' +
      '<div class="g" style="font-size: 20px; font-weight: 700">' + esc(t.pct(Math.round(si.tempo))) + '<span style="font-size: 12px; color: #4A5468; font-weight: 500">' + esc(t.perHour) + '</span></div>' +
      '<div style="font-size: 11px; color: ' + ratioCol + '; font-weight: 600">' + ratioTxt + '</div></div>' +
      '<div style="' + card + '; gap: 4px"><div style="font-size: 11px; color: #4A5468">' + esc(t.remaining) + '</div>' +
      '<div class="g" style="font-size: 20px; font-weight: 700">' + esc(t.pct(Math.max(0, 100 - si.pct))) + '</div>' +
      '<div style="font-size: 11px; color: #4A5468">' + esc(si.fillAt ? t.atPace(UT.fmtDur(si.fillAt - now, t)) : t.noFill) + '</div></div></div>';

    // uyarı kartı
    let w;
    if (si.pct >= 100) w = { bg: '#FDECEA', bd: '#F3B8B0', ic: '#C5221F', tc: '#A51D1A', bc: '#7A2A20', title: t.fullTitle(UT.clock(si.resetsAt), sx(si.resetsAt, 'loc')), body: t.fullBody };
    else if (si.notStarted) w = { bg: '#EAF6EE', bd: '#BFE3CB', ic: '#1E7A43', tc: '#14532D', bc: '#2E5A3F', title: t.notStartedTitle, body: t.notStartedBody };
    else if (si.warn) w = { bg: '#FFF4EE', bd: '#F6CDB8', ic: '#B4401A', tc: '#7A2A10', bc: '#6B3A26', title: t.warnTitle(UT.fmtDur(si.resetsAt - si.fillAt, t)), body: t.warnBody(UT.clock(si.resetsAt), sx(si.resetsAt, 'dat')) };
    else w = { bg: '#EAF6EE', bd: '#BFE3CB', ic: '#1E7A43', tc: '#14532D', bc: '#2E5A3F', title: t.okTitle, body: t.okBody(UT.clock(si.resetsAt), sx(si.resetsAt, 'loc')) };
    h += '<div style="background: ' + w.bg + '; border: 1px solid ' + w.bd + '; border-radius: 14px; padding: 12px; display: flex; gap: 10px; align-items: flex-start; flex-shrink: 0">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="' + w.ic + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink: 0; margin-top: 1px"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>' +
      '<div style="display: flex; flex-direction: column; gap: 2px"><div style="font-size: 12.5px; font-weight: 600; color: ' + w.tc + '">' + esc(w.title) + '</div>' +
      '<div style="font-size: 11.5px; color: ' + w.bc + '; line-height: 1.4">' + esc(w.body) + '</div></div></div>';

    // haftalık satırlar
    if (m.weekly.length) {
      h += '<div style="display: flex; flex-direction: column; gap: 8px; margin-top: auto; flex-shrink: 0">';
      for (const wk of m.weekly) {
        const fill = wk.pct >= 95 ? '#C5221F' : wk.pct >= 80 ? '#E0703F' : '#1F55D6';
        const pc = wk.pct >= 95 ? '#A51D1A' : wk.pct >= 80 ? '#9A3F1F' : '#0F1729';
        h += '<div style="display: grid; grid-template-columns: 104px minmax(0, 1fr) 34px; gap: 10px; align-items: center; font-size: 11.5px">' +
          '<span style="color: #4A5468; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">' + esc(wk.key === 'all' ? t.wkAll : t.wkModel(wk.name)) + '</span>' +
          '<span style="position: relative; height: 6px; border-radius: 99px; background: #E1E6EF"><span style="display: block; height: 100%; width: ' + Math.min(100, wk.pct) + '%; background: ' + fill + '; border-radius: 99px"></span>' +
          (wk.resetsAt ? '<span title="' + esc(t.wkElapsedTitle) + '" style="position: absolute; left: ' + (wk.elapsed * 100).toFixed(1) + '%; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; background: #0F1729; border-radius: 2px"></span>' : '') + '</span>' +
          '<span class="g" style="font-weight: 700; text-align: right; color: ' + pc + '">' + esc(t.pct(wk.pct)) + '</span></div>';
      }
      h += '</div>';
      const first = m.weekly.find((x) => x.resetsAt);
      if (first) {
        const same = m.weekly.every((x) => x.resetsAt === first.resetsAt);
        const ep = Math.round(first.elapsed * 100);
        h += '<div style="display: flex; align-items: center; gap: 6px; font-size: 10.5px; color: #4A5468; margin-top: -2px; flex-shrink: 0"><span style="width: 2px; height: 10px; background: #0F1729; border-radius: 2px; flex-shrink: 0"></span>' +
          esc(t.wkLine(t.pct(ep), UT.trNumSuffix(ep, 'poss'), UT.clock(first.resetsAt), sx(first.resetsAt, 'loc'), same ? m.weekly.length : 1)) + '</div>';
      }
      if (m.weekly.some((x) => x.pct >= 80)) {
        h += '<div style="display: flex; align-items: center; gap: 10px; padding: 9px 10px 9px 12px; border-radius: 12px; background: #FFF6E5; border: 1px solid #F1D49A; flex-shrink: 0">' +
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B7791F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink: 0"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>' +
          '<span style="font-size: 11.5px; color: #6B4A10; flex-grow: 1; line-height: 1.35">' + esc(t.wkNear) + '</span>' +
          '<a href="' + CREDITS_URL + '" target="_blank" rel="noopener" style="height: 28px; padding: 0 10px; border-radius: 8px; background: #0F1729; color: #FFFFFF; font-size: 11.5px; font-weight: 700; text-decoration: none; display: flex; align-items: center; white-space: nowrap">' + esc(t.wkCredits) + '</a></div>';
      }
    }
    return h + '</div>';
  }

  // ---------------------------------------------------------------- Hafta sekmesi
  function tabHafta(t, lg, now) {
    let h = '<div class="scroll" style="display: flex; flex-direction: column; gap: 12px; padding: 0 16px 16px; flex-grow: 1; min-height: 0; overflow-y: auto">';
    const usage = S.state.usage;
    const wAll = usage && ((usage.weekly || []).find((w) => w.key === 'all') || (usage.weekly || [])[0]);
    if (!wAll) return h + emptyState(t) + '</div>';
    const sx = UT.sfxFor(lg);
    const wi = UT.weeklyInfo(wAll, now);
    const wd = UT.weekDays(S.history, wAll, now);
    const pc = wAll.pct >= 95 ? '#C5221F' : wAll.pct >= 80 ? '#B4401A' : '#0F1729';
    const rel = wAll.resetsAt ? UT.relDay(wAll.resetsAt, now) : null;
    const rc = wAll.resetsAt ? UT.clock(wAll.resetsAt) : '';
    const relLabel = !rel ? '' : rel === 'tonight' ? t.tonight(rc) : rel === 'today' ? t.today(rc) : rel === 'tomorrow' ? t.tomorrow(rc) : t.onDay(t.daysLong[new Date(wAll.resetsAt).getDay()], rc);
    h += '<div style="background: #FFFFFF; border: 1px solid #E1E6EF; border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 12px; flex-shrink: 0">' +
      '<div style="display: flex; justify-content: space-between; align-items: flex-end">' +
      '<div style="display: flex; flex-direction: column; gap: 2px"><div style="font-size: 11.5px; color: #4A5468">' + esc(t.weekUsed) + '</div>' +
      '<div class="g" style="font-size: 30px; font-weight: 700; line-height: 1; color: ' + pc + '">' + esc(t.pct(wAll.pct)) + '</div></div>' +
      '<div style="font-size: 11.5px; color: #4A5468; text-align: right">' + esc(t.renew) + '<br><span style="color: #0F1729; font-weight: 600">' + esc(relLabel) + '</span></div></div>';

    const days = wd ? wd.days : [];
    const todayIdx = Math.max(0, days.findIndex((d) => d.status === 'today'));
    const sel = ui.day == null ? todayIdx : ui.day;
    const maxV = Math.max(0, ...days.map((d) => d.status === 'future' ? (wd.ended ? 0 : d.proj || 0) : d.used));
    const scale = Math.max(20, maxV / 0.9);
    h += '<div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; align-items: end; height: 120px; position: relative">';
    days.forEach((d, i) => {
      const fut = d.status === 'future';
      const dt = new Date(d.ds);
      const aria = fut ? t.dayFutureTitle(t.daysLong[dt.getDay()], dt.getDate(), t.months[dt.getMonth()]) : t.dayTitle(t.daysLong[dt.getDay()], dt.getDate(), t.months[dt.getMonth()], t.pct(d.used), d.status === 'today');
      if (fut && !wd.ended) {
        const ph = Math.max(6, Math.min(100, (d.proj || 0) / scale * 100));
        h += '<button data-act="day" data-v="' + i + '" aria-pressed="' + (sel === i) + '" aria-label="' + esc(aria) + '" style="height: 100%; padding: 0; border-radius: 8px; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; background: transparent; border: 1.5px dashed ' + (sel === i ? '#0F1729' : '#9AA6BC') + '">' +
          '<span style="display: block; width: 100%; height: ' + ph.toFixed(1) + '%; background: repeating-linear-gradient(135deg, rgba(31,85,214,.22) 0 4px, transparent 4px 8px)"></span></button>';
      } else {
        h += '<button data-act="day" data-v="' + i + '" aria-pressed="' + (sel === i) + '" aria-label="' + esc(aria) + '" style="height: 100%; padding: 0; border-radius: 8px; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; background: #EEF2F8; border: ' + (sel === i ? '2px solid #0F1729' : '2px solid transparent') + '">' +
          '<span style="display: block; width: 100%; height: ' + Math.min(100, d.used / scale * 100).toFixed(1) + '%; background: #1F55D6"></span></button>';
      }
    });
    if (wd && !wd.anyData) h += '<div style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 18px; font-size: 11.5px; line-height: 1.45; color: #4A5468; pointer-events: none"><span style="background: rgba(255,255,255,.92); padding: 8px 10px; border-radius: 10px">' + esc(t.collecting) + '</span></div>';
    h += '</div><div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-top: -6px">';
    days.forEach((d, i) => { h += '<div style="text-align: center; font-size: 10.5px; font-weight: ' + (sel === i ? '700; color: #0F1729' : '500; color: #4A5468') + '">' + esc(t.days[new Date(d.ds).getDay()]) + '</div>'; });
    h += '</div><div style="display: flex; gap: 14px; font-size: 11px; color: #4A5468; align-items: center">' +
      '<span style="display: flex; align-items: center; gap: 6px; min-width: 0"><span style="width: 9px; height: 9px; border-radius: 3px; background: #1F55D6; flex-shrink: 0"></span>' + esc(t.legend) + '</span><span style="flex-grow: 1"></span>' +
      (usage.weekly || []).filter((w) => w.key !== wAll.key).map((w) => '<span style="font-weight: 600; white-space: nowrap; color: ' + (w.pct >= 95 ? '#A51D1A' : w.pct >= 80 ? '#9A3F1F' : '#2B3446') + '">' + esc(w.name) + ' ' + esc(t.pct(w.pct)) + '</span>').join('') +
      '</div></div>';

    // seçili gün
    const d = days[sel];
    if (d) {
      const dt = new Date(d.ds);
      const dn = t.daysLong[dt.getDay()], dd = dt.getDate(), mon = t.months[dt.getMonth()];
      let title, text;
      if (d.status === 'future') {
        title = t.dayFutureTitle(dn, dd, mon);
        text = wd.ended ? t.dayNoData : t.dayFuture(t.pct(Math.round(d.proj || 0)));
      } else if (d.status === 'today') {
        title = t.dayTitle(dn, dd, mon, t.pct(d.used), true);
        const relW = rel === 'tonight' ? t.relTonight : rel === 'today' ? t.relToday : rel === 'tomorrow' ? t.relTomorrow : t.relOn(t.daysLong[new Date(wAll.resetsAt).getDay()]);
        text = wi.fillAt && wi.fillAt < wAll.resetsAt
          ? t.dayTodayFill(relW, rc, sx(wAll.resetsAt, 'loc'), UT.clock(wi.fillAt), sx(wi.fillAt, 'loc'))
          : t.dayTodayOk(relW, rc, sx(wAll.resetsAt, 'loc'), t.pct(Math.max(0, 100 - wAll.pct)));
        const mdl = (usage.weekly || []).filter((w) => w.key !== wAll.key && w.pct >= 80).sort((a, b) => b.pct - a.pct)[0];
        text += mdl ? t.dayModelNear(mdl.name, t.pct(mdl.pct), UT.trNumSuffix(mdl.pct, 'loc'), UT.clock(mdl.resetsAt)) : t.dot;
      } else {
        title = t.dayTitle(dn, dd, mon, t.pct(d.used), false);
        text = d.has ? t.dayPast(t.pct(d.used), t.pct(d.peak == null ? 0 : Math.round(d.peak))) : t.dayNoData;
      }
      h += '<div style="' + card + '; gap: 4px; flex-shrink: 0"><div style="font-size: 12.5px; font-weight: 600">' + esc(title) + '</div><div style="font-size: 11.5px; color: #4A5468; line-height: 1.45">' + esc(text) + '</div></div>';
    }
    return h + '</div>';
  }

  // ---------------------------------------------------------------- Ayarlar sekmesi
  function toggle(on, act, label) {
    return '<button data-act="' + act + '" role="switch" aria-checked="' + !!on + '" aria-label="' + esc(label) + '" style="flex-shrink: 0; width: 44px; height: 26px; border-radius: 99px; border: 0; padding: 3px; display: flex; ' + (on ? 'background: #1F55D6; justify-content: flex-end' : 'background: #C9D1DE; justify-content: flex-start') + '"><span style="display: block; width: 20px; height: 20px; border-radius: 99px; background: #FFFFFF"></span></button>';
  }
  function tabAyar(t, lg, now) {
    const st = S.settings;
    const sx = UT.sfxFor(lg);
    let h = '<div class="scroll" data-k="ayar" style="display: flex; flex-direction: column; gap: 12px; padding: 0 16px 16px; flex-grow: 1; min-height: 0; overflow-y: auto">';
    // dil
    const LN = [['auto', t.auto]].concat(I18N.list.map((l) => [l.code, l.name]));
    const cur = LN.find((x) => x[0] === (st.lang || 'auto')) || LN[0];
    h += '<div style="' + card + '; gap: 8px; flex-shrink: 0"><div style="font-size: 12.5px; font-weight: 600">' + esc(t.lang) + '</div>' +
      '<button data-act="langs" aria-expanded="' + ui.langsOpen + '" style="height: 38px; border-radius: 10px; border: 1px solid #C9D1DE; background: #FFFFFF; color: #0F1729; font-size: 13px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; padding: 0 12px">' +
      '<span>' + esc(cur[1]) + '</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg></button>';
    if (ui.langsOpen) {
      h += '<div role="listbox" aria-label="' + esc(t.lang) + '" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; max-height: 200px; overflow-y: auto; padding: 2px">' +
        LN.map(([id, label]) => '<button role="option" data-act="lang" data-v="' + id + '" aria-selected="' + (cur[0] === id) + '" style="' + chipBtn(cur[0] === id) + '; height: 32px; font-size: 12px; text-align: start; padding: 0 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">' + esc(label) + '</button>').join('') + '</div>';
    }
    h += '</div>';
    // efektler
    const SP = UT.SPEEDS[st.speed] || 2.2;
    h += '<div style="' + card + '; gap: 10px; flex-shrink: 0"><div style="font-size: 12.5px; font-weight: 600">' + esc(t.fxTitle) + '</div>' +
      '<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px">' +
      ['nabiz', 'isik', 'kalp', 'sakin'].map((id, i) => '<button data-act="set" data-k2="fx" data-v="' + id + '" aria-pressed="' + (st.fx === id) + '" aria-label="' + esc(t.fx[i]) + '" style="' + chipBtn(st.fx === id) + '; height: 52px; padding: 0 4px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; font-size: 11px; min-width: 0">' +
        '<span class="d-' + id + '" style="display: block; width: 26px; height: 8px; border-radius: 99px; background: #E0703F; animation-duration: ' + SP + 's; flex-shrink: 0"></span><span style="max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">' + esc(t.fx[i]) + '</span></button>').join('') + '</div>' +
      '<div style="font-size: 12.5px; font-weight: 600">' + esc(t.partyTitle) + '</div>' +
      '<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px">' +
      ['konfeti', 'dalga', 'halka', 'kapali'].map((id, i) => '<button data-act="set" data-k2="party" data-v="' + id + '" aria-pressed="' + (st.party === id) + '" style="' + chipBtn(st.party === id) + '; height: 34px; font-size: 11.5px; padding: 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">' + esc(t.party[i]) + '</button>').join('') + '</div>' +
      '<div style="font-size: 12.5px; font-weight: 600">' + esc(t.speed) + '</div>' +
      '<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px">' +
      ['yavas', 'normal', 'hizli'].map((id, i) => '<button data-act="set" data-k2="speed" data-v="' + id + '" aria-pressed="' + (st.speed === id) + '" style="' + chipBtn(st.speed === id) + '; height: 32px">' + esc(t.spd[i]) + '</button>').join('') + '</div>' +
      '<div style="display: flex; align-items: center; gap: 12px"><div style="font-size: 12.5px; font-weight: 500; flex-grow: 1">' + esc(t.ramp) + '</div>' + toggle(st.ramp, 'ramp', t.ramp) + '</div>' +
      '<div style="font-size: 11px; color: #4A5468; line-height: 1.4">' + esc(t.motion) + '</div></div>';
    // yenileme
    h += '<div style="' + card + '; gap: 8px; flex-shrink: 0"><div style="font-size: 12.5px; font-weight: 600">' + esc(t.refresh) + '</div>' +
      '<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px">' +
      [30, 60, 300].map((v) => '<button data-act="iv" data-v="' + v + '" aria-pressed="' + (st.interval === v) + '" style="height: 34px; border-radius: 10px; font-size: 12.5px; font-weight: 600; ' + (st.interval === v ? 'background: #0F1729; color: #FFFFFF; border: 1px solid #0F1729' : 'background: #FFFFFF; color: #2B3446; border: 1px solid #E1E6EF') + '">' + esc(t.ivLabels[v]) + '</button>').join('') + '</div>' +
      '<div style="font-size: 11px; color: #4A5468; line-height: 1.4">' + esc(t.refreshNote) + '</div></div>';
    // simge
    const m = S.state.usage ? UT.computeModel(S.state.usage, S.history, S.samples, now) : null;
    const vals = {
      pct: m ? String(m.si.pct) : '64',
      time: m && m.si.resetsAt ? UT.hm(m.si.resetsAt - now) : '1:52',
      week: m && m.top ? String(m.top.pct) : '38',
      off: '—'
    };
    h += '<div style="' + card + '; gap: 8px; flex-shrink: 0"><div style="font-size: 12.5px; font-weight: 600">' + esc(t.icon) + '</div><div style="display: flex; gap: 8px">' +
      [['pct', '#B4401A'], ['time', '#1F55D6'], ['week', '#2B3446'], ['off', '#8A93A6']].map(([id, c], i) => '<button data-act="set" data-k2="icon" data-v="' + id + '" aria-pressed="' + (st.icon === id) + '" aria-label="' + esc(t.ic[i]) + '" style="flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 4px; border-radius: 12px; background: #FFFFFF; border: ' + (st.icon === id ? '2px solid #0F1729' : '2px solid #E1E6EF') + '">' +
        '<span style="min-width: 30px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 6px; background: ' + c + '; color: #FFFFFF; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center">' + esc(vals[id]) + '</span>' +
        '<span style="font-size: 11px; color: #4A5468; white-space: nowrap">' + esc(t.ic[i]) + '</span></button>').join('') + '</div><div style="font-size: 11px; color: #4A5468">' + esc(t.icOffNote) + '</div></div>';
    // anahtarlar
    const tg = [['notify', t.notif], ['inpage', t.shelf], ['sound', t.sound]];
    h += '<div style="background: #FFFFFF; border: 1px solid #E1E6EF; border-radius: 14px; padding: 4px 12px; flex-shrink: 0">' +
      tg.map(([k, label], i) => '<div style="display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: ' + (i < 2 ? '1px solid #EEF2F8' : '0') + '"><div style="font-size: 12.5px; font-weight: 500; flex-grow: 1">' + esc(label) + '</div>' + toggle(st[k], 'tg-' + k, label) + '</div>').join('') + '</div>';
    // susturma
    const sn = (st.snoozeUntil || 0) > now;
    h += '<button data-act="snooze" aria-pressed="' + sn + '" style="height: 40px; border-radius: 12px; font-size: 12.5px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px; flex-shrink: 0; padding: 0 12px; ' + (sn ? 'background: #0F1729; color: #FFFFFF; border: 1px solid #0F1729' : 'background: #FFFFFF; color: #0F1729; border: 1px solid #E1E6EF') + '">' +
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink: 0"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"></path></svg>' +
      '<span>' + esc(sn ? t.snoozed(UT.clock(st.snoozeUntil), sx(st.snoozeUntil, 'dat')) : t.snooze) + '</span></button>';
    h += '<div style="font-size: 11px; color: #4A5468; line-height: 1.45; flex-shrink: 0">' + esc(t.privacy) + '</div>';
    h += '<div style="font-size: 10.5px; color: #8A93A6; line-height: 1.45; flex-shrink: 0; display: flex; flex-direction: column; gap: 2px"><span>' + esc(t.indep) + '</span>' + (VERSION ? '<span>' + esc(t.version(VERSION)) + '</span>' : '') + '</div>';
    return h + '</div>';
  }

  // ---------------------------------------------------------------- çizim + olaylar
  function render() {
    const now = Date.now(), lg = lang(), t = T();
    document.documentElement.lang = lg;
    let body;
    if (ui.tab === 'hafta') body = tabHafta(t, lg, now);
    else if (ui.tab === 'ayar') body = tabAyar(t, lg, now);
    else body = tabOturum(t, lg, now);
    morph(app, header(t, now) + body);
  }

  function saveSettings(patch) {
    Object.assign(S.settings, patch);
    chrome.storage.sync.set({ [K.settings]: S.settings });
    render();
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    if (act === 'tab') { ui.tab = v; ui.langsOpen = false; if (v !== 'hafta') ui.day = null; }
    else if (act === 'day') ui.day = Number(v);
    else if (act === 'langs') ui.langsOpen = !ui.langsOpen;
    else if (act === 'lang') { ui.langsOpen = false; saveSettings({ lang: v }); return; }
    else if (act === 'set') { saveSettings({ [el.getAttribute('data-k2')]: v }); return; }
    else if (act === 'iv') { saveSettings({ interval: Number(v) }); return; }
    else if (act === 'ramp') { saveSettings({ ramp: !S.settings.ramp }); return; }
    else if (act.startsWith('tg-')) { const k = act.slice(3); saveSettings({ [k]: !S.settings[k] }); return; }
    else if (act === 'snooze') { saveSettings({ snoozeUntil: (S.settings.snoozeUntil || 0) > Date.now() ? 0 : Date.now() + 3600 * 1000 }); return; }
    else if (act === 'copy') {
      const txt = diagText();
      const done = () => { ui.copied = Date.now() + 2000; render(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, done); else done();
      return;
    }
    render();
  });

  function applyStore(o) {
    if (o[K.settings] !== undefined) S.settings = Object.assign({}, UT.DEFAULT_SETTINGS, o[K.settings] || {});
    if (o[K.state] !== undefined) S.state = Object.assign(UT.defaultState(), o[K.state] || {});
    if (o[K.history] !== undefined) S.history = o[K.history] || [];
    if (o[K.samples] !== undefined) S.samples = o[K.samples] || [];
  }

  chrome.storage.onChanged.addListener((changes) => {
    const o = {};
    for (const k of Object.keys(changes)) if (Object.values(K).includes(k)) o[k] = changes[k].newValue;
    if (Object.keys(o).length) { applyStore(o); render(); }
  });

  async function init() {
    const [sy, lo] = await Promise.all([chrome.storage.sync.get(K.settings), chrome.storage.local.get([K.state, K.history, K.samples])]);
    applyStore(Object.assign({}, lo, { [K.settings]: sy[K.settings] || {} }));
    S.loaded = true;
    render();
    setInterval(render, 1000);
    try { chrome.runtime.sendMessage({ type: 'ut-refresh-now' }).catch(() => {}); } catch (e) { /* yok say */ }
  }
  window.__utPopup = { S, ui, render };
  init();
})();
