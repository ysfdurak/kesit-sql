"""İki sekme, sınav ve yuvarlama (ileri hoyrat bulguları, 1 Ocak 2027). Çalıştırma: python3 tests/sekme_sinav_test.py (Playwright Chromium ister)
1) Bir sekmede yazılan taslak ile seçilen tema, SQL türü ve hedef, öbür sekmede yalnız ders açılınca eski hâline dönmez; silinen taslak geri gelmez.
2) Süren sınav sayfa yenilenince kaldığı yerden sürer (çoktan seçmeli ve kodlama); bitince saklanan kopya kalmaz; süresi geçen sınav biter.
3) Doğru cevaptan hemen sonra sayfa yenilenirse çözüm kayıtlıdır.  4) 3 basamak isteyen görevde 2 basamaklı cevap kabul edilmez.
5) Yaz saatine geçilen haftada en iyi seri güncel seriden küçük görünmez."""
import functools, http.server, json, os, re, sys, threading
from playwright.sync_api import sync_playwright

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
K = 'sqlpatika.v1'


class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sessiz, directory=KOK))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    U = f'http://127.0.0.1:{srv.server_address[1]}/'
    sorun, hatalar = [], []

    def bekle(ad, cikan, beklenen):
        if cikan != beklenen: sorun.append(f'{ad}: beklenen {beklenen!r}, çıkan {cikan!r}')

    with sync_playwright() as p:
        t = p.chromium.launch()

        def ortam(**k):
            c = t.new_context(service_workers='block', **k); c.set_default_timeout(120000); return c

        def ac(c, hedef, sec):
            s = c.new_page(); s.on('pageerror', lambda e: hatalar.append(str(e))); s.goto(U + hedef); s.wait_for_selector(sec, state='attached'); s.wait_for_timeout(600); return s
        oku = lambda s: json.loads(s.evaluate('k => localStorage.getItem(k)', K) or '{}')
        git = lambda s, h: (s.evaluate('h => { location.hash = h; }', h), s.wait_for_timeout(700))
        HAZIR = '[data-act=submit]:not([disabled])'

        # 1) Taslak ve ayarlar
        c = ortam(); a = ac(c, '#ders-select/1', HAZIR); a.fill('#sqlEditor', 'SELECT 1 -- ESKI'); a.wait_for_timeout(500)
        b = ac(c, '#ders-where', '#main h1')
        a.fill('#sqlEditor', 'SELECT city FROM customers -- YENI'); a.wait_for_timeout(500)
        git(b, '#ders-select'); a.reload(); a.wait_for_selector('#sqlEditor')
        bekle('taslak, öbür sekme ders açınca', a.input_value('#sqlEditor'), 'SELECT city FROM customers -- YENI')
        a.evaluate("() => { const x = document.querySelector('[data-theme-set=dark]'); x.click(); }"); a.wait_for_timeout(500)
        bekle('öbür sekmenin görünen teması', b.evaluate("document.documentElement.getAttribute('data-theme')"), 'dark')
        a.evaluate("() => { const x = document.createElement('button'); x.dataset.setd = 'mysql'; document.querySelector('#main').append(x); x.click(); const y = document.createElement('button'); y.dataset.goal = 'temel'; document.querySelector('#main').append(y); y.click(); }"); a.wait_for_timeout(500)
        git(b, '#ders-where'); y = oku(a)
        bekle('tema, tür ve hedef', (y.get('theme'), y.get('dialect'), y.get('goal')), ('dark', 'mysql', 'temel'))
        # b'de yapılan değişiklik de a'da durur (kural iki yönlü); silinen taslak geri gelmez
        git(b, '#ders-select/2'); b.wait_for_selector('#sqlEditor'); b.fill('#sqlEditor', 'SELECT 2 -- B'); b.wait_for_timeout(500); git(a, '#ders-where')
        if not any('-- B' in str(v) for v in oku(a)['drafts'].values()): sorun.append('b sekmesinin taslağı a sekmesinin kaydıyla silindi')
        b.get_by_role('button', name='Sıfırla').click(); b.wait_for_timeout(500); git(a, '#ders-select')
        if any('-- B' in str(v) for v in oku(a)['drafts'].values()): sorun.append('sıfırlanan taslak öbür sekmeden geri geldi')
        c.close()
        # Damgasız eski kayıt: taslak ve tema olduğu gibi okunur
        c = ortam(); a = c.new_page(); a.goto(U + 'favicon.svg')
        a.evaluate("k => localStorage.setItem(k, JSON.stringify({done:{}, ex:{}, xp:0, days:{}, drafts:{'select:0:pg':'SELECT 7 -- ESKI SURUM'}, theme:'dark', dialect:'pg', dialectChosen:true}))", K)
        a.goto(U + '#ders-select/1'); a.wait_for_selector(HAZIR)
        bekle('damgasız eski kayıt', (a.input_value('#sqlEditor'), a.evaluate("document.documentElement.getAttribute('data-theme')")), ('SELECT 7 -- ESKI SURUM', 'dark'))

        # 3) Çözüp hemen yenileme
        cozum = 'SELECT first_name, last_name, email FROM customers;'
        a.fill('#sqlEditor', cozum); a.wait_for_timeout(400)
        a.evaluate("() => { document.querySelector('[data-act=submit]').click(); window.__fb = document.querySelector('#fb').innerText; location.reload(); }")
        a.wait_for_timeout(300); a.wait_for_selector(HAZIR); y = oku(a)
        if not y['ex'].get('select:0') or y['xp'] < 10: sorun.append(f"çözümden hemen sonra yenilenince kayıt yok: ex={y['ex']}, xp={y['xp']}")

        # 4) Yuvarlama: çözümünde ROUND(…, 3) ya da 4 olan dersler; 2 basamak ret; istenen, bir fazla basamak ve yuvarlanmamış cevap kabul (gizli veride de)
        dersler = a.evaluate("""() => { const o = []; SQLP_LESSONS.forEach(l => (l.ex || []).forEach((e, i) => { if (e.sol && !e.dl && !e.base && !e.check && /ROUND/i.test(e.sol) && /,\\s*[34]\\s*\\)/.test(e.sol)) o.push([l.id + '/' + (i + 1), e.sol]); })); return o; }""")
        if not {'ds-olasilik/1', 'ds-korelasyon/2'} <= {y for y, _ in dersler}: sorun.append('3-4 basamak isteyen görevler değişti: ' + ', '.join(y for y, _ in dersler))
        a.evaluate("() => { const x = document.createElement('button'); x.dataset.setd = 'sqlite'; document.querySelector('#main').append(x); x.click(); }"); a.wait_for_timeout(500)
        ilk = [y for y, _ in dersler[:2]]   # ara değerleri de yuvarlayan görevde iletinin sözü değişebilir; ret ilk koşul
        for yer, sol in dersler:
            git(a, '#ders-' + yer); a.wait_for_selector(HAZIR)
            basamak = lambda n: re.sub(r',\s*([34])\s*\)', lambda m: f', {n(int(m[1]))})', sol)
            for sorgu, kabul in ((basamak(lambda k: 2), False), (basamak(lambda k: 8), True), (basamak(lambda k: k + 1), True), (sol, True)):
                a.fill('#sqlEditor', sorgu); a.evaluate("() => { document.querySelector('#fb').innerHTML = ''; }"); a.click(HAZIR); a.wait_for_selector('#fb .msg'); fb = a.inner_text('#fb')
                if kabul != ('Doğru!' in fb) or (yer in ilk and not kabul and 'basamak' not in fb): sorun.append(f'yuvarlama {yer}, {"kabul" if kabul else "ret"} bekleniyordu: {fb[:90]!r} · {sorgu[:80]!r}')
        c.close()

        # 2) Sınav: çoktan seçmeli
        c = ortam(); a = ac(c, '#sinav', '[data-exam]')
        sinavlar = a.evaluate("() => ({ mc: SQLP_EXAMS.find(e => e.kind !== 'code').id, kod: SQLP_EXAMS.find(e => e.kind === 'code' && !e.fam).id })")
        basla = lambda s, i: (s.evaluate("i => document.querySelector(`[data-exam=\"${i}\"]`).click()", i), s.wait_for_timeout(500))
        basla(a, sinavlar['mc'])
        for _ in range(3): a.locator('[data-exa]').nth(1).click(); a.locator('.pager .btn.pri').click()
        a.click('[data-act=ex-flag]'); a.wait_for_timeout(200)
        durum = lambda s: s.evaluate("() => { let o; try { o = JSON.parse(sessionStorage.getItem('sqlpatika.sinav') || 'null'); } catch (e) { return 'bozuk'; } return o && [o.id, o.cur, (o.ans || []).join(), (o.flag || []).join(), (o.codes || []).join('|'), o.start, o.end]; }")
        gorunen = a.inner_text('#main .panel.brief'); once = durum(a); a.reload(); a.wait_for_selector('#main'); a.wait_for_timeout(900)
        bekle('yenilemeden sonra görünen soru', a.inner_text('#main .panel.brief') if a.locator('#main .panel.brief').count() else '', gorunen); bekle('sınav, yenilemeden sonra', durum(a), once)
        if '3 / ' not in a.inner_text('#main') or not a.locator('#exClock').count(): sorun.append('yenilenen sayfada sınav ekranı ya da yanıt sayısı yok')
        b = ac(c, '#sinav', '[data-exam]'); bekle('öbür sekme kendi sınavını görür', durum(b), None)
        if not a.locator('#exClock').count(): basla(a, sinavlar['mc'])   # kaybolduysa kırmızı yazıldı; kalan adımlar yeni denemeyle sürer
        a.evaluate("() => document.querySelector('[data-act=ex-fin-ask]').click()"); a.click('[data-act=ex-fin]'); a.wait_for_timeout(500)
        bekle('biten sınavın saklanan kopyası', a.evaluate("sessionStorage.getItem('sqlpatika.sinav')"), None); bekle('deneme sayısı', oku(a)['exams'][sinavlar['mc']]['n'], 1)
        # Kodlama: yazılan kod durur; süresi geçmiş sınav yenilenen sayfada motor hazır olunca biter ve bir kez sayılır
        a.evaluate("() => document.querySelector('[data-act=ex-list]').click()"); basla(a, sinavlar['kod']); a.wait_for_selector('#sqlEditor'); a.fill('#sqlEditor', 'SELECT 1 AS yarim'); a.wait_for_timeout(200)
        once = durum(a); a.reload(); a.wait_for_selector('#main'); a.wait_for_timeout(900); bekle('kodlama sınavı, yenilemeden sonra', durum(a), once); bekle('editörde kod', a.input_value('#sqlEditor') if a.locator('#sqlEditor').count() else None, 'SELECT 1 AS yarim')
        a.evaluate("() => window.addEventListener('pagehide', () => { const o = JSON.parse(sessionStorage.getItem('sqlpatika.sinav') || '{}'); o.end = Date.now() - 1000; sessionStorage.setItem('sqlpatika.sinav', JSON.stringify(o)); })"); a.reload()
        try: a.wait_for_selector('#main .panel.finish', timeout=60000)
        except Exception: sorun.append('süresi geçen kodlama sınavı yenilenen sayfada bitmedi')
        a.wait_for_timeout(500); bekle('süresi geçen sınav deneme sayısı', (oku(a).get('exams', {}).get(sinavlar['kod']) or {}).get('n'), 1)
        bekle('zamanlayıcıyla biten sınavın saklanan kopyası', a.evaluate("sessionStorage.getItem('sqlpatika.sinav')"), None)
        # Motor yüklenmeden "Bitir": tepkisiz kalmaz, söyler ve hazır olunca bir kez bitirir
        a.evaluate("() => document.querySelector('[data-act=ex-list]').click()"); basla(a, sinavlar['kod']); a.wait_for_selector('#sqlEditor'); a.fill('#sqlEditor', 'SELECT 1 AS yarim'); a.wait_for_timeout(200)
        tut = []; a.route('**/vendor/sql-asm.js', lambda y: tut.append(y)); a.reload(wait_until='commit'); a.wait_for_selector('#exFin')
        a.evaluate("() => document.querySelector('[data-act=ex-fin-ask]').click()"); a.click('[data-act=ex-fin]'); a.wait_for_timeout(300)
        if 'motoru yükleniyor' not in (a.inner_text('#exFin') if a.locator('#exFin').count() else ''): sorun.append('motor yüklenmeden Bitir: ekranda açıklama yok')
        for _ in range(50):
            if tut: break
            a.wait_for_timeout(100)
        for y_ in tut: y_.continue_()
        try: a.wait_for_selector('#main .panel.finish', timeout=60000)
        except Exception: sorun.append('motor hazır olunca sınav kendiliğinden bitmedi')
        a.wait_for_timeout(500); bekle('motor beklenerek biten sınav', (oku(a)['exams'][sinavlar['kod']]['n'], a.evaluate("sessionStorage.getItem('sqlpatika.sinav')")), (2, None)); a.unroute('**/vendor/sql-asm.js')
        # Bozuk ya da içeriği değişmiş kopya: sessizce bırakılır, sınav listesi açılır
        for bozuk in ('{', '{"id":"yok"}', json.dumps({'id': sinavlar['mc'], 'qs': [{'i': 99999, 'ord': [0]}], 'ans': [None], 'flag': [False], 'cur': 0, 'start': 1, 'end': 9e15, 'havuz': 3})):
            b.evaluate("v => { window.addEventListener('pagehide', () => sessionStorage.setItem('sqlpatika.sinav', v)); }", bozuk); b.reload(); b.wait_for_selector('[data-exam]'); bekle('bozuk sınav kopyası ' + bozuk[:20], durum(b), None)
        c.close()

        # Yedek: eski yedek tema ve hedefi geri almaz; yedekteki daha yenisi alınır; damgasız yedek yalnız eksik olanı ekler; taslak silinmez
        c = ortam(); a = ac(c, '#ders-select/1', HAZIR); a.fill('#sqlEditor', 'SELECT 1 -- DURUR'); tik = lambda s, k, v: (s.evaluate("([k, v]) => { const x = document.createElement('button'); x.dataset[k] = v; document.querySelector('#main').append(x); x.click(); }", [k, v]), s.wait_for_timeout(400))
        al = lambda s: dict(oku(s), drafts={}); yukle = lambda s, v: (s.evaluate("v => { document.querySelector('#impTa')?.remove(); const t = document.createElement('textarea'); t.id = 'impTa'; t.value = v; const x = document.createElement('button'); x.dataset.act = 'imp-do'; document.querySelector('#main').append(t, x); x.click(); }", json.dumps({'app': 'kesit-sql', 'surum': 2, 'ilerleme': v})), s.wait_for_timeout(500)); secim = lambda s: (oku(s).get('theme'), oku(s).get('goal'))
        tik(a, 'themeSet', 'dark'); tik(a, 'goal', 'temel'); eski = al(a); b = ac(ortam(), '#profile', '#main h1'); yukle(b, eski); bekle('boş cihaza yedek', secim(b), ('dark', 'temel'))
        tik(a, 'themeSet', 'light'); hedef = a.evaluate("() => (document.querySelector('[data-goal]:not([data-goal=temel])') || { dataset: {} }).dataset.goal || 'analist'"); tik(a, 'goal', hedef); yeni = al(a); son = (yeni['theme'], yeni['goal'])
        yukle(a, eski); bekle('eski yedek ayarı geri almaz', secim(a), son); yukle(b, yeni); bekle('yedekteki daha yeni ayar alınır', secim(b), son)
        yukle(a, {k: v for k, v in eski.items() if k != 'damga'}); bekle('damgasız yedek', secim(a), son); bekle('yedek yüklenince taslak', any('DURUR' in str(v) for v in oku(a)['drafts'].values()), True)

        # 5) Yaz saati
        c = ortam(timezone_id='Europe/Berlin'); a = c.new_page(); a.goto(U + 'favicon.svg')
        a.evaluate("k => { const g = {}; for (let i = 20; i < 32; i++) g['2026-03-' + i] = 10; g['2026-04-02'] = 5; localStorage.setItem(k, JSON.stringify({ done: {}, ex: { 'select:0': 1 }, xp: 120, days: g, dialectChosen: true, goalChosen: true })); }", K)
        a.goto(U + '#profile'); a.wait_for_selector('#main h1'); m = re.search(r'en iyi (\d+)', a.inner_text('#main')); bekle('en iyi seri (Berlin, 20–31 Mart)', m and m[1], '12')
        t.close()
    srv.shutdown()
    if hatalar: sorun.append('sayfa hatası: ' + hatalar[0][:200])
    if sorun:
        print('SEKME VE SINAV TESTİ: KIRMIZI\n- ' + '\n- '.join(sorun)); sys.exit(1)
    print('SEKME VE SINAV TESTİ: TEMİZ (iki sekme taslak ve ayar, sınav yenileme, hemen yenileme, yuvarlama basamağı, yaz saati)')


if __name__ == '__main__':
    main()
