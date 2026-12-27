// PostgreSQL kipi: tarih aritmetiği sütunun ADINA değil TÜRÜNE bakar (zor veri turu ikinci tur, 27 Aralık 2026: kesit-2-01, kesit-2-04).
// Öğrencinin kendi tabloları (Türkçe, tırnaklı, tarih adlı TAM SAYI sütunlar), takma ad, alt sorgu, CTE, özyineleme, birleşim, pencere, CASE,
// CREATE TABLE AS, VIEW, UPDATE/DELETE/INSERT. Beklenen değerler gerçek PostgreSQL 16.16'dan: tests/veri/pg-tarih-tur.json.
// Çalıştırma: node tests/pg-tarih-tur.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const initSqlJs = require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js');
const V = require('./veri/pg-tarih-tur.json');
const env = () => ({ env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } });
const duz = v => { if (v === null || v === undefined) return null; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'number') return Math.round(v * 1e4) / 1e4; const s = String(v).replace(/ 00:00:00$/, ''); return /^-?\d+\.\d+$/.test(s) ? Math.round(s * 1e4) / 1e4 : s; };
initSqlJs().then(SQL => {
  const kos = (db, sql, d) => { let r; try { r = DX.runDialect(db, sql, d || 'pg', env()); } catch (e) { return { hata: String(e.message) }; } if (r.error) return { hata: String(r.error) }; const s = r.sets[r.sets.length - 1]; return { satir: s ? s.values : [], ceviri: (r.translated || []).join(';') }; };
  const db = new SQL.Database(); DX.register(db);
  for (const k of V.kur) { const m = /^CREATE TABLE (orders|customers)\b/.test(k); if (m) db.run(k.replace(/\bDATE\b/g, 'TEXT')); else { const r = kos(db, k); assert.ok(!r.hata, k + ' → ' + r.hata); } }
  const kirik = [];
  for (const [id, sql, bek] of V.sorgular) {
    const r = kos(db, sql); const ok = Array.isArray(bek) ? !r.hata && JSON.stringify(r.satir.map(x => x.map(duz))) === JSON.stringify(bek.map(x => x.map(duz))) : !!r.hata;
    if (!ok) kirik.push(`${id}: ${sql}\n     motor ${JSON.stringify(r.hata || r.satir).slice(0, 200)}\n     PostgreSQL ${JSON.stringify(bek).slice(0, 200)}`);
  }
  // Türü bilinmeyen sütun (TEXT) tahmin edilmez: işlem tarih işlevine çevrilmez
  db.run("CREATE TABLE belirsiz (id INT, kod TEXT, d TEXT)"); db.run("INSERT INTO belirsiz VALUES (1,'12','2024-02-29')");
  for (const q of ['SELECT kod - id FROM belirsiz', 'SELECT id - 1, id + 2 FROM belirsiz', 'SELECT x.d - x.id FROM belirsiz x']) { const r = kos(db, q); if (r.hata || /pgdsub_|pgdadd_|julianday/.test(r.ceviri)) kirik.push('tür bilinmiyor ama çevrildi: ' + q + ' → ' + (r.hata || r.ceviri)); }
  if (kirik.length) { console.error('PostgreSQL tarih türü: ' + kirik.length + ' fark\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`PostgreSQL tarih türü: ${V.sorgular.length} sorgu gerçek PostgreSQL 16.16 ile aynı; türü bilinmeyen 3 sorgu değiştirilmedi.`);
});
