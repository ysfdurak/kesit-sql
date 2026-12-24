// Kesit ortak sözlüğü (kullanıcı kararı, 19 Aralık 2026): beş Kesit'te aynı şey aynı adla görünür.
// Bu dosya beş Kesit'te aynıdır; yalnız DOSYALAR (arayüz metni taşıyan dosyalar) depoya göre değişir.
// Çalıştırma: node tests/ortak-sozluk.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const DOSYALAR = ["index.html", "kesit-kayit.js"];
const kok = path.resolve(__dirname, '..');
const metin = DOSYALAR.map(f => fs.readFileSync(path.join(kok, f), 'utf8')).join('\n');
const KAYIT_YAZILAMADI = 'İlerleme bu tarayıcıya kaydedilemedi: depolama dolu ya da kapalı (gizli pencere). Kaybetmemek için İlerlemem sayfasından yedeği indir.';
const OLMALI = { 'Kesit ana sayfasına dönüş (24 Aralık 2026)': '‹ Kesit</a>', 'aile bağlantısı': 'Kesit ana sayfası', 'dersler arası geçiş': 'Dersler arası geçiş', 'önceki ders': '← Önceki', 'sonraki ders': 'Sonraki →', 'cevabı denetleyen düğme': 'Kontrol et', 'ilerleme sayfası': 'İlerlemem', 'yedek indirme': 'Yedeği indir', 'yedekten yükleme': 'Yedekten geri yükle', 'kayıt yazılamadı iletisi': KAYIT_YAZILAMADI, 'editörü başa alma': '>Sıfırla<' };
const OLMAMALI = [/>\s*Denetle\s*</, /['">]Profil['<]/, /<h1>Profil<\/h1>/, /Profil(’|\\')(de|den|e) /, /İlerlemeyi indir/, /İlerlemeyi dosyaya kaydet/, />\s*Dosyadan yükle/, /Yedek yükle(?![a-zçğıöşü])/, /data-act="reset-ed">Baştan başla/,
  /Tarayıcı ilerlemeni kaydedemedi/, /ilerlemeyi kaydetmeye izin vermiyor/, /İlerleme kaydedilemedi: tarayıcı depolaması dolu/, /Tarayıcıya kayıt yapılamadı/];
for (const [ad, s] of Object.entries(OLMALI)) assert.ok(metin.includes(s), `${ad}: "${s}" yok`);
for (const d of OLMAMALI) { const m = metin.match(d); assert.ok(!m, `sözlük dışı ad: ${m && m[0]}`); }
console.log(`Ortak sözlük: ${Object.keys(OLMALI).length} ad var, ${OLMAMALI.length} eski ad yok (${DOSYALAR.length} dosya).`);
