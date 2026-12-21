/* Kesit SQL yapılandırması: yayın ayarları tek dosyada. */
window.KESIT_CONFIG = {
  /* Sitenin adresi (belgede ve LinkedIn paylaşımında kullanılır). Boşsa sayfanın kendi adresi kullanılır. */
  siteUrl: 'https://kesit.ysfdurak.com/sql/',

  /* Hakkında sayfasında görünür. Boş bırakılan alan gösterilmez. */
  author: {
    name: 'Yusuf Durak',
    title: 'Süreç ve Sistem Yalınlaştırma Yöneticisi · Operasyon Geliştirme Yöneticisi',
    bio: 'Süreçleri ve sistemleri yalınlaştırıyor, operasyonları veriyle geliştiriyorum. İsrafı azaltan, ekipleri hızlandıran basit çözümler kurmaya odaklanıyorum.',
    linkedin: 'https://www.linkedin.com/in/yusuf-durak',
    github: 'https://github.com/ysfdurak',
    repo: 'https://github.com/ysfdurak/kesit-sql'
  },
  /* Hakkında → "Nasıl yapıldı". Boş bırakırsan bölüm görünmez. */
  story: 'Süreç yalınlaştırma ve operasyon geliştirme işinde en sık gördüğüm israflardan biri, ekiplerin basit bir veri sorusu için başkasını beklemesi. SQL bu bekleyişi kısaltan araçların başında geliyor; ama Türkçe, kurulum gerektirmeyen ve yaparak öğreten bir kaynak bulmak zor. Kesit SQL\'i bu boşluğu doldurmak için tasarladım. Ürün sahibi gibi çalıştım: hedef kitleyi, seviye yapısını, öğrenme yollarını ve veri setlerinin senaryolarını ben kurguladım; kodu ve içeriği yapay zekâ (Claude) ile geliştirdim. Kaliteyi otomatik denetimlerle sınadım: her alıştırma çözümü SQLite tabanlı taklit katmanında çalıştırıldı; SQL Server, PostgreSQL ve MySQL için ayrıca gerçek sunucuda karşılaştırıldı, bulunan farklar düzeltilip yeniden denetlendi. Bu denetim betikleri deponun kaynak dalında.',
  /* Kesit ailesi: menünün altında ve Hakkında sayfasında görünür. Tam adres, kendi uygulaması gösterilmez. */
  homeUrl: 'https://kesit.ysfdurak.com/',
  sqlUrl: 'https://kesit.ysfdurak.com/sql/',
  pbiUrl: 'https://kesit.ysfdurak.com/powerbi/',
  pythonUrl: 'https://kesit.ysfdurak.com/python/',
  statUrl: 'https://kesit.ysfdurak.com/istatistik/',
  excelUrl: 'https://kesit.ysfdurak.com/excel/',
  license: '',           // boşsa: kod ve içerik PolyForm Shield 1.0.0

  /* Geri bildirim: boşsa bağlantılar GitHub Issues'u açar (author.repo). Google Forms ya da Tally kullanılacaksa adresi buraya yaz; {ders} yerine ders adı gelir. */
  feedbackFormUrl: '',

  /* Ders yorumları (Giscus). Boş kaldıkça yorum alanı görünmez ve dış istek olmaz. Değerler: https://giscus.app */
  giscus: { repo: 'ysfdurak/kesit-sql', repoId: '', category: 'Dersler', categoryId: '' },

  /* Ziyaret sayacı (GoatCounter, çerezsiz). goatcounter.com'da açtığın kod: örn. 'kesitsql' → https://kesitsql.goatcounter.com
     Boş kalırsa sayaç yüklenmez. */
  goatcounter: '',

  /* Anonim kullanım ölçümü (ysfdurak.com ortak ölçüm servisi): proje adı. Yalnız kesit.ysfdurak.com'da yüklenir.
     Ders, süre ve gelinen site sayılır; sorgu, cevap ve ilerleme gitmez. Boş bırakırsan ölçüm yüklenmez. */
  olcum: 'kesit-sql'
};
