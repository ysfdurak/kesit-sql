/* Kesit SQL içerik 45 (30 Kasım 2026, Güncellik Radarı): PostgreSQL 19 (19 Kasım 2026).
   pg-ozel dersine "PostgreSQL 19'da yeni" bölümü ve üç kavram sorusu; upsert ve dba-bakim derslerine birer not.
   PostgreSQL 19 yazımları (ON CONFLICT DO SELECT, IGNORE NULLS, REPACK, COPY ... FORMAT json) bu uygulamanın
   motorunda (SQLite + çeviri katmanı) çalışmaz; kutular data-norun ile salt okunur gösterilir.
   Yeni sorular dersin SONUNA eklenir: alıştırma kimlikleri 1 tabanlı sıra olduğu için mevcut ilerleme kaymaz.
   Kaynak: postgresql.org/about/news/postgresql-19-released-3449 ve docs/19/release-19.html */
(function () {
const L = window.SQLP_LESSONS = window.SQLP_LESSONS || [];
const bul = id => { const l = L.find(x => x.id === id); if (!l && window.console) console.warn('c45: ders yok', id); return l; };
const sonaEkle = (id, html) => { const l = bul(id); if (l) l.body = (l.body || '') + html; };
const exEkle = (id, ex) => { const l = bul(id); if (l) l.ex = (l.ex || []).concat(ex); };
const mc = (q, o, a, why) => ({ t: 'mc', q: '<p>' + q + '</p>', o, a, why });

sonaEkle('pg-ozel', `
<h2>PostgreSQL 19'da yeni (Kasım 2026)</h2>
<p>PostgreSQL 19, 19 Kasım 2026'da çıktı. Gündelik sorgu yazan biri için dört yenilik öne çıkıyor. Bu uygulamanın motoru bu yazımları çalıştırmaz; kutular salt okunurdur, kendi PostgreSQL 19 sunucunda denersin.</p>
<h3>1. Bul ya da oluştur: ON CONFLICT DO SELECT</h3>
<p>Önceden "müşteri varsa kimliğini getir, yoksa ekle ve kimliğini getir" işi için iki sorgu ya da CTE gerekiyordu, çünkü <code>DO NOTHING</code> çakışan satırı <code>RETURNING</code> ile döndürmez. Yeni <code>DO SELECT</code>, çakışan mevcut satırı döndürür ve ölü satır üretmez:</p>
<pre class="code" data-norun>-- email sütununda benzersiz kısıt (UNIQUE) olmalı
INSERT INTO customers (first_name, last_name, city, email)
VALUES ('Ece', 'Yılmaz', 'İzmir', 'ece.yilmaz@ornek.com')
ON CONFLICT (email) DO SELECT
RETURNING customer_id;   -- yeni satırın ya da zaten var olanın kimliği</pre>
<h3>2. Pencere fonksiyonlarında IGNORE NULLS</h3>
<p><code>lead</code>, <code>lag</code>, <code>first_value</code>, <code>last_value</code> ve <code>nth_value</code> artık boş değerleri atlayabilir. Eksik günlük kuru bir önceki bilinen değerle doldurmak tek satıra iner (<a href="#ders-son-deger">Son bilinen değer</a> dersindeki 3. yol):</p>
<pre class="code" data-norun>SELECT gun,
       LAST_VALUE(try_rate) IGNORE NULLS
         OVER (ORDER BY gun ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS kur
FROM takvim_kur          -- takvim ile bank_fx'in LEFT JOIN'i (son-deger dersindeki gibi)
ORDER BY gun;</pre>
<p>Pencere çerçevesine dikkat: <code>LAST_VALUE</code> için çerçeveyi geçerli satırda bitir; yoksa varsayılan çerçeve sonraki satırları da kapsayabilir.</p>
<h3>3. JSON olarak dışa aktarma ve tarih aralığında random()</h3>
<pre class="code" data-norun>COPY (SELECT order_id, order_date, status, channel FROM orders WHERE order_date &gt;= '2024-12-01')
TO STDOUT (FORMAT json);   -- her satır bir JSON nesnesi</pre>
<p><code>random()</code> artık iki tarih ya da zaman damgası arasında rastgele değer de üretebiliyor; deneme verisi kurarken işe yarar.</p>
<h3>4. Bakım: REPACK</h3>
<p><code>REPACK</code>, <code>VACUUM FULL</code> ve <code>CLUSTER</code>'ın işini tek komutta toplar: tabloyu yeniden yazıp boşalan alanı geri verir, istenirse satırları bir indeks sırasına dizer. <code>REPACK (CONCURRENTLY)</code> bunu tabloya okuma ve yazmayı kilitlemeden yapar; eskiden bunun için <code>pg_repack</code> eklentisi gerekiyordu.</p>
<div class="warn"><b>Yükseltmeden önce bil</b><ul>
<li><b>JIT varsayılan olarak kapalı.</b> Büyük analitik sorgular JIT'ten yararlanıyorsa <code>jit = on</code> açıkça yazılmalı; önce açık ve kapalı ölçüp karşılaştır.</li>
<li><b>md5 parolayla her başarılı girişte uyarı.</b> md5 PostgreSQL 18'de kullanımdan kalktı ve ileride silinecek; <code>pg_hba.conf</code> içinde <code>scram-sha-256</code> kullan.</li>
<li><b>RADIUS kimlik doğrulaması kaldırıldı.</b></li>
<li><b><code>standard_conforming_strings</code> her zaman açık.</b> Ters eğik çizgi kaçışına dayanan eski betikler ve bu ayar kapalıyken alınmış eski yedekler düzgün yüklenmeyebilir.</li>
</ul></div>
`);

exEkle('pg-ozel', [
  mc('PostgreSQL 19\'da <code>INSERT ... ON CONFLICT (email) DO SELECT RETURNING customer_id</code> ne döndürür?',
    ['Yalnız yeni eklenen satırın kimliğini; çakışma olursa hiçbir satır dönmez', 'Çakışan satırı yeni değerlerle günceller ve güncellenmiş kimliği döndürür', 'Yeni satırın ya da zaten var olan satırın kimliğini', 'Çakışmada hata verir; DO SELECT ile RETURNING birlikte kullanılamaz'],
    2, 'DO SELECT, "bul ya da oluştur" kalıbını tek ifadeye indirir: çakışma yoksa satır eklenir, varsa mevcut satır RETURNING ile döner. DO NOTHING çakışmada hiçbir şey döndürmez; DO UPDATE satırı günceller (ve ölü satır üretir).'),
  mc('Eksik günlük kurları bir önceki bilinen kurla doldurmak için PostgreSQL 19\'da hangi yazım <b>artık</b> çalışır?',
    ['<code>COALESCE(try_rate, LAG(try_rate) OVER (ORDER BY gun))</code>; kaç gün üst üste boş olursa olsun doldurur', '<code>FILL_FORWARD(try_rate) OVER (ORDER BY gun ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)</code>', '<code>MAX(try_rate) OVER (ORDER BY gun ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)</code>; kur düşse bile doğru sonucu verir', '<code>LAST_VALUE(try_rate) IGNORE NULLS OVER (ORDER BY gun ROWS UNBOUNDED PRECEDING)</code>'],
    3, 'PostgreSQL 19, beş pencere fonksiyonuna IGNORE NULLS ekledi. COALESCE + LAG yalnız tek günlük boşluğu doldurur; FILL_FORWARD diye bir fonksiyon yoktur; MAX OVER kur düştüğünde yanlış (eski, yüksek) değeri taşır.'),
  mc('Bir ekip PostgreSQL 18\'den 19\'a geçtikten sonra büyük analitik raporların yavaşladığını görüyor. İlk bakılacak ayar hangisi?',
    ['<code>jit</code>: varsayılan olarak kapandı; açık ve kapalı ölçüp karşılaştır', '<code>work_mem</code>: yeni sürümde varsayılan değeri yarıya indirildi, raporlar diske taşıyor', '<code>shared_buffers</code>: yükseltme sırasında sıfırlandığı için önbellek boşaldı', '<code>random_page_cost</code>: SSD için 1\'e çekildi, planlayıcı yanlış indeks seçiyor'],
    0, 'PostgreSQL 19\'da JIT varsayılan olarak kapalıdır, çünkü ne zaman derleneceğine karar veren maliyet tahmini güvenilmez bulundu. JIT\'ten yararlanan büyük analitik sorgular için jit = on açıkça yazılmalı; diğer ayarlar sürümle değişmedi.')
]);

sonaEkle('upsert', `
<div class="note"><b>PostgreSQL 19: bul ya da oluştur</b>PostgreSQL 19 üçüncü bir eylem ekledi: <code>ON CONFLICT (anahtar) DO SELECT ... RETURNING</code>. Çakışma varsa satırı güncellemeden mevcut hâlini döndürür. "Müşteri varsa kimliğini getir, yoksa ekle" işi tek ifadeye iner; ayrıntı <a href="#ders-pg-ozel">PostgreSQL'e özgü</a> dersinde.</div>
`);

sonaEkle('dba-bakim', `
<div class="note"><b>PostgreSQL 19: REPACK</b>PostgreSQL 19'daki <code>REPACK</code> komutu <code>VACUUM FULL</code> ve <code>CLUSTER</code>'ın yerini alıyor: tabloyu yeniden yazıp alanı geri verir. <code>REPACK (CONCURRENTLY)</code> bunu tabloyu kilitlemeden yapar. Sıradan bakım için <code>VACUUM</code> ve autovacuum yine yeterlidir; REPACK şişmiş tabloyu küçültmek içindir.</div>
`);
})();
