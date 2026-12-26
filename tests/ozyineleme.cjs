/* Özyinelemeli CTE ve dev sonuç koruması (ön test 18 Aralık 2026). sql.js sayfanın ana iş parçacığında çalışır: durma
   koşulu unutulan bir özyineleme sekmeyi kalıcı olarak donduruyordu. Sorgu ayrı bir süreçte 60 sn sınırla koşar;
   donarsa test kırmızıdır. Çalıştırma: node tests/ozyineleme.cjs */
const { spawnSync } = require('node:child_process');
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const DURUMLAR = [
  ['pg', 'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT COUNT(*) AS c FROM r', 'hata', /1\.000\.000/],
  ['tsql', 'WITH r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT COUNT(*) AS c FROM r', 'hata', /1\.000\.000/],
  ['oracle', 'WITH r(n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r) SELECT COUNT(*) AS c FROM r', 'hata', /1\.000\.000/],
  ['pg', 'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 10) SELECT SUM(n) AS t FROM r', 'sonuc', [[55]]],
  ['tsql', "SELECT CONVERT(CHAR(7), CAST('2026-03-05' AS DATE), 120) AS a, CONVERT(VARCHAR(10), CAST('2026-03-05' AS DATE), 104) AS b, CONVERT(CHAR(4), CAST('2026-03-05' AS DATE), 112) AS c", 'sonuc', [['2026-03', '05.03.2026', '2026']]], // CONVERT uzunluğa keser (SQL Server ile aynı)
  ['sqlite', 'WITH r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n % 2 = 1 OR n < 5) SELECT COUNT(*) FROM r', 'sonuc', [[6]]],
  ['pg', 'WITH RECURSIVE a(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM a WHERE n < 3), b(m) AS (SELECT n FROM a UNION ALL SELECT m + 10 FROM b WHERE m < 20) SELECT COUNT(*) FROM b', 'sonuc', [[9]]],
  ['pg', 'SELECT a.x FROM (WITH RECURSIVE s(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM s) SELECT x FROM s) a', 'hata', /1\.000\.000|2\.000\.000/],
];
if (process.argv[2] === 'cocuk') {
  const [d, sql] = JSON.parse(process.argv[3]);
  const ctx = { console }; ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(root + '/dialect.js', 'utf8'), ctx, { filename: 'dialect.js' });
  require(root + '/vendor/sql-asm.js')().then(SQL => {
    const db = new SQL.Database(); ctx.SQLP_DIALECT.register(db);
    const r = ctx.SQLP_DIALECT.runDialect(db, sql, d, {});
    const son = r.sets && r.sets.length ? r.sets[r.sets.length - 1].values : null;
    process.stdout.write(JSON.stringify({ error: r.error || null, values: son }));
  });
  return;
}
let kirmizi = 0;
for (const [d, sql, tur, bek] of DURUMLAR) {
  const t0 = Date.now();
  const c = spawnSync(process.execPath, [__filename, 'cocuk', JSON.stringify([d, sql])], { timeout: 60000, encoding: 'utf8' });
  const sure = Date.now() - t0;
  let sonuc = null; try { sonuc = JSON.parse(c.stdout); } catch (e) { /* donma ya da çökme */ }
  try {
    assert.ok(sonuc, `sonuç yok (${c.signal ? 'donma: ' + Math.round(sure / 1000) + ' sn sonra durduruldu' : 'çıkış ' + c.status + ' ' + String(c.stderr).slice(0, 200)})`);
    if (tur === 'hata') assert.match(String(sonuc.error), bek, 'anlaşılır hata bekleniyordu: ' + sonuc.error);
    else { assert.equal(sonuc.error, null, 'hata beklenmiyordu: ' + sonuc.error); assert.deepEqual(sonuc.values, bek); }
    console.log(`TAMAM ${d} ${sure} ms · ${sql.slice(0, 70)}`);
  } catch (e) { kirmizi++; console.error(`KIRMIZI ${d} · ${sql.slice(0, 70)}\n  ${e.message}`); }
}
if (kirmizi) process.exit(1);
console.log('Özyineleme koruması: ' + DURUMLAR.length + ' durum geçti.');
