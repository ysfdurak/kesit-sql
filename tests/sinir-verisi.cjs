// Sınır verisi (19 Aralık 2026, kullanıcı kararı): sınır anlatan alıştırmanın verisinde sınırda satır olur, yoksa `>` ile `>=`
// (ya da "en son" ile "en düşük") farkı sonuç vermez ve yanlış cevap "Doğru" alır. Hazır veritabanı (base-*.b64.txt) okunur.
// Çalıştırma: node tests/sinir-verisi.cjs (araclar/denetim içinde npm ci gerekir: sql.js)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const kok = path.resolve(__dirname, '..');
const dosya = fs.readdirSync(kok).find(f => /^base-.*\.b64\.txt$/.test(f));
require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js')().then(SQL => {
  const db = new SQL.Database(zlib.gunzipSync(Buffer.from(fs.readFileSync(path.join(kok, dosya), 'utf8'), 'base64')));
  const q = s => JSON.stringify(db.exec(s).map(r => r.values));
  // case/1: 45000 altı Junior, 45000–79999 Mid, 80000 ve üzeri Senior
  assert.ok(Number(db.exec('SELECT COUNT(*) FROM employees WHERE salary = 45000')[0].values[0][0]) >= 1, '45000 maaşlı çalışan yok');
  assert.ok(Number(db.exec('SELECT COUNT(*) FROM employees WHERE salary = 80000')[0].values[0][0]) >= 1, '80000 maaşlı çalışan yok');
  const dogru = "SELECT first_name, CASE WHEN salary < 45000 THEN 'J' WHEN salary < 80000 THEN 'M' ELSE 'S' END FROM employees ORDER BY emp_id";
  assert.notEqual(q(dogru), q(dogru.replace('salary < 45000', 'salary <= 45000')), '45000 sınırı yanlış cevabı ayırmıyor');
  assert.notEqual(q(dogru), q(dogru.replace('salary < 80000', 'salary <= 80000')), '80000 sınırı yanlış cevabı ayırmıyor');
  // having/9: 2024'te en az 20 gün hastalık izni
  const izin = op => `SELECT COUNT(*) FROM (SELECT emp_id FROM ik_leaves WHERE leave_type = 'hastalık' AND start_date >= '2024-01-01' GROUP BY emp_id HAVING SUM(days) ${op} 20)`;
  assert.notEqual(q(izin('>=')), q(izin('>')), 'tam 20 gün hastalık izni olan kişi yok');
  // oracle-1z0/8: en son fiyat ≠ en düşük fiyat
  const son = 'SELECT u.product_id, u.new_price FROM price_updates u WHERE u.updated_at = (SELECT MAX(x.updated_at) FROM price_updates x WHERE x.product_id = u.product_id) ORDER BY 1';
  assert.notEqual(q(son), q('SELECT product_id, MIN(new_price) FROM price_updates GROUP BY product_id ORDER BY 1'), 'en son fiyat ile en düşük fiyat aynı');
  assert.notEqual(q(son), q('SELECT product_id, MAX(new_price) FROM price_updates GROUP BY product_id ORDER BY 1'), 'en son fiyat ile en yüksek fiyat aynı');
  console.log('Sınır verisi: 45000/80000 maaş, 20 gün hastalık izni ve en son fiyat yanlış cevapları ayırıyor.');
});
