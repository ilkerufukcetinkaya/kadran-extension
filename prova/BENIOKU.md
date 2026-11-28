# Onaylanan prova — Claude Usage Tracker (29 Kas 2026)

Hedef: ürün bu ekran görüntüleriyle aynı görünmeli. Sayılar örnektir; üründe hepsi gerçek veriden hesaplanır.

## ekranlar/
- `sim-*`: claude.ai sohbet ekranında mesaj kutusuna yapışık şerit; her durum, açılış efektleri, diller.
  SOLDAKİ KOYU "Prova kumandası" SÜTUNU ÜRÜNÜN PARÇASI DEĞİL. Yalnız sağdaki tarayıcı içi önemli.
  01 sakin · 02 dikkat · 03 kritik · 04 oturum doldu · 05 "haber verilecek" · 06 haftalık sınıra yakın (oturum 38, haftalık 84, Fable 85)
  07 haftalık doldu · 08–10 açılış efektleri (konfeti / dalga / halka) · 11–14 dil örnekleri (EN, AR sağdan sola, JA, RU)
- `panel-*`: araç çubuğu simgesine tıklayınca açılan panel (380×600). Oturum, Hafta, Ayarlar (üst/orta/alt), dil listesi.
- `yer-*`: şeride tıklayınca açılan ayrıntı kutusu, "Gösterge nerede dursun" menüsü, üst şerit, ince çizgi, dar pencere.
  DİKKAT: yer-* görüntülerindeki şeridin İÇERİĞİ eski (Opus var, oturum çubuğu kısa). Şeridin içeriği için sim-* esas;
  yer-* yalnız yerleşim menüsü, üst şerit, ince çizgi ve ayrıntı kutusunun düzeni için esas. Ayrıntı kutusunda Opus yerine Fable.

## kaynak/
- `serit-simulator.dc.html`: şerit (durumlar, efektler, hızlar, 14 dil sözlüğü, Türkçe ek kuralı) — EN GÜNCEL
- `panel.dc.html`: panel (14 dil sözlüğü, Ayarlar, Hafta)
- `yerlesim.dc.html`, `yerlesim-dar.dc.html`: yerleşim menüsü, üst şerit, ince çizgi, ayrıntı kutusu
- Bunlar şablon sözdizimli HTML: {{...}} delik, <sc-for>/<sc-if> döngü/koşul, mantık alttaki <script> bloğunda.
- Tarayıcıda açıp tıklamak için: dosyadaki `<script src="./support.js"></script>` satırını
  `<script src="./yerel-gosterici.js"></script>` yap ve dosyayı aç.
