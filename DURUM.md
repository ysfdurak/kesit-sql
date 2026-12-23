# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `NASIL.md` ve `docs/` altındadır.
Bu dosya `kaynak` dalında tutulur (`main` derlenmiş sitedir). `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | sürüm numarası yok, yayın tarihi `release-manifest.json` içinde |
| **Son doğrulama** | 2026-12-23 · dördüncü tur: 114 satırda soru şıkkı yeniden yazıldı; konuyu bilmeyen çözücü %43 → %39, yalnız biçimden %29 (şans %25), sınır %42 · önceki: 2026-12-23 · kör çözücü ölçümü artık birkaç karışımın ortalaması: %43 (şans %25) · önceki: 2026-12-22 · ikinci tur: 185 satırda soru şıkkı yeniden yazıldı; konuyu bilmeyen çözücü %45 → %42, yalnız biçimden %35 → %30 (şans %25) · önceki: doğru şıkkı ele veren noktalı virgül 85 soruda kaldırıldı; konuyu bilmeyen çözücü %47 → %45 (şans %25), `tests/soru-denetimi.cjs` CI’da · önceki: 2026-12-21 · güncellik radarı: metin-benzerlik (SQL Server 2025 EDIT_DISTANCE / JARO_WINKLER GA, 3 alıştırma) ve yeni ders variant-json (DuckDB 2.0 VARIANT, tetikleyici); `tests/bulanik-eslesme.cjs` Microsoft örnekleriyle aynı, run.js / boxes.js / alternatif.js / sabit_tara.js / sabit_regresyon.js temiz · önceki: 2026-12-19 · sınır verisi (45000/80000 maaş, 20 gün hastalık izni, artan son fiyat) ve yöntem şartı (`tests/sinir-verisi.cjs`, `tests/yontem-sarti.cjs`), bütün alıştırmaların denetimi (`run.js`, `alternatif.js`, `sabit_regresyon.js`) · önceki: 2026-12-15 · yeni adrese geçiş: yönlendirme, ilerleme aktarımı ve çevrimdışı açılış Chrome'da denendi · önceki: 2026-12-08 · CSP'de satır içi betik 'unsafe-inline' yerine SHA-256 özetiyle izinli (tools/csp-ozet.mjs, CI denetler); belge yazdırma ve 'İçeriğe geç' satır içi işleyicisiz; sorgu editörü ve 7 ekran tarayıcıda konsol hatasız · önceki: 2026-12-01 · GitHub proje denetim kaydı (GH-001…038) gözden geçirmesi, CI yeşil |
| **Test** | `sql-kontrol.yml` (çözümlerin SQLite'ta denetimi), `progress-quality.yml` (ilerleme kurtarma), `oracle-denetim.yml` |
| **Demo** | https://kesit.ysfdurak.com/sql/ |
| **Yayın** | `kaynak` dalı düzenlenir; derlenen site `main` dalına alınır, Cloudflare Workers yayınlar. GitHub Pages açık kalır: eski adresten yönlendirme ve ilerleme aktarımı (`tasima.js`) oradan çalışır |
| **Bilinen sınır** | SQLite sözdizimidir; SQL Server/PostgreSQL/MySQL/Oracle farkları gerçek sunucu karşılaştırmasıyla belgelendi (NASIL.md), tarayıcıdaki motor yine SQLite. Sorgu sekmenin kendi iş parçacığında çalışır ve **Durdur düğmesi yoktur**: özyineleme 1.000.000 satırda, sonuç 2.000.000 satırda durdurulur, ama tek adımda çok uzun süren sorgu (ör. üç büyük tablonun çapraz birleştirmesinde COUNT) sekmeyi dakikalarca dondurabilir; sekmeyi kapatıp yeniden açmak gerekir, ilerleme kaybolmaz. Web Worker ve Durdur düğmesi bir sonraki büyük sürüme bırakıldı (kullanıcı kararı, 19 Aralık 2026; Kesit Python bunu Worker ile çözüyor). |
| **Sonraki adım** | Belirli bir iş yok; haftalık güncellik taramasında gözden geçirilir. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
