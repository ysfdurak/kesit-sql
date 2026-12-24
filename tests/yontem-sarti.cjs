// Yöntem şartı (19 Aralık 2026, kullanıcı kararı): görev "X ile yap" diyorsa X'siz cevap "Doğru" almaz.
// Çalıştırma: node tests/yontem-sarti.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
global.window = global;
const c = require('../araclar/denetim/load.js'); const DX = c.SQLP_DIALECT;
const DIDS = DX.DIALECTS.map(d => d.id);
const items = []; c.SQLP_LESSONS.forEach(l => (l.ex || []).forEach((e, i) => { if (e.t === 'sql') items.push({ id: l.id + '#' + (i + 1), e }); }));
c.SQLP_PRACTICE.forEach(p => items.push({ id: 'P:' + p.id, e: p }));
const ex = (l, n) => c.SQLP_LESSONS.find(x => x.id === l).ex[n - 1];
const pr = id => c.SQLP_PRACTICE.find(x => x.id === id);

// 1. Anahtar çözüm (ve başka diyalekte çevrilmiş hâli) kendi şartını geçer
let sartli = 0; const kotu = [];
for (const { id, e } of items) {
  if (!DX.yontemSartlari(e).length) continue; sartli++;
  const base = e.base || 'sqlite';
  for (const d of e.dl || (base === 'sqlite' ? DIDS : [base])) {
    const src = d === base ? e.sol : ((e.v && e.v[d]) || (base === 'sqlite' ? DX.forward(e.sol, d) : null));
    if (src && DX.mustFail(e, src, d)) kotu.push(`${id}@${d}`);
  }
}
assert.deepEqual(kotu, [], 'anahtar çözüm kendi yöntem şartını geçmeli');
assert.ok(sartli >= 200, `yöntem adı geçen görev sayısı beklenenden az: ${sartli}`);

// 2. Aynı sonucu başka yöntemle veren cevap reddedilir (kör testte "Doğru" alanlar)
const pencere = 'SELECT d.name AS departman, x.first_name, x.salary FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC) r FROM employees) x JOIN departments d ON d.dept_id = x.dept_id WHERE r <= 2';
assert.match(DX.mustFail(ex('ts-apply', 1), pencere, 'tsql'), /CROSS APPLY ile/);
assert.match(DX.mustFail(ex('ranking', 1), 'SELECT name, price, (SELECT COUNT(DISTINCT p2.price) FROM products p2 WHERE p2.price > p.price) + 1 AS sira FROM products p', 'sqlite'), /DENSE_RANK ile/);
assert.match(DX.mustFail(pr('i208'), "UPDATE dbo.departments SET name = N'Veri ve Yapay Zekâ' WHERE dept_id = 3; INSERT INTO dbo.departments VALUES (9, N'Kalite', N'İzmir');", 'tsql'), /MERGE ile/);
// 3. "ALL veya MAX ile": ikisi de geçer; "MAX ile de yazılabilir" şart değildir; "ROW_NUMBER ve COUNT ile" ikisini ister
const all = ex('exists-anyall', 3);
assert.equal(DX.yontemSartlari(all).length, 1);
assert.equal(DX.yontemSartlari(ex('exists-anyall', 7)).length, 0);
assert.equal(DX.yontemSartlari(ex('mk-medyan', 5)).length, 2);
// 4. OUTER sözcüğü isteğe bağlıdır (KSQ-02): RIGHT JOIN = RIGHT OUTER JOIN, FULL JOIN = FULL OUTER JOIN
let outer = 0;
for (const { id, e } of items) for (const s of DX.yontemSartlari(e)) {
  if (!/JOIN/.test(s.re) || /CROSS/.test(s.re)) continue; outer++;
  const kisa = e.sol.replace(/\b(LEFT|RIGHT|FULL)\s+OUTER\s+JOIN\b/gi, '$1 JOIN'), uzun = kisa.replace(/\b(LEFT|RIGHT|FULL)\s+JOIN\b/gi, '$1 OUTER JOIN');
  for (const q of [kisa, uzun]) assert.equal(DX.mustFail(e, q, e.base || 'sqlite'), '', `${id}: aynı komutun öteki yazımı reddediliyor`);
}
assert.ok(outer >= 6, `JOIN şartlı görev: ${outer}`);
for (const { id, e } of items) for (const m of e.must || []) assert.ok(!/(LEFT|RIGHT|FULL)\\s\+JOIN/.test(m.re), `${id}: elle yazılmış şart OUTER'ı kabul etmeli: ${m.re}`);
// 5. "X kullan" kipi ve "#tablo" oluşturma (KSQ-03): metnin istediği yöntem olmadan aynı sonuç sayılmaz
const reddet = (e, q, d, re) => assert.match(DX.mustFail(e, q, d) || '', re);
reddet(ex('ts-gecici', 1), 'SELECT COUNT(*) FROM products WHERE price > 2000;', 'tsql', /#pahali geçici tablosunu/);
reddet(ex('ts-gecici', 3), 'SELECT TOP 3 city, COUNT(*) musteri FROM customers WHERE city IS NOT NULL GROUP BY city ORDER BY COUNT(*) DESC, city', 'tsql', /#sehir geçici tablosunu/);
reddet(ex('mantik', 7), "SELECT COUNT(*) AS adet FROM lk_orders WHERE payment <> 'nakit' AND status = 'teslim'", 'sqlite', /NOT ile/);
reddet(ex('collation', 5), "SELECT name, restaurant_id FROM lk_menu_items WHERE name LIKE '%ayran%'", 'sqlite', /LOWER ile/);
reddet(ex('ts-donusum', 1), "SELECT name, CASE WHEN stock = 0 THEN N'Tükendi' WHEN stock < 20 THEN N'Az' ELSE N'Var' END AS durum FROM products", 'tsql', /IIF ile/);
for (const [l, n] of [['veri-seti', 4], ['upsert', 4], ['ts-top', 3], ['ts-metin', 2], ['ts-donusum', 2], ['ts-json', 2], ['bq-dizi', 3], ['bi-hazirlik', 4]]) assert.ok(DX.yontemSartlari(ex(l, n)).length + (ex(l, n).must || []).length >= 1, `${l}/${n}: "kullan" diyen görevde yöntem aranmıyor`);
// SELECT INTO yerine CREATE TABLE + INSERT de geçici tablodur; "kullanıcı", "kullanabilirsin" şart doğurmaz
assert.equal(DX.mustFail(ex('ts-gecici', 1), 'CREATE TABLE #pahali (product_id INT); INSERT INTO #pahali SELECT product_id FROM products WHERE price > 2000; SELECT COUNT(*) FROM #pahali;', 'tsql'), '');
assert.equal(DX.yontemSartlari({ q: 'COUNT kullanıcı sayısı; IFNULL kullanabilirsin.', sol: 'SELECT COUNT(*), IFNULL(1, 2)' }).length, 0);
console.log(`Yöntem şartı: ${sartli} görevde türetildi; anahtar çözümler geçti, başka yöntemli cevaplar reddedildi.`);
