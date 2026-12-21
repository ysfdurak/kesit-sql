// SQL Server bulanık eşleme fonksiyonları (EDIT_DISTANCE, EDIT_DISTANCE_SIMILARITY, JARO_WINKLER_DISTANCE,
// JARO_WINKLER_SIMILARITY; SQL Server 2025 CU11+, GA 17 Kasım 2026) taklidi Microsoft'un yayımladığı örnek sonuçları verir mi?
// Beklenenler: learn.microsoft.com/sql/t-sql/functions/edit-distance-transact-sql (ve diğer üçü), Azure SQL Dev Corner duyurusu.
// Çalıştırma: node tests/bulanik-eslesme.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const initSqlJs = require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js');
initSqlJs().then(SQL => {
  const db = new SQL.Database(); DX.register(db);
  const bir = (sql, d = 'tsql') => { const r = DX.runDialect(db, sql, d, { env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } }); if (r.error) throw new Error(sql + ' → ' + r.error); const s = r.sets[r.sets.length - 1]; return s.values[0]; };
  const ornek = [
    ["EDIT_DISTANCE('Colour', 'Color')", 1], ["EDIT_DISTANCE_SIMILARITY('Colour', 'Color')", 83], ["JARO_WINKLER_SIMILARITY('Colour', 'Color')", 97],
    ["EDIT_DISTANCE('FORM', 'FROM')", 1],          // yan yana yer değiştirme tek düzenleme (OSA)
    ["EDIT_DISTANCE('CA', 'ABC')", 3],             // OSA: kısıtsız Damerau-Levenshtein 2 derdi
    ["EDIT_DISTANCE('Chocolate', 'Sweets')", 8], ["EDIT_DISTANCE('Chocolate', 'Sweets', 2)", 3], // eşik aşılınca en_çok + 1
    ["JARO_WINKLER_SIMILARITY('MARTHA', 'MARHTA')", 96], ["JARO_WINKLER_SIMILARITY('CONTOSO HEALTH', 'CONTOSO RETAIL')", 92],
    ["EDIT_DISTANCE_SIMILARITY('Organise', 'Organize')", 88], ["EDIT_DISTANCE_SIMILARITY('Aluminium', 'Aluminum')", 89],
    ["EDIT_DISTANCE('ankara', 'ANKARA')", 0],      // Turkish_CI_AS: büyük/küçük harf fark etmez
    ["EDIT_DISTANCE(NULL, 'a')", null], ["EDIT_DISTANCE('a', 'b', NULL)", null]
  ];
  for (const [ifade, beklenen] of ornek) assert.equal(bir('SELECT ' + ifade + ' AS x;')[0], beklenen, ifade);
  const yakin = (ifade, beklenen) => assert.ok(Math.abs(bir('SELECT ' + ifade + ' AS x;')[0] - beklenen) < 1e-9, ifade);
  yakin("JARO_WINKLER_DISTANCE('Colour', 'Color')", 1 / 30); yakin("JARO_WINKLER_DISTANCE('DWAYNE', 'DUANE')", 0.16); yakin("JARO_WINKLER_DISTANCE('CRATE', 'TRACE')", 0.2666666666666667);
  // PostgreSQL levenshtein yer değiştirmeyi 2 sayar; BigQuery EDIT_DISTANCE de Levenshtein'dır
  assert.equal(bir("SELECT levenshtein('FORM', 'FROM') AS x;", 'pg')[0], 2);
  assert.equal(bir("SELECT EDIT_DISTANCE('FORM', 'FROM') AS x;", 'bq')[0], 2);
  // SQL Server'da LEVENSHTEIN adı yok; ileti karşılığı söyler
  const r = DX.runDialect(db, "SELECT LEVENSHTEIN('a', 'b');", 'tsql', { env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } });
  assert.ok(r.error, 'T-SQL LEVENSHTEIN hata vermeli');
  assert.match(DX.lint("SELECT LEVENSHTEIN('a', 'b')", 'tsql').hint, /EDIT_DISTANCE/, 'ipucu SQL Server karşılığını söylemeli');
  // İki fonksiyon tek iletiyi paylaşıyordu: REGEXP( ipucu "yerleşik Levenshtein yok" diyordu (kesit-sql#54 öncesi)
  const rx = DX.lint("SELECT REGEXP('abc', 'a.c')", 'tsql').hint;
  assert.match(rx, /REGEXP_LIKE/, 'REGEXP ipucu REGEXP_LIKE karşılığını söylemeli'); assert.doesNotMatch(rx, /Levenshtein|EDIT_DISTANCE/i, 'REGEXP ipucu Levenshtein demez');
  console.log(`Bulanık eşleme: ${ornek.length + 5} Microsoft örneği ve lehçe farkı tuttu.`);
});
