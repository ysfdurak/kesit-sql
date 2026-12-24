/* Kesit ortak kayıt parçası (KGH-01, KGH-05). Beş Kesit uygulamasında AYNI dosyadır; kaynağı
   ysfdurak.com/sablonlar/kesit-cekirdek/kesit-kayit.js. Kopya elle değişmez: kaynakta değiştir, esitle.mjs ile dağıt.
   Uygulama yalnız anahtarını, kaydedilecek metni ve birleştirme kuralını verir. Kayıt biçimine karışmaz: eski kayıtlar ve
   eski yedekler olduğu gibi okunur.
   1) yaz: sonucu döndürür. Yer yoksa önce taslaklar kayıttan çıkar, ilerleme yazılır; o da olmazsa kullanıcıya söylenir.
   2) dinle: aynı tarayıcıda açık öbür sekmenin kaydı.  3) indir / oku: yedek dosyası.
   4) Tarayıcı yer açarken ilerlemeyi silmesin diye kalıcı saklama istenir (kullanıcı sayfaya dokunduktan sonra, bir kez).
   5) "30 gündür yedek almadın" hatırlatması; kapatılırsa 30 gün susar. Cihazdan dışarı veri gitmez. */
(function (g) {
  'use strict';
  var YAZILAMADI = 'İlerleme bu tarayıcıya kaydedilemedi: depolama dolu ya da kapalı (gizli pencere). Kaybetmemek için İlerlemem sayfasından yedeği indir.';
  var TASLAKSIZ = 'Tarayıcının kayıt alanı doldu: ilerlemen kaydedildi, yarım kalan taslakların kaydedilmedi. Lazım olanı kopyala; yer açılınca taslaklar yeniden kaydedilir.';
  var GUN = 864e5, HATIRLAT = 30;

  function neden(e) {
    if (!e) return 'hata';
    if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22) return 'dolu';
    if (e.name === 'SecurityError' || e.name === 'TypeError' || e.message === 'Depolama kapalı.') return 'kapali';
    return 'hata';   // depo açık ama kayıt kurallara uymuyor (kurtarma katmanı reddetti)
  }
  function ileti(n, e) { return n === 'hata' ? 'İlerleme kaydedilemedi: kayıtta okunamayan bir alan var (' + String(e && e.message || e).slice(0, 60) + '). İlerlemem sayfasından yedeği indir.' : YAZILAMADI; }

  var istendi = false;
  function kaliciIste() {
    if (istendi) return; istendi = true;
    try { var d = g.navigator && g.navigator.storage; if (d && d.persist && d.persisted) d.persisted().then(function (v) { return v || d.persist(); }).catch(function () {}); } catch (e) { /* eski tarayıcı */ }
  }
  /* İstek kullanıcı sayfaya dokunmadan yapılırsa tarayıcı çoğu zaman reddeder; dokunma beklenir */
  function kalici() {
    if (istendi || !g.document) return;
    var a = g.navigator && g.navigator.userActivation;
    if (a && a.hasBeenActive) { kaliciIste(); return; }
    ['pointerup', 'keydown'].forEach(function (t) { g.document.addEventListener(t, kaliciIste, { once: true, capture: true }); });
  }

  /* ayar: { uygulama, anahtar, uyar(metin, sonuc), depo } — depo verilmezse localStorage */
  function kur(ayar) {
    var sorun = false, taslakUyari = false;
    var depo = function () { return ayar.depo || g.localStorage; };
    var bilgiAd = 'kesit.yedek.' + ayar.uygulama;
    function bilgi() { try { var v = JSON.parse(depo().getItem(bilgiAd) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
    function bilgiYaz(v) { try { return depo().setItem(bilgiAd, JSON.stringify(v)) !== false; } catch (e) { return false; } }
    function uyar(m, s) { try { if (ayar.uyar) ayar.uyar(m, s); } catch (e) { /* uyarı gösterilemezse kayıt akışı durmaz */ } }

    /* tam, taslaksiz: metin ya da metin döndüren işlev. Sonuç: { tamam, neden, taslaksiz } */
    function yaz(tam, taslaksiz, anahtar) {
      var k = anahtar || ayar.anahtar, al = function (x) { return typeof x === 'function' ? x() : x; }, s;
      var koy = function (m) { return depo().setItem(k, m) !== false; };
      try { s = koy(al(tam)) ? { tamam: true, neden: '', taslaksiz: false } : { tamam: false, neden: 'kilitli', taslaksiz: false }; }
      catch (e) {
        s = { tamam: false, neden: neden(e), taslaksiz: false, hata: e };
        if (s.neden === 'dolu' && taslaksiz) { try { var m = al(taslaksiz); if (m && koy(m)) s = { tamam: true, neden: 'dolu', taslaksiz: true }; } catch (e2) { s = { tamam: false, neden: neden(e2), taslaksiz: false, hata: e2 }; } }
      }
      if (s.tamam) {
        sorun = false; if (s.taslaksiz) { if (!taslakUyari) { taslakUyari = true; uyar(TASLAKSIZ, s); } } else taslakUyari = false;
        var b = bilgi(); if (!b.ilk) { b.ilk = Date.now(); bilgiYaz(b); }
        kalici();
      } else if (s.neden !== 'kilitli') { if (!sorun) { sorun = true; uyar(ileti(s.neden, s.hata), s); } sorun = true; }
      return s;
    }
    /* Öbür sekme yazınca çağrılır; okunamayan kayıt atlanır. Burada yazılmaz (sekmeler arası döngü olmasın). */
    function dinle(al, anahtar) {
      if (typeof g.addEventListener !== 'function') return;
      g.addEventListener('storage', function (e) {
        if (e.key !== (anahtar || ayar.anahtar) || !e.newValue) return;
        var o; try { o = JSON.parse(e.newValue); } catch (x) { return; }
        if (o && typeof o === 'object' && !Array.isArray(o)) al(o);
      });
    }
    function yedekAlindi() { var b = bilgi(); b.son = Date.now(); delete b.sus; bilgiYaz(b); var k = g.document && g.document.getElementById('kesit-yedek'); if (k) k.remove(); }
    function indir(ad, metin) {
      var d = g.document, u = g.URL.createObjectURL(new g.Blob([metin], { type: 'application/json' })), a = d.createElement('a');
      a.href = u; a.download = ad; d.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { g.URL.revokeObjectURL(u); }, 2000);
      yedekAlindi();
    }
    /* Son yedekten (hiç alınmadıysa ilk kayıttan) bu yana geçen gün; hatırlatma zamanı değilse 0 */
    function gecikme(simdi) {
      var b = bilgi(), t = simdi || Date.now(), bas = Math.max(+b.son || 0, +b.ilk || 0); if (!bas) return 0;
      var gun = Math.floor((t - bas) / GUN);
      return gun >= HATIRLAT && t - (+b.sus || 0) >= HATIRLAT * GUN ? gun : 0;
    }
    /* o: { ilerlemeVar(), indir(), yer } — yer: şeridin önüne konacağı öğe (yoksa main) */
    function hatirlat(o) {
      var d = g.document, gun = gecikme(); if (!d || !gun || !o.ilerlemeVar() || d.getElementById('kesit-yedek')) return false;
      var yer = o.yer || d.querySelector('main'); if (!yer || !yer.parentNode) return false;
      var k = d.createElement('section'), p = d.createElement('p'); k.id = 'kesit-yedek'; k.setAttribute('role', 'region'); k.setAttribute('aria-label', 'Yedek hatırlatması');
      var bicim = function (e, s) { for (var x in s) e.style.setProperty(x, s[x]); };
      bicim(k, { display: 'flex', 'flex-wrap': 'wrap', gap: '8px 12px', 'align-items': 'center', margin: '12px 16px', padding: '10px 14px', border: '1px solid var(--line, #c9c9c9)', 'border-radius': '10px', background: 'var(--surface, #fff)', color: 'var(--ink, #1a1a1a)', 'font-size': '14px' });
      bicim(p, { margin: '0', flex: '1 1 260px' });
      p.textContent = (bilgi().son ? gun + ' gündür yedek almadın.' : 'İlerlemenin yedeği yok.') + ' İlerlemen yalnız bu tarayıcıda; tarayıcı verisi silinirse kaybolur.';
      var dugme = function (m, f) { var b = d.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = m; bicim(b, { 'min-height': '44px' }); b.addEventListener('click', f); return b; };
      k.appendChild(p);
      k.appendChild(dugme('Yedeği indir', function () { o.indir(); k.remove(); }));
      k.appendChild(dugme('30 gün sonra hatırlat', function () { var b = bilgi(); b.sus = Date.now(); bilgiYaz(b); k.remove(); }));
      yer.parentNode.insertBefore(k, yer); return true;
    }
    return { yaz: yaz, dinle: dinle, indir: indir, yedekAlindi: yedekAlindi, gecikme: gecikme, hatirlat: hatirlat, sorunlu: function () { return sorun; } };
  }
  g.KESIT_KAYIT = { kur: kur, YAZILAMADI: YAZILAMADI, TASLAKSIZ: TASLAKSIZ };
})(typeof globalThis !== 'undefined' ? globalThis : window);
