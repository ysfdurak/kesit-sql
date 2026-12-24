// CI: sınır senaryoları (KSQ-01). Kaydırılmış yanlış cevap reddedilir, çözüm ve eşdeğer yazımları her SQL türünde geçer.
process.argv.push('--denetle'); require('./sinir_uret.js');
