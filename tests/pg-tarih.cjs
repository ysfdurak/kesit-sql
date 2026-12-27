// PostgreSQL kipinde tarih aritmetiği ve hafta işlevleri gerçek PostgreSQL ile aynı mı? (zor veri turu 27 Aralık 2026: kesit-01, kesit-02, kesit-04)
// Beklenen değerler gerçek PostgreSQL 16.16'dan alındı (aynı üç satırlık tablo yüklenip aynı sorgular koşuldu) ve buraya sabit yazıldı:
// CI'da PostgreSQL yok. Yeniden almak için: node tests/pg-tarih.cjs --sorgular > s.json, sonra araclar/denetim/pg_tarih_karsilastir.py s.json
// İkinci bölüm öteki kipleri korur: aynı ifadeler MySQL, SQL Server, Oracle, BigQuery ve SQLite kipinde düzeltmeden önceki sonucu verir
// (PostgreSQL düzeltmesi öteki kiplere sızmasın; o kiplerin gerçek sunucuyla doğruluğu bu testin konusu değil).
// Çalıştırma: node tests/pg-tarih.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const initSqlJs = require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js');
const KUR = ["CREATE TABLE zt (order_id INT, order_date DATE, signup_date DATE)",
  "INSERT INTO zt VALUES (1,'2023-04-27','2023-01-01'),(2,'2023-01-01','2022-12-30'),(3,'2024-12-30','2024-02-29'),(4,'2024-12-31','2021-01-03'),(5,'2025-01-02','2024-05-15')"];
// [kimlik, sorgu, PostgreSQL 16.16 sonucu]
const PG = [
  // kesit-01: tarih ± tam sayı (sütun, CAST, ::int, ROW_NUMBER) tarih verir
  ['01-sutun', "SELECT order_date - order_id AS a FROM zt ORDER BY order_id", [['2023-04-26'], ['2022-12-30'], ['2024-12-27'], ['2024-12-27'], ['2024-12-28']]],
  ['01-cast', "SELECT order_date - CAST(3 AS INT) AS a FROM zt ORDER BY order_id LIMIT 2", [['2023-04-24'], ['2022-12-29']]],
  ['01-pgcast', "SELECT order_date - order_id::int AS a, order_date + order_id AS b FROM zt ORDER BY order_id LIMIT 2", [['2023-04-26', '2023-04-28'], ['2022-12-30', '2023-01-03']]],
  ['01-rn-pgcast', "SELECT order_date - (ROW_NUMBER() OVER (ORDER BY order_id))::int AS a FROM zt ORDER BY order_id LIMIT 2", [['2023-04-26'], ['2022-12-30']]],
  ['01-rn-cast', "SELECT order_date - CAST(ROW_NUMBER() OVER (ORDER BY order_id) AS INT) AS a FROM zt ORDER BY order_id LIMIT 2", [['2023-04-26'], ['2022-12-30']]],
  ['01-cte-rn', "WITH g AS (SELECT order_id, order_date, ROW_NUMBER() OVER (ORDER BY order_id) AS rn FROM zt) SELECT order_date - rn::int AS a FROM g ORDER BY order_id LIMIT 2", [['2023-04-26'], ['2022-12-30']]],
  ['01-carpim', "SELECT order_date - order_id * 2 AS a, order_date - 2 * 3 AS b, order_date + order_id * 2 AS c FROM zt ORDER BY order_id LIMIT 2", [['2023-04-25', '2023-04-21', '2023-04-29'], ['2022-12-28', '2022-12-26', '2023-01-05']]],
  ['01-ada', "WITH g AS (SELECT order_date, order_date - (ROW_NUMBER() OVER (ORDER BY order_date))::int AS grp FROM zt) SELECT MIN(order_date) AS bas, COUNT(*) AS n FROM g GROUP BY grp ORDER BY 1", [['2023-01-01', 1], ['2023-04-27', 1], ['2024-12-30', 2], ['2025-01-02', 1]]],
  ['01-ada-takma-ad', "WITH g AS (SELECT DISTINCT order_date AS d FROM zt), n AS (SELECT d, d - (ROW_NUMBER() OVER (ORDER BY d))::int AS grp, d - 1 AS dun FROM g) SELECT MIN(d) AS bas, MAX(d) AS bit, COUNT(*) AS gun, MIN(dun) AS ilk_dun FROM n GROUP BY grp ORDER BY bas", [['2023-01-01', '2023-01-01', 1, '2022-12-31'], ['2023-04-27', '2023-04-27', 1, '2023-04-26'], ['2024-12-30', '2024-12-31', 2, '2024-12-29'], ['2025-01-02', '2025-01-02', 1, '2025-01-01']]],
  ['01-takma-ad-sayi', "WITH g AS (SELECT order_date AS d FROM zt), s AS (SELECT COUNT(*) AS d FROM g) SELECT d - 1 AS a, d + 2 AS b FROM s", [[4, 7]]],
  ['01-sabit', "SELECT order_date - 3 AS a, order_date + 7 AS b, order_date - signup_date AS c FROM zt ORDER BY order_id LIMIT 2", [['2023-04-24', '2023-05-04', 116], ['2022-12-29', '2023-01-08', 2]]],
  // kesit-02: hafta ISO haftasıdır, hafta pazartesi başlar
  ['02-extract', "SELECT EXTRACT(WEEK FROM DATE '2024-01-01') AS a, EXTRACT(WEEK FROM DATE '2023-01-01') AS b, EXTRACT(WEEK FROM DATE '2024-12-30') AS c, EXTRACT(WEEK FROM DATE '2021-01-03') AS d, EXTRACT(WEEK FROM DATE '2026-06-15') AS e", [[1, 52, 1, 53, 25]]],
  ['02-datepart', "SELECT DATE_PART('week', DATE '2023-01-01') AS b, TO_CHAR(DATE '2023-01-01','IW') AS iw, TO_CHAR(DATE '2023-01-01','IYYY') AS iy, EXTRACT(ISOYEAR FROM DATE '2023-01-01') AS isoy, DATE_PART('isoyear', DATE '2024-12-30') AS isoy2", [[52, '52', '2022', 2022, 2025]]],
  ['02-trunc', "SELECT DATE_TRUNC('week', DATE '2023-01-01')::date AS a, DATE_TRUNC('week', DATE '2024-05-15')::date AS b, DATE_TRUNC('week', DATE '2024-05-13')::date AS c, DATE_TRUNC('quarter', DATE '2024-05-15')::date AS q", [['2022-12-26', '2024-05-13', '2024-05-13', '2024-04-01']]],
  ['02-sutun', "SELECT order_id, EXTRACT(WEEK FROM order_date) AS w, DATE_TRUNC('week', order_date)::date AS hb, EXTRACT(WEEK FROM signup_date) AS w2 FROM zt ORDER BY order_id", [[1, 17, '2023-04-24', 52], [2, 52, '2022-12-26', 52], [3, 1, '2024-12-30', 9], [4, 1, '2024-12-30', 53], [5, 1, '2024-12-30', 20]]],
  ['02-grup', "SELECT DATE_TRUNC('week', order_date)::date AS hb, COUNT(*) AS n FROM zt GROUP BY 1 ORDER BY 1", [['2022-12-26', 1], ['2023-04-24', 1], ['2024-12-30', 3]]],
  // kesit-04: DATE sabitiyle fark gün sayısıdır; zaman farkından gün ve saat; double precision yarımı çifte yuvarlar
  ['04-sabit-sabit', "SELECT DATE '2024-03-10' - DATE '2024-02-10' AS f, DATE '2024-03-10' - 3 AS g", [[29, '2024-03-07']]],
  ['04-sabit-sutun', "SELECT DATE '2024-12-31' - order_date AS a, order_date - DATE '2023-01-01' AS b FROM zt ORDER BY order_id LIMIT 2", [[614, 116], [730, 0]]],
  ['04-sabit-sayi-sutun', "SELECT DATE '2024-12-31' - order_id AS a, DATE '2024-12-31' + order_id AS b FROM zt ORDER BY order_id LIMIT 2", [['2024-12-30', '2025-01-01'], ['2024-12-29', '2025-01-02']]],
  ['04-where', "SELECT COUNT(*) AS n FROM zt WHERE DATE '2024-12-31' - order_date > 365", [[2]]],
  ['04-aralik', "SELECT EXTRACT(DAY FROM (TIMESTAMP '2024-03-10 08:00' - TIMESTAMP '2024-03-01 20:00')) AS gun, EXTRACT(HOUR FROM (TIMESTAMP '2024-03-10 08:00' - TIMESTAMP '2024-03-01 20:00')) AS saat, EXTRACT(EPOCH FROM (TIMESTAMP '2024-03-10 08:00' - TIMESTAMP '2024-03-01 20:00')) AS sn", [[8, 12, 734400]]],
  ['04-epoch-takma-ad', "WITH e AS (SELECT order_id, CAST('2024-03-10 08:05:00' AS TIMESTAMP) AS simdi, LAG(CAST('2024-03-10 08:00:00' AS TIMESTAMP)) OVER (ORDER BY order_id) AS onceki FROM zt) SELECT SUM(CASE WHEN onceki IS NULL OR ROUND(EXTRACT(EPOCH FROM (simdi - onceki))) > 299 THEN 1 ELSE 0 END) AS n FROM e", [[5]]],
  ['04-round', "SELECT ROUND(2.5) AS a, ROUND(3.5) AS b, ROUND(CAST(2.5 AS double precision)) AS g, ROUND(CAST(0.5 AS double precision)) AS h, ROUND(3.5::double precision) AS i, ROUND(-2.5::float8) AS j, ROUND(2.6::double precision) AS k", [[3, 4, 2, 0, 4, -2, 3]]],
  ['04-gecersiz-cast', "SELECT CAST('2024-02-30' AS DATE) AS x", { hata: /date\/time field value out of range: "2024-02-30"/ }],
  ['04-gecersiz-sabit', "SELECT DATE '2023-02-29' AS x", { hata: /date\/time field value out of range: "2023-02-29"/ }],
  ['04-gecerli-cast', "SELECT CAST('2024-02-29' AS DATE) AS x, '2024-02-10'::date AS y", [['2024-02-29', '2024-02-10']]]
];
// Öteki kipler: düzeltmeden önceki sonuç (8ee7ece) aynen kalmalı. null = o kipte hata; karşılaştırma hata olup olmadığına bakar.
/* Oracle'ın sutun ve sabit satırları kesit-4-04 ile düzeldi: eski kayıt motorun yanlış çıktısıydı (2022, 0). Yeni değerler gerçek PostgreSQL 16.16'dan
   alındı, gerçek Oracle ile de karşılaştırılıyor (tests/veri/oracle-tarih-tur.json, sayi-01 ve sayi-02). hafta satırında TRUNC(DATE '2024-05-15', 'IW') 13 Mayıs pazartesidir, eski kayıt pazardı (kesit-5-03).
   --oteki-yaz bu üç satırı motordan yeniden yazmasın. */
const OTEKI = require('./veri/pg-tarih-oteki.json');
const OTEKI_SORGU = {
  hafta: { mysql: "SELECT WEEK('2023-01-01') AS a, WEEK('2024-12-30') AS b, WEEKOFYEAR('2023-01-01') AS c", tsql: "SELECT DATEPART(week, '2023-01-01') AS a, DATEPART(week, '2024-12-30') AS b, DATEPART(iso_week, '2023-01-01') AS c, DATETRUNC(week, CAST('2024-05-15' AS DATE)) AS d", oracle: "SELECT TO_CHAR(DATE '2023-01-01', 'IW') AS a, TO_CHAR(DATE '2023-01-01', 'WW') AS b, TRUNC(DATE '2024-05-15', 'IW') AS c FROM dual", bq: "SELECT EXTRACT(WEEK FROM DATE '2023-01-01') AS a, EXTRACT(WEEK FROM DATE '2024-12-30') AS b, DATE_TRUNC(DATE '2024-05-15', WEEK) AS c, EXTRACT(ISOWEEK FROM DATE '2023-01-01') AS d", sqlite: "SELECT strftime('%W', '2023-01-01') AS a, strftime('%W', '2024-12-30') AS b" },
  sutun: { mysql: "SELECT order_date - order_id AS a, order_date + order_id AS b, DATEDIFF('2024-12-31', order_date) AS c FROM zt ORDER BY order_id", tsql: "SELECT DATEADD(day, -order_id, order_date) AS a, DATEDIFF(day, order_date, '2024-12-31') AS b FROM zt ORDER BY order_id", oracle: "SELECT order_date - order_id AS a, order_date - 3 AS b, order_date - signup_date AS c, DATE '2024-12-31' - order_date AS d FROM zt ORDER BY order_id", bq: "SELECT DATE_SUB(order_date, INTERVAL order_id DAY) AS a, DATE_DIFF(DATE '2024-12-31', order_date, DAY) AS b FROM zt ORDER BY order_id", sqlite: "SELECT order_date - order_id AS a, julianday('2024-12-31') - julianday(order_date) AS b, date(order_date, '-3 days') AS c FROM zt ORDER BY order_id" },
  sabit: { mysql: "SELECT DATE '2024-03-10' - DATE '2024-02-10' AS a, ROUND(2.5) AS b, CAST('2024-02-30' AS DATE) AS c", tsql: "SELECT ROUND(2.5, 0) AS a, CAST('2024-02-29' AS DATE) AS b", oracle: "SELECT DATE '2024-03-10' - DATE '2024-02-10' AS a, ROUND(2.5) AS b, DATE '2024-03-10' - 3 AS c FROM dual", bq: "SELECT DATE '2024-03-10' - 3 AS a, ROUND(2.5) AS b, DATE '2024-02-29' AS c", sqlite: "SELECT '2024-03-10' - '2024-02-10' AS a, ROUND(2.5) AS b, CAST('2024-02-30' AS DATE) AS c" }
};
if (process.argv.includes('--sorgular')) { console.log(JSON.stringify({ kur: KUR, sorgular: PG.map(([id, sql]) => [id, sql]) })); return; }
initSqlJs().then(SQL => {
  const env = () => ({ env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } });
  const yeni = () => { const db = new SQL.Database(); DX.register(db); for (const k of KUR) db.run(k); return db; };
  const kos = (db, sql, d) => { let r; try { r = DX.runDialect(db, sql, d, env()); } catch (e) { return { hata: String(e.message) }; } if (r.error) return { hata: String(r.error) }; const s = r.sets[r.sets.length - 1]; return { satir: s.values }; };
  const duz = v => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v;
  if (process.argv.includes('--oteki-yaz')) { const o = {}; for (const [ad, k] of Object.entries(OTEKI_SORGU)) { o[ad] = {}; for (const [d, sql] of Object.entries(k)) { const r = kos(yeni(), sql, d); o[ad][d] = r.hata ? null : r.satir.map(x => x.map(duz)); } } require('fs').writeFileSync(__dirname + '/veri/pg-tarih-oteki.json', JSON.stringify(o, null, 1) + '\n'); console.log('yazıldı'); return; }
  const kirik = [];
  for (const [id, sql, bek] of PG) {
    const r = kos(yeni(), sql, 'pg');
    try {
      if (bek.hata) { assert.ok(r.hata, 'hata bekleniyordu, sonuç: ' + JSON.stringify(r.satir)); assert.match(r.hata, bek.hata); }
      else { assert.ok(!r.hata, 'hata: ' + r.hata); assert.equal(JSON.stringify(r.satir.map(x => x.map(duz))), JSON.stringify(bek)); }
    } catch (e) { kirik.push(id + ': ' + String(e.message).split('\n')[0] + ' | motor: ' + JSON.stringify(r.hata || r.satir).slice(0, 200) + ' | PostgreSQL: ' + (bek.hata ? String(bek.hata) : JSON.stringify(bek)).slice(0, 200)); }
  }
  let n = 0;
  for (const [ad, k] of Object.entries(OTEKI_SORGU)) for (const [d, sql] of Object.entries(k)) {
    n++; const r = kos(yeni(), sql, d); const simdi = r.hata ? null : r.satir.map(x => x.map(duz));
    try { assert.equal(JSON.stringify(simdi), JSON.stringify(OTEKI[ad][d])); } catch (e) { kirik.push('oteki-' + ad + '-' + d + ': sonuç değişti | şimdi: ' + JSON.stringify(simdi).slice(0, 200) + ' | önce: ' + JSON.stringify(OTEKI[ad][d]).slice(0, 200)); }
  }
  if (kirik.length) { console.error('PostgreSQL tarih testi: ' + kirik.length + ' fark\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`PostgreSQL tarih: ${PG.length} sorgu gerçek PostgreSQL 16.16 ile aynı; öteki kiplerde ${n} sorgu değişmedi.`);
});
