<div align="center">

# IsıMercek

**Gıda ve içecek KOBİ'leri için enerji ön incelemesi:**<br>
belgeden veri toplama, test edilmiş mühendislik hesabı, uygulama sonrası izleme.

[![Canlı demo](https://img.shields.io/badge/canl%C4%B1_demo-isimercek.vercel.app-c4502f)](https://isimercek.vercel.app)
![Sürüm](https://img.shields.io/badge/s%C3%BCr%C3%BCm-0.8.0-5f7f4c)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2020-3a4334)
![Bağımlılık](https://img.shields.io/badge/npm_ba%C4%9F%C4%B1ml%C4%B1l%C4%B1%C4%9F%C4%B1-0-3a4334)
![SDG 7.3](https://img.shields.io/badge/SDG-7.3-e5b52b)

[Canlı demo](https://isimercek.vercel.app) · [Gösterim rehberi](docs/Gosterim_Rehberi.md) · [Model kartı](ml/model_card.md) · [Kontrol notu](KONTROL_NOTU.md)

</div>

> [!NOTE]
> Araştırma prototipidir. Örnek belge ve tesis verileri **temsilidir**; gerçek işletme ölçümü veya gerçekleşmiş tasarruf değildir. Türkiye'de saha doğrulaması henüz yapılmadı.

<details>
<summary><b>English summary</b></summary>

IsıMercek is a browser-based energy pre-audit tool for small food & beverage manufacturers in Turkey. Gemini reads utility bills and site notes and proposes values with source quotes; deterministic, tested code validates units, sums monthly lines and performs every calculation; the user confirms each value. It computes the facility baseline, the statutory energy-management status (TOE threshold), and savings, cost, payback and CO₂ for four measures — condensate recovery, compressed-air leaks, steam traps and pipe insulation — with sensitivity analysis, a portfolio summary and post-implementation monitoring (energy–production regression and CUSUM). A small logistic-regression ranker trained on US ITAC audits is shown as experimental because it does not beat a sector-frequency baseline. No npm dependencies; runs locally with Node ≥ 20 or on Vercel.

</details>

---

## İçindekiler

- [Neden?](#neden)
- [Ne yapar?](#ne-yapar)
- [Ekranlar](#ekranlar)
- [Temel ilkeler](#temel-ilkeler)
- [Hızlı başlangıç](#hızlı-başlangıç)
- [Yayına alma (Vercel)](#yayına-alma-vercel)
- [Mimari](#mimari)
- [Hesap yöntemleri](#hesap-yöntemleri)
- [Deneysel sıralama modeli](#deneysel-sıralama-modeli)
- [Doğrulama](#doğrulama)
- [Sınırlar](#sınırlar)
- [Güvenlik ve gizlilik](#güvenlik-ve-gizlilik)
- [Belgeler](#belgeler)

## Neden?

Manisa ve Ege'deki gıda-içecek KOBİ'lerinin çoğu yıllık 1.000 TEP eşiğinin altındadır. Bu yüzden enerji yöneticisi, dört yılda bir etüt ve ISO 50001 zorunlulukları kapsamına girmezler. Zorunlu etüt olmadığı için buhar kaçağı, açık kalan kapan ya da geri dönmeyen kondens gibi kayıplar kendiliğinden ortaya çıkmaz. Bir enerji uzmanının ilk turda en çok vakit harcadığı iş de faturalardan ve saha notlarından veri toplamaktır.

IsıMercek bu ilk turu hızlandırır. Belgeden veriyi toplar, tesisin durumunu çıkarır, önlemleri sayısallaştırır ve sahada ne ölçülmesi gerektiğini tesise özel eşiklerle söyler.

## Ne yapar?

Uygulama dört adımdan oluşur: **Tesis → Senaryo → Rapor → İzleme**.

| Adım | Ne olur | Kim karar verir |
| --- | --- | --- |
| **Belgeden doldur** | Fatura satırları, tüketim dökümü, saha notu veya PDF/görsel Gemini'ye gönderilir. Gemini yalnız belgede yazanı okur: değer, birim ve kaynak alıntısı. Kod Türkçe sayıyı ayrıştırır, birimi dönüştürür, 12 aylık satırı toplar ve alıntının metinde birebir geçip geçmediğini denetler. | Kullanıcı her alanı tek tek onaylar |
| **Tesis analizi** | Toplam nihai enerji, ton başına enerji, CO₂ (isteğe bağlı katsayılarla), yıllık TEP ve buna göre yükümlülük/destek yolu (VAP, TÜBİTAK 1831). | Kod |
| **İnceleme sırası** | Beş önlem ailesi için ABD ITAC etütlerinden eğitilmiş deneysel sıralama. Hiçbir aile gizlenmez. | Deneysel model |
| **Önlem senaryoları** | Kondens geri kazanımı, basınçlı hava kaçağı, buhar kapanı ve buhar hattı yalıtımı için enerji, TL, geri ödeme ve CO₂. | Test edilmiş fonksiyonlar |
| **Uygulama planı** | Kondens için tesise özel karar eşikleri: en az ek debi, dönüş sıcaklığı alt sınırı, teklif tavanı, gaz fiyatı tabanı. Finansman yolu, işletmenin kabul ettiği geri ödeme süresine göre seçilir. | Kod, işletmenin beyanıyla |
| **Duyarlılık** | Her girdi tek tek ±%20 değiştirilir ve sonucu en çok etkileyen girdi vurgulanır. Geri ödeme sınırının hangi değişimde aşıldığı da hesaplanır. | Kod |
| **Önlem özeti** | Hesaplanan önlemler geri ödemeye göre sıralanır. Toplamlar ve birleşik geri ödeme açıkça "üst sınır" olarak etiketlenir. CSV indirilebilir. | Kod |
| **İzleme (M&V)** | Önlem öncesi 12 ayın tüketimi üretimle ilişkilendirilir. Sonraki aylarda aynı üretimde beklenen tüketimle karşılaştırılır ve kümülatif tasarruf (CUSUM) hedefe göre izlenir. | Kod; uyarıyı kullanıcı değerlendirir |
| **Rapor ve kayıt** | Girdiler, varsayımlar, veri kaynağı, tüm önlemler, özet ve izleme tek raporda toplanır (JSON / metin / CSV / yazdır). Çalışma tarayıcıda saklanır ve çalışma dosyası olarak taşınabilir. | — |

## Ekranlar

<table>
  <tr>
    <td width="50%"><img src="docs/ekran/tesis.png" alt="Tesis analizi: dönemin enerji özeti, TEP durumu ve beş inceleme alanı"></td>
    <td width="50%"><img src="docs/ekran/senaryo.png" alt="Senaryo: buhar kapanı kayıpları sekmesi, sonuç kartları ve ara değerler"></td>
  </tr>
  <tr>
    <td><sub>Tesis analizi: enerji özeti, yükümlülük durumu, hesaplanmış önlemlerle inceleme sırası</sub></td>
    <td><sub>Senaryo: önlem sekmeleri, sonuçlar ve hesabın ara değerleri</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/ekran/onlem-ozeti.png" alt="Önlem özeti tablosu: dört önlem, toplamlar ve etkileşim uyarısı"></td>
    <td width="50%"><img src="docs/ekran/izleme.png" alt="İzleme: üretim–tüketim regresyonu ve kümülatif tasarruf grafiği"></td>
  </tr>
  <tr>
    <td><sub>Önlem özeti: geri ödemeye göre sıralı, toplam üst sınırdır</sub></td>
    <td><sub>İzleme: temel dönem regresyonu ve CUSUM, hedef çizgisiyle</sub></td>
  </tr>
</table>

## Temel ilkeler

1. **Gemini okur, kod hesaplar, insan onaylar.** Dil modeli hesap, sıralama veya karar üretmez. Dil modelleri enerji yatırımı kararlarında tutarsızdır (Shu ve Zhao, 2025). Değer, uzman emeğinin en çok gittiği veri toplama işindedir.
2. **Bilinmeyen sıfır değildir.** Eksik girdi hiçbir zaman 0 kabul edilmez; hesap durur ve neyin eksik olduğunu söyler. Fatura tutarı (TL) tüketim yerine, üst ısıl değer alt ısıl değer yerine kullanılmaz.
3. **Sistem varsayılmaz.** Buhar veya basınçlı hava sisteminin varlığı tesis profilinde doğrulanmadan ilgili önlem hesaplanmaz.
4. **Tutarlılık zorlanır.** Hesaplanan tasarruf aynı dönemdeki tesis tüketimini aşarsa sonuç verilmez. Aylık veya özel bir dönem otomatik olarak yıllığa çevrilmez.
5. **Her sonuç etiketlidir.** Senaryo sonuçları "senaryo, ölçülmüş değil" diye işaretlenir; temsili veriler "Temsili" diye ayrılır. Formül ve kaynak her sonucun yanında gösterilir.
6. **Eski sonuç dışa aktarılmaz.** Bir girdi değişince sonuçlar "güncel değil" olur ve indirme düğmeleri yeniden hesaplanana kadar kilitlenir.

## Hızlı başlangıç

**Gereksinim:** Node.js 20 veya üzeri. Ek npm paketi yoktur.

```bash
git clone https://github.com/alimkacar/isimercek.git
cd isimercek
npm start            # http://127.0.0.1:4310
```

macOS'ta `Baslat.command` dosyasına çift tıklamak da aynı işi yapar.

**Belgeden doldurma için (isteğe bağlı):** `.env.example` dosyasını `.env` olarak kopyalayıp Google AI Studio anahtarınızı girin. `.env` git'e girmez. Anahtar yoksa uygulamanın geri kalanı çalışır, yalnız belgeden doldurma kapalı kalır.

| Değişken | Zorunlu | Açıklama |
| --- | --- | --- |
| `GEMINI_API_KEY` | Belgeden doldurma için | Yalnız sunucu ortamında tutulur; tarayıcıya gönderilmez. |
| `GEMINI_MODEL` | Hayır | Varsayılan model sırasını geçersiz kılar. |

### Beş dakikalık deneme

1. **Belgeden doldurmayı dene** → **Gemini ile alanları çıkar**. Önerilen alanlar kaynak alıntısı ve "Metinde bulundu" etiketiyle listelenir.
2. Onay satırlarını (yıllık dönem, debi koşulu, geri kullanım, NAICS) işaretleyin ve **Seçilen alanları forma aktar** deyin.
3. **Tesis:** 9.165,9 MWh/yıl, 996,3 kWh/ton, ≈ 788 TEP.
4. **Senaryo:** kondens 302,1 MWh/yıl, 554.562 TL/yıl, 9,7 ay. Buhar kapanları 227.955 TL/yıl, 3,2 ay. Hat yalıtımı ≈ 460 W/m kayıp, 5,9 ay. Basınçlı hava, profilde "Var" olarak işaretlenince 302.400 TL/yıl, 1,6 ay.
5. **İzleme → Temsili örneği yükle:** 21.101 Sm³/ay taban yük + 61,06 Sm³/ton (R² 0,998).

Gemini'ye ulaşılamazsa **Açıklamalı örneği aç** aynı tesisi hazır verilerle gösterir. Ayrıntılı anlatım: [docs/Gosterim_Rehberi.md](docs/Gosterim_Rehberi.md).

### Testler

```bash
npm test             # node --test tests/*.test.mjs
```

## Yayına alma (Vercel)

1. Depoyu GitHub'a gönderin ve Vercel'de **Add New… → Project** ile içe aktarın. Framework olarak **Other** seçin. `vercel.json` çıktı klasörünü (`public`), fonksiyon süresini ve güvenlik başlıklarını ayarlar.
2. **Settings → Environment Variables:** `GEMINI_API_KEY` (isteğe bağlı `GEMINI_MODEL`). Değişkeni ekledikten sonra yeniden dağıtın.
3. Kontrol: `https://<proje>.vercel.app/api/extract` adresi `{"configured":true}` döndürmeli. Ardından gizli sekmede uçtan uca deneyin.

Varsayılan model sırası `gemini-3.5-flash-lite → gemini-3.8-flash → gemini-flash-latest` şeklindedir. İstekler düşük düşünme düzeyiyle gönderilir. Bir model 22 saniyede yanıt vermezse sıradakine geçilir, toplam süre 55 saniyeyle sınırlıdır. Başarılı yanıt, hangi modelin kaç saniyede yanıt verdiğini `diagnostics` alanında döndürür.

## Mimari

```mermaid
flowchart LR
  A[Belge / saha notu<br>metin, PDF, görsel] -->|/api/extract| B[Gemini<br>değer + birim + alıntı]
  B --> C[lib/extract-core.mjs<br>birim, toplam, alıntı denetimi]
  C --> D{Kullanıcı onayı}
  D --> E[Tarayıcı: hesap çekirdeği<br>core · measures · plan]
  E --> F[Duyarlılık · Önlem özeti]
  E --> G[Deneysel sıralama<br>ranker + model.json]
  F --> H[Rapor · CSV · JSON]
  E --> I[İzleme<br>regresyon + CUSUM]
```

Tüm hesaplar tarayıcıda çalışır. Sunucu tarafı yalnız Gemini çağrısını yapan tek bir uç noktadır (`/api/extract`). Yerelde `server.mjs`, Vercel'de `api/extract.js` aynı `lib/extract-core.mjs` kodunu kullanır.

```text
isimercek/
├── public/                  Statik arayüz (Vercel çıktı klasörü)
│   ├── index.html · styles.css · app.js
│   ├── core.mjs             Tesis temeli, emisyon, kondens hesabı
│   ├── measures.mjs         Basınçlı hava, buhar kapanı, hat yalıtımı
│   ├── plan.mjs             TEP durumu, karar eşikleri, önlem rehberi
│   ├── sensitivity.mjs      ±% duyarlılık ve eşik çözümü
│   ├── portfolio.mjs        Önlem özeti ve CSV
│   ├── monitoring.mjs       Regresyon, CUSUM, aylık tablo ayrıştırma
│   ├── monitoring-ui.mjs · charts.mjs · monitoring.css   İzleme ekranı (SVG)
│   ├── ranker.mjs · model.json   Deneysel sıralama modeli
│   ├── extraction.mjs · guidance.mjs · helpers.mjs · storage.mjs · fixtures.mjs
├── api/extract.js           Vercel sunucu fonksiyonu
├── lib/extract-core.mjs     Gemini isteği, şema, doğrulama, kötüye kullanım koruması
├── server.mjs               Yerel sunucu (yalnız public/ ve /api/extract)
├── ml/                      Eğitim betiği, veri kaynağı, değerlendirme, model kartı
├── tests/                   node:test birim testleri
└── docs/                    Gösterim rehberi, PDR, problem tanımı, ekran görüntüleri
```

## Hesap yöntemleri

Bütün sonuçlar aynı dönem içindir. Geri ödeme yalnız yıllık dönemde verilir: yatırım ÷ net yıllık tasarruf × 12.

| Önlem | Yöntem | Kaynak |
| --- | --- | --- |
| **Kondens geri kazanımı** | Q (kWh) = ṁ (kg/sa) × 4,186 × (T<sub>dönüş</sub> − T<sub>taze</sub>) × t / 3.600. Yakıt = Q / η<sub>kazan</sub>, gaz = yakıt / AID. Ek pompa elektriği ve işletme gideri düşülür. | Tek fazlı sıvı kondens; flash ve hat kayıpları sonrası tank girişi debisi |
| **Basınçlı hava kaçağı** | Kaçak oranı = T<sub>yük</sub> / (T<sub>yük</sub> + T<sub>boş</sub>), üretim yokken ölçülür. Tasarruf = (P<sub>yük</sub> − P<sub>boş</sub>) × (kaçak − hedef) × basınçlı saat. | DOE Compressed Air Tip Sheet #3 · yükte/boşta çalışan kompresörler (VSD için geçerli değil) |
| **Buhar kapanı** | Napier: kg/sa = 0,24718 × P<sub>mutlak</sub> (bar) × d² (mm) × açıklık oranı. 24,24 lb/sa sabiti Cd ≈ 0,6'yı içerir ve kritik akış için P<sub>mutlak</sub> ≥ 2 bar ister. Kayıp enerji/kg = h<sub>g</sub>(P) − 4,186 × T<sub>taze</sub>. | DOE Steam Tip Sheet #1 · IAPWS-IF97 doymuş buhar tablosu (1–20 bar) |
| **Hat yalıtımı** | q (W/m) = (h<sub>c</sub> + h<sub>r</sub>) × π × D × ΔT. h<sub>c</sub> = 1,32 × (ΔT/D)<sup>0,25</sup>, h<sub>r</sub> = εσ(T<sub>s</sub>⁴ − T<sub>a</sub>⁴)/(T<sub>s</sub> − T<sub>a</sub>). Geri kazanılan = kayıp × uzunluk × saat × yalıtım etkinliği. | Durgun iç hava, yatay çıplak boru; vana ve flanşlar eşdeğer uzunlukla girilir |
| **TEP** | Elektrik 860 kcal/kWh, doğal gaz 8.250 kcal/Sm³; eşik 1.000 TEP. | Enerji verimliliği yönetmeliği, Ek-2 |
| **İzleme** | Aylık enerji = a + b × üretim (EKK). En az 6 ay gerekir. CV(RMSE) ≤ %15 (ASHRAE Guideline 14, aylık); R² ≥ 0,75 pratik eşiktir. Tasarruf = beklenen − gerçek; CUSUM bunların birikimidir. Temel dönem üretim aralığının ±%10 dışı işaretlenir. | ISO 50006 · IPMVP Seçenek C |

Her önlemde sistem varlığı, girdi aralıkları ve tesis tüketimini aşma denetimi yapılır. Ara değerler (kaçak oranı, kapan başına kayıp, W/m, taşınım/ışınım katsayıları) arayüzde ve raporda gösterilir. Önlemler birbirini etkiler: kapan onarımı kondens debisini, yalıtım dönüş sıcaklığını değiştirir. Bu yüzden önlem özetindeki toplam bir üst sınırdır.

Emisyon katsayıları yalnız demo varsayımıdır: elektrik 0,474 tCO₂/MWh (ETKB 2022), doğal gaz 0,20196 tCO₂/MWh AID (IPCC 2006, 56,1 tCO₂/TJ).

## Deneysel sıralama modeli

Çok etiketli, L2 düzenlemeli lojistik regresyon (19 özellik, 100 katsayı). ABD [ITAC](https://itac.university/download) veritabanından NAICS 311* ve 3121* kapsamındaki 1.081 gerçek etütle eğitildi. Bölme zamansaldır: FY 2002–2018 eğitim (751), 2019–2022 doğrulama (151), 2023–2026 test (179).

| Yöntem | Recall@3 | nDCG@3 |
| --- | ---: | ---: |
| Öğrenilmiş lojistik model | %87,43 | 0,8191 |
| Genel yaygınlık | %87,15 | 0,8177 |
| NAICS alt sektör sıklığı | **%91,53** | **0,8431** |

Model, basit alt sektör sıklığı karşılaştırmasını geçemediği için arayüzde **deneysel** olarak gösterilir. Düşük sıra, bir önlemi teknik olarak eleme gerekçesi değildir. Benzerlik skoru tasarruf veya başarı olasılığı da değildir. Eğitim `python3 ml/train.py` ile yeniden üretilebilir; ayrıntılar [ml/model_card.md](ml/model_card.md) dosyasındadır.

## Doğrulama

- **Birim testleri (`npm test`):** 136 test. Hesap motoru, yeni önlem formülleri (elle hesaplanmış değerlerle), duyarlılık, önlem özeti, izleme regresyonu, Python–JS model eşitliği, çıkarım doğrulaması, kötüye kullanım koruması ve sunucu rotalarını kapsar.
- **Bağımsız formül denetimi:** Önlem ve izleme formülleri ikinci bir model ailesiyle denetlendi. Bulunan hatalar (boşta güç, Napier katsayısı, NMBE) düzeltildi.
- **Tarayıcı kontrolü:** Örnek tesisten rapora ve izlemeye kadar uçtan uca akış, kayıt ve geri yükleme, bozuk kayıt dosyası ve 390 px mobil genişlik denendi. Kayıtlar [KONTROL_NOTU.md](KONTROL_NOTU.md) dosyasındadır.

## Sınırlar

- Türkiye'de saha pilotu yapılmadı. Sonuçlar senaryodur, ölçülmüş tasarruf değildir.
- Formüller basitleştirilmiş mühendislik yaklaşımlarıdır. Kesin yatırım kararı için saha ölçümü ve uzman etüdü gerekir.
- Soğutma için sayısal hesap yoktur; yalnız ölçüm rehberi verilir.
- Sıralama modeli ABD verisiyle eğitildi ve basit karşılaştırmayı geçemedi.
- Emisyon katsayıları ve örnek fiyatlar güncelliği doğrulanmamış demo varsayımlarıdır.

## Güvenlik ve gizlilik

- Gemini anahtarı yalnız sunucu ortam değişkenindedir; tarayıcıya ve depoya gitmez.
- `/api/extract` başka sitelerden gelen tarayıcı isteklerini reddeder (Origin denetimi). İstek sayısı IP başına 10 dakikada 20, sunucu örneği başına saatte 300 ile sınırlıdır. Metin en çok 20.000 karakter, dosya en çok 3 MB olabilir. Ücretli API'de asıl üst sınır Gemini tarafındaki küçük bir ön ödeme bakiyesidir.
- Katı içerik güvenlik politikası (CSP) uygulanır: satır içi betik yoktur, dış kaynak yüklenmez, arayüzde `innerHTML` kullanılmaz.
- Gönderilen belge yalnız çıkarım için Gemini API'ye iletilir; IsıMercek sunucusu saklamaz. Çalışma verisi yalnız kullanıcının tarayıcısında tutulur. Belge metni ve yüklenen dosyalar kaydedilmez.

## Belgeler

| Belge | İçerik |
| --- | --- |
| [docs/Gosterim_Rehberi.md](docs/Gosterim_Rehberi.md) | Canlı demo akışı ve doğru anlatım |
| [KONTROL_NOTU.md](KONTROL_NOTU.md) | Sürüm sürüm kabul kontrolleri ve tarayıcı denemeleri |
| [docs/Gelistirme_Plani_0.8.md](docs/Gelistirme_Plani_0.8.md) | 0.8 sürümünün kapsamı ve riskleri |
| [ml/model_card.md](ml/model_card.md) | Sıralama modelinin verisi, değerlendirmesi ve sınırları |
| [docs/IsiMercek_Final_PDR.pdf](docs/IsiMercek_Final_PDR.pdf) | Ürün tasarım raporu |
| [docs/IsiMercek_Final_Problem_Tanimi.pdf](docs/IsiMercek_Final_Problem_Tanimi.pdf) | Problem tanımı |

---

<div align="center">
<sub>Siemens × YGA × UP School Climathon, Görev 4 · Ana hedef SDG 7.3; destekleyici SDG 13 ve SDG 9.4</sub>
</div>
