// <head>'de CSP meta satırından sonra gerekçesiz engelleyen betik kalmasın (1 Ocak 2027).
// <meta http-equiv="Content-Security-Policy"> Chrome'un önden tarayıcısını (preload scanner) kapatır: ardından gelen her
// defer/async olmayan <script src> bir öncekinin çalışması bitince istenir ve ilk boyamayı bekletir. Depo vakası sayfasında
// vendor/sql-asm.js (1,3 MB) yavaş 4G'de ilk boyamayı ~9,6 sn'ye çıkarıyordu; defer ile ~2,2 sn.
// Bilerek engelleyen betik yalnız İZINLI listesinde durur, yanında nedeni yazılır.
//   node tests/engelleyen-betik.cjs            # depodaki bütün .html dosyaları
//   node tests/engelleyen-betik.cjs a.html ... # yalnız verilen dosyalar
const { readFileSync, readdirSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');

const IZINLI = {
  // Adres taşıma: eski adreste sayfa çizilmeden yönlendirmeli, bu yüzden bilerek engelleyen (ysfdurak.com/sablonlar/tasima).
  'tasima.js': 'eski adreste hemen yönlendirir',
};
const ATLA = new Set(['.git', 'node_modules', 'vendor']);
const kok = join(__dirname, '..');

function gez(d, out) {
  for (const a of readdirSync(d)) {
    if (ATLA.has(a)) continue;
    const p = join(d, a);
    if (statSync(p).isDirectory()) gez(p, out);
    else if (a.endsWith('.html')) out.push(p);
  }
  return out;
}

function engelleyenler(html) {
  const bas = html.split(/<\/head>/i)[0];
  const i = bas.search(/<meta[^>]+http-equiv=["']?Content-Security-Policy/i);
  if (i < 0) return [];
  return [...bas.slice(i).matchAll(/<script\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((t) => /\bsrc=/i.test(t) && !/\b(defer|async)\b/i.test(t) && !/type=["']?module/i.test(t))
    .map((t) => t.match(/\bsrc=["']?([^"'\s>]+)/i)[1])
    .filter((src) => !IZINLI[src.split('/').pop()]);
}

const dosyalar = process.argv.length > 2 ? process.argv.slice(2) : gez(kok, []);
let hata = 0;
for (const f of dosyalar) {
  const e = engelleyenler(readFileSync(f, 'utf8'));
  if (e.length) {
    hata++;
    console.error(`${relative(kok, f) || f}: CSP satırından sonra engelleyen betik: ${e.join(', ')}. defer ekle (kullanan satır içi kod DOMContentLoaded'ı beklesin) ya da gerekçesiyle IZINLI'ya yaz.`);
  }
}
if (hata) process.exit(1);
console.log(`${dosyalar.length} HTML dosyasında CSP satırından sonra gerekçesiz engelleyen betik yok.`);
