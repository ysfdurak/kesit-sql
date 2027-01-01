/* PostgreSQL kipinde metinden sayıya çevirme ve eksi sayılı LEFT/RIGHT (ileri hoyrat bulgusu, 1 Ocak 2027). Beklenenler gerçek
   PostgreSQL 16 sunucusunda tek tek çalıştırılıp yazıldı. Eskiden 'abc'::int iletisiz 0 veriyordu: kirli veriyi temizleyen
   öğrenci bozuk satırı 0 sanıyordu. Öteki türlerin kuralı değişmemeli. Çalıştırma: node tests/sayi-cevirme.cjs */
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const DURUMLAR = [
  ['pg', "CAST('abc' AS INT)", 'ERROR: invalid input syntax for type integer: "abc"'],
  ['pg', "'5.5'::int", 'ERROR: invalid input syntax for type integer: "5.5"'],
  ['pg', "''::int", 'ERROR: invalid input syntax for type integer: ""'],
  ['pg', "'1,5'::int", 'ERROR: invalid input syntax for type integer: "1,5"'],
  ['pg', "'99999999999'::int", 'ERROR: value "99999999999" is out of range for type integer'],
  ['pg', "'40000'::smallint", 'ERROR: value "40000" is out of range for type smallint'],
  ['pg', "'abc'::numeric", 'ERROR: invalid input syntax for type numeric: "abc"'],
  ['pg', "''::numeric(10,2)", 'ERROR: invalid input syntax for type numeric: ""'],
  ['pg', "'1,5'::numeric", 'ERROR: invalid input syntax for type numeric: "1,5"'],
  ['pg', "'abc'::double precision", 'ERROR: invalid input syntax for type double precision: "abc"'],
  ['pg', "''::real", 'ERROR: invalid input syntax for type real: ""'],
  ['pg', "' 5 '::int", 5], ['pg', "'+7'::int", 7], ['pg', "'-7'::int", -7], ['pg', "'1_000'::int", 1000], ['pg', "'99999999999'::bigint", 99999999999],
  ['pg', "' 12.50 '::numeric", 12.5], ['pg', "'1e3'::numeric", 1000], ['pg', "'.5'::numeric", 0.5], ['pg', "'5.'::numeric", 5], ['pg', "'12.345'::numeric(10,2)", 12.35],
  ['pg', '2.5::int', 3], ['pg', '(-2.5)::int', -3], ['pg', 'NULL::int', null], ['pg', "NULLIF('', '')::int", null],
  ['pg', "CASE WHEN 'abc' ~ '^[0-9]+$' THEN 'abc'::int ELSE -1 END", -1],
  ['pg', "LEFT('Ahmet', -2)", 'Ahm'], ['pg', "RIGHT('Ahmet', -2)", 'met'], ['pg', "LEFT('Ahmet', -9)", ''], ['pg', "RIGHT('Ahmet', -9)", ''],
  ['pg', "LEFT('Ahmet', 2)", 'Ah'], ['pg', "RIGHT('Ahmet', 2)", 'et'], ['pg', "LEFT('Ahmet', 0)", ''], ['pg', "RIGHT('Ahmet', 0)", ''], ['pg', "LEFT('Ahmet', NULL)", null],
  // MySQL sayı olmayan metni uyarıyla 0 yapar, eksi uzunlukta boş metin verir; SQL Server TRY_CAST NULL verir
  ['mysql', "CAST('abc' AS SIGNED)", 0], ['mysql', "LEFT('Ahmet', -2)", ''], ['mysql', "RIGHT('Ahmet', 2)", 'et'],
  ['tsql', "TRY_CAST('abc' AS INT)", null], ['tsql', "LEFT('Ahmet', 2)", 'Ah'],
];
const ctx = { console }; ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(root + '/dialect.js', 'utf8'), ctx, { filename: 'dialect.js' });
require(root + '/vendor/sql-asm.js')().then((SQL) => {
  let kirmizi = 0;
  const calis = (d, ifade) => { const db = new SQL.Database(); ctx.SQLP_DIALECT.register(db); const r = ctx.SQLP_DIALECT.runDialect(db, ifade, d, { env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } }); db.close(); return r; };
  for (const [d, ifade, bek] of DURUMLAR) {
    const r = calis(d, `SELECT ${ifade} AS a`), cikan = r.error ? String(r.error) : r.sets[r.sets.length - 1].values[0][0];
    try { assert.equal(cikan, bek); } catch (e) { kirmizi++; console.error(`KIRMIZI ${d} ${ifade}: beklenen ${JSON.stringify(bek)}, çıkan ${JSON.stringify(cikan)}`); }
  }
  // Sütundaki tek bozuk satır sorguyu durdurur; süzülünce çalışır
  const t = "WITH v(x) AS (VALUES ('12'), (' 7 '), ('yok')) ";
  if (!/type integer: "yok"/.test(calis('pg', t + 'SELECT SUM(x::int) AS a FROM v').error || '')) { kirmizi++; console.error('KIRMIZI sütundaki bozuk satır 0 sayıldı'); }
  const s = calis('pg', t + "SELECT SUM(x::int) AS a FROM v WHERE x ~ '^ *[0-9]+ *$'"); if (s.error || s.sets[0].values[0][0] !== 19) { kirmizi++; console.error('KIRMIZI süzülen sütun toplanmadı: ' + (s.error || JSON.stringify(s.sets[0].values))); }
  // WHERE … AND …: PostgreSQL ucuz koşulu önce sınar, eşitlerde yazılış sırası; FILTER'da yazıldığı gibi (beklenenler gerçek sunucudan)
  const H = 'ERROR: invalid input syntax for type integer: "yok"', v2 = "WITH v(x, n) AS (VALUES ('12', 1), (' 7 ', 2), ('yok', 3), ('3', 4)) ";
  const KOSUL = [["x::int > 5 AND x ~ '^ *[0-9]+ *$'", '12, 7 '], ["x ~ '^ *[0-9]+ *$' AND x::int > 5", '12, 7 '], ["CAST(x AS INT) > 5 AND x ~ '^ *[0-9]+ *$' AND n < 9", '12, 7 '], ["x::int BETWEEN 5 AND 20 AND x <> 'yok'", '12, 7 '],
    ["x::int > 5 AND n + 0 <> 3", '12, 7 '], ["x::int > 5 AND n * 1 + 0 <> 3", H], ["x::int > 5 AND n IN (1, 2, 4)", '12, 7 '], ["x::int > 5 AND n IN (1,2,4,5,6,7,8,9)", H], ["x::int > 5 AND (n = 1 OR n = 2)", '12, 7 '],
    ["x::int > 5 AND length(trim(x)) <> 3", H], ["x::int > 5 AND x IS NOT NULL", H], ["x::int > 5 OR x ~ 'y'", H], ["x::int > 5 AND CASE WHEN n = 3 THEN false ELSE true END", '12, 7 '], ["x::int > 5 -- önce\n AND x !~* 'YOK'", '12, 7 ']];
  const kos = (sql, bek) => { const r = calis('pg', sql), c = r.error ? String(r.error) : r.sets[0].values.map(x => x[0]).join(','); if (c !== bek) { kirmizi++; console.error(`KIRMIZI koşul sırası ${sql.replace(v2, '')}: beklenen ${bek}, çıkan ${c}`); } };
  for (const [w, bek] of KOSUL) kos(`${v2}SELECT x FROM v WHERE ${w} ORDER BY n`, bek);
  kos(v2 + "SELECT COUNT(*) FILTER (WHERE x::int > 5 AND x ~ '^ *[0-9]+ *$') AS a FROM v", H);
  kos(v2 + "SELECT a.x FROM v a WHERE a.x::int > 5 AND a.x ~ '[0-9]' AND a.n IN (SELECT b.n FROM v b WHERE b.x::int > 1 AND b.x ~ '[0-9]') ORDER BY a.n", '12, 7 ');
  if (kirmizi) process.exit(1);
  console.log(`Metinden sayıya çevirme: ${DURUMLAR.length + KOSUL.length + 4} durum gerçek sunucuyla aynı.`);
});
