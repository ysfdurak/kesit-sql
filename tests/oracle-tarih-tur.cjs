// Oracle kipi: tarih aritmetiği sütunun ADINA değil TÜRÜNE bakar (kesit-4-04, 27 Aralık 2026). Öğrencinin kendi tablolarında
// baslangic + gun 2029, bitis - baslangic 0 veriyordu. Beklenen değerlerin kaynağı: tests/veri/oracle-tarih-tur.json, "kaynak" alanı.
// Çalıştırma: node tests/oracle-tarih-tur.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const initSqlJs = require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js');
const V = require('./veri/oracle-tarih-tur.json');
const duz = v => { if (v === null || v === undefined) return null; if (typeof v === 'number') return Math.round(v * 1e4) / 1e4; const s = String(v).replace(/ 00:00:00$/, ''); return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(s * 1e4) / 1e4 : s; };
initSqlJs().then(SQL => {
  const db = new SQL.Database(); DX.register(db); const kirik = [];
  const kos = sql => { let r; try { r = DX.runDialect(db, sql, 'oracle', { env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } }); } catch (e) { return { hata: String(e.message) }; } if (r.error) return { hata: String(r.error) }; const s = r.sets[r.sets.length - 1]; return { satir: s ? s.values : [], ceviri: (r.translated || []).join(';') }; };
  for (const k of V.kur) { const r = kos(k); if (r.hata) kirik.push(k + ' → ' + r.hata); }
  for (const [id, sql, bek] of V.sorgular) { const r = kos(sql); if (r.hata || JSON.stringify(r.satir.map(x => x.map(duz))) !== JSON.stringify(bek.map(x => x.map(duz)))) kirik.push(`${id}: ${sql}\n     motor ${JSON.stringify(r.hata || r.satir)}\n     beklenen ${JSON.stringify(bek)}`); }
  // Türü bilinmeyen sütun tahmin edilmez
  for (const q of ["SELECT ad - 1 FROM izin WHERE id = 9", "SELECT gun - 1, gun + id FROM izin"]) { const r = kos(q); if (r.hata || /oratarih_|dayaddf_|julianday/.test(r.ceviri)) kirik.push('tarih değil ama çevrildi: ' + q + ' → ' + (r.hata || r.ceviri)); }
  if (kirik.length) { console.error('Oracle tarih türü: ' + kirik.length + ' fark\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`Oracle tarih türü: ${V.sorgular.length} sorgu beklenenle aynı; tarih olmayan 2 sorgu değiştirilmedi.`);
});
