# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `NASIL.md` ve `docs/` altındadır.
Bu dosya `kaynak` dalında tutulur (`main` derlenmiş sitedir). `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | sürüm numarası yok, yayın tarihi `release-manifest.json` içinde |
| **Son doğrulama** | 2026-12-15 · yeni adrese geçiş: yönlendirme, ilerleme aktarımı ve çevrimdışı açılış Chrome'da denendi · önceki: 2026-12-08 · CSP'de satır içi betik 'unsafe-inline' yerine SHA-256 özetiyle izinli (tools/csp-ozet.mjs, CI denetler); belge yazdırma ve 'İçeriğe geç' satır içi işleyicisiz; sorgu editörü ve 7 ekran tarayıcıda konsol hatasız · önceki: 2026-12-01 · GitHub proje denetim kaydı (GH-001…038) gözden geçirmesi, CI yeşil |
| **Test** | `sql-kontrol.yml` (çözümlerin SQLite'ta denetimi), `progress-quality.yml` (ilerleme kurtarma), `oracle-denetim.yml` |
| **Demo** | https://kesit.ysfdurak.com/sql/ |
| **Yayın** | `kaynak` dalı düzenlenir; derlenen site `main` dalına alınır, Cloudflare Workers yayınlar. GitHub Pages açık kalır: eski adresten yönlendirme ve ilerleme aktarımı (`tasima.js`) oradan çalışır |
| **Bilinen sınır** | SQLite sözdizimidir; SQL Server/PostgreSQL/MySQL/Oracle farkları gerçek sunucu karşılaştırmasıyla belgelendi (NASIL.md), tarayıcıdaki motor yine SQLite. |
| **Sonraki adım** | Belirli bir iş yok; haftalık güncellik taramasında gözden geçirilir. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
