/* Veri üreteçleri tohum SQL'ini tembel üretir; tarayıcı hazır veritabanını db.js'teki SQLP_SEED_HASH_HAZIR ile seçer.
   Bu test: sabit, gerçekten hesaplanan özetle aynı mı ve o adla bir base dosyası var mı? Ayrıca yüklemenin üretimi
   tetiklemediğini (açılışta ana iş parçacığı boş kalsın) ve i_esleme.js gibi tek dosya kullanımının çalıştığını sınar. */
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), assert = require('node:assert/strict');
const kok = path.resolve(__dirname, '..');
const yukle = (dosyalar, ctx = {}) => { ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); for (const f of dosyalar) vm.runInContext(fs.readFileSync(path.join(kok, f), 'utf8'), ctx, { filename: f }); return ctx; };
const VERI = ['db.js', 'hv.js', 'lk.js', 'ik.js', 'bk.js', 'ops.js', 'sis.js'];
let t = Date.now(); const c = yukle(VERI); const yuk = Date.now() - t;
assert.ok(yuk < 1500, 'veri dosyalarını yüklemek ' + yuk + ' ms sürdü: üretim tembel değil mi?');
const d = Object.getOwnPropertyDescriptor(c, 'SQLP_SEED'); assert.ok(d && d.get && d.get.parcalar.length === VERI.length, 'her veri dosyası tembel kayıt bırakmalı');
const h = c.SQLP_SEED_HASH();
assert.equal(c.SQLP_SEED_HASH_HAZIR, h, 'db.js SQLP_SEED_HASH_HAZIR eski: araclar/denetim içinde node make_base.js çalıştır');
assert.ok(fs.existsSync(path.join(kok, 'base-' + h + '.b64.txt')), 'base-' + h + '.b64.txt yok');
assert.ok(c.SQLP_SEED.includes('CREATE TABLE bk_trips') && c.SQLP_SEED.startsWith(c.SQLP_SEED.slice(0, 10)));
const tek = yukle([], { SQLP_SEED: '' }); vm.runInContext(fs.readFileSync(path.join(kok, 'bk.js'), 'utf8'), tek);
assert.ok(/^\s*CREATE TABLE bk_/m.test(tek.SQLP_SEED) && !tek.SQLP_SEED.includes('CREATE TABLE hv_'), 'tek dosya (bk.js) kullanımı bozuk');
tek.SQLP_SEED = 'x'; assert.equal(tek.SQLP_SEED, 'x', 'SQLP_SEED atanabilmeli');
console.log('Tohum özeti', h, 'doğrulandı; yükleme', yuk, 'ms.');
