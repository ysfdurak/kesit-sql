// İçerik sayıları: README, sayfa açıklamaları ve İngilizce turda yazan ders/alıştırma sayısı içerikle aynı mı?
// Sayılar ders dosyalarından hesaplanır (index.html'deki betik sırasıyla); uygulamanın ana sayfası da aynı toplamı gösterir.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const kok = path.join(__dirname, '..'), oku = f => fs.readFileSync(path.join(kok, f), 'utf8');
const html = oku('index.html'), w = { console };
w.window = w; w.self = w; vm.createContext(w);
for (const [, f] of html.matchAll(/<script\b[^>]*?src="?([\w-]+\.js)"?[^>]*>/g)) if (/^(db|hv|lk|ik|bk|ops|sis|dialect|plan-ciktilari|c\d+|cx)\.js$/.test(f)) vm.runInContext(oku(f), w, { filename: f });
const D = w.SQLP_LESSONS, ders = D.length, al = D.reduce((n, l) => n + (l.ex || []).length, 0);
const tr = al.toLocaleString('tr-TR'), en = al.toLocaleString('en-US'), hata = [];
const bak = (f, re, beklenen) => { const m = [...oku(f).matchAll(re)]; if (!m.length) hata.push(`${f}: sayı bulunamadı`); m.forEach(x => { if (x[1] !== String(ders) || x[2] !== beklenen) hata.push(`${f}: "${x[0]}" → ${ders} / ${beklenen} olmalı`); }); };
bak('README.md', /(\d+) ders, ([\d.]+) alıştırma/g, tr);
bak('index.html', /(\d+) ders, ([\d.]+) (?:otomatik denetlenen )?alıştırma/g, tr);
bak('en-tour.js', /(\d+) lessons, ([\d,]+) exercises/g, en);
if (hata.length) { console.error(hata.join('\n')); process.exit(1); }
console.log(`Sayılar içerikle aynı: ${ders} ders, ${tr} alıştırma.`);
