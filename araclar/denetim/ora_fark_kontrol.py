"""Çözüm karşılaştırmasının sonucunu denetler: gerçek Oracle'dan farklı çıkan madde ora_bilinen.json'da gerekçesiyle yazılı değilse çıkış 1.
Eskiden karşılaştırma adımı fark bulsa da yeşil kalıyordu (kesit-5-07)."""
import json, os, sys

BU = os.path.dirname(os.path.abspath(__file__))
yol = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BU, "sonuc_oracle.json")
if not os.path.exists(yol): sys.exit("Karşılaştırma sonucu yok: " + yol)
R = json.load(open(yol, encoding="utf-8")); B = json.load(open(os.path.join(BU, "ora_bilinen.json"), encoding="utf-8"))
fark = {r["id"]: r for r in R if r["st"] != "ayni"}
yeni = [k for k in fark if k not in B]; duzelen = [k for k in B if k not in fark]
for k in yeni: print("YENİ FARK", fark[k]["st"], k, (fark[k].get("diff") or fark[k].get("msg") or "")[:300])
for k in duzelen: print("ARTIK AYNI, ora_bilinen.json'dan sil:", k)
print(f"Çözüm karşılaştırması: {len(R)} madde, {len(fark)} fark, bilinen {len(fark) - len(yeni)}, yeni {len(yeni)}")
sys.exit(1 if yeni or duzelen or len(R) < 1500 else 0)
