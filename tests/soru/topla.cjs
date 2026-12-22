// Soru bankası toplayıcı: js/json içerik dosyalarını yalıtılmış ortamda yükler, çoktan seçmeli soruları bulur.
// Kaynak: ysfdurak.com/sablonlar/soru-denetimi (depolara buradan kopyalanır, kopya elle değiştirilmez).
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const SIK = ['o', 'options', 'secenekler', 'opts', 'choices', 'siklar', 'opt', 'c'];
const DOGRU = ['a', 'correct', 'dogru', 'answer', 'ans', 'ok', 'cevap', 'c', 'correctIndex', 'right'];
const SORU = ['q', 'soru', 'question', 'prompt', 'stem', 'text', 'kok', 's'];
function duz(s) { let y = String(s), o; do { o = y; y = y.replace(/<[^>]*>/g, ''); } while (y !== o); return y.trim(); }
function sahteDom() { const el = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : el, apply: () => el, set: () => true }); return el; }
function topla(dosyalar) {
  const cikti = [], gorulen = new Set();
  function gez(o, yer, d) {
    if (!o || typeof o !== 'object' || d > 14 || gorulen.has(o)) return;
    gorulen.add(o);
    if (Array.isArray(o)) { o.forEach((x, i) => gez(x, yer + '/' + i, d + 1)); return; }
    for (const k of SIK) {
      const v = o[k];
      if (!Array.isArray(v) || v.length < 2 || v.length > 8) continue;
      let t, dog;
      if (v.every(x => typeof x === 'string')) {
        t = v;
        for (const a of DOGRU) {
          if (a === k) continue;
          const y = o[a];
          if (typeof y === 'number' && y >= 0 && y < v.length) { dog = [y]; break; }
          if (typeof y === 'string' && v.includes(y)) { dog = [v.indexOf(y)]; break; }
        }
      } else if (v.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
        t = v.map(x => x.t || x.text || x.metin || x.label || '');
        dog = v.map((x, i) => (x.ok || x.correct || x.dogru) ? i : -1).filter(i => i >= 0);
      } else if (v.every(Array.isArray)) {
        t = v.map(x => String(x[0]));
        dog = v.map((x, i) => (x[1] === true || x[1] === 1) ? i : -1).filter(i => i >= 0);
      }
      if (dog && dog.length === 1 && t.every(Boolean)) {
        const a = SORU.find(x => typeof o[x] === 'string');
        cikti.push({ id: o.id || yer, q: duz(a ? o[a] : ''), o: t.map(duz), a: dog[0] });
        break;
      }
    }
    for (const k in o) try { gez(o[k], yer + '.' + k, d + 1); } catch { /* erişilemeyen alan */ }
  }
  const el = sahteDom();
  const c = { console: { log() {}, warn() {}, error() {} }, setTimeout() {}, setInterval() {}, addEventListener() {}, navigator: {}, localStorage: { getItem() { return null; }, setItem() {} }, location: { search: '', hash: '' }, document: el, CODE: () => '', RUN: () => '' };
  c.window = c.globalThis = c.self = c; vm.createContext(c);
  dosyalar.forEach((f, n) => {
    let s = fs.readFileSync(f, 'utf8');
    if (f.endsWith('.json')) { gez(JSON.parse(s), path.basename(f), 0); return; }
    if (/^\s*(import|export) /m.test(s)) s = '{' + s.replace(/^\s*import [^;]*;/gm, '').replace(/^export default /gm, `globalThis.__d${n}=`).replace(/^export (?:const|let|var) (\w+)/gm, 'globalThis.$1').replace(/^export function /gm, 'function ') + '\n}';
    try { vm.runInContext(s, c, { timeout: 20000 }); } catch { /* arayüz dosyası: verisi varsa yukarıda yüklendi */ }
  });
  for (const k of Object.keys(c)) if (!['window', 'globalThis', 'self', 'document'].includes(k) && typeof c[k] === 'object') gez(c[k], k, 0);
  return cikti;
}
module.exports = { topla };
