"""tests/veri/oracle-tarih-tur.json içindeki beklenen değerleri gerçek Oracle ile karşılaştırır (oracle-denetim.yml koşar).
Kullanım: python db_karsilastir.py oracle --kur; python ora_tarih_karsilastir.py   (fark varsa çıkış 1)"""
import datetime, decimal, json, os, sys
sys.argv = [sys.argv[0], "oracle"]
import db_karsilastir as K

V = json.load(open(os.path.join(K.HERE, "..", "..", "tests", "veri", "oracle-tarih-tur.json"), encoding="utf-8"))
cn = K.connect(); cur = cn.cursor()


def nv(v):
    if v is None or isinstance(v, str) and v == "": return None
    if isinstance(v, (int, float, decimal.Decimal)): return round(float(v), 4)
    if isinstance(v, datetime.datetime): v = v.strftime("%Y-%m-%d %H:%M:%S")
    v = str(v)
    if v.endswith(" 00:00:00"): v = v[:-9]
    try: return round(float(v), 4)
    except ValueError: return v


cur.execute("SELECT banner FROM v$version"); print(cur.fetchone()[0])
TABLO = ("izinler", "stok", "izin", "vardiya", '"Çalışan"', "kopya", "kopya2", "zt")  # uygulamanın kendi tablolarında bu adlar yok


def temizle():  # sonraki adım (çözüm karşılaştırması) temiz şema görsün
    for ad in TABLO:
        try: cur.execute(f"DROP TABLE {ad} PURGE")
        except Exception: pass  # tablo yok


temizle()
for k in V["kur"]:
    cur.execute(k)
fark = 0
for kimlik, q, bek in V["sorgular"]:
    try: r = [[nv(x) for x in s] for s in cur.execute(q).fetchall()]
    except Exception as e: r = "HATA " + str(e).splitlines()[0]
    if r != [[nv(x) for x in s] for s in bek]:
        fark += 1; print("FARK", kimlik, q, "\n   Oracle  ", r, "\n   beklenen", bek)
temizle()
print(f"Oracle tarih türü: {len(V['sorgular'])} sorgu, gerçek Oracle ile fark {fark}")
sys.exit(1 if fark else 0)
