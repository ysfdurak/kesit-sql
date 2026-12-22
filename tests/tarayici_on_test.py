"""Tarayıcı ön test denetimleri (ön test 18 Aralık 2026). Çalıştırma: python3 tests/tarayici_on_test.py (Playwright Chromium ister).
1) İki sekme: aynı tarayıcıda iki sekme açıkken bir sekmenin kaydı öbüründe çözülen alıştırmayı silmemeli. Eskiden her sekme
   kendi bellekteki kopyasını yazıyordu: son yazan kazanıyor, öbürünün ilerlemesi kayboluyordu.
2) Sıfırla: alıştırmada yazılan kod "Sıfırla" ile sorulmadan siliniyordu; artık "Geri al" ile geri gelir (hata defteri:
   kullanıcının yazdığını değiştiren düğme sorar ya da geri alınabilir).
3) Tur 2 (19 Aralık 2026): tek alanı bozuk yedek "yüklendi" deniyordu, sonra her kayıt reddedildiği için oturumdaki bütün
   ilerleme kayboluyordu. Artık yedek hiçbir şey değiştirmeden reddedilir.
4) Tur 2: MB'larca yapıştırılan taslak depolamayı doldurup sonraki bütün ilerlemeyi kaydedilmez yapıyordu.
5) Tur 2: "PIVOT ile" isteyen görev CASE ile koşullu toplamı da kabul ediyordu."""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANAHTAR = 'sqlpatika.v1'


class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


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
        tarayici.close()
    srv.shutdown()
    sorun = []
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
    if hatalar:
        sorun.append('sayfa hatası: ' + hatalar[0][:200])
    if sorun:
        print('TARAYICI ÖN TEST: KIRMIZI\n- ' + '\n- '.join(sorun)); sys.exit(1)
    print('TARAYICI ÖN TEST: TEMİZ (iki sekme, Sıfırla, bozuk yedek, dev taslak, PIVOT)')


if __name__ == '__main__':
    main()
