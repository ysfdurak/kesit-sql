/* Kesit ortak ölçüm bağlayıcısı (21 Aralık 2026).
   Tek kaynak: ysfdurak.com deposu, sablonlar/olcum-ders/ (kopyalar uret.mjs ile yazılır, elle değiştirilmez).
   Yalnız kesit.ysfdurak.com'da çalışır; kurum kurulumunda ve yerel kopyada hiçbir şey yapmaz.
   Ortak ölçüm betiğini (olcum.ysfdurak.com/olcum.js) yükler ve görülen ekranı adlandırır:
     - ders okuma sayfası (/ders/<ders>/): "sayfa:<ders>"; Google'dan gelen çoğunlukla buraya iner.
       "Uygulamada aç" tıklaması "uygulamaya-gecti" olayıdır.
     - uygulama (data-uygulama): adresin # kısmından, ders ekranı "ders:<ders>", diğerleri ekranın adı (ör. "pratik").
       Başka bir Kesit uygulamasına giden bağlantı "gecis:<uygulama>" olayıdır (ör. ana sayfadan Kesit SQL'e).
   İlerleme (1 Ocak 2027): uygulama "kesit-ilerleme" olayı yayar; alıştırma çözülünce "alistirma-cozdu", ders bitince "ders-bitti:<ders>".
   Giden: ekran ve ders adı, ekranda geçen etkin süre, çözdü/bitirdi bilgisi, gelinen site. Yazılan kod, cevap, ilerleme kaydı, kimlik gitmez.
   ?olcum=kapat, Do Not Track ve Global Privacy Control ölçümü kapatır. */
(function () {
  'use strict';
  var b = document.currentScript, proje = b && b.getAttribute('data-proje');
  if (!proje || location.hostname !== 'kesit.ysfdurak.com') return;
  var temiz = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9_:-]/g, '-').slice(0, 48); };
  var kuyruk = function (c) { (window.olcumKuyruk = window.olcumKuyruk || []).push(c); };
  var s = document.createElement('script');
  s.src = 'https://olcum.ysfdurak.com/olcum.js'; s.defer = true;
  s.setAttribute('data-proje', proje); s.setAttribute('data-dugme', 'yok');
  document.head.appendChild(s);

  if (b.hasAttribute('data-uygulama')) {
    // #ders-join, #ders-join/1, #ders-join@yol (Power BI'da öğrenme yolundan açılan ders), #ders/x (Excel), #/lesson/x/alistirma, #lesson/x, #info/x → ders:<x>; #pratik → pratik; boş → ana
    var ekranAdi = function () {
      var h = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]), p = h.replace(/@[^/]*/, '').split('/');
      var d = /^ders-(.+)$/.exec(p[0]);
      if (d) return temiz('ders:' + d[1]);
      if ((p[0] === 'lesson' || p[0] === 'info' || p[0] === 'ders') && p[1]) return temiz('ders:' + p[1]);
      return temiz(p[0] || 'ana');
    };
    var son = null;
    var izle = function () { var a = ekranAdi(); if (a !== son) { son = a; kuyruk(['ekran', a]); } };
    addEventListener('hashchange', izle);
    addEventListener('popstate', izle);
    addEventListener('kesit-ilerleme', function (e) {
      var d = (e && e.detail) || {};
      if (d.tur === 'alistirma') kuyruk(['olay', 'alistirma-cozdu']);
      else if (d.tur === 'ders' && d.ders) kuyruk(['olay', temiz('ders-bitti:' + d.ders)]);
    });
    // Python ve Power BI adresi pushState ile değiştirir; bu "hashchange" üretmez. 21-24 Aralık 2026 arasında ders
    // geçişleri hiç ölçülmedi, bütün süre ilk açılan derse yazıldı.
    ['pushState', 'replaceState'].forEach(function (f) {
      var asil = history[f];
      history[f] = function () { var r = asil.apply(this, arguments); setTimeout(izle, 0); return r; };
    });
    izle();
    // Başka bir Kesit uygulamasına geçiş (ör. ana sayfadan /sql/): "gecis:<uygulama>"; panelde "uygulamaya geçiş" olarak sayılır.
    var bolum = function (yol) { return yol.split('/')[1] || ''; };
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var u; try { u = new URL(a.href); } catch (_) { return; }
      var hedef = bolum(u.pathname);
      if (u.origin === location.origin && hedef && hedef !== bolum(location.pathname)) kuyruk(['olay', temiz('gecis:' + hedef)]);
    }, true);
    return;
  }

  var m = /\/ders\/([^/]+)\/?$/.exec(location.pathname);
  kuyruk(['ekran', temiz(m ? 'sayfa:' + m[1] : 'sayfa:dersler')]);
  // Uygulamaya geçiş: aynı kökende, ders sayfası olmayan ve # ile bir ekran açan bağlantı (ör. ../../#ders-join).
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var u; try { u = new URL(a.href); } catch (_) { return; }
    if (u.origin === location.origin && u.hash && !/\/ders\//.test(u.pathname)) kuyruk(['olay', 'uygulamaya-gecti']);
  }, true);
})();
