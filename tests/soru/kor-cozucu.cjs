// Kör çözücü: konuyu bilmeden, yalnız şıkların boyuna, noktalamasına ve sözcüklerine bakarak doğruyu tahmin eder.
// Kaynak: ysfdurak.com/sablonlar/soru-denetimi/kor-cozucu.cjs (kopyaları elle değiştirme).
// Puan şansın çok üstündeyse soru bilgi değil biçim ölçüyor demektir. Bağımlılık yok; aynı girdide hep aynı sonuç.
// Girdi: [{ q: 'soru', o: ['şık', …], a: doğruSırası }]. Tek doğrulu ve en az üç şıklı sorular sayılır.
'use strict';
const MUTLAK = /(^|[^\p{L}])(yalnız|yalnızca|sadece|her zaman|hiçbir|asla|daima|bütün|tüm|kesin|tamamen|otomatik|always|never|only|all)/iu;
const kok = s => (s.toLocaleLowerCase('tr').match(/[\p{L}\d]{2,}/gu) || []).map(w => w.slice(0, 6));
const uzun = s => new Set(kok(s).filter(w => w.length > 3).map(w => w.slice(0, 5)));
const kesisim = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };
const duz = s => String(s).replace(/<[^>]*>/g, ' ').replace(/&[a-z#\d]+;/gi, ' ').replace(/\s+/g, ' ').trim();

function bicim(q, o, i) {
  const L = o.map(s => s.length), diger = L.filter((_, j) => j !== i), ort = diger.reduce((a, b) => a + b, 0) / diger.length;
  const im = s => [MUTLAK.test(s), /\(/.test(s), /,/.test(s), /[;:]/.test(s), /\d/.test(s), /yerine/.test(s), /(maz|mez|mıyor|miyor|değil)([^\p{L}]|$)/u.test(s), kesisim(uzun(s), uzun(q)), s.split(' ').length / 4].map(Number);
  const ben = im(o[i]), otekiler = o.filter((_, j) => j !== i).map(im);
  const k = o.map(uzun), pay = a => k.reduce((t, b, j) => (j === a ? t : t + kesisim(k[a], b)), 0) / (1 + k[a].size);
  return [2 * Math.log((L[i] + 1) / (ort + 1)), +(L[i] === Math.max(...L)), +(L[i] === Math.min(...L)),
    ...ben.map((v, j) => v - otekiler.reduce((t, x) => t + x[j], 0) / otekiler.length), pay(i) - o.reduce((t, _, j) => t + pay(j), 0) / o.length];
}

/** Her katmanda modeli öbür sorularla eğitip bu soruları çözdürür; soru başına { dogru, guven } döner. */
function coz(sorular, sozcuk = true, kat = 5) {
  const veri = sorular.map(s => s.o.map((t, i) => {
    const f = new Map(bicim(s.q, s.o, i).map((v, j) => ['#' + j, v]));
    if (sozcuk) { const w = [...new Set(kok(t))]; for (const x of w) f.set(x, 1 / Math.sqrt(w.length)); }
    return f;
  }));
  const sonuc = [];
  for (let b = 0; b < kat; b++) {
    const w = new Map(), egit = veri.map((_, i) => i).filter(i => i % kat !== b);
    const puan = f => { let t = 0; for (const [k, v] of f) t += v * (w.get(k) || 0); return t; };
    for (let tur = 0; tur < 25; tur++) for (const n of egit) { // soru içinde softmax
      const p = veri[n].map(puan), m = Math.max(...p), e = p.map(x => Math.exp(x - m)), T = e.reduce((x, y) => x + y, 0), hiz = 0.12 / (1 + tur / 6);
      veri[n].forEach((f, i) => { const g = +(i === sorular[n].a) - e[i] / T; for (const [k, v] of f) { const eski = w.get(k) || 0; w.set(k, eski + hiz * (g * v - 0.004 * eski)); } });
    }
    veri.forEach((s, n) => { if (n % kat !== b) return; const p = s.map(puan), en = Math.max(...p), t = p.reduce((x, y) => x + Math.exp(y - en), 0); sonuc[n] = { dogru: p[sorular[n].a] === en && p.filter(x => x === en).length === 1, guven: Math.exp(p[sorular[n].a] - en) / t }; });
  }
  return sonuc;
}

/** "Ortak parça" çözücüsü: öteki şıklarla en çok sayı ve sözcük paylaşan şıkkı seçer (eşitlikte pay bölünür).
 *  48 16 / 49 16 / 48 17 / 50 16 gibi, doğrudan tek parça değiştirilerek üretilen yanlışlarda soru okunmadan doğru bulunur. */
function ortakParca(sorular) {
  const parca = s => s.toLocaleLowerCase('tr').match(/-?\d+(?:[.,]\d+)*|[\p{L}_]+|[^\s\p{L}\d]/gu) || [];
  return sorular.map(x => {
    const P = x.o.map(parca), puan = P.map((a, i) => P.reduce((t, b, j) => {
      if (i === j) return t;
      const m = new Map(); for (const p of b) m.set(p, (m.get(p) || 0) + 1);
      let n = 0; for (const p of a) { const k = m.get(p) || 0; if (k) { n++; m.set(p, k - 1); } }
      return t + 2 * n / Math.max(1, a.length + b.length);
    }, 0));
    const en = Math.max(...puan), sec = puan.map((p, i) => en - p < 1e-9 ? i : -1).filter(i => i >= 0);
    return sec.includes(x.a) ? 1 / sec.length : 0;
  });
}

/** Küçük bankada tek karışımın sonucu ±5 puan oynar (Aday, 174 soru: %45–56). Bu yüzden ölçüm birkaç karışımın ortalamasıdır. */
function olc(liste, tekrar) {
  const gorulen = new Set(), s = [];
  for (const x of liste) {
    const o = x.o.map(duz), k = duz(x.q) + '|' + [...o].sort().join('|');
    if (o.length < 3 || !Number.isInteger(x.a) || o.some(t => !t) || gorulen.has(k)) continue;
    gorulen.add(k); s.push({ ...x, q: duz(x.q), o });
  }
  // Sıra içerikten bağımsız karışsın: komşu sorular aynı katmana düşmesin
  const ozet = (t, h) => { for (const c of t) h = (Math.imul(h, 31) + c.codePointAt(0)) >>> 0; return h; };
  const kez = tekrar || (s.length < 400 ? 11 : 3), toplam = s.map(() => ({ bildi: 0, bicim: 0, guven: 0 }));
  for (let t = 0; t < kez; t++) {
    const tohum = 7 + t * 7919, sira = s.map((x, i) => [ozet(x.q + x.o[0], tohum), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const karisik = sira.map(i => s[i]), son = coz(karisik), b = coz(karisik, false);
    sira.forEach((i, j) => { toplam[i].bildi += son[j].dogru / kez; toplam[i].bicim += b[j].dogru / kez; toplam[i].guven += (son[j].guven || 0) / kez; });
  }
  const oran = f => s.filter(f).length / s.length, ort = k => toplam.reduce((t, x) => t + x[k], 0) / s.length;
  return {
    sayi: s.length, sans: s.reduce((t, x) => t + 1 / x.o.length, 0) / s.length,
    bicim: ort('bicim'), kor: ort('bildi'), ortak: ortakParca(s).reduce((x, y) => x + y, 0) / s.length,
    azSik: liste.filter(x => x.o.length < 4), // iki ve üç şıklı sorular; iki şıklılar ölçüme hiç girmez
    enUzun: oran(x => x.o.every((t, i) => i === x.a || t.length < x.o[x.a].length)),
    enKisa: oran(x => x.o.every((t, i) => i === x.a || t.length > x.o[x.a].length)),
    eleVerenler: s.map((x, i) => ({ ...x, guven: toplam[i].bildi + toplam[i].guven / 100, dogru: toplam[i].bildi > 0.5 })).filter(x => x.dogru).sort((p, r) => r.guven - p.guven),
  };
}
const yaz = (ad, r) => `${ad}: ${r.sayi} soru · şans %${Math.round(r.sans * 100)} · biçimden %${Math.round(r.bicim * 100)} · kör çözücü %${Math.round(r.kor * 100)} · ortak parçadan %${Math.round(r.ortak * 100)} · doğru en uzun %${Math.round(r.enUzun * 100)}, en kısa %${Math.round(r.enKisa * 100)}`;
module.exports = { olc, yaz };
