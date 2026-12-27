// PostgreSQL kipi: tarih aritmetiği sütunun ADINA değil TÜRÜNE bakar (zor veri turu ikinci tur, 27 Aralık 2026: kesit-2-01, kesit-2-04).
// Öğrencinin kendi tabloları (Türkçe, tırnaklı, tarih adlı TAM SAYI sütunlar), takma ad, alt sorgu, CTE, özyineleme, birleşim, pencere, CASE,
// CREATE TABLE AS, VIEW, UPDATE/DELETE/INSERT. Beklenen değerler gerçek PostgreSQL 16.16'dan: tests/veri/pg-tarih-tur.json.
// Üçüncü tur (kesit-4-01, 02, 03, 05): NUMERIC / tam sayı, Türkçe harfli ad, INTERVAL * n, CREATE TABLE AS + RENAME, ilişkili alt sorgu:
// tests/veri/pg-ondalik-aralik.json (gerçek PostgreSQL 16.16). SQL Server kipinde yalnız bölme sınanır; beklenen değerler belgelenmiş tür
// kuralından elle yazıldı (int / int tam sayı, decimal / int ondalık), gerçek SQL Server'da koşulmadı.
// Çalıştırma: node tests/pg-tarih-tur.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const initSqlJs = require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js');
const VERI = [require('./veri/pg-tarih-tur.json'), require('./veri/pg-ondalik-aralik.json')], SAY = VERI.reduce((x, v) => x + v.sorgular.length, 0);
const env = () => ({ env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } });
const duz = v => { if (v === null || v === undefined) return null; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'number') return Math.round(v * 1e4) / 1e4; const s = String(v).replace(/ 00:00:00$/, ''); return /^-?\d+\.\d+$/.test(s) ? Math.round(s * 1e4) / 1e4 : s; };
initSqlJs().then(SQL => {
  const kos = (db, sql, d) => { let r; try { r = DX.runDialect(db, sql, d || 'pg', env()); } catch (e) { return { hata: String(e.message) }; } if (r.error) return { hata: String(r.error) }; const s = r.sets[r.sets.length - 1]; return { satir: s ? s.values : [], ceviri: (r.translated || []).join(';') }; };
  let db; const kirik = [];
  for (const V of VERI) {
  db = new SQL.Database(); DX.register(db);
  for (const k of V.kur) { const m = /^CREATE TABLE (orders|customers)\b/.test(k); if (m) db.run(k.replace(/\bDATE\b/g, 'TEXT')); else { const r = kos(db, k); assert.ok(!r.hata, k + ' → ' + r.hata); } }
  for (const [id, sql, bek] of V.sorgular) {
    const r = kos(db, sql); const ok = Array.isArray(bek) ? !r.hata && JSON.stringify(r.satir.map(x => x.map(duz))) === JSON.stringify(bek.map(x => x.map(duz))) : !!r.hata;
    if (!ok) kirik.push(`${id}: ${sql}\n     motor ${JSON.stringify(r.hata || r.satir).slice(0, 200)}\n     PostgreSQL ${JSON.stringify(bek).slice(0, 200)}`);
  }
  }
  // Türü bilinmeyen sütun (TEXT) tahmin edilmez: işlem tarih işlevine çevrilmez
  db.run("CREATE TABLE belirsiz (id INT, kod TEXT, d TEXT)"); db.run("INSERT INTO belirsiz VALUES (1,'12','2024-02-29')");
  for (const q of ['SELECT kod - id FROM belirsiz', 'SELECT id - 1, id + 2 FROM belirsiz', 'SELECT x.d - x.id FROM belirsiz x']) { const r = kos(db, q); if (r.hata || /pgdsub_|pgdadd_|julianday/.test(r.ceviri)) kirik.push('tür bilinmiyor ama çevrildi: ' + q + ' → ' + (r.hata || r.ceviri)); }
  // SQL Server: 500000 / 12 = 41666.67 (decimal), 12 / 5 = 2 (int)
  const ts = new SQL.Database(); DX.register(ts);
  for (const k of ["CREATE TABLE maas (ad VARCHAR(20), yillik DECIMAL(10,2), ay INT, prim MONEY)", "INSERT INTO maas VALUES ('Ada',500000,12,1500),('Can',500000.50,12,NULL),('Ece',90000,7,250)", 'SELECT ad, yillik, ay INTO kopya FROM maas']) { const r = kos(ts, k, 'tsql'); assert.ok(!r.hata, k + ' → ' + r.hata); }
  const TS = [
    ['SELECT ROUND(yillik / 12, 2), ay / 5 FROM maas ORDER BY ad', [[41666.67, 2], [41666.71, 2], [7500, 1]]],
    ['SELECT [yillik] / [ay] FROM [maas] ORDER BY ad', [[500000 / 12], [500000.5 / 12], [90000 / 7]]],
    ['SELECT ROUND(ay, 0) / 5, FLOOR(ay) / 5, CEILING(yillik) / 7, COUNT(*) OVER () / 2 FROM maas ORDER BY ad', [[2, 2, 500000 / 7, 1], [2, 2, 500001 / 7, 1], [1, 1, 90000 / 7, 1]]],
    ['SELECT ISNULL(prim, 0) / 7, CASE WHEN ay = 12 THEN 0 ELSE yillik END / 7 FROM maas ORDER BY ad', [[1500 / 7, 0], [0, 0], [250 / 7, 90000 / 7]]],
    ['SELECT yillik / 7, ay / 5 FROM kopya ORDER BY ad', [[500000 / 7, 2], [500000.5 / 7, 2], [90000 / 7, 1]]],
    ['SELECT ad FROM maas WHERE yillik / 7 > 71428.55 ORDER BY ad', [['Ada'], ['Can']]], ['SELECT 7 / 2, 7 / 2.0', [[3, 3.5]]]];
  for (const [q, bek] of TS) { const r = kos(ts, q, 'tsql'); if (r.hata || JSON.stringify(r.satir.map(x => x.map(duz))) !== JSON.stringify(bek.map(x => x.map(duz)))) kirik.push('SQL Server: ' + q + '\n     motor ' + JSON.stringify(r.hata || r.satir) + '\n     beklenen ' + JSON.stringify(bek)); }
  if (kirik.length) { console.error('PostgreSQL tarih türü: ' + kirik.length + ' fark\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`PostgreSQL tarih türü: ${SAY} sorgu gerçek PostgreSQL 16.16 ile aynı; türü bilinmeyen 3 sorgu değiştirilmedi; SQL Server bölmesi ${TS.length} sorgu.`);
});
