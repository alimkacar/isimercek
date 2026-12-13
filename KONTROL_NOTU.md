# Kabul kontrolü

## 13 Aralık 2026 — önlem hesapları, duyarlılık, önlem özeti, izleme, kayıt (sürüm 0.8.0)

`npm test` → **136 test, 136 başarılı**. Yeni testler yalnız hesap çekirdeğini kapsar (önlem formülleri elle hesaplanmış değerlerle, duyarlılık, önlem özeti, izleme regresyonu); arayüz için test yazılmadı.

Formüller bağımsız olarak ikinci bir model ailesiyle (Gemini 4 Neon) denetlendi ve şu düzeltmeler yapıldı: basınçlı havada boşta güç düşülüyor (aksi halde tasarruf %20–35 abartılı); Napier'deki 24,24 sabiti boşaltım katsayısını (≈0,6) içerdiği için kullanıcı girdisi "kısmi açıklık oranı" oldu, kayıp buhar taze su sıcaklığıyla hesaplanıyor ve kritik akış için en az 2 bar mutlak basınç isteniyor; izlemede temel dönemde anlamsız olan NMBE kaldırıldı, R² ≥ 0,75 "pratik eşik" olarak etiketlendi, negatif taban yükte pay verilmiyor. Kod incelemesindeki 8 bulgu da düzeltildi (aylık dönemde birleşik geri ödeme verilmez; hiç önlem yokken toplam 0 değil "yok"; duyarlılıkta oranlar fiziksel sınıra kıstırılır; buharsız tesiste "uygun değil" durumu korunur; kısmi çalışma dosyası önceki tesisin değerlerini taşımaz; kayıtlı izleme verisi doğrulanır; kapan başına etkin kayıp yazılır).

Turgutlu temsili değerleriyle elle doğrulanan sonuçlar: basınçlı hava (55 kW, boşta 15 kW, 240/360 sn, 6.000 saat, hedef %10) 72.000 kWh, 302.400 TL, 1,6 ay, 34,13 tCO₂; buhar kapanı (4 kapan, 3 mm, 7 barg, açıklık 0,5, 4.000 saat) kapan başına 17,83 kg/saat tam açık kayıp, 142.611 kg buhar, 12.322 Sm³, 227.955 TL, 3,2 ay; yalıtım (40 m, 60,3 mm, 150/20 °C, ε 0,9) 460,1 W/m, 7.676 Sm³, 142.002 TL, 5,9 ay. Önlem özeti 1.226.918 TL/yıl, 620.000 TL yatırım, birleşik 6,1 ay, 131,69 tCO₂ (üst sınır). Kondens sonucu değişmedi (554.561,67 TL; 9,74 ay). İzleme örneği: 21.101 Sm³/ay + 61,06 Sm³/ton, R² 0,998, CV(RMSE) %1,7; 2024 ilk 6 ay tahmini tasarruf 13.932 Sm³.

Tarayıcı kontrolü (başsız Chrome, yerel sunucu): örnek tesis → dört önlem sekmesi (basınçlı hava kapısı ve "Var" işaretleme), duyarlılık tabloları, önlem özeti, İzleme grafikleri ve tablosu, rapor; dışa aktarma düğmeleri yalnız güncel sonuçta açık; yenileme sonrası geri yükleme sorusu ve geri yükleme; Menemen'de buhar önlemleri "uygun değil"; bozuk/kısmi kayıt dosyası güvenli biçimde yükleniyor. 390 piksel genişlikte dört adımda yatay taşma yok. Konsol hatası yok. PDF yazdırma ve gerçek Gemini çağrısı bu turda denenmedi.

## 25 Ekim 2026 — tesise özel uygulama planı (sürüm 0.7.0)

`npm test` → **59 test, 59 başarılı**. Yeni 7 test: Turgutlu ≈ 788,5 TEP ve 1.000 TEP altı durumu; karar eşikleri (674,7 kg/saat; 72,9 kg/saat; 60,5 °C; 693.202 TL; 12,48 TL/Sm³; %18,61 gaz zammında 8,1 ay); eşik değerleri motora geri konduğunda geri ödemenin tam 15,0 ay çıkması; işletmenin 18 ay beyanıyla eşiklerin değişmesi (574,4 kg/saat; 831.842 TL); 6 ay sınırında destek, 2,5 milyon TL yatırımda erteleme kararı; önlem ailelerine tesisin sayılarıyla yazılan sonraki adımlar; metin raporunda plan; belgedeki geri ödeme beyanının ay/yıl dönüşümüyle okunması.

Tarayıcı kontrolü (taklit Gemini yanıtıyla): yükümlülük paneli, 5 inceleme alanında tesise özel adımlar, Senaryo'da uygulama planı (4 eşik kartı + 6 adım), raporda plan ve durum. Konsol hatası yok; 390 piksel genişlikte taşma yok.

**Canlı yayın kontrolü (25 Ekim, 15.17, commit c695c72):** gerçek Gemini çağrısı gemini-3.5-flash-lite, 5,5 saniye, tek denemede. 25 alan önerildi, 23'ünün alıntısı metinde birebir doğrulandı (kalan ikisi yıllık dönem onayı ve NAICS önerisi); işletme sahibinin satırından “Kabul edilen en uzun geri ödeme = 15 ay” okundu. Onaylar ve CO₂ seçimiyle aktarım sonrası: 788 TEP paneli, 5 inceleme alanında tesise özel adımlar, Senaryo'da plan kartları (≥ 675 kg/saat, ≥ 60,5 °C, ≤ 693.202 TL, ≈ 4.000 m³) ve 6 adım; raporda plan, yükümlülük durumu ve veri kaynağı. Tüm sayılar elle yeniden hesaplanıp doğrulandı. 375 piksel genişlikte yatay taşma yok.

Son düzeltmeler: eşiklerin “diğer girdiler sabitken” hesaplandığı arayüzde ve raporda açıkça yazıldı; yükümlülük metnindeki belirsiz ifade düzeltildi; emisyon katsayısı kaynak metinleri Task 1 kaynaklarına göre yeniden yazıldı (değerler değişmedi).

## 25 Ekim 2026 — Gemini belge okuma adımı (sürüm 0.6.0)

Otomatik kontrol: `npm test` → **52 test, 52 başarılı, 0 başarısız** (önceki 35 + 17 yeni).

Yeni testlerin kapsamı:

- Örnek belgede 12 aylık elektrik satırı ayrı okunur; toplamı (1.350.000 kWh) kod hesaplar. Diğer 15 değer alıntısıyla birlikte metinde birebir doğrulanır.
- Onaylanan alanlar değiştirilmemiş motordan doğrulanmış sonucu yeniden üretir: 302.074,07 kWh; 554.561,67 TL; 9,74 ay.
- Fatura tutarı (TL) tüketim sayılmaz; üst ısıl değer alt ısıl değer yerine kullanılmaz; m³ birimi Sm³ teyidi ister; MWh→kWh ve kg→ton dönüşümünü kod yapar.
- Metinde bulunmayan veya değeri içermeyen alıntı “bulunamadı” işaretlenir ve önceden seçilmez. Eksik aylar toplanmaz ve yıllıklaştırılmaz.
- Yıllık dönem onayı, debi koşulu, geri kullanım uygunluğu ve NAICS önerisi hiçbir zaman önceden seçilmez; seçilmeyen öneri forma yazılmaz.
- Gemini isteği şemalı JSON ister, örnekleme parametresi göndermez, belge içindeki talimatları veri sayar. 404'te sonraki model, 400'de eski şema alanı denenir; tüm modeller yoksa erişilebilir Flash modeli bulunur. Anahtar yoksa 503, kota dolunca 429; anahtar yanıta sızmaz.
- Sunucuda tek yazma rotası `/api/extract`; `lib/` ve diğer sunucu dosyaları yayımlanmaz.

Tarayıcı kontrolü (Gemini yanıtı test verisiyle taklit edilerek): Belgeden doldurmayı dene → Gemini ile alanları çıkar → 24 öneri, 22'si metinde doğrulandı, 4 onay kullanıcıda → aktarım sonrası 9.165,9 MWh ve 996,3 kWh/ton; kondens 302,1 MWh, %3,3, 554.562 TL, 9,7 ay, 58,83 tCO₂; raporda veri kaynağı bölümü. Konsol hatası yok. 390 piksel genişlikte yatay taşma yok.

**Canlı yayın kontrolü (25 Ekim, 14.45, https://isimercek.vercel.app):** `/api/extract` → `configured: true`. Gerçek Gemini çağrısı: gemini-3.5-flash-lite, düşük düşünme düzeyi, ilk denemede 4,7 saniye. 24 alanın tamamı beklenen değerle geldi; 22'sinin alıntısı metinde birebir doğrulandı, 4 onay kullanıcıya bırakıldı. 12 aylık elektrik satırı ayrı okundu, toplamı (1.350.000 kWh) kod hesapladı; üst ısıl değer kullanılmadı. Onaylar ve CO₂ seçimiyle aktarım sonrası: 9.165,9 MWh, 996,3 kWh/ton; model sıralaması üretildi (NAICS 3114); kondens 302,1 MWh/yıl (%3,3), 554.562 TL, 9,7 ay, 58,83 tCO₂; raporda veri kaynağı bölümü.

İlk canlı denemede (eski sıra: 3.8 Flash → flash-latest, varsayılan düşünme) Gemini 55 saniyede yanıt vermedi (504). Düzeltme: düşük düşünme düzeyi, Flash-Lite önceliği, model başına 22 sn zaman aşımı. Ek koruma: başka sitelerden gelen tarayıcı istekleri 403; IP başına 10 dakikada 20, örnek başına saatte 300 çıkarım.

## 23 Ekim 2026 — açıklamalı örnek ve hazırlık rehberi

Sürüm 0.5.0: **35 test, 35 başarılı, 0 başarısız**. Önceki 30 kontrole beş anlamlı yönlendirme kontrolü eklendi: tam örnek, buhar yok, buhar bilinmiyor, geri kullanım uygun değil ve eksik ölçüm/sıfır ayrımı.

Tarayıcıda doğrulananlar:

- Açıklamalı örnek 1 → 2 → 3: kaynak notu, gerçek hesap görünümü ve rapor yorumu.
- Örnek kaynak notu temsili olarak işaretli; otomatik belge okuma iddiası yok.
- Eksik ölçümlü Turgutlu'da dört hazırlık adımı. Uygunluk girilip hesap güncellendiğinde üç adım kalıyor.
- “İlgili alana git” gerekli bölümü açıp doğru girdiye odaklanıyor.
- Girdi değiştiğinde eski sonuç uyarısı ve rapor indirme kilidi korunuyor.
- Buharsız Menemen'de ana devam düğmesi rapora yönlendiriyor; kondens tasarrufu uydurulmuyor.
- Boş tesiste tüketim, enerji karşılığı, üretim ve sistem teyidi için hazırlık adımları; boş değerler sıfıra dönüşmüyor.
- Rapor; kısa sonuç, hesap koşulları, veri kökeni ve sonraki adımları öne çıkarıyor. Teknik kayıt kapalı ayrıntı bölümünde, metin/JSON çıktısında korunuyor.
- 390 piksel tarayıcı genişliğinde hazırlık listesi görsel kontrolü: sayfa genişliği 390 piksel, yatay taşma yok. Normal boyuta geri dönüldü.
- Son tarayıcı hata kaydı boş. Sunucu yalnız 127.0.0.1:4310 adresinde çalışıyor.

Ekranlar: proje kökündeki `evidence/yerel-aciklamali-ornek-2026-10-23.png` ve `evidence/yerel-rehber-mobil-2026-10-23.png`. Güncel masaüstü ekranı pakette `docs/Arayuz.png` olarak da bulunur. Fiziksel telefon ve gerçek PDF kaydetme işlemi bu kontrolde denenmedi. Model v1 ve hesap motoru değiştirilmedi; yeni Colab adayı bu sürüme entegre edilmedi.

## Önceki kayıt — 22 Ekim

22 Ekim 2026. Bu kayıt uygulama davranışını kapsar; saha etkisi doğrulaması değildir.

## Otomatik kontrol

Node.js ile `node --test tests/*.test.mjs`: **30 test, 30 başarılı, 0 başarısız**.

- 15 fizik hesabı, dönem, birim, eksik veri, emisyon ve senaryo sınırı testi.
- 11 model eşitliği, yıllık dönem, ekipman, eksik değer ve performans uyarısı testi.
- 3 Türkçe sayı ayrıştırma ve rapor sınırı testi.
- 1 yerel sunucu testi: yalnız public dosyaları; profil yükleme isteği kabul edilmez.

Eğitimden dışa aktarılan `model.json` ile yerel kopya aynıdır. SHA256:
`507c14e3999b7c0edbfaf2b3fd093c40317d9393a95fddf697348691b1332b9f`

## Tarayıcı kontrol sonuçları

| Akış | Beklenen davranış | Sonuç |
| --- | --- | --- |
| Turgutlu 2023 | Yıllık örnek; 5 aile uygunluk durumlarıyla erişilebilir | Doğrulandı |
| Kondens hesabı | Net 302.074,07 kWh; %3,30; 554.561,67 TL; 9,74 ay | Doğrulandı |
| Menemen aylık | 42.000 kWh; otomatik yıllıklaştırma ve model sırası yok | Doğrulandı |
| Buhar yok | Üç buhar ailesi sistem yok olarak ayrılır; kondens hesaplanmaz | Doğrulandı |
| Profil değişikliği | Eski sonuçlar güncel değil; rapor indirme kilitli | Doğrulandı |
| Geçersiz değer | Negatif tüketim için hata; eski hesap dışa aktarılmaz | Doğrulandı |
| Rapor | Son hesaplanan profil ve senaryo, model sınırları ve demo etiketi | Doğrulandı |
| Boş tesis | Bilinmeyen alanlar sıfır kabul edilmez; sahte sonuç yok | Doğrulandı |

Ek kontroller: model dosyası geçici olarak kullanılamaz hale getirildiğinde sıralama durdu, 302,1 MWh fizik sonucu çalışmaya devam etti. Dosya geri kondu ve model hash'i doğrulandı. Geçersiz kazan verimi yalnız senaryoyu durdurdu; geçerli tesis ve model güncellendi. Bu iki davranış tarayıcıdan doğrulandı.

JSON raporu gerçekten indirildi; dönem, model sürümü, beş aile ve sayısal sonuçları dosyadan kontrol edildi. Kanıt: `../gorev4-final-2026-10-22/evidence/yerel-demo-raporu.json`. Ekran: aynı klasörde `yerel-isimercek.png`.

Tarayıcıdan gerçek PDF yazdırma ve mobil boyut testi yapılmadı. Eski raporu yerel yazdırmada gizleyen CSS ve görünür güncellik uyarısı koddan denetlendi; uygulamanın indirme/yazdırma düğmelerinin kilitlenmesi tarayıcıda doğrulandı.

## Sade arayüz revizyonu

Kullanıcının tasarım geri bildirimi sonrasında yan menü kaldırıldı; üstte Tesis / Senaryo / Rapor adımları, özet kartı ve gerektiğinde açılan formlar kullanıldı. Yazılar, kontrol boyutları ve renk karşıtlığı iyileştirildi. Aylık örnek, boş tesis, negatif tüketim, rapor kilidi ve yıllık senaryo yeni tasarımda yeniden kontrol edildi. Beş inceleme alanı erişilebilir kaldı. Yeni ekran kanıtı: `../gorev4-final-2026-10-22/evidence/yerel-isimercek-sade-v2.png`.

## Değerlendirme sınırları

Model nDCG@3 0,8191; basit alt sektör karşılaştırması 0,8431. Bu yüzden sıralama deneysel gösterilir. Düşük sıra teknik eleme gerekçesi değildir. Türkiye saha doğrulaması yoktur.

Yerel sürüm Gemini çağrısı veya serbest metinden profil çıkarımı yapmaz. Önceki AI Studio kaynakları indirilmedi; arayüz mevcut yerel hesap ve model bileşenlerinin üzerine geliştirilmiştir. Çalışma adresi yalnız bu bilgisayara aittir; jüriye açık dağıtım ayrıca yapılmalıdır.
