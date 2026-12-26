# tests/pg-tarih.cjs içindeki beklenen değerleri gerçek PostgreSQL'den yeniden alır ve testteki sabitlerle karşılaştırır.
# Kullanım: node tests/pg-tarih.cjs --sorgular > s.json
#           python3 araclar/denetim/pg_tarih_karsilastir.py s.json [host] [port] [kullanıcı]
# Geçici bir şemada üç sütunlu zt tablosunu kurar, sorguları koşar, PostgreSQL sürümünü ve her sorgunun sonucunu JSON olarak yazar.
import json, sys, decimal, datetime
import psycopg2
d = json.load(open(sys.argv[1], encoding='utf-8'))
cn = psycopg2.connect(host=sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1', port=int(sys.argv[3]) if len(sys.argv) > 3 else 5432,
                      user=sys.argv[4] if len(sys.argv) > 4 else 'postgres', dbname='postgres')
cn.autocommit = True
cur = cn.cursor()
cur.execute('SHOW server_version'); surum = cur.fetchone()[0]
cur.execute('CREATE TEMP TABLE zt (order_id INT, order_date DATE, signup_date DATE)')
for k in d['kur'][1:]:
    cur.execute(k)
def nv(v):
    if v is None: return None
    if isinstance(v, bool): return int(v)
    if isinstance(v, (int, float, decimal.Decimal)):
        f = float(v); return int(f) if f == int(f) else round(f, 6)
    if isinstance(v, datetime.datetime): return v.strftime('%Y-%m-%d %H:%M:%S')
    if isinstance(v, datetime.date): return v.isoformat()
    return str(v)
out = {'surum': surum, 'sonuc': {}}
for kimlik, sql in d['sorgular']:
    try:
        cur.execute(sql); out['sonuc'][kimlik] = [[nv(x) for x in r] for r in cur.fetchall()]
    except Exception as e:
        out['sonuc'][kimlik] = {'hata': str(e).splitlines()[0]}
print(json.dumps(out, ensure_ascii=False, indent=1))
