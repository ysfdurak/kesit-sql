/* Sınır senaryosu üreteci (24 Aralık 2026, KSQ-01).
   Soru "500 TL ve üzeri" derken veride tam 500'lük satır yoksa `> 500` yazan yanlış cevap `>= 500` ile aynı sonucu verir ve
   "Doğru" alır. Bu betik çözümdeki her `ifade > sayı` karşılaştırması için işareti bir kaydırır (> ↔ >=, < ↔ <=); kaydırılmış
   çözüm bugün geçiyorsa gizli kopyada farkı ortaya çıkaran küçük bir veri değişikliği arar ve kökteki sinir-senaryolari.js'e yazar.
   Karar dialect.js › sinirFail içindedir: cevap ancak o kopyada çözümden ayrılıp kaydırılmış çözümle birebir aynıysa reddedilir.
     node sinir_uret.js             dosyayı yeniden üretir (yaklaşık 10-20 dk); FILTER='^mantik#' ile yalnız o görevler yenilenir
     node sinir_uret.js --denetle   dosyadaki her senaryoda kaydırılmış çözümün reddedildiğini, çözümün geçtiğini sınar */
const fs = require('fs'); const { ROOT } = require('./yol.js');
const src = fs.readFileSync(__dirname + '/opt_denetim.js', 'utf8').split('\n');
eval(src.find(l => l.startsWith('const norm=')).replace('const norm=', 'var norm=') + '\n' + src.find(l => l.startsWith('function esit(')).replace('function esit(', 'var esit=function('));
const c = require('./load.js'), DX = c.SQLP_DIALECT, DOSYA = ROOT + 'sinir-senaryolari.js';
const TERS = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' };
/* Metni sınırı söylemeyen ya da iki okunuşu da doğru olan karşılaştırmalar: gerekçesiyle elle yazılır. "görev@karşılaştırma sırası" */
const SERBEST = require('./sinir_serbest.json');
/* Sınırı sütunda duran (aralık tablosuyla birleştirme) ama metni "alt sınır dahil" diyen görevler */
const SUTUN = /^(non-equi#3|non-equi#6)$/;
const items = [];
c.SQLP_LESSONS.forEach(l => (l.ex || []).forEach((e, i) => { if (e.sol && e.t !== 'mc') items.push({ id: l.id + '#' + (i + 1), e }); }));
c.SQLP_PRACTICE.forEach(p => { if (p.sol) items.push({ id: 'P:' + p.id, e: p }); });
const FL = process.env.FILTER ? new RegExp(process.env.FILTER) : null;
const env = () => ({ env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } });

require('sql.js/dist/sql-wasm.js')().then(SQL => {
  const BASE = require('./base.js')(SQL, c);
  let gunluk = null;
  const fresh = () => { const db = new SQL.Database(BASE); c.SQLP_REGISTER(db); DX.register(db); db.create_function('sinir_gunluk_', v => { if (gunluk && typeof v === 'number') gunluk.push(v); return v; }); return db; };
  const calistir = (e, kod, d, sql) => { const db = fresh(); try { if (sql) db.exec(sql); const r = DX.runDialect(db, kod, d, env()); if (r.error) return { hata: String(r.error.message || r.error) }; let s = r.sets && r.sets.length ? r.sets[r.sets.length - 1] : null; if (e.check) s = db.exec(e.check).pop() || null; return { s }; } catch (er) { return { hata: String(er.message || er) }; } finally { db.close(); } };
  const ctx = beklenen => ({ fresh, run: (x, q, d) => DX.runDialect(x, q, d, env()), esit, beklenen });
  const yaz = T => T.map(t => t.v).join('');

  /* Çözümdeki `ifade işaret sayı` üçlüleri; ifadenin başı geriye doğru bulunur. Aynı karşılaştırma birden çok yerde geçiyorsa
     (SELECT ve GROUP BY'daki aynı CASE) tek kayıttır: öğrenci hatayı ikisinde birden yapar, işaretler birlikte kaydırılır. */
  function karsilastirmalar(id, e) {
    const T = DX.tokenize(e.sol), sig = T.map((t, i) => i).filter(i => T[i].k !== 'ws' && T[i].k !== 'com'), out = new Map();
    sig.forEach((i, z) => {
      if (T[i].k !== 'o' || !TERS[T[i].v]) return;
      const r = T[sig[z + 1]], l = T[sig[z - 1]]; if (!r || !l || l.k === 'var') return;
      if (r.k !== 'n' && !(SUTUN.test(id) && r.k === 'w')) return;
      let j = z - 1, der = 0;
      for (; j >= 0; j--) { const t = T[sig[j]];
        if (t.v === ')') { der++; continue; } if (t.v === '(') { if (!der) break; der--; continue; } if (der) continue;
        if (t.v === ',' || t.v === ';' || ['=', '<>', '!=', '<', '>', '<=', '>='].includes(t.v)) break;
        if (t.k === 'w' && /^(WHERE|AND|OR|ON|HAVING|WHEN|NOT|SELECT|THEN|ELSE|CASE|BETWEEN|IF|BY|SET|RETURN|WHILE|FROM|DISTINCT)$/.test(t.u)) break; }
      const sol = sig.slice(j + 1, z).map(k => T[k]), son = ['*', '/', '+', '-', '('].includes((T[sig[z + 2]] || {}).v) ? sig[z + 2] : 0;
      const anahtar = sol.map(t => t.v.toUpperCase()).join(' ') + T[i].v + r.v;
      if (out.has(anahtar)) out.get(anahtar).yer.push(i); else out.set(anahtar, { yer: [i], op: T[i].v, n: r.v, bas: sig[j + 1], son: sig[z - 1], sol, hesap: !!son });
    });
    return { T, sig, liste: [...out.values()] };
  }

  const sema = {}; { const db = fresh(); for (const [t] of db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0].values) sema[t] = db.exec(`PRAGMA table_info("${t}")`)[0].values.map(x => ({ ad: x[1], tip: String(x[2]), pk: x[5] })); 
    for (const t in sema) { const o = db.exec(`SELECT * FROM "${t}" WHERE rowid % 11 = 1 LIMIT 40`)[0]; sema[t].forEach((s, i) => { const v = o ? o.values.map(r => r[i]).filter(x => x !== null) : []; s.gun = v.length > 0 && v.every(x => /^\d{4}-\d\d-\d\d$/.test(x)); s.an = v.length > 0 && v.every(x => /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(x)); s.sayi = v.length > 0 && v.every(x => typeof x === 'number'); }); }
    db.close(); }
  const adi = t => t.v.replace(/["`\[\]]/g, '').toLowerCase();
  const tablolari = sol => { const ad = new Set(DX.tokenize(sol).filter(t => t.k === 'w' || t.k === 'q').map(adi)); return Object.keys(sema).filter(t => ad.has(t.toLowerCase())); };
  /* `gun < 7` gibi takma adların arkasındaki ifade: "... AS gun" */
  function ac(T, sig, sol, derin = 0) {
    let out = sol.slice(); if (derin > 3) return out;
    for (const t of sol) if (t.k === 'w' || t.k === 'q') sig.forEach((i, z) => { if (T[i].u !== 'AS' || !T[sig[z + 1]] || adi(T[sig[z + 1]]) !== adi(t) || (T[sig[z + 2]] || {}).v === '(') return;
      let j = z - 1, der = 0; for (; j >= 0; j--) { const x = T[sig[j]]; if (x.v === ')') { der++; continue; } if (x.v === '(') { if (!der) break; der--; continue; } if (!der && (x.v === ',' || x.u === 'SELECT' || x.u === 'DISTINCT')) break; }
      const ic = sig.slice(j + 1, z).map(k => T[k]); if (ic.length && !ic.some(x => adi(x) === adi(t))) out = out.concat(ac(T, sig, ic, derin + 1)); });
    return out;
  }

  function senaryoAra(e, T, sig, k, kay) {
    const b = e.base || 'sqlite', tab = tablolari(e.sol), N = k.n, t0 = Date.now(), DOLDU = () => Date.now() - t0 > 25000;
    const fark = sql => { const x = calistir(e, e.sol, b, sql); if (x.hata || !x.s) return false; const y = calistir(e, kay, b, sql); return !y.hata && !esit(y.s, x.s, e.ord); };
    const ic = ac(T, sig, k.sol), sutunlar = new Set(ic.filter(t => t.k === 'w' || t.k === 'q').map(adi)), sozcuk = r => ic.some(t => t.k === 'w' && r.test(t.u));
    if (k.hesap) return null; // sınır bir hesap (2 * ortalama): tam üstüne veri koymak yuvarlamaya kalır
    if (ic.some(t => t.v === '/')) return null; // oran: yuvarlanıp karşılaştırılır, tam sınıra veri koymak yuvarlamaya kalır
    const aday = [], kisim = [' WHERE rowid % 7 = 0', ' WHERE rowid % 3 = 1', ' WHERE rowid % 2 = 0', ''];
    const kaynak = tab.map(t => [t, sema[t].filter(s => sutunlar.has(s.ad.toLowerCase()))]);
    const gunluk_ = sozcuk(/^(JULIANDAY|DATEDIFF|MONTHS_BETWEEN|STRFTIME)$/);
    if (!gunluk_ && !sozcuk(/^COUNT$/)) {
      const degerler = k.sayi === false ? [...new Set(T.filter(t => t.k === 'n' && +t.v > 0).map(t => t.v))] : [N, ...(ic.some(t => t.v === '-') ? ['-' + N, ...ic.filter(t => t.k === 'n').map(t => String(+t.v - +N))] : [])];
      for (const [t, S] of kaynak) for (const s of S) if (!s.pk && s.sayi && !/_id$/.test(s.ad)) for (const v of degerler) for (const w of kisim) aday.push(`UPDATE OR IGNORE "${t}" SET "${s.ad}" = ${v}${w}`);
    } else if (gunluk_) {
      /* Gün farkı: tarih sütunu, çözümdeki sabit tarihten tam N gün geriye; iki sütun arası: ikinci sütun birinciden tam N saniye/dakika/gün sonra */
      const sabit = [...new Set(T.filter(t => t.k === 's' && /^'\d{4}-\d\d-\d\d'$/.test(t.v)).map(t => t.v))];
      const carp = ic.filter(t => t.k === 'n').map(t => +t.v), birim = carp.includes(86400) ? 'seconds' : carp.includes(1440) ? 'minutes' : carp.includes(24) ? 'hours' : 'days';
      if (Number.isInteger(+N) && !carp.some(x => !Number.isInteger(x)) && (birim === 'days' || sozcuk(/^ROUND$/))) for (const [t, S] of kaynak) {
        const z = S.filter(s => s.gun || s.an), bicim = s => s.gun ? '%Y-%m-%d' : '%Y-%m-%d %H:%M:%S', grup = sema[t].filter(s => /^(customer|user|emp|account|courier)_id$/.test(s.ad) && !s.pk).map(s => ` WHERE "${s.ad}" % 7 = 0`);
        if (birim === 'days') for (const s of z) for (const d of sabit) for (const w of grup.concat(kisim)) aday.push(`UPDATE "${t}" SET "${s.ad}" = strftime('${bicim(s)}', ${d}, '-${N} days')${w}`);
        const ilk = s => ic.findIndex(t => adi(t) === s.ad.toLowerCase()); // s - y farkı: önce yazılan sonraki zamandır
        for (const s of z) for (const y of z) if (s !== y && ilk(s) < ilk(y)) for (const w of kisim) aday.push(`UPDATE "${t}" SET "${s.ad}" = strftime('${bicim(s)}', "${y.ad}", '+${N} ${birim}')${w ? w + ' AND' : ' WHERE'} "${s.ad}" IS NOT NULL AND "${y.ad}" IS NOT NULL`);
      }
    }
    /* Kayan nokta payı: çözüm süreyi saniyeye yuvarlıyorsa yuvarlamayan ya da saniye sayan doğru cevap bu kopyada reddedilmemeli */
    const ek = [e.sol.replace(/ROUND\((\(julianday\((?:[^()]|\([^()]*\))*\) - julianday\((?:[^()]|\([^()]*\))*\)\) \* (?:86400|1440))\)/g, '($1)')].filter(x => x !== e.sol);
    const guvenli = sql => { if (!ek.length) return true; const x = calistir(e, e.sol, b); const eski = e.sinir; e.sinir = [[k.yer, k.op, N, sql]]; const r = ek.every(q => !DX.sinirFail(e, q, b, ctx(x.s))); e.sinir = eski; return r; };
    for (const sql of aday) { if (DOLDU()) return null; if (fark(sql) && guvenli(sql)) return sql; }
    /* Sayım ve toplam: tablonun sonundan satır silindikçe grup sayıları azalır; en büyüğü tam sınıra indiği yer aranır */
    if (!/^\d+$/.test(N) || !sozcuk(/^(COUNT|SUM)$/) || sozcuk(/^(ROUND|AVG)$/)) return null;
    const izli = T.map((t, j) => (j === k.bas ? 'sinir_gunluk_(' : '') + t.v + (j === k.son ? ')' : '')).join('');
    const degerleri = sql => { gunluk = []; const x = calistir(e, izli, b, sql); const g = gunluk; gunluk = null; return x.hata || DOLDU() ? null : g; };
    const ilk = degerleri(null); if (!ilk || !ilk.length) return null;
    for (const t of tab) {
      const db = fresh(); const [mn, mx] = db.exec(`SELECT MIN(rowid), MAX(rowid) FROM "${t}"`)[0].values[0]; db.close(); if (mn === null) continue;
      let a = mn, z = mx; const kes = r => `DELETE FROM "${t}" WHERE rowid > ${r}`;
      while (a < z) { const o = Math.floor((a + z) / 2), g = degerleri(kes(o)); if (!g) { a = z = null; break; } if (g.reduce((m, x) => Math.max(m, x), -Infinity) >= +N) z = o; else a = o + 1; }
      if (a === null) continue;
      for (const r of [a, a + 1, a + 2]) if (fark(kes(r))) return kes(r);
    }
    return null;
  }

  const oku = () => { const w = {}; new Function('window', fs.readFileSync(DOSYA, 'utf8'))(w); return w.SQLP_SINIR || {}; };
  if (process.argv.includes('--denetle')) {
    const S = oku(); let n = 0, h = 0, dg = 0; const byId = new Map(items.map(x => [x.id, x.e]));
    for (const id of Object.keys(S)) { if (FL && !FL.test(id)) continue; const e = byId.get(id); if (!e) { console.log('GOREV_YOK', id); h++; continue; } const b = e.base || 'sqlite'; const x = calistir(e, e.sol, b); const T = DX.tokenize(e.sol);
      for (const [yer, op] of S[id]) { n++; if (yer.some(i => !T[i] || T[i].v !== op)) { console.log('ESKIMIS', id, op, '→ FILTER ile yeniden üret'); h++; continue; }
        const kay = yaz(T.map((t, j) => yer.includes(j) ? { v: TERS[op] } : t)); if (!DX.varyantFail(e, kay, b, ctx(x.s))) { console.log('YANLIS_GECEN', id, op, TERS[op]); h++; } }
      /* Doğru cevap reddedilmez: çözümün `NOT (a < 5)` ve `5 <= a` biçimleri, elle yazılmış alt çözümler ve öteki SQL türlerindeki karşılıkları */
      const dogru = [[e.sol + '\n-- aynı', b, 'aynı']]; const { liste } = karsilastirmalar(id, e);
      for (const k of liste) if (k.yer.length === 1 && k.sayi !== false) { const L = yaz(T.slice(k.bas, k.son + 1)), R = T.findIndex((t, j) => j > k.yer[0] && t.v === k.n), bas = yaz(T.slice(0, k.bas)), son = yaz(T.slice(R + 1)); const Z = { '>': '<=', '>=': '<', '<': '>=', '<=': '>' }[k.op];
        dogru.push([bas + `(NOT (${L} ${Z} ${k.n}))` + son, b, 'NOT'], [bas + `(${k.n} ${{ '>': '<', '>=': '<=', '<': '>', '<=': '>=' }[k.op]} ${L})` + son, b, 'ters yazım']); }
      for (const a of e.alt || []) dogru.push([a.sql, b, 'alt: ' + a.ad]);
      for (const d of e.dl || (b === 'sqlite' ? DX.DIALECTS.map(q => q.id) : [b])) if (d !== b) { const q = (e.solv && e.solv[d]) || (e.v && e.v[d]) || (b === 'sqlite' ? DX.forward(e.sol, d) : null); if (q) dogru.push([q, d, d]); }
      for (const [q, d, not] of dogru) { dg++; const r = DX.sinirFail(e, q, d, ctx(x.s)); if (r) { console.log('DOGRU_RED', id, not); h++; } } }
    /* Kapsam: senaryosu olmayan her karşılaştırmanın kaydırılmışı ya bugünkü veride düşer ya da sinir_kapsam.json'da gerekçesiyle durur */
    let kn = 0; const KAPSAM = JSON.parse(fs.readFileSync(__dirname + '/sinir_kapsam.json', 'utf8')).acik;
    for (const { id, e } of items) { if (FL && !FL.test(id)) continue; const b = e.base || 'sqlite', { T, liste } = karsilastirmalar(id, e); let x = null;
      liste.forEach((k, no) => { if ((S[id] || []).some(s => s[0].join() === k.yer.join()) || KAPSAM[id + '@' + (no + 1)]) return; kn++; x = x || calistir(e, e.sol, b); if (x.hata || !x.s) return;
        const kay = yaz(T.map((t, j) => k.yer.includes(j) ? { v: TERS[k.op] } : t)), y = calistir(e, kay, b);
        if (!(y.hata || !esit(y.s, x.s, e.ord) || DX.mustFail(e, kay, b) || DX.varyantFail(e, kay, b, ctx(x.s)))) { console.log('KAPSAMSIZ', id + '@' + (no + 1), k.op, k.n, '→ node sinir_uret.js ile senaryo üret'); h++; } }); }
    console.log('bugünkü veride düşen', kn, '· senaryosu olmayan (sinir_kapsam.json)', Object.keys(KAPSAM).length);
    console.log('kaydırılmış yanlış cevap', n, 'doğru cevap', dg, 'görev', Object.keys(S).length, 'HATA', h); process.exit(h ? 1 : 0);
  }

  const cikti = FL && fs.existsSync(DOSYA) ? oku() : {}, rapor = [];
  for (const { id, e } of items) {
    if (FL && !FL.test(id)) continue; if (FL) delete cikti[id];
    const b = e.base || 'sqlite', { T, sig, liste } = karsilastirmalar(id, e); if (!liste.length) continue;
    delete e.sinir; const t0 = Date.now(), x = calistir(e, e.sol, b); if (x.hata || !x.s) continue; const sure = Date.now() - t0;
    liste.forEach((k, no) => {
      const kay = yaz(T.map((t, j) => k.yer.includes(j) ? { v: TERS[k.op] } : t)), y = calistir(e, kay, b), cev = yaz(T.slice(Math.max(0, k.bas), k.yer[0] + 4)).replace(/\s+/g, ' ');
      k.sayi = /^[\d.]+$/.test(k.n);
      const kayit = { id, no: no + 1, cev, op: k.op, q: String(e.q).replace(/<[^>]+>/g, ''), sure };
      if (y.hata || !esit(y.s, x.s, e.ord) || DX.mustFail(e, kay, b) || DX.varyantFail(e, kay, b, ctx(x.s))) { kayit.durum = 'zaten ayrışıyor'; rapor.push(kayit); return; }
      if (SERBEST[id + '@' + (no + 1)]) { kayit.durum = 'serbest'; rapor.push(kayit); return; }
      const sql = sure > 3000 ? null : senaryoAra(e, T, sig, k, kay); kayit.durum = sql ? 'senaryo' : 'bulunamadı'; kayit.sql = sql; rapor.push(kayit);
      if (sql) (cikti[id] = cikti[id] || []).push([k.yer, k.op, k.sayi ? k.n : sql.match(/= ([\d.]+)/)[1], sql]);
      if (process.env.PROG) console.error(id, no + 1, cev, '|', kayit.durum, sql || '');
    });
    fs.writeFileSync(__dirname + '/sinir_rapor.json', JSON.stringify(rapor, null, 1));
  }
  if (!FL) fs.writeFileSync(__dirname + '/sinir_kapsam.json', JSON.stringify({ _: 'Üretilen dosya (sinir_uret.js): işareti bir kaydırılmış cevabın hâlâ geçtiği karşılaştırmalar. Kimi gerekçeli (sinir_serbest.json), kiminde sınırın tam üstüne veri konamadı.', acik: Object.fromEntries(rapor.filter(r => r.durum === 'bulunamadı' || r.durum === 'serbest').map(r => [r.id + '@' + r.no, r.cev.trim()])) }, null, 1) + '\n');
  const sirali = items.map(x => x.id).filter(id => cikti[id]);
  fs.writeFileSync(DOSYA, `/* Üretilen dosya: araclar/denetim/sinir_uret.js. Elle düzenlenmez.
   Çözümdeki sayı sınırının üstüne satır koyan gizli kopya: [işaretin çözümdeki yerleri, işaret, sınır, veri değişikliği].
   Kullanan: dialect.js › sinirFail. */
window.SQLP_SINIR = {
${sirali.map(id => JSON.stringify(id) + ': ' + JSON.stringify(cikti[id])).join(',\n')}
};
(function (w) {
  (w.SQLP_LESSONS || []).forEach(l => (l.ex || []).forEach((e, i) => { const s = w.SQLP_SINIR[l.id + '#' + (i + 1)]; if (s) e.sinir = s; }));
  (w.SQLP_PRACTICE || []).forEach(p => { const s = w.SQLP_SINIR['P:' + p.id]; if (s) p.sinir = s; });
})(window);
`);
  const say = {}; rapor.forEach(r => { say[r.durum] = (say[r.durum] || 0) + 1; }); console.log(say, 'görev', sirali.length);
});
