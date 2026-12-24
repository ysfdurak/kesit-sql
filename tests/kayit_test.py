"""Kayıt ve tekrar (KGH-01, KGH-05). Çalıştırma: python3 tests/kayit_test.py · Playwright Chromium ister.
Fikstür tests/veri/eski-kayit.json ortak kayıt parçasından önceki yayının kendi koduyla yazıldı: 198 ders, 817 alıştırma, tekrar sırası,
taslak, hedef, lehçe, tema. Yeni sürüm bu kaydı ve yedeği eksiksiz okumalı; tekrar davranışı eskisiyle aynı kalmalı."""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

DEPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ESKI = json.load(open(DEPO + '/tests/veri/eski-kayit.json', encoding='utf-8'))
K = 'sqlpatika.v1'


class Sessiz(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Sessiz, directory=DEPO))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    adres = f'http://127.0.0.1:{srv.server_address[1]}/'
    hatalar, sorun = [], []
    eski = json.loads(ESKI['kayit'][K])

    with sync_playwright() as p:
        tarayici = p.chromium.launch()

        def sayfa(ctx=None, kayit=None, ek=''):
            c = ctx or tarayici.new_context(service_workers='block')
            if ek: c.add_init_script(ek)
            s = c.new_page(); s.on('pageerror', lambda e: hatalar.append(str(e)))
            if kayit:
                s.goto(adres + 'favicon.svg'); s.evaluate('(k) => { for (const a in k) localStorage.setItem(a, k[a]); }', kayit)
            s.goto(adres); s.wait_for_function('() => window.KESIT_APP && window.KESIT_KAYIT', timeout=120000); s.wait_for_timeout(1000)
            return s
        oku = lambda s: json.loads(s.evaluate('(k) => localStorage.getItem(k)', K) or '{}')
        kaydet = lambda s: (s.evaluate('() => KESIT_APP.save()'), s.wait_for_timeout(400))

        # 1) Eski kayıt: aç, yeniden yaz, karşılaştır
        s = sayfa(kayit=ESKI['kayit']); kaydet(s); y = oku(s)
        for a, v in eski.items():
            if a != 'pilot' and y.get(a) != v: sorun.append(f'eski kayıt: {a} alanı değişti')
        # 2) Eski yedek boş cihaza (İlerlemem › metinden içe aktar)
        s = sayfa(); s.locator('[data-go=profile]').first.evaluate('(b) => b.click()'); s.wait_for_timeout(500)
        s.locator('[data-act=imp-show]').first.click(); s.fill('#impTa', json.dumps(ESKI['yedek'])); s.click('[data-act=imp-do]'); s.wait_for_timeout(600); y = oku(s)
        for a in ('done', 'ex', 'rv', 'days', 'xp', 'rvc', 'last', 'bkDone'):
            if y.get(a) != eski[a]: sorun.append(f'eski yedek: {a} alanı değişti')
        # 3) Tekrar kuralı: eski rvFirst / rvMark ile aynı sonuç, 400 gün boyunca
        fark = s.evaluate("""() => { const T = KESIT_TEKRAR, G = [1, 3, 7, 16, 35], ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
          const ekle = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); }, f = [];
          for (let i = 0; i < 400; i++) { const t = ymd(new Date(2026, 0, 1 + i, 12)); const ilk = {}; T.ilk(ilk, 'k', t); if (ilk.k.b !== 0 || ilk.k.d !== ekle(t, 1)) f.push('ilk ' + t);
            for (let b = 0; b < 5; b++) for (const iyi of [true, false]) { const yb = iyi ? Math.min(b + 1, 4) : 0, rv = { k: { b, d: t } }, g = T.isaretle(rv, 'k', iyi, t); if (g !== G[yb] || rv.k.b !== yb || rv.k.d !== ekle(t, G[yb])) f.push([t, b, iyi].join(' ')); } }
          return f.slice(0, 5); }""")
        if fark: sorun.append('tekrar kuralı eskisinden farklı: ' + ', '.join(fark))
        # 4) İki sekme: birinde yapılan tekrar öbürünün eski kaydıyla geri alınmaz, çözülen alıştırma silinmez
        c = tarayici.new_context(service_workers='block'); b = sayfa(c, ESKI['kayit']); a = sayfa(c); k = next(iter(eski['rv']))
        a.evaluate("([K, k]) => { const o = JSON.parse(localStorage.getItem(K)); o.rv[k] = { b: 0, d: '2027-03-01', s: Date.now() }; o.ex['ilk-sorgu:99'] = true; localStorage.setItem(K, JSON.stringify(o)); }", [K, k]); b.wait_for_timeout(500); kaydet(b); y = oku(b)
        if y['rv'][k]['d'] != '2027-03-01' or y['rv'][k]['b'] != 0: sorun.append(f"öbür sekme yapılan tekrarı geri aldı: {y['rv'][k]}")
        if not y['ex'].get('ilk-sorgu:99'): sorun.append('öbür sekmede çözülen alıştırma silindi')
        # 5) Yer dolunca taslaklar bırakılır, ilerleme yazılır; hiç yazılamazsa söylenir
        s = sayfa(kayit=ESKI['kayit']); kaydet(s)
        s.evaluate("""(K) => { const koy = Storage.prototype.setItem, n = localStorage.getItem(K).length - 10; Storage.prototype.setItem = function (k, v) { if (k === K && String(v).length > n) throw new DOMException('x', 'QuotaExceededError'); return koy.call(this, k, v); }; }""", K); kaydet(s); y = oku(s)
        if y['drafts'] or y['ex'] != eski['ex']: sorun.append('yer dolunca taslaklar bırakılmadı ya da ilerleme yazılmadı')
        if 'taslak' not in s.inner_text('body'): sorun.append('yer dolunca uyarı yok')
        s.evaluate("() => { Storage.prototype.setItem = function () { throw new DOMException('x', 'QuotaExceededError'); }; }"); kaydet(s)
        if 'kaydedilemedi' not in s.inner_text('body'): sorun.append('hiç yazılamayınca uyarı yok')
        # 6) Yedek hatırlatması ve kalıcı saklama
        s = sayfa(kayit=dict(ESKI['kayit'], **{'kesit.yedek.sql': json.dumps({'ilk': 1700000000000})}),
                  ek="(() => { const d = navigator.storage; if (!d) return; d.persisted = () => Promise.resolve(false); d.persist = () => { window.__k = (window.__k || 0) + 1; return Promise.resolve(true); }; })()")
        if not s.locator('#kesit-yedek').count(): sorun.append('30 gündür yedek yok, hatırlatma çıkmıyor')
        else:
            if s.locator('text=İlerlemeni yedekle').count(): sorun.append('iki yedek hatırlatması birden çıkıyor')
            kaydet(s)
            with s.expect_download() as inen: s.click('#kesit-yedek >> text=Yedeği indir')
            y = json.load(open(inen.value.path(), encoding='utf-8'))
            if y['app'] != 'kesit-sql' or y['ilerleme']['ex'] != eski['ex']: sorun.append('hatırlatmadan indirilen yedek eksik')
            s.wait_for_timeout(600)
            if s.evaluate('window.__k') != 1: sorun.append('kalıcı saklama bir kez istenmedi')
            s.reload(); s.wait_for_timeout(2500)
            if s.locator('#kesit-yedek').count(): sorun.append('yedek alındı, hatırlatma hâlâ çıkıyor')
        s = sayfa()
        if s.locator('#kesit-yedek').count(): sorun.append('ilerlemesi olmayana hatırlatma çıkıyor')
        tarayici.close()
    srv.shutdown()
    if hatalar: sorun.append('sayfa hatası: ' + hatalar[0][:200])
    if sorun:
        print('KAYIT TESTİ: KIRMIZI\n- ' + '\n- '.join(sorun)); sys.exit(1)
    print('KAYIT TESTİ: TEMİZ (eski kayıt ve yedek eksiksiz, tekrar kuralı aynı, dolu depo, iki sekme, yedek hatırlatması)')


if __name__ == '__main__':
    main()
