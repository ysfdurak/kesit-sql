# Kesit SQL · Proje rehberi

Yaşayan belge: kod değişince aynı PR'da güncellenir. Amaç, kodu yazmamış olsan da projeyi açıp anlatabilmen ve kararlarını savunabilmen. Komutların tam listesi `NASIL.md` içindedir; burada "ne, neden, içeride ne oluyor" var. Bilmediğin sözcük için 14. bölümdeki sözlüğe bak. Doğrulanmamış bilgi **[doğrulanacak]** diye işaretlidir.

**Nasıl okunur:** 15 dakikan varsa 1, 2 ve 11. bölüm. Bir saatin varsa buna 3, 5 ve 8'i ekle. Kalanı iş çıktıkça.

## 1. Bir bakışta

| | |
|---|---|
| **Ne** | Tarayıcıda gerçek bir SQL veritabanıyla Türkçe SQL eğitimi: ders, alıştırma, pratik, SQL Arena, sınav, öğrenme yolları |
| **Kimin için** | İlk sorgusunu yazacak olandan DBA, veri mühendisi ve sertifika adayına kadar |
| **Canlı adres** | https://kesit.ysfdurak.com/sql/ |
| **Depo** | `ysfdurak/kesit-sql`; `kaynak` dalı = site + araçlar + belgeler, `main` dalı = yayınlanan site |
| **Sayılar** (24 Aralık 2026, dosyalardan sayıldı) | 297 ders, 2.015 ders içi alıştırma (1.517 SQL, 498 çoktan seçmeli), 602 pratik görevi, 21 öğrenme yolu, 81 tablo |
| **Sunucu** | Uygulama sunucusu yok. Cloudflare yalnız dosya verir; SQLite kullanıcının tarayıcısında çalışır |
| **İlerleme** | Tarayıcının kendi deposunda (`localStorage`, `sqlpatika.v1`); hesap yok |
| **Lisans** | Kod, ders içeriği ve veri: PolyForm Shield 1.0.0 |

## 2. Sorun ve kararlar

**Sorun.** SQL öğrenmek isteyen kişi önce veritabanı kurmak zorunda kalır. Kurumsal bilgisayarda bu izin ister. Çevrim içi kursların çoğu tek bir SQL türünü öğretir; işyerinde SQL Server varsa PostgreSQL dersi yarım kalır. Cevabı metin olarak karşılaştıran kurslar da doğru ama farklı yazılmış sorguyu reddeder.

| Karar | Neden | Bedeli |
|---|---|---|
| **Tek motor, birkaç yazım.** Bütün sorgular SQLite'ta çalışır; SQL Server, PostgreSQL, MySQL ve Oracle yazımı çevrilir | Dört veritabanı tarayıcıya sığmaz; öğrenci kendi işindeki türü yazar | Çeviri katmanı (`dialect.js`) 4.200 satırı geçti; her fark elle taklit edilir |
| **Metni değil sonucu denetle** | Aynı soruyu on farklı sorgu çözer | Tesadüfen doğru çıkan cevabı ayrıca yakalamak gerekir (8. bölüm) |
| **Gizli kopyada yeniden dene** | Sonucu elle yazan (`SELECT 'İstanbul', 28`) öğrenmeden geçmesin | Her doğru cevapta birkaç sorgu daha çalışır |
| **Yöntem şartı** (kullanıcı kararı, 19 Aralık 2026) | "CROSS APPLY ile yaz" diyen ders, onu yazmadan bitmesin | Başka yoldan doğru çözen öğrenci "yöntem eksik" görür; ileti nedenini söyler |
| **Sınır verisi** (kullanıcı kararı, 19 Aralık 2026) | "80.000 ve üzeri" diyen soruda tam 80.000 yoksa `>` ile `>=` aynı görünür | Veriye ya da gizli kopyaya sınır satırı koymak gerekir |
| **Doğru cevabı reddetmek, yanlışı kabul etmekten kötüdür** | Haksız ret güveni bitirir; öğrenci doğru bildiğini yanlış sanır | Emin olunmayan yerde denetim susar, bazı yanlışlar geçer |
| **Taklidi gerçekle sına** | Motor taklit; "bizde çalışıyor" yetmez | Gerçek SQL Server, PostgreSQL, MySQL ve Oracle turu elle ya da ayrı iş akışıyla koşar |
| **Durdur düğmesi ertelendi** (kullanıcı kararı, 19 Aralık 2026) | Web Worker'a geçiş büyük iş; bir sonraki büyük sürüme kaldı | Çok ağır sorgu sekmeyi dakikalarca dondurabilir |
| **Kendi veritabanında çalış** (Kasım 2026) | Öğrenci aynı veriyi SSMS, pgAdmin ya da Workbench'te de kursun | Yedi veri paketi ve dört ayrı kurulum betiği bakımı |

## 3. Mimari ve veri akışı

```mermaid
flowchart LR
  V[db.js, hv.js, lk.js, ik.js, bk.js, ops.js, sis.js<br/>veri üreteçleri] -->|make_base.js| B[base-özet.b64.txt<br/>hazır SQLite]
  C[c1…c46.js, cx.js<br/>ders ve görevler] --> A[index.html<br/>arayüz ve denetim]
  SN[sinir-senaryolari.js<br/>sınır verisi] --> A
  D[dialect.js<br/>çeviri ve cevap denetimi] --> A
  B --> E[sql.js<br/>SQLite, tarayıcıda]
  A --> D --> E
  A --> L[(localStorage<br/>ilerleme)]
  B -->|paket.js| Z[veri/*.zip<br/>dört veritabanı + .sqlite]
```

**Neden sunucu yok?** Bir depoda her toplayıcının elinde kendi terminali olduğunu düşün: merkez çökse de rafta iş durmaz. Burada da her öğrencinin tarayıcısında kendi veritabanı var. Aynı anda bin kişi gelse Cloudflare yalnız dosya verir; sorguyu herkes kendi bilgisayarında çalıştırır. Yük testi gerekmemesinin nedeni bu.

**Bir cevabın yolculuğu:**

```
Öğrenci sorguyu yazar → Kontrol et
  submitEx()                       index.html
    fresh()                        temiz bir veritabanı kopyası açılır
    DX.runDialect(db, sorgu, tür)  yazım SQLite'a çevrilir ve çalışır
    solResult()                    örnek çözümün sonucu (önbellekten)
    compare()                      iki sonuç tablosu karşılaştırılır
    mustFail()                     istenen yöntem kullanılmış mı?
    varyantFail()                  gizli kopyalarda da doğru mu?
    planFail()                     (varsa) indeks kullanıyor mu?
  Hepsi tamamsa: "Doğru! +10 XP", ilerleme kaydedilir
```

## 4. Veri modeli

Öğrencinin gördüğü 81 tablo kurgusal şirketlerindir: e-ticaret ve banka (`db.js`), havayolu (`hv.js`), yemek teslimatı (`lk.js`), insan kaynakları (`ik.js`), bisiklet paylaşımı (`bk.js`, 116.517 yolculuk). `ops.js` ve `sis.js`, SQL Server yönetimi dersleri için kurgusal işlem günlüğü ve sistem görünümü kopyalarıdır.

Veri rastgele görünür ama **tohumludur**: üreteç her çalıştığında aynı satırları üretir. Böylece "Beklenen 12 satır" cümlesi her bilgisayarda doğrudur. Bozulmaması için kural: var olan rastgele çağrıların sırası değişmez, yeni düzeltme en sona ya da ayrı üretece eklenir.

Bir görev kaydı şöyle görünür:

| Alan | İşi | Örnek |
|---|---|---|
| `q` | Soru metni | "fiyatı 500 TL ve üzeri olan ürünler" |
| `sol` | Örnek çözüm | `... AND price >= 500` |
| `ord` | Sıra önemli mi | `ORDER BY` isteyen görevde dolu |
| `base`, `dl` | Çözümün yazıldığı tür, izin verilen türler | `tsql` |
| `check` | Tablo değiştiren görevde son durumu okuyan sorgu (160 görev) | `SELECT * FROM products` |
| `must`, `mustNot` | Elle yazılmış yöntem kuralı (`must` 129 görevde) | `\bOFFSET\b` |
| `variants` | Göreve özel gizli veri (62 görev) | "sıfır satış yapan ürün eklendi" |
| `sinir` | Sınırın üstüne satır koyan gizli veri | "bazı ürünlerin fiyatı tam 500" |
| `plan` | Sorgu planı şartı (64 görev) | indeks taraması olmalı |

İlerleme kaydı tek bir JSON'dur: çözülen alıştırmalar (`ex`), biten dersler (`done`), puan, seri, tekrar takvimi. Sunucuda karşılığı yok; İlerlemem sayfasından dosyaya indirilir.

- **Kim yazıyor?** `kesit-kayit.js`. Bu dosya beş Kesit'te aynıdır, kaynağı ysfdurak.com deposunda `sablonlar/kesit-cekirdek/`. Beş mağazanın aynı kasayı kullanması gibi: kasa bir yerde onarılır, hepsinde düzelir. Kopyayı elle değiştirirsen `tests/kesit-cekirdek.cjs` durdurur. SQL'de ortak parça ince bir katmandır: bozuk kaydı koruyan `recovery.js` ve birleştirme kuralı yerinde duruyor.
- **Yer dolarsa:** Önce yarım taslaklar kayıttan çıkar, ilerleme yazılır ve ekranda söylenir. Beş Kesit aynı adresteki tek depoyu paylaşır (yaklaşık 5 milyon karakter).
- **Yedek hatırlatması:** 30 gündür yedek almayan kişiye sayfanın üstünde şerit çıkar; o sırada ana sayfadaki "İlerlemeni yedekle" kartı gösterilmez.
- **Tekrar:** 1, 3, 7, 16, 35 gün kuralı `kesit-tekrar.js` dosyasında. SQL'in kuralı ailenin kuralı oldu, burada davranış değişmedi. İki sekme açıkken bir sekmenin öbüründe yapılmış tekrarı geri alması düzeldi.

## 5. Teknoloji seçimleri

| Seçim | Neden | Elenen ve nedeni |
|---|---|---|
| **sql.js'in asm.js derlemesi** | WebAssembly'yi kapatan kurum tarayıcısında da açılır | wasm derlemesi: daha hızlı ama kapalı ortamda hiç açılmaz. Denetim betikleri hız için wasm kullanır |
| **SQLite + çeviri katmanı** | Tek motor, küçük dosya | Sunucuda gerçek veritabanları: barındırma parası, güvenlik, eş zamanlı kullanıcı sorunu |
| **PostgreSQL için PGlite yalnız denetimde** | Çözümleri gerçek PostgreSQL'le karşılaştırır | Öğrenciye PGlite vermek: indirme büyür, yalnız bir türü çözer |
| **Önceden kurulmuş veritabanı dosyası** | Üreteci telefonda çalıştırmak saniyeler sürüyordu | Her açılışta INSERT çalıştırmak |
| **Çatısız düz JavaScript** | Derleme adımı yok, dosya olduğu gibi yayınlanır | React ya da benzeri: derleme zinciri ve güncelleme yükü. Bedeli: `index.html` 2.400 satır |
| **localStorage** | Hesap ve sunucu gerekmez, kişisel veri toplanmaz | Hesaplı ilerleme: cihazlar arası eşitlenir ama KVKK, parola ve sunucu işi getirir |
| **Cloudflare Workers (statik)** | Trafik ücreti yok, tek alan adı altında beş Kesit | VPS: burada çalışacak program yok; bakım boşa gider |

## 6. Kod turu

### Akış 1: Cevap nasıl karşılaştırılıyor?

**Neden var:** İki sorgunun metni farklı, sonucu aynı olabilir. Karşılaştırma metne değil tabloya bakar.

`index.html` › `compare(u, s, ordered)` (kısaltıldı):

```js
if(u.values.length!==s.values.length) return {ok:false, why:'Beklenen '+s.values.length+' satır, senin sorgun '+u.values.length+' satır döndürdü. ...'};
const A=u.values.map(r=>r.map(norm).join('␟')), B=s.values.map(r=>r.map(norm).join('␟'));
const same=eq([...A].sort(),[...B].sort());
```

- `u` öğrencinin tablosu, `s` örnek çözümünki.
- Önce satır sayısı bakılır, çünkü en anlaşılır ipucu odur.
- Her satır tek bir metne çevrilir. `norm`, sayıyı iki basamağa yuvarlar; böylece 12.500000001 ile 12.5 eşit sayılır.
- Sıra istenmiyorsa iki liste de sıralanıp karşılaştırılır: palet üstündeki koliler aynı mı diye bakarken diziliş önemli değildir.

**Kontrol sorusu:** Neden sütun *adına* bakılmıyor? <details><summary>Cevap</summary>Öğrenci takma adı farklı yazmış olabilir; soru içeriği ölçüyor. Sütun sayısı ve değerler yeter.</details>

### Akış 2: Gizli kopya, "bugünkü veriye uyan" cevabı nasıl yakalar?

**Neden var:** `SELECT 28` bugünkü veride doğrudur ama soruyu çözmez.

`dialect.js` › `varyantGenel` üç kez şunu yapar: temiz bir kopya açar, görevin tablolarından satırların bir bölümünü siler (`rowid % 5 = 0` gibi), örnek çözümü ve cevabı bu kopyada yeniden çalıştırır. Örnek çözümün sonucu değişmiş, cevabınki değişmemişse cevap elle yazılmıştır.

**Yalnız silme yapılır.** Satır silmek veriyi tutarlı bırakır: "her siparişin müşterisi var" gibi bir gerçek bozulmaz. Bu yüzden genel denetim uydurma satır eklemez.

### Akış 3: Sınır denetimi (24 Aralık 2026)

**Neden var:** Soru "500 TL ve üzeri" diyor, veride tam 500'lük ürün yok. `price > 500` yazan yanlış cevap da aynı sonucu veriyor ve "Doğru" alıyordu. Silmek bunu yakalamaz; sınırın tam üstüne bir satır koymak gerekir.

**İçeride ne oluyor:** `sinir-senaryolari.js` her görev için küçük bir veri değişikliği tutar:

```js
"mantik#1": [[[23],">=","500","UPDATE OR IGNORE \"products\" SET \"price\" = 500 WHERE rowid % 3 = 1"]],
```

Sırasıyla: işaretin çözümdeki yeri, işaret, sınır, gizli kopyada yapılacak değişiklik. `dialect.js` › `sinirFail` karar verir:

```js
if (ctx.esit(u, s, e.ord)) { ayrildi = ayni = false; break; }
ayrildi = true; if (!ayni) { const k = kos(yol[2], yol[3], sql); ayni = !!k && ctx.esit(u, k, e.ord); }
```

- `u` öğrencinin, `s` örnek çözümün gizli kopyadaki sonucu. Eşitse iş biter: cevap doğru.
- Değilse üçüncü bir sorgu çalışır: örnek çözümün işareti bir kaydırılmış hâli (`>=` yerine `>`).
- Cevap ancak bu *kaydırılmış* sorguyla birebir aynıysa reddedilir.

**Karar ve sonucu:** İlk akla gelen kural "gizli kopyada farklıysa reddet" idi. Uygun değildi: eşitlikte başka satır seçen doğru cevap da düşerdi. İki şartı birden aramak haksız reddi neredeyse sıfırlar. Bedeli: sınırı başka biçimde yanlış yazan cevap geçebilir.

**Üretim:** Senaryolar elle yazılmaz. `araclar/denetim/sinir_uret.js` çözümleri okur, `ifade > sayı` kalıplarını bulur ve üç yol dener: sütunu sınıra eşitlemek, tarihi tam N gün geriye çekmek, satır silerek grup sayısını tam sınıra indirmek. Aynı `CASE` hem `SELECT`'te hem `GROUP BY`'da geçiyorsa ikisi tek hata sayılır.

### Akış 4: Yöntem şartı

`yontemSartlari(e)` soru metninde "X ile", "X kullanarak" ya da "X kullan" kalıbını arar. X büyük harfli bir SQL adıysa ve örnek çözüm onu kullanıyorsa cevapta da aranır. `#sehir` gibi geçici tablo adı geçiyorsa `CREATE TABLE #sehir` ya da `INTO #sehir` beklenir.

**Yanlış / doğru:** Metindeki adı olduğu gibi aramak uygun değildi: `RIGHT JOIN` ile `RIGHT OUTER JOIN` aynı komuttur, kitaptan çalışan kişi ikincisini yazınca reddediliyordu. Doğrusu `OUTER` sözcüğünü isteğe bağlı saymak:

```js
const yontemRe = ad => { const j = ad.match(/^(LEFT|RIGHT|FULL)(?:\s+OUTER)?\s+JOIN$/i); return j ? '\\b' + j[1] + '\\s+(?:OUTER\\s+)?JOIN\\b' : ...
```

### Akış 5: Telefonda uzun liste (24 Aralık 2026)

297 ders ve 602 görev düz liste olunca telefonda 53 ve 74 ekran boyu sürüyordu. `index.html` › `foldHTML` dar ekranda (en çok 760 px) her bölümü kapalı bir başlığa çevirir; başlıkta biten/toplam sayısı durur, yalnız kaldığın bölüm açık gelir. Arama yazılınca ya da konu seçilince liste düz açılır: sonuç kapalı bölümde kalsaydı "bulunamadı" sanılırdı. Bilgisayarda hiçbir şey değişmez. Elle açtığın bölüm `FOLD` içinde sayfa kapanana kadar tutulur, ilerleme kaydına yazılmaz.

### Öteki dosyalar

| Dosya | İşi |
|---|---|
| `dialect.js` › `runDialect` | Sorguyu seçilen türün kurallarıyla denetler, SQLite'a çevirir, çalıştırır. SQL Server için değişken, `IF`, `WHILE`, `TRY/CATCH` yorumlayan küçük bir motor içerir |
| `dialect.js` › `forward` | Örnek çözümü öğrencinin türünde göstermek için ters yönde çevirir |
| `c1.js` … `c46.js` | Dersler. Sonra yüklenen dosya öncekini düzeltebilir; `c35.js` ve `c43.js` düzeltme katmanıdır |
| `sw.js` | Çevrimdışı kopya. Önce ağa bakar, ağ yoksa son kopyayı verir |
| `ortak-gezinme.js` | Beş Kesit'te aynı dosya: "‹ Kesit" düğmesi ve kaldığın ders |

## 7. "Şunu değiştirmek istersem"

| İstek | Sıra |
|---|---|
| Yeni alıştırma | `c44.js` gibi son bir içerik dosyasına ekle → `FILTER='^ders$' node run.js` → sayı değiştiyse README, `index.html`, `en-tour.js` (`tests/sayilar.cjs` söyler) → `FILTER='^ders#' node sinir_uret.js` |
| Yeni içerik dosyası | `index.html` betik listesi **ve** `araclar/denetim/load.js` listesi, aynı sırayla |
| Veriyi değiştir | Üreteç dosyası → `node make_base.js` → `run.js`; ardından Kesit Power BI ve Kesit Python'daki ortak veri |
| Yöntem şartını bir görevde kapat | Göreve `yontemSerbest: true` |
| Sınır senaryosunu bir görevde kapat | `araclar/denetim/sinir_serbest.json` içine gerekçesiyle yaz, üreteci yeniden çalıştır |
| Sayfa içi betiği değiştir | `node tools/csp-ozet.mjs --yaz index.html`; yapılmazsa uygulama hiç açılmaz |
| Yayındaki dosyayı değiştir | `sw.js` › `CACHE` sayısını artır, `release-manifest.json` özetlerini yenile |

## 8. Yayın

1. Değişiklik `kaynak` dalına PR ile girer. CI çözümleri ve kuralları denetler.
2. Yalnız site dosyaları `main` dalına ikinci bir PR ile alınır (liste: `NASIL.md` › Yayına alma). Belgeler ve `araclar/` gitmez.
3. `main` birleşince Cloudflare, `tools/cloudflare-paket.mjs` ile `dist/sql/` klasörünü kurar ve `kesit.ysfdurak.com/sql/` altında yayınlar.
4. GitHub Pages açık kalır: eski adresten gelenleri yönlendirir, ilerlemelerini taşır (`tasima.js`).

Kurumlar için sürüm paketi ayrıdır: kullanım ölçümü çıkarılmış bir zip, herhangi bir web sunucusuna kopyalanır (`KURULUM.md`).

## 9. Testler

| Test | Neyi korur | Nerede koşar |
|---|---|---|
| `run.js` | Her çözüm, izin verilen her SQL türünde çalışır ve kendi kurallarını geçer | `sql-kontrol.yml` |
| `alternatif.js` | Elle yazılmış yanlışlar reddedilir, farklı yazılmış doğrular geçer | `sql-kontrol.yml` |
| `sabit_tara.js`, `sabit_regresyon.js` | Sonucu elle yazan cevap geçemez | `sql-kontrol.yml` |
| `sinir_denetle.js` | İşareti bir kaydırılmış cevap reddedilir; çözümün `NOT (...)` ve ters yazımları, öteki türlerdeki karşılıkları geçer | `sql-kontrol.yml` |
| `tests/yontem-sarti.cjs` | Yöntem şartı kendi çözümünü reddetmez; `OUTER` isteğe bağlı; geçici tablo aranır | `progress-quality.yml` |
| `tests/sinir-verisi.cjs` | Maaş, izin ve son fiyat sınırlarında gerçek satır var | `progress-quality.yml` |
| `tests/soru-denetimi.cjs` | Konuyu bilmeyen biri şıkların biçiminden cevabı bulamaz | `progress-quality.yml` |
| `tests/tarayici_on_test.py` | İki sekme, geri alma, bozuk yedek, yanlış yöntem, sınır, sekme adı, telefonda liste boyu (gerçek tarayıcı) | İki dalda da |
| `tests/kayit_test.py` | Önceki yayının dolu kaydı (817 alıştırma) ve yedeği eksiksiz açılır, tekrar kuralı, dolu depo, iki sekme, yedek hatırlatması | İki dalda da |
| `tests/kesit-cekirdek.cjs` | Ortak kayıt ve tekrar dosyaları kaynakla aynı | İki dalda da |
| `tests/ekran/` | 12 ekran telefonda ve bilgisayarda; taşma, sayı eşitliği, dil | İki dalda da |
| `oracle-denetim.yml` | Çözümler gerçek Oracle'da | Elle ya da `dialect.js` değişince |

> **Burada bir test daha yapalım:** BigQuery yazımı gerçek sunucuda hiç denenmedi **[doğrulanacak]**. Google'ın ücretsiz deneme alanında beş görevlik bir örneklem yeter.

### Ölçülmüş sayılar

| Ne | Sonuç | Kaynak |
|---|---|---|
| Çözümlerin toplu denetimi | 2.119 çözüm, 10.425 çalıştırma, reddedilen çözüm yok | `run.js`, 24 Aralık 2026 |
| Sınır denetimi | 106 görevde 120 kaydırılmış cevap reddedildi; 869 doğru yazım geçti | `sinir_denetle.js`, 24 Aralık 2026 |
| Sınırı denetlenemeyen karşılaştırma | 114 | `sinir_kapsam.json` |
| Gerçek PostgreSQL ve MySQL | 1.738 / 1.738 ve 1.726 / 1.726 aynı | `README.md`, Kasım 2026 |
| Gerçek Oracle | 1.772 / 1.773 aynı | `README.md`, Kasım 2026 |
| Gerçek SQL Server 2019 | 1.917 çözümün 1.865'i aynı; kalanlar ortam ve sürüm farkı | `README.md`, Kasım 2026 |
| İndirilen dosya | motor 1,3 MB, veritabanı yaklaşık 10 MB; ana sayfada ikisi de inmez | dosya boyutları |
| Konuyu bilmeyen çözücü | %33 (şans %25) | `tests/soru-denetimi.cjs`, 24 Aralık 2026 |

## 10. Sorun giderme ve sınırlar

| Belirti | Olası neden | Ne yapmalı |
|---|---|---|
| "yükleniyor" yazısında kalıyor | Satır içi betik değişti, CSP özeti eski | `node tools/csp-ozet.mjs index.html` |
| Yeni ders ekranda var, denetimde yok | `load.js` listesine eklenmemiş | İki listeyi karşılaştır |
| Doğru cevap "yöntem eksik" diyor | Metindeki yöntem adı fazla geniş yorumlandı | Metni düzelt ya da `yontemSerbest` |
| Doğru cevap "Sınır değerinde sonuç değişiyor" diyor | Soru sınırı açık söylemiyor | Önce metni netleştir; olmuyorsa `sinir_serbest.json` |
| Sekme dondu | Çok büyük çapraz birleştirme | Sekmeyi kapat, yeniden aç; ilerleme durur |
| `manifest.cjs` kırmızı | Dosya değişti, özet yenilenmedi | `release-manifest.json` özetlerini yenile |

**Bilinen sınırlar**

- Motor SQLite'tır; kilit, eş zamanlılık ve gerçek sistem görünümleri yoktur.
- Sınır denetimi yalnız *sayı* sınırına bakar. Tarih sınırında (`>= '2024-11-01'` yerine `>`) kaydırılmış cevap birçok görevde hâlâ geçer.
- Üretecin sınıra veri koyamadığı karşılaştırmalar `araclar/denetim/sinir_kapsam.json` içinde açıkça durur.
- Durdur düğmesi yok (2. bölüm).

**Ya şöyle olsaydı?** *Bin kişi aynı anda gelirse:* sorgular kullanıcı bilgisayarında çalıştığı için bizde yük artmaz; yalnız 10 MB'lık dosya daha çok iner. *Hesap eklenseydi:* sunucu, parola, KVKK aydınlatması ve yedek işi gelirdi. *SQLite kapansaydı:* dosyalar depoda gömülü, çalışmaya devam eder.

## 11. Mülakat soruları

1. **Beş SQL türünü tek motorla nasıl destekliyorsun?** Yazım SQLite'a çevriliyor; harmanlama, tamsayı bölmesi, hata iletisi gibi farklar taklit ediliyor. Taklidin doğruluğunu gerçek sunucularla karşılaştırdık; PostgreSQL ve MySQL'de fark kalmadı, Oracle'da bir görev kaldı ve o Oracle'ın kendi hatası.
2. **Öğrenci sonucu ezbere yazarsa?** Gizli kopyada bazı satırlar silinip iki sorgu yeniden çalıştırılıyor. Sabit sonuç değişmediği için düşüyor.
3. **`>` ile `>=` farkını nasıl yakalıyorsun?** Gizli kopyada sınırın tam üstüne satır koyuyoruz. Cevap, işareti bir kaydırılmış çözümle birebir aynıysa reddediliyor. Yalnız "farklı" olması yetmiyor.
4. **Neden bu kadar temkinli?** Yanlışı kabul edersek öğrenci bir şey kaçırır. Doğruyu reddedersek araca güvenmez ve bırakır.
5. **Kodu yapay zekâ yazdıysa sen ne yaptın?** Ürünü, seviye yapısını, öğrenme yollarını ve veri senaryolarını kurguladım; yöntem şartı ve sınır verisi gibi kuralları ben koydum. README'de yapay zekâ kullanımı açıkça yazıyor.
6. **En zayıf yeri neresi?** Büyük tek dosyalar (`dialect.js`, `index.html`) ve ana iş parçacığında çalışan motor. Bugün başlasam motoru baştan Web Worker'a koyardım; Kesit Python öyle yapıyor.
7. **Neden React yok?** Derleme adımı olmadan dosyayı koyup yayınlamak istedim. Bedeli, arayüzün tek dosyada büyümesi.
8. **Lisans neden açık kaynak değil?** PolyForm Shield kurum içi kullanımı serbest bırakır, satmayı ve rakip ürün yapmayı izne bağlar.

## 12. Kendini test et

<details><summary>Neden gizli kopyada satır eklemek yerine silmek tercih edildi?</summary>Silmek verinin iç tutarlılığını bozmaz; uydurma satır, geçerli bir cevabın dayandığı gerçeği bozabilir. Sınır denetimi veri değiştirdiği için ikinci bir şart daha arar.</details>

<details><summary>Bir öğrenci "RIGHT OUTER JOIN" yazdı, görev "RIGHT JOIN ile" diyor. Ne olur?</summary>Kabul edilir. 24 Aralık 2026'dan önce reddediliyordu.</details>

<details><summary>`index.html`'e bir satır ekledin, site açılmıyor. İlk bakacağın yer?</summary>CSP özeti. Tarayıcı, özeti tutmayan satır içi betiği çalıştırmaz.</details>

<details><summary>`kaynak` ile `main` arasındaki fark ne?</summary>`kaynak` site + denetim araçları + belgeler; `main` yalnız yayınlanan dosyalar ve üretilen ders sayfaları.</details>

## 13. Elle alıştırma

**Kod (15 dk):** `c44.js` içinde `tarih` dersine bir görev ekle: "2023'te kayıt olan müşteri sayısı". Sonra `cd araclar/denetim && FILTER='^tarih$' node run.js`.

**Bozarak öğren:** Yerel kopyada `dialect.js` › `SINIR_TERS` içinde `'>': '>='` yerine `'>': '>'` yaz, `FILTER='^mantik#' node sinir_denetle.js` çalıştır. Beklenen: `YANLIS_GECEN`. Geri al.

**5 dakikalık demo:** (1) `mantik` dersinin ilk görevinde `price > 500` yaz, sınır iletisini göster. (2) `>=` yap, doğru olsun. (3) Aynı görevi başka bir SQL türünde göster. (4) Sabit sonuç yaz, reddedilsin. (5) Dersin görev kâğıdını indir.

**Kendi cümlenle anlat:** gizli kopya, sınır denetimi, yöntem şartı, iki dallı yayın.

## 14. Kavram sözlüğü

| Terim | Sade anlamı |
|---|---|
| **Çeviri katmanı (lehçe)** | Aynı isteği başka bir SQL türünün yazımına çeviren kod; iki depo arasında ürün kodu eşleme tablosu gibi |
| **Harmanlama (collation)** | Harflerin sıralama ve eşitlik kuralı; "i" ile "İ" aynı mı sorusunun cevabı |
| **Gizli kopya (varyant)** | Cevabın yeniden denendiği, öğrencinin görmediği değiştirilmiş veri |
| **Sınır değeri** | Kuralın tam üstündeki değer; "en az 20" kuralında 20 |
| **CSP** | Tarayıcıya "yalnız şu betikleri çalıştır" diyen kural |
| **Özet (hash)** | Dosyanın parmak izi; bir harf değişse değişir |
| **Service worker** | Siteyi çevrimdışı da açabilen, tarayıcıda duran küçük aracı |
| **asm.js / WebAssembly** | C ile yazılmış programı tarayıcıda çalıştırmanın eski ve yeni yolu |
| **Sorgu planı** | Veritabanının satırlara hangi yoldan ulaştığı; toplama rotası gibi |
| **Tohumlu üreteç** | Her seferinde aynı "rastgele" veriyi üreten kod |

## 15. Ortak gezinme (24 Aralık 2026, kullanıcı kararı)

Sol üstte "‹ Kesit", her dersin sonunda Önceki/Sonraki. Kaldığın ders `kesit.son.sql` anahtarına yazılır; Kesit ana sayfasındaki kart o dersi açar. Kayıt sayfa kapanırken ya da gizlenirken yapılır: her tıklamada yazmak gereksiz, yalnız kapanışa güvenmek telefonda kayıp demekti. Anahtar ilerleme kaydından ayrıdır; bozulursa yalnız kart sadeleşir. Uygulama başka bir adreste kuruluysa düğme gizlenir, kullanıcı kurum ağının dışına çıkmaz.

## 16. Değişiklik günlüğü

| Tarih | Değişiklik |
|---|---|
| 2026-11-08 | Sabit sonuç düzeltmesi (`c43.js`): 70 görevde elle yazılmış sonuç geçiyordu |
| 2026-11-21 | Gerçek SQL Server 2019, PostgreSQL 15 ve MySQL 9.7 denetimi |
| 2026-11-23 | Gerçek Oracle denetimi |
| 2026-11-27 | Kendi veritabanında çalış paketleri, görev kâğıdı, 57 yeni görev, bu rehberin ilk hâli |
| 2026-11-28 | Anadolu Market paketi Windows'ta SQL Server'a kuruldu, satır sayıları tuttu |
| 2026-12-19 | Yöntem şartı ve sınır verisi kararları |
| 2026-12-21 | SQL Server bulanık eşleme görevleri, `variant-json` dersi |
| 2026-12-22 | Dosya tarihi cihazın gününe göre (gece 00.00–03.00 arası bir önceki gün yazılıyordu) |
| 2026-12-24 | Ortak gezinme |
| 2026-12-24 | Sınır denetimi, `OUTER` isteğe bağlı, "X kullan" ve geçici tablo şartı, sekmede ders adı; bu belge `PROJE_REHBERI.md` yerine `PROJE.md` oldu ve baştan yazıldı |
| 2026-12-24 | Telefonda Dersler ve Pratik listesi bölümlere katlanıyor (53 → 7, 74 → 8 ekran boyu); `lag-lead` 5. görevin çözümü metindeki gibi teslimleri sayıyor |
| 2026-12-24 | Ortak kayıt ve tekrar parçası, 30 günlük yedek hatırlatması, iki sekmede tekrar kaybı düzeldi; Pratik'teki "Merdiven" kutusu iç boşluk aldı. Ders: kayıt kodunu değiştirmeden önce yayındaki sürümün kendi koduyla dolu bir kayıt yazdırıldı ve yeni sürümde alan alan karşılaştırıldı |
