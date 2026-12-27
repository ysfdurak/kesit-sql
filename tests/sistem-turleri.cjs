// Bildirilen sütun türü verisiyle ve gerçek sistem görünümüyle uyumlu mu (27 Aralık 2026, kesit-7-01).
// sys.query_store_runtime_stats.avg_duration INT bildirilmişti, gerçekte float: SQL Server kipi AVG(avg_duration) / 1000 sonucunu kesiyordu (4.02 yerine 4).
// 1) Bütün tablolar: tam sayı bildirilen sütunda kesirli ya da metin değer olamaz; veritabanı türü ile arayüzde görünen tür aynı aileden olur.
// 2) Sistem tabloları: tam sayı OLMAYAN sütunların listesi Microsoft belgelerindeki türden elle yazıldı (float, numeric).
const assert = require('node:assert/strict'); global.window = global;
const c = require('../araclar/denetim/load.js'), DX = c.SQLP_DIALECT;
const BELGE = { // tablo → sütun: ondalık aile; listede olmayan sayısal sistem sütunları belgede tam sayıdır (tinyint, smallint, int, bigint, bit)
  sys_query_store_runtime_stats: { avg_duration: 'float', avg_logical_io_reads: 'float' },
  sys_dm_db_index_physical_stats: { avg_fragmentation_in_percent: 'float', avg_page_space_used_in_percent: 'float' },
  msdb_backupset: { first_lsn: 'numeric(25,0)', last_lsn: 'numeric(25,0)', database_backup_lsn: 'numeric(25,0)', differential_base_lsn: 'numeric(25,0)', backup_size: 'numeric(20,0)' }
};
require('../araclar/denetim/node_modules/sql.js/dist/sql-asm.js')().then(SQL => {
  const db = new SQL.Database(require('../araclar/denetim/base.js')(SQL, c)), kirik = []; let say = 0;
  const tam = t => /INT/i.test(t), tamM = t => /^(int|bigint|bit|smallint|tinyint)$/.test(t);
  const tarama = d => { for (const [t] of d.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0].values) {
    const meta = Object.fromEntries((c.SQLP_COLMETA[t] || []).map(x => [x[0], x[1]]));
    for (const r of d.exec(`PRAGMA table_info("${t}")`)[0].values) {
      const k = r[1], tip = r[2], m = meta[k]; say++;
      if (tam(tip) || (m && tamM(m))) { const n = d.exec(`SELECT COUNT(*) FROM "${t}" WHERE typeof("${k}") NOT IN ('integer', 'null')`)[0].values[0][0]; if (n) kirik.push(`${t}.${k}: tam sayı bildirilmiş (${tip}, ${m || '-'}), ${n} satır tam sayı değil`); }
      if (m && tam(tip) !== tamM(m)) kirik.push(`${t}.${k}: veritabanı türü ${tip}, görünen tür ${m}`);
      if (/^(sys|msdb)_/.test(t) && m && !/^text|^date/.test(m)) { const b = (BELGE[t] || {})[k]; if (!!b === tamM(m)) kirik.push(`${t}.${k}: belgede ${b || 'tam sayı'}, bildirilen ${m}`); }
    } } };
  tarama(db); const N = say;
  // denetimin kendisi: kesirli INT sütunu görür
  const k0 = kirik.length; db.run('CREATE TABLE deneme (a INT)'); db.run('INSERT INTO deneme VALUES (1), (2.5)'); tarama(db); assert.equal(kirik.length, 2 * k0 + 1, 'tarama kesirli INT sütununu görmüyor'); kirik.length = k0; db.run('DROP TABLE deneme');
  // kesit-7-01: ortalama bölünürken kesilmez. 4.02 = plan 13'ün ortalaması 4020 mikrosaniye / 1000
  c.SQLP_REGISTER(db); DX.register(db);
  const kos = q => { const r = DX.runDialect(db, q, 'tsql', { env: { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false } }); if (r.error) { kirik.push(q + ' → ' + r.error); return []; } return r.sets[0].values; };
  const ham = db.exec('SELECT plan_id, SUM(avg_duration), SUM(avg_logical_io_reads), COUNT(*) FROM sys_query_store_runtime_stats GROUP BY plan_id ORDER BY 1')[0].values;
  const motor = kos('SELECT rs.plan_id, AVG(rs.avg_duration) / 1000 AS ort_ms, AVG(rs.avg_logical_io_reads) / 8 AS x FROM sys.query_store_runtime_stats AS rs GROUP BY rs.plan_id ORDER BY 1;');
  ham.forEach(([p, s, o, n], i) => { const m = motor[i] || []; if (m[0] !== p || Math.abs(m[1] - s / n / 1000) > 1e-9 || Math.abs(m[2] - o / n / 8) > 1e-9) kirik.push(`plan ${p}: motor ${m}, beklenen ${s / n / 1000}, ${o / n / 8}`); });
  // kesit-8-01: SQL Server tam değerli float'ı metne "4020" diye çevirir (varsayılan dönüşüm kuralından; gerçek sunucuda koşulmadı)
  const metin = kos("SELECT TOP 1 CONCAT(plan_id, '-', avg_duration), CAST(avg_duration AS VARCHAR(20)), CAST(avg_logical_io_reads AS VARCHAR(20)) + ' sayfa' FROM sys.query_store_runtime_stats WHERE plan_id = 13 AND avg_duration = 4020")[0] || [];
  if (JSON.stringify(metin) !== JSON.stringify(['13-4020', '4020', '12 sayfa'])) kirik.push('metne çevirme: motor ' + JSON.stringify(metin));
  assert.ok(ham.some(([p, s, o, n]) => p === 13 && Math.abs(s / n / 1000 - 4.02) < 1e-9), 'plan 13 verisi değişmiş');
  if (kirik.length) { console.error('Sütun türleri: ' + kirik.length + ' kırık\n  ' + kirik.join('\n  ')); process.exit(1); }
  console.log(`Sütun türleri: ${N} sütunda bildirilen tür veriyle uyumlu; ${Object.values(BELGE).reduce((x, y) => x + Object.keys(y).length, 0)} ondalık sistem sütunu belgedeki gibi.`);
});
