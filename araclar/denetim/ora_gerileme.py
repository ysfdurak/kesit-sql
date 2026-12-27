"""tests/veri/gerileme-oracle.json içindeki sorguları gerçek Oracle'da koşar (oracle-denetim.yml).
Gerçek değerleri gerileme-oracle.gercek.json'a yazar; dosyadaki beklenen değer farklıysa çıkış 1. Motor kendi testinde (tests/gerileme-kumesi.cjs) bu değerlerle karşılaştırılır."""
import datetime, decimal, json, os, re, sys
sys.argv = [sys.argv[0], "oracle"]
import db_karsilastir as K

YOL = os.path.join(K.HERE, "..", "..", "tests", "veri", "gerileme-oracle.json")
V = json.load(open(YOL, encoding="utf-8")); cn = K.connect(); cur = cn.cursor()


def nv(v):
    if v is None or v == "": return None
    if isinstance(v, (int, float, decimal.Decimal)): return round(float(v), 6)
    if isinstance(v, datetime.datetime): return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, datetime.timedelta):  # aralık: gün ve saat
        s = round(v.total_seconds()); e = "-" if s < 0 else ""; s = abs(s); g, s = divmod(s, 86400)
        return f"{e}{g} days {e}{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"
    return str(v)


def kur(k): return re.findall(r"CREATE TABLE\s+(\"[^\"]+\"|\w+)", k)


fark = say = 0
for kume in V["kumeler"]:
    tablo = sorted({t for k in kume["kur"] + [q for _, q, _, _ in kume["sorgular"]] for t in kur(k)})
    def temizle():
        for t in tablo:
            try: cur.execute(f"DROP TABLE {t} PURGE")
            except Exception: pass  # tablo yok
    temizle()
    for k in kume["kur"]: cur.execute(k)
    for s in kume["sorgular"]:
        say += 1; r = None
        try:
            for p in s[1].split("; "): cur.execute(p)
            r = [[nv(x) for x in y] for y in cur.fetchall()] if cur.description else []
        except Exception as e:
            if not str(e).startswith("ORA-"): print("SÜRÜCÜ", s[0], s[1], str(e).splitlines()[0])
        if r != s[2]: fark += 1; print("FARK", s[0], s[1], "\n   Oracle  ", r, "\n   beklenen", s[2])
        s[2] = r
    temizle()
json.dump(V, open(os.path.join(K.HERE, "gerileme-oracle.gercek.json"), "w", encoding="utf-8"), ensure_ascii=False)
print(f"Oracle gerileme kümesi: {say} sorgu, gerçek Oracle ile fark {fark}"); sys.exit(1 if fark else 0)
