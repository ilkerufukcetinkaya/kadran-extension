/*
 * Claude Usage Tracker — kısa tonlar (WebAudio ile üretilir; ses dosyası yok).
 * globalThis.UT_SOUND.warn()  → yumuşak tek ton (uyarıya ilk giriş)
 * globalThis.UT_SOUND.chime() → kısa iki notalı çan (limit açıldı)
 */
(function (root) {
  'use strict';
  let ctx = null;
  function ac() {
    const C = root.AudioContext || root.webkitAudioContext;
    if (!C) return null;
    if (!ctx) ctx = new C();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(freq, start, dur, peak, type) {
    const a = ac();
    if (!a) return;
    const t0 = a.currentTime + start;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  root.UT_SOUND = {
    warn() { try { tone(523.25, 0, 0.55, 0.06, 'sine'); } catch (e) { /* ses çalınamadı */ } },
    chime() { try { tone(783.99, 0, 0.5, 0.07, 'triangle'); tone(1046.5, 0.16, 0.7, 0.06, 'triangle'); } catch (e) { /* ses çalınamadı */ } }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
