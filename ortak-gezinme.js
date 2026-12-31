/* Kesit ortak gezinme. Beş Kesit uygulamasında AYNI dosyadır; değişirse beşinde birlikte değişir
   (kesit.ysfdurak.com deposundaki tests/gezinme denetler).
   1) Kaldığın ders: uygulamadan çıkarken kesit.son.<uygulama> anahtarına ders adı, adresi ve zamanı yazılır; Kesit ana
      sayfası "Devam et" düğmesini bundan kurar. Cihazdan dışarı veri gitmez.
   2) "‹ Kesit" düğmesi: uygulama başka bir adreste duruyorsa (kurum ağına kurulan paket) kullanıcıyı kurum dışına
      götürmesin diye gizlenir.
   3) "İçeriğe geç" bağlantısı dersten çıkarmaz, odağı içeriğe taşır. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || typeof window.addEventListener !== 'function') return; /* derleme betikleri dosyaları Node'da da okur */
  var ad = '', al = null;
  function yaz() {
    if (!al) return;
    try {
      var s = al(), k = 'kesit.son.' + ad;
      if (s && s.ad && /^#/.test(s.adres)) localStorage.setItem(k, JSON.stringify({ ad: String(s.ad).slice(0, 140), adres: String(s.adres), sira: !!s.sira, t: Date.now() }));
      else localStorage.removeItem(k); /* ilerleme sıfırlandıysa eski ders kartta kalmasın */
    } catch (e) { /* depolama kapalı ya da dolu: kart yalnız ilerlemeyi gösterir */ }
  }
  window.KESIT_GEZINME = { kur: function (uygulama, f) { ad = uygulama; al = f; }, yaz: yaz };
  window.addEventListener('pagehide', yaz);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') yaz(); });
  function gizle() {
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    document.querySelectorAll('.kesit-don').forEach(function (a) { if (a.origin !== location.origin) a.hidden = true; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', gizle); else gizle();
  /* 3) "İçeriğe geç" (klavye kullananların ilk Tab durağı): bağlantı adresi #main yapıyordu, uygulama bunu bilinmeyen ekran
     sayıp dersten ana sayfaya atıyordu. Adres değişmez, odak içeriğe geçer. */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href="#main"]'), m = document.getElementById('main');
    if (!a || !m || e.defaultPrevented) return;
    e.preventDefault();
    if (!m.hasAttribute('tabindex')) m.setAttribute('tabindex', '-1');
    m.focus();
  });
})();
