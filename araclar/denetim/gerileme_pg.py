"""tests/veri/gerileme-pg.json içindeki beklenen değerleri gerçek PostgreSQL ile yeniden karşılaştırır.
Kullanım: python3 gerileme_pg.py [host] [port] [kullanıcı]   (psycopg2 ister; geçici bir veritabanı kurar ve siler)
orders ve customers tabloları uygulamanın kendi verisinden gelir (gerileme_uyg.cjs)."""
import json, os, subprocess, sys
import psycopg2, psycopg2.extensions as X

BU = os.path.dirname(os.path.abspath(__file__))
V = json.load(open(os.path.join(BU, "..", "..", "tests", "veri", "gerileme-pg.json"), encoding="utf-8"))
h, p, u = (sys.argv[1:] + ["127.0.0.1", "5432", "postgres"][len(sys.argv) - 1:])[:3]
uyg = json.loads(subprocess.run(["node", os.path.join(BU, "gerileme_uyg.cjs")], check=True, capture_output=True, text=True).stdout)
ana = psycopg2.connect(host=h, port=p, user=u, dbname="postgres"); ana.autocommit = True
tip = tuple(x for t in (X.PYINTERVAL, X.DATE, X.PYDATETIME, X.PYDATETIMETZ, X.PYDATE, X.PYTIME) for x in t.values)
say = fark = 0
for K in V["kumeler"]:
    ana.cursor().execute("DROP DATABASE IF EXISTS kesit_gerileme"); ana.cursor().execute("CREATE DATABASE kesit_gerileme")
    cn = psycopg2.connect(host=h, port=p, user=u, dbname="kesit_gerileme"); cn.autocommit = True
    X.register_type(X.new_type(tip, "S", lambda v, _: v), cn); cur = cn.cursor()
    for k in uyg + K["kur"]: cur.execute(k)
    for kimlik, sql, bek, *_ in K["sorgular"]:
        say += 1
        try: cur.execute(sql); r = [[v if v is None or isinstance(v, (str, bool, list)) else float(v) for v in s] for s in cur.fetchall()]
        except psycopg2.Error: r = None  # sunucu hata verir
        if r != bek: fark += 1; print("FARK", kimlik, sql, "\n  sunucu  ", r, "\n  beklenen", bek)
    cn.close()
ana.cursor().execute("DROP DATABASE kesit_gerileme")
print(f"{say} sorgu, gerçek PostgreSQL ile fark {fark}"); sys.exit(1 if fark else 0)
