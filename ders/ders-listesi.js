/* Kaynak: ysfdurak.com/sablonlar/ders-listesi/ders-listesi.js (kopyayı elle değiştirme; şablonu değiştirip yay)
   Kesit ders okuma listesi (/ders/): konu arama ve üç kısa giriş (1 Ocak 2027).
   Neden: ChatGPT'den telefonla gelen 6 ziyaretin 5'i bu sayfadan (ya da ana sayfadan) hiçbir şey açmadan çıktı; liste 10 ekran boyu
   düz bağlantıydı. Masaüstünde gelenler ise konu arıyordu, bu yüzden arama üstte, liste yerinde durur.
   İki kullanım, tek dosya:
     - derlemede (Node): uygula(html, 'kesit-python') üretilmiş ders/index.html'e bölümü ve betik etiketini koyar; iki kez çalışsa da aynı sonuç.
     - tarayıcıda: arama kutusunu çalıştırır. JavaScript yoksa kutu görünmez, kapılar ve liste çalışır.
   Aranan kelime hiçbir yere gönderilmez; yalnız "arama kullanıldı / sonuç çıkmadı" ve hangi kapının seçildiği sayılır. */
(function () {
  'use strict';
  // ş→s, ı→i…: "dongu" da "Döngüler"i bulur. İ, küçültülmeden önce i olur (İ.toLowerCase() iki karakter üretir).
  function sade(s) {
    return String(s).replace(/[İI]/g, 'i').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  }
  function uyar(metin, aranan) {
    return sade(aranan).split(' ').every(function (k) { return metin.indexOf(k) >= 0; });
  }

  if (typeof document === 'undefined') {
    var UYGULAMA = {
      'kesit-python': { yeni: '../#/lesson/ilk-kod', biraz: '../#/exam/seviye-tespit', is: '../#/paths', ornek: 'döngü, liste, pandas' },
      'kesit-sql': { yeni: '../#ders-ilk-sorgu', biraz: '../#test', is: '../#paths', ornek: 'join, tarih, index' },
      'kesit-powerbi': { yeni: '../#ders-ilk-olcu', biraz: '../#test', is: '../#hedef', ornek: 'calculate, tarih, ilişki' },
      'kesit-istatistik': { yeni: '../docs/#lesson/s01', biraz: '../docs/#placement', is: '../docs/#path', ornek: 'ortalama, regresyon, güven' }
    };
    var STIL = '<style>.dl-a{margin:0 0 12px}.dl-a label{display:block;font-weight:600;margin-bottom:6px}.dl-a input{width:100%;font:inherit;font-size:16px;padding:11px 14px;border:1px solid var(--muted);border-radius:8px;background:var(--surface);color:var(--ink)}'
      + '.dl-a p{margin:6px 0 0;font-size:.88rem;color:var(--muted);min-height:1.4em}.dl-k{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 8px}'
      + '.dl-k a{display:block;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);text-decoration:none;line-height:1.3}.dl-k a:hover{border-color:var(--ink)}.dl-k b{display:block;font-size:.95rem}.dl-k span{font-size:.82rem;color:var(--muted)}'
      + '.st-d li{padding:3px 0}.st-d [hidden],.dl-a[hidden]{display:none}</style>';
    var uygula = function (html, proje) {
      var u = UYGULAMA[proje];
      if (!u) throw new Error('ders-listesi: tanımsız proje ' + proje);
      if (html.indexOf('id="dl-ara"') >= 0) return html;
      var kapi = function (k, ad, alt) { return '<a href="' + u[k] + '" data-kapi="' + k + '"><b>' + ad + '</b><span>' + alt + '</span></a>'; };
      var n = 0, yeni = html.replace(/(ücretsiz Türkçe ders\.) Metni burada oku, alıştırmaları uygulamada çöz\.<\/p><div class="st-c"><a class="st-p" href="[^"]*">Uygulamayı aç<\/a><\/div>/, function (_, bas) {
        n++;
        return bas + ' Üyelik ve kurulum yok. Metni burada oku, alıştırmaları uygulamada çöz.</p>' + STIL
          + '<div class="dl-a" hidden><label for="dl-ara">Konu ara</label><input id="dl-ara" type="search" autocomplete="off" placeholder="Örnek: ' + u.ornek + '" aria-describedby="dl-sonuc"><p id="dl-sonuc" role="status"></p></div>'
          + '<nav class="dl-k" aria-label="Nereden başlayalım?">' + kapi('yeni', 'Hiç bilmiyorum', 'İlk dersi aç') + kapi('biraz', 'Biraz biliyorum', 'Seviyeni bul') + kapi('is', 'İşim için lazım', 'Yolunu seç') + '</nav>';
      });
      if (n !== 1 || yeni.indexOf('</head>') < 0) throw new Error('ders-listesi: liste sayfasının girişi bulunamadı (' + proje + ')');
      return yeni.replace('</head>', function () { return '<script src="ders-listesi.js" defer></script></head>'; });
    };
    // CommonJS ve ES modülü depolarında aynı çalışsın diye dışa aktarma yerine genel ad: require('./ders-listesi.js'); DERS_LISTESI.uygula(…)
    globalThis.DERS_LISTESI = { sade: sade, uyar: uyar, uygula: uygula, UYGULAMA: UYGULAMA };
    return;
  }

  var kutu = document.getElementById('dl-ara'), liste = document.querySelector('.st-d'), durum = document.getElementById('dl-sonuc');
  if (!kutu || !liste) return;
  var say = function (ad) { (window.olcumKuyruk = window.olcumKuyruk || []).push(['olay', ad]); };
  document.querySelector('.dl-k').addEventListener('click', function (e) {
    var a = e.target.closest('a[data-kapi]');
    if (a) say('kapi:' + a.dataset.kapi);
  });

  // Başlık → altındaki öğeler: boş kalan modül ve seviye başlığı da gizlenir.
  var satirlar = [], h2 = null, h3 = null;
  Array.prototype.forEach.call(liste.children, function (e) {
    if (e.tagName === 'H2') { h2 = e; h3 = null; } else if (e.tagName === 'H3') h3 = e;
    else if (e.tagName === 'UL') {
      Array.prototype.forEach.call(e.children, function (li) {
        satirlar.push({ li: li, ad: sade(li.textContent), tam: sade(li.textContent + ' ' + (h3 ? h3.textContent : '')), baslik: [h2, h3, e].filter(Boolean) });
      });
    }
  });
  var bildirildi = {};
  function ara() {
    var q = kutu.value.trim(), acik = new Set(), n = 0;
    // Önce ders adında; hiç yoksa modül adında (ör. "fonksiyonlar ve modüller").
    var alan = satirlar.some(function (s) { return uyar(s.ad, q); }) ? 'ad' : 'tam';
    satirlar.forEach(function (s) {
      var var_ = !q || uyar(s[alan], q);
      s.li.hidden = !var_;
      if (var_) { n++; s.baslik.forEach(function (b) { acik.add(b); }); }
    });
    Array.prototype.forEach.call(liste.children, function (e) { e.hidden = !acik.has(e); });
    durum.textContent = !q ? '' : n ? n + ' ders' : 'Bu adla ders yok. Daha kısa bir kelime dene.';
    if (sade(q).length < 3) return;
    clearTimeout(ara.t);
    ara.t = setTimeout(function () { var ad = n ? 'ders-ara' : 'ders-ara:yok'; if (!bildirildi[ad]) { bildirildi[ad] = 1; say(ad); } }, 1000);
  }
  kutu.addEventListener('input', ara);
  kutu.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !kutu.value.trim()) return;
    var ilk = satirlar.find(function (s) { return !s.li.hidden; });
    if (ilk) ilk.li.querySelector('a').click();
  });
  kutu.closest('.dl-a').hidden = false;
  if (kutu.value) ara(); // geri tuşuyla dönünce tarayıcı kutuyu dolu getirir
})();
