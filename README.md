# Kadran — AI usage limit meter for claude.ai

Kadran is a Chrome extension (Manifest V3) that keeps your claude.ai session and weekly usage limits visible while you chat.

> Unofficial. Not affiliated with or endorsed by Anthropic. Claude is a trademark of Anthropic.

## Features

- **Always-visible shelf** attached to the message box, with alternative placements: a thin band at the top of the chat or just a thin line.
- **Toolbar panel** with Session, Week and Settings tabs: session and weekly limits, a countdown to the reset, and a weekly pace line showing the elapsed part of the week and the forecast at your current pace.
- **Separate weekly model limits** shown alongside the all-models weekly limit.
- **Live gauge icon** whose needle follows your usage percentage.
- **Selectable effects** near the limit (Pulse, Sweep, Heartbeat, Calm) and when it reopens (Confetti, Wave, Ripple), with adjustable speed (Slow / Normal / Fast). Effects switch to Calm automatically if your system has "reduce motion" on.
- **Mute alerts for 1 hour.**
- **Turkish and English**, picked automatically from the browser language or set manually.

## Privacy

Usage data is read inside your browser from your own claude.ai session. It is stored locally in `chrome.storage` and is never sent to any server. There is no analytics and no remote font loading.

Privacy policy: https://ilkerufukcetinkaya.github.io/kadran/privacy.html

## Install

**From the Chrome Web Store:** search for "Kadran" on the Chrome Web Store.

**From source:**

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the repository root (the folder that contains `manifest.json`). No build step is needed.
4. Pin Kadran from the puzzle icon and reload claude.ai.

## How it works

| File | Role |
|---|---|
| `src/core.js` | Pure logic: parsing, pace, fill forecast, levels, chip text, history compaction, 429 backoff, Turkish time suffixes. No browser APIs (`globalThis.UT`). |
| `src/i18n.js` | Translations (`globalThis.UT_I18N`). |
| `src/content.js` | Reads data on claude.ai (`/api/organizations`, `/api/organizations/{uuid}/usage`), watches for sent messages and finished replies, renders the shelf in a shadow DOM. |
| `src/shelf.css` | Shelf styles and effects (inside the shadow DOM; nothing leaks into the page). |
| `src/sound.js` | Short tones with WebAudio (no audio files). |
| `src/background.js` | Alarms, refresh messages to the open claude.ai tab, storage, icon/badge, notifications. |
| `popup/` | Toolbar panel (380×600). |
| `fonts/` | Inter, JetBrains Mono, Space Grotesk (latin + latin-ext woff2, bundled locally). |

Refreshing: on the interval set in Settings (30 s / 1 min / 5 min); 3 s after a reply finishes (or 20 s after sending if the end can't be detected); immediately when the tab becomes visible or the panel opens. Single-flight lock, at least 10 s between requests; on HTTP 429 the interval doubles (up to 5 min).

## Development

```sh
npm install        # dev dependencies (fonts, sharp, playwright)
npm test           # unit tests (node --test tests/)
npm run visual     # visual tests with Playwright; screenshots go to tests/out/
npm run icons      # regenerate icons/icon16/32/48/128.png
npm run zip        # regenerate icons, then build the Chrome Web Store package dist/kadran-<version>.zip
```

Visual tests use Playwright Chromium; install it with `npx playwright install chromium` if needed. The clock is frozen at 2026-11-29 00:19 (+03:00), and the chrome API and claude.ai responses are mocked.

## Contributing

Issues and pull requests are welcome. Translations are especially appreciated.

All translations live in [`src/i18n.js`](src/i18n.js), in the `LANGS` object. To add a language:

1. Add a new key to `LANGS` (e.g. `de: { ... }`). The easiest way is to copy the `en` object and translate it.
2. **Every key** must match `tr`/`en`, and keys that are functions must stay functions (`npm test` checks this).
3. `langName` is the language's own name (e.g. `Deutsch`). The language list and the "Automatic" option in Settings are generated from `LANGS`.
4. Time suffixes: the `x` parameter passed to functions is only filled in for Turkish (e.g. `02:00'de`); ignore it in languages without suffixes.
5. Percent format is set per language with `pct: (n) => ...` (tr `%64`, en `64%`).
6. Run `npm test` and `npm run visual` to make sure nothing overflows or gets clipped.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).

Copyright © 2026 İlker Ufuk Çetinkaya

## Trademark

The Kadran name and logo are not licensed under the GPL. Forks and redistributions must use a different name and logo.

## Support

kadran.destek@gmail.com

---

## Türkçe

Kadran, claude.ai'deki 5 saatlik oturum ve haftalık kullanım limitlerini sohbet ekranında sürekli görünür tutan, resmî olmayan bir Chrome eklentisidir. Mesaj kutusuna bağlı şerit, araç çubuğu paneli, sıfırlanma geri sayımı, haftalık tempo tahmini ve yüzdeyi izleyen canlı kadran simgesi sunar. Veriler yalnız tarayıcınızda, kendi claude.ai oturumunuzdan okunur ve hiçbir sunucuya gönderilmez. Kaynak kodu GPL-3.0-or-later lisansıyla açıktır; çeviri ve hata bildirimi katkılarınızı bekliyoruz.

**Marka notu:** Kadran adı ve logosu GPL kapsamında lisanslanmamıştır. Çatallar (fork) ve yeniden dağıtımlar farklı bir ad ve logo kullanmalıdır.
