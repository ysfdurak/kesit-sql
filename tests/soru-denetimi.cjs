// Şıklar cevabı ele vermesin: konuyu bilmeyen çözücü (yalnız uzunluk, noktalama ve sözcük seçimine bakar)
// soruların kaçını biliyor? Aralık 2026: "bilmeden doğru yapıyorum" geri bildirimi üzerine.
// Sınır, bugünkü ölçümün biraz üstüdür; yeni içerik oranı yükseltirse durur. Sınır yükseltilmez, şık düzeltilir.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { topla } = require('./soru/topla.cjs'), { olc, yaz } = require('./soru/kor-cozucu.cjs');
const kok = path.join(__dirname, '..');
const dosyalar = [...fs.readFileSync(path.join(kok, 'index.html'), 'utf8').matchAll(/src="([a-z0-9_-]+\.js)[^"]*"/g)].map(m => m[1]).filter(f => !/^(app|db|sw|sync|recovery)\.js/.test(f));
const sorular = topla(dosyalar.map(f => path.join(kok, f)));
assert(sorular.length >= 800, 'yalnız ' + sorular.length + ' soru bulundu: toplayıcı içeriği okuyamıyor, denetim geçersiz');
const r = olc(sorular);
console.log(yaz('Kesit SQL', r));
assert(r.kor <= 0.36, 'şıklar cevabı ele veriyor; en kolaylar:\n' + r.eleVerenler.slice(0, 15).map(x => x.id + ' ' + x.q.slice(0, 80)).join('\n'));
assert(r.enUzun <= 0.40 && r.enKisa <= 0.40, 'doğru şık boyundan anlaşılıyor');
assert(r.ortak <= 0.33, 'öteki şıklarla en çok parça paylaşan şık doğru çıkıyor: yanlışlar ikişerli karşıt düzende yazılmalı');
assert.deepEqual(r.azSik.map(x => x.id + ' ' + x.q.slice(0, 60)), [], 'dört şıkkı olmayan soru var');
