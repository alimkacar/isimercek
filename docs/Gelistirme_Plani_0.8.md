# IsıMercek 0.8 — geliştirme planı

13 Aralık 2026. Hedef: ürünün ilkesini (Gemini okur → kod doğrular ve hesaplar → insan onaylar; varsayılan uydurulmaz, bilinmeyen 0 sayılmaz) koruyarak sıralayıcının gösterdiği önlem ailelerine sayısal hesap ve uygulama sonrası izleme eklemek.

## Mevcut durum (0.7.0)

- Yalnız kondens geri kazanımı hesaplanıyor; diğer dört aile (basınçlı hava, buhar kapanı, yalıtım, soğutma) metin rehberinde kalıyor.
- Plan "12 ay izleyin" diyor ama izleme aracı yok.
- Kalıcılık yok: sayfa yenilenince girdiler kayboluyor.
- Duyarlılık yalnız tek tek eşiklerle veriliyor; hangi girdinin sonucu en çok oynattığı görünmüyor.
- Dosyadan (PDF/görsel) çıkarılan, alıntısı otomatik doğrulanamayan değerler ön seçili geliyor.

## Kapsam

### Aşama 1 — hesap çekirdeği (paralel, yalnız yeni dosyalar)

| İş | Dosyalar | Kabul ölçütü |
| --- | --- | --- |
| A. Yeni önlem hesapları | `public/measures.mjs`, `tests/measures.test.mjs` | Basınçlı hava kaçağı (DOE yükte/boşta süre yöntemi), buhar kapanı kaybı (Napier, doymuş buhar entalpisi tablosu), çıplak hat yalıtımı (doğal taşınım + ışınım). Aynı durum sözleşmesi: `calculated / blocked / ineligible`, eksik girdi `null`, tesis tüketimini aşan tasarruf `baseline_exceeded`. |
| B. İzleme (M&V) | `public/monitoring.mjs`, `tests/monitoring.test.mjs` | 12 aylık enerji–üretim regresyonu (taban yük, ton başı tüketim, R², CV(RMSE)); uygulama sonrası aylar için beklenen tüketim, tasarruf ve CUSUM; plandaki "üç ay üst üste hedefin yarısı" uyarısı; Türkçe aylık tablo ayrıştırma. |
| C. Duyarlılık ve önlem özeti | `public/sensitivity.mjs`, `public/portfolio.mjs`, testleri | Her hesap fonksiyonuyla çalışan ±% duyarlılık (net TL, geri ödeme, en çok etkileyen girdi sırası); hesaplanan önlemlerin geri ödemeye göre özeti, toplamlar ve etkileşim uyarısı. |
| D. Küçük düzeltmeler | `lib/extract-core.mjs`, `tests/extract.test.mjs` | Dosyadan gelen doğrulanamayan alıntılar ön seçili değil; hız sınırı Vercel başlığını önceler. |

### Aşama 2 — arayüz (paralel, dosya sahipliği ayrık)

| İş | Dosyalar |
| --- | --- |
| E. Senaryo ekranında önlem sekmeleri, duyarlılık tablosu, önlem özeti, rapor ve kalıcılık | `public/app.js`, `public/index.html`, `public/styles.css`, `public/helpers.mjs`, `public/fixtures.mjs` |
| F. İzleme ekranı (tablo girişi, regresyon ve CUSUM grafikleri, SVG) | `public/monitoring-ui.mjs`, `public/charts.mjs`, `public/monitoring.css` |

### Aşama 3 — doğrulama

Tüm testler, tarayıcıda uçtan uca akış (örnek tesis → dört önlem → özet → izleme → rapor → yenileme sonrası geri yükleme), README/KONTROL_NOTU/MANIFEST güncellemesi, sürüm 0.8.0.

## Kapsam dışı

Soğutma için sayısal hesap (COP, yük profili ve kapı kayıpları tek formla güvenilir çıkmaz; rehber metni kalır). Modelin yeniden eğitimi. Gemini şemasının genişletilmesi.

## Riskler

- Yeni formüller basitleştirilmiş mühendislik yaklaşımlarıdır; her sonuç "senaryo, ölçülmüş değil" etiketi ve formül/kaynakla gösterilir.
- Önlem tasarrufları toplanabilir değildir (kapan onarımı kondens debisini, yalıtım dönüş sıcaklığını değiştirir); özet bunu açıkça yazar.
- İzleme regresyonu az veriyle yanıltıcı olabilir; en az 6 ay, R² ve CV(RMSE) uyarıları zorunlu.
