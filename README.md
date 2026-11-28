# Claude Usage Tracker

claude.ai kullanım sınırlarını (5 saatlik oturum, haftalık "Tüm modeller" ve model bazlı haftalık sınırlar — ör. Fable) gösteren Manifest V3 Chrome eklentisi.

- **Sohbet ekranında şerit:** mesaj kutusunun üstüne yapışık raf (ya da üstte bant / ince çizgi). Geri sayım, oturum çubuğu (tempo tahmini + pencerenin geçen kısmı), her haftalık sınır için halka, uyarı çipi, "≈ N mesaj".
- **Araç çubuğu paneli:** Oturum, Hafta ve Ayarlar sekmeleri.
- **Simge ve rozet:** oturum yüzdesi kadar dolu halka; rozette oturum %, kalan süre ya da haftalık %.
- **Bildirimler:** %80 / %95 eşikleri (her sınır için, pencere başına bir kez), tempo uyarısı, "Açılınca haber ver".
- **Diller:** Türkçe ve İngilizce (Otomatik: tarayıcı dili `tr` ile başlıyorsa Türkçe, değilse İngilizce).

## Kurulum (geliştirici modu)

1. `chrome://extensions` → sağ üstte **Geliştirici modu**nu aç.
2. **Paketlenmemiş öğe yükle** → bu klasörü seç.
3. Yapboz simgesinden **Claude Usage Tracker**'ı sabitle, claude.ai'yi yenile.

## Gizlilik

- İstekler yalnız `https://claude.ai` adresine, açık claude.ai sekmesinin içinden (aynı köken, oturum çerezleriyle) gider. Analitik yok, uzak yazı tipi yok.
- Kullanım verisi ve geçmiş `chrome.storage.local`'da, ayarlar `chrome.storage.sync`'te.
- "Teşhis bilgisini kopyala" yalnız yanıtın anahtar ağacını, değer türlerini, HTTP durumunu ve saati kopyalar; değer, e-posta, uuid kopyalanmaz.

## Nasıl çalışır

| Dosya | Görev |
|---|---|
| `src/core.js` | Saf hesap: ayrıştırma, tempo, doluş, seviyeler, çip metni, geçmiş sıkıştırma, 429 geri çekilmesi, Türkçe saat ekleri. Tarayıcı API'si kullanmaz (`globalThis.UT`). |
| `src/i18n.js` | Sözlük (`globalThis.UT_I18N`). |
| `src/content.js` | claude.ai'de veri okuma (`/api/organizations`, `/api/organizations/{uuid}/usage`), gönderim/yanıt bitişi izleme, shadow DOM içinde şerit. |
| `src/shelf.css` | Şerit stilleri ve efektler (shadow DOM içinde; sayfaya sızmaz). |
| `src/sound.js` | WebAudio ile kısa tonlar (ses dosyası yok). |
| `src/background.js` | Alarmlar, açık claude.ai sekmesine "yenile" mesajı, sonucu kaydetme, simge/rozet, bildirimler. |
| `popup/` | Araç çubuğu paneli (380×600). |
| `fonts/` | Inter, JetBrains Mono, Space Grotesk (latin + latin-ext woff2, yerel). |

Yenileme: ayardaki aralıkta (30 sn / 1 dk / 5 dk) alarm; yanıt bitince 3 sn sonra (bitiş algılanamazsa gönderimden 20 sn sonra); sekme görünür olunca ve panel açılınca hemen. Tek uçuş kilidi, iki istek arası en az 10 sn; 429'da aralık iki katına (en çok 5 dk).

## Geliştirme

```sh
npm install            # geliştirme bağımlılıkları (yazı tipleri, sharp, playwright)
npm test               # birim testleri (node --test)
npm run visual         # görsel test: tests/out/*.png ve tests/out/karsilastir-*.png
npm run icons          # icons/icon16/32/48/128.png'yi yeniden üret
```

Görsel test Playwright Chromium kullanır; yoksa `npx playwright install chromium`.
Saat 2026-11-29 00:19 (+03:00) olarak sabitlenir, chrome API'si ve claude.ai yanıtları taklit edilir.

## Yeni dil nasıl eklenir

1. `src/i18n.js` içindeki `LANGS` nesnesine yeni bir anahtar ekle (ör. `de: { ... }`). En kolayı `en` nesnesini kopyalayıp çevirmek.
2. **Tüm anahtarlar** `tr`/`en` ile aynı olmalı; fonksiyon olanlar fonksiyon kalmalı (`npm test` bunu denetler).
3. `langName` dilin kendi adıdır (ör. `Deutsch`); Ayarlar'daki dil listesi ve "Otomatik" seçimi `LANGS`'tan kendiliğinden üretilir.
4. Saat ekleri: fonksiyonlara gelen `x` parametresi yalnız Türkçede dolu gelir (ör. `02:00'de`); ek kullanmayan dillerde yok say.
5. Yüzde biçimi `pct: (n) => ...` ile dile göre ayarlanır (tr `%64`, en `64%`).
6. `npm test` ve `npm run visual` ile taşma/kırpılma olmadığını doğrula.
