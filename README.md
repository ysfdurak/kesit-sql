# Kesit SQL

**Sıfırdan ileri seviyeye Türkçe SQL eğitimi. Kurulum yok, hesap yok.** Tarayıcında çalışan bir SQL veritabanıyla öğrenirsin; yazdığın her sorgu anında denetlenir.

**Dene:** https://kesit.ysfdurak.com/sql/

![Alıştırma ekranı](ekran/alistirma.png)

## Neler var?
- **296 ders, 2.009 alıştırma, 602 pratik görevi.** İlk sorgudan pencere fonksiyonlarına, sorgu optimizasyonuna, veri ambarına ve mülakat kalıplarına kadar.
- **Beş SQL türü ve BigQuery modülü:** SQL Server, PostgreSQL, MySQL, Oracle ve SQLite. Her sorgu seçtiğin türün yazımıyla gösterilir, alıştırmalar o türün kurallarına göre (harmanlama dahil) denetlenir. BigQuery kendi modülünde ve Google Data Analytics hazırlığında alıştırılır; diğer derslerde yazılışı okunmak için gösterilir.
- **Altı hayali veri seti:** e-ticaret, banka, havayolu, yemek teslimatı, insan kaynakları ve 116.517 yolculukluk bisiklet paylaşımı. Ayrıca operasyon ve güvenlik dersleri için kurgusal bir sorgu ve erişim günlüğü.
- **Kendi veritabanında çalış:** her veri seti SQL Server, PostgreSQL, MySQL ve Oracle kurulum betiği ile hazır SQLite dosyası olarak indirilir (`veri/`). Her dersin konu sayfasında o dersin görev kâğıdı (beklenen sonuç tablolarıyla) seçtiğin SQL türünde iner.
- **21 öğrenme yolu:** 9 rol yolu (veri analisti, BT iş analisti, veri mühendisi, veri bilimci, iş zekâsı, DBA, backend, SQL Server, SQL temelleri), 9 konu yolu (Sorgu Optimizasyonu, SQL Server Operasyon ve Güvenlik dahil) ve 3 sertifika hazırlık yolu.
- **SQL Arena:** gizli testli meydan okumalar, SQL dedektif vakaları, sonuç tahmini, sorgu bulmacaları ve haftalık turnuva.
- Seviye testi, sınavlar, aralıklı tekrar, sorgu editörü ve tamamlama belgesi.

| Karşılama | Veri setleri | SQL dedektif |
|---|---|---|
| ![](ekran/karsilama.png) | ![](ekran/veri-seti.png) | ![](ekran/dedektif.png) |

## Nasıl çalışıyor?
- Sunucu yok: SQLite, [sql.js](https://github.com/sql-js/sql.js) ile tarayıcıda çalışıyor. Diğer SQL türlerinin yazımı bir çeviri katmanıyla SQLite'ta taklit ediliyor; yazım kuralları, sık hata mesajları ve belirli davranış farkları denetleniyor.
- İlerleme yalnızca kullanıcının tarayıcısında saklanıyor; Profil sayfasından dosyaya kaydedilip başka cihazda yüklenebiliyor. Kişisel veri toplanmıyor.
- Dış bağımlılık yok: SQL motoru ve yazı tipleri sitenin içinde. Bir ders ya da alıştırma bir kez açıldıktan sonra site internet yokken de çalışıyor.
- Hızlı ilk açılış: SQL motoru (1,3 MB) ve örnek veritabanı (≈10 MB) ana sayfada indirilmez; ana sayfadan başka bir ekrana geçildiği anda yüklenir (yarım saniye civarı). Yalnızca göz atan ziyaretçi 10 MB indirmez.
- Bir öğrenme yolunu bitirenler tamamlama belgesi oluşturabiliyor. Belge tarayıcıda üretilir, doğrulanabilir değildir ve resmî bir sertifika yerine geçmez.

## Nasıl doğrulandı?
- Alıştırma ve Arena çözümleri otomatik denetimle **taklit katmanında** her SQL türünde çalıştırılıyor.
- **PostgreSQL için gerçek motorda** (PGlite, WASM) ayrıca çalıştırılıyor; veri değiştiren görevler ve bisiklet tabloları dahil.
- Sorgu Optimizasyonu derslerindeki PostgreSQL plan çıktıları PGlite ile üretildi, alıştırmaların plan denetimi SQLite planına bakar. Yavaş cevap, sonuç doğru olsa da reddedilir.
- **Gerçek sunucu karşılaştırması:** bütün çözümler SQL Server 2019 (Turkish_CI_AS ve SQL_Latin1_General_CP1_CI_AS), PostgreSQL 15 (C ve Turkish), MySQL 9.7 (utf8mb4_0900_ai_ci ve utf8mb4_tr_0900_ai_ci) ve Oracle Database 23.26 Free üzerinde çalıştırılıp taklit katmanıyla karşılaştırıldı. PostgreSQL 1.738/1.738, MySQL 1.726/1.726, Oracle 1.772/1.773 aynı (kalan tek madde Oracle'ın kendi iyileştirici hatası, NASIL.md 5a-3); SQL Server'da 1.917 çözümden 1.865'i aynı, kalanlar sunucu ortamı (sistem görünümleri, yedek geçmişi), sürüm (2019'da olmayan REGEXP işlevleri) ve test düzeneğinden kaynaklanıyor.
- BigQuery gerçek sunucuda henüz sınanmadı; bu türle ilgili anlatımlar belgelere ve taklit katmanına dayanıyor. Oracle karşılaştırması GitHub Actions'taki **Gerçek Oracle denetimi** iş akışıyla yeniden çalıştırılabilir.
- Denetim betikleri ve komutları `kaynak` dalındaki `araclar/denetim/` ile `NASIL.md` içinde.

## Nasıl yapıldı?
Ürünü, seviye yapısını, öğrenme yollarını ve veri senaryolarını ben kurguladım. Kodun ve içeriğin önemli bölümü yapay zekâ (Claude) ile yazıldı; kalite otomatik denetimlerle sınandı. Site `main` dalından yayınlanır, derleme betikleri ve denetim araçları [`kaynak`](https://github.com/ysfdurak/kesit-sql/tree/kaynak) dalındadır.

## Geri bildirim
Her dersin başlığında **Geri bildirim** bağlantısı var; bu deponun [Issues](https://github.com/ysfdurak/kesit-sql/issues) sayfasını ders bilgisiyle açar.

## Uçtan uca vaka: depo toplama süresi
Dört Kesit uygulaması tek bir iş sorusunda birleşir: Anadolu Market Gebze deposunda raf düzeni değişti; toplama süresi kısaldı mı, kısaldıysa yaymaya yeter mi? SQL → Python → Power BI → İstatistik. Her adım öncekinin beklenen çıktısıyla başlar ve sonrakini açar; ilerleme tarayıcıda `kesit.vaka.depo` anahtarında ortaktır.

- Bu uygulamadaki adım: [/sql/vaka/depo/](https://kesit.ysfdurak.com/sql/vaka/depo/). 1. adım: ham el terminali kayıtlarını `toplama_temiz` görünümüne indir ve düzene göre özetle. Sayfa sitedeki sql.js ile çalışır; çözüm `tests/vaka-depo.cjs` ile CI'da denetlenir.
- Veri ve sayfa üreteci: [ysfdurak.github.io › vaka/depo-kaynak](https://github.com/ysfdurak/ysfdurak.github.io/tree/main/vaka/depo-kaynak). Sayfayı elle düzenleme; üreteçte değiştirip dört depoya yeniden yaz.


## Kardeş projeler
Aynı mantıkla hazırlanmış diğer eğitimler: **[Kesit Power BI](https://kesit.ysfdurak.com/powerbi/)**, **[Kesit Python](https://kesit.ysfdurak.com/python/)**, **[Kesit İstatistik](https://kesit.ysfdurak.com/istatistik/)** ve **[Kesit Excel](https://kesit.ysfdurak.com/excel/)**. Kesit İstatistik aynı veri setleriyle istatistik vakaları içerir.

## Sorumluluk notu
Ücretsiz, ticari olmayan bir eğitim ve portföy projesidir; içerik “olduğu gibi” sunulur. Veri setlerindeki tüm şirketler, kişiler ve kayıtlar hayalidir. Sertifika denemeleri ilgili kurumların resmî sınavları değildir.

## Lisans
- Uygulama kodu: [PolyForm Shield 1.0.0](LICENSE.md). Kişiler, okullar ve şirketler kendi işlerinde ücretsiz kullanabilir; satmak ya da rakip ürün yapmak yazılı izin gerektirir.
- Ders içerikleri ve veri setleri: kodla aynı lisans, [PolyForm Shield 1.0.0](LICENSE.md) (özet: [LICENSE-ICERIK.md](LICENSE-ICERIK.md))
- Açık kaynak bileşenler: [sql.js](https://github.com/sql-js/sql.js) (MIT), Bricolage Grotesque, IBM Plex Sans ve JetBrains Mono yazı tipleri (SIL Open Font License; lisans metinleri `vendor/fonts/` klasöründe). Denetimde: [PGlite](https://github.com/electric-sql/pglite) (Apache 2.0 / PostgreSQL), Playwright (Apache 2.0).
- Ürün ve marka adları sahiplerine aittir.

Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: kurulumda yardımcı olabilir, kurumunuza özel ihtiyaçları birlikte değerlendirebiliriz. İletişim: iletisim@ysfdurak.com

**English:** the app code is released under [PolyForm Shield 1.0.0](LICENSE.md): individuals, schools and companies may use, change and self-host the app and its content for free; selling them or offering a competing product needs written permission. Lesson content and datasets are under the same licence. Contact: contact@ysfdurak.com

## Kurumda kurulum

Tarayıcıda çalışır; kurum ağındaki herhangi bir web sunucusuna (IIS, nginx) kopyalanması yeter, sunucu programı ya da
veritabanı gerekmez. Kurum paketinde kullanım ölçümü yoktur. Adımlar ve BT için "veri nerede, dışarıya ne gider"
tablosu: [KURULUM.md](KURULUM.md) · paketler: [Sürümler](https://github.com/ysfdurak/kesit-sql/releases).
Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: iletisim@ysfdurak.com

**Organisation install:** runs in the browser; copy the release package to any internal web server. See
[KURULUM.md](KURULUM.md) (English summary at the end).
