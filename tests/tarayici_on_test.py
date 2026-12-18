"""Tarayıcı ön test denetimleri (ön test 18 Aralık 2026). Çalıştırma: python3 tests/tarayici_on_test.py (Playwright Chromium ister).
1) İki sekme: aynı tarayıcıda iki sekme açıkken bir sekmenin kaydı öbüründe çözülen alıştırmayı silmemeli. Eskiden her sekme
   kendi bellekteki kopyasını yazıyordu: son yazan kazanıyor, öbürünün ilerlemesi kayboluyordu.
2) Sıfırla: alıştırmada yazılan kod "Sıfırla" ile sorulmadan siliniyordu; artık "Geri al" ile geri gelir (hata defteri:
   kullanıcının yazdığını değiştiren düğme sorar ya da geri alınabilir)."""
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
        c.goto(adres + '#ders-ds-olasilik/1'); c.wait_for_selector('#sqlEditor', timeout=120000)
        yazilan = 'SELECT channel, 123 AS emek FROM orders'
        c.fill('#sqlEditor', yazilan); c.wait_for_timeout(300)
        c.get_by_role('button', name='Sıfırla').click(); c.wait_for_timeout(300)
        geri = c.get_by_role('button', name='Geri al')
        sifirla_sonuc = None
        if geri.count():
            geri.first.click(); c.wait_for_timeout(300); sifirla_sonuc = c.input_value('#sqlEditor')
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
    if hatalar:
        sorun.append('sayfa hatası: ' + hatalar[0][:200])
    if sorun:
        print('TARAYICI ÖN TEST: KIRMIZI\n- ' + '\n- '.join(sorun)); sys.exit(1)
    print('TARAYICI ÖN TEST: TEMİZ (iki sekmede ilerleme korunuyor, Sıfırla geri alınabiliyor)')


if __name__ == '__main__':
    main()
