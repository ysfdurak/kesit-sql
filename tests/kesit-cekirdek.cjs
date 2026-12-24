// Kesit ortak parçaları (kesit-kayit.js, kesit-tekrar.js) beş depoda aynıdır. Bu dosyayı esitle.mjs yazar; elle değişmez.
// Kopya farklıysa: değişikliği ysfdurak.com/sablonlar/kesit-cekirdek/ içinde yap, sonra esitle.mjs'yi beş depoda çalıştır.
const { createHash } = require('node:crypto'), { readFileSync } = require('node:fs'), { join } = require('node:path');
const OZET = {
  "kesit-kayit.js": "62e162059f150e58dcc00d368dcb213154bf22839359857ab97091a2edb4b69e",
  "kesit-tekrar.js": "031505e2761ef068e932445e583ba7deee41cfaf192ab83c47037197502988f6"
};
for (const [f, o] of Object.entries(OZET)) {
  const s = createHash('sha256').update(readFileSync(join(__dirname, "..", f))).digest('hex');
  if (s !== o) { console.error(f + ' ortak kaynaktan farklı: elle değiştirme, ysfdurak.com/sablonlar/kesit-cekirdek/ içinde değiştir.'); process.exit(1); }
}
console.log('Kesit ortak parçaları kaynakla aynı.');
