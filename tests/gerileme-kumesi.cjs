// Gerileme kümesi (27 Aralık 2026, kesit-5-01): doğru bir sonuç NULL'a ya da başka bir değere dönemez.
// Neden var: PostgreSQL ve Oracle kipinde tarih + INTERVAL '3' DAY (takma adsız) sessizce NULL olmuştu. İki denetim kaçırdı, çünkü ne ders
// çözümlerinde ne yeni sorgularda bu yazım vardı ve önceki sürümde doğru olan yazımlar tutulmuyordu.
// Küme: INTERVAL yazımları x sorgudaki yerler ve bağımsız denetçilerin sorguları. Beklenen: gerçek PostgreSQL ya da gerçek Oracle.
// Çalıştırma: node tests/gerileme-kumesi.cjs   (araclar/denetim içinde npm ci gerekir). Düzelen sorgunun işaretini kaldırma: --isaretle
// Bilinen farkın yeni değerini bilerek sabitleme: --isaretle --sabitle (fark tek tek açıklanmadan yapılmaz)
const fs = require('fs'), path = require('path'); global.window = global;
const kok = path.join(__dirname, '..'), den = path.join(kok, 'araclar/denetim');
const c = require(path.join(den, 'load.js')), DX = c.SQLP_DIALECT;
{ const dc = [], tc = [], all = [], dt = [], nc = []; for (const t of Object.keys(c.SQLP_COLMETA)) for (const [col, ty] of c.SQLP_COLMETA[t]) { all.push(col); if (/date/.test(ty)) dc.push(col); if (ty === 'datetime') dt.push(col); if (/^text/.test(ty)) tc.push(col); if (/^(money|dec|rate|coord|real)$|^decimal/.test(ty)) nc.push(col); else if (/^(int|bigint|bit)$/.test(ty)) nc.push('!' + col); } DX.setSchemaHints(dc, tc, all, dt, nc); }
const aralik = s => { const m = s.match(/^(?:(-?\d+) days? ?)?(?:(-?)(\d+):(\d\d):(\d\d(?:\.\d+)?))?$/); if (!s || !m || !(m[1] || m[3])) return null; const t = m[3] ? (+m[3] * 3600 + +m[4] * 60 + +m[5]) / 86400 : 0; return +(m[1] || 0) + (m[2] ? -t : t); };
const duz = v => { if (v === null || v === undefined) return null; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'number') return Math.round(v * 1e4) / 1e4; const s = String(v).replace(/\+00$/, '').replace(/ 00:00:00$/, ''); return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(s * 1e4) / 1e4 : s; };
// sunucu aralığı "3 days 04:00:00" yazar, motor aynı değeri gün sayısı olarak gösterir: gösterim farkı, yanlış değil
const es = (b, m) => { b = duz(b); m = duz(m); if (b === m) return true; if (typeof b === 'string' && typeof m === 'number') { const a = aralik(b); return a !== null && Math.abs(a - m) < 1e-3; } return false; };
const SETLER = [['pg', 'gerileme-pg.json'], ['oracle', 'gerileme-oracle.json'], ['tsql', 'gerileme-tsql.json'], ['mysql', 'gerileme-mysql.json'], ['bq', 'gerileme-bq.json']].filter(x => fs.existsSync(path.join(__dirname, 'veri', x[1])));
require(path.join(den, 'node_modules/sql.js/dist/sql-asm.js'))().then(SQL => {
  const TABAN = require(path.join(den, 'base.js'))(SQL, c), kirik = [], yaz = process.argv.includes('--isaretle'); let say = 0, bilinen = 0;
  for (const [kip, dosya] of SETLER) {
    const yol = path.join(__dirname, 'veri', dosya); let ham = fs.readFileSync(yol, 'utf8'); const V = JSON.parse(ham);
    for (const K of V.kumeler) {
      const db = new SQL.Database(TABAN); c.SQLP_REGISTER(db); DX.register(db); const env = { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false };
      const kos = sql => { let r; try { r = DX.runDialect(db, sql, kip, { env }); } catch (e) { return { hata: String(e.message) }; } if (r.error) return { hata: String(r.error) }; const s = r.sets[r.sets.length - 1]; return { satir: s ? s.values : [] }; };
      for (const k of K.kur) { const r = kos(k); if (r.hata) kirik.push(`${K.ad} kurulum: ${k.slice(0, 80)} → ${r.hata}`); }
      for (const [id, sql, bek, isaret, sabit] of K.sorgular) {
        say++; const r = kos(sql), hucre = !r.hata && bek && r.satir.length === bek.length;
        const ayni = bek === null ? !!r.hata : hucre && bek.every((x, i) => x.length === r.satir[i].length && x.every((v, z) => es(v, r.satir[i][z])));
        const bos = hucre && bek.some((x, i) => x.some((v, z) => v !== null && (r.satir[i][z] === null || r.satir[i][z] === undefined)));
        const ol = ayni ? '' : bos ? 'bilinen-null' : 'bilinen'; if (ol) bilinen++;
        // Bilinen farkta motorun bugünkü çıktısı da sabittir: bir yanlıştan başka yanlışa geçiş de kırmızıdır (tur 7). Görünür hatanın metni sabitlenmez, hata kalması yeter
        const simdi = ol === '' ? undefined : r.hata ? 'hata' : r.satir.map(x => x.map(duz));
        if (ol === isaret && JSON.stringify(simdi) === JSON.stringify(sabit)) continue;
        if (ol === isaret && !(yaz && process.argv.includes('--sabitle'))) { kirik.push(`${kip} ${id}: BİLİNEN FARK BAŞKA DEĞERE GEÇTİ: ${sql}\n     motor    ${JSON.stringify(r.hata || simdi).slice(0, 180)}\n     önceki   ${JSON.stringify(sabit === undefined ? null : sabit).slice(0, 180)}\n     beklenen ${JSON.stringify(bek).slice(0, 180)}`); continue; }
        const ileri = ol === isaret || (isaret === '' && process.argv.includes('--ilk')) || ol === '' || (ol === 'bilinen' && isaret === 'bilinen-null');
        if (yaz && ileri) { const bas = '[' + JSON.stringify(id) + ','; ham = ham.split('\n').map(l => l.trim().startsWith(bas) ? '   ' + JSON.stringify(ol === '' ? [id, sql, bek, ''] : [id, sql, bek, ol, simdi]) + (l.trimEnd().endsWith(',') ? ',' : '') : l).join('\n'); continue; }
        kirik.push(`${kip} ${id}: ${ol === '' ? 'düzelmiş, işaretini kaldır (--isaretle)' : bos ? 'SONUÇ NULL OLDU' : 'sonuç değişti'}: ${sql}\n     motor    ${JSON.stringify(r.hata || r.satir).slice(0, 180)}\n     beklenen ${JSON.stringify(bek).slice(0, 180)}`);
      }
      db.close();
    }
    if (yaz) fs.writeFileSync(yol, ham);
  }
  if (kirik.length) { console.error('Gerileme kümesi: ' + kirik.length + ' kırık\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`Gerileme kümesi: ${say} sorgu (${SETLER.map(x => x[0]).join(', ')}), ${say - bilinen} sunucuyla aynı, ${bilinen} bilinen fark; doğru olan hiçbiri bozulmadı.`);
});
