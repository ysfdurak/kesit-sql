// Projenin dışarıda yazılan sayıları (ysfdurak.com ve Kesit ana sayfası) buradan okunur: sayilar.json. Sayılar içerikten çıkar, elle yazılmaz.
//   node tools/sayilar.cjs            sayilar.json'ı yazar
//   node tools/sayilar.cjs --kontrol  dosya ya da belgedeki sayı içerikten gerideyse durur (CI)
// Anlatım: https://github.com/ysfdurak/ysfdurak.com/blob/main/docs/SAYILAR.md
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const kok = path.join(__dirname, '..'), oku = (f) => fs.readFileSync(path.join(kok, f), 'utf8');
const tr = (n) => n.toLocaleString('tr-TR');

function say() {
  const w = { console }; w.window = w; w.self = w; vm.createContext(w);
  for (const [, f] of oku('index.html').matchAll(/<script\b[^>]*?src="?([\w-]+\.js)"?[^>]*>/g))
    if (/^(db|hv|lk|ik|bk|ops|sis|dialect|plan-ciktilari|c\d+|cx)\.js$/.test(f)) vm.runInContext(oku(f), w, { filename: f });
  return { ders: w.SQLP_LESSONS.length, alistirma: w.SQLP_LESSONS.reduce((n, l) => n + (l.ex || []).length, 0), pratik: w.SQLP_PRACTICE.length };
}

// Belgede yazan hâli: sayı değişince belge de değişsin
const belge = (s) => ({ 'README.md': [`${tr(s.ders)} ders, ${tr(s.alistirma)} alıştırma, ${tr(s.pratik)} pratik görevi`] });

(async () => {
  const s = await say(), metin = JSON.stringify(s, null, 2) + '\n';
  for (const [k, n] of Object.entries(s)) if (!Number.isInteger(n) || n < 1) throw new Error(`${k}: sayılamadı (${n})`);
  if (!process.argv.includes('--kontrol')) { fs.writeFileSync(path.join(kok, 'sayilar.json'), metin); console.log(metin.trim()); return; }
  const hata = [];
  if (oku('sayilar.json') !== metin) hata.push('sayilar.json içerikten geride: node tools/sayilar.cjs');
  for (const [f, l] of Object.entries(belge(s))) for (const x of l) if (!oku(f).includes(x)) hata.push(`${f}: "${x}" yazmıyor (içerikten sayılan)`);
  if (hata.length) { console.error(hata.join('\n')); process.exit(1); }
  console.log('Sayılar içerikle aynı: ' + JSON.stringify(s));
})();
