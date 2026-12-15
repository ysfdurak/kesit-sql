/* Adres taşıma (Aralık 2026): ysfdurak.github.io (Kesit) → https://kesit.ysfdurak.com
   Tek kaynak: ysfdurak.com deposu, sablonlar/tasima/ (kopyalar uret.py ile yazılır, elle değiştirilmez).
   Her sayfanın <head> kısmında, uygulamadan önce çalışır.
   1) Eski adreste: tarayıcıdaki ilerlemeyi adresin # kısmına koyup aynı sayfanın yeni adresine gönderir. # kısmı sunucuya gitmez.
   2) Yeni adreste: gelen kaydı, burada henüz ilerleme yoksa yazar. Varsa hiçbirini silmez, kullanıcıya sorar.
   Başka adreslerde (kurum kurulumu, yerel kopya) hiçbir şey yapmaz. */
(function () {
  'use strict';
  var A = {"yeni": "https://kesit.ysfdurak.com", "yonlendir": true, "yollar": [["/kesit-sql/", "/sql/"], ["/kesit-powerbi/", "/powerbi/"], ["/kesit-python/", "/python/"], ["/kesit-istatistik/", "/istatistik/"], ["/kesit-excel/", "/excel/"], ["/", "/"]], "anahtar": ["^kesit[._-]", "^(sqlpatika|pbipatika|pythonpatika)\\."], "ilerleme": {"sqlpatika.v1": {"ad": "Kesit SQL", "dolu": ["done", "ex", "days", "drafts", "bank", "exams", "ar", "iv", "arena"]}, "pbipatika.v1": {"ad": "Kesit Power BI", "dolu": ["done", "ex", "days", "drafts", "bank", "exams", "ar", "iv", "arena"]}, "pythonpatika.v1": {"ad": "Kesit Python", "dolu": ["done", "ex", "days", "drafts", "bank", "exams", "ar", "iv", "arena"]}, "kesit-excel-v1": {"ad": "Kesit Excel", "dolu": ["dersler"]}, "kesit-stat-v1": {"ad": "Kesit İstatistik"}, "kesit-stat-business-v6": {"ad": "Kesit İstatistik"}, "kesit-stat-learning-v5": {"ad": "Kesit İstatistik"}, "kesit-istatistik-v10": {"ad": "Kesit İstatistik"}, "kesit-stat-v9": {"ad": "Kesit İstatistik"}, "kesit.vaka.depo": {"ad": "Depo vakası"}}, "ozet": {"kesit.ozet.sql": "Kesit SQL", "kesit.ozet.pbi": "Kesit Power BI", "kesit.ozet.python": "Kesit Python", "kesit.ozet.istatistik": "Kesit İstatistik", "kesit.ozet.excel": "Kesit Excel", "kesit.vaka.depo.csv": "Depo vakası"}};
  var ETIKET = '#tasi=', SINIR = 1500000, BEKLEYEN = 'tasima.bekleyen', GORULEN = 'tasima.gorulen';
  var dil = 'tr';
  try { if (A.ingilizce && localStorage.getItem('dil') === 'en') dil = 'en'; } catch (e) {}
  var M = {
    tr: { b1: 'Eski adresten ikinci bir ilerleme kaydı geldi', p1: 'Bu tarayıcıda yeni adreste zaten ilerlemen var, o yüzden eski kayıt yazılmadı: {0}. İkisi de duruyor, hangisini kullanacağını sen seç.',
      b2: 'Bu bağlantı bir ilerleme kaydı taşıyor', p2: 'Kayıt eski adresten gelmediği için yüklenmedi: {0}. Bağlantıyı başkası gönderdiyse kullanma.',
      kullan: 'Gelen kaydı kullan', koru: 'Buradakini koru', indir: 'Gelen kaydı indir', emin: 'Gelen kayıt bu tarayıcıdakinin yerini alacak. Devam edilsin mi?',
      hata: 'Kayıt yazılamadı. Tarayıcı depolaması dolu ya da kapalı olabilir.', buyuk: 'Uygulama yeni adresine taşındı. İlerlemen otomatik aktarılamayacak kadar büyük. Önce uygulamanın yedek alma bölümünden dosyaya kaydet, sonra yeni adreste yükle: ' },
    en: { b1: 'A second progress record arrived from the old address', p1: 'You already have progress at the new address in this browser, so the old record was not written: {0}. Both are kept. Choose which one to use.',
      b2: 'This link carries a progress record', p2: 'It did not come from the old address, so it was not loaded: {0}. Do not use it if someone else sent you the link.',
      kullan: 'Use the incoming record', koru: 'Keep the one here', indir: 'Download the incoming record', emin: 'The incoming record will replace the one in this browser. Continue?',
      hata: 'The record could not be written. Browser storage may be full or turned off.', buyuk: 'The app has moved. Your progress is too large to transfer automatically. Save a backup file in the app first, then load it at the new address: ' }
  }[dil];

  function b64Yaz(bayt) {
    var s = '';
    for (var i = 0; i < bayt.length; i += 0x8000) s += String.fromCharCode.apply(null, bayt.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64Oku(kod) {
    var s = atob(kod.replace(/-/g, '+').replace(/_/g, '/')), bayt = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) bayt[i] = s.charCodeAt(i);
    return bayt;
  }
  function akis(bayt, Tur) {
    return new Response(new Blob([bayt]).stream().pipeThrough(new Tur('deflate-raw'))).arrayBuffer().then(function (x) { return new Uint8Array(x); });
  }
  function izinli(k) { return A.anahtar.some(function (d) { return new RegExp(d).test(k); }); }
  function oz(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return s.length + '.' + h.toString(36); }
  function oku(k, bos) { try { return JSON.parse(localStorage.getItem(k)) || bos; } catch (e) { return bos; } }
  // Sayfanın geri kalanı çalışmasın: kök sayfalardaki başka yönlendirmeler bizimkini ezmesin, uygulama yarım kayıt yazmasın.
  function durdur() { document.documentElement.style.visibility = 'hidden'; window.stop(); }
  function govdeHazir(fn) { if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn); }
  function el(etiket, metin, stil) { var d = document.createElement(etiket); if (metin) d.textContent = metin; if (stil) d.style.cssText = stil; return d; }
  function kutu() {
    var d = el('div', '', 'position:fixed;left:12px;right:12px;bottom:12px;max-width:640px;margin:0 auto;z-index:2147483647;background:#1f2a44;color:#fff;padding:14px 16px;border-radius:12px;font:15px/1.45 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)');
    d.id = 'tasimaNotu'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', M.b1);
    return d;
  }
  // Uygulamanın ilk açılışta yazdığı boş kayıt "burada ilerleme var" sayılmaz.
  function bosMu(k, v) {
    if (v === null) return true;
    var alanlar = A.ilerleme[k] && A.ilerleme[k].dolu;
    if (!alanlar) return false;
    try { var o = JSON.parse(v); return alanlar.every(function (a) { return !o[a] || !Object.keys(o[a]).length; }); } catch (e) { return false; }
  }

  function eskiAdres() {
    var yol = location.pathname, es = A.yollar.filter(function (y) { return yol.indexOf(y[0]) === 0; })[0];
    if (!es) return;
    var hedef = A.yeni + es[1] + yol.slice(es[0].length) + location.search;
    var kayit = {}, n = 0;
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (izinli(k)) { kayit[k] = localStorage.getItem(k); n++; } } } catch (e) {}
    durdur();
    if (!n) { location.replace(hedef + location.hash); return; }
    var bayt = new TextEncoder().encode(JSON.stringify(kayit)), son = location.hash ? '&h=' + encodeURIComponent(location.hash) : '';
    function git(tur, b) {
      var paket = b64Yaz(b);
      if (paket.length <= SINIR) { location.replace(hedef + ETIKET + tur + paket + son); return; }
      document.documentElement.style.visibility = '';
      var d = kutu(), a = el('a', hedef, 'color:#ffd27a'); a.href = hedef;
      d.appendChild(document.createTextNode(M.buyuk)); d.appendChild(a);
      govdeHazir(function () { document.body.appendChild(d); });
    }
    if (window.CompressionStream && bayt.length > 4000) akis(bayt, CompressionStream).then(function (b) { git('d', b); }, function () { git('c', bayt); });
    else git('c', bayt);
  }

  function al(gelen, guvenli) {
    var gorulen = oku(GORULEN, {}), bekleyen = {}, yazilan = {}, sonra = [];
    Object.keys(gelen).forEach(function (k) {
      var v = gelen[k];
      if (!izinli(k) || typeof v !== 'string') return;
      var mevcut = localStorage.getItem(k);
      if (mevcut === v) return;
      if (!A.ilerleme[k]) { sonra.push(k); return; }
      if (gorulen[k] === oz(v)) return; // daha önce alınmış ya da reddedilmiş kayıt yeniden sorulmaz
      if (guvenli && bosMu(k, mevcut)) { localStorage.setItem(k, v); gorulen[k] = oz(v); yazilan[A.ilerleme[k].ad] = 1; return; }
      if (!bosMu(k, v)) bekleyen[k] = v;
    });
    // Özet ve tercih kayıtları: yalnız burada yoksa ya da ait olduğu ilerleme az önce alındıysa yazılır.
    if (guvenli) sonra.forEach(function (k) { if (localStorage.getItem(k) === null || yazilan[A.ozet[k]]) localStorage.setItem(k, gelen[k]); });
    localStorage.setItem(GORULEN, JSON.stringify(gorulen));
    if (Object.keys(bekleyen).length) localStorage.setItem(BEKLEYEN, JSON.stringify({ guvenli: guvenli, kayit: bekleyen }));
  }

  function bekleyenNotu() {
    var b = oku(BEKLEYEN, null);
    if (!b || !b.kayit) return;
    var adlar = Object.keys(b.kayit).filter(function (k) { return A.ilerleme[k]; });
    if (!adlar.length) return;
    function kapat() {
      var g = oku(GORULEN, {});
      adlar.forEach(function (k) { g[k] = oz(b.kayit[k]); });
      localStorage.setItem(GORULEN, JSON.stringify(g)); localStorage.removeItem(BEKLEYEN);
    }
    govdeHazir(function () {
      var d = kutu(), liste = adlar.map(function (k) { return A.ilerleme[k].ad; }).filter(function (x, i, t) { return t.indexOf(x) === i; }).join(', ');
      d.appendChild(el('b', b.guvenli ? M.b1 : M.b2));
      d.appendChild(el('p', (b.guvenli ? M.p1 : M.p2).replace('{0}', liste), 'margin:6px 0 0'));
      var bilgi = el('p', '', 'margin:8px 0 0;color:#ffd27a'); bilgi.setAttribute('role', 'status');
      function dugme(metin, ana, fn) {
        var x = el('button', metin, 'margin:10px 8px 0 0;padding:10px 14px;min-height:44px;border:0;border-radius:8px;font:inherit;cursor:pointer;' + (ana ? 'background:#ffd27a;color:#1f2a44' : 'background:#fff;color:#1f2a44'));
        x.type = 'button'; x.onclick = fn; d.appendChild(x);
      }
      dugme(M.koru, true, function () { kapat(); d.remove(); });
      dugme(M.kullan, false, function () {
        if (!confirm(M.emin)) return;
        try { adlar.forEach(function (k) { localStorage.setItem(k, b.kayit[k]); }); kapat(); location.reload(); } catch (e) { bilgi.textContent = M.hata; }
      });
      dugme(M.indir, false, function () {
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(b.kayit)], { type: 'application/json' }));
        a.download = 'eski-adres-ilerleme.json'; document.body.appendChild(a); a.click(); a.remove();
      });
      d.appendChild(bilgi); document.body.appendChild(d);
    });
  }

  try {
    if (location.hostname === 'ysfdurak.github.io') { if (A.yonlendir) eskiAdres(); return; }
    if (location.origin !== A.yeni) return;
    if (location.hash.indexOf(ETIKET) === 0) {
      var parca = location.hash.slice(ETIKET.length).split('&h='), tur = parca[0].charAt(0);
      // Yalnız eski adresin kendi yönlendirmesi sorgusuz yazılır; başkasının hazırladığı bağlantı kaydı değiştiremez.
      var guvenli = /^https:\/\/ysfdurak\.github\.io(\/|$)/.test(document.referrer || '');
      durdur();
      var bitir = function () {
        var h = ''; try { h = parca[1] ? decodeURIComponent(parca[1]) : ''; } catch (e) {}
        history.replaceState(null, '', location.pathname + location.search + (h.charAt(0) === '#' && h.indexOf(ETIKET) !== 0 ? h : ''));
        location.reload();
      };
      Promise.resolve().then(function () {
        var b = b64Oku(parca[0].slice(1));
        return tur === 'd' ? akis(b, DecompressionStream) : b;
      }).then(function (b) { al(JSON.parse(new TextDecoder().decode(b)), guvenli); }).then(bitir, bitir);
      return;
    }
    bekleyenNotu();
  } catch (e) { document.documentElement.style.visibility = ''; }
})();
