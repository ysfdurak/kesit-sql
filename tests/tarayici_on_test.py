"""Tarayıcı ön test denetimleri (ön test 18 Aralık 2026). Çalıştırma: python3 tests/tarayici_on_test.py (Playwright Chromium ister).
1) İki sekme: aynı tarayıcıda iki sekme açıkken bir sekmenin kaydı öbüründe çözülen alıştırmayı silmemeli. Eskiden her sekme
   kendi bellekteki kopyasını yazıyordu: son yazan kazanıyor, öbürünün ilerlemesi kayboluyordu.
2) Sıfırla: alıştırmada yazılan kod "Sıfırla" ile sorulmadan siliniyordu; artık "Geri al" ile geri gelir (hata defteri:
   kullanıcının yazdığını değiştiren düğme sorar ya da geri alınabilir).
3) Tur 2 (19 Aralık 2026): tek alanı bozuk yedek "yüklendi" deniyordu, sonra her kayıt reddedildiği için oturumdaki bütün
   ilerleme kayboluyordu. Artık yedek hiçbir şey değiştirmeden reddedilir.
4) Tur 2: MB'larca yapıştırılan taslak depolamayı doldurup sonraki bütün ilerlemeyi kaydedilmez yapıyordu.
5) Tur 2: "PIVOT ile" isteyen görev CASE ile koşullu toplamı da kabul ediyordu.
6) 24 Aralık 2026: "500 TL ve üzeri" isteyen görev `> 500` cevabını, "geçici tablo" isteyen görev tablosuz cevabı kabul ediyor,
   RIGHT JOIN görevi RIGHT OUTER JOIN yazımını reddediyordu. 7) Sekmede hep "Kesit SQL" yazıyordu.
8) 24 Aralık 2026: telefonda Dersler 52, Pratik 74 ekran boyuydu; bölümler artık kapalı gelir, kaldığın bölüm açık olur."""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANAHTAR = 'sqlpatika.v1'


class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


DAR_KUTU = """() => { const o = []; for (const p of document.querySelectorAll('.panel')) { const r = p.getBoundingClientRect(); if (!r.width) continue; const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n, m = 99, t = '';
  while ((n = w.nextNode())) { if (!n.data.trim() || n.parentElement.closest('.sr-only')) continue; const g = document.createRange(); g.selectNodeContents(n); const q = g.getClientRects()[0]; if (q && q.width && q.left - r.left < m) { m = q.left - r.left; t = n.data.trim().slice(0, 40); } }
  if (m < 8) o.push(t); } return o; }"""

def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sessiz, directory=KOK))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    adres = f'http://127.0.0.1:{srv.server_address[1]}/'
    hatalar = []
    with sync_playwright() as p:
        tarayici = p.chromium.launch()
        ctx = tarayici.new_context(service_workers='block')
        b = ctx.new_page(); b.on('pageerror', lambda e: hatalar.append(str(e)))
        b.goto(adres + '#serbest'); b.wait_for_selector('#sqlEditor', timeout=120000)
        a = ctx.new_page(); a.on('pageerror', lambda e: hatalar.append(str(e)))
        a.goto(adres); a.wait_for_timeout(1500)
        # A sekmesi bir alıştırma çözmüş gibi kaydeder (uygulamanın kendi kaydı da localStorage'a aynı biçimde yazar).
        a.evaluate("""(k) => { const o = JSON.parse(localStorage.getItem(k) || '{}'); o.ex = Object.assign({}, o.ex, {'iki-sekme-a:0': 1});
          o.done = Object.assign({}, o.done); o.xp = (o.xp || 0) + 10; localStorage.setItem(k, JSON.stringify(o)); }""", ANAHTAR)
        b.wait_for_timeout(500)
        # B sekmesi (A'nın yazdığını hiç okumamış) kendi taslağını kaydeder.
        b.fill('#sqlEditor', 'SELECT 42 AS iki_sekme'); b.wait_for_timeout(800)
        b.locator('#sqlEditor').press('Control+Enter'); b.wait_for_timeout(1200)
        son = json.loads(a.evaluate('(k) => localStorage.getItem(k)', ANAHTAR) or '{}')
        # Sıfırla geri alınabilir mi
        c = ctx.new_page(); c.on('pageerror', lambda e: hatalar.append(str(e)))
        c.goto(adres + '#ders-ds-olasilik/1'); c.wait_for_selector('#sqlEditor', timeout=120000); c.wait_for_selector('[data-act=submit]:not([disabled])', timeout=120000)   # motor hazır olunca ekran yeniden çizilir, erken basılan Sıfırla'nın iletisi silinirdi
        yazilan = 'SELECT channel, 123 AS emek FROM orders'
        c.fill('#sqlEditor', yazilan); c.wait_for_timeout(300)
        c.get_by_role('button', name='Sıfırla').click(); c.wait_for_timeout(300)
        geri = c.get_by_role('button', name='Geri al')
        sifirla_sonuc = None
        if geri.count():
            geri.first.click(); c.wait_for_timeout(300); sifirla_sonuc = c.input_value('#sqlEditor')
        # 3) Bozuk yedek: rv dizi, xp sonsuz. Reddedilmeli; ardından çözülen alıştırma kayda geçmeli.
        d = ctx.new_page(); d.on('pageerror', lambda e: hatalar.append(str(e)))
        d.goto(adres); d.evaluate('k => localStorage.removeItem(k)', ANAHTAR); d.goto(adres + '#profile'); d.reload(); d.wait_for_timeout(1500)
        yedek_sonuc = []
        for yedek in ('{"app":"kesit-sql","ilerleme":{"done":{"select":1},"xp":3,"rv":[]}}', '{"app":"kesit-sql","ilerleme":{"done":{"select":1},"xp":1e309}}'):
            d.click('[data-act=imp-show]'); d.fill('#impTa', yedek); d.click('[data-act=imp-do]'); d.wait_for_timeout(500)
            yedek_sonuc.append(d.evaluate("() => (document.querySelector('#ioBox .msg') || {}).innerText || ''"))
        d.goto(adres + '#ders-select/1'); d.wait_for_selector('#sqlEditor', timeout=120000); d.wait_for_selector('[data-act=submit]:not([disabled])', timeout=120000)
        d.fill('#sqlEditor', 'SELECT first_name, last_name, email FROM customers;'); d.click('[data-act=submit]'); d.wait_for_timeout(1200)
        bozuk_sonra = json.loads(d.evaluate('(k) => localStorage.getItem(k)', ANAHTAR) or '{}')
        # 4) Dev taslak: 6 MB yapıştırılır, sonra başka alıştırma çözülür; ilerleme kayda geçmeli.
        d.goto(adres + '#ders-select/2'); d.wait_for_selector('#sqlEditor'); d.wait_for_timeout(500)
        d.evaluate("() => { const t = document.querySelector('#sqlEditor'); t.value = '-- ' + 'x'.repeat(6 * 1024 * 1024); t.dispatchEvent(new Event('input', {bubbles: true})); }")
        d.wait_for_timeout(800)
        xp_once = json.loads(d.evaluate('(k) => localStorage.getItem(k)', ANAHTAR) or '{}').get('xp', 0)
        d.goto(adres + '#ders-select/3'); d.wait_for_selector('#sqlEditor'); d.wait_for_timeout(500)
        cozum = d.evaluate("() => { const l = window.SQLP_LESSONS.find(x => x.id === 'select'); return l.ex[2].sol; }")
        d.fill('#sqlEditor', cozum); d.click('[data-act=submit]'); d.wait_for_timeout(1200)
        xp_sonra = json.loads(d.evaluate('(k) => localStorage.getItem(k)', ANAHTAR) or '{}').get('xp', 0)
        # 5) PIVOT isteyen görevde CASE ile koşullu toplam reddedilmeli.
        d.evaluate("k => { const o = JSON.parse(localStorage.getItem(k) || '{}'); o.dialect = 'tsql'; o.dialectChosen = true; o.drafts = {}; localStorage.setItem(k, JSON.stringify(o)); }", ANAHTAR)
        d.goto(adres + '#ders-ts-pivot/2'); d.reload(); d.wait_for_selector('[data-act=submit]:not([disabled])', timeout=120000)
        d.fill('#sqlEditor', "SELECT channel, SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END) AS delivered, SUM(CASE WHEN status='shipped' THEN 1 ELSE 0 END) AS shipped, SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled, SUM(CASE WHEN status='returned' THEN 1 ELSE 0 END) AS returned FROM orders GROUP BY channel;")
        d.click('[data-act=submit]'); d.wait_for_timeout(1200)
        pivot_fb = d.evaluate("() => (document.querySelector('#fb') || {}).innerText || ''")
        # 6) Cevap denetimi (24 Aralık 2026): sınır, aynı komutun öteki yazımı, geçici tablo. Yanlış reddedilir, doğru kabul edilir.
        cevaplar = [
            ('mantik/1', "SELECT name, price FROM products WHERE category = N'Giyim' AND price > 500;", 'Sınır değerinde'),
            ('mantik/1', "SELECT name, price FROM products WHERE category = N'Giyim' AND NOT price < 500;", 'Doğru!'),
            ('right-full-join/3', d.evaluate("() => window.SQLP_DIALECT.forward(window.SQLP_LESSONS.find(x => x.id === 'right-full-join').ex[2].sol, 'tsql').replace(/RIGHT JOIN/i, 'RIGHT OUTER JOIN')"), 'Doğru!'),
            ('ts-gecici/3', 'SELECT TOP 3 city, COUNT(*) musteri FROM customers WHERE city IS NOT NULL GROUP BY city ORDER BY COUNT(*) DESC, city;', '#sehir geçici tablosunu'),
            ('ts-gecici/3', 'SELECT city, COUNT(*) AS musteri INTO #sehir FROM customers WHERE city IS NOT NULL GROUP BY city; SELECT TOP 3 city, musteri FROM #sehir ORDER BY musteri DESC, city;', 'Doğru!')]
        cevap_sonuc = []
        for ders, sorgu, beklenen in cevaplar:
            d.goto(adres + '#ders-' + ders); d.wait_for_timeout(400); d.wait_for_selector('[data-act=submit]:not([disabled])', timeout=120000)
            d.fill('#sqlEditor', sorgu); d.click('[data-act=submit]'); d.wait_for_selector('#fb .msg', timeout=60000)
            cevap_sonuc.append((ders, sorgu, beklenen, d.inner_text('#fb')))
        # 7) Sekme adı: açık ekranın adı yazar, ana sayfada yalnız uygulama adı
        ders_basligi = d.title(); d.goto(adres + '#curr'); d.wait_for_timeout(400); liste_basligi = d.title()
        d.goto(adres + '#home'); d.wait_for_timeout(400); basliklar = (ders_basligi, liste_basligi)
        # 8) Telefonda uzun listeler: bölümler kapalı, kaldığın bölüm açık; elle açılan hatırlanır; aramada düz liste
        tel = tarayici.new_context(service_workers='block', viewport={'width': 390, 'height': 844}); t = tel.new_page(); t.on('pageerror', lambda e: hatalar.append(str(e)))
        liste_sonuc, dar_kutu = {}, []
        for ekran in ('curr', 'pratik'):
            t.goto(adres + '#' + ekran); t.wait_for_selector('#' + {'curr': 'currList', 'pratik': 'prList'}[ekran] + ' .litem', state='attached', timeout=60000); t.wait_for_timeout(400)
            liste_sonuc[ekran] = (t.evaluate('document.documentElement.scrollHeight / innerHeight'), t.locator('.moddet').count(), t.locator('.moddet[open]').count())
        if t.locator('.moddet').count() > 3:
            t.locator('.moddet>summary').nth(3).click(); t.goto(adres + '#curr'); t.wait_for_timeout(300); t.goto(adres + '#pratik'); t.wait_for_timeout(300)
        liste_sonuc['hatirla'] = t.locator('.moddet[open]').count() == 2
        # 9) Kutu yazısı kenara yapışmasın (Pratik'teki "Merdiven" kutusunun iç boşluğu yoktu)
        for ekran in ('home', 'paths', 'curr', 'pratik', 'review', 'profile', 'test', 'sinav', 'data', 'dict', 'hakkinda'):
            t.evaluate("(g) => { const b = document.createElement('button'); b.dataset.go = g; document.querySelector('#main').append(b); b.click(); }", ekran); t.wait_for_timeout(500)
            dar_kutu += [f'{ekran}: {x}' for x in t.evaluate(DAR_KUTU)]
        t.goto(adres + '#curr'); t.wait_for_timeout(300); t.goto(adres + '#pratik'); t.wait_for_selector('#prQ')
        t.fill('#prQ', 'kohort'); t.wait_for_timeout(500); liste_sonuc['arama'] = (t.locator('.moddet').count(), t.locator('#prList .litem').count())
        tarayici.close()
    srv.shutdown()
    sorun = []
    if dar_kutu: sorun.append('kutu yazısı kenara 8 pikselden yakın: ' + '; '.join(dar_kutu[:6]))
    if 'iki-sekme-a:0' not in (son.get('ex') or {}):
        sorun.append("B sekmesinin kaydı A sekmesinde çözülen alıştırmayı sildi (ex['iki-sekme-a:0'] yok)")
    if not any('SELECT 42' in str(v) for v in (son.get('drafts') or {}).values()):
        sorun.append('B sekmesinin kendi taslağı kaydedilmedi (test B tarafında kayıt tetikleyemedi)')
    if (son.get('xp') or 0) < 10:
        sorun.append(f"XP düştü: {son.get('xp')}")
    if sifirla_sonuc != yazilan:
        sorun.append(f"Sıfırla yazılan kodu geri alınamaz biçimde sildi (Geri al sonrası: {sifirla_sonuc!r})")
    for i, m in enumerate(yedek_sonuc):
        if 'Hiçbir şey değiştirilmedi' not in m:
            sorun.append(f'bozuk yedek {i + 1} reddedilmedi (ileti: {m[:80]!r})')
    if not (bozuk_sonra.get('ex') or {}).get('select:0'):
        sorun.append('bozuk yedekten sonra çözülen alıştırma kayda geçmedi (ilerleme kaybı)')
    if not xp_sonra > xp_once:
        sorun.append(f'dev taslaktan sonra çözülen alıştırma kayda geçmedi (xp {xp_once} -> {xp_sonra})')
    if 'PIVOT' not in pivot_fb or 'Doğru!' in pivot_fb:
        sorun.append('PIVOT isteyen görev CASE ile koşullu toplamı kabul etti: ' + pivot_fb[:80].replace(chr(10), ' '))
    for ders, sorgu, beklenen, fb in cevap_sonuc:
        if beklenen not in fb:
            sorun.append(f'{ders}: "{beklenen}" bekleniyordu, çıkan: {fb[:110]!r} · {sorgu[:90]}')
    if basliklar[0] == 'Kesit SQL' or not basliklar[0].endswith(' · Kesit SQL') or basliklar[1] != 'Dersler · Kesit SQL':
        sorun.append(f'sekmede açık ekranın adı yok: {basliklar}')
    for ekran in ('curr', 'pratik'):
        boy, bolum, acik = liste_sonuc[ekran]
        if boy > 12 or bolum < 10 or acik != 1:
            sorun.append(f'telefonda {ekran} listesi uzun ya da bölümsüz: {boy:.0f} ekran, {bolum} bölüm, {acik} açık (beklenen: en çok 12 ekran, yalnız kaldığın bölüm açık)')
    if not liste_sonuc['hatirla']:
        sorun.append('telefonda elle açılan bölüm başka ekrana gidip dönünce kapandı')
    if liste_sonuc['arama'][0] or not liste_sonuc['arama'][1]:
        sorun.append(f"arama sırasında sonuçlar kapalı bölümde kaldı: {liste_sonuc['arama']}")
    if hatalar:
        sorun.append('sayfa hatası: ' + hatalar[0][:200])
    if sorun:
        print('TARAYICI ÖN TEST: KIRMIZI\n- ' + '\n- '.join(sorun)); sys.exit(1)
    print('TARAYICI ÖN TEST: TEMİZ (iki sekme, Sıfırla, bozuk yedek, dev taslak, PIVOT, cevap denetimi, sekme adı, telefonda liste boyu)')


if __name__ == '__main__':
    main()
