// Uygulamanın orders ve customers tablolarını PostgreSQL komutları olarak JSON dizisi yazar (gerileme_pg.py okur)
global.window = global; const c = require('./load.js');
require('./node_modules/sql.js/dist/sql-asm.js')().then(S => {
  const db = new S.Database(require('./base.js')(S, c)), o = [];
  for (const t of ['orders', 'customers']) {
    const r = db.exec('SELECT * FROM ' + t)[0], m = Object.fromEntries(c.SQLP_COLMETA[t].map(x => [x[0], x[1]]));
    o.push(`CREATE TABLE ${t} (${r.columns.map(k => k + ' ' + (m[k] ? c.SQLP_TYPE(m[k], 'pg') : 'TEXT')).join(', ')})`);
    for (let i = 0; i < r.values.length; i += 200) o.push(`INSERT INTO ${t} VALUES ${r.values.slice(i, i + 200).map(v => '(' + v.map(x => x === null ? 'NULL' : "'" + String(x).replace(/'/g, "''") + "'").join(',') + ')').join(',')}`);
  }
  process.stdout.write(JSON.stringify(o));
});
