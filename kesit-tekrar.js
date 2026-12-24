/* Kesit ortak tekrar kuralı (KPY-03, KEX-05, KIS-03). Beş Kesit uygulamasında AYNI dosyadır; kaynağı
   ysfdurak.com/sablonlar/kesit-cekirdek/kesit-tekrar.js. Kopya elle değişmez: kaynakta değiştir, esitle.mjs ile dağıt.
   Kural: çözülen her görev 1, 3, 7, 16 ve 35 gün sonra yeniden gelir; doğru çözülünce sonraki aralığa geçer, yanlış yapılan
   başa döner (yarın). Son aralıktan sonra 35 günde bir sürer. Gün kullanıcının saatine göredir: gece yarısı UTC'ye göre değişmez.
   Kayıt: { görev anahtarı: { b: aralık sırası, d: 'YYYY-AA-GG', s: son tekrarın zamanı } }. Nerede saklandığını uygulama bilir. */
(function (g) {
  'use strict';
  var ARALIK = [1, 3, 7, 16, 35], TARIH = /^\d{4}-\d{2}-\d{2}$/;
  var iki = function (n) { return String(n).padStart(2, '0'); };
  var gun = function (d) { d = d || new Date(); return d.getFullYear() + '-' + iki(d.getMonth() + 1) + '-' + iki(d.getDate()); };
  /* Öğlen saatinden toplanır: yaz saati geçişinde gün atlamaz */
  var ekle = function (s, n) { var p = s.split('-'); return gun(new Date(+p[0], +p[1] - 1, +p[2] + n, 12)); };
  var sinir = function (b) { return Math.min(Math.max(0, Math.floor(+b) || 0), ARALIK.length - 1); };
  function ilk(rv, k, bugun) { if (rv[k]) return false; rv[k] = { b: 0, d: ekle(bugun || gun(), ARALIK[0]) }; return true; }
  function bekleyen(rv, gecerli, bugun) {
    var t = bugun || gun();
    return Object.keys(rv || {}).filter(function (k) { return rv[k] && rv[k].d <= t && (!gecerli || gecerli(k)); })
      .sort(function (a, b) { return rv[a].d < rv[b].d ? -1 : rv[a].d > rv[b].d ? 1 : 0; });
  }
  function yaklasan(rv, gecerli, adet, bugun) {
    var t = bugun || gun();
    return Object.keys(rv || {}).filter(function (k) { return rv[k] && rv[k].d > t && (!gecerli || gecerli(k)); })
      .sort(function (a, b) { return rv[a].d < rv[b].d ? -1 : rv[a].d > rv[b].d ? 1 : 0; }).slice(0, adet || 6);
  }
  /* Tekrarın sonucu; kaç gün sonra geleceğini döndürür */
  function isaretle(rv, k, dogru, bugun) {
    var r = rv[k] || (rv[k] = { b: 0 }); r.b = dogru ? sinir((r.b || 0) + 1) : 0; r.d = ekle(bugun || gun(), ARALIK[r.b]); r.s = Date.now(); return ARALIK[r.b];
  }
  /* Tekrar eklenmeden önce çözülmüş görevler: hepsi aynı gün yığılmasın diye günde `adet` tane sıraya girer */
  function dagit(rv, anahtarlar, adet, bugun) {
    var t = bugun || gun(), n = 0; anahtarlar.forEach(function (k) { if (!rv[k]) { rv[k] = { b: 0, d: ekle(t, 1 + Math.floor(n / (adet || 10))) }; n++; } }); return n;
  }
  /* İki kayıt (iki sekme ya da yedek): son tekrarı daha yeni olan kazanır; hiç tekrarlanmamış olan tekrarlanmışı ezmez */
  function birlestir(a, b) {
    var o = {}; [a, b].forEach(function (rv) { Object.keys(rv || {}).forEach(function (k) {
      var r = rv[k]; if (!r || !TARIH.test(r.d)) return; if (!o[k] || (+r.s || 0) > (+o[k].s || 0)) o[k] = Object.assign({}, r); }); }); return o;
  }
  /* Yedekten gelen kayıt: yalnız bilinen anahtar ve alanlar */
  function temizle(rv, gecerli) {
    var o = {}; if (!rv || typeof rv !== 'object' || Array.isArray(rv)) return o;
    Object.keys(rv).forEach(function (k) { var r = rv[k]; if (r && typeof r === 'object' && TARIH.test(r.d) && (!gecerli || gecerli(k))) { o[k] = { b: sinir(r.b), d: r.d }; if (r.s > 0 && isFinite(r.s)) o[k].s = +r.s; } }); return o;
  }
  g.KESIT_TEKRAR = { ARALIK: ARALIK, gun: gun, ekle: ekle, ilk: ilk, bekleyen: bekleyen, yaklasan: yaklasan, isaretle: isaretle, dagit: dagit, birlestir: birlestir, temizle: temizle };
})(typeof globalThis !== 'undefined' ? globalThis : window);
