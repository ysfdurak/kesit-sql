/* Kesit SQL içerik 46 (21 Aralık 2026, Güncellik Radarı).
   1. metin-benzerlik: SQL Server bulanık eşleme fonksiyonları (EDIT_DISTANCE, JARO_WINKLER_SIMILARITY) 17 Kasım 2026'da
      GA oldu (SQL Server 2025 CU11+, Azure SQL Database/Managed Instance, Fabric SQL). Konu metni c6.js'te; burada üç
      alıştırma dersin SONUNA eklenir (alıştırma kimlikleri 1 tabanlı sıra olduğu için mevcut ilerleme kaymaz).
      Motor T-SQL'de dört fonksiyonu taklit eder (dialect.js › tedit_, tjw_sim_). PostgreSQL alıştırması levenshtein ile.
   2. Yeni ders variant-json (Modern SQL): DuckDB 2.0 LTS (21 Ekim 2026) VARIANT türü ve tetikleyiciler.
      Motor DuckDB çalıştırmaz; kutular salt okunur, alıştırmalar kod okuma (çoktan seçmeli).
   Kaynaklar: devblogs.microsoft.com/azure-sql/fuzzy-string-matching-is-now-generally-available-across-microsoft-sql/,
   learn.microsoft.com/sql/t-sql/functions/edit-distance-transact-sql (ve diğer üçü),
   duckdb.org/2026/10/21/announcing-duckdb-200, duckdb.org/release_calendar.html, duckdb.org/docs/2.0/sql/data_types/variant,
   duckdb.org/docs/2.0/sql/statements/create_trigger (21 Aralık 2026'da açılıp doğrulandı). */
(function () {
const L = window.SQLP_LESSONS = window.SQLP_LESSONS || [];
const bul = id => { const l = L.find(x => x.id === id); if (!l && window.console) console.warn('c46: ders yok', id); return l; };
const exEkle = (id, ex) => { const l = bul(id); if (l) l.ex = (l.ex || []).concat(ex); };
const mc = (q, o, a, why) => ({ t: 'mc', q: '<p>' + q + '</p>', o, a, why });

/* ---------- 1. metin-benzerlik: üç alıştırma (8, 9, 10) ---------- */
exEkle('metin-benzerlik', [
  { t: 'sql', base: 'tsql', dl: ['tsql'], ord: true,
    q: '<p>Olası mükerrer kayıtlar: <code>raw_signups</code> tablosunda aynı satır birden çok kez yüklenmiş; önce her <code>id</code> için tek satır al (<code>DISTINCT id, TRIM(full_name)</code>). Sonra farklı <code>id</code>\'li kayıt çiftlerinden, kırpılmış adları arasındaki mesafe <code>EDIT_DISTANCE</code> ile en çok 2 olanları getir: <code>id_a</code>, <code>id_b</code>, <code>ad_a</code>, <code>ad_b</code>, <code>mesafe</code>. Her çift bir kez (<code>id_a &lt; id_b</code>); mesafeye, sonra <code>id_a</code> ve <code>id_b</code>\'ye göre sırala.</p>',
    sol: "WITH k AS (SELECT DISTINCT id, TRIM(full_name) AS ad FROM raw_signups)\nSELECT a.id AS id_a, b.id AS id_b, a.ad AS ad_a, b.ad AS ad_b, EDIT_DISTANCE(a.ad, b.ad) AS mesafe\nFROM k a JOIN k b ON a.id < b.id\nWHERE EDIT_DISTANCE(a.ad, b.ad, 2) <= 2\nORDER BY mesafe, id_a, id_b;",
    hint: 'Önce CTE ile id başına tek satır, sonra tabloyu kendisiyle <code>a.id &lt; b.id</code> koşuluyla birleştir. Turkish_CI_AS harmanlamasında büyük/küçük harf fark etmez: "can kaya" ile "Can Kaya" arası 0. WHERE\'de üçüncü argüman (<code>EDIT_DISTANCE(a.ad, b.ad, 2)</code>) eşiği aşınca hesabı erken bırakır. Çıkan çiftler <b>aday</b>dır: "Buse Kaya" ile "Buse Kara" iki ayrı kişi olabilir.' },
  { t: 'sql', base: 'tsql', dl: ['tsql'], ord: true,
    q: '<p>Tedarikçi adı eşleştirme: Lezzet Kurye\'ye gelen bir faturada tedarikçi (restoran) adı Türkçe harfleri kaybolmuş biçimde <b>Burger Garaji</b> okunmuş. <code>lk_restaurants</code> içinde adı bu metne <code>JARO_WINKLER_SIMILARITY</code> ile en az <b>90</b> benzeyen restoranları getir: <code>restaurant_id</code>, <code>name</code>, <code>benzerlik</code>. Benzerliğe göre azalan sırala.</p>',
    sol: "SELECT restaurant_id, name, JARO_WINKLER_SIMILARITY(name, N'Burger Garaji') AS benzerlik\nFROM lk_restaurants\nWHERE JARO_WINKLER_SIMILARITY(name, N'Burger Garaji') >= 90\nORDER BY benzerlik DESC;",
    hint: 'Puan 0–100 arası tamsayıdır; koşulu WHERE\'de aynı ifadeyle yaz. Eşiği 85\'e indirip yeniden çalıştır: "Burger Sokağı" da listeye girer, çünkü Jaro-Winkler ortak başlangıcı (Burger ) ödüllendirir. Eşik kendi verinde denenerek seçilir.' },
  { t: 'sql', base: 'pg', dl: ['pg'], ord: true,
    q: '<p>PostgreSQL karşılığı: SQL Server\'daki <code>EDIT_DISTANCE</code> yerine PostgreSQL\'de <code>levenshtein</code> ile çalış. Yalnız <b>aynı şehirdeki</b> müşterileri karşılaştırarak (<code>customers</code>), ad soyadları (<code>first_name || \' \' || last_name</code>) arasındaki mesafe en çok 2 olan çiftleri getir: <code>id_a</code>, <code>id_b</code>, <code>ad_a</code>, <code>ad_b</code>, <code>mesafe</code>. Her çift bir kez; mesafeye, sonra <code>id_a</code>\'ya göre sırala.</p>',
    sol: "CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;\nSELECT a.customer_id AS id_a, b.customer_id AS id_b,\n       a.first_name || ' ' || a.last_name AS ad_a,\n       b.first_name || ' ' || b.last_name AS ad_b,\n       levenshtein(a.first_name || ' ' || a.last_name, b.first_name || ' ' || b.last_name) AS mesafe\nFROM customers a\nJOIN customers b ON b.city = a.city AND a.customer_id < b.customer_id\nWHERE levenshtein(a.first_name || ' ' || a.last_name, b.first_name || ' ' || b.last_name) <= 2\nORDER BY mesafe, id_a;",
    hint: 'levenshtein fuzzystrmatch eklentisindedir: önce <code>CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;</code>. Şehir eşitliği karşılaştırılacak çift sayısını küçültür (gruplama, "blocking"). PostgreSQL\'de eşitlik büyük/küçük harfe duyarlıdır; dağınık veride iki tarafa <code>lower()</code> uygulanır. levenshtein yan yana iki harfin yer değiştirmesini 2 sayar, SQL Server\'ın EDIT_DISTANCE\'ı 1.' }
]);

/* ---------- 2. Yeni ders: VARIANT ile JSON (DuckDB 2.0) ---------- */
const i = L.findIndex(l => l.id === 'json');
L.splice(i < 0 ? L.length : i + 1, 0, {
  id: 'variant-json', lv: 'C2', mod: 'Modern SQL', min: 12,
  title: 'Yarı yapılandırılmış veri: VARIANT ile JSON',
  sum: 'DuckDB 2.0\'ın VARIANT türü, JSON metniyle farkı ve tetikleyiciyle denetim tablosu.',
  body: `
<h2>Her satırı başka biçimde olan veri</h2>
<p>Web ve uygulama olay kayıtları (tıklama, sepete ekleme, ödeme) çoğu zaman JSON gelir ve her olay türünün alanları farklıdır. Bunu saklamanın iki yolu var: JSON <b>metni</b> olarak (her sorguda metin yeniden ayrıştırılır) ya da türü bilinen <b>ikili</b> bir biçimde. <a href="#ders-json">SQL ile JSON verisi</a> dersi birinci yolu anlattı; bu ders ikincisini DuckDB üzerinden anlatıyor.</p>
<div class="note"><b>Bu uygulamada çalışmaz</b>Buradaki motor SQLite'tır; DuckDB yazımı çalışmaz. Kutular salt okunurdur, kendi DuckDB 2.0 kurulumunda (ya da tarayıcıdaki DuckDB kabuğunda) denersin. Alıştırmalar kod okumadır.</div>
<h2>DuckDB 2.0 LTS</h2>
<p>DuckDB 2.0.0 21 Ekim 2026'da, ilk yama sürümü 2.0.1 20 Kasım 2026'da çıktı. 2.0 uzun destekli (LTS) sürümdür, desteği en az Ekim 2027'ye kadar sürer. Önceki LTS olan <b>1.4'ün desteği 17 Kasım 2026'da bitti</b>; 1.5'in desteği Mart 2027'ye uzatıldı. Yükseltmeden önce bil: 2.0'ın yazdığı veritabanı dosyasını 2.0'dan eski sürümler okuyamaz (2.0 eski dosyaları okumaya ve yazmaya devam eder).</p>
<h2>VARIANT: her değer kendi türünü taşır</h2>
<p><code>VARIANT</code> sütunu her satırda farklı biçimde veri tutabilir, ama JSON gibi metin değildir: her değer türüyle birlikte ikili olarak saklanır. DuckDB 2.0 verideki ortak yapıyı bulup alanları ayrı, türlü sütunlar gibi saklar (<i>shredding</i>); bu yüzden JSON metnine göre daha iyi sıkışır ve hızlı taranır. JSON metni önce <code>JSON</code>'a, sonra <code>VARIANT</code>'a çevrilir:</p>
<pre class="code" data-norun>CREATE TABLE olay_ham (id INTEGER, kayit VARCHAR);   -- uygulamadan gelen JSON metni
INSERT INTO olay_ham VALUES
  (1, '{"tur": "tiklama", "kullanici": {"id": 42}, "sayfa": "/sepet"}'),
  (2, '{"tur": "odeme", "kullanici": {"id": 7}, "tutar": 349.90}');

CREATE TABLE olay AS
SELECT id, kayit::JSON::VARIANT AS v FROM olay_ham;

SELECT id,
       v.tur                 AS tur,          -- nokta ile alan
       v.kullanici.id        AS kullanici_id, -- iç içe alan
       variant_typeof(v)     AS yapi          -- OBJECT(kullanici, sayfa, tur) ...
FROM olay;</pre>
<ul>
<li>Alan okumanın iki yolu var: nokta (<code>v.kullanici.id</code>) ya da <code>variant_extract(v, 'kullanici')</code>. Sonuç yine <code>VARIANT</code>'tır; hesaba sokmadan önce türe çevir (<code>v.tutar::DECIMAL(10,2)</code>).</li>
<li><code>variant_typeof(v)</code> o satırdaki değerin türünü söyler: <code>INT32</code>, <code>VARCHAR</code>, <code>ARRAY(3)</code>, <code>OBJECT(...)</code>.</li>
<li>Nesne anahtarları sıralı saklanır: <code>{'name': 'Alice', 'age': 30}</code> geri <code>{'age': 30, 'name': Alice}</code> diye döner. Anahtar sırasına güvenen kod yazma.</li>
<li>Parquet dosyasında da VARIANT okunur ve yazılır; Snowflake'in VARIANT'lı Parquet dosyaları da okunur.</li>
</ul>
<table>
<tr><th></th><th>JSON metni (<code>JSON</code> / <code>VARCHAR</code>)</th><th><code>VARIANT</code></th></tr>
<tr><td>Saklama</td><td>Metin; her sorguda ayrıştırılır</td><td>İkili, her değer türüyle; ortak alanlar ayrı sütun gibi</td></tr>
<tr><td>Alan okuma</td><td><code>kayit-&gt;&gt;'$.tur'</code>, <code>json_extract</code></td><td><code>v.tur</code>, <code>variant_extract</code></td></tr>
<tr><td>Tür bilgisi</td><td>Yok; sayı da metin içinde</td><td>Değerle birlikte (<code>variant_typeof</code>)</td></tr>
<tr><td>Ne zaman</td><td>Veriyi olduğu gibi saklamak, dışarı aynen vermek</td><td>Çok satırlı olay verisini sık sorgulamak</td></tr>
</table>
<h2>Tetikleyiciyle denetim tablosu</h2>
<p>DuckDB 2.0 tetikleyicileri (<code>CREATE TRIGGER</code>) de getirdi. Klasik kullanım, bir tablodaki değişikliği ayrı bir denetim tablosuna yazmaktır. Komut düzeyindeki tetikleyici (<code>FOR EACH STATEMENT</code>), değişen satırları geçiş tabloları olarak görür: <code>OLD TABLE</code> eski, <code>NEW TABLE</code> yeni hâli.</p>
<pre class="code" data-norun>CREATE TABLE fiyat (urun_id INTEGER, tutar DECIMAL(10,2));
CREATE TABLE fiyat_denetim (urun_id INTEGER, eski DECIMAL(10,2), yeni DECIMAL(10,2));

CREATE TRIGGER trg_fiyat_denetim
    AFTER UPDATE ON fiyat
    REFERENCING OLD TABLE AS o NEW TABLE AS n
    FOR EACH STATEMENT
        INSERT INTO fiyat_denetim
        SELECT n.urun_id, o.tutar, n.tutar
        FROM o JOIN n ON o.urun_id = n.urun_id;

INSERT INTO fiyat VALUES (1, 100), (2, 250), (3, 80);
UPDATE fiyat SET tutar = tutar * 1.10 WHERE urun_id &lt;= 2;
SELECT * FROM fiyat_denetim;   -- 2 satır: (1, 100, 110) ve (2, 250, 275)</pre>
<div class="warn"><b>DuckDB 2.0'daki sınırlar</b><ul>
<li><code>BEFORE ... FOR EACH ROW</code> ve <code>UPDATE</code> için <code>FOR EACH ROW</code> tetikleyici henüz yok; güncellemeyi satır satır izlemek için yukarıdaki gibi komut düzeyi ve geçiş tabloları kullanılır.</li>
<li><code>INSTEAD OF</code> ve görünüm üzerinde tetikleyici yok; geçici tetikleyici yok.</li>
<li>Tetikleyicisi olan tabloda <code>MERGE INTO</code> çalışmaz.</li>
<li>Aynı tablo ve olay için <code>FOR EACH ROW</code> ile <code>FOR EACH STATEMENT</code> karıştırılamaz.</li>
</ul></div>
<p>Tetikleyici yazımı SQL Server'dakine (<a href="#ders-trigger">Tetikleyiciler</a>) benzer: SQL Server'da geçiş tablolarının adı sabittir (<code>inserted</code>, <code>deleted</code>), DuckDB'de <code>REFERENCING</code> ile sen verirsin.</p>
`,
  ex: [
    mc('Bir JSON olay kaydı <code>CREATE TABLE olay AS SELECT id, kayit::JSON::VARIANT AS v FROM olay_ham;</code> ile VARIANT\'a çevrildi. Kayıtlardan biri <code>{"tur": "odeme", "kullanici": {"id": 7}, "tutar": 349.90}</code>. Ödeme yapan kullanıcının kimliğini hangi ifade verir?',
      ['<code>v-&gt;&gt;\'kullanici.id\'</code>; VARIANT da JSON metni gibi ok işleciyle okunur', '<code>v.kullanici.id</code> ya da <code>variant_extract(v.kullanici, \'id\')</code>', '<code>variant_typeof(v.kullanici)</code>; alanın değerini döndürür', '<code>v[\'id\']</code>; iç içe alanlar en üst düzeye taşınır'],
      1, 'VARIANT alanları nokta ile ya da variant_extract ile okunur; iç içe alan için nokta zincirlenir. variant_typeof değeri değil türü (OBJECT(id) gibi) verir. Alanlar en üst düzeye taşınmaz; ok işleci JSON metni içindir.'),
    mc('DuckDB 2.0\'da <code>AFTER UPDATE ON fiyat REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT</code> tetikleyicisi <code>INSERT INTO fiyat_denetim SELECT n.urun_id, o.tutar, n.tutar FROM o JOIN n ON o.urun_id = n.urun_id</code> çalıştırıyor. Üç ürünlü tabloda <code>UPDATE fiyat SET tutar = tutar * 1.10 WHERE urun_id &lt;= 2</code> çalışınca denetim tablosuna kaç satır eklenir?',
      ['3: komut düzeyi tetikleyici tablodaki bütün satırları geçiş tablosuna koyar', '1: FOR EACH STATEMENT komut başına bir kez çalışır, bu yüzden tek satır yazılır', '2: geçiş tabloları yalnız değişen iki satırı taşır', '0: UPDATE tetikleyicisi DuckDB 2.0\'da desteklenmez'],
      2, 'Tetikleyici komut başına bir kez çalışır ama INSERT ... SELECT, OLD/NEW TABLE geçiş tablolarındaki her değişen satır için bir satır yazar: değişen iki ürün, iki satır. 2.0\'da desteklenmeyen UPDATE için FOR EACH ROW tetikleyicisidir; komut düzeyindeki çalışır.'),
    mc('Aynı olay kayıtları bir tabloda JSON metni (<code>kayit VARCHAR</code>), ötekinde <code>VARIANT</code> olarak duruyor. Hangisi doğru?',
      ['VARIANT değerleri türleriyle ikili saklar, ortak alanları ayrı sütun gibi tutar, JSON metni her sorguda yeniden ayrıştırılır', 'VARIANT değerleri metin olarak saklar, ortak alanları ayrı tabloda tutar, JSON metni ikili saklanır', 'VARIANT değerleri yazıldığı sırayla saklar, yinelenen anahtarı korur, JSON metni anahtarları sıralar', 'VARIANT değerleri tek yapıda saklar, farklı alanlı satırı reddeder, JSON metni her alanı kabul eder'],
      0, 'VARIANT her değeri türüyle ikili saklar ve DuckDB 2.0 ortak yapıyı ayrı türlü sütunlara ayırır (shredding); bu yüzden metin JSON\'dan iyi sıkışır ve hızlı taranır. Her satır farklı biçimde olabilir. Nesne anahtarları VARIANT\'ta sıralanarak saklanır, yazıldığı sırayla dönmez.')
  ]
});

/* Yeni ders: İleri SQL ve Veritabanı Uzmanlığı yolunda JSON dersinden hemen sonra; Veri Mühendisi yolunda seçmeli. */
(window.SQLP_PATHS || []).forEach(p => {
  if (p.lessons.includes('variant-json') || (p.opt || []).includes('variant-json')) return;
  if (p.id === 'uzman') { const j = p.lessons.indexOf('json'); p.lessons.splice(j < 0 ? p.lessons.length : j + 1, 0, 'variant-json'); }
  if (p.id === 'muhendis') p.opt = (p.opt || []).concat('variant-json');
});
})();
