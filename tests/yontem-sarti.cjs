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
console.log(`Yöntem şartı: ${sartli} görevde türetildi; anahtar çözümler geçti, başka yöntemli cevaplar reddedildi.`);
