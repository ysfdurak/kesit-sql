/* Kesit SQL — lehçe motoru
   - forward(sql, d): kanonik (SQLite) sorguyu hedef programın yazımına çevirir (gösterim için)
   - runDialect(db, sql, d, opt): hedef programda yazılmış sorguyu denetler, SQLite'a çevirir ve
     o programın davranış farklarını taklit ederek çalıştırır (T-SQL için küçük bir yorumlayıcı içerir) */
(function (root) {
'use strict';

const DIALECTS = [
  { id: 'tsql', name: 'SQL Server', lang: 'T-SQL', short: 'SQL Server' },
  { id: 'pg', name: 'PostgreSQL', lang: 'PostgreSQL', short: 'PostgreSQL' },
  { id: 'mysql', name: 'MySQL', lang: 'MySQL', short: 'MySQL' },
  { id: 'oracle', name: 'Oracle', lang: 'PL/SQL', short: 'Oracle' },
  { id: 'bq', name: 'BigQuery', lang: 'GoogleSQL', short: 'BigQuery' },
  { id: 'sqlite', name: 'SQLite', lang: 'SQLite', short: 'SQLite' }
];
const DNAME = {}; DIALECTS.forEach(d => DNAME[d.id] = d.name);

/* Şema bilgisinden gelen ipuçları (tarih ve metin sütunları) */
let DATE_COLS = new Set(['order_date', 'signup_date', 'hire_date', 'event_time', 'updated_at', 'start_date', 'valid_from', 'valid_to', 'created_at', 'ilk_tarih', 'gun', 'tarih']);
let DT_COLS = new Set(['event_time', 'updated_at', 'created_at']);
let TEXT_COLS = new Set(['first_name', 'last_name', 'name', 'city', 'email', 'category', 'status', 'channel', 'segment', 'title', 'gender', 'full_name', 'event_type', 'device', 'variant', 'owner']);

/* ------------------------------------------------------------------ Tokenizer */
function strEnd(s, i) { let j = i + 1; while (j < s.length) { if (s[j] === "'") { if (s[j + 1] === "'") { j += 2; continue; } return j + 1; } j++; } return s.length; }
const WORD0 = /[A-Za-z_À-ɏİı]/, WORDC = /[A-Za-z0-9_$À-ɏİı]/;
/* Aynı metin bir çalıştırmada onlarca kez parçalanıyor: son metinlerin parçaları saklanır. Dizi her çağrıda yenidir, parçalar değiştirilmez */
const PARCA_BELLEK = new Map();
function tokenize(s) { let T = PARCA_BELLEK.get(s); if (!T) { T = tokenize0(s); if (typeof s === 'string' && s.length < 20000) { if (PARCA_BELLEK.size >= 300) PARCA_BELLEK.clear(); PARCA_BELLEK.set(s, T); } } return T.slice(); }
function tokenize0(s) {
  const T = []; let i = 0; const n = s.length;
  const push = (k, v, x) => { const t = { k, v }; if (k === 'w') t.u = v.toUpperCase(); if (x) Object.assign(t, x); T.push(t); };
  while (i < n) {
    const c = s[i], c2 = s.slice(i, i + 2);
    if (/\s/.test(c)) { let j = i; while (j < n && /\s/.test(s[j])) j++; push('ws', s.slice(i, j)); i = j; continue; }
    if (c2 === '--') { let j = s.indexOf('\n', i); if (j < 0) j = n; push('com', s.slice(i, j)); i = j; continue; }
    if (c2 === '/*') { let j = s.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; push('com', s.slice(i, j)); i = j; continue; }
    if ((c === 'N' || c === 'n') && s[i + 1] === "'" && !(i > 0 && WORDC.test(s[i - 1]))) { const j = strEnd(s, i + 1); push('s', s.slice(i + 1, j), { np: true }); i = j; continue; }
    if (c === "'") { const j = strEnd(s, i); push('s', s.slice(i, j)); i = j; continue; }
    if (c === '"') { let j = i + 1; while (j < n) { if (s[j] === '"') { if (s[j + 1] === '"') { j += 2; continue; } j++; break; } j++; } push('q', s.slice(i, j)); i = j; continue; }
    if (c === '[') { let j = s.indexOf(']', i); j = j < 0 ? n : j + 1; push('q', s.slice(i, j)); i = j; continue; }
    if (c === '`') { let j = s.indexOf('`', i + 1); j = j < 0 ? n : j + 1; push('q', s.slice(i, j)); i = j; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || '') && !(T.length && /[\w)\]"]$/.test(T[T.length - 1].v)))) {
      let j = i; while (j < n && /[0-9.]/.test(s[j])) j++;
      if (/[eE]/.test(s[j] || '') && /[-+0-9]/.test(s[j + 1] || '')) { j++; if (/[-+]/.test(s[j])) j++; while (j < n && /[0-9]/.test(s[j])) j++; }
      push('n', s.slice(i, j)); i = j; continue;
    }
    if (c === '@') { let j = i + 1; if (s[j] === '@') j++; while (j < n && /[\w$#]/.test(s[j])) j++; push('var', s.slice(i, j)); i = j; continue; }
    if (c === '#' && /[A-Za-z_#]/.test(s[i + 1] || '')) { let j = i + 1; while (j < n && /[\w#]/.test(s[j])) j++; push('tmp', s.slice(i, j)); i = j; continue; }
    if (WORD0.test(c)) { let j = i; while (j < n && WORDC.test(s[j])) j++; push('w', s.slice(i, j)); i = j; continue; }
    const ops = ['->>', '::', '||', '<=', '>=', '<>', '!=', '==', '->', '#>>'];
    const op = ops.find(o => s.startsWith(o, i)); if (op) { push('o', op); i += op.length; continue; }
    push(/[(),;.]/.test(c) ? 'p' : 'o', c); i++;
  }
  return T;
}
const tv = t => t.k === 's' ? t.v : t.v;
const txt = T => T.map(tv).join('');
const isW = (t, ...ws) => !!t && t.k === 'w' && ws.includes(t.u);
const isP = (t, v) => !!t && (t.k === 'p' || t.k === 'o') && t.v === v;
const sigk = t => t && t.k !== 'ws' && t.k !== 'com';
function nx(T, i) { i++; while (i < T.length && !sigk(T[i])) i++; return i; }
function pv(T, i) { i--; while (i >= 0 && !sigk(T[i])) i--; return i; }
function closeP(T, i) { let d = 0; for (let j = i; j < T.length; j++) { if (isP(T[j], '(')) d++; else if (isP(T[j], ')')) { d--; if (d === 0) return j; } } return T.length - 1; }
function openP(T, i) { let d = 0; for (let j = i; j >= 0; j--) { if (isP(T[j], ')')) d++; else if (isP(T[j], '(')) { d--; if (d === 0) return j; } } return 0; }
function splitTop(T, sep) { const out = []; let cur = [], d = 0; for (const t of T) { if (isP(t, '(')) d++; if (isP(t, ')')) d--; if (d === 0 && (sep === ',' ? isP(t, ',') : isP(t, sep))) { out.push(cur); cur = []; continue; } cur.push(t); } out.push(cur); return out; }
function argsOf(T, o, c) { const inner = T.slice(o + 1, c); if (!inner.some(sigk)) return []; return splitTop(inner, ','); }
function trimT(A) { let a = 0, b = A.length; while (a < b && !sigk(A[a])) a++; while (b > a && !sigk(A[b - 1])) b--; return A.slice(a, b); }
function depthAt(T) { const D = []; let d = 0; for (let i = 0; i < T.length; i++) { if (isP(T[i], ')')) d--; D.push(d); if (isP(T[i], '(')) d++; } return D; }
const unq = s => s && s.length >= 2 && s[0] === "'" ? s.slice(1, -1).replace(/''/g, "'") : s;
const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const isDateLit = s => /^'\d{4}-\d{2}-\d{2}'$/.test(s);
const isTsLit = s => /^'\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?'$/.test(s);

/* Fonksiyon çağrılarını yeniden yazan genel yürüyücü. fn(NAME, argTexts, argTokens, nameTok) → metin veya null */
const NOTCALL = new Set(['IN', 'AS', 'VALUES', 'OVER', 'FROM', 'JOIN', 'EXISTS', 'AND', 'OR', 'NOT', 'WHERE', 'ON', 'SELECT', 'FILTER', 'USING', 'KEY', 'TABLE', 'INTO', 'VIEW', 'WITH', 'RECURSIVE', 'CHECK', 'REFERENCES', 'UNIQUE', 'BY', 'THEN', 'ELSE', 'WHEN', 'CASE', 'IS', 'LIKE', 'BETWEEN', 'UNION', 'ALL', 'ANY', 'SOME', 'SET', 'INDEX', 'PRIMARY', 'FOREIGN', 'DEFAULT', 'RETURNS', 'RETURN', 'WHILE', 'PIVOT', 'UNPIVOT', 'APPLY', 'GROUP', 'ORDER', 'PARTITION', 'ROWS', 'RANGE', 'LIMIT', 'TOP', 'GROUPING', 'SETS', 'ROLLUP', 'CUBE', 'LATERAL']);
function renderCalls(T, fn) {
  let out = '';
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.k === 'w' && !NOTCALL.has(t.u)) {
      const j = nx(T, i);
      const p = pv(T, i);
      if (isP(T[j], '(') && !isP(T[p], '.')) {
        const c = closeP(T, j);
        const A = argsOf(T, j, c);
        const rendered = A.map(a => renderCalls(a, fn));
        const r = fn(t.u, rendered.map(s => s.trim()), A.map(trimT), t, rendered);
        if (r !== null && r !== undefined) { out += r; i = c; continue; }
        out += t.v + txt(T.slice(i + 1, j)) + '(' + rendered.join(',') + ')'; i = c; continue;
      }
    }
    out += tv(t);
  }
  return out;
}
const rt = s => tokenize(s);

/* İfade "birincil" sınırları (operatör dönüşümleri için) */
function primEndFwd(T, i) { // i: ilk anlamlı token; dönen: son token indeksi
  const t = T[i]; if (!t) return i;
  if (isP(t, '(')) return closeP(T, i);
  if (isW(t, 'CASE')) { let d = 0; for (let j = i; j < T.length; j++) { if (isW(T[j], 'CASE')) d++; if (isW(T[j], 'END')) { d--; if (!d) return j; } } return T.length - 1; }
  if (isP(t, '-') || isP(t, '+')) return primEndFwd(T, nx(T, i));
  let j = i;
  if (t.k === 'w' || t.k === 'q' || t.k === 'var' || t.k === 'tmp') {
    for (;;) {
      const k = nx(T, j);
      if (isP(T[k], '(') && (T[j].k === 'w')) { j = closeP(T, k); const k2 = nx(T, j); if (isW(T[k2], 'OVER')) { const k3 = nx(T, k2); j = isP(T[k3], '(') ? closeP(T, k3) : k3; } continue; }
      if (isP(T[k], '.') ) { j = nx(T, k); continue; }
      break;
    }
    return j;
  }
  return i;
}
function primStartBack(T, i) { // i: son anlamlı token; dönen: başlangıç
  const t = T[i]; if (!t) return i;
  let j = i;
  if (isP(t, ')')) { j = openP(T, i); const p = pv(T, j); if (p >= 0 && T[p].k === 'w' && !NOTCALL.has(T[p].u)) j = p; else return j; }
  else if (isW(t, 'END')) { let d = 0; for (let k = i; k >= 0; k--) { if (isW(T[k], 'END')) d++; if (isW(T[k], 'CASE')) { d--; if (!d) return k; } } return 0; }
  else if (!(t.k === 'w' || t.k === 'q' || t.k === 's' || t.k === 'n' || t.k === 'var' || t.k === 'tmp')) return i;
  if (t.k === 's' || t.k === 'n') return i;
  for (;;) { const p = pv(T, j); if (isP(T[p], '.')) { const p2 = pv(T, p); if (p2 >= 0 && (T[p2].k === 'w' || T[p2].k === 'q')) { j = p2; continue; } } break; }
  return j;
}
/* İkili operatörü fonksiyona çevir: a OP b OP c → wrap([a,b,c]) */
/* T-SQL'de + işleci metin ile sayıyı birleştirmez (metni sayıya çevirmeye çalışır, Msg 245). || zincirindeki
   metin olduğu kesin olmayan parçalar CAST(... AS NVARCHAR(4000)) ile sarılır; NULL yayılımı || ile aynı kalır. */
function tsqlCatOp(o) {
  const x = String(o).trim();
  if (/^N?'(?:[^']|'')*'$/s.test(x)) return o;
  const id = x.match(/^(?:[\w\[\]"]+\.)?[\["]?(\w+)[\]"]?$/); if (id && TEXT_COLS.has(id[1].toLowerCase())) return o;
  if (/^(UPPER|LOWER|LTRIM|RTRIM|TRIM|SUBSTRING|SUBSTR|LEFT|RIGHT|REPLACE|CONCAT|CONCAT_WS|FORMAT|STRING_AGG|REPLICATE|REVERSE|STUFF|TRANSLATE|QUOTENAME|CHAR|NCHAR)\s*\(/i.test(x)) return o;
  if (/^(CAST|CONVERT|TRY_CAST|TRY_CONVERT)\s*\(/i.test(x) && /\bN?(VAR)?CHAR\b|\bTEXT\b/i.test(x)) return o;
  if (/^(COALESCE|ISNULL|IFNULL|NULLIF|IIF)\s*\(/i.test(x) && /'(?:[^']|'')*'/.test(x)) return o;
  if (/^\(.*\)$/s.test(x) && /'(?:[^']|'')*'/.test(x) && !/\bTHEN\s+-?\d/i.test(x)) return o;
  return `CAST(${x} AS NVARCHAR(4000))`;
}
function rewriteChains(sql, opv, wrap) {
  let T = rt(sql), guard = 0;
  for (;;) {
    const i = T.findIndex(t => (t.k === 'o') && t.v === opv);
    if (i < 0 || guard++ > 200) break;
    const ops = []; let ls = primStartBack(T, pv(T, i)); let le = pv(T, i);
    ops.push(txt(T.slice(ls, le + 1)));
    let cur = i, end = le;
    for (;;) { const rs = nx(T, cur); const re = primEndFwd(T, rs); ops.push(txt(T.slice(rs, re + 1))); end = re; const k = nx(T, re); if (T[k] && T[k].k === 'o' && T[k].v === opv) { cur = k; continue; } break; }
    const rep = wrap(ops);
    T = rt(txt(T.slice(0, ls)) + rep + txt(T.slice(end + 1)));
  }
  return txt(T);
}

/* ------------------------------------------------------------------ İleri çeviri (SQLite → hedef) */
const TSQL_FMT = { '%Y': d => `YEAR(${d})`, '%m': d => `FORMAT(${d}, 'MM')`, '%d': d => `FORMAT(${d}, 'dd')`, '%Y-%m': d => `FORMAT(${d}, 'yyyy-MM')`, '%Y-%m-%d': d => `CAST(${d} AS DATE)`, '%w': d => `(DATEPART(weekday, ${d}) - 1)`, '%H': d => `DATEPART(hour, ${d})`, '%W': d => `DATEPART(week, ${d})` };
const PG_FMT = { '%Y': d => `EXTRACT(YEAR FROM ${d})`, '%m': d => `TO_CHAR(${d}, 'MM')`, '%d': d => `TO_CHAR(${d}, 'DD')`, '%Y-%m': d => `TO_CHAR(${d}, 'YYYY-MM')`, '%Y-%m-%d': d => `CAST(${d} AS DATE)`, '%w': d => `EXTRACT(DOW FROM ${d})`, '%H': d => `EXTRACT(HOUR FROM ${d})`, '%W': d => `EXTRACT(WEEK FROM ${d})` };
const MY_FMT = { '%Y': d => `YEAR(${d})`, '%w': d => `(DAYOFWEEK(${d}) - 1)`, '%H': d => `HOUR(${d})` };
const ORA_FMT = { '%Y': d => `EXTRACT(YEAR FROM ${d})`, '%m': d => `TO_CHAR(${d}, 'MM')`, '%d': d => `TO_CHAR(${d}, 'DD')`, '%Y-%m': d => `TO_CHAR(${d}, 'YYYY-MM')`, '%Y-%m-%d': d => `TRUNC(${d})`, '%w': d => `(TO_CHAR(${d}, 'D') - 1)`, '%H': d => `EXTRACT(HOUR FROM CAST(${d} AS TIMESTAMP))`, '%W': d => `TO_CHAR(${d}, 'WW')` };
/* Şema tabanlı yardımcılar: sütun türleri COLMETA'dan gelir (içerik dosyaları dialect.js'ten sonra yüklenir, bu yüzden tembel okunur) */
let SCHEMA_IDX = null;
function schemaIdx() {
  const M = root.SQLP_COLMETA || {}; const n = Object.keys(M).length;
  if (SCHEMA_IDX && SCHEMA_IDX.n === n) return SCHEMA_IDX;
  const bool = new Set(), date = new Set(), dbl = new Set(), pk = {}, cols = {};
  for (const t of Object.keys(M)) { cols[t.toLowerCase()] = new Set(); pk[t.toLowerCase()] = []; for (const c of M[t]) { const nm = c[0].toLowerCase(); cols[t.toLowerCase()].add(nm); if (c[1] === 'bit') bool.add(nm); if (c[1] === 'date' || c[1] === 'datetime') date.add(nm); if (c[1] === 'real') dbl.add(nm); if (c[3] === 'pk') pk[t.toLowerCase()].push(nm); } }
  /* Aynı ad başka tabloda metinse (raw_signups.signup_date gibi kirli veri) tarih sayma */
  for (const t of Object.keys(M)) for (const c of M[t]) if (c[1] !== 'date' && c[1] !== 'datetime') date.delete(c[0].toLowerCase());
  return (SCHEMA_IDX = { n, bool, date, dbl, pk, cols });
}
const colOf = x => { const m = String(x).trim().match(/^(?:"?\w+"?\.)?"?(\w+)"?$/); return m ? m[1].toLowerCase() : null; };
const isDateCol = x => { const c = colOf(x); return !!c && schemaIdx().date.has(c); };
const isBoolCol = x => { const c = colOf(x); return !!c && schemaIdx().bool.has(c); };
function toTextDate(x, d) { return { pg: `CAST(${x} AS TEXT)`, tsql: `CAST(${x} AS VARCHAR(19))`, oracle: `TO_CHAR(${x}, 'YYYY-MM-DD')`, bq: `CAST(${x} AS STRING)` }[d] || x; }
/* Üst düzeyde karşılaştırma içeren ifade mi? (SUM(a = b) gibi; yalnız SQLite ve MySQL kabul eder) */
function hasTopCond(toks) {
  let dd = 0, cs = 0;
  for (const t of toks) { if (!sigk(t)) continue; if (isP(t, '(')) dd++; else if (isP(t, ')')) dd--; else if (dd === 0) { if (isW(t, 'CASE')) cs++; else if (isW(t, 'END')) cs--; else if (cs === 0 && (t.k === 'o' || t.k === 'p') && ['=', '<', '>', '<=', '>=', '<>', '!='].includes(t.v)) return true; else if (cs === 0 && isW(t, 'LIKE', 'IN', 'IS', 'BETWEEN')) return true; } }
  return false;
}
/* PostgreSQL ROUND(x, n) yalnız NUMERIC alır. Kaynağı double precision olan ifadeler için CAST gerekir. */
let FWD_SQL = '';
const DBL_FN = /\b(PERCENT_RANK|CUME_DIST|SQRT|POWER|POW|LN|LOG|LOG10|EXP|SIN|COS|TAN|ASIN|ACOS|ATAN|ATAN2|RADIANS|DEGREES|CORR|COVAR_POP|COVAR_SAMP|REGR_\w+|PERCENTILE_CONT|MEDIAN|EXTRACT|RANDOM|PI)\s*\(/i;
function pgRoundNeedsCast(x) {
  if (DBL_FN.test(x)) return true;
  const dbl = schemaIdx().dbl; const words = x.match(/[A-Za-z_]\w*/g) || [];
  if (words.some(w => dbl.has(w.toLowerCase()))) return true;
  /* takma ad zinciri: AS w tanımında double kaynak geçiyorsa */
  const seen = new Set(); const check = w => { if (seen.has(w)) return false; seen.add(w); const T = rt(FWD_SQL).filter(sigk); for (let i = 0; i < T.length; i++) { if (isW(T[i], 'AS') && T[i + 1] && T[i + 1].k === 'w' && T[i + 1].u === w) { let s = i - 1, dd = 0; const buf = []; for (; s >= 0; s--) { if (isP(T[s], ')')) dd++; else if (isP(T[s], '(')) { if (!dd) break; dd--; } else if (!dd && (isP(T[s], ',') || isW(T[s], 'SELECT'))) break; buf.unshift(T[s].v); } const src = buf.join(' ').replace(/\s*\(\s*/g, '('); if (DBL_FN.test(src)) return true; if ((src.match(/[A-Za-z_]\w*/g) || []).some(n => dbl.has(n.toLowerCase()) || (n.toUpperCase() !== w && check(n.toUpperCase())))) return true; } } return false; };
  return words.some(w => check(w.toUpperCase()));
}
function isDtExpr(x) { const m = String(x).trim().match(/(?:^|\.)"?(\w+)"?$/); return !!m && DT_COLS.has(m[1].toLowerCase()); }
const bqFmtFn = v => isDtExpr(v) || isTsLit(String(v).trim()) ? 'FORMAT_DATETIME' : 'FORMAT_DATE';
/* strftime biçimi -> Oracle TO_CHAR biçimi; harf ve rakam içeren düz metin çift tırnağa alınır ('HH24":00:00"'), yoksa ORA-01821 */
function oraFmt(f) {
  const M = { Y: 'YYYY', m: 'MM', d: 'DD', H: 'HH24', M: 'MI', S: 'SS', j: 'DDD', y: 'YY' }; let out = '', lit = '';
  const flush = () => { if (lit) { out += /[A-Za-z0-9]/.test(lit) ? '"' + lit + '"' : lit; lit = ''; } };
  for (let i = 0; i < f.length; i++) { if (f[i] === '%' && M[f[i + 1]]) { flush(); out += M[f[i + 1]]; i++; } else lit += f[i]; }
  flush(); return out;
}
function fwdStrftime(a, d) {
  if (a.length !== 2 || !/^'.*'$/.test(a[0])) return null;
  const f = unq(a[0]), v = a[1];
  if (d === 'bq') return `${bqFmtFn(v)}('${f}', ${isTsLit(v.trim()) ? 'DATETIME ' + v : dlit(v, d)})`;
  if (d === 'tsql') return TSQL_FMT[f] ? TSQL_FMT[f](v) : `FORMAT(${v}, '${f.replace('%Y', 'yyyy').replace('%m', 'MM').replace('%d', 'dd').replace('%H', 'HH').replace('%M', 'mm')}')`;
  if (d === 'pg' && f === '%Y-%m-%d %H:00:00') return `DATE_TRUNC('hour', CAST(${v} AS TIMESTAMP))`;
  if (d === 'pg') return PG_FMT[f] ? PG_FMT[f](v) : `TO_CHAR(${v}, '${f.replace('%Y', 'YYYY').replace('%m', 'MM').replace('%d', 'DD').replace('%H', 'HH24').replace('%M', 'MI')}')`;
  if (d === 'mysql') return MY_FMT[f] ? MY_FMT[f](v) : `DATE_FORMAT(${v}, '${f.replace('%M', '%i')}')`;
  if (d === 'oracle') return ORA_FMT[f] ? ORA_FMT[f](v) : `TO_CHAR(${v}, '${oraFmt(f)}')`;
  return null;
}
function dlit(v, d) { if (isDateLit(String(v).trim()) && (d === 'pg' || d === 'oracle' || d === 'bq')) return 'DATE ' + String(v).trim(); return v; }
function fwdDate(a, d) {
  const v0 = a[0]; if (v0 === undefined) return null;
  const v = dlit(v0, d);
  if (d === 'bq') {
    if (/^'now'$/i.test(v0)) return 'CURRENT_DATE()';
    if (a.length === 1) return isDateLit(v0.trim()) ? v : `DATE(${v})`;
    if (a.length !== 2) return null;
    const m = unq(a[1]).trim().toLowerCase(); const vv = isDtExpr(v0) ? `DATE(${v})` : v; let mm;
    if ((mm = m.match(/^([+-]?\d+)\s+(day|days|month|months|year|years)$/))) return `DATE_ADD(${vv}, INTERVAL ${parseInt(mm[1], 10)} ${mm[2].replace(/s$/, '').toUpperCase()})`;
    if (m === 'start of month') return `DATE_TRUNC(${vv}, MONTH)`;
    if (m === 'start of year') return `DATE_TRUNC(${vv}, YEAR)`;
    return null;
  }
  if (/^'now'$/i.test(v0)) return { tsql: 'CAST(GETDATE() AS DATE)', pg: 'CURRENT_DATE', mysql: 'CURDATE()', oracle: 'TRUNC(SYSDATE)' }[d];
  if (a.length === 1) return { tsql: `CAST(${v} AS DATE)`, pg: `CAST(${v} AS DATE)`, mysql: `DATE(${v})`, oracle: isDateLit(v0) ? v : `TRUNC(${v})` }[d];
  if (a.length !== 2) return null;
  const m = unq(a[1]).trim().toLowerCase();
  let mm;
  if ((mm = m.match(/^([+-]?\d+)\s+(day|days|month|months|year|years)$/))) {
    const n = parseInt(mm[1], 10), u = mm[2].replace(/s$/, '');
    if (d === 'tsql') return `DATEADD(${u}, ${n}, ${v})`;
    if (d === 'pg') return `CAST(${v} + INTERVAL '${n} ${u}' AS DATE)`;
    if (d === 'mysql') return `DATE_ADD(${v}, INTERVAL ${n} ${u.toUpperCase()})`;
    if (d === 'oracle') return u === 'day' ? `(${v} + INTERVAL '${n}' DAY)` : `ADD_MONTHS(${v}, ${u === 'year' ? n * 12 : n})`;
  }
  if (m === 'start of month') return { tsql: `DATEFROMPARTS(YEAR(${v}), MONTH(${v}), 1)`, pg: `CAST(DATE_TRUNC('month', ${v}) AS DATE)`, mysql: `DATE_FORMAT(${v}, '%Y-%m-01')`, oracle: `TRUNC(${v}, 'MM')` }[d];
  if (m === 'start of year') return { tsql: `DATEFROMPARTS(YEAR(${v}), 1, 1)`, pg: `CAST(DATE_TRUNC('year', ${v}) AS DATE)`, mysql: `DATE_FORMAT(${v}, '%Y-01-01')`, oracle: `TRUNC(${v}, 'YYYY')` }[d];
  return null;
}
function castParts(A) { // tek argüman "x AS tip"
  const toks = A[0] || []; let asI = -1, dd = 0;
  for (let i = 0; i < toks.length; i++) { if (isP(toks[i], '(')) dd++; if (isP(toks[i], ')')) dd--; if (dd === 0 && isW(toks[i], 'AS')) asI = i; }
  if (asI < 0) return null;
  return { x: txt(toks.slice(0, asI)).trim(), xt: trimT(toks.slice(0, asI)), type: txt(toks.slice(asI + 1)).trim() };
}
function fwdType(type, d) {
  const T = type.toUpperCase().replace(/\s+/g, ' ');
  if (d === 'bq') { if (/^(INTEGER|INT|BIGINT)$/.test(T)) return 'INT64'; if (/^(REAL|FLOAT|DOUBLE)$/.test(T)) return 'FLOAT64'; if (/^TEXT$/.test(T)) return 'STRING'; return type; }
  if (/^(INTEGER|INT|BIGINT)$/.test(T)) return { tsql: 'INT', pg: 'INTEGER', mysql: 'SIGNED', oracle: 'NUMBER(10)' }[d];
  if (/^(REAL|FLOAT|DOUBLE)$/.test(T)) return { tsql: 'FLOAT', pg: 'NUMERIC', mysql: 'DOUBLE', oracle: 'BINARY_DOUBLE' }[d];
  if (/^TEXT$/.test(T)) return { tsql: 'NVARCHAR(50)', pg: 'TEXT', mysql: 'CHAR', oracle: 'VARCHAR2(50)' }[d];
  if (d === 'mysql') { const m = T.match(/^N?VARCHAR\s*\(\s*(\d+)\s*\)$/); if (m) return 'CHAR(' + m[1] + ')'; if (/^N?VARCHAR$/.test(T)) return 'CHAR'; } // MySQL CAST yalnız CHAR kabul eder
  return type;
}
function fwdDdlType(type, d) {
  const T = type.toUpperCase();
  if (d === 'bq') return { INTEGER: 'INT64', TEXT: 'STRING', REAL: 'NUMERIC' }[T] || null;
  if (T === 'INTEGER') return { tsql: 'INT', pg: 'INTEGER', mysql: 'INT', oracle: 'NUMBER(10)' }[d];
  if (T === 'TEXT') return { tsql: 'NVARCHAR(100)', pg: 'VARCHAR(100)', mysql: 'VARCHAR(100)', oracle: 'VARCHAR2(100)' }[d];
  if (T === 'REAL') return { tsql: 'DECIMAL(12,2)', pg: 'NUMERIC(12,2)', mysql: 'DECIMAL(12,2)', oracle: 'NUMBER(12,2)' }[d];
  return null;
}
function jsonPathKeys(p) { const s = unq(p); if (!/^\$(\.[A-Za-z_]\w*)+$/.test(s)) return null; return s.slice(2).split('.'); }

function fwdCallBq(N, a) {
  switch (N) {
    case 'IFNULL': return `IFNULL(${a[0]}, ${a[1]})`;
    case 'INSTR': return `STRPOS(${a[0]}, ${a[1]})`;
    case '__DAYDIFF': return (isDtExpr(a[0]) || isDtExpr(a[1])) ? `DATETIME_DIFF(${a[0]}, ${a[1]}, DAY)` : `DATE_DIFF(${dlit(a[0], 'bq')}, ${dlit(a[1], 'bq')}, DAY)`;
    case '__SECDIFF': return `DATETIME_DIFF(${a[0]}, ${a[1]}, SECOND)`;
    case '__MINDIFF': return `DATETIME_DIFF(${a[0]}, ${a[1]}, MINUTE)`;
    case '__HRDIFF': return `(DATETIME_DIFF(${a[0]}, ${a[1]}, MINUTE) / 60.0)`;
    case 'GROUP_CONCAT': return `STRING_AGG(${a[0]}, ${a[1] || "','"})`;
    case 'IIF': return `IF(${a.join(', ')})`;
    case 'MEDIAN': return `APPROX_QUANTILES(${a[0]}, 2)[OFFSET(1)]`;
    case 'STDDEV': case 'STDDEV_SAMP': return `STDDEV(${a[0]})`;
    case 'VARIANCE': case 'VAR_SAMP': return `VARIANCE(${a[0]})`;
    case 'RANDOM': return 'RAND()';
    case 'CHANGES': return '@@row_count';
    case 'JSON_EXTRACT': return `JSON_VALUE(${a[0]}, ${a[1]})`;
    case 'JSON_ARRAY_LENGTH': return `ARRAY_LENGTH(JSON_QUERY_ARRAY(${a[0]}${a[1] ? ', ' + a[1] : ''}))`;
    case 'JSON_GROUP_ARRAY': return `TO_JSON_STRING(ARRAY_AGG(${a[0]}))`;
    case 'STRING_AGG': return null;
    case 'CONCAT': return null;
    case 'LOG10': return null;
  }
  return undefined;
}
function fwdCall(N, a, A, d) {
  if (/_$/.test(N) || /^UDF_/.test(N)) { const r = d === 'bq' ? fwdInternalBq(N, a) : fwdInternal(N, a, d); if (r !== null && r !== undefined) return r; }
  if (d === 'bq') { const r = fwdCallBq(N, a); if (r !== undefined) return r; }
  switch (N) {
    case 'IFNULL': { const x = isDateCol(a[0]) && /^'/.test(a[1] || '') && !isDateLit(a[1]) ? toTextDate(a[0], d) : a[0]; return { tsql: `ISNULL(${x}, ${a[1]})`, pg: `COALESCE(${x}, ${a[1]})`, mysql: null, oracle: `NVL(${x}, ${a[1]})` }[d]; }
    case 'COALESCE': if (a.length === 2 && isDateCol(a[0]) && /^'/.test(a[1]) && !isDateLit(a[1]) && ['pg', 'tsql', 'oracle'].includes(d)) return `COALESCE(${toTextDate(a[0], d)}, ${a[1]})`; return null;
    case 'SUM': case 'AVG': {
      let x = a.length === 1 && d !== 'mysql' && A && A[0] && hasTopCond(A[0]) ? `CASE WHEN ${a[0]} THEN 1 ELSE 0 END` : null;
      /* SQL Server tamsayının ortalamasını keser: AVG'yi ondalıklı yap (gerçek SQL Server ile karşılaştırıldı) */
      if (N === 'AVG' && d === 'tsql' && a.length === 1 && !avgDecimal(x || a[0])) return `AVG(1.0 * ${x ? '(' + x + ')' : a[0]})`;
      return x ? `${N}(${x})` : null;
    }
    case 'DATETIME': {
      if (a.length === 1) return { tsql: `CAST(${a[0]} AS DATETIME2)`, pg: `CAST(${a[0]} AS TIMESTAMP)` }[d] || null;
      if (a.length !== 2) return null;
      const m1 = unq(a[1]).trim().toLowerCase().match(/^([+-]?\d+)\s+(hour|minute|second|day)s?$/);
      if (m1 && /^'/.test(a[1])) { const n = parseInt(m1[1], 10), u = m1[2]; return { tsql: `DATEADD(${u}, ${n}, ${a[0]})`, pg: `(CAST(${a[0]} AS TIMESTAMP) + INTERVAL '${n} ${u}')`, mysql: `DATE_ADD(${a[0]}, INTERVAL ${n} ${u.toUpperCase()})`, oracle: `(${a[0]} + INTERVAL '${n}' ${u.toUpperCase()})`, bq: `DATETIME_ADD(${a[0]}, INTERVAL ${n} ${u.toUpperCase()})` }[d] || null; }
      const m2 = a[1].match(/^([\s\S]*?)\s*\|\|\s*' (hour|minute|day)s?'$/);
      if (m2) return { tsql: `DATEADD(${m2[2]}, ${m2[1]}, ${a[0]})`, pg: `(CAST(${a[0]} AS TIMESTAMP) + ${m2[1]} * INTERVAL '1 ${m2[2]}')`, mysql: `DATE_ADD(${a[0]}, INTERVAL ${m2[1]} ${m2[2].toUpperCase()})`, bq: `DATETIME_ADD(${a[0]}, INTERVAL ${m2[1]} ${m2[2].toUpperCase()})`, oracle: `(${a[0]} + ((${m2[1]})${{ hour: ' / 24', minute: ' / 1440', day: '' }[m2[2]]}))` }[d] || null;
      return null;
    }
    case 'LENGTH': return d === 'tsql' ? `LEN(${a[0]})` : d === 'mysql' ? `CHAR_LENGTH(${a[0]})` : null;
    case 'SUBSTR': { const x0 = isDateCol(a[0]) ? toTextDate(a[0], d) : a[0]; if (d === 'tsql') return `SUBSTRING(${x0}, ${a[1]}, ${a[2] || 'LEN(' + x0 + ')'})`; if (d === 'mysql' || d === 'pg') return `SUBSTRING(${[x0].concat(a.slice(1)).join(', ')})`; if (x0 !== a[0]) return `SUBSTR(${[x0].concat(a.slice(1)).join(', ')})`; return null; }
    case 'INSTR': if (d === 'tsql') return `CHARINDEX(${a[1]}, ${a[0]})`; if (d === 'pg') return `STRPOS(${a[0]}, ${a[1]})`; return null;
    case 'STRFTIME': return fwdStrftime(a, d);
    case 'DATE': return fwdDate(a, d);
    case '__DAYDIFF': return { tsql: `DATEDIFF(day, ${a[1]}, ${a[0]})`, mysql: `DATEDIFF(${a[0]}, ${a[1]})`, pg: `(CAST(${dlit(a[0], d)} AS DATE) - CAST(${dlit(a[1], d)} AS DATE))`, oracle: `(CAST(${dlit(a[0], d)} AS DATE) - CAST(${dlit(a[1], d)} AS DATE))` }[d];
    case '__MINDIFF': return { tsql: `DATEDIFF(minute, ${a[1]}, ${a[0]})`, mysql: `TIMESTAMPDIFF(MINUTE, ${a[1]}, ${a[0]})`, pg: `(EXTRACT(EPOCH FROM (CAST(${a[0]} AS TIMESTAMP) - CAST(${a[1]} AS TIMESTAMP))) / 60)`, oracle: `((CAST(${a[0]} AS DATE) - CAST(${a[1]} AS DATE)) * 1440)` }[d];
    case '__HRDIFF': return { tsql: `(DATEDIFF(minute, ${a[1]}, ${a[0]}) / 60.0)`, mysql: `(TIMESTAMPDIFF(MINUTE, ${a[1]}, ${a[0]}) / 60.0)`, pg: `(EXTRACT(EPOCH FROM (CAST(${a[0]} AS TIMESTAMP) - CAST(${a[1]} AS TIMESTAMP))) / 3600)`, oracle: `((CAST(${a[0]} AS DATE) - CAST(${a[1]} AS DATE)) * 24)` }[d];
    case '__SECDIFF': return { tsql: `DATEDIFF(second, ${a[1]}, ${a[0]})`, mysql: `TIMESTAMPDIFF(SECOND, ${a[1]}, ${a[0]})`, pg: `EXTRACT(EPOCH FROM (CAST(${a[0]} AS TIMESTAMP) - CAST(${a[1]} AS TIMESTAMP)))`, oracle: `((CAST(${a[0]} AS DATE) - CAST(${a[1]} AS DATE)) * 86400)` }[d];
    case 'GROUP_CONCAT': { const gm = (a[1] || '').match(/^([\s\S]*?)\s+(ORDER\s+BY[\s\S]*)$/i); if (gm && d === 'tsql') return `STRING_AGG(${a[0]}, ${gm[1]}) WITHIN GROUP (${gm[2]})`; const sep = a[1] || "','"; return { tsql: `STRING_AGG(${a[0]}, ${sep})`, pg: `STRING_AGG(${a[0]}, ${sep})`, mysql: `GROUP_CONCAT(${a[0]} SEPARATOR ${sep})`, oracle: `LISTAGG(${a[0]}, ${sep}) WITHIN GROUP (ORDER BY ${a[0]})` }[d]; }
    case 'IIF': return d === 'tsql' ? null : d === 'mysql' ? `IF(${a.join(', ')})` : `CASE WHEN ${a[0]} THEN ${a[1]} ELSE ${a[2]} END`;
    case 'MEDIAN': return d === 'pg' ? `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${a[0]})` : null;
    case 'STDDEV': case 'STDDEV_SAMP': return { tsql: `STDEV(${a[0]})`, mysql: `STDDEV_SAMP(${a[0]})`, pg: `STDDEV(${a[0]})`, oracle: `STDDEV(${a[0]})` }[d];
    case 'VARIANCE': case 'VAR_SAMP': return { tsql: `VAR(${a[0]})`, mysql: `VAR_SAMP(${a[0]})`, pg: `VARIANCE(${a[0]})`, oracle: `VARIANCE(${a[0]})` }[d];
    case 'STDDEV_POP': return d === 'tsql' ? `STDEVP(${a[0]})` : null;
    case 'VAR_POP': return d === 'tsql' ? `VARP(${a[0]})` : null;
    case 'CAST': { const c = castParts(A); if (!c) return null; const x = renderFwdInner(txt(c.xt), d); return `CAST(${x} AS ${fwdType(c.type, d)})`; }
    case 'ROUND': if (d === 'pg' && a.length === 2 && pgRoundNeedsCast(a[0])) return `ROUND(CAST(${a[0]} AS NUMERIC), ${a[1]})`; return d === 'tsql' && a.length === 1 ? `ROUND(${a[0]}, 0)` : null;
    case 'RANDOM': return { tsql: 'NEWID()', pg: 'RANDOM()', mysql: 'RAND()', oracle: 'DBMS_RANDOM.VALUE' }[d];
    case 'LOG10': return d === 'oracle' ? `LOG(10, ${a[0]})` : null;
    case 'CHANGES': return { tsql: '@@ROWCOUNT', mysql: 'ROW_COUNT()', pg: 'NULL /* GET DIAGNOSTICS */', oracle: 'SQL%ROWCOUNT' }[d];
    case 'CONCAT': return d === 'oracle' && a.length > 2 ? '(' + a.join(' || ') + ')' : null;
    case 'JSON_EXTRACT': { if (d === 'tsql' || d === 'oracle') return `JSON_VALUE(${a[0]}, ${a[1]})`; if (d === 'mysql') return `JSON_UNQUOTE(JSON_EXTRACT(${a[0]}, ${a[1]}))`; const k = jsonPathKeys(a[1]); return k ? `JSONB_EXTRACT_PATH_TEXT(CAST(${a[0]} AS JSONB), ${k.map(x => "'" + x + "'").join(', ')})` : null; }
    case 'JSON_ARRAY_LENGTH': { if (a.length === 1) return { tsql: null, pg: `JSONB_ARRAY_LENGTH(CAST(${a[0]} AS JSONB))`, mysql: `JSON_LENGTH(${a[0]})`, oracle: null }[d]; const k = jsonPathKeys(a[1]); return { tsql: null, pg: k ? `JSONB_ARRAY_LENGTH(JSONB_EXTRACT_PATH(CAST(${a[0]} AS JSONB), ${k.map(x => "'" + x + "'").join(', ')}))` : null, mysql: `JSON_LENGTH(${a[0]}, ${a[1]})`, oracle: null }[d]; }
    case 'JSON_OBJECT': { if (d === 'pg') return `JSON_BUILD_OBJECT(${a.join(', ')})`; if (d === 'tsql') { const p = []; for (let i = 0; i < a.length; i += 2) p.push(a[i] + ': ' + a[i + 1]); return `JSON_OBJECT(${p.join(', ')})`; } if (d === 'oracle') { const p = []; for (let i = 0; i < a.length; i += 2) p.push(a[i] + ' VALUE ' + a[i + 1]); return `JSON_OBJECT(${p.join(', ')})`; } return null; }
    case 'STRING_AGG': { const m = (a[1] || "','").match(/^([\s\S]*?)\s+(ORDER\s+BY[\s\S]*)$/i); const sep = m ? m[1] : (a[1] || "','"); const ob = m ? m[2] : null; return { tsql: `STRING_AGG(${a[0]}, ${sep})${ob ? ' WITHIN GROUP (' + ob + ')' : ''}`, pg: null, mysql: `GROUP_CONCAT(${a[0]}${ob ? ' ' + ob : ''} SEPARATOR ${sep})`, oracle: `LISTAGG(${a[0]}, ${sep}) WITHIN GROUP (${ob || 'ORDER BY ' + a[0]})` }[d]; }
    case 'JSON_GROUP_ARRAY': return { tsql: `JSON_ARRAYAGG(${a[0]})`, pg: `JSON_AGG(${a[0]})`, mysql: `JSON_ARRAYAGG(${a[0]})`, oracle: `JSON_ARRAYAGG(${a[0]})` }[d];
  }
  return null;
}
function renderFwdInner(sql, d) { return renderCalls(rt(sql), (N, a, A) => fwdCall(N, a, A, d)); }

function prePassJulian(sql) {
  // ( julianday(A) - julianday(B) ) * 86400  → __secdiff(A,B);  julianday(A) - julianday(B) → __daydiff(A,B)
  let T = rt(sql), guard = 0;
  for (;;) {
    let done = true;
    for (let i = 0; i < T.length; i++) {
      if (!isW(T[i], 'JULIANDAY')) continue;
      const o1 = nx(T, i); if (!isP(T[o1], '(')) continue; const c1 = closeP(T, o1);
      const m = nx(T, c1); if (!isP(T[m], '-')) continue;
      const j2 = nx(T, m); if (!isW(T[j2], 'JULIANDAY')) continue;
      const o2 = nx(T, j2); const c2 = closeP(T, o2);
      const A = txt(T.slice(o1 + 1, c1)).trim(), B = txt(T.slice(o2 + 1, c2)).trim();
      // saniye kalıbı
      const pb = pv(T, i), na = nx(T, c2), ms = nx(T, na), nn = nx(T, ms);
      if (isP(T[pb], '(') && isP(T[na], ')') && isP(T[ms], '*') && T[nn] && T[nn].v === '86400') {
        T = rt(txt(T.slice(0, pb)) + `__secdiff(${A}, ${B})` + txt(T.slice(nn + 1)));
      } else if (isP(T[pb], '(') && isP(T[na], ')') && isP(T[ms], '*') && T[nn] && T[nn].v === '1440') {
        /* dakika farkı */
        T = rt(txt(T.slice(0, pb)) + `__mindiff(${A}, ${B})` + txt(T.slice(nn + 1)));
      } else if (isP(T[pb], '(') && isP(T[na], ')') && isP(T[ms], '*') && T[nn] && T[nn].v === '24') {
        /* saat farkı (ondalıklı) */
        T = rt(txt(T.slice(0, pb)) + `__hrdiff(${A}, ${B})` + txt(T.slice(nn + 1)));
      } else {
        T = rt(txt(T.slice(0, i)) + `__daydiff(${A}, ${B})` + txt(T.slice(c2 + 1)));
      }
      done = false; break;
    }
    if (done || guard++ > 50) break;
  }
  return txt(T);
}
function stmtStart(T, i, D) { // kapsamın başlangıcı
  const d = D[i];
  for (let j = i - 1; j >= 0; j--) { if (D[j] < d || (D[j] === d - 1 && isP(T[j], '('))) return j + 1; if (D[j] === d && isP(T[j], ';')) return j + 1; }
  return 0;
}
function scopeEnd(T, i, D) { const d = D[i]; for (let j = i + 1; j < T.length; j++) { if (D[j] < d) return j; if (D[j] === d && isP(T[j], ';')) return j; } return T.length; }
function fwdLimit(sql, d) {
  if (d !== 'tsql' && d !== 'oracle') return sql;
  let T = rt(sql), guard = 0;
  for (;;) {
    const D = depthAt(T);
    let li = -1; for (let i = T.length - 1; i >= 0; i--) if (isW(T[i], 'LIMIT')) { li = i; break; }
    if (li < 0 || guard++ > 30) break;
    const dep = D[li], s = stmtStart(T, li, D), e = scopeEnd(T, li, D);
    let oi = -1; for (let j = li + 1; j < e; j++) if (D[j] === dep && isW(T[j], 'OFFSET')) oi = j;
    const nTxt = txt(T.slice(li + 1, oi < 0 ? e : oi)).trim(), oTxt = oi < 0 ? null : txt(T.slice(oi + 1, e)).trim();
    let sel = -1; for (let j = s; j < li; j++) if (D[j] === dep && isW(T[j], 'SELECT')) { sel = j; break; }
    let compound = false, hasOrder = false;
    for (let j = sel + 1; j < li; j++) { if (D[j] !== dep) continue; if (isW(T[j], 'UNION', 'INTERSECT', 'EXCEPT')) compound = true; if (isW(T[j], 'ORDER')) hasOrder = true; }
    const tail = txt(T.slice(e)); let head = txt(T.slice(0, li)).replace(/[ \t]+$/, '');
    const trail = (txt(T.slice(li, e)).match(/\s*$/) || [''])[0];
    if (d === 'tsql' && !oTxt && !compound && sel >= 0) {
      let k = nx(T, sel); if (isW(T[k], 'DISTINCT', 'ALL')) k = nx(T, k);
      const n = /^\d+$/.test(nTxt) ? nTxt : '(' + nTxt + ')';
      T = rt(txt(T.slice(0, k)) + 'TOP ' + n + ' ' + txt(T.slice(k, li)).replace(/[ \t]+$/, '').replace(/\n$/, '') + trail + tail);
      continue;
    }
    let rep = (hasOrder ? '' : (d === 'tsql' ? ' ORDER BY (SELECT NULL)' : '')) + ' OFFSET ' + (oTxt || '0') + ' ROWS FETCH ' + (oTxt ? 'NEXT ' : 'FIRST ') + nTxt + ' ROWS ONLY';
    if (d === 'oracle' && !oTxt) rep = ' FETCH FIRST ' + nTxt + ' ROWS ONLY';
    T = rt(head + rep + trail + tail);
  }
  return txt(T);
}
function fwdLikeYear(sql, d) {
  const T = rt(sql); let out = '', i = 0;
  for (; i < T.length; i++) {
    if (isW(T[i], 'LIKE')) {
      const r = nx(T, i); const m = T[r] && T[r].k === 's' && unq(T[r].v).match(/^(\d{4})(?:-(\d{2}))?%$/);
      if (m) {
        const pe = pv(T, i); const ps = primStartBack(T, pe); const col = txt(T.slice(ps, pe + 1));
        out = out.slice(0, out.length - txt(T.slice(ps, i)).length);
        let rep;
        if (!m[2]) rep = { tsql: `YEAR(${col}) = ${m[1]}`, pg: `EXTRACT(YEAR FROM ${col}) = ${m[1]}`, mysql: `YEAR(${col}) = ${m[1]}`, oracle: `EXTRACT(YEAR FROM ${col}) = ${m[1]}`, bq: `EXTRACT(YEAR FROM ${col}) = ${m[1]}` }[d];
        else rep = { tsql: `FORMAT(${col}, 'yyyy-MM') = '${m[1]}-${m[2]}'`, pg: `TO_CHAR(${col}, 'YYYY-MM') = '${m[1]}-${m[2]}'`, mysql: `DATE_FORMAT(${col}, '%Y-%m') = '${m[1]}-${m[2]}'`, oracle: `TO_CHAR(${col}, 'YYYY-MM') = '${m[1]}-${m[2]}'`, bq: `${bqFmtFn(col)}('%Y-%m', ${col}) = '${m[1]}-${m[2]}'` }[d];
        out += rep; i = r; continue;
      }
    }
    out += tv(T[i]);
  }
  return out;
}
function fwdOracleMisc(sql) {
  let T = rt(sql);
  // tarih sabitleri
  let out = '';
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.k === 's' && (isDateLit(t.v) || isTsLit(t.v))) { const p = pv(T, i); if (!isW(T[p], 'DATE', 'TIMESTAMP') && !isP(T[p], '(') && !(T[p] && T[p].k === 'w' && /^(TO_CHAR|TO_DATE)$/.test(T[p].u))) { out += (isTsLit(t.v) ? 'TIMESTAMP ' : 'DATE ') + t.v; continue; } }
    out += tv(t);
  }
  T = rt(out);
  // tablo takma adındaki AS kaldırılır
  out = '';
  for (let i = 0; i < T.length; i++) {
    if (isW(T[i], 'AS')) {
      const p = pv(T, i); let base = p;
      if (isP(T[p], ')')) base = openP(T, p);
      else { while (isP(T[pv(T, base)], '.')) base = pv(T, pv(T, base)); }
      const bp = pv(T, base);
      if (isW(T[bp], 'FROM', 'JOIN') && (isP(T[p], ')') || T[p].k === 'w' || T[p].k === 'q')) { const n = i + 1; i = n < T.length && T[n].k === 'ws' ? n : i; continue; }
    }
    out += tv(T[i]);
  }
  // FROM olmayan SELECT → FROM dual
  T = rt(out);
  for (let guard = 0; guard < 40; guard++) {
    const D = depthAt(T); let changed = false;
    for (let i = 0; i < T.length; i++) {
      if (!isW(T[i], 'SELECT')) continue;
      const dep = D[i]; let end = T.length, hasFrom = false;
      for (let j = i + 1; j < T.length; j++) { if (D[j] < dep || (D[j] === dep && (isP(T[j], ';') || isW(T[j], 'UNION', 'INTERSECT', 'EXCEPT', 'MINUS', 'ORDER', 'FETCH', 'WHERE', 'GROUP', 'HAVING')))) { end = j; break; } if (D[j] === dep && isW(T[j], 'FROM', 'INTO')) { hasFrom = true; break; } }
      if (!hasFrom) { let e2 = end; while (e2 > i && !sigk(T[e2 - 1])) e2--; T = rt(txt(T.slice(0, e2)) + ' FROM dual' + txt(T.slice(e2))); changed = true; break; }
    }
    if (!changed) break;
  }
  T = rt(fwdOraScalarAgg(txt(T)));
  T = rt(fwdOraRecCols(txt(T)));
  /* Oracle'da ayrılmış sözcük olan sütun adları (örnek şemada comment, level, resource) tırnaklı BÜYÜK harfle yazılır; yoksa ORA-00936 / ORA-03050 */
  { const connect = T.some(t => isW(t, 'CONNECT')); T = rt(T.map((t, i) => t.k === 'w' && (t.u === 'COMMENT' || t.u === 'RESOURCE' || (t.u === 'LEVEL' && !connect)) && !isP(T[nx(T, i)], '(') && !(t.u === 'COMMENT' && isW(T[nx(T, i)], 'ON')) ? '"' + t.u + '"' : tv(t)).join('')); }
  out = txt(T).replace(/\bEXCEPT\b/g, 'MINUS');
  return out;
}
/* Oracle: GROUP BY'sız toplama sorgusunda seçim listesindeki skaler alt sorgu ORA-00937 verir (gerçek Oracle 23 ile yoklandı);
   alt sorgu MAX((...)) içine alınır, sonuç değişmez. */
function fwdOraScalarAgg(sql) {
  const T = rt(sql); const D = depthAt(T); const wrap = new Map();
  for (let i = 0; i < T.length; i++) {
    if (!isW(T[i], 'SELECT')) continue;
    const dep = D[i]; let from = -1, end = T.length, group = false;
    for (let j = i + 1; j < T.length; j++) { if (D[j] < dep) { end = j; break; } if (D[j] !== dep) continue; if (from < 0 && isW(T[j], 'FROM')) from = j; if (isW(T[j], 'GROUP')) group = true; if (isP(T[j], ';') || isW(T[j], 'UNION', 'INTERSECT', 'EXCEPT', 'MINUS')) { end = j; break; } }
    if (from < 0 || group) continue;
    let agg = false; const subs = [];
    for (let j = i + 1; j < from; j++) {
      if (D[j] !== dep) continue;
      if (T[j].k === 'w' && AGG_FN.has(T[j].u) && isP(T[nx(T, j)], '(')) { const c = closeP(T, nx(T, j)); if (!isW(T[nx(T, c)], 'OVER')) agg = true; j = c; continue; }
      if (isP(T[j], '(')) { const c = closeP(T, j); if (isW(T[nx(T, j)], 'SELECT', 'WITH')) subs.push([j, c]); else { for (let k = j + 1; k < c; k++) if (T[k].k === 'w' && AGG_FN.has(T[k].u) && isP(T[nx(T, k)], '(') && D[k] === dep + 1) { const c2 = closeP(T, nx(T, k)); if (!isW(T[nx(T, c2)], 'OVER')) agg = true; } for (let k = j + 1; k < c; k++) if (isP(T[k], '(') && isW(T[nx(T, k)], 'SELECT', 'WITH')) { const ck = closeP(T, k); if (!insideAgg(T, D, j, k)) subs.push([k, ck]); k = ck; } } j = c; }
    }
    if (agg) for (const [a, b] of subs) { wrap.set(a, 'MAX('); wrap.set(b, '))'); }
  }
  if (!wrap.size) return sql;
  return T.map((t, i) => wrap.get(i) === 'MAX(' ? 'MAX(' + tv(t) : wrap.get(i) === '))' ? tv(t) + ')' : tv(t)).join('');
}
/* Oracle özyinelemeli WITH öğesinde sütun listesi zorunludur (ORA-32039); yoksa ilk SELECT'in çıktı adlarından eklenir */
function fwdOraRecCols(sql) {
  const T = rt(sql); const D = depthAt(T); const ins = new Map();
  for (let i = 0; i < T.length; i++) {
    if (!(T[i].k === 'w' || T[i].k === 'q')) continue;
    const pvk = pv(T, i); if (!(isW(T[pvk], 'WITH') || (isP(T[pvk], ',') && T.slice(0, i).some(x => isW(x, 'WITH'))))) continue;
    const a = nx(T, i); if (!isW(T[a], 'AS')) continue; const o = nx(T, a); if (!isP(T[o], '(')) continue; const c = closeP(T, o);
    const nm = T[i].u; let rec = false; for (let k = o + 1; k < c; k++) if ((T[k].k === 'w' || T[k].k === 'q') && T[k].u === nm && isW(T[pv(T, k)], 'FROM', 'JOIN')) { rec = true; break; }
    if (!rec) continue;
    const sel = nx(T, o); if (!isW(T[sel], 'SELECT')) continue; const dep = D[sel];
    let from = -1; for (let k = sel + 1; k < c; k++) if (D[k] === dep && isW(T[k], 'FROM', 'UNION')) { from = k; break; }
    if (from < 0) continue;
    const items = []; let cur = []; for (let k = nx(T, sel); k < from; k++) { if (!sigk(T[k])) continue; if (D[k] === dep && isP(T[k], ',')) { items.push(cur); cur = []; } else cur.push(T[k]); } items.push(cur);
    const names = items.map(it => { const L = it[it.length - 1]; if (!L || !(L.k === 'w' || L.k === 'q')) return null; return L.v; });
    if (names.some(n => !n || /^(DISTINCT|ALL)$/i.test(n))) continue;
    ins.set(i, ' (' + names.join(', ') + ')');
  }
  if (!ins.size) return sql;
  return T.map((t, i) => tv(t) + (ins.get(i) || '')).join('');
}
function insideAgg(T, D, from, k) { for (let j = from; j < k; j++) if (T[j].k === 'w' && AGG_FN.has(T[j].u) && isP(T[nx(T, j)], '(') && closeP(T, nx(T, j)) > k) return true; return false; }
function fwdDdl(sql, d) {
  const T = rt(sql); const D = depthAt(T); let out = '';
  let inCreate = -1;
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (isW(t, 'CREATE')) { const k = nx(T, i); if (isW(T[k], 'TABLE')) { const nm = nx(T, nx(T, k)); if (isP(T[nm], '(')) inCreate = nm; } }
    if (inCreate >= 0 && i === closeP(T, inCreate)) inCreate = -1;
    /* ALTER TABLE t ADD [COLUMN] ad TEXT: Oracle'da TEXT türü yok (ORA-00902); INTEGER ve REAL Oracle'da geçerli, dokunulmaz */
    if (d === 'oracle' && t.k === 'w' && t.u === 'TEXT') { const p = pv(T, i), pp = pv(T, p); if ((T[p] && (T[p].k === 'w' || T[p].k === 'q')) && (isW(T[pp], 'ADD', 'COLUMN') || (isP(T[pp], '(') && isW(T[pv(T, pp)], 'ADD'))) && T.some(x => isW(x, 'ALTER'))) { out += fwdDdlType(t.u, d); continue; } }
    if (inCreate >= 0 && t.k === 'w' && D[i] === D[inCreate] + 1) {
      const p = pv(T, i);
      if ((T[p].k === 'w' || T[p].k === 'q') && /^(TEXT|INTEGER|REAL)$/.test(t.u)) {
        const pp = pv(T, p); if (isP(T[pp], ',') || pp === inCreate) { out += fwdDdlType(t.u, d); continue; }
      }
    }
    out += tv(t);
  }
  let s = out;
  if (d === 'tsql') {
    // CREATE TABLE x AS SELECT → SELECT ... INTO x FROM
    for (let guard = 0; guard < 10; guard++) {
    const m = s.match(/CREATE\s+TABLE\s+([\w"]+)\s+AS\s+/i);
    if (!m) break;
    {
      const rest = s.slice(m.index + m[0].length); const T2 = rt(rest); const D2 = depthAt(T2);
      let selI = -1, fromI = -1; let afterCte = 0;
      if (isW(T2[nx(T2, -1)], 'WITH')) { for (let j = 0; j < T2.length; j++) if (D2[j] === 0 && isW(T2[j], 'SELECT')) { selI = j; break; } } else selI = nx(T2, -1);
      for (let j = selI + 1; j < T2.length; j++) if (D2[j] === 0 && isW(T2[j], 'FROM')) { fromI = j; break; }
      if (fromI > 0) s = s.slice(0, m.index) + txt(T2.slice(0, fromI)).replace(/\s+$/, '') + '\nINTO ' + m[1] + '\n' + txt(T2.slice(fromI)); else break;
      void afterCte;
    }
    }
    s = s.replace(/\bINTEGER\s+PRIMARY\s+KEY\b/gi, 'INT PRIMARY KEY');
    s = s.replace(/\bDEFAULT\s+CURRENT_TIMESTAMP\b/gi, 'DEFAULT GETDATE()');
    s = s.replace(/ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+/gi, 'ALTER TABLE $1 ADD ');
    s = s.replace(/ALTER\s+TABLE\s+(\w+)\s+RENAME\s+COLUMN\s+(\w+)\s+TO\s+(\w+)/gi, "EXEC sp_rename '$1.$2', '$3', 'COLUMN'");
  }
  if (d === 'oracle') s = s.replace(/ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+([^;]+)/gi, 'ALTER TABLE $1 ADD ($2)');
  if (d === 'bq') {
    s = s.replace(/\bPRIMARY\s+KEY(\s*\([^)]*\))?(?!\s*\(|\s+NOT\s+ENFORCED)/gi, (m, c) => 'PRIMARY KEY' + (c || '') + ' NOT ENFORCED');
    s = s.replace(/\bREFERENCES\s+(\w+)\s*\(([^)]*)\)(?!\s+NOT\s+ENFORCED)/gi, 'REFERENCES $1($2) NOT ENFORCED');
    s = s.replace(/\s+AUTOINCREMENT\b/gi, '').replace(/\bDEFAULT\s+CURRENT_TIMESTAMP\b(?!\s*\()/gi, 'DEFAULT CURRENT_TIMESTAMP()');
  }
  return s;
}
function fwdTx(sql, d) {
  let s = sql;
  if (d === 'tsql') s = s.replace(/\bBEGIN(\s+TRANSACTION)?\s*;/gi, 'BEGIN TRANSACTION;').replace(/\bCOMMIT\s*;/gi, 'COMMIT TRANSACTION;').replace(/\bROLLBACK\s*;/gi, 'ROLLBACK TRANSACTION;');
  if (d === 'mysql') s = s.replace(/\bBEGIN(\s+TRANSACTION)?\s*;/gi, 'START TRANSACTION;');
  if (d === 'pg') s = s.replace(/\bBEGIN\s+TRANSACTION\s*;/gi, 'BEGIN;');
  if (d === 'bq') s = s.replace(/\bBEGIN(\s+TRANSACTION)?\s*;/gi, 'BEGIN TRANSACTION;').replace(/\bCOMMIT\s*;/gi, 'COMMIT TRANSACTION;').replace(/\bROLLBACK\s*;/gi, 'ROLLBACK TRANSACTION;');
  if (d === 'oracle') s = s.replace(/\bBEGIN(\s+TRANSACTION)?\s*;\s*/gi, "COMMIT; -- Oracle'da işlem ilk DML ile kendiliğinden başlar; önceki işi onayladık\n");
  return s;
}
function fwdAnchorDates(sql, d) {
  if (d !== 'tsql') return sql;
  const T = rt(sql); let out = '';
  for (let i = 0; i < T.length; i++) { const t = T[i]; if (t.k === 's' && isDateLit(t.v) && isW(T[pv(T, i)], 'SELECT')) { out += `CAST(${t.v} AS DATE)`; continue; } out += tv(t); }
  return out;
}

/* GROUP BY içindeki SELECT takma adları (SQL Server ve Oracle kabul etmez) */
let ALL_COLS = new Set();
function groupAliasScan(T, cb) {
  const D = depthAt(T);
  for (let i = 0; i < T.length; i++) {
    if (!(isW(T[i], 'GROUP') && isW(T[nx(T, i)], 'BY'))) continue;
    const dep = D[i]; let sel = -1;
    for (let j = i - 1; j >= 0; j--) { if (D[j] < dep) break; if (D[j] === dep && isW(T[j], 'SELECT')) { sel = j; break; } }
    if (sel < 0) continue;
    let from = -1; for (let j = sel + 1; j < i; j++) if (D[j] === dep && isW(T[j], 'FROM')) { from = j; break; }
    if (from < 0) continue;
    const aliases = {};
    for (const it of splitTop(T.slice(sel + 1, from), ',')) { const tt = trimT(it); const sg = tt.filter(sigk); if (sg.length >= 3 && isW(sg[sg.length - 2], 'AS') && (sg[sg.length - 1].k === 'w' || sg[sg.length - 1].k === 'q')) { const k = tt.lastIndexOf(sg[sg.length - 2]); aliases[sg[sg.length - 1].v.toLowerCase()] = txt(trimT(tt.slice(0, k))); } }
    let j = nx(T, nx(T, i)); let st = j;
    const items = [];
    for (; j <= T.length; j++) { const t = T[j]; if (j === T.length || D[j] < dep || (D[j] === dep && (isP(t, ',') || isP(t, ';') || isW(t, 'HAVING', 'ORDER', 'LIMIT', 'UNION', 'EXCEPT', 'INTERSECT', 'WINDOW', 'OFFSET', 'FETCH')))) { items.push([st, j]); if (j === T.length || !isP(t, ',')) break; st = j + 1; } }
    for (const [a, b] of items) { const tt = T.slice(a, b).filter(sigk); if (tt.length === 1 && tt[0].k === 'w') { const nm = tt[0].v.toLowerCase(); const ex = aliases[nm]; if (ex !== undefined && ex.toLowerCase() !== nm && !/\.\s*/.test('') ) cb({ idx: T.indexOf(tt[0]), name: tt[0].v, expr: ex }); } }
  }
}
function fwdGroupAlias(sql) {
  let T = rt(sql);
  for (let g = 0; g < 30; g++) { let hit = null; groupAliasScan(T, h => { if (!hit) hit = h; }); if (!hit) break; T = rt(txt(T.slice(0, hit.idx)) + hit.expr + txt(T.slice(hit.idx + 1))); }
  return txt(T);
}


/* Motorun iç yardımcı fonksiyonlarını (dateadd_ vb.) her programın okunur yazımına çevirir */
const NETFMT = f => ({ yyyy: ['%Y', 'YYYY'], MM: ['%m', 'MM'], dd: ['%d', 'DD'], HH: ['%H', 'HH24'], mm: ['%M', 'MI'], ss: ['%S', 'SS'] });
function dotnetTo(f, kind) { // kind: 0 strftime/mysql, 1 oracle/pg
  const map = NETFMT(); return f.replace(/yyyy|MM|dd|HH|mm|ss/g, t => map[t][kind]).replace(/%M/g, kind === 0 ? '%M' : 'MI');
}
function mysqlTo(f, target) { const m = { '%Y': ['yyyy', 'YYYY', '%Y'], '%m': ['MM', 'MM', '%m'], '%d': ['dd', 'DD', '%d'], '%H': ['HH', 'HH24', '%H'], '%i': ['mm', 'MI', '%M'], '%s': ['ss', 'SS', '%S'] }; const k = target === 'tsql' ? 0 : target === 'sqlite' ? 2 : 1; return f.replace(/%[YmdHis]/g, t => m[t][k]); }
const cleanN = n => { const s = String(n).replace(/\s+/g, ''); const m = s.match(/^(-)?\(?(-?\d+)\)?$/); return m ? (m[1] ? -1 : 1) * parseInt(m[2], 10) : null; };
const PARTSQL = { year: ['%Y', 'YEAR'], month: ['%m', 'MONTH'], day: ['%d', 'DAY'], hour: ['%H', 'HOUR'], minute: ['%M', 'MINUTE'], second: ['%S', 'SECOND'] };
function fwdInternal(N, a, d) {
  if (!/_$/.test(N)) return null;
  const P = s => unq(s || "''").toLowerCase();
  switch (N) {
    case 'DATEADD_': { const p = P(a[0]), n = cleanN(a[1]), v = a[2]; const nn = n === null ? a[1] : n;
      if (d === 'tsql') return `DATEADD(${p}, ${nn}, ${v})`;
      if (d === 'mysql') return `DATE_ADD(${v}, INTERVAL ${nn} ${p.toUpperCase()})`;
      if (d === 'pg') return n === null ? `(${v} + (${nn}) * INTERVAL '1 ${p}')` : `CAST(${v} + INTERVAL '${n} ${p}' AS DATE)`;
      if (d === 'oracle') return p === 'month' ? `ADD_MONTHS(${v}, ${nn})` : p === 'year' ? `ADD_MONTHS(${v}, 12 * (${nn}))` : `(${v} + INTERVAL '${nn}' ${p.toUpperCase()})`;
      return n === null ? `date(${v}, (${nn}) || ' ${p}')` : `date(${v}, '${n >= 0 ? '+' : ''}${n} ${p}')`; }
    case 'DATEDIFF_': { const p = P(a[0]), x = a[1], y = a[2];
      if (d === 'tsql') return `DATEDIFF(${p}, ${x}, ${y})`;
      if (d === 'mysql') return p === 'day' ? `DATEDIFF(${y}, ${x})` : `TIMESTAMPDIFF(${p.toUpperCase()}, ${x}, ${y})`;
      if (p === 'day') return d === 'sqlite' ? `(julianday(${y}) - julianday(${x}))` : `(CAST(${y} AS DATE) - CAST(${x} AS DATE))`;
      if (p === 'second') return d === 'sqlite' ? `((julianday(${y}) - julianday(${x})) * 86400)` : d === 'pg' ? `EXTRACT(EPOCH FROM (${y} - ${x}))` : `((${y} - ${x}) * 86400)`;
      if (p === 'month') return d === 'sqlite' ? `((strftime('%Y', ${y}) - strftime('%Y', ${x})) * 12 + strftime('%m', ${y}) - strftime('%m', ${x}))` : d === 'oracle' ? `MONTHS_BETWEEN(${y}, ${x})` : `(EXTRACT(YEAR FROM AGE(${y}, ${x})) * 12 + EXTRACT(MONTH FROM AGE(${y}, ${x})))`;
      if (p === 'year') return d === 'sqlite' ? `(strftime('%Y', ${y}) - strftime('%Y', ${x}))` : `(EXTRACT(YEAR FROM ${y}) - EXTRACT(YEAR FROM ${x}))`;
      return null; }
    case 'DATEPART_': case 'EXTRACT_': { let p = P(a[0]); const v = a[1]; if (p === 'dow') p = 'dow';
      if (d === 'tsql') return ['year', 'month', 'day'].includes(p) ? `${p.toUpperCase()}(${v})` : p === 'dow' ? `(DATEPART(weekday, ${v}) - 1)` : `DATEPART(${p}, ${v})`;
      if (d === 'mysql') return { year: `YEAR(${v})`, month: `MONTH(${v})`, day: `DAY(${v})`, quarter: `QUARTER(${v})`, weekday: `DAYOFWEEK(${v})`, dow: `(DAYOFWEEK(${v}) - 1)`, hour: `HOUR(${v})`, minute: `MINUTE(${v})`, week: `WEEK(${v})`, dayofyear: `DAYOFYEAR(${v})` }[p] || null;
      if (d === 'pg' || d === 'oracle') return p === 'weekday' ? (d === 'pg' ? `(EXTRACT(DOW FROM ${v}) + 1)` : `TO_NUMBER(TO_CHAR(${v}, 'D'))`) : p === 'dow' ? (d === 'pg' ? `EXTRACT(DOW FROM ${v})` : `(TO_NUMBER(TO_CHAR(${v}, 'D')) - 1)`) : p === 'quarter' ? (d === 'pg' ? `EXTRACT(QUARTER FROM ${v})` : `TO_NUMBER(TO_CHAR(${v}, 'Q'))`) : `EXTRACT(${p.toUpperCase()} FROM ${v})`;
      if (PARTSQL[p]) return `strftime('${PARTSQL[p][0]}', ${v})`;
      return p === 'weekday' ? `(strftime('%w', ${v}) + 1)` : p === 'dow' ? `strftime('%w', ${v})` : p === 'quarter' ? `((strftime('%m', ${v}) + 2) / 3)` : null; }
    case 'DATETRUNC_': { const p = P(a[0]), v = a[1];
      return { tsql: p === 'month' ? `DATEFROMPARTS(YEAR(${v}), MONTH(${v}), 1)` : p === 'year' ? `DATEFROMPARTS(YEAR(${v}), 1, 1)` : `DATETRUNC(${p}, ${v})`, pg: `DATE_TRUNC('${p}', ${v})`, mysql: p === 'month' ? `DATE_FORMAT(${v}, '%Y-%m-01')` : p === 'year' ? `DATE_FORMAT(${v}, '%Y-01-01')` : `DATE(${v})`, oracle: `TRUNC(${v}, '${{ month: 'MM', year: 'YYYY', quarter: 'Q', week: 'IW', day: 'DD' }[p] || 'DD'}')`, sqlite: p === 'month' ? `date(${v}, 'start of month')` : p === 'year' ? `date(${v}, 'start of year')` : `date(${v})` }[d]; }
    case 'LEN_': return { tsql: `LEN(${a[0]})`, pg: `LENGTH(${a[0]})`, mysql: `CHAR_LENGTH(${a[0]})`, oracle: `LENGTH(${a[0]})`, sqlite: `length(${a[0]})` }[d];
    case 'LEFT_': return d === 'oracle' || d === 'sqlite' ? `SUBSTR(${a[0]}, 1, ${a[1]})` : `LEFT(${a[0]}, ${a[1]})`;
    case 'RIGHT_': return d === 'oracle' || d === 'sqlite' ? `SUBSTR(${a[0]}, -(${a[1]}))` : `RIGHT(${a[0]}, ${a[1]})`;
    case 'CHARINDEX_': return d === 'tsql' ? `CHARINDEX(${a.join(', ')})` : d === 'pg' ? `STRPOS(${a[1]}, ${a[0]})` : `INSTR(${a[1]}, ${a[0]})`;
    case 'GETDATE_': return { tsql: 'GETDATE()', pg: 'NOW()', mysql: 'NOW()', oracle: 'SYSDATE', sqlite: "datetime('now', 'localtime')" }[d];
    case 'EOMONTH_': return { tsql: `EOMONTH(${a.join(', ')})`, pg: `CAST(DATE_TRUNC('month', ${a[0]}) + INTERVAL '1 month - 1 day' AS DATE)`, mysql: `LAST_DAY(${a[0]})`, oracle: `LAST_DAY(${a[0]})`, sqlite: `date(${a[0]}, 'start of month', '+1 month', '-1 day')` }[d];
    case 'DATEFROMPARTS_': return { tsql: `DATEFROMPARTS(${a.join(', ')})`, pg: `MAKE_DATE(${a.join(', ')})`, mysql: `STR_TO_DATE(CONCAT_WS('-', ${a.join(', ')}), '%Y-%m-%d')`, oracle: `TO_DATE(${a[0]} || '-' || ${a[1]} || '-' || ${a[2]}, 'YYYY-MM-DD')`, sqlite: `printf('%04d-%02d-%02d', ${a.join(', ')})` }[d];
    case 'FORMAT_': { const f = unq(a[1] || "''"); if (d === 'tsql') return `FORMAT(${a.join(', ')})`; if (!/[yMdHms]/.test(f)) return null; if (d === 'pg' || d === 'oracle') return `TO_CHAR(${a[0]}, '${dotnetTo(f, 1)}')`; if (d === 'mysql') return `DATE_FORMAT(${a[0]}, '${dotnetTo(f, 0).replace(/%M/g, '%i')}')`; return `strftime('${dotnetTo(f, 0)}', ${a[0]})`; }
    case 'TO_CHAR_': { const f = unq(a[1] || "''"); if (d === 'pg' || d === 'oracle') return `TO_CHAR(${a.join(', ')})`; const s = f.replace(/YYYY/g, '%Y').replace(/MM/g, '%m').replace(/DD/g, '%d').replace(/HH24/g, '%H').replace(/MI/g, '%M').replace(/SS/g, '%S'); if (d === 'tsql') return `FORMAT(${a[0]}, '${f.replace(/YYYY/g, 'yyyy').replace(/DD/g, 'dd').replace(/HH24/g, 'HH').replace(/MI/g, 'mm').replace(/SS/g, 'ss')}')`; if (d === 'mysql') return `DATE_FORMAT(${a[0]}, '${s.replace(/%M/g, '%i')}')`; return `strftime('${s}', ${a[0]})`; }
    case 'DATE_FORMAT_': { const f = unq(a[1] || "''"); if (d === 'mysql') return `DATE_FORMAT(${a.join(', ')})`; if (d === 'tsql') return `FORMAT(${a[0]}, '${mysqlTo(f, 'tsql')}')`; if (d === 'sqlite') return `strftime('${mysqlTo(f, 'sqlite')}', ${a[0]})`; return `TO_CHAR(${a[0]}, '${mysqlTo(f, 'pg')}')`; }
    case 'TSQL_INT_': return d === 'tsql' ? `${a[1] === '1' ? 'TRY_CAST' : 'CAST'}(${a[0]} AS INT)` : `CAST(${a[0]} AS ${fwdType('INTEGER', d) || 'INTEGER'})`;
    case 'TSQL_NUM_': return d === 'tsql' ? `${a[1] === '1' ? 'TRY_CAST' : 'CAST'}(${a[0]} AS FLOAT)` : `CAST(${a[0]} AS ${fwdType('REAL', d) || 'REAL'})`;
    case 'TSQL_DATE_': return d === 'tsql' ? `${a[1] === '1' ? 'TRY_CAST' : 'CAST'}(${a[0]} AS ${a[2] === '1' ? 'DATETIME2' : 'DATE'})` : d === 'sqlite' ? `${a[2] === '1' ? 'datetime' : 'date'}(${a[0]})` : d === 'mysql' ? `DATE(${a[0]})` : `CAST(${a[0]} AS DATE)`;
    case 'CHOOSE_': return d === 'tsql' ? `CHOOSE(${a.join(', ')})` : `CASE ${a[0]} ${a.slice(1).map((x, i) => `WHEN ${i + 1} THEN ${x}`).join(' ')} END`;
    case 'NVL2_': return d === 'oracle' ? `NVL2(${a.join(', ')})` : `CASE WHEN ${a[0]} IS NOT NULL THEN ${a[1]} ELSE ${a[2]} END`;
    case 'DECODE_': { if (d === 'oracle') return `DECODE(${a.join(', ')})`; let s = `CASE ${a[0]}`; for (let i = 1; i + 1 < a.length; i += 2) s += ` WHEN ${a[i]} THEN ${a[i + 1]}`; if (a.length % 2 === 0) s += ` ELSE ${a[a.length - 1]}`; return s + ' END'; }
    case 'MYSQL_CONCAT_': return d === 'tsql' || d === 'mysql' || d === 'pg' ? `CONCAT(${a.join(', ')})` : `(${a.join(' || ')})`;
    case 'REPLICATE_': return { tsql: `REPLICATE(${a.join(', ')})`, pg: `REPEAT(${a.join(', ')})`, mysql: `REPEAT(${a.join(', ')})`, oracle: `RPAD(${a[0]}, ${a[1]} * LENGTH(${a[0]}), ${a[0]})`, sqlite: null }[d];
    case 'REVERSE_': return d === 'sqlite' ? null : `REVERSE(${a[0]})`;
    case 'CONVERT_STYLE_': { const st = { 104: ['DD.MM.YYYY', '%d.%m.%Y'], 103: ['DD/MM/YYYY', '%d/%m/%Y'], 23: ['YYYY-MM-DD', '%Y-%m-%d'], 112: ['YYYYMMDD', '%Y%m%d'], 120: ['YYYY-MM-DD HH24:MI:SS', '%Y-%m-%d %H:%M:%S'], 101: ['MM/DD/YYYY', '%m/%d/%Y'] }[parseInt(a[1], 10)]; if (d === 'tsql') return `CONVERT(VARCHAR(30), ${a[0]}, ${a[1]})`; if (!st) return null; if (d === 'pg' || d === 'oracle') return `TO_CHAR(${a[0]}, '${st[0]}')`; if (d === 'mysql') return `DATE_FORMAT(${a[0]}, '${st[1].replace('%M', '%i')}')`; return `strftime('${st[1]}', ${a[0]})`; }
    case 'DATENAME_': { const p = P(a[0]); return { tsql: `DATENAME(${p}, ${a[1]})`, pg: `TO_CHAR(${a[1]}, '${p === 'month' ? 'FMMonth' : 'FMDay'}')`, oracle: `TO_CHAR(${a[1]}, '${p === 'month' ? 'FMMonth' : 'FMDay'}')`, mysql: p === 'month' ? `MONTHNAME(${a[1]})` : `DAYNAME(${a[1]})`, sqlite: null }[d]; }
    case 'MONTHS_BETWEEN_': return d === 'oracle' ? `MONTHS_BETWEEN(${a.join(', ')})` : null;
    case 'TRUNC_': return d === 'oracle' || d === 'pg' ? `TRUNC(${a.join(', ')})` : d === 'mysql' ? `TRUNCATE(${a[0]}, ${a[1] || 0})` : null;
    case 'QUOTENAME_': return d === 'tsql' ? `QUOTENAME(${a.join(', ')})` : null;
    case 'ISNUMERIC_': return d === 'tsql' ? `ISNUMERIC(${a[0]})` : null;
  }
  if (/^UDF_/.test(N)) return d === 'tsql' ? `dbo.${N.slice(4).toLowerCase()}(${a.join(', ')})` : null;
  return null;
}
function fwdInternalBq(N, a) {
  const P = s => unq(s || "''").toLowerCase(); const PU = s => P(s).toUpperCase();
  switch (N) {
    case 'DATEADD_': { const n = cleanN(a[1]); return `DATE_ADD(${a[2]}, INTERVAL ${n === null ? a[1] : n} ${PU(a[0])})`; }
    case 'DATEDIFF_': return `DATE_DIFF(${a[2]}, ${a[1]}, ${PU(a[0])})`;
    case 'DATEPART_': case 'EXTRACT_': { const p = P(a[0]); if (p === 'dow') return `(EXTRACT(DAYOFWEEK FROM ${a[1]}) - 1)`; if (p === 'weekday') return `EXTRACT(DAYOFWEEK FROM ${a[1]})`; return `EXTRACT(${p.toUpperCase()} FROM ${a[1]})`; }
    case 'DATETRUNC_': return `DATE_TRUNC(${a[1]}, ${PU(a[0])})`;
    case 'LEN_': return `LENGTH(${a[0]})`;
    case 'LEFT_': return `LEFT(${a[0]}, ${a[1]})`;
    case 'RIGHT_': return `RIGHT(${a[0]}, ${a[1]})`;
    case 'CHARINDEX_': return `STRPOS(${a[1]}, ${a[0]})`;
    case 'GETDATE_': return 'CURRENT_DATETIME()';
    case 'EOMONTH_': return `LAST_DAY(${a[0]})`;
    case 'DATEFROMPARTS_': return `DATE(${a.join(', ')})`;
    case 'FORMAT_': { const f = unq(a[1] || "''"); if (!/[yMdHms]/.test(f)) return null; return `${bqFmtFn(a[0])}('${dotnetTo(f, 0)}', ${a[0]})`; }
    case 'TO_CHAR_': { const f = unq(a[1] || "''").replace(/YYYY/g, '%Y').replace(/MM/g, '%m').replace(/DD/g, '%d').replace(/HH24/g, '%H').replace(/MI/g, '%M').replace(/SS/g, '%S'); return `${bqFmtFn(a[0])}('${f}', ${a[0]})`; }
    case 'DATE_FORMAT_': return `${bqFmtFn(a[0])}('${mysqlTo(unq(a[1] || "''"), 'sqlite')}', ${a[0]})`;
    case 'TSQL_INT_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS INT64)`;
    case 'TSQL_NUM_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS FLOAT64)`;
    case 'TSQL_DATE_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS ${a[2] === '1' ? 'DATETIME' : 'DATE'})`;
    case 'BQ_INT_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS INT64)`;
    case 'BQ_NUM_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS FLOAT64)`;
    case 'BQ_DATE_': return `${a[1] === '1' ? 'SAFE_CAST' : 'CAST'}(${a[0]} AS DATE)`;
    case 'BQFMT_': return `${bqFmtFn(a[1])}(${a[0]}, ${a[1]})`;
    case 'PARSE_DATE_': return `${a[2] === '1' ? 'PARSE_DATETIME' : 'PARSE_DATE'}(${a[0]}, ${a[1]})`;
    case 'REGEXP_EXTRACT_': return `REGEXP_EXTRACT(${a.join(', ')})`;
    case 'APPROX_QUANTILES_': return `APPROX_QUANTILES(${a.join(', ')})`;
    case 'ARR_TO_STR_': return `ARRAY_TO_STRING(${a.join(', ')})`;
    case 'CHOOSE_': return `CASE ${a[0]} ${a.slice(1).map((x, i) => `WHEN ${i + 1} THEN ${x}`).join(' ')} END`;
    case 'NVL2_': return `IF(${a[0]} IS NOT NULL, ${a[1]}, ${a[2]})`;
    case 'DECODE_': { let s = `CASE ${a[0]}`; for (let i = 1; i + 1 < a.length; i += 2) s += ` WHEN ${a[i]} THEN ${a[i + 1]}`; if (a.length % 2 === 0) s += ` ELSE ${a[a.length - 1]}`; return s + ' END'; }
    case 'MYSQL_CONCAT_': return `CONCAT(${a.join(', ')})`;
    case 'REPLICATE_': return `REPEAT(${a.join(', ')})`;
    case 'REVERSE_': return `REVERSE(${a[0]})`;
    case 'INITCAP_': return `INITCAP(${a[0]})`;
    case 'LPAD_': return `LPAD(${a.join(', ')})`;
    case 'RPAD_': return `RPAD(${a.join(', ')})`;
    case 'CONVERT_STYLE_': { const st = { 104: '%d.%m.%Y', 103: '%d/%m/%Y', 23: '%Y-%m-%d', 112: '%Y%m%d', 120: '%Y-%m-%d %H:%M:%S', 101: '%m/%d/%Y' }[parseInt(a[1], 10)]; return st ? `${bqFmtFn(a[0])}('${st}', ${a[0]})` : null; }
    case 'DATENAME_': return `${bqFmtFn(a[1])}('${P(a[0]) === 'month' ? '%B' : '%A'}', ${a[1]})`;
    case 'TRUNC_': return `TRUNC(${a.join(', ')})`;
    case 'SPLIT_PART_': return `SPLIT(${a[0]}, ${a[1]})[SAFE_ORDINAL(${a[2]})]`;
    case 'TRANSLATE_': return `TRANSLATE(${a[0]}, ${a[1]}, ${a[2]})`;
    case 'SEQ_NEXT_': case 'SEQ_CURR_': return null;
  }
  return null;
}
function splitSemisKeep(sql) { const T = rt(sql); const D = depthAt(T); const out = []; let cur = ''; for (let i = 0; i < T.length; i++) { cur += tv(T[i]); if (D[i] === 0 && isP(T[i], ';')) { out.push(cur); cur = ''; } } if (cur) out.push(cur); return out; }
function fwdBqSetOps(sql) {
  const T = rt(sql); let out = '';
  for (let i = 0; i < T.length; i++) { const t = T[i]; out += tv(t); if (isW(t, 'UNION', 'INTERSECT', 'EXCEPT') && !isW(T[nx(T, i)], 'ALL', 'DISTINCT')) out += ' DISTINCT'; }
  return out;
}
function fwdBqCteCols(sql) {
  let T = rt(sql);
  for (let g = 0; g < 20; g++) {
    let hit = -1;
    for (let i = 0; i < T.length; i++) {
      if (!(T[i].k === 'w' || T[i].k === 'q')) continue; const p = T[pv(T, i)]; if (!(isW(p, 'WITH', 'RECURSIVE') || isP(p, ','))) continue;
      const o = nx(T, i); if (!isP(T[o], '(')) continue; const c = closeP(T, o); const as = nx(T, c); if (!isW(T[as], 'AS')) continue; const o2 = nx(T, as); if (!isP(T[o2], '(')) continue;
      if (isP(p, ',')) { let ok = false; for (let j = pv(T, i); j >= 0; j--) { if (isW(T[j], 'WITH')) { ok = true; break; } if (isW(T[j], 'SELECT', 'FROM', 'WHERE')) { const D = depthAt(T); if (D[j] === D[i]) break; } } if (!ok) continue; }
      hit = i; break;
    }
    if (hit < 0) break;
    const o = nx(T, hit), c = closeP(T, o); const cols = argsOf(T, o, c).map(x => txt(x).trim());
    const as = nx(T, c), o2 = nx(T, as), c2 = closeP(T, o2);
    let body = T.slice(o2 + 1, c2); let BD = depthAt(body);
    const fv = body.find(sigk);
    if (isW(fv, 'VALUES')) { const rows = []; let j = body.indexOf(fv) + 1; for (; j < body.length; j++) { if (isP(body[j], '(') && BD[j] === 0) { const cc = closeP(body, j); rows.push(argsOf(body, j, cc).map(x => txt(x).trim())); j = cc; } } const sq = rows.map((r, ri) => 'SELECT ' + r.map((v, ci) => ri === 0 && cols[ci] ? v + ' AS ' + cols[ci] : v).join(', ')).join(' UNION ALL '); T = rt(txt(T.slice(0, o)).replace(/\s+$/, '') + ' AS (' + sq + ')' + txt(T.slice(c2 + 1))); continue; }
    const sel = body.findIndex((t, j) => BD[j] === 0 && isW(t, 'SELECT'));
    if (sel < 0) { T = rt(txt(T.slice(0, o)) + txt(T.slice(c + 1))); continue; }
    let st = nx(body, sel); if (isW(body[st], 'DISTINCT', 'ALL')) st = nx(body, st);
    let fe = body.length; for (let j = st; j < body.length; j++) if (BD[j] === 0 && isW(body[j], 'FROM', 'UNION', 'EXCEPT', 'INTERSECT', 'WHERE', 'GROUP', 'ORDER', 'LIMIT')) { fe = j; break; }
    const items = splitTop(body.slice(st, fe), ',').map(trimT);
    const newItems = items.map((it, k) => { const cn = cols[k]; if (!cn) return txt(it); const sg = it.filter(sigk); if (sg.length >= 3 && isW(sg[sg.length - 2], 'AS')) return txt(it.slice(0, it.indexOf(sg[sg.length - 2]))).trim() + ' AS ' + cn; if (sg.length === 1 && sg[0].v === cn) return cn; return txt(it).trim() + ' AS ' + cn; });
    const newBody = txt(body.slice(0, st)) + newItems.join(', ') + ' ' + txt(body.slice(fe)).replace(/^\s+/, '');
    T = rt(txt(T.slice(0, o)).replace(/\s+$/, '') + ' AS (' + newBody + ')' + txt(T.slice(c2 + 1)));
  }
  return txt(T);
}
function forwardCanon(sql, d) {
  // 1) motorun eklediği CAST(… AS INTEGER) sarmalayıcılarını kaldır  2) hedef programa çevir
  let s = d === 'sqlite' ? sql : renderCalls(rt(sql), (N, a, A) => { if (N !== 'CAST') return null; const c = castParts(A); if (!c || !/^INTEGER$/i.test(c.type)) return null; if (/^(datepart_|extract_|datediff_|mysql_datediff_)\s*\(/i.test(txt(c.xt).trim())) return renderCalls(c.xt, () => null); return null; });
  s = s.replace(/\* 1\.0 \//g, '/');
  if (d === 'sqlite') return renderCalls(rt(s), (N, a) => fwdInternal(N, a, 'sqlite') ?? null);
  let out = forward(s, d);
  if (d === 'tsql' || d === 'mysql') out = out.replace(/\s+NULLS\s+(FIRST|LAST)\b/gi, '');
  return out;
}
function isProcedural(code) { const T = tokenize(code).filter(sigk); return T.some((t, i) => t.k === 'var' || t.k === 'tmp' || isW(t, 'DECLARE', 'PRINT', 'WHILE', 'EXEC', 'EXECUTE', 'GO', 'THROW', 'RAISERROR', 'TRY', 'CATCH') || (isW(t, 'IF') && (i === 0 || isP(T[i - 1], ';'))) || (isW(t, 'CREATE', 'ALTER') && isW(T[i + 1], 'PROC', 'PROCEDURE', 'FUNCTION', 'TRIGGER')) || (isW(t, 'CREATE') && isW(T[i + 1], 'OR') && isW(T[i + 3], 'PROC', 'PROCEDURE', 'FUNCTION', 'TRIGGER'))); }
function convert(code, from, to, mkdb) {
  if (from === to) return { text: code };
  if (from === 'tsql' && isProcedural(code)) return { error: 'Bu kod T-SQL\'e özgü yordamsal yapılar (değişken, IF/WHILE, prosedür, geçici tablo…) içeriyor; diğer programlara otomatik çevrilemez.' };
  let canon;
  if (from === 'sqlite') canon = code;
  else { const db = mkdb(); const r = runDialect(db, code, from); try { db.close(); } catch (e) { /* yok */ } if (r.error) return { error: 'Önce sorgunun ' + DNAME[from] + ' sürümü hatasız çalışmalı: ' + r.error }; canon = r.translated.map(x => x.trim().replace(/;\s*$/, '')).join(';\n') + ';'; }
  if (from === 'pg' || from === 'oracle') canon = canon.replace(/\s+NULLS\s+(FIRST|LAST)\b/gi, '');
  try { return { text: forwardCanon(canon, to) }; } catch (e) { return { error: 'Çeviri yapılamadı: ' + e.message }; }
}

/* Boolean sütunlar: PostgreSQL'de = 1 yerine = TRUE, aritmetik ve toplamada CAST; SQL Server BIT toplanamaz */
/* MySQL'de ROW_NUMBER/RANK/DENSE_RANK/NTILE BIGINT UNSIGNED döndürür: x - ROW_NUMBER() negatif olunca ERROR 1690 verir. Çıkarmada SIGNED'a çevrilir. */
function fwdMysqlUnsigned(sql) {
  if (!/\b(ROW_NUMBER|RANK|DENSE_RANK|NTILE)\s*\(/i.test(sql)) return sql;
  const T = rt(sql);
  for (let i = 0; i < T.length; i++) {
    if (!isW(T[i], 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE') || !isP(T[nx(T, i)], '(') || !isP(T[pv(T, i)], '-')) continue;
    const c1 = closeP(T, nx(T, i)); const ov = nx(T, c1); if (!isW(T[ov], 'OVER') || !isP(T[nx(T, ov)], '(')) continue;
    const c2 = closeP(T, nx(T, ov));
    T[i] = Object.assign({}, T[i], { v: 'CAST(' + T[i].v }); T[c2] = Object.assign({}, T[c2], { v: T[c2].v + ' AS SIGNED)' });
  }
  return T.map(tv).join('');
}
function fwdBool(sql, d) {
  const T = rt(sql); const bool = schemaIdx().bool; const cast = d === 'tsql' ? 'INT' : 'INTEGER';
  for (let i = 0; i < T.length; i++) {
    const t = T[i]; if (t.k !== 'w' || !bool.has(t.u.toLowerCase())) continue;
    const pp = pv(T, i), n1 = nx(T, i); let st = i; if (isP(T[pp], '.')) st = pv(T, pp);
    if (T[n1] && isP(T[n1], '(')) continue;
    const before = pv(T, st); const n2 = nx(T, n1);
    if (d === 'pg' && T[n1] && ['=', '<>', '!='].includes(T[n1].v) && T[n2] && /^[01]$/.test(T[n2].v)) { T[n2] = Object.assign({}, T[n2], { v: T[n2].v === '1' ? 'TRUE' : 'FALSE', k: 'w', u: T[n2].v === '1' ? 'TRUE' : 'FALSE' }); continue; }
    const arith = x => !!x && ['*', '+', '-', '/', '%'].includes(x.v) && (x.k === 'o' || x.k === 'p');
    const inAgg = isP(T[before], '(') && T[pv(T, before)] && isW(T[pv(T, before)], 'SUM', 'AVG', 'MIN', 'MAX') && isP(T[n1], ')');
    const inCast = isP(T[before], '(') && isW(T[pv(T, before)], 'CAST') && isW(T[n1], 'AS') && T[nx(T, n1)] && !/^(BOOL|BOOLEAN|INT|INTEGER|SMALLINT|BIGINT|TEXT|VARCHAR|CHAR)$/i.test(T[nx(T, n1)].v); // PostgreSQL boolean'ı doğrudan sayıya çeviremez
    if (d === 'pg' ? (inAgg || inCast || arith(T[n1]) || arith(T[before])) : (inAgg && !isW(T[pv(T, before)], 'MIN', 'MAX'))) { T[st] = Object.assign({}, T[st], { v: 'CAST(' + T[st].v }); T[i] = Object.assign({}, T[i], { v: T[i].v + ' AS ' + cast + ')' }); }
  }
  return T.map(t => t.v).join('');
}
/* SQLite tarafındaki regexp_replace ve MySQL, Oracle, BigQuery, SQL Server 2025 bütün eşleşmeleri değiştirir; PostgreSQL 'g' bayrağı olmadan yalnız ilkini. Üç bağımsız değişkenli çağrıya 'g' eklenir. */
function fwdRegexAll(s) {
  const re = /\bREGEXP_REPLACE\s*\(/gi; let m; const yer = [];
  while ((m = re.exec(s))) {
    let i = m.index + m[0].length, dep = 0, ar = 1, ins = false;
    for (; i < s.length; i++) { const c = s[i]; if (ins) { if (c === "'") { if (s[i + 1] === "'") i++; else ins = false; } continue; } if (c === "'") { ins = true; continue; } if (c === '(') dep++; else if (c === ')') { if (!dep) break; dep--; } else if (c === ',' && !dep) ar++; }
    if (ar === 3) yer.push(i);
  }
  yer.sort((a, b) => b - a).forEach(i => { s = s.slice(0, i) + ", 'g'" + s.slice(i); });
  return s;
}
function forward(sql, d) {
  if (!sql || d === 'sqlite') return sql;
  FWD_SQL = sql;
  let s = prePassJulian(sql);
  s = fwdAnchorDates(s, d);
  s = renderFwdInner(s, d);
  if (d === 'tsql') s = rewriteChains(s, '||', ops => ops.map(tsqlCatOp).join(' + '));
  if (d === 'mysql') s = rewriteChains(s, '||', ops => 'CONCAT(' + ops.join(', ') + ')');
  if (d === 'oracle' || d === 'bq') s = rewriteChains(s, '%', ops => ops.reduce((a, b) => `MOD(${a}, ${b})`));
  s = fwdLikeYear(s, d);
  s = fwdLimit(s, d);
  if (d === 'tsql' || d === 'oracle') s = s.replace(/\bWITH\s+RECURSIVE\b/gi, 'WITH');
  s = fwdDdl(s, d);
  s = fwdTx(s, d);
  if (d === 'tsql' || d === 'oracle') s = fwdGroupAlias(s);
  if (d === 'oracle') s = fwdOracleMisc(s);
  if (d === 'pg') s = fwdRegexAll(s);
  if (d === 'pg' || d === 'tsql') s = fwdBool(s, d);
  if (d === 'pg') s = s.replace(/\browid\b/gi, 'ctid');
  if (d === 'pg') s = pgDateLits(s);
  if (d === 'tsql') s = s.replace(/(\bALTER\s+TABLE\s+\S+\s+ADD\s+\[?\w+\]?\s+)TEXT\b/gi, '$1NVARCHAR(MAX)');
  if (d === 'tsql') { s = fwdTsqlReserved(s); s = fwdTsqlFmtWin(s); s = fwdTsqlBatches(s); s = s.replace(/\bCEIL\s*\(/gi, 'CEILING('); }
  if (d === 'mysql') s = fwdMysqlUnsigned(s);
  if (d === 'bq') { s = fwdBqSetOps(s); s = fwdBqCteCols(s); s = splitSemisKeep(s).map(st => /^\s*(UPDATE|DELETE)\b/i.test(st.replace(/^(\s|--[^\n]*\n)+/, '')) && !/\bWHERE\b/i.test(st) ? st.replace(/(\s*;?\s*)$/, ' WHERE true$1') : st).join(''); }
  return s;
}
/* SQL Server toplu işlem (batch) kuralları: CREATE VIEW/PROCEDURE/FUNCTION/TRIGGER kendi toplu işleminde olmalı,
   aynı toplu işlemde ALTER TABLE ... ADD ile eklenen sütun derleme anında görünmez. Gösterilen T-SQL'e GO eklenir. */
const TSQL_OBJ = /^\s*(CREATE|ALTER)\s+(OR\s+ALTER\s+)?(VIEW|PROC|PROCEDURE|FUNCTION|TRIGGER)\b/i;
/* FORMAT nvarchar(4000) döndürür; varsayılan RANGE çerçeveli pencerenin ORDER BY'ında 900 bayt sınırını aşar (Msg 8729).
   FORMAT(...) AS ad ile tanımlanıp pencere ORDER BY'ında çerçevesiz kullanılan adları bulur. */
function fmtWinAliases(sql) {
  const T = rt(sql); const al = new Set(); const out = [];
  const D = depthAt(T);
  for (let i = 0; i < T.length; i++) if (isW(T[i], 'AS')) { const n = T[nx(T, i)]; if (!n || !(n.k === 'w' || n.k === 'q')) continue; let k = i - 1, hasF = false; for (; k >= 0; k--) { if (D[k] < D[i]) break; if (D[k] === D[i] && (isP(T[k], ',') || isW(T[k], 'SELECT', 'DISTINCT'))) break; if (isW(T[k], 'FORMAT')) hasF = true; } const st = nx(T, k); if (hasF && !isW(T[st], 'CAST', 'CONVERT')) al.add(n.v.replace(/^\[|\]$/g, '').toLowerCase()); }
  if (!al.size) return out;
  for (let i = 0; i < T.length; i++) if (isW(T[i], 'OVER') && isP(T[nx(T, i)], '(')) {
    const o = nx(T, i), c = closeP(T, o); const body = T.slice(o + 1, c);
    if (body.some(t => isW(t, 'ROWS'))) continue;
    const ob = body.findIndex((t, k) => isW(t, 'ORDER') && isW(body[nx(body, k)], 'BY')); if (ob < 0) continue;
    const pv0 = (() => { let k = i - 1; while (k >= 0 && !sigk(T[k])) k--; return k; })(); let f = pv0; if (isP(T[f], ')')) { let dd = 0; for (; f >= 0; f--) { if (isP(T[f], ')')) dd++; else if (isP(T[f], '(')) { dd--; if (dd === 0) break; } } f--; while (f >= 0 && !sigk(T[f])) f--; }
    if (!isW(T[f], 'SUM', 'AVG', 'COUNT', 'MIN', 'MAX', 'FIRST_VALUE', 'LAST_VALUE', 'STDEV', 'VAR')) continue;
    for (let k = nx(body, nx(body, ob)); k < body.length; k++) { const t = body[k]; if ((t.k === 'w' || t.k === 'q') && al.has(t.v.replace(/^\[|\]$/g, '').toLowerCase())) { let p1 = k - 1; while (p1 >= 0 && !sigk(body[p1])) p1--; let p2 = p1 - 1; while (p2 >= 0 && !sigk(body[p2])) p2--; if (isP(body[p1], '(') && isW(body[p2], 'CAST', 'CONVERT')) continue; out.push({ name: t.v, at: o + 1 + k }); } }
  }
  return out;
}
function fwdTsqlFmtWin(sql) { const hits = fmtWinAliases(sql); if (!hits.length) return sql; const T = rt(sql); const at = new Set(hits.map(h => h.at)); return T.map((t, i) => at.has(i) ? `CAST(${t.v} AS VARCHAR(20))` : tv(t)).join(''); }
function fwdTsqlBatches(sql) {
  if (/^\s*GO\s*$/im.test(sql)) return sql;
  const parts = splitSemisKeep(sql); if (parts.length < 2) return sql;
  const hd = p => p.replace(/^(\s|--[^\n]*\n?)+/, '');
  const sig = parts.map(p => hd(p).trim() !== '');
  let out = ''; let prevObj = false, prevAlter = false;
  parts.forEach((p, i) => {
    const h = hd(p); if (!sig[i]) { out += p; return; }
    const obj = TSQL_OBJ.test(h), alt = /^\s*ALTER\s+TABLE\s+\S+\s+ADD\b/i.test(h);
    if (out.trim() && (obj || prevObj || prevAlter)) out = out.replace(/\s*$/, '') + '\nGO\n';
    out += out.endsWith('\n') ? p.replace(/^\s+/, '') : p;
    prevObj = obj; prevAlter = alt;
  });
  return out;
}
/* T-SQL'de ayrılmış sözcükler (ör. top, key, user) takma ad olamaz: köşeli paranteze alınır */
const TSQL_RES = new Set(['TOP', 'KEY', 'USER', 'PERCENT', 'FILE', 'PLAN', 'RULE', 'PUBLIC', 'OPEN', 'CLOSE', 'FILL', 'PIVOT', 'UNPIVOT', 'RESTORE', 'BACKUP', 'BROWSE', 'BULK', 'CURRENT', 'DATABASE', 'DUMP', 'EXIT', 'FUNCTION', 'IDENTITY', 'INDEX', 'LINENO', 'OFFSETS', 'OVER', 'PRINT', 'PROC', 'READ', 'SCHEMA', 'SESSION_USER', 'STATISTICS', 'SYSTEM_USER', 'TEXTSIZE', 'TRAN', 'TRIGGER', 'TRUNCATE', 'VIEW', 'WRITETEXT']);
function fwdTsqlReserved(sql) {
  const T = rt(sql); const bad = new Set();
  for (let i = 0; i < T.length; i++) if (isW(T[i], 'AS')) { const n = T[nx(T, i)]; if (n && n.k === 'w' && TSQL_RES.has(n.u)) bad.add(n.u); }
  if (!bad.size) return sql;
  return T.map((t, i) => { if (t.k === 'w' && bad.has(t.u)) { const n = T[nx(T, i)]; if (t.u === 'TOP' && (isP(n, '(') || (n && n.k === 'n'))) return tv(t); return '[' + t.v + ']'; } return tv(t); }).join('');
}
function pgDateLits(sql) { // INTERVAL ile toplanan sabitlere DATE ekle
  const T = rt(sql); let out = '';
  const rec = /\bWITH\s+RECURSIVE\b/i.test(sql);
  for (let i = 0; i < T.length; i++) { const t = T[i]; if (t.k === 's' && isDateLit(t.v)) { const n = nx(T, i), n2 = nx(T, n), pb = T[pv(T, i)]; if (isP(T[n], '+') && isW(T[n2], 'INTERVAL') && !isW(pb, 'DATE')) { out += 'DATE ' + t.v; continue; } /* özyinelemeli CTE'nin başlangıç satırındaki tarih sabiti metin olarak kalmasın */ if (rec && isW(pb, 'SELECT')) { out += 'DATE ' + t.v; continue; } } out += tv(t); }
  return out;
}

/* ------------------------------------------------------------------ Hata mesajları ve denetim (lint) */
class DErr extends Error { constructor(msg, hint, code) { super(msg); this.hint = hint || ''; this.code = code || ''; } }
const VENDOR = {
  tsql: { syntax: w => `Msg 102, Level 15, State 1: Incorrect syntax near '${w}'.`, fn: w => `Msg 195, Level 15, State 10: '${w}' is not a recognized built-in function name.`, table: w => `Msg 208, Level 16, State 1: Invalid object name '${w}'.`, col: w => `Msg 207, Level 16, State 1: Invalid column name '${w}'.` },
  pg: { syntax: w => `ERROR: syntax error at or near "${w}"`, fn: w => `ERROR: function ${w.toLowerCase()}(...) does not exist`, table: w => `ERROR: relation "${w}" does not exist`, col: w => `ERROR: column "${w}" does not exist` },
  mysql: { syntax: w => `ERROR 1064 (42000): You have an error in your SQL syntax; check the manual ... near '${w}'`, fn: w => `ERROR 1305 (42000): FUNCTION anadolu.${w} does not exist`, table: w => `ERROR 1146 (42S02): Table 'anadolu.${w}' doesn't exist`, col: w => `ERROR 1054 (42S22): Unknown column '${w}' in 'field list'` },
  oracle: { syntax: () => `ORA-00933: SQL command not properly ended`, fn: w => `ORA-00904: "${w.toUpperCase()}": invalid identifier`, table: () => `ORA-00942: table or view does not exist`, col: w => `ORA-00904: "${w.toUpperCase()}": invalid identifier` },
  bq: { syntax: w => `Syntax error: Unexpected keyword ${String(w).toUpperCase()} at [1:1]`, fn: w => `Function not found: ${w}`, table: w => `Not found: Table proje:anadolu.${w} was not found in location US`, col: w => `Unrecognized name: ${w}` },
  sqlite: { syntax: w => `near "${w}": syntax error`, fn: w => `no such function: ${w}`, table: w => `no such table: ${w}`, col: w => `no such column: ${w}` }
};
function sigList(T) { return T.filter(sigk); }
function isCursorFetchSig(T, i) { const n1 = T[i + 1], n2 = T[i + 2]; if (isW(n1, 'NEXT', 'PRIOR', 'FIRST', 'LAST')) return isW(n2, 'FROM'); if (isW(n1, 'ABSOLUTE', 'RELATIVE')) return true; return !!n1 && (n1.k === 'w' || n1.k === 'q' || n1.k === 'var') && !isW(n1, 'NEXT', 'FIRST'); }
function tsqlBatchLint(sql) {
  const batches = sql.split(/^\s*GO\s*;?\s*$/im);
  const hd = p => p.replace(/^(\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, '');
  const hint = 'SQL Server bu nesneyi kendi toplu işleminde (batch) ister: önceki ve sonraki komutlarla arasına ayrı bir satırda GO yaz.';
  for (const b of batches) {
    const parts = splitSemisKeep(b).filter(p => hd(p).trim() && hd(p).trim() !== ';');
    const added = [];
    parts.forEach((p, i) => {
      const h = hd(p); const m = h.match(TSQL_OBJ);
      if (m) {
        const what = (m[1] + ' ' + m[3]).toUpperCase().replace('PROC ', 'PROCEDURE ').replace(/PROC$/, 'PROCEDURE');
        if (i > 0) throw new DErr(`Msg 111, Level 15, State 1: '${what}' must be the first statement in a query batch.`, hint);
        if (/VIEW$/.test(what) && parts[i + 1]) { const w = (hd(parts[i + 1]).match(/^\w+/) || [''])[0]; throw new DErr(`Msg 156, Level 15, State 1: Incorrect syntax near the keyword '${w.toUpperCase()}'.`, hint); }
      }
      const am = h.match(/^\s*ALTER\s+TABLE\s+\S+\s+ADD\s+([\s\S]*)$/i);
      if (am && !/^\s*(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|INDEX)\b/i.test(am[1])) { const T = rt(am[1]); const D = depthAt(T); let expect = true; for (let k = 0; k < T.length; k++) { if (!sigk(T[k])) continue; if (expect && (T[k].k === 'w' || T[k].k === 'q')) { added.push(T[k].v.replace(/^\[|\]$/g, '').toLowerCase()); expect = false; } else if (D[k] === 0 && isP(T[k], ',')) expect = true; } }
      else if (added.length) { const T = rt(p); for (const t of T) if ((t.k === 'w' || t.k === 'q') && added.includes(t.v.replace(/^\[|\]$/g, '').toLowerCase())) throw new DErr(`Msg 207, Level 16, State 1: Invalid column name '${t.v.replace(/^\[|\]$/g, '')}'.`, 'Aynı toplu işlemde ALTER TABLE ... ADD ile eklenen sütun derleme anında henüz yoktur. ALTER TABLE komutundan sonra ayrı bir satırda GO yaz.'); }
    });
  }
  return null;
}
/* Motorun sessizce kabul ettiği, sunucunun reddettiği yapılar */
function yapiDenetle(T, d) {
  if (d === 'pg' || d === 'oracle' || d === 'tsql' || d === 'bq') { // JOIN … ON unutulmuş: SQLite çapraz birleştirir
    const yig = [0], SON = ['WHERE', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'FETCH', 'OFFSET', 'UNION', 'EXCEPT', 'INTERSECT', 'MINUS', 'SELECT', 'WINDOW', 'QUALIFY', 'RETURNING', 'CONNECT', 'START', 'WHEN'];
    const hata = t => new DErr(!t ? { pg: 'ERROR: syntax error at end of input', oracle: 'ORA-00905: missing keyword', tsql: "Msg 102, Level 15, State 1: Incorrect syntax near 'JOIN'.", bq: 'Syntax error: Expected keyword ON or keyword USING but got end of statement' }[d] : { pg: `ERROR: syntax error at or near "${t.v}"`, oracle: 'ORA-00905: missing keyword', tsql: `Msg 156, Level 15, State 1: Incorrect syntax near the keyword '${t.v}'.`, bq: `Syntax error: Expected keyword ON or keyword USING but got "${t.v}"` }[d], 'JOIN yazdın ama eşleştirme koşulu yok. JOIN tablo ON a.sütun = b.sütun yaz; bütün satırları birbiriyle eşlemek istiyorsan CROSS JOIN kullan.');
    for (let i = 0; i < T.length; i++) { const t = T[i], e = yig.length - 1; if (isP(t, '(')) { yig.push(isW(T[i - 1], 'OPTION') ? -99 : 0); continue; } if (isP(t, ')')) { if (yig[e] > 0) return hata(t); if (e) yig.pop(); continue; } if (isP(t, ';')) { if (yig[e] > 0) return hata(t); yig.length = 1; yig[0] = 0; continue; }
      if (t.k !== 'w' || isP(T[i - 1], '.')) continue; if (t.u === 'JOIN') { let j = i - 1; while (isW(T[j], 'INNER', 'OUTER', 'LEFT', 'RIGHT', 'FULL', 'HASH', 'LOOP', 'MERGE', 'REMOTE')) j--; if (!isW(T[j], 'CROSS', 'NATURAL')) yig[e]++; } else if ((t.u === 'ON' || t.u === 'USING') && yig[e] > 0) yig[e]--; else if (yig[e] > 0 && SON.includes(t.u) && !isP(T[i + 1], '.') && !isW(T[i - 1], 'AS')) return hata(t); }
    if (yig[0] > 0) return hata(null);
  }
  if (d === 'tsql' || d === 'mysql') for (let i = 1; i < T.length; i++) if (isP(T[i], '(') && isW(T[i - 1], 'FROM', 'JOIN') && !(isW(T[i - 2], 'DISTINCT') && isW(T[i - 3], 'IS', 'NOT')) && isW(T[i + 1], 'SELECT', 'WITH')) { // FROM (SELECT …) takma ad ister
    let s = 0, c = i; for (; c < T.length; c++) { if (isP(T[c], '(')) s++; else if (isP(T[c], ')') && !--s) break; } const y = T[c + 1]; if (c >= T.length) continue; let q = i - 1, der = 0; for (; q >= 0; q--) { if (isP(T[q], ')')) der++; else if (isP(T[q], '(') && !der--) break; } if (q >= 0 && !isW(T[q + 1], 'SELECT', 'WITH', '(') && !isP(T[q + 1], '(')) continue; /* EXTRACT(MONTH FROM (…)), TRIM(x FROM (…)): burada FROM tablo getirmez */
    if (!y || isP(y, ')') || isP(y, ';') || isP(y, ',') || isW(y, 'WHERE', 'GROUP', 'ORDER', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'ON', 'HAVING', 'LIMIT')) return new DErr(d === 'mysql' ? 'ERROR 1248 (42000): Every derived table must have its own alias' : `Msg 102, Level 15, State 1: Incorrect syntax near '${y ? y.v : ')'}'.`, 'FROM içindeki alt sorguya ad ver: FROM (SELECT …) AS t');
  }
  if (d !== 'sqlite') for (let i = 0; i < T.length; i++) { const t = T[i];
    if (isP(t, '==')) return new DErr({ pg: 'ERROR: operator does not exist: character varying == unknown', oracle: 'ORA-00936: missing expression', tsql: "Msg 102, Level 15, State 1: Incorrect syntax near '='.", mysql: "ERROR 1064 (42000): You have an error in your SQL syntax; check the manual ... near '= '", bq: 'Syntax error: Unexpected "="' }[d], "SQL'de eşitlik tek = ile yazılır.");
    if (isW(t, 'HAVING') && (d === 'pg' || d === 'oracle' || d === 'tsql') && T[i + 1] && T[i + 1].k === 'w' && !isP(T[i + 2], '(') && T[i + 2] && (/^(=|<|>|<=|>=|<>|!=)$/.test(T[i + 2].v) || isW(T[i + 2], 'IN', 'LIKE', 'BETWEEN', 'IS')) && !isW(T[i + 1], 'NOT', 'CASE', 'TRUE', 'FALSE', 'NULL')) { let k = i - 1, s = 0, gr = false; for (; k >= 0; k--) { if (isP(T[k], ')')) s++; else if (isP(T[k], '(')) { if (!s) break; s--; } else if (!s && isW(T[k], 'GROUP')) { gr = true; break; } else if (!s && isW(T[k], 'SELECT')) break; } if (!gr) { const n = T[i + 1].v; return new DErr(d === 'pg' ? `ERROR: column "${n}" must appear in the GROUP BY clause or be used in an aggregate function` : d === 'oracle' ? 'ORA-00979: not a GROUP BY expression' : `Msg 8121, Level 16, State 1: Column '${n}' is invalid in the HAVING clause because it is not contained in either an aggregate function or the GROUP BY clause.`, 'HAVING grupları süzer. Satırları süzmek için WHERE kullan; HAVING içinde yalnız GROUP BY sütunu ya da COUNT, SUM gibi toplam olur.'); } }
    if (d === 'tsql' && t.k === 'w' && isP(T[i + 1], '(') && !isP(T[i - 1], '.')) { if (/^(DATEADD|DATEDIFF|DATEDIFF_BIG|DATEPART|DATENAME|DATETRUNC)$/.test(t.u) && T[i + 2] && T[i + 2].k === 'w' && isP(T[i + 3], ',') && !/^(YEAR|YY|YYYY|QUARTER|QQ|Q|MONTH|MM|M|DAYOFYEAR|DY|Y|DAY|DD|D|WEEK|WK|WW|WEEKDAY|DW|W|HOUR|HH|MINUTE|MI|N|SECOND|SS|S|MILLISECOND|MS|MICROSECOND|MCS|NANOSECOND|NS|ISO_WEEK|ISOWK|ISOWW|TZOFFSET|TZ)$/.test(T[i + 2].u)) return new DErr(`Msg 155, Level 15, State 1: '${T[i + 2].v}' is not a recognized ${t.u.toLowerCase()} option.`, 'Tarih birimi İngilizce yazılır: year, quarter, month, week, day, hour, minute, second.');
      if (t.u === 'ROUND') { let s = 0, v = 0, k = i + 1; for (; k < T.length; k++) { if (isP(T[k], '(')) s++; else if (isP(T[k], ')') && !--s) break; else if (s === 1 && isP(T[k], ',')) v++; } if (!v && k < T.length) return new DErr('Msg 189, Level 15, State 1: The round function requires 2 to 3 arguments.', "SQL Server'da basamak sayısı zorunludur: ROUND(fiyat, 0)."); } }
    if (d === 'oracle' && isW(t, 'SUBSTRING') && isP(T[i + 1], '(') && !isP(T[i - 1], '.')) return new DErr('ORA-00904: "SUBSTRING": invalid identifier', "Oracle'da işlevin adı SUBSTR: SUBSTR(ad, 1, 2)."); }
  if (d === 'oracle') for (let i = 0; i + 1 < T.length; i++) if (isW(T[i], 'DATE') && T[i + 1].k === 's') { const v = T[i + 1].v.slice(1, -1).trim(), m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), ip = 'DATE sabiti takvimde var olan bir günü YYYY-AA-GG biçiminde ister.'; if (!m) return new DErr('ORA-01861: literal does not match format string', ip); if (+m[2] < 1 || +m[2] > 12) return new DErr('ORA-01843: not a valid month', ip); if (+m[3] < 1 || +m[3] > 31) return new DErr('ORA-01847: day of month must be between 1 and last day of month', ip); if (pgGecersizTarih(T[i + 1].v)) return new DErr('ORA-01839: date not valid for month specified', ip); }
  return null;
}
function lint(sql, d) {
  if (d === 'sqlite') return null;
  if (d === 'tsql') { const bl = tsqlBatchLint(sql); if (bl) return bl; const fw = fmtWinAliases(sql); if (fw.length) return new DErr('Msg 8729, Level 16, State 1: ORDER BY list of RANGE window frame has total size of 8000 bytes. Largest size supported is 900 bytes.', `FORMAT nvarchar(4000) döndürür ve varsayılan (RANGE) pencere çerçevesinin sıralamasında kullanılamaz. Pencerede ORDER BY CAST(${fw[0].name} AS VARCHAR(20)) yaz ya da ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW çerçevesi ekle.`); }
  const T = sigList(tokenize(sql)); const V = VENDOR[d]; { const y = yapiDenetle(T, d); if (y) return y; }
  const call = (i, ...names) => T[i] && T[i].k === 'w' && names.includes(T[i].u) && isP(T[i + 1], '(') && !isP(T[i - 1], '.');
  const err = (w, hint, kind) => new DErr((kind === 'fn' ? V.fn : V.syntax)(w), hint);
  for (let i = 0; i < T.length; i++) {
    const t = T[i], u = t.u;
    const common = {
      STRFTIME: 'strftime SQLite\'a özgüdür.', JULIANDAY: 'julianday SQLite\'a özgüdür.',
      GROUP_CONCAT: null, NVL: null, ISNULL: null, IFNULL: null, LEN: null, DATEADD: null, DATEDIFF: null, DATEPART: null, GETDATE: null, CHARINDEX: null, INSTR: null, IIF: null, DATE_FORMAT: null, DATE_TRUNC: null, TO_CHAR: null, DECODE: null, STRING_AGG: null, LISTAGG: null
    };
    void common;
    if (d === 'tsql') {
      if (isW(t, 'LIMIT')) return err('LIMIT', 'SQL Server\'da LIMIT yoktur. İlk N satır için SELECT TOP (N) ... veya ORDER BY ... OFFSET 0 ROWS FETCH NEXT N ROWS ONLY kullan.');
      if (isP(t, '||')) return err('||', 'SQL Server\'da metin birleştirme + veya CONCAT() ile yapılır.');
      if (call(i, 'IFNULL')) return err('IFNULL', 'SQL Server\'da ISNULL(x, y) veya COALESCE(x, y) kullan.', 'fn');
      if (call(i, 'LENGTH')) return err('LENGTH', 'SQL Server\'da LEN() kullanılır.', 'fn');
      if (call(i, 'SUBSTR')) return err('SUBSTR', 'SQL Server\'da SUBSTRING(metin, başlangıç, uzunluk) kullanılır.', 'fn');
      if (call(i, 'INSTR')) return err('INSTR', 'SQL Server\'da CHARINDEX(aranan, metin) kullanılır.', 'fn');
      if (call(i, 'STRFTIME', 'JULIANDAY', 'DATE_FORMAT', 'DATE_TRUNC', 'TO_CHAR', 'NVL', 'NVL2', 'DECODE', 'NOW', 'CURDATE', 'GROUP_CONCAT', 'LISTAGG', 'EXTRACT', 'TO_DATE', 'ADD_MONTHS', 'DATE_ADD', 'DATE_SUB', 'RANDOM', 'RAND_') ) return err(t.v, { STRFTIME: 'Tarih biçimlemek için FORMAT(tarih, \'yyyy-MM\') veya YEAR(), MONTH(), DATEPART() kullan.', JULIANDAY: 'Gün farkı için DATEDIFF(day, başlangıç, bitiş) kullan.', NVL: 'SQL Server\'da ISNULL veya COALESCE kullan.', GROUP_CONCAT: 'SQL Server\'da STRING_AGG(sütun, \',\') kullan.', EXTRACT: 'SQL Server\'da YEAR(d), MONTH(d) veya DATEPART(year, d) kullan.', NOW: 'SQL Server\'da GETDATE() kullan.', DATE_ADD: 'SQL Server\'da DATEADD(day, n, tarih) kullan.', RANDOM: 'Rastgele sıralama için ORDER BY NEWID() kullan.' }[u] || 'Bu fonksiyon SQL Server\'da yoktur.', 'fn');
      if (call(i, 'DATE')) return err('DATE', 'SQL Server\'da CAST(x AS DATE) veya DATEADD/DATEFROMPARTS kullan.', 'fn');
      if (isW(t, 'ILIKE')) return err('ILIKE', 'SQL Server\'da ILIKE yoktur; LIKE varsayılan harmanlamada büyük/küçük harf duyarsızdır.');
      if (isP(t, '::')) return err('::', 'SQL Server\'da tip dönüşümü CAST(x AS tip) veya CONVERT(tip, x) ile yapılır.');
      if (t.k === 'q' && t.v[0] === '`') return err(t.v, 'SQL Server\'da tanımlayıcılar [köşeli parantez] veya "çift tırnak" ile yazılır.');
      if (isW(t, 'RECURSIVE')) return err('RECURSIVE', 'SQL Server\'da özyinelemeli CTE için sadece WITH yazılır.');
      if (call(i, 'CEIL')) return err('CEIL', 'SQL Server\'da yukarı yuvarlama CEILING() ile yapılır.', 'fn');
      if (call(i, 'STRING_AGG')) { const c = closeP(T, i + 1); for (let k = i + 2; k < c; k++) if (isW(T[k], 'ORDER') && depthAt(T.slice(i + 1, k + 1))[k - i - 1] === 1) return new DErr("Msg 156, Level 15, State 1: Incorrect syntax near the keyword 'ORDER'.", 'SQL Server\'da STRING_AGG sıralaması parantezin dışında yazılır: STRING_AGG(ad, \', \') WITHIN GROUP (ORDER BY ad).'); }
      if (call(i, 'SUM', 'AVG', 'COUNT', 'MIN', 'MAX', 'STDEV', 'VAR') && !isW(T[i - 1], 'OVER')) { const c = closeP(T, i + 1); if (T.slice(i + 2, c).some(x => isW(x, 'SELECT'))) return new DErr('Msg 130, Level 15, State 1: Cannot perform an aggregate function on an expression containing an aggregate or a subquery.', 'SQL Server toplama fonksiyonunun içinde alt sorgu kabul etmez. Alt sorguyu önce bir CTE ya da türetilmiş tabloda sütun olarak hesapla, sonra topla.'); }
      if (isP(t, '(') && isW(T[i + 1], 'SELECT', 'WITH')) { const c = closeP(T, i); let dd = 0, ord = false, topOk = false; for (let k = i + 1; k < c; k++) { if (isP(T[k], '(')) dd++; else if (isP(T[k], ')')) dd--; else if (dd === 0) { if (isW(T[k], 'TOP', 'OFFSET') || (isW(T[k], 'FOR') && isW(T[k + 1], 'XML', 'JSON'))) topOk = true; if (isW(T[k], 'ORDER') && isW(T[k + 1], 'BY')) ord = true; } } if (ord && !topOk) return new DErr('Msg 1033, Level 15, State 1: The ORDER BY clause is invalid in views, inline functions, derived tables, subqueries, and common table expressions, unless TOP, OFFSET or FOR XML is also specified.', 'SQL Server alt sorgu ve CTE içinde ORDER BY kabul etmez (TOP ya da OFFSET yoksa). Sıralamayı en dıştaki SELECT\'e taşı.'); }
      if (isW(t, 'RETURNING')) return err('RETURNING', 'SQL Server\'da değişen satırlar OUTPUT inserted.* / deleted.* ile döndürülür.');
      if (isW(t, 'CONFLICT')) return err('ON CONFLICT', 'SQL Server\'da upsert için MERGE kullanılır.');
      if (isW(t, 'NULLS') && isW(T[i + 1], 'FIRST', 'LAST')) return err('NULLS', 'SQL Server NULLS FIRST/LAST desteklemez; ORDER BY CASE WHEN x IS NULL THEN 1 ELSE 0 END, x kullan.');
      if (isW(t, 'FETCH') && !T.slice(0, i).some(x => isW(x, 'OFFSET')) && !isCursorFetchSig(T, i)) return err('FETCH', 'SQL Server\'da FETCH, önce OFFSET n ROWS ile kullanılmalıdır.');
      if (isW(t, 'TRUE', 'FALSE') && !isP(T[i - 1], '.')) return err(t.v, 'SQL Server\'da boolean sabit yoktur; 1 / 0 kullan.', 'col');
      if (isW(t, 'MINUS')) return err('MINUS', 'SQL Server\'da EXCEPT kullanılır.');
      if (isW(t, 'DUAL')) return err('dual', 'SQL Server\'da FROM olmadan SELECT yazılabilir.', 'table');
      if (isW(t, 'CREATE') && isW(T[i + 1], 'TABLE')) { let j = i + 3; if (isW(T[j], 'AS')) return err('AS', 'SQL Server\'da sorgudan tablo oluşturmak için SELECT ... INTO yeni_tablo FROM ... kullanılır.'); }
      if (isW(t, 'INTERVAL')) return err('INTERVAL', 'SQL Server\'da DATEADD(day, n, tarih) kullan.');
      if (call(i, 'LEVENSHTEIN', 'REGEXP')) return err(t.v, u === 'LEVENSHTEIN' ? 'SQL Server\'da LEVENSHTEIN adlı fonksiyon yoktur; karşılığı EDIT_DISTANCE(a, b) (SQL Server 2025 CU11 ve sonrası, Azure SQL Database, Azure SQL Managed Instance, Fabric SQL). Eski sürümlerde SOUNDEX / DIFFERENCE kullanılabilir.' : 'SQL Server\'da REGEXP adlı fonksiyon yoktur; SQL Server 2025 ile gelen REGEXP_LIKE(metin, desen) fonksiyonunu kullan.', 'fn');
      if (isW(t, 'REGEXP', 'RLIKE')) return err(t.v, 'SQL Server\'da REGEXP operatörü yoktur; SQL Server 2025 ile gelen REGEXP_LIKE(metin, desen) fonksiyonunu kullan.');
      if (isP(t, '~') && isP(T[i - 1], '!') === false && T[i - 1] && T[i - 1].k !== 'o') return err('~', 'SQL Server\'da ~ bit düzeyinde DEĞİL işlemidir; desen eşlemek için REGEXP_LIKE kullan.');
    }
    if (d === 'pg') {
      if (call(i, 'STRING_SPLIT', 'SOUNDEX', 'DIFFERENCE', 'LEVENSHTEIN') && false) return null;
      if (call(i, 'STRING_SPLIT')) return err(t.v, 'PostgreSQL\'de string_to_table(metin, \',\') veya unnest(string_to_array(...)) kullanılır.', 'fn');
      if (isW(t, 'TOP') && isW(T[i - 1], 'SELECT', 'DISTINCT')) return err('TOP', 'PostgreSQL\'de TOP yoktur; sorgu sonuna LIMIT n ekle.');
      if (call(i, 'ISNULL', 'IFNULL', 'NVL')) return err(t.v, 'PostgreSQL\'de COALESCE(x, y) kullan.', 'fn');
      if (call(i, 'LEN')) return err('LEN', 'PostgreSQL\'de LENGTH() kullanılır.', 'fn');
      if (call(i, 'DATEADD', 'DATEDIFF', 'DATEPART', 'GETDATE', 'STRFTIME', 'JULIANDAY', 'CHARINDEX', 'INSTR', 'IIF', 'GROUP_CONCAT', 'DATE_FORMAT', 'YEAR', 'MONTH', 'DAY', 'DECODE', 'NVL2', 'CURDATE', 'DATE_ADD', 'LISTAGG', 'DATEFROMPARTS', 'EOMONTH', 'ADD_MONTHS') || (call(i, 'FORMAT') && !/^'/.test(String((T[nx(T, nx(T, i))] || {}).v)))) return err(t.v, { DATEADD: 'PostgreSQL\'de tarih + INTERVAL \'7 day\' kullan.', DATEDIFF: 'İki tarihin farkı doğrudan çıkarma ile bulunur: bitis - baslangic.', YEAR: 'PostgreSQL\'de EXTRACT(YEAR FROM tarih) kullan.', MONTH: 'PostgreSQL\'de EXTRACT(MONTH FROM tarih) kullan.', STRFTIME: 'PostgreSQL\'de TO_CHAR(tarih, \'YYYY-MM\') kullan.', GETDATE: 'PostgreSQL\'de NOW() veya CURRENT_DATE kullan.', GROUP_CONCAT: 'PostgreSQL\'de STRING_AGG(x, \',\') kullan.', INSTR: 'PostgreSQL\'de STRPOS(metin, aranan) kullan.', CHARINDEX: 'PostgreSQL\'de STRPOS(metin, aranan) kullan.', IIF: 'PostgreSQL\'de CASE WHEN kullan.' }[u] || 'Bu fonksiyon PostgreSQL\'de yoktur.', 'fn');
      if (t.k === 'q' && (t.v[0] === '[' || t.v[0] === '`')) return err(t.v, 'PostgreSQL\'de tanımlayıcılar "çift tırnak" ile yazılır.');
      if (t.k === 'var' || t.k === 'tmp') return err(t.v, 'Değişkenler ve # geçici tablolar SQL Server sözdizimidir.');
      if (isW(t, 'MINUS')) return err('MINUS', 'PostgreSQL\'de EXCEPT kullanılır.');
      if (call(i, 'DATE') && T.slice(i).findIndex(x => isP(x, ',')) > 0 && T.slice(i + 1, i + 6).some(x => isP(x, ','))) return err('date', 'date() iki argümanla SQLite\'a özgüdür; tarih + INTERVAL \'1 day\' kullan.', 'fn');
    }
    if (d === 'mysql') {
      if (isW(t, 'TOP') && isW(T[i - 1], 'SELECT', 'DISTINCT')) return err('TOP', 'MySQL\'de TOP yoktur; sorgu sonuna LIMIT n ekle.');
      if (isW(t, 'VARCHAR', 'NVARCHAR', 'TEXT', 'INTEGER', 'INT', 'BIGINT') && isW(T[pv(T, i)], 'AS') && (() => { let k = pv(T, pv(T, i)), dd = 0; for (; k >= 0; k--) { if (isP(T[k], ')')) dd++; else if (isP(T[k], '(')) { if (dd === 0) return isW(T[pv(T, k)], 'CAST'); dd--; } } return false; })()) return err(t.v, 'MySQL\'de CAST hedefi CHAR(n), SIGNED, UNSIGNED, DECIMAL(p,s), DOUBLE, DATE ya da DATETIME olabilir: CAST(x AS ' + ({ VARCHAR: 'CHAR(n)', NVARCHAR: 'CHAR(n)', TEXT: 'CHAR' }[t.u] || 'SIGNED') + ').');
      if (isP(t, '||')) return err('||', 'MySQL\'de || mantıksal VEYA (OR) anlamına gelir. Metin birleştirmek için CONCAT(a, b) kullan.');
      if (call(i, 'NVL', 'LEN', 'DATEADD', 'DATEPART', 'GETDATE', 'STRFTIME', 'JULIANDAY', 'CHARINDEX', 'IIF', 'TO_CHAR', 'DATE_TRUNC', 'STRING_AGG', 'DECODE', 'LISTAGG', 'DATEFROMPARTS', 'EOMONTH', 'ADD_MONTHS')) return err(t.v, { NVL: 'MySQL\'de IFNULL veya COALESCE kullan.', LEN: 'MySQL\'de CHAR_LENGTH() kullan.', DATEADD: 'MySQL\'de DATE_ADD(tarih, INTERVAL 7 DAY) kullan.', GETDATE: 'MySQL\'de NOW() veya CURDATE() kullan.', STRFTIME: 'MySQL\'de DATE_FORMAT(tarih, \'%Y-%m\') kullan.', JULIANDAY: 'MySQL\'de DATEDIFF(bitis, baslangic) kullan.', IIF: 'MySQL\'de IF(koşul, a, b) kullan.', STRING_AGG: 'MySQL\'de GROUP_CONCAT(x SEPARATOR \',\') kullan.', TO_CHAR: 'MySQL\'de DATE_FORMAT kullan.', CHARINDEX: 'MySQL\'de INSTR(metin, aranan) kullan.' }[u] || 'Bu fonksiyon MySQL\'de yoktur.', 'fn');
      if (call(i, 'ISNULL')) { const c = closeP(T, i + 1); if (T.slice(i + 2, c).some(x => isP(x, ','))) return err('ISNULL', 'MySQL\'de ISNULL(x) tek argüman alır ve 1/0 döner. Varsayılan değer için IFNULL(x, y) kullan.', 'fn'); }
      if (isP(t, '::')) return err('::', 'MySQL\'de tip dönüşümü CAST(x AS tip) ile yapılır.');
      if (isW(t, 'ILIKE')) return err('ILIKE', 'MySQL\'de LIKE varsayılan olarak büyük/küçük harf duyarsızdır.');
      if (t.k === 'q' && t.v[0] === '[') return err(t.v, 'MySQL\'de tanımlayıcılar `ters tırnak` ile yazılır.');
      if (isW(t, 'FULL') && isW(T[i + 1], 'JOIN', 'OUTER')) return err('FULL', 'MySQL FULL OUTER JOIN desteklemez; LEFT JOIN ile RIGHT JOIN sonuçlarını UNION ile birleştir.');
      if (isW(t, 'RETURNING')) return err('RETURNING', 'MySQL RETURNING desteklemez.');
      if (isW(t, 'CONFLICT')) return err('CONFLICT', 'MySQL\'de INSERT ... ON DUPLICATE KEY UPDATE kullanılır.');
      if (isW(t, 'NULLS') && isW(T[i + 1], 'FIRST', 'LAST')) return err('NULLS', 'MySQL NULLS FIRST/LAST desteklemez.');
      if (isW(t, 'FETCH')) return err('FETCH', 'MySQL\'de LIMIT n [OFFSET m] kullanılır.');
      if (t.k === 'tmp' || (t.k === 'var' && !t.v.startsWith('@@'))) return err(t.v, 'Bu tarayıcı motorunda değişkenler yalnızca SQL Server modunda desteklenir.');
      if (isW(t, 'MINUS')) return err('MINUS', 'MySQL\'de EXCEPT kullanılır (8.0.31+).');
      if (isW(t, 'SEQUENCE') && isW(T[i - 1], 'CREATE')) return err('SEQUENCE', 'MySQL\'de SEQUENCE nesnesi yoktur; otomatik numara için AUTO_INCREMENT kullan (MariaDB 10.3+ SEQUENCE destekler).');
      if (call(i, 'REGEXP_COUNT', 'TRANSLATE', 'GENERATE_SERIES', 'STRING_SPLIT', 'LEVENSHTEIN')) return err(t.v, { REGEXP_COUNT: 'MySQL\'de REGEXP_COUNT yoktur; eşleşmeleri saymak için (CHAR_LENGTH(s) - CHAR_LENGTH(REGEXP_REPLACE(s, desen, \'\'))) gibi bir hile gerekir.', TRANSLATE: 'MySQL\'de TRANSLATE yoktur; iç içe REPLACE kullan.', GENERATE_SERIES: 'MySQL\'de sayı/tarih serisi için WITH RECURSIVE kullan.' }[u] || 'Bu fonksiyon MySQL\'de yoktur.', 'fn');
    }
    if (d === 'bq') {
      if (isW(t, 'TOP') && isW(T[i - 1], 'SELECT', 'DISTINCT')) return err('TOP', 'BigQuery\'de TOP yoktur; sorgu sonuna LIMIT n ekle.');
      if (call(i, 'ISNULL', 'NVL', 'LEN', 'DATEADD', 'DATEDIFF', 'DATEPART', 'DATENAME', 'GETDATE', 'STRFTIME', 'JULIANDAY', 'CHARINDEX', 'IIF', 'GROUP_CONCAT', 'DATE_FORMAT', 'TO_CHAR', 'DECODE', 'NOW', 'CURDATE', 'LISTAGG', 'DATEFROMPARTS', 'EOMONTH', 'STRING_SPLIT', 'YEAR', 'MONTH', 'DAY', 'TO_DATE', 'ADD_MONTHS', 'NVL2', 'STR_TO_DATE', 'REGEXP_LIKE', 'REGEXP_COUNT', 'GENERATE_SERIES', 'DIFFERENCE', 'LEVENSHTEIN', 'TRY_CAST', 'CONVERT', 'SYSDATE', 'DATE_PART', 'NEWID', 'JSON_OBJECT_AGG'))
        return err(t.v, { ISNULL: 'BigQuery\'de IFNULL(x, y) veya COALESCE kullan.', NVL: 'BigQuery\'de IFNULL(x, y) kullan.', LEN: 'BigQuery\'de LENGTH() kullanılır.', DATEADD: 'BigQuery\'de DATE_ADD(tarih, INTERVAL 7 DAY) kullan.', DATEDIFF: 'BigQuery\'de DATE_DIFF(bitis, baslangic, DAY) kullan.', DATEPART: 'BigQuery\'de EXTRACT(YEAR FROM tarih) kullan.', YEAR: 'BigQuery\'de EXTRACT(YEAR FROM tarih) kullan.', MONTH: 'BigQuery\'de EXTRACT(MONTH FROM tarih) kullan.', DAY: 'BigQuery\'de EXTRACT(DAY FROM tarih) kullan.', GETDATE: 'BigQuery\'de CURRENT_DATE() veya CURRENT_DATETIME() kullan.', NOW: 'BigQuery\'de CURRENT_DATETIME() kullan.', STRFTIME: 'BigQuery\'de FORMAT_DATE(\'%Y-%m\', tarih) kullan.', JULIANDAY: 'BigQuery\'de DATE_DIFF(bitis, baslangic, DAY) kullan.', CHARINDEX: 'BigQuery\'de STRPOS(metin, aranan) kullan.', IIF: 'BigQuery\'de IF(koşul, a, b) kullan.', GROUP_CONCAT: 'BigQuery\'de STRING_AGG(x, \',\') kullan.', DATE_FORMAT: 'BigQuery\'de FORMAT_DATE kullan.', TO_CHAR: 'BigQuery\'de FORMAT_DATE kullan.', STRING_SPLIT: 'BigQuery\'de SPLIT(metin, \',\') bir dizi döndürür; satırlara açmak için UNNEST kullan.', REGEXP_LIKE: 'BigQuery\'de REGEXP_CONTAINS(metin, desen) kullan.', REGEXP_COUNT: 'BigQuery\'de ARRAY_LENGTH(REGEXP_EXTRACT_ALL(metin, desen)) kullan.', GENERATE_SERIES: 'BigQuery\'de UNNEST(GENERATE_ARRAY(1, 10)) veya UNNEST(GENERATE_DATE_ARRAY(baslangic, bitis)) kullan.', LEVENSHTEIN: 'BigQuery\'de EDIT_DISTANCE(a, b) kullan.', TRY_CAST: 'BigQuery\'de SAFE_CAST(x AS INT64) kullan.', CONVERT: 'BigQuery\'de CAST(x AS tip) kullan.', NEWID: 'BigQuery\'de GENERATE_UUID() kullan.', DATEFROMPARTS: 'BigQuery\'de DATE(yıl, ay, gün) kullan.', EOMONTH: 'BigQuery\'de LAST_DAY(tarih) kullan.', LISTAGG: 'BigQuery\'de STRING_AGG kullan.' }[u] || 'Bu fonksiyon BigQuery\'de yoktur.', 'fn');
      if (call(i, 'DATE_TRUNC', 'DATETIME_TRUNC') && T[i + 2] && T[i + 2].k === 's') return new DErr('A valid date part name is required but found \'' + unq(T[i + 2].v) + '\'', 'BigQuery\'de sıra farklıdır: DATE_TRUNC(tarih, MONTH). Parça adı tırnaksız yazılır.');
      if (isW(t, 'UNION', 'INTERSECT', 'EXCEPT') && !isW(T[i + 1], 'ALL', 'DISTINCT') && !(isW(t, 'EXCEPT') && isP(T[i - 1], '*'))) return new DErr(`Syntax error: Expected keyword ALL or keyword DISTINCT but got ${T[i + 1] ? (T[i + 1].u || T[i + 1].v) : 'end of script'}`, `BigQuery\'de ${t.u} tek başına yazılmaz: ${t.u} ALL veya ${t.u} DISTINCT kullan.`);
      if (isP(t, '%')) return err('%', 'BigQuery\'de % operatörü yoktur; kalan için MOD(a, b) kullan.');
      if (isP(t, '::')) return err('::', 'BigQuery\'de CAST(x AS INT64) veya SAFE_CAST kullan.');
      if (isW(t, 'ILIKE')) return err('ILIKE', 'BigQuery\'de LOWER(x) LIKE \'...\' kullan.');
      if (isW(t, 'MINUS')) return err('MINUS', 'BigQuery\'de EXCEPT DISTINCT kullanılır.');
      if (isW(t, 'NATURAL')) return err('NATURAL', 'BigQuery NATURAL JOIN desteklemez; JOIN ... USING (sutun) kullan.');
      if (isW(t, 'FETCH')) return err('FETCH', 'BigQuery\'de LIMIT n OFFSET m kullanılır.');
      if (isW(t, 'RETURNING') || isW(t, 'CONFLICT')) return err(t.v, 'BigQuery\'de RETURNING ve ON CONFLICT yoktur; upsert için MERGE kullan.');
      if (t.k === 'tmp' || (t.k === 'var' && !t.v.startsWith('@@'))) return err(t.v, 'Değişkenler ve # geçici tablolar bu taklit katmanında yalnızca SQL Server modunda desteklenir. (BigQuery\'de @parametre ve DECLARE betikleri vardır.)');
      if (isW(t, 'CREATE') && (isW(T[i + 1], 'INDEX') || (isW(T[i + 1], 'UNIQUE') && isW(T[i + 2], 'INDEX')))) return new DErr('Syntax error: Unexpected identifier "INDEX"', 'BigQuery\'de klasik indeks yoktur. Büyük tablolarda PARTITION BY (tarih) ve CLUSTER BY (sık filtrelenen sütunlar) kullanılır.');
      if (isW(t, 'CREATE') && (isW(T[i + 1], 'TRIGGER') || (isW(T[i + 1], 'OR') && isW(T[i + 3], 'TRIGGER')))) return new DErr('Syntax error: Unexpected identifier "TRIGGER"', 'BigQuery\'de trigger yoktur; değişiklikler zamanlanmış sorgular veya Dataform/dbt ile işlenir.');
      if (isW(t, 'CHECK') && isP(T[i + 1], '(')) return new DErr('CHECK constraints are not supported', 'BigQuery CHECK kısıtını desteklemez; doğrulamayı sorgu veya veri kalite testleriyle yap.');
      if (isW(t, 'UNIQUE') && !isW(T[i + 1], 'INDEX')) return new DErr('UNIQUE constraints are not supported', 'BigQuery UNIQUE kısıtı tanımlamaz; tekilliği sorguyla denetle.');
      if (isW(t, 'AUTOINCREMENT', 'AUTO_INCREMENT', 'IDENTITY')) return err(t.v, 'BigQuery\'de otomatik artan sütun yoktur; GENERATE_UUID() veya ROW_NUMBER() kullan.');
      if (isW(t, 'PRIMARY') && isW(T[i + 1], 'KEY')) { let j = i + 2; if (isP(T[j], '(')) { while (j < T.length && !isP(T[j], ')')) j++; j++; } if (!(isW(T[j], 'NOT') && isW(T[j + 1], 'ENFORCED'))) return new DErr('Enforced PRIMARY KEY constraints are not supported. Use NOT ENFORCED.', 'BigQuery\'de birincil anahtar bilgi amaçlıdır: PRIMARY KEY (id) NOT ENFORCED.'); }
      if (isW(t, 'REFERENCES')) { let j = i + 2; if (isP(T[j], '(')) { while (j < T.length && !isP(T[j], ')')) j++; j++; } if (!(isW(T[j], 'NOT') && isW(T[j + 1], 'ENFORCED'))) return new DErr('Enforced FOREIGN KEY constraints are not supported. Use NOT ENFORCED.', 'BigQuery\'de yabancı anahtar da NOT ENFORCED yazılır.'); }
      if ((isW(t, 'WITH') || isW(t, 'RECURSIVE') && isW(T[i - 1], 'WITH')) && T[i + 1] && (T[i + 1].k === 'w' || T[i + 1].k === 'q') && !isW(T[i + 1], 'RECURSIVE') && isP(T[i + 2], '(')) return new DErr('Syntax error: Expected keyword AS but got "("', 'BigQuery\'de CTE sütun listesi yazılmaz; sütun adlarını CTE\'nin ilk SELECT\'inde AS ile ver.');
      if (isW(t, 'DECLARE') || (isW(t, 'SET') && i === 0)) return err(t.v, 'BigQuery betikleri (DECLARE, SET, IF, LOOP) bu taklit katmanında desteklenmiyor; tek sorgu olarak yaz.');
      if (isW(t, 'UPDATE', 'DELETE') && (i === 0 || isP(T[i - 1], ';'))) { let j = i + 1, has = false; for (; j < T.length && !isP(T[j], ';'); j++) if (isW(T[j], 'WHERE')) { has = true; break; } if (!has) return new DErr(`${u} must have a WHERE clause`, `BigQuery\'de ${u} her zaman WHERE ister; tüm satırlar için WHERE true yaz.`); }
    }
    if (d === 'oracle') {
      if (call(i, 'GENERATE_SERIES', 'STRING_SPLIT', 'LEVENSHTEIN', 'DIFFERENCE')) return err(t.v, { GENERATE_SERIES: 'Oracle\'da seri üretmek için SELECT LEVEL FROM dual CONNECT BY LEVEL <= n veya özyinelemeli WITH kullan.', LEVENSHTEIN: 'Oracle\'da UTL_MATCH.EDIT_DISTANCE kullanılır.' }[u] || 'Bu fonksiyon Oracle\'da yoktur.', 'fn');
      if (isW(t, 'LIMIT')) return err('LIMIT', 'Oracle\'da LIMIT yoktur; FETCH FIRST n ROWS ONLY kullan (eski sürümlerde WHERE ROWNUM <= n).');
      if (isW(t, 'TOP') && isW(T[i - 1], 'SELECT', 'DISTINCT')) return err('TOP', 'Oracle\'da TOP yoktur; FETCH FIRST n ROWS ONLY kullan.');
      if (call(i, 'ISNULL', 'IFNULL', 'LEN', 'DATEADD', 'DATEDIFF', 'DATEPART', 'GETDATE', 'STRFTIME', 'JULIANDAY', 'CHARINDEX', 'IIF', 'GROUP_CONCAT', 'DATE_FORMAT', 'YEAR', 'MONTH', 'DATE_TRUNC', 'STRING_AGG', 'NOW', 'CURDATE', 'DATE_ADD', 'DATEFROMPARTS', 'EOMONTH', 'FORMAT', 'STRPOS')) return err(t.v, { ISNULL: 'Oracle\'da NVL(x, y) veya COALESCE kullan.', IFNULL: 'Oracle\'da NVL(x, y) kullan.', LEN: 'Oracle\'da LENGTH() kullan.', DATEADD: 'Oracle\'da tarih + n (gün) veya ADD_MONTHS(tarih, n) kullan.', DATEDIFF: 'Oracle\'da iki DATE değerini çıkarınca gün farkı bulunur.', YEAR: 'Oracle\'da EXTRACT(YEAR FROM tarih) kullan.', STRFTIME: 'Oracle\'da TO_CHAR(tarih, \'YYYY-MM\') kullan.', GETDATE: 'Oracle\'da SYSDATE kullan.', GROUP_CONCAT: 'Oracle\'da LISTAGG(x, \',\') WITHIN GROUP (ORDER BY x) kullan.', STRING_AGG: 'Oracle\'da LISTAGG kullan.', CHARINDEX: 'Oracle\'da INSTR(metin, aranan) kullan.', IIF: 'Oracle\'da CASE WHEN veya DECODE kullan.', DATE_TRUNC: 'Oracle\'da TRUNC(tarih, \'MM\') kullan.' }[u] || 'Bu fonksiyon Oracle\'da yoktur.', 'fn');
      if (isP(t, '::')) return err('::', 'Oracle\'da CAST(x AS tip) kullan.');
      if (isW(t, 'ILIKE')) return err('ILIKE', 'Oracle\'da UPPER(x) LIKE UPPER(desen) kullan.');
      if (t.k === 'q' && (t.v[0] === '[' || t.v[0] === '`')) return err(t.v, 'Oracle\'da tanımlayıcılar "çift tırnak" ile yazılır.');
      if (t.k === 'var' || t.k === 'tmp') return err(t.v, 'Değişkenler ve # geçici tablolar SQL Server sözdizimidir.');
      if (isW(t, 'RETURNING') || isW(t, 'CONFLICT')) return err(t.v, 'Bu sözdizimi Oracle SQL\'de yoktur (upsert için MERGE kullanılır).');
      if (isW(t, 'RECURSIVE')) return err('RECURSIVE', 'Oracle\'da özyinelemeli sorgu WITH ile (RECURSIVE yazmadan) veya CONNECT BY ile yapılır.');
      if (isW(t, 'AS')) { const p = T[i - 1]; let b = i - 1; if (isP(p, ')')) { let dd = 0; for (let k = i - 1; k >= 0; k--) { if (isP(T[k], ')')) dd++; if (isP(T[k], '(')) { dd--; if (!dd) { b = k; break; } } } } else { while (isP(T[b - 1], '.')) b -= 2; } if (isW(T[b - 1], 'FROM', 'JOIN') && (isP(p, ')') || p.k === 'w' || p.k === 'q')) return new DErr('ORA-00933: SQL command not properly ended', 'Oracle tablo takma adlarında AS kabul etmez: FROM musteriler m şeklinde yaz.'); }
      if (call(i, 'CONCAT')) { const c = closeP(T, i + 1); let commas = 0, dd = 0; for (let k = i + 2; k < c; k++) { if (isP(T[k], '(')) dd++; if (isP(T[k], ')')) dd--; if (!dd && isP(T[k], ',')) commas++; } if (commas > 1) return new DErr('ORA-00909: invalid number of arguments', 'Oracle\'da CONCAT yalnızca 2 argüman alır; daha fazlası için || kullan.'); }
    }
  }
  if (d === 'tsql' || d === 'oracle') {
    let hit = null; groupAliasScan(tokenize(sql), h => { if (!hit && !ALL_COLS.has(h.name.toLowerCase())) hit = h; });
    if (hit) return new DErr(d === 'tsql' ? `Msg 207, Level 16, State 1: Invalid column name '${hit.name}'.` : `ORA-00904: "${hit.name.toUpperCase()}": invalid identifier`, `${DNAME[d]} GROUP BY içinde SELECT takma adını kabul etmez. Takma ad yerine ifadenin kendisini yaz: GROUP BY ${hit.expr}`);
  }
  const se = lintSemantic(sql, d); if (se) return se;
  if (d === 'oracle') {
    // FROM'suz SELECT
    const TT = tokenize(sql); const D = depthAt(TT);
    for (let i = 0; i < TT.length; i++) {
      if (!isW(TT[i], 'SELECT')) continue; const dep = D[i]; let ok = false;
      for (let j = i + 1; j < TT.length; j++) { if (D[j] < dep || (D[j] === dep && (isP(TT[j], ';') || isW(TT[j], 'UNION', 'INTERSECT', 'EXCEPT', 'MINUS')))) break; if (D[j] === dep && isW(TT[j], 'FROM', 'INTO')) { ok = true; break; } }
      if (!ok) return new DErr('ORA-00923: FROM keyword not found where expected', 'Oracle\'da her SELECT bir FROM ister. Tablo yoksa FROM dual kullan.');
    }
  }
  return null;
}

/* ------------------------------------------------------------------ Anlam denetimi
   SQLite'ın kabul edip gerçek motorların reddettiği sorgular. Temkinli çalışır: emin olamadığı durumda hata vermez.
   Bilinen sınır: sütunu türetilmiş tablodan gelen karmaşık sorgularda bazı ihlaller yakalanmayabilir. */
let LINT_DB = null;
const AGG_FN = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'STRING_AGG', 'GROUP_CONCAT', 'LISTAGG', 'ARRAY_AGG', 'JSON_AGG', 'JSON_GROUP_ARRAY', 'JSON_ARRAYAGG', 'STDDEV', 'STDDEV_SAMP', 'STDDEV_POP', 'STDEV', 'STDEVP', 'VARIANCE', 'VAR_SAMP', 'VAR_POP', 'VAR', 'VARP', 'MEDIAN', 'PERCENTILE_CONT', 'PERCENTILE_DISC', 'BOOL_OR', 'BOOL_AND', 'COUNTIF', 'LOGICAL_OR', 'LOGICAL_AND', 'ANY_VALUE', 'CORR', 'COVAR_POP', 'COVAR_SAMP', 'APPROX_COUNT_DISTINCT', 'BIT_AND', 'BIT_OR', 'TOTAL', 'APPROX_QUANTILES']);
const NOT_COL = new Set(('SELECT FROM WHERE GROUP BY ORDER HAVING AS ON AND OR NOT IN IS NULL LIKE ILIKE BETWEEN EXISTS DISTINCT ALL ANY SOME CASE WHEN THEN ELSE END CAST TRUE FALSE ASC DESC NULLS FIRST LAST LIMIT OFFSET FETCH ROWS ROW ONLY OVER PARTITION RANGE UNBOUNDED PRECEDING FOLLOWING CURRENT INTERVAL DATE TIMESTAMP TIME UNION INTERSECT EXCEPT MINUS JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL USING WITH RECURSIVE TOP PERCENT TIES ROLLUP CUBE GROUPING SETS YEAR MONTH DAY HOUR MINUTE SECOND VALUES INTO').split(' '));
function scopesOf(T) {
  const D = []; let dp = 0; for (let i = 0; i < T.length; i++) { if (isP(T[i], ')')) dp--; D.push(dp); if (isP(T[i], '(')) dp++; }
  const out = [];
  for (let i = 0; i < T.length; i++) {
    if (!isW(T[i], 'SELECT')) continue; const d0 = D[i]; const sc = { i, from: -1, where: -1, group: -1, having: -1, order: -1, end: T.length, stop: T.length };
    let j = i + 1;
    for (; j < T.length; j++) { if (D[j] < d0) break; if (D[j] > d0) continue; const t = T[j]; if (isP(t, ';') || isW(t, 'UNION', 'INTERSECT', 'EXCEPT', 'MINUS')) break; if (isW(t, 'FROM') && sc.from < 0) sc.from = j; else if (isW(t, 'WHERE') && sc.where < 0) sc.where = j; else if (isW(t, 'GROUP') && isW(T[j + 1], 'BY') && sc.group < 0) sc.group = j; else if (isW(t, 'HAVING') && sc.having < 0) sc.having = j; else if (isW(t, 'ORDER') && isW(T[j + 1], 'BY') && sc.order < 0) sc.order = j; else if (isW(t, 'LIMIT', 'OFFSET', 'FETCH', 'QUALIFY', 'WINDOW', 'FOR') && sc.stop === T.length) sc.stop = j; }
    sc.end = j; if (sc.stop > j) sc.stop = j; sc.d = d0; out.push(sc);
  }
  return { scopes: out, D };
}
const clauseEnd = (sc, k) => { const c = ['from', 'where', 'group', 'having', 'order'].map(x => sc[x]).filter(x => x > k); return Math.min(sc.stop, sc.end, ...(c.length ? c : [Infinity])); };
function splitComma(T, a, b, D, d0) { const o = []; let s = a; for (let i = a; i < b; i++) if (D[i] === d0 && isP(T[i], ',')) { o.push([s, i]); s = i + 1; } if (s < b) o.push([s, b]); return o; }
function tableCols(name) { const n = name.toLowerCase(); const S = schemaIdx().cols[n]; if (S) return S; if (LINT_DB) { try { const r = LINT_DB.exec(`SELECT name FROM pragma_table_info('${String(name).replace(/'/g, "''")}')`); if (r[0] && r[0].values.length) return new Set(r[0].values.map(v => String(v[0]).toLowerCase())); } catch (e) { /* yok */ } } return null; }
/* FROM kapsamındaki sütun adları. known: kesin tablo sütunları + türetilmiş/CTE gövdesindeki sözcükler. null: bilinmeyen kaynak, kural uygulanmaz. */
function fromCols(T, sc, D) {
  if (sc.from < 0) return { cols: new Set(), pks: [] };
  const end = clauseEnd(sc, sc.from); const cols = new Set(); const pks = [];
  const add = s => s.forEach(c => cols.add(c));
  for (let i = sc.from + 1; i < end; i++) {
    if (D[i] !== sc.d) continue; const t = T[i], pb = T[i - 1];
    if (isP(t, '(') && (isW(pb, 'FROM', 'JOIN', 'APPLY', 'LATERAL') || isP(pb, ','))) { let c = i; let dp = 0; for (; c < T.length; c++) { if (isP(T[c], '(')) dp++; else if (isP(T[c], ')')) { dp--; if (!dp) break; } } for (let q = i; q < c; q++) if (T[q].k === 'w' || T[q].k === 'q') cols.add(String(T[q].u || T[q].v).toLowerCase().replace(/["`\[\]]/g, '')); i = c; continue; }
    if ((t.k === 'w' || t.k === 'q') && (isW(pb, 'FROM', 'JOIN') || isP(pb, ',')) && !isP(T[i + 1], '(')) {
      let nm = String(t.v).replace(/["`\[\]]/g, ''); let k = i; while (isP(T[k + 1], '.')) { k += 2; nm = String(T[k] ? T[k].v : nm).replace(/["`\[\]]/g, ''); }
      const S = tableCols(nm);
      if (S) { add(S); (schemaIdx().pk[nm.toLowerCase()] || []).forEach(p => pks.push(p)); continue; }
      /* CTE gövdesi ya da oturumda kurulan nesne */
      let found = false; for (let q = 0; q < T.length - 2; q++) { if ((T[q].u === nm.toUpperCase()) && (isW(T[q + 1], 'AS') && isP(T[q + 2], '(') || isP(T[q + 1], '('))) { found = true; let c = isP(T[q + 1], '(') ? q + 1 : q + 2; let dp = 0, e = c; let guard = 0; for (; e < T.length; e++) { if (isP(T[e], '(')) dp++; else if (isP(T[e], ')')) { dp--; if (!dp) { guard++; if (isP(T[q + 1], '(') && guard === 1 && isW(T[e + 1], 'AS')) { e += 2; dp = 0; dp++; continue; } break; } } } for (let z = c; z < e; z++) if (T[z].k === 'w' || T[z].k === 'q') cols.add(String(T[z].u || T[z].v).toLowerCase().replace(/["`\[\]]/g, '')); break; } }
      if (!found) return null;
    }
  }
  return { cols, pks };
}
const VERR = {
  whereAlias: { pg: w => `ERROR: column "${w}" does not exist`, tsql: w => `Msg 207, Level 16, State 1: Invalid column name '${w}'.`, mysql: w => `ERROR 1054 (42S22): Unknown column '${w}' in 'where clause'`, oracle: w => `ORA-00904: "${w.toUpperCase()}": invalid identifier`, bq: w => `Unrecognized name: ${w}` },
  group: { pg: w => `ERROR: column "${w}" must appear in the GROUP BY clause or be used in an aggregate function`, tsql: w => `Msg 8120, Level 16, State 1: Column '${w}' is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause.`, mysql: w => `ERROR 1055 (42000): Expression of SELECT list is not in GROUP BY clause and contains nonaggregated column '${w}'`, oracle: () => 'ORA-00979: not a GROUP BY expression', bq: w => `SELECT list expression references column ${w} which is neither grouped nor aggregated` },
  noGroup: { pg: w => `ERROR: column "${w}" must appear in the GROUP BY clause or be used in an aggregate function`, tsql: w => `Msg 8120, Level 16, State 1: Column '${w}' is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause.`, mysql: () => 'ERROR 1140 (42000): In aggregated query without GROUP BY, expression of SELECT list contains nonaggregated column', oracle: () => 'ORA-00937: not a single-group group function', bq: w => `SELECT list expression references column ${w} which is neither grouped nor aggregated` },
  boolAgg: { pg: f => `ERROR: function ${f.toLowerCase()}(boolean) does not exist`, tsql: () => "Msg 102, Level 15, State 1: Incorrect syntax near '='.", oracle: () => 'ORA-00907: missing right parenthesis', bq: f => `No matching signature for aggregate function ${f} for argument types: BOOL` },
  distinct: { pg: () => 'ERROR: for SELECT DISTINCT, ORDER BY expressions must appear in select list', tsql: () => 'Msg 145, Level 15, State 1: ORDER BY items must appear in the select list if SELECT DISTINCT is specified.', oracle: () => 'ORA-01791: not a SELECTed expression', bq: () => 'ORDER BY clause expression references column which is not visible after SELECT DISTINCT' }
};
function lintSemantic(sql, d) {
  if (d === 'sqlite') return null;
  const TT = tokenize(sql).filter(t => t.k !== 'ws' && t.k !== 'com' && (typeof sigk !== 'function' || sigk(t))); const T = TT;
  if (!T.some(t => isW(t, 'SELECT'))) return null;
  const { scopes, D } = scopesOf(T); const idx = schemaIdx();
  const ident = (a, b, dep, f) => { for (let i = a; i < b; i++) { if (isP(T[i], '(') && isW(T[i + 1], 'SELECT', 'WITH')) { let dp = 0; for (; i < b; i++) { if (isP(T[i], '(')) dp++; else if (isP(T[i], ')')) { dp--; if (!dp) break; } } continue; } const t = T[i]; if (t.k !== 'w' && !(t.k === 'q' && t.v[0] !== "'")) continue; if (isP(T[i + 1], '(') || isP(T[i + 1], '.')) continue; if (isW(T[i - 1], 'AS')) continue; const nm = String(t.u || t.v).toLowerCase().replace(/["`\[\]]/g, ''); if (NOT_COL.has(nm.toUpperCase())) continue; f(nm, i, t); } };
  /* SUM(koşul), AVG(koşul) */
  if (d !== 'mysql') for (let i = 0; i < T.length; i++) {
    if (T[i].k === 'w' && (T[i].u === 'SUM' || T[i].u === 'AVG') && isP(T[i + 1], '(') && !isP(T[i - 1], '.')) { const c = closeP(T, i + 1); if (c < 0 || c === undefined) continue; const inner = T.slice(i + 2, c); if (hasTopCond(inner)) return new DErr(VERR.boolAgg[d](T[i].u), `Koşulu doğrudan toplayamazsın (bu yalnız SQLite ve MySQL'de çalışır). ${T[i].u}(CASE WHEN koşul THEN 1 ELSE 0 END) yaz.`); if ((d === 'pg' || d === 'tsql') && inner.length && idx.bool.has(String(inner[inner.length - 1].u || '').toLowerCase()) && (inner.length === 1 || (inner.length === 3 && isP(inner[1], '.')))) return new DErr(d === 'pg' ? VERR.boolAgg.pg(T[i].u) : `Msg 8117, Level 16, State 1: Operand data type bit is invalid for ${T[i].u.toLowerCase()} operator.`, `Bu sütun ${d === 'pg' ? 'BOOLEAN' : 'BIT'} türünde. ${T[i].u}(CASE WHEN sütun ${d === 'pg' ? '' : '= 1 '}THEN 1 ELSE 0 END) yaz ya da sütunu CAST ile tam sayıya çevir.`); }
    /* boolean = 1 */
    if (d === 'pg' && T[i].k === 'w' && idx.bool.has(T[i].u.toLowerCase()) && T[i + 1] && ['=', '<>', '!='].includes(T[i + 1].v) && T[i + 2] && /^[01]$/.test(T[i + 2].v) && !T.some(x => isW(x, 'ADD', 'CREATE'))) return new DErr('ERROR: operator does not exist: boolean = integer', `${T[i].v} sütunu PostgreSQL'de BOOLEAN. ${T[i].v} = ${T[i + 2].v === '1' ? 'TRUE' : 'FALSE'} yaz.`);
    /* tarih LIKE */
    if ((d === 'pg' || d === 'bq') && T[i].k === 'w' && idx.date.has(T[i].u.toLowerCase()) && !isP(T[i + 1], '.') && (isW(T[i + 1], 'LIKE') || (isW(T[i + 1], 'NOT') && isW(T[i + 2], 'LIKE'))) && !isW(T[i - 1], 'AS')) return new DErr(d === 'pg' ? 'ERROR: operator does not exist: date ~~ unknown' : 'No matching signature for operator LIKE for argument types: DATE, STRING', 'Tarih sütunu metin değildir, LIKE ile karşılaştırılamaz. Aralık kullan (>= ve <) ya da yılı EXTRACT ile al.');
    /* çift tırnaklı metin */
    if ((d === 'pg' || d === 'oracle') && T[i].k === 'q' && T[i].v[0] === '"' && !isP(T[i + 1], '.') && !isP(T[i - 1], '.') && !isW(T[i - 1], 'AS', 'FROM', 'JOIN', 'TABLE', 'INTO', 'UPDATE', 'VIEW') && !T.some(x => isW(x, 'CREATE', 'ALTER', 'INSERT'))) {
      const nm = T[i].v.slice(1, -1); const low = nm.toLowerCase(); let known = ALL_COLS.has(low) || T.some((x, j) => j !== i && String(x.v).replace(/"/g, '').toLowerCase() === low && (isW(T[j - 1], 'AS') || isP(T[j + 1], '.')));
      if (!known && !T.some((x, j) => isW(x, 'WITH') )) { if (LINT_DB) { try { const tabs = LINT_DB.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view')"); known = !!(tabs[0] && tabs[0].values.some(v => { const S = tableCols(v[0]); return S && S.has(low); })); } catch (e) { known = true; } } if (!known) return new DErr(d === 'pg' ? `ERROR: column "${nm}" does not exist` : `ORA-00904: "${nm}": invalid identifier`, 'Çift tırnak sütun adı içindir. Metin için tek tırnak kullan.'); }
    }
  }
  if (T.some(t => t.k === 'var') ) return null;  // T-SQL değişkenli toplu iş: kapsam çözümü güvenilir değil
  for (const sc of scopes) {
    if (isW(T[sc.i - 2], 'INSERT') && false) continue;
    const selEnd = sc.from >= 0 ? sc.from : clauseEnd(sc, sc.i); let selStart = sc.i + 1; const distinct = isW(T[selStart], 'DISTINCT'); if (distinct) selStart++;
    if (isW(T[selStart], 'TOP')) { selStart += 2; if (isP(T[selStart - 1], '(')) { while (selStart < selEnd && !isP(T[selStart], ')')) selStart++; selStart++; } }
    if (isW(T[selStart], 'ON')) continue;   // DISTINCT ON: kendi kuralı var, burada denetlenmez
    const items = splitComma(T, selStart, selEnd, D, sc.d).map(([a, b]) => { let al = null; const n = b - a; if (n >= 3 && isW(T[b - 2], 'AS')) al = String(T[b - 1].u || T[b - 1].v).toLowerCase().replace(/["`\[\]]/g, ''); else if (n >= 2 && (T[b - 1].k === 'w' || T[b - 1].k === 'q') && !NOT_COL.has(T[b - 1].u) && !isP(T[b - 2], '.') && !(T[b - 2].k === 'o') && !isP(T[b - 2], '(') && !isW(T[b - 2], 'AND', 'OR', 'NOT', 'WHEN', 'THEN', 'ELSE', 'CASE', 'IN', 'LIKE', 'IS') && (isP(T[b - 2], ')') || T[b - 2].k === 'w' || T[b - 2].k === 'n' || T[b - 2].k === 'q' || T[b - 2].k === 's') && !isW(T[b - 2], 'SELECT', 'DISTINCT')) al = String(T[b - 1].u || T[b - 1].v).toLowerCase().replace(/["`\[\]]/g, ''); const key = T.slice(a, al ? (isW(T[b - 2], 'AS') ? b - 2 : b - 1) : b).map(t => String(t.u || t.v).toLowerCase()).join(' ').replace(/\s*([.(),])\s*/g, '$1'); return { a, b, al, key }; });
    if (T.slice(selStart, selEnd).some(t => isP(t, '*')) && items.some(it => it.b - it.a === 1 && isP(T[it.a], '*'))) { if (sc.group < 0) continue; }
    const fc = fromCols(T, sc, D); if (!fc) continue;
    const aliases = new Set(items.map(x => x.al).filter(Boolean));
    /* WHERE'de takma ad */
    if (sc.where >= 0 && aliases.size) { let hit = null; ident(sc.where + 1, clauseEnd(sc, sc.where), sc.d, nm => { if (!hit && aliases.has(nm) && !fc.cols.has(nm)) hit = nm; }); if (hit && !outerHas(T, sc, scopes, hit)) return new DErr(VERR.whereAlias[d](hit), `WHERE, SELECT'ten önce çalışır; "${hit}" takma adı henüz tanımlı değil. İfadenin kendisini yaz ya da sorguyu alt sorgu veya CTE içine al.`); }
    /* HAVING'de takma ad: PostgreSQL, SQL Server ve Oracle kabul etmez */
    if (sc.having >= 0 && aliases.size && (d === 'pg' || d === 'tsql' || d === 'oracle')) { let hit = null; ident(sc.having + 1, clauseEnd(sc, sc.having), sc.d, nm => { if (!hit && aliases.has(nm) && !fc.cols.has(nm)) hit = nm; }); if (hit && !outerHas(T, sc, scopes, hit)) return new DErr(VERR.whereAlias[d](hit), `${DNAME[d]} HAVING içinde SELECT takma adını kabul etmez. Toplama ifadesini yeniden yaz: HAVING COUNT(*) > 2 gibi.`); }
    /* Gruplanmamış sütun */
    const hasGroup = sc.group >= 0;
    const aggMask = (a, b) => { const out = []; for (let i = a; i < b; i++) { const t = T[i]; if (isP(t, '(') && isW(T[i + 1], 'SELECT', 'WITH')) { let dp = 0; for (; i < b; i++) { if (isP(T[i], '(')) dp++; else if (isP(T[i], ')')) { dp--; if (!dp) break; } } continue; } if (t.k === 'w' && isP(T[i + 1], '(')) { const isAgg = AGG_FN.has(t.u); const c = closeP(T, i + 1); const after = T[c + 1]; const win = isW(after, 'OVER'); if (isAgg || win) { let e = c; if (win) { const o = c + 2; if (isP(T[o], '(')) e = closeP(T, o); else e = c + 2; } if (isAgg && !win) out.agg = true; if (isW(T[e + 1], 'WITHIN') && isP(T[e + 3], '(')) e = closeP(T, e + 3); if (isW(T[e + 1], 'FILTER') && isP(T[e + 2], '(')) e = closeP(T, e + 2); i = e; continue; } continue; } if (isW(t, 'CAST') && false) continue; if (isW(T[i - 1], 'AS')) continue; if ((t.k === 'w' || (t.k === 'q' && t.v[0] !== "'")) && !isP(T[i + 1], '.')) { const nm = String(t.u || t.v).toLowerCase().replace(/["`\[\]]/g, ''); if (!NOT_COL.has(nm.toUpperCase())) out.push(nm); } } return out; };
    const masks = items.map(it => aggMask(it.a, it.al ? (isW(T[it.b - 2], 'AS') ? it.b - 2 : it.b - 1) : it.b));
    const anyAgg = masks.some(m => m.agg) || (sc.having >= 0);
    if (!distinct && hasGroup || (!hasGroup && anyAgg)) {
      if (!(hasGroup && (d === 'pg' || d === 'mysql') && groupHasPk(T, sc, fc))) {
        const grpEnd = hasGroup ? clauseEnd(sc, sc.group) : sc.group; const grpWords = new Set(); const grpKeys = new Set();
        if (hasGroup) { const parts = splitComma(T, sc.group + 2, grpEnd, D, sc.d); parts.forEach(([a, b]) => { grpKeys.add(T.slice(a, b).map(t => String(t.u || t.v).toLowerCase()).join(' ').replace(/\s*([.(),])\s*/g, '$1')); const m = aggMask(a, b); m.forEach(w => grpWords.add(w)); if (b - a === 1 && T[a].k === 'n') grpKeys.add('#' + T[a].v); }); }
        for (let k = 0; k < items.length; k++) { const it = items[k]; if (grpKeys.has(it.key) || (it.al && grpKeys.has(it.al)) || grpKeys.has('#' + (k + 1))) continue; for (const w of masks[k]) { if (grpWords.has(w) || !fc.cols.has(w)) continue; if (hasGroup && items.some(x => x.al === w && grpKeys.has(w))) continue; return new DErr((hasGroup ? VERR.group : VERR.noGroup)[d](w), hasGroup ? `"${w}" ne GROUP BY'da ne de bir toplama fonksiyonunun içinde. Her grup için tek değer gerekir: GROUP BY'a ekle ya da MIN/MAX/COUNT içine al. SQLite bunu sessizce kabul eder; gerçek motorlar reddeder.` : `Toplama fonksiyonu varken "${w}" sütunu tek başına kalamaz. GROUP BY ${w} ekle ya da sütunu kaldır.`); } }
      }
    }
    /* DISTINCT + ORDER BY */
    if (distinct && sc.order >= 0 && d !== 'mysql') { const okW = new Set(aliases); masks.forEach(m => m.forEach(w => okW.add(w))); const keys = new Set(items.map(x => x.key)); const parts = splitComma(T, sc.order + 2, clauseEnd(sc, sc.order), D, sc.d); for (const [a0, b0] of parts) { let b = b0; while (b > a0 && isW(T[b - 1], 'ASC', 'DESC', 'FIRST', 'LAST', 'NULLS')) b--; const key = T.slice(a0, b).map(t => String(t.u || t.v).toLowerCase()).join(' ').replace(/\s*([.(),])\s*/g, '$1'); if (keys.has(key) || (b - a0 === 1 && T[a0].k === 'n')) continue; for (const w of aggMask(a0, b)) if (!okW.has(w) && fc.cols.has(w)) return new DErr(VERR.distinct[d](), `SELECT DISTINCT ile yalnız seçtiğin sütunlara göre sıralayabilirsin. "${w}" sütununu SELECT'e ekle ya da DISTINCT yerine GROUP BY kullan.`); } }
  }
  return null;
}
function outerHas(T, sc, scopes, nm) { /* ilişkili alt sorgu: dış kapsamdaki tablo sütunu olabilir */ if (sc.d === 0) return false; return scopes.some(o => o !== sc && o.d < sc.d && (T.slice(o.from < 0 ? o.i : o.from, o.end).some(t => (t.k === 'w') && tableCols(String(t.v)) && tableCols(String(t.v)).has(nm)))); }
function groupHasPk(T, sc, fc) { if (!fc.pks.length) return false; const e = clauseEnd(sc, sc.group); for (let i = sc.group + 2; i < e; i++) { const t = T[i]; if (t.k === 'w' && fc.pks.includes(t.u.toLowerCase())) return true; } return false; }

/* ------------------------------------------------------------------ Ters çeviri (hedef → SQLite) */
const DATE_TYPES = /^(DATE)$/i;
function revType(type, d, tryMode) { // CAST hedef tipi → {fn} ya da SQLite tipi
  const T = type.toUpperCase().replace(/\s+/g, ' ').trim();
  let m;
  if (d === 'tsql') {
    if (/^(INT|INTEGER|BIGINT|SMALLINT|TINYINT)$/.test(T)) return { wrap: x => `tsql_int_(${x}, ${tryMode ? 1 : 0}, '${T.toLowerCase()}')` };
    if (T === 'DATE') return { wrap: x => `tsql_date_(${x}, ${tryMode ? 1 : 0}, 0)` };
    if (/^(DATETIME2?|SMALLDATETIME)(\(\d+\))?$/.test(T)) return { wrap: x => `tsql_date_(${x}, ${tryMode ? 1 : 0}, 1)` };
    if ((m = T.match(/^(DECIMAL|NUMERIC)\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)$/))) return { wrap: x => `ROUND(tsql_dec_(${x}, ${tryMode ? 1 : 0}, ${m[2]}, ${m[3]}), ${m[3]})` };
    if (/^(FLOAT|REAL|MONEY|DECIMAL|NUMERIC)$/.test(T)) return { wrap: x => `tsql_num_(${x}, ${tryMode ? 1 : 0})` };
    if ((m = T.match(/^(N?)VARCHAR\s*\(\s*(\d+)\s*\)$/))) { const cp = !m[1] && TSQL_COLL && !collInfo(TSQL_COLL).tr; return { wrap: x => cp ? `cp1252_(substr(CAST(${x} AS TEXT), 1, ${m[2]}))` : `substr(CAST(${x} AS TEXT), 1, ${m[2]})` }; }
    if ((m = T.match(/^VARCHAR\s*\(\s*MAX\s*\)$|^VARCHAR$|^CHAR(\s*\(\s*\d+\s*\))?$/)) && TSQL_COLL && !collInfo(TSQL_COLL).tr) return { wrap: x => `cp1252_(CAST(${x} AS TEXT))` };
  }
  if (d === 'bq') {
    if (/^(INT64|INTEGER|INT|BIGINT|SMALLINT|TINYINT|BYTEINT)$/.test(T)) return { wrap: x => `bq_int_(${x}, ${tryMode ? 1 : 0})` };
    if (/^(FLOAT64|NUMERIC|BIGNUMERIC|DECIMAL|BIGDECIMAL|REAL)$/.test(T)) return { wrap: x => `bq_num_(${x}, ${tryMode ? 1 : 0})` };
    if (/^(STRING|TEXT)$/.test(T)) return { wrap: x => `CAST(${x} AS TEXT)` };
    if (T === 'DATE') return { wrap: x => `bq_date_(${x}, ${tryMode ? 1 : 0})` };
    if (/^(DATETIME|TIMESTAMP)$/.test(T)) return { wrap: x => `datetime(${x})` };
    if (T === 'BOOL') return { wrap: x => `CAST(${x} AS INTEGER)` };
  }
  if (T === 'DATE') return d === 'oracle' ? { wrap: x => x } : { wrap: x => `date(${x})` };
  if (/^(DATETIME2?|SMALLDATETIME|TIMESTAMP)(\(\d+\))?( WITHOUT TIME ZONE)?$/.test(T)) return { wrap: x => `datetime(${x})` };
  /* PostgreSQL sayı olmayan metni sayıya çevirmez, hata verir ('abc'::int, '5.5'::int, ''::numeric); SQLite sessizce 0 verir (gerçek sunucuyla doğrulandı, 1 Ocak 2027) */
  if (d === 'pg') { const tip = /^(INT|INTEGER|INT4)$/.test(T) ? 'integer' : /^(BIGINT|INT8)$/.test(T) ? 'bigint' : /^(SMALLINT|INT2)$/.test(T) ? 'smallint' : /^(DECIMAL|NUMERIC)\b/.test(T) ? 'numeric' : /^(REAL|FLOAT4)$/.test(T) ? 'real' : /^(FLOAT|FLOAT8|DOUBLE PRECISION)\b/.test(T) ? 'double precision' : '';
    if (tip) { const s = x => `pgsayi_(${x}, '${tip}')`; if ((m = T.match(/^(?:DECIMAL|NUMERIC)\s*\(\s*\d+\s*,\s*(\d+)\s*\)$/))) return { wrap: x => `ROUND(CAST(${s(x)} AS REAL), ${m[1]})` }; return /int/.test(tip) ? { wrap: x => `CAST(ROUND(${s(x)}) AS INTEGER)` } : { wrap: x => `CAST(${s(x)} AS REAL)` }; } }
  if ((m = T.match(/^(DECIMAL|NUMERIC|NUMBER)\s*\(\s*\d+\s*,\s*(\d+)\s*\)$/))) return { wrap: x => `ROUND(CAST(${x} AS REAL), ${m[2]})` };
  if (/^(NUMBER\s*\(\s*\d+\s*\)|NUMBER\(\d+,\s*0\))$/.test(T)) return { wrap: x => `CAST(ROUND(${x}) AS INTEGER)` };
  if (/^MONEY$/.test(T)) return { wrap: x => `ROUND(CAST(${x} AS REAL), 4)` };
  if (/^(INT|INTEGER|BIGINT|SMALLINT|TINYINT|BIT|SIGNED|UNSIGNED|SIGNED INTEGER|INT4|INT8)$/.test(T)) return (d === 'pg' || d === 'mysql' || d === 'oracle') ? { wrap: x => `CAST(ROUND(${x}) AS INTEGER)` } : { wrap: x => `CAST(${x} AS INTEGER)` };
  if (/^(FLOAT|REAL|DOUBLE|DOUBLE PRECISION|DECIMAL|NUMERIC|NUMBER|BINARY_DOUBLE|FLOAT8)(\(\d+\))?$/.test(T)) return { wrap: x => `CAST(${x} AS REAL)` };
  if (/^(N?VARCHAR2?|N?CHAR|TEXT|NTEXT|CHARACTER VARYING|STRING|CLOB)(\s*\(\s*(\d+|MAX)\s*\))?$/.test(T)) return { wrap: x => `CAST(${x} AS TEXT)` };
  if (/^JSONB?$/.test(T)) return { wrap: x => x };
  if (/^TIME(\s*\(\s*\d+\s*\))?( WITHOUT TIME ZONE)?$/.test(T)) return { wrap: x => `time(${x})` };
  return { wrap: x => `CAST(${x} AS ${type})` };
}
const PARTMAP = { YEAR: 'year', YY: 'year', YYYY: 'year', QUARTER: 'quarter', QQ: 'quarter', Q: 'quarter', MONTH: 'month', MM: 'month', M: 'month', DAYOFYEAR: 'dayofyear', DY: 'dayofyear', Y: 'dayofyear', DAY: 'day', DD: 'day', D: 'day', WEEK: 'week', WK: 'week', WW: 'week', WEEKDAY: 'weekday', DW: 'weekday', HOUR: 'hour', HH: 'hour', MINUTE: 'minute', MI: 'minute', N: 'minute', SECOND: 'second', SS: 'second', S: 'second', ISO_WEEK: 'isoweek', ISOWK: 'isoweek', DOW: 'dow', DOY: 'dayofyear', EPOCH: 'epoch', ISODOW: 'isodow', DAYS: 'day', MONTHS: 'month', YEARS: 'year', HOURS: 'hour', MINUTES: 'minute', SECONDS: 'second', WEEKS: 'week', DAYOFWEEK: 'weekday', ISOWEEK: 'isoweek', ISOYEAR: 'isoyear' };
const part = s => { const k = String(s).replace(/^'|'$/g, '').trim().toUpperCase(); return PARTMAP[k] || k.toLowerCase(); };
const asInt = x => `CAST(${x} AS INTEGER)`;

/* MySQL %: ondalık tarafta kesir korunur; iki yan tam sayıysa SQLite'ın kendi işleci kalır */
let MY_OLC = new Map(); // sorgudaki tabloların ondalık sütunları (kullanıcının kurduğu tablolar da); aynı ad iki tabloda farklıysa ölçek bilinmez
function myOlcekKur(sql, db) { MY_OLC = new Map(); PG_KIP = 'mysql'; const g = new Set(); for (const m of sql.matchAll(/(?:\b(?:FROM|JOIN)\s+|,\s*)`?([A-Za-z_]\w*)`?/gi)) { const ad = m[1].toLowerCase(); if (g.has(ad) || g.size > 40) continue; g.add(ad); const t = pgTabloTur(db, ad); if (t) for (const [k, v] of t.olc) if (v !== 't') MY_OLC.set(k, MY_OLC.has(k) && MY_OLC.get(k) !== v ? -1 : v); } }
const myOlcek = k => { k = k.toLowerCase(); return MY_OLC.has(k) ? MY_OLC.get(k) : DEC_SCALE.get(k); };
const myOndalik = x => /\d\.\d/.test(x) || (x.match(/[A-Za-z_]\w*/g) || []).some(k => { const o = myOlcek(k); return o > 0 || o === 'f'; });
const myKalan = (a, b) => myOndalik(a) || myOndalik(b) ? `mykalan_(${a.trim()}, ${b.trim()})` : `((${a}) % (${b}))`;
function revMyIslec(sql) { // a DIV b ve ondalık a % b
  if (!/\bDIV\b|\bMOD\b|%/i.test(sql)) return sql; let T = rt(sql); T.forEach((t, i) => { if (isW(t, 'MOD') && !isP(T[nx(T, i)], '(') && !isP(T[pv(T, i)], '.') && !isP(T[nx(T, i)], ',') && T[nx(T, i)]) T[i] = { k: 'o', v: '%' }; }); for (let g = 0; g < 40; g++) { const i = T.findIndex(t => isW(t, 'DIV') || (isP(t, '%') && !t.gec)); if (i < 0) break; const le = pv(T, i), rs = nx(T, i); if (le < 0 || !T[rs]) break; const ls = primStartBack(T, le), re = primEndFwd(T, isP(T[rs], '-') ? nx(T, rs) : rs), a = txt(T.slice(ls, le + 1)), b = txt(T.slice(rs, re + 1)), div = isW(T[i], 'DIV');
    if (!div && !myOndalik(a) && !myOndalik(b)) { T[i] = Object.assign({}, T[i], { gec: true }); continue; } const gec = T.slice(0, ls), son = T.slice(re + 1); T = [...gec, ...rt(`${div ? 'mytamdiv_' : 'mykalan_'}(${a}, ${b})`), ...son]; } return txt(T);
}
/* PostgreSQL ve SQL Server'da GREATEST / LEAST boş değeri atlar, SQLite'ın max(a, b) işlevi NULL döndürür: her boş değerin yerine öteki değerlerden biri konur (tür korunur) */
const enUcArg = (a, d) => (d === 'pg' || d === 'tsql') && a.length > 1 ? a.map((x, i) => /^\s*(-?\d+(\.\d+)?|'[^']*')\s*$/.test(x) ? x : `COALESCE(${[x, ...a.slice(i + 1), ...a.slice(0, i)].join(', ')})`).join(', ') : a.join(', ');
function revCall(N, a, A, d, ctx) {
  const fnm = { tsql: 1, pg: 1, mysql: 1, oracle: 1 };
  void fnm;
  switch (N) {
    /* ortak (birden fazla lehçede aynı adla) */
    case 'LEFT': return `left_(${a.join(', ')}${d === 'pg' && a.length === 2 ? ', 1' : ''})`; /* 1: PostgreSQL'de eksi sayı öbür uçtan o kadar karakteri atar */
    case 'RIGHT': return `right_(${a.join(', ')}${d === 'pg' && a.length === 2 ? ', 1' : ''})`;
    case 'CHAR_LENGTH': case 'CHARACTER_LENGTH': case 'DATALENGTH': return `length(${a[0]})`;
    case 'LEN': return `len_(${a[0]})`;
    case 'SUBSTRING': {
      const toks = A[0] || []; const fi = toks.findIndex(t => isW(t, 'FROM'));
      if (a.length === 1 && fi >= 0) { const fo = toks.findIndex(t => isW(t, 'FOR')); const s = txt(toks.slice(0, fi)), st = txt(toks.slice(fi + 1, fo < 0 ? toks.length : fo)), ln = fo < 0 ? null : txt(toks.slice(fo + 1)); return `substr(${revInner(s, d, ctx)}, ${revInner(st, d, ctx)}${ln ? ', ' + revInner(ln, d, ctx) : ''})`; }
      return `substr(${a.join(', ')})`;
    }
    case 'POSITION': { const toks = A[0] || []; const ii = toks.findIndex(t => isW(t, 'IN')); if (ii < 0) return null; return `instr(${revInner(txt(toks.slice(ii + 1)), d, ctx)}, ${revInner(txt(toks.slice(0, ii)), d, ctx)})`; }
    case 'STRPOS': return `instr(${a[0]}, ${a[1]})`;
    case 'SUBSTRING_INDEX': return d === 'mysql' && a.length === 3 ? `substring_index_(${a[0]}, ${a[1]}, ${a[2]})` : null;
    case 'INSTR': return a.length > 2 ? `instr4_(${a[0]}, ${a[1]}, ${a[2]}, ${a[3] || 1})` : `instr(${a[0]}, ${a[1]})`;
    case 'NEXT_DAY': return d === 'oracle' ? `next_day_(${a[0]}, ${a[1]})` : null;
    case 'CHARINDEX': return `charindex_(${a.join(', ')})`;
    case 'PATINDEX': return `patindex_(${a.join(', ')})`;
    case 'REPLICATE': case 'REPEAT': return `replicate_(${a.join(', ')})`;
    case 'REVERSE': return `reverse_(${a[0]})`;
    case 'STUFF': return `stuff_(${a.join(', ')})`;
    case 'SPACE': return `replicate_(' ', ${a[0]})`;
    case 'LPAD': return `lpad_(${a.join(', ')})`;
    case 'RPAD': return `rpad_(${a.join(', ')})`;
    case 'INITCAP': return `initcap_(${a[0]})`;
    case 'SPLIT_PART': return `split_part_(${a.join(', ')})`;
    case 'ISNULL': return d === 'mysql' ? `(${a[0]} IS NULL)` : `ifnull(${a[0]}, ${a[1]})`;
    case 'NVL': return `ifnull(${a[0]}, ${a[1]})`;
    case 'NVL2': return `nvl2_(${a.join(', ')})`;
    case 'DECODE': return `decode_(${a.join(', ')})`;
    case 'CHOOSE': return `choose_(${a.join(', ')})`;
    case 'IF': return d === 'mysql' || d === 'bq' ? `iif(${a.join(', ')})` : null;
    case 'CONCAT_WS': if (d === 'pg') return `wsbirlestir_(${a.join(', ')})`; return null;
    case 'CONCAT': if (d === 'mysql') a = a.map(x => { const k = (x.trim().match(/^(?:\w+\.)?(\w+)$/) || [])[1], o = k && myOlcek(k); return o > 0 ? `sayimetin_(${x.trim()}, ${o}, 'mysql')` : x; }); return d === 'mysql' || d === 'bq' ? `mysql_concat_(${a.join(', ')})` : `concat(${a.join(', ')})`;
    case 'GREATEST': return `max(${enUcArg(a, d)})`;
    case 'LEAST': return `min(${enUcArg(a, d)})`;
    case 'MOD': if (d === 'mysql' && a.length === 2) return myKalan(a[0], a[1]); if (d === 'oracle' && a.length === 2) return `oramod_(${a[0]}, ${a[1]})`; /* SQLite % ondalığı atar: MOD(250.50, 7) = 5.5 (kesit-5-05) */ return `((${a[0]}) % (${a[1]}))`;
    case 'CEILING': return `ceil(${a[0]})`;
    case 'SQUARE': return `((${a[0]}) * (${a[0]}))`;
    case 'LOG': if (d === 'pg') return a.length === 1 ? `log10(${a[0]})` : `(ln(${a[1]}) / ln(${a[0]}))`; if (d === 'oracle') return `(ln(${a[1]}) / ln(${a[0]}))`; return a.length === 1 ? `ln(${a[0]})` : (d === 'tsql' || d === 'bq' ? `(ln(${a[0]}) / ln(${a[1]}))` : `(ln(${a[1]}) / ln(${a[0]}))`);
    case 'LN': return `ln(${a[0]})`;
    case 'RAND': return `(abs(random()) % 1000000) / 1000000.0`;
    case 'NEWID': case 'UUID': case 'GEN_RANDOM_UUID': return `newid_()`;
    case 'SOUNDEX': if (d === 'tsql' && a.length === 1) return `tsoundex_(${a[0]})`; return null;
    case 'DIFFERENCE': if (d === 'tsql' && a.length === 2) return `tdifference_(${a[0]}, ${a[1]})`; return null;
    case 'ROUND': if (d === 'oracle' && a.length === 2 && /^'/.test(a[1].trim())) return `round_date_(${a[0]}, ${a[1]})`; if (d === 'pg' && a.length === 1 && pgCiftDuyarlik(A[0])) return `roundeven_(${a[0]})`; /* double precision yarımı en yakın çifte yuvarlar: ROUND(2.5::double precision) = 2 (kesit-04) */ if ((d === 'pg' || d === 'mysql' || d === 'oracle') && a.length >= 1 && a.length <= 2) return `tround_(${a[0]}, ${a[1] || 0})`; /* NUMERIC/DECIMAL yarıda yukarı tam yuvarlar (gerçek sunucuyla doğrulandı) */ if (d === 'tsql' && a.length >= 2) return `(CASE WHEN typeof(${a[0]}) = 'integer' THEN CAST(ROUND(${a[0]}, ${a[1]}) AS INTEGER) ELSE tround_(${a[0]}, ${a[1]}) END)`; return null;
    case 'TRUNC': case 'TRUNCATE': return d === 'oracle' || d === 'pg' || d === 'mysql' ? `trunc_(${a.join(', ')})` : null;
    case 'ISNUMERIC': return `isnumeric_(${a[0]})`;
    case 'QUOTENAME': return `quotename_(${a.join(', ')})`;
    case 'STDEV': return `stddev(${a[0]})`;
    case 'STDEVP': return `stddev_pop(${a[0]})`;
    case 'VAR': return `variance(${a[0]})`;
    case 'VARP': return `var_pop(${a[0]})`;
    case 'STD': return `stddev_pop(${a[0]})`;
    case 'MEDIAN': return `median(${a[0]})`;
    /* tarih */
    case 'GETDATE': case 'SYSDATETIME': case 'NOW': case 'CURRENT_TIMESTAMP': case 'LOCALTIMESTAMP': case 'SYSDATE': case 'GETUTCDATE': return `getdate_()`;
    case 'CURDATE': case 'CURRENT_DATE': return `date(getdate_())`;
    case 'DATEADD': return `dateadd_('${part(a[0])}', ${a[1]}, ${a[2]})`;
    case 'DATEDIFF': return d === 'mysql' ? asInt(`mysql_datediff_(${a[0]}, ${a[1]})`) : asInt(`datediff_('${part(a[0])}', ${a[1]}, ${a[2]})`);
    case 'DATEDIFF_BIG': return asInt(`datediff_('${part(a[0])}', ${a[1]}, ${a[2]})`);
    case 'TIMESTAMPDIFF': return d === 'mysql' ? `mysql_tsdiff_('${part(a[0])}', ${a[1]}, ${a[2]})` : asInt(`datediff_('${part(a[0])}', ${a[1]}, ${a[2]})`);
    case 'DATEPART': return asInt(`datepart_('${part(a[0])}', ${a[1]})`);
    case 'DATENAME': return `datename_('${part(a[0])}', ${a[1]})`;
    case 'DATETRUNC': return `datetrunc_('${part(a[0])}', ${a[1]})`;
    case 'DATE_TRUNC': case 'DATETIME_TRUNC': case 'TIMESTAMP_TRUNC': if (d === 'pg' && /^'[A-Za-z_]+'$/.test(a[0] || '') && part(a[0]) === 'week') return `datetrunc_('isoweek', ${a[1]})`; /* PostgreSQL'de hafta pazartesi başlar (kesit-02) */ return /^'[A-Za-z_]+'$/.test(a[0] || '') ? `datetrunc_(${a[0]}, ${a[1]})` : `datetrunc_('${part(a[1])}', ${a[0]})`;
    case 'DATE_PART': if (d === 'pg' && /^'[A-Za-z_]+'$/.test(a[0] || '') && part(a[0]) === 'week') return asInt(`extract_('isoweek', ${a[1]})`); /* PostgreSQL haftası ISO 8601 haftasıdır (kesit-02) */ return asInt(`extract_(${a[0]}, ${a[1]})`);
    case 'EOMONTH': case 'LAST_DAY': if (d === 'oracle' && N === 'LAST_DAY') return `oralastday_(${a[0]})`; return d === 'bq' ? `eomonth_(${a[0]})` : `eomonth_(${a.join(', ')})`;
    case 'DATEFROMPARTS': case 'MAKE_DATE': return `datefromparts_(${a.join(', ')})`;
    case 'YEAR': return asInt(`datepart_('year', ${a[0]})`);
    case 'MONTH': return asInt(`datepart_('month', ${a[0]})`);
    case 'DAY': case 'DAYOFMONTH': return asInt(`datepart_('day', ${a[0]})`);
    case 'QUARTER': return asInt(`datepart_('quarter', ${a[0]})`);
    case 'DAYOFWEEK': return asInt(`datepart_('weekday', ${a[0]})`);
    case 'WEEKDAY': return asInt(`(datepart_('weekday', ${a[0]}) + 5) % 7`);
    case 'DAYOFYEAR': return asInt(`datepart_('dayofyear', ${a[0]})`);
    case 'HOUR': return asInt(`datepart_('hour', ${a[0]})`);
    case 'MINUTE': return asInt(`datepart_('minute', ${a[0]})`);
    case 'WEEK': case 'WEEKOFYEAR': return asInt(`datepart_('week', ${a[0]})`);
    case 'MONTHNAME': return `datename_('month', ${a[0]})`;
    case 'DAYNAME': return `datename_('weekday', ${a[0]})`;
    case 'FORMAT': if (d === 'pg') return `pgformat_(${a.join(', ')})`; return d === 'bq' ? `printf(${a.join(', ')})` : `format_(${a.join(', ')})`;
    case 'TO_CHAR': if (d === 'pg' && a.length === 2 && /ID|FM/.test(a[1])) return `to_char_(${a.join(', ')}, 1)`; /* ID: ISO haftanın günü */ return `to_char_(${a.join(', ')})`;
    case 'TO_DATE': if ((d === 'pg' || d === 'oracle') && a.length === 2) return `bicimtarih_(${a[0]}, ${a[1]}, '${d}', 0)`; if (d === 'pg') return `pgto_date_(${a.join(', ')})`; return `to_date_(${a.join(', ')})`;
    case 'TO_TIMESTAMP': if (d === 'pg' && a.length === 1) return `datetime(${a[0]}, 'unixepoch')`; if ((d === 'pg' || d === 'oracle') && a.length === 2) return `bicimtarih_(${a[0]}, ${a[1]}, '${d}', 1)`; return null;
    case 'RATIO_TO_REPORT': return null;
    case 'STR': if (d === 'tsql' && a.length <= 3) return `tstr_(${a.join(', ')})`; return null;
    case 'TO_NUMBER': if (d === 'oracle') return `oranum_(${a.join(', ')})`; return `CAST(${a[0]} AS REAL)`;
    case 'DATE_FORMAT': return `date_format_(${a.join(', ')})`;
    case 'REMAINDER': return d === 'oracle' ? `orakalan_(${a.join(', ')})` : null;
    case 'MAKEDATE': return d === 'mysql' ? `makedate_(${a.join(', ')})` : null;
    case 'STR_TO_DATE': if (a.length === 2) return `mystrdate_(${a[0]}, ${a[1]})`; return `to_date_(${a[0]})`;
    case 'ADD_MONTHS': if (d === 'oracle') return `oraaddmonths_(${a[0]}, ${a[1]})`; return `dateadd_('month', ${a[1]}, ${a[0]})`;
    case 'MONTHS_BETWEEN': if (d === 'oracle') return `oramonths_(${a[0]}, ${a[1]})`; return `months_between_(${a[0]}, ${a[1]})`;
    case 'DATE_ADD': case 'ADDDATE': case 'DATE_SUB': case 'SUBDATE': case 'DATETIME_ADD': case 'DATETIME_SUB': case 'TIMESTAMP_ADD': case 'TIMESTAMP_SUB': {
      const toks = A[1] || []; if (isW(toks[0], 'INTERVAL')) { const n = txt(toks.slice(1, toks.length - 1)).trim(); const u = toks[toks.length - 1].u; return `dateadd_('${part(u)}', ${N.includes('SUB') ? '-' : ''}(${revInner(n, d, ctx)}), ${a[0]})`; }
      return `dateadd_('day', ${N.includes('SUB') ? '-' : ''}(${a[1]}), ${a[0]})`;
    }
    case 'EXTRACT': {
      const toks = A[0] || []; const fi = toks.findIndex(t => isW(t, 'FROM')); if (fi < 0) return null;
      let p = part(txt(toks.slice(0, fi)).trim()); const inner = trimT(toks.slice(fi + 1));
      if (p === 'isoyear' && d !== 'pg' && d !== 'bq') return 'NULL'; /* MySQL ve Oracle'da böyle bir alan yok: eski sonuç */
      if (d === 'pg' && p === 'week') p = 'isoweek'; /* PostgreSQL: EXTRACT(WEEK) ISO 8601 haftasıdır; yıl başında 52 ya da 53 olabilir (kesit-02) */
      /* PostgreSQL: iki zaman damgasının farkı aralıktır; EXTRACT(DAY FROM (a - b)) tam günü, HOUR kalan saati verir (kesit-04) */
      if (d === 'pg' && /^(day|hour|minute|second)$/.test(p) && inner.length > 2 && isP(inner[0], '(') && closeP(inner, 0) === inner.length - 1) {
        const body = trimT(inner.slice(1, inner.length - 1)); const parts = pgFarkParca(body) || splitTop(body, '-');
        if (parts.length === 2) { const bt = txt(body).trim();
          if (/^julianday\s*\(/i.test(bt) && /^\s*julianday\s*\(/i.test(txt(parts[1]))) return asInt(`ivpart_('${p}', (${revInner(bt, d, ctx)}))`);
          const tek = x => { const g = trimT(x).filter(sigk); return g.length === 1 && g[0].k === 'n'; };
          if (!tek(parts[0]) && !tek(parts[1]) && trimT(parts[0]).length && trimT(parts[1]).length) return asInt(`ivpart_('${p}', (julianday(${revInner(txt(parts[0]), d, ctx)}) - julianday(${revInner(txt(parts[1]), d, ctx)})))`); } }
      if (p === 'epoch' && /^\(\s*\(?\s*julianday/i.test(txt(inner).trim())) return `(${revInner(txt(inner), d, ctx)} * 86400)`;
      /* PostgreSQL: zaman - takma ad artık pgdsub_(a, b) olarak gelir; saniye farkı eskisi gibi julianday farkından hesaplanır (i145 oturum sayısı) */
      if (p === 'epoch') { const it = inner; const dogrudan = pgFarkParca(it); if (dogrudan) return `((julianday(${revInner(txt(dogrudan[0]), d, ctx)}) - julianday(${revInner(txt(dogrudan[1]), d, ctx)})) * 86400)`; if (isP(it[0], '(')) { const body = trimT(it.slice(1, it.length - 1)); const parts = pgFarkParca(body) || splitTop(body, '-'); if (parts.length === 2) return `((julianday(${revInner(txt(parts[0]), d, ctx)}) - julianday(${revInner(txt(parts[1]), d, ctx)})) * 86400)`; } return `((julianday(${revInner(txt(inner), d, ctx)}) - 2440587.5) * 86400)`; }
      return asInt(`extract_('${p}', ${revInner(txt(inner), d, ctx)})`);
    }
    case 'CAST': case 'TRY_CAST': case 'SAFE_CAST': { const c = castParts(A); if (!c) return null;
      if (d === 'pg' && N === 'CAST' && /^\s*(DATE|TIMESTAMP)\b/i.test(String(c.type))) { const g = trimT(c.xt).filter(sigk); if (g.length === 1 && g[0].k === 's') { const bad = pgGecersizTarih(g[0].v); if (bad) throw bad; } } /* CAST('2024-02-30' AS DATE): PostgreSQL hata verir (kesit-04) */ return revType(c.type, d, N !== 'CAST').wrap(revInner(txt(c.xt), d, ctx)); }
    case 'CONVERT': case 'TRY_CONVERT': {
      if (d === 'mysql') { const c = A[0] ? txt(A[0]) : ''; void c; return null; }
      const type = txt(A[0] || []).trim(); const x = a[1]; const style = a[2];
      if (style && /CHAR/i.test(type)) {
        /* CHAR(7) ile yıl-ay almak gibi: tip biçimden kısaysa SQL Server sonucu keser (26 Aralık 2026) */
        const uz = (/\(\s*(\d+)\s*\)/.exec(type) || [])[1], tam = { 101: 10, 103: 10, 104: 10, 105: 10, 23: 10, 126: 10, 106: 11, 112: 8, 108: 8, 120: 19, 121: 19 }[parseInt(style, 10)];
        return uz && tam && uz < tam ? `substr(convert_style_(${x}, ${style}), 1, ${uz})` : `convert_style_(${x}, ${style})`;
      }
      return revType(type, d, N === 'TRY_CONVERT').wrap(x);
    }
    case 'STRING_AGG': return `string_agg(${a[0]}, ${a[1] || "','"})`;
    case 'GROUP_CONCAT': {
      if (d !== 'mysql') return null;
      /* ORDER BY birden çok sütun içerebilir (a, b): virgülle bölünen argümanları yeniden birleştir */
      const toks = (A || []).reduce((acc, x, i) => i ? acc.concat([{ k: 'p', v: ',' }], x || []) : (x || []).slice(), []); const si = toks.findIndex(t => isW(t, 'SEPARATOR')); const oi = toks.findIndex(t => isW(t, 'ORDER'));
      let x = txt(toks.slice(0, oi >= 0 ? oi : si >= 0 ? si : toks.length)); let ord = oi >= 0 ? ' ' + txt(toks.slice(oi, si >= 0 ? si : toks.length)) : ''; const sep = si >= 0 ? txt(toks.slice(si + 1)).trim() : "','";
      if (/^\s*DISTINCT\b/i.test(x)) return `replace(group_concat(${revInner(x, d, ctx)}${revInner(ord, d, ctx)}), ',', ${sep})`;
      return `group_concat(${revInner(x, d, ctx)}, ${sep}${revInner(ord, d, ctx)})`;
    }
    case 'JSON_VALUE': case 'JSON_EXTRACT': return `json_extract(${a[0]}, ${a[1]})`;
    case 'JSON_UNQUOTE': return a[0];
    case 'JSON_QUERY': return `json_extract(${a[0]}, ${a[1]})`;
    case 'JSON_LENGTH': return `json_array_length(${a.join(', ')})`;
    case 'JSONB_ARRAY_LENGTH': case 'JSON_ARRAY_LENGTH': return `json_array_length(${a[0]})`;
    case 'JSONB_EXTRACT_PATH_TEXT': case 'JSON_EXTRACT_PATH_TEXT': case 'JSONB_EXTRACT_PATH': case 'JSON_EXTRACT_PATH': return `json_extract(${a[0]}, '$.${a.slice(1).map(unq).join('.')}')`;
    case 'JSON_BUILD_OBJECT': return `json_object(${a.join(', ')})`;
    case 'JSON_AGG': case 'JSONB_AGG': case 'JSON_ARRAYAGG': return `json_group_array(${a[0]})`;
    case 'JSON_OBJECT': {
      if (d === 'tsql' || d === 'oracle') { const parts = []; for (const at of A) { const ci = at.findIndex(t => isP(t, ':') || isW(t, 'VALUE')); if (ci < 0) return null; parts.push(revInner(txt(at.slice(0, ci)), d, ctx).trim(), revInner(txt(at.slice(ci + 1)), d, ctx).trim()); } return `json_object(${parts.join(', ')})`; }
      return d === 'mysql' ? `json(myjson_sort_(json_object(${a.join(', ')})))` : `json_object(${a.join(', ')})`; // MySQL JSON nesnesinin anahtarlarını uzunluğa, sonra ikili sıraya göre dizer
    }
    case 'SCOPE_IDENTITY': case 'LAST_INSERT_ID': return `last_insert_rowid()`;
    case 'OBJECT_NAME': return d === 'tsql' ? `(SELECT name FROM sys_objects WHERE object_id = ${a[0]})` : null;
    case 'DB_ID': return d === 'tsql' ? '5' : null;
    case 'OBJECT_ID': { const nm = unq(a[0] || "''").replace(/^tempdb\.\.|^dbo\./i, '').replace(/^#/, 'tmp_'); return `(SELECT 1 FROM sqlite_master WHERE name = '${nm}' UNION SELECT 1 FROM sqlite_temp_master WHERE name = '${nm}')`; }
    case 'ROW_COUNT': return 'changes()';
    case 'ERROR_MESSAGE': case 'ERROR_NUMBER': case 'ERROR_LINE': case 'ERROR_SEVERITY': case 'ERROR_STATE': case 'ERROR_PROCEDURE':
      return ctx && ctx.err ? lit({ ERROR_MESSAGE: ctx.err.message, ERROR_NUMBER: ctx.err.number, ERROR_LINE: 1, ERROR_SEVERITY: ctx.err.severity || 16, ERROR_STATE: 1, ERROR_PROCEDURE: null }[N]) : 'NULL';
    case 'COUNTIF': return `COUNT(CASE WHEN ${a[0]} THEN 1 END)`;
    case 'SAFE_DIVIDE': return `(CASE WHEN (${a[1]}) = 0 THEN NULL ELSE (${a[0]}) * 1.0 / (${a[1]}) END)`;
    case 'DIV': return d === 'bq' ? `CAST((${a[0]}) / (${a[1]}) AS INTEGER)` : null;
    case 'DATE_DIFF': case 'DATETIME_DIFF': case 'TIMESTAMP_DIFF': return asInt(`datediff_('${part(a[2] || 'DAY')}', ${a[1]}, ${a[0]})`);
    case 'FORMAT_DATE': case 'FORMAT_DATETIME': case 'FORMAT_TIMESTAMP': return `bqfmt_(${a[0]}, ${a[1]})`;
    case 'PARSE_DATE': case 'PARSE_DATETIME': case 'PARSE_TIMESTAMP': return `parse_date_(${a[0]}, ${a[1]}, ${N === 'PARSE_DATE' ? 0 : 1}, 0)`;
    case 'SAFE_PARSE_DATE': case 'SAFE_PARSE_DATETIME': return `parse_date_(${a[0]}, ${a[1]}, ${N === 'SAFE_PARSE_DATE' ? 0 : 1}, 1)`;
    case 'DATE': return d === 'bq' && a.length === 3 ? `datefromparts_(${a.join(', ')})` : null;
    case 'DATETIME': case 'TIMESTAMP': return d === 'bq' && a.length === 1 ? `datetime(${a[0]})` : null;
    case 'CURRENT_DATETIME': return 'getdate_()';
    case 'REGEXP_CONTAINS': return `regexp_like(${a[0]}, ${a[1]})`;
    case 'REGEXP_EXTRACT': return `regexp_extract_(${a.join(', ')})`;
    case 'SPLIT': return d === 'bq' ? `(${splitJson(a[0], a[1] || "','")})` : null;
    case 'ARRAY_LENGTH': return d === 'bq' ? `json_array_length(${a[0]})` : null;
    case 'ARRAY_AGG': return d === 'bq' ? `json_group_array(${a.join(', ')})` : null;
    case 'ARRAY_TO_STRING': return `arr_to_str_(${a.join(', ')})`;
    case 'TO_JSON_STRING': return a[0];
    case 'PARSE_JSON': return `json(${a[0]})`;
    case 'JSON_EXTRACT_SCALAR': return `json_extract(${a[0]}, ${a[1]})`;
    case 'STARTS_WITH': return `(substr(${a[0]}, 1, length(${a[1]})) = ${a[1]})`;
    case 'ENDS_WITH': return `(substr(${a[0]}, -length(${a[1]})) = ${a[1]})`;
    case 'CONTAINS_SUBSTR': return `(instr(lower(${a[0]}), lower(${a[1]})) > 0)`;
    case 'APPROX_COUNT_DISTINCT': return `COUNT(DISTINCT ${a[0]})`;
    case 'APPROX_QUANTILES': return `approx_quantiles_(${a.join(', ')})`;
    case 'LOGICAL_AND': return `min(${a[0]})`;
    case 'LOGICAL_OR': return `max(${a[0]})`;
    case 'GENERATE_UUID': return 'newid_()';
    case 'EDIT_DISTANCE': if (d === 'tsql') return `tedit_(${a[0]}, ${a[1]}${a.length > 2 ? ', ' + a[2] : ''})`; return `levenshtein(${a[0]}, ${a[1]})`; // T-SQL: Damerau-Levenshtein (OSA); BigQuery: Levenshtein
    case 'EDIT_DISTANCE_SIMILARITY': return d === 'tsql' && a.length === 2 ? `tedit_sim_(${a[0]}, ${a[1]})` : null;
    case 'JARO_WINKLER_DISTANCE': return d === 'tsql' && a.length === 2 ? `tjw_dist_(${a[0]}, ${a[1]})` : null;
    case 'JARO_WINKLER_SIMILARITY': return d === 'tsql' && a.length === 2 ? `tjw_sim_(${a[0]}, ${a[1]})` : null;
    case 'ISJSON': return `json_valid(${a[0]})`;
    case 'JSON_MODIFY': return `CASE WHEN (${a[2]}) IS NULL THEN json_remove(${a[0]}, ${a[1]}) ELSE json_set(${a[0]}, ${a[1]}, ${a[2]}) END`;
    case 'TRANSLATE': return `translate_(${a[0]}, ${a[1]}, ${a[2]}, ${d === 'tsql' ? 1 : 0})`;
    case 'REGEXP_REPLACE': return d === 'pg' ? `regexp_replace_pg_(${a.join(', ')})` : null;
    case 'REGEXP_LIKE': return d === 'mysql' && a.length === 2 ? `regexp_like(${a[0]}, ${a[1]}, 'i')` : null;
    case 'NEXTVAL': return d === 'pg' ? `seq_next_(${a[0]})` : null;
    case 'CURRVAL': return d === 'pg' ? `seq_curr_(${a[0]})` : null;
    case 'SETVAL': return d === 'pg' ? `seq_set_(${a[0]}, ${a[1]})` : null;
    case 'STRING_SPLIT': return d === 'tsql' ? `json_each(${splitJson(a[0], a[1])})` : null;
    case 'STRING_TO_ARRAY': return d === 'pg' ? `json_each(${splitJson(a[0], a[1])})` : null;
    case 'UNNEST': return d === 'pg' && /^json_each\(/.test(a[0] || '') ? a[0] : null;
    case 'STRING_TO_TABLE': return d === 'pg' ? `json_each(${splitJson(a[0], a[1])})` : null;
    case '@@': return null;
  }
  if (ctx && ctx.udf && ctx.udf[N]) return `${ctx.udf[N].sqlName}(${a.join(', ')})`;
  return null;
}
function splitJson(x, sep) { return `'["' || replace(replace(replace(CAST(${x} AS TEXT), '\\', '\\\\'), '"', '\\"'), ${sep}, '","') || '"]'`; }
function pgFarkParca(toks) { const g = trimT(toks || []); const s = g.filter(sigk); if (s.length < 4 || !(s[0].k === 'w' && String(s[0].v).toLowerCase() === 'pgdsub_')) return null; const a = g.indexOf(s[1]); if (!isP(g[a], '(') || closeP(g, a) !== g.length - 1) return null; const ps = splitTop(g.slice(a + 1, g.length - 1), ','); return ps.length === 2 ? ps : null; }
function pgCiftDuyarlik(toks) { let g = trimT(toks || []); while (g.length && isP(g[0], '-')) g = trimT(g.slice(1)); /* -2.5::float8 = -(2.5::float8) */ const s = g.filter(sigk); if (!s.length || !isW(s[0], 'CAST')) return false; const a = g.indexOf(s[1]); if (!isP(g[a], '(') || closeP(g, a) !== g.length - 1) return false; return /\bAS\s+(DOUBLE\s+PRECISION|FLOAT8|FLOAT4|FLOAT|REAL)\s*\)$/i.test(txt(g).trim()); }
function revInner(sql, d, ctx) { return renderCalls(rt(sql), (N, a, A) => revCall(N, a, A, d, ctx)); }

function revPercentile(sql) { // PERCENTILE_CONT(p) WITHIN GROUP (ORDER BY x) [OVER ()]
  let T = rt(sql);
  for (let g = 0; g < 20; g++) {
    const i = T.findIndex(t => isW(t, 'PERCENTILE_CONT', 'PERCENTILE_DISC', 'STRING_AGG', 'LISTAGG'));
    if (i < 0) break;
    const o = nx(T, i), c = closeP(T, o), w = nx(T, c);
    if (!isW(T[w], 'WITHIN')) { T[i] = Object.assign({}, T[i], { u: T[i].u + '#' }); continue; }
    const g1 = nx(T, w), o2 = nx(T, g1), c2 = closeP(T, o2);
    const ob = txt(T.slice(o2 + 1, c2)).trim(); const x = ob.replace(/^ORDER\s+BY\s+/i, '');
    let end = c2; const ov = nx(T, c2);
    if (isW(T[ov], 'OVER')) { const o3 = nx(T, ov), c3 = closeP(T, o3); if (txt(T.slice(o3 + 1, c3)).trim() !== '') throw new DErr('PERCENTILE_CONT ... OVER (PARTITION BY ...) bu tarayıcı motorunda desteklenmiyor.', 'Grup bazlı medyan için GROUP BY ile birlikte kullanılabilen bir yazım tercih et.'); end = c3; }
    const args = argsOf(T, o, c).map(a => txt(a).trim());
    let rep;
    if (T[i].u === 'STRING_AGG' || T[i].u === 'LISTAGG') rep = `string_agg(${args[0]}, ${args[1] || "','"} ${ob})`;
    else rep = args[0] === '0.5' && T[i].u === 'PERCENTILE_CONT' ? `median(${x})` : `percentile_${T[i].u === 'PERCENTILE_CONT' ? 'cont' : 'disc'}_(${args[0]}, ${x})`;
    T = rt(txt(T.slice(0, i)) + rep + txt(T.slice(end + 1)));
  }
  return txt(T).replace(/(PERCENTILE_CONT|PERCENTILE_DISC|STRING_AGG|LISTAGG)#/g, '$1');
}
function revTop(sql, d, db) {
  let T = rt(sql);
  for (let g = 0; g < 20; g++) {
    const D = depthAt(T);
    let ti = -1; for (let i = 0; i < T.length; i++) if (isW(T[i], 'TOP')) { const p = pv(T, i); if (isW(T[p], 'SELECT', 'DISTINCT', 'ALL')) { ti = i; break; } }
    if (ti < 0) break;
    const dep = D[ti]; let ne = nx(T, ti), nTxt, after;
    if (isP(T[ne], '(')) { const c = closeP(T, ne); nTxt = txt(T.slice(ne + 1, c)); after = c; } else { nTxt = T[ne].v; after = ne; }
    let k = nx(T, after), percent = false, ties = false;
    if (isW(T[k], 'PERCENT')) { percent = true; after = k; k = nx(T, k); }
    if (isW(T[k], 'WITH') && isW(T[nx(T, k)], 'TIES')) { ties = true; after = nx(T, k); }
    // kapsam sonu: aynı derinlikte UNION/; ya da kapanan parantez
    let e = T.length; for (let j = after + 1; j < T.length; j++) { if (D[j] < dep || (D[j] === dep && (isP(T[j], ';') || isW(T[j], 'UNION', 'EXCEPT', 'INTERSECT')))) { e = j; break; } }
    let e2 = e; while (e2 > after && !sigk(T[e2 - 1])) e2--;
    const before = txt(T.slice(0, ti)), body = txt(T.slice(after + 1, e2)), tail = txt(T.slice(e2));
    const nExpr = revInner(nTxt, d);
    if (!percent && !ties) { T = rt(before + body.replace(/^\s+/, ' ').replace(/^ /, '') + ' LIMIT ' + nExpr + tail); continue; }
    // ORDER BY'ı ayır
    const BT = rt(body); const BD = depthAt(BT); let oi = -1; for (let j = 0; j < BT.length; j++) if (BD[j] === 0 && isW(BT[j], 'ORDER') && isW(BT[nx(BT, j)], 'BY')) oi = j;
    const selBody = oi >= 0 ? txt(BT.slice(0, oi)) : body; const ordBy = oi >= 0 ? txt(BT.slice(nx(BT, nx(BT, oi)))) : null;
    const selStart = before.replace(/\s+$/, '');
    if (ties) {
      if (!ordBy) throw new DErr('Msg 1062: The TOP N WITH TIES clause is not allowed without a corresponding ORDER BY clause.', 'WITH TIES için ORDER BY gerekir.');
      const inner = 'SELECT ' + selBody.replace(/^\s*/, '') ;
      // sütun adlarını öğren
      let cols = null; try { const st = db.prepare(revSimple(inner, d)); cols = st.getColumnNames(); st.free(); } catch (er) { cols = null; }
      if (!cols) throw new DErr('TOP WITH TIES bu sorguda çevrilemedi.');
      const fromIdx = (() => { const IT = rt(selBody); const ID = depthAt(IT); for (let j = 0; j < IT.length; j++) if (ID[j] === 0 && isW(IT[j], 'FROM')) return j; return -1; })();
      const IT = rt(selBody); const listTxt = fromIdx >= 0 ? txt(IT.slice(0, fromIdx)) : selBody; const restTxt = fromIdx >= 0 ? txt(IT.slice(fromIdx)) : '';
      const q = `SELECT ${cols.map(c => '"' + c.replace(/"/g, '""') + '"').join(', ')} FROM (SELECT ${listTxt.trim()}, RANK() OVER (ORDER BY ${ordBy.trim()}) AS __rk ${restTxt}) WHERE __rk <= ${nExpr} ORDER BY __rk`;
      const pre = selStart.replace(/SELECT$/i, '').replace(/(DISTINCT|ALL)$/i, '');
      T = rt(pre + q + tail); continue;
    }
    if (percent) {
      const q = `SELECT ${selBody.trim()}${ordBy ? ' ORDER BY ' + ordBy.trim() : ''} LIMIT (SELECT CAST(ceil(COUNT(*) * (${nExpr}) / 100.0) AS INTEGER) FROM (SELECT ${selBody.trim()}))`;
      const pre = selStart.replace(/SELECT$/i, '');
      T = rt(pre + q + tail); continue;
    }
  }
  return txt(T);
}
function revOffsetFetch(sql) {
  let s = sql;
  s = s.replace(/\bOFFSET\s+([^;]+?)\s+ROWS?\s+FETCH\s+(?:NEXT|FIRST)\s+([^;]+?)\s+ROWS?\s+ONLY\b/gi, 'LIMIT $2 OFFSET $1');
  s = s.replace(/\bFETCH\s+(?:FIRST|NEXT)\s+([^;]+?)\s+ROWS?\s+ONLY\b/gi, 'LIMIT $1');
  s = s.replace(/\bOFFSET\s+(\S+)\s+ROWS?\b(?!\s+FETCH)/gi, 'LIMIT -1 OFFSET $1');
  s = s.replace(/\bORDER\s+BY\s+\(\s*SELECT\s+NULL\s*\)/gi, '');
  return s;
}
function revMysqlLimit(sql) { return sql.replace(/\bLIMIT\s+(\d+)\s*,\s*(\d+)/gi, 'LIMIT $2 OFFSET $1'); }
function revRownum(sql) {
  // WHERE ... ROWNUM <= n → LIMIT n (basit durum)
  let T = rt(sql);
  const i = T.findIndex(t => isW(t, 'ROWNUM')); if (i < 0) return sql;
  const op = nx(T, i), nn = nx(T, op);
  if (!(isP(T[op], '<=') || isP(T[op], '<'))) throw new DErr('ROWNUM bu biçimde desteklenmiyor.', 'WHERE ROWNUM <= n veya FETCH FIRST n ROWS ONLY kullan.');
  const n = parseInt(T[nn].v, 10) - (isP(T[op], '<') ? 1 : 0);
  const D = depthAt(T); const dep = D[i];
  const p = pv(T, i); let s0 = i, e0 = nn;
  if (isW(T[p], 'AND')) s0 = p; else if (isW(T[p], 'WHERE')) { const a2 = nx(T, nn); if (isW(T[a2], 'AND')) e0 = a2; else s0 = p; }
  let e = T.length; for (let j = nn + 1; j < T.length; j++) if (D[j] < dep || (D[j] === dep && isP(T[j], ';'))) { e = j; break; }
  let e2 = e; while (e2 > nn && !sigk(T[e2 - 1])) e2--;
  return txt(T.slice(0, s0)) + ' ' + txt(T.slice(e0 + 1, e2)).trim() + ' LIMIT ' + n + txt(T.slice(e2));
}
function revInterval(sql, d) {
  // x + INTERVAL '7 day' | x - INTERVAL '1' MONTH | INTERVAL 7 DAY
  let T = rt(sql);
  for (let g = 0; g < 30; g++) {
    const i = T.findIndex(t => isW(t, 'INTERVAL')); if (i < 0) break;
    const op = pv(T, i); const valI = nx(T, i);
    if (isP(T[op], '*') && T[valI].k === 's') { /* x + (ifade) * INTERVAL '1 hour' */ const me = pv(T, op), ms = primStartBack(T, me), op2 = pv(T, ms); const mv = unq(T[valI].v).trim().match(/^(-?\d+)\s*([A-Za-z]+)$/); if (mv && (isP(T[op2], '+') || isP(T[op2], '-'))) { const le2 = pv(T, op2), ls2 = primStartBack(T, le2); const sg = isP(T[op2], '-') ? '-' : ''; T = rt(txt(T.slice(0, ls2)) + `dateadd_('${part(mv[2])}', ${sg}(${txt(T.slice(ms, me + 1))}) * ${mv[1]}, ${txt(T.slice(ls2, le2 + 1))})` + txt(T.slice(valI + 1))); continue; } }
    if (!(isP(T[op], '+') || isP(T[op], '-'))) { T[i] = Object.assign({}, T[i], { u: 'INTERVAL#' }); continue; }
    let n, u, end = valI;
    if (T[valI].k === 's') { const v = unq(T[valI].v).trim(); const m = v.match(/^(-?\d+)\s*([A-Za-z]+)?$/); if (!m) throw new DErr('INTERVAL biçimi anlaşılamadı: ' + v); n = m[1]; u = m[2]; if (!u) { const un = nx(T, valI); u = T[un].v; end = un; } }
    else { n = T[valI].v; const un = nx(T, valI); u = T[un].v; end = un; }
    const sign = isP(T[op], '-') ? -1 : 1;
    if (!(isP(T[op], '+') || isP(T[op], '-'))) throw new DErr('INTERVAL yalnızca tarih + INTERVAL biçiminde destekleniyor.');
    const le = pv(T, op), ls = primStartBack(T, le);
    const base = txt(T.slice(ls, le + 1));
    /* tarih + INTERVAL '1 day' * n: çarpma toplamadan önce gelir; eskiden dateadd_ sonucu n ile çarpılıyordu (10120, kesit-4-03) */
    let kat = '';
    if (d === 'pg' || d === 'oracle') for (;;) { const c = nx(T, end), r = nx(T, c); if (!(isP(T[c], '*') || isP(T[c], '/')) || !T[r]) break; const eksi = isP(T[r], '-') || isP(T[r], '+'); const re = primEndFwd(T, eksi ? nx(T, r) : r); kat += (isP(T[c], '/') ? ' * 1.0 / (' : ' * (') + txt(T.slice(r, re + 1)) + ')'; end = re; }
    /* çarpan kesirli olabilir (INTERVAL '1 day' * 1.5 = 36 saat): gün ve hafta kesirli gün, saat ve dakika saniye olarak eklenir */
    const br = part(u), sn = sign * parseInt(n, 10), gunK = { day: 1, week: 7 }[br], snK = { hour: 3600, minute: 60 }[br];
    if (kat && gunK) T = rt(txt(T.slice(0, ls)) + `dayaddf_(${sn * gunK}${kat}, ${base})` + txt(T.slice(end + 1)));
    else if (kat && snK) T = rt(txt(T.slice(0, ls)) + `dateadd_('second', ${sn * snK}${kat}, ${base})` + txt(T.slice(end + 1)));
    else T = rt(txt(T.slice(0, ls)) + `dateadd_('${br}', ${sn}${kat}, ${base})` + txt(T.slice(end + 1)));
  }
  return txt(T).replace(/INTERVAL#/g, 'INTERVAL');
}
/* PostgreSQL, WHERE içinde AND ile bağlı koşulları ucuzdan pahalıya sınar (order_qual_clauses); SQLite yazıldığı sırayla. Çevirme hata verebildiği için
   sıra sonucu değiştirir: WHERE x::int > 5 AND x ~ '^[0-9]+$' PostgreSQL'de bozuk satıra takılmaz. Gerçek sunucuyla karşılaştırıldı (1 Ocak 2027).
   Maliyet: işlem ve işlev çağrısı 1, metinden çevirme 2, IS NULL 0; eşitlerde yazılış sırası. OR varsa ve çevirme yoksa dokunulmaz. */
function revPgKosul(sql) {
  if (!/\bWHERE\b/i.test(sql) || !/\bCAST\s*\(/i.test(sql) || !/\bAND\b/i.test(sql)) return sql;
  let T = rt(sql), D = depthAt(T); const SON = ['GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'UNION', 'INTERSECT', 'EXCEPT', 'WINDOW', 'RETURNING', 'FOR', 'LOOP', 'THEN', 'WHEN', 'DO'], DIL = ['IN', 'AND', 'OR', 'NOT', 'CAST', 'AS', 'WHEN', 'THEN', 'ELSE', 'NUMERIC', 'DECIMAL', 'VARCHAR', 'CHAR', 'ANY', 'ALL', 'SOME', 'COALESCE', 'EXISTS'];
  const sabit = (P, i) => { const a = P[nx(P, nx(P, i))]; return !!a && (a.k === 's' || a.k === 'n'); };
  const maliyet = P => { let m = 0; P.forEach((t, i) => {
    if (isW(t, 'SELECT')) m += 1000; else if (isW(t, 'CAST')) m += sabit(P, i) ? 0 : 2; else if (isW(t, 'LIKE', 'ILIKE', 'SIMILAR')) m++; else if (isW(t, 'BETWEEN')) m += 2;
    else if (isW(t, 'IN')) { let n = 1; for (let j = nx(P, i) + 1, d = 1; j < P.length && d; j++) { if (isP(P[j], '(')) d++; else if (isP(P[j], ')')) d--; else if (d === 1 && isP(P[j], ',')) n++; } m += n / 2; }
    else if (t.k === 'o') { const o = P[pv(P, i)]; if (o && o.k !== 'o') m++; } else if (t.k === 'w' && isP(P[nx(P, i)], '(') && !DIL.includes(t.u)) m++; }); return m; };
  for (let w = T.length - 1; w >= 0; w--) {
    if (!isW(T[w], 'WHERE') || isW(T[pv(T, pv(T, w))], 'FILTER')) continue; /* FILTER (WHERE …) sıralanmaz, yazıldığı gibi sınanır */
    let e = w + 1, ara = 0, durum = 0; const kes = [w];
    for (; e < T.length && D[e] >= D[w]; e++) {
      if (D[e] !== D[w]) continue; const t = T[e]; if (isP(t, ';') || (!durum && isW(t, ...SON))) break;
      if (isW(t, 'CASE')) durum++; else if (isW(t, 'END')) durum--; else if (durum) continue; else if (isW(t, 'OR')) { kes.length = 0; break; }
      else if (isW(t, 'BETWEEN')) ara++; else if (isW(t, 'AND')) { if (ara) ara--; else kes.push(e); }
    }
    if (kes.length < 2) continue;
    const P = kes.map((k, i) => T.slice(k + 1, i + 1 < kes.length ? kes[i + 1] : e)); if (!P.some(p => p.some(t => isW(t, 'CAST')))) continue;
    const M = P.map(maliyet), sira = P.map((_, i) => i).sort((a, b) => M[a] - M[b] || a - b); if (sira.every((x, i) => x === i)) continue;
    const ic = sira.map(i => txt(P[i]).trim()); if (ic.some(x => !x)) continue;
    const ayrac = ic.some(x => x.includes('--')) ? '\n' : ' '; T = rt(txt(T.slice(0, w + 1)) + ' ' + ic.join(ayrac + 'AND ') + ayrac + txt(T.slice(e))); D = depthAt(T);
  }
  return txt(T);
}
function revPgCast(sql) { // x::tip → CAST(x AS tip)
  let T = rt(sql);
  for (let g = 0; g < 50; g++) {
    const i = T.findIndex(t => t.k === 'o' && t.v === '::'); if (i < 0) break;
    const le = pv(T, i); let ls = primStartBack(T, le); for (let y = le; isP(T[y], ')') && isW(T[pv(T, openP(T, y))], 'OVER', 'FILTER');) { y = pv(T, pv(T, openP(T, y))); ls = primStartBack(T, y); } /* COUNT(*) FILTER (WHERE …)::numeric da */ /* ROW_NUMBER() OVER (…)::int bütün pencere ifadesini çevirir */
    let te = nx(T, i); if (isP(T[nx(T, te)], '(')) te = closeP(T, nx(T, te));
    if (isW(T[te], 'DOUBLE') && isW(T[nx(T, te)], 'PRECISION')) te = nx(T, te);
    T = rt(txt(T.slice(0, ls)) + 'CAST(' + txt(T.slice(ls, le + 1)) + ' AS ' + txt(T.slice(nx(T, i), te + 1)) + ')' + txt(T.slice(te + 1)));
  }
  return txt(T);
}
/* PostgreSQL: tarih aritmetiği sütunun TÜRÜNE göre çevrilir (27 Aralık 2026, kesit-2-01). Eski kural sütunun ADINA bakıyordu: öğrencinin
   CREATE TABLE izin (baslangic DATE, gun INT) tablosunda baslangic + gun 2029 veriyor, adı 'gun' olan tam sayı sütun da tarih sanılıyordu.
   Tür sırasıyla şuradan gelir: tablo tanımı (PRAGMA table_info), uygulamanın kendi tabloları için SQLP_COLMETA (onlarda tarih TEXT tutulur),
   bu kipte CREATE TABLE AS / CREATE VIEW ile kurulan tablolarda o sorgunun sütun türleri. Alt sorgu, CTE, takma ad, birleşim, CASE ve işlev
   sonucu da bu türlerden hesaplanır. Türü bilinmeyen işlem hiç değiştirilmez; sonraki eski kurallar (revPgDateLit, revDateArith) ona bakar.
   Türler: date, ts (zaman damgası), ivg (gün sayısı olarak hesaplanmış aralık), iv (INTERVAL yazımı), int, numeric, num, str (düz metin sabiti), text, bool, null = bilinmiyor */
let PG_DB = null, PG_KIP = 'pg', PG_DEGIL = new Set();
const PG_KAYIT = new WeakMap(); // db → Map(tablo → sütun türleri): CREATE TABLE AS / VIEW
/* Ad küçültme yalnız A-Z: SQLite ve PostgreSQL adlarda Türkçe harfi olduğu gibi bırakır. JavaScript'in toLowerCase'i Çalışan'ı çalışan yapıyor,
   PRAGMA table_info o adla tabloyu bulamıyordu ve tür okunmuyordu (kesit-4-02) */
const pgKucuk = x => String(x).replace(/[A-Z]+/g, y => y.toLowerCase());
const pgAd = t => pgKucuk(t.k === 'q' ? String(t.v).slice(1, -1).replace(/""/g, '"') : t.v);
function pgTipi(x) {
  const t = String(x || '').trim().toUpperCase();
  if (/^DATE$/.test(t)) return 'date'; if (/^(TIMESTAMP|DATETIME)/.test(t)) return 'ts'; if (/^INTERVAL/.test(t)) return 'iv';
  if (/^(BIG|SMALL|TINY)?(INT|INTEGER|SERIAL)(2|4|8)?$|^BIT$/.test(t)) return 'int'; if (/^(NUMERIC|DECIMAL|DEC|REAL|DOUBLE|FLOAT|MONEY|RATE|COORD)/.test(t)) return 'numeric'; if (/^BOOL/.test(t)) return 'bool';
  return null;
}
const PG_AYIR = new Set(('SELECT DISTINCT ALL AND OR NOT IS ISNULL NOTNULL IN LIKE ILIKE SIMILAR GLOB REGEXP BETWEEN SYMMETRIC EXISTS ANY SOME AS ASC DESC NULLS BY ORDER PARTITION GROUP ROWS RANGE GROUPS PRECEDING FOLLOWING UNBOUNDED ESCAPE WHEN THEN ELSE END FILTER WHERE ON USING FROM COLLATE SET VALUES RETURNING TO LIMIT OFFSET FETCH HAVING WINDOW UNION EXCEPT INTERSECT JOIN LEFT RIGHT FULL INNER OUTER CROSS NATURAL LATERAL OVER WITHIN WITH RECURSIVE FOR CONFLICT DO UPDATE NOTHING BOTH LEADING TRAILING').split(' '));
const PG_BIRIM = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND'];
const PG_AYNI = new Set(['MIN', 'MAX', 'COALESCE', 'GREATEST', 'LEAST', 'NULLIF', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTH_VALUE', 'ANY_VALUE']);
const PG_ISLEV = { MAKE_DATE: 'date', TO_DATE: 'date', DATE: 'date', NOW: 'ts', TO_TIMESTAMP: 'ts', DATE_TRUNC: 'ts', MAKE_TIMESTAMP: 'ts', CLOCK_TIMESTAMP: 'ts', STATEMENT_TIMESTAMP: 'ts', MAKE_INTERVAL: 'iv', AGE: 'iv', JUSTIFY_DAYS: 'iv', JUSTIFY_HOURS: 'iv', COUNT: 'int', ROW_NUMBER: 'int', RANK: 'int', DENSE_RANK: 'int', NTILE: 'int', LENGTH: 'int', CHAR_LENGTH: 'int', POSITION: 'int', STRPOS: 'int', ROUND: 'num', CEIL: 'num', CEILING: 'num', FLOOR: 'num', TRUNC: 'num', SQRT: 'num', POWER: 'num', EXTRACT: 'num', DATE_PART: 'num', RANDOM: 'num', TO_NUMBER: 'num', TO_CHAR: 'text', UPPER: 'text', LOWER: 'text', TRIM: 'text', CONCAT: 'text', SUBSTRING: 'text', REPLACE: 'text', STRING_AGG: 'text' };
const PG_SAYI = new Set(['int', 'num', 'numeric']);
/* SQL Server kipinde aynı çözümleyici yalnız bölme için çalışır: orada işlev sonucu bağımsız değişkenin türündedir (ROUND(tam sayı) tam sayıdır) */
const TS_ISLEV = { COUNT: 'int', COUNT_BIG: 'int', LEN: 'int', DATALENGTH: 'int', DATEDIFF: 'int', DATEPART: 'int', YEAR: 'int', MONTH: 'int', DAY: 'int', CHARINDEX: 'int', ROW_NUMBER: 'int', RANK: 'int', DENSE_RANK: 'int', NTILE: 'int', SQRT: 'num', EXP: 'num', LOG: 'num', LOG10: 'num', RAND: 'num', PERCENT_RANK: 'num', CUME_DIST: 'num' };
const TS_YERLI = /^(COUNT|SUM|MIN|MAX|ROW_NUMBER|RANK|DENSE_RANK|NTILE|COALESCE|ISNULL|NULLIF|IIF|LAG|LEAD|OVER|CASE|WHEN|THEN|ELSE|IN|AND|OR|NOT|BY|SELECT|FROM|WHERE|ON|AS)$/i;
/* Oracle kipi: DATE saat taşır; DATE - DATE kesirli gün sayısıdır, DATE ± sayı DATE'tir (1/24 = 1 saat), TIMESTAMP - TIMESTAMP aralıktır, bölme hep ondalıktır */
const ORA_ISLEV = { TO_DATE: 'date', ADD_MONTHS: 'date', LAST_DAY: 'date', NEXT_DAY: 'date', SYSDATE: 'date', TO_TIMESTAMP: 'ts', NUMTODSINTERVAL: 'iv', NUMTOYMINTERVAL: 'iv', TO_DSINTERVAL: 'iv', TO_YMINTERVAL: 'iv', COUNT: 'num', ROW_NUMBER: 'num', RANK: 'num', DENSE_RANK: 'num', NTILE: 'num', LENGTH: 'num', INSTR: 'num', CEIL: 'num', FLOOR: 'num', SQRT: 'num', POWER: 'num', MOD: 'num', SIGN: 'num', EXTRACT: 'num', MONTHS_BETWEEN: 'num', TO_NUMBER: 'num', TO_CHAR: 'text', UPPER: 'text', LOWER: 'text', TRIM: 'text', CONCAT: 'text', SUBSTR: 'text', REPLACE: 'text', LISTAGG: 'text' };
const TS_AYNI = new Set(['SUM', 'AVG', 'MIN', 'MAX', 'ABS', 'ROUND', 'CEILING', 'FLOOR', 'POWER', 'SIGN', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NULLIF', 'ISNULL']);
/* CASE, COALESCE, UNION gibi birden çok değerin ortak türü: sayılar arasında biri ondalıksa sonuç ondalıktır (0 ile NUMERIC → NUMERIC) */
const pgOrtak = v => { const b = v.filter(x => x && x !== 'str' && x !== 'null'); if (!b.length) return null; if (PG_SAYI.has(b[0]) && b.every(x => PG_SAYI.has(x))) return b.includes('numeric') ? 'numeric' : b.includes('num') ? 'num' : 'int'; return b[0]; };
/* Ondalık ölçek (metne çevirme için): sayı = basamak, 'f' = kayan nokta, 't' = metin, undefined = bilinmiyor. NUMERIC(10,2) sütunu metne 7.50 diye çevrilir, 7.5 diye değil */
function olcekTipi(x) {
  const t = String(x || '').trim().toUpperCase(); let m; if (/^(BIG|SMALL|TINY)?(INT|INTEGER|SERIAL)(2|4|8|64)?$|^BIGINT$|^BIT$/.test(t)) return 0;
  if ((m = t.match(/^(?:NUMERIC|DECIMAL|DEC|NUMBER)\s*\(\s*\d+\s*(?:,\s*(\d+)\s*)?\)$/))) return +(m[1] || 0); if (/^(DECIMAL|DEC|NUMERIC)$/.test(t) && PG_KIP === 'tsql') return 0;
  if (/^(FLOAT|REAL|DOUBLE|BINARY_)/.test(t)) return 'f'; if (/^(SMALL)?MONEY$/.test(t)) return 2; if (/CHAR|TEXT|CLOB|STRING/.test(t)) return 't'; return undefined;
}
const OLC_META = { money: 2, dec: 2, rate: 4, coord: 6, real: 'f' };
/* Sunucunun tarihe çevirdiği öteki yazımlar → ISO. Zaten ISO ise ya da tanınmıyorsa null */
function tarihMetni(v, ts) {
  const x = String(v).trim(); let m; const o = (y, a, g, s) => { const n = new Date(Date.UTC(+y, a - 1, +g)); return a >= 1 && a <= 12 && n.getUTCDate() === +g ? `${y}-${String(a).padStart(2, '0')}-${String(g).padStart(2, '0')}${s || ''}` : null; }, ay = q => MONTHS_EN.findIndex(z => z.toLowerCase() === q.toLowerCase() || z.slice(0, 3).toLowerCase() === q.toLowerCase()) + 1;
  if ((m = x.match(/^(\d{4})(\d{2})(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?$/))) return o(m[1], +m[2], m[3], m[4] ? ' ' + m[4] : ''); if ((m = x.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(\.\d+)?Z?$/))) return m[1] + ' ' + m[2];
  if ((m = x.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})( \d{2}:\d{2}(?::\d{2})?)?$/))) { const z = o(m[1], +m[2], m[3], m[4]); return z === x ? null : z; } if ((m = x.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) return ay(m[1]) ? o(m[3], ay(m[1]), m[2]) : null; if ((m = x.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})$/))) return ay(m[2]) ? o(m[3], ay(m[2]), m[1]) : null;
  if ((m = x.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return o(m[3], +m[1], m[2]); return null;
}
function pgTabloTur(db, ad) { // Map(sütun → tür) ya da null (tablo yok)
  if (!db) return null; let r; try { r = db.exec(`PRAGMA table_info("${ad.replace(/"/g, '""')}")`); } catch (e) { return null; }
  if (!r.length) return null; const meta = root.SQLP_COLMETA && root.SQLP_COLMETA[ad], kayit = PG_KAYIT.has(db) ? PG_KAYIT.get(db).get(ad) : null; const m = new Map(); m.olc = new Map();
  for (const x of r[0].values) { const k = pgKucuk(x[1]); let t = pgTipi(x[2]) || (PG_KIP === 'oracle' && /^(NUMBER|BINARY_(DOUBLE|FLOAT))/i.test(x[2]) ? 'numeric' : null) || (PG_KIP === 'tsql' && /^NUM$/i.test(x[2]) ? 'numeric' : null); /* SELECT INTO ile kurulan tabloda SQLite ondalık türü NUM diye yazar */
    if (!t && kayit) t = kayit.get(k) || null; if (!t && meta) { const c = meta.find(y => String(y[0]).toLowerCase() === k); if (c) t = pgTipi(c[1]); } if (t === 'numeric' && PG_KIP === 'oracle' && /^NUMBER\s*\(\s*\d+\s*(,\s*0\s*)?\)$/i.test(x[2])) t = 'int'; m.set(k, t);
    const mt = meta && meta.find(y => String(y[0]).toLowerCase() === k), o = mt ? (mt[1] in OLC_META ? OLC_META[mt[1]] : /^date/.test(mt[1]) ? undefined : olcekTipi(mt[1])) : t && t !== 'numeric' && t !== 'int' ? undefined : olcekTipi(x[2]); if (o !== undefined && !(o === 't' && t)) m.olc.set(k, o); }
  return m;
}
function revPgTur(sql, kip) {
  PG_KIP = kip || 'pg'; const TS = PG_KIP === 'tsql', ORA = PG_KIP === 'oracle';
  PG_DEGIL = new Set(); const bozukTarih = (sql.match(/'\d{4}-\d{1,2}-\d{1,2}[^']*'/g) || []).some(x => pgGecersizTarih(x));
  if (bozukTarih) { /* takvimde olmayan tarih sabiti: karşılaştırıldığı sütuna bakılır */ } else if (TS ? !/[/%]|'(\d{8}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}T|\d{4}[-/.]\d[-/.]|\d{4}[-/.]\d\d[-/.]\d'|\d{4}[/.]|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2}[/ -]([A-Za-z]{3,9}|\d{1,2})[/ -])|[=<>]\s*\d{4}\s*-|\b(CAST|CONVERT|CONCAT|CONCAT_WS|SUM|AVG)\s*\(/i.test(sql) : !/[-+/%*]|\|\||[=<>]\s*'\D*'|'(\d{8}|\d{4}[-/.]|[A-Za-z]{3,9}\.? \d|\d{1,2}[/ -])|:\d\d'|\b(ROUND|EXTRACT|AGE|DATE_PART|INTERVAL|SUM|AVG|MOD|CONCAT|CONCAT_WS|CAST|NUMTODSINTERVAL)\b/i.test(sql) && !/^\s*(CREATE|ALTER)\b/i.test(sql)) return sql;
  const T = rt(sql), N = T.length, tarih = new Set(), degil = new Set(), onbellek = new Map();
  const raw = (a, b) => txt(T.slice(a, b)); const sg = (i, b) => { while (i < b && !sigk(T[i])) i++; return i; };
  const son = (a, b) => { while (b > a && !sigk(T[b - 1])) b--; return b; };
  const op = (i, v) => !!T[i] && (T[i].k !== 'w' && T[i].k !== 's' && T[i].k !== 'q') && T[i].v === v;
  const kap = (i, b) => { const c = closeP(T, i); if (c >= b) throw new Error('parantez'); return c; };
  const isT = t => t === 'date' || t === 'ts', kimlik = t => !!t && (t.k === 'q' || (t.k === 'w' && (!PG_AYIR.has(t.u) || (TS && t.u === 'ISNULL')) && !(ORA && t.u === 'MINUS')));
  const sorguMu = (a, b) => { let i = sg(a, b); while (i < b && isP(T[i], '(')) { const z = sg(kap(i, b) + 1, b); if (z < b && !isW(T[z], 'UNION', 'EXCEPT', 'INTERSECT', 'MINUS', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH')) return false; /* ((SELECT …) - x): sorgu değil, ifade */ b = Math.min(b, z < b ? b : z); i = sg(i + 1, b); } return i < b && isW(T[i], 'SELECT', 'WITH', 'VALUES'); };
  const bol = (a, b) => { const o = []; let s = a; for (let i = a; i < b; i++) { if (isP(T[i], '(')) i = kap(i, b); else if (isP(T[i], ',')) { o.push([s, i]); s = i + 1; } } o.push([s, b]); return o; };
  const ust = (a, b, ...ws) => { for (let i = a; i < b; i++) { if (isP(T[i], '(')) i = kap(i, b); else if (isW(T[i], ...ws)) return i; } return b; };
  const tablo = (ad, cte) => { if (cte.has(ad)) return cte.get(ad); if (!onbellek.has(ad)) onbellek.set(ad, pgTabloTur(PG_DB, ad)); return onbellek.get(ad); };
  function coz(S, kol, nit) { // sütunun türü; bilinmiyorsa null
    for (let s = S; s; s = s.ust) {
      if (nit) { const x = s.ogeler.find(o => o.ad === nit); if (x) return x.kol && x.kol.get(kol) || null; continue; }
      const x = s.ogeler.find(o => o.kol && o.kol.has(kol)); if (x) return x.kol.get(kol) || null;
      if (s.ogeler.some(o => !o.kol || o.kol.acik)) return null;
    }
    return null;
  }
  function cozO(S, kol, nit) { // sütunun ölçeği
    for (let s = S; s; s = s.ust) { if (nit) { const x = s.ogeler.find(o => o.ad === nit); if (x) return x.kol && x.kol.olc ? x.kol.olc.get(kol) : undefined; continue; }
      const x = s.ogeler.find(o => o.kol && o.kol.has(kol)); if (x) return x.kol.olc ? x.kol.olc.get(kol) : undefined; if (s.ogeler.some(o => !o.kol || o.kol.acik)) return undefined; } return undefined;
  }
  const saatK = new Set();
  const olcAyni = v => v.length && v.every(x => x === v[0]) ? v[0] : undefined;
  /* Sayının metne çevrilmiş hâli: ölçek biliniyorsa sunucunun yazımı, bilinmiyorsa eskisi gibi */
  const metne = r => { if (r.olc === undefined || r.olc === 't' || (r.ty === 'int' && r.olc === 0)) { if (ORA && (r.ty === 'num' || r.ty === 'numeric')) return `sayimetin_(${r.t.trim()}, -1, 'oracle')`; return r.t; } return `sayimetin_(${r.t.trim()}, ${r.olc === 'f' || ORA ? -1 : r.olc}, '${PG_KIP}')`; };
  const TARIH_SOZ = /^'\s*(today|now|yesterday|tomorrow|epoch|-?infinity)\s*'$/i;
  function tarihDenetle(v) { // tarih sütunuyla karşılaştırılan metin sabiti
    const g = pgGecersizTarih(v); if (!g && !(PG_KIP === 'pg' && !/\d/.test(v) && !TARIH_SOZ.test(v))) return; const d = String(v).slice(1, -1);
    if (TS) throw new DErr('Msg 241, Level 16, State 1: Conversion failed when converting date and/or time from character string.', "'" + d + "' takvimde olmayan bir tarih.");
    if (ORA) throw new DErr(+d.split('-')[1] > 12 || +d.split('-')[1] < 1 ? 'ORA-01843: not a valid month' : 'ORA-01839: date not valid for month specified', "'" + d + "' takvimde olmayan bir tarih."); throw g || new DErr('ERROR: invalid input syntax for type date: "' + d + '"', 'Tarih sütunu yalnız tarihle karşılaştırılır; değeri YYYY-AA-GG biçiminde yaz.');
  }
  function ifadeler(a, b, S) { // bir ya da çok ifade ve aralarındaki sözcükler
    let out = '', i = a, n = 0, ty = null, ayr = null, birlesti = false, tek1 = null; const og = []; /* öğeler: {r, bas (çıktıdaki yeri), once (önceki ayırıcı)} */ let ara = '';
    while (i < b) {
      const k = sg(i, b); out += raw(i, k); if (k >= b) break; const t = T[k];
      if (t.k === 's' || t.k === 'n' || kimlik(t) || isP(t, '(') || ((op(k, '-') || op(k, '+')) && sg(k + 1, b) < b)) { const r = topla(k, b, S); if (r.e > b) throw new Error('sınır aşıldı'); /* parça kendi sınırının dışını okuduysa çeviri yapılmaz: metin iki kez yazılırdı (kesit-5-01) */ /* PostgreSQL'de || aritmetikten SONRA gelir: 7 / 2 || ' koli' = '3 koli'. SQLite'ta || en önce gelir, 2 || ' koli' sayıya çevrilir ve metin kaybolurdu (kesit-5-02) */
        const kom = r.kar && !TS && (ORA && birlesti ? !r.top : op(sg(r.e, b), '||') || birlesti); /* Oracle'da || ile + aynı öncelikte, soldan sağa: 'a' || n * 2 sarılır, 'a' || n + 1 sarılmaz */ const yanda = !TS && (op(sg(r.e, b), '||') || birlesti) && !(ORA && birlesti && r.top); const mt = yanda && r.ty !== 'str' ? metne(r) : r.t; const yaz = mt !== r.t ? mt : kom ? '(' + r.t + ')' : r.t; og.push({ r, bas: out.length, boy: yaz.length, once: ara }); ara = ''; out += yaz; i = r.e; n++; ty = r.ty; tek1 = r; birlesti = false; }
      else if (isW(t, 'LEFT', 'RIGHT') && isP(T[sg(k + 1, b)], '(')) { const o = sg(k + 1, b), c = kap(o, b); out += raw(k, o + 1) + ifadeler(o + 1, c, S).t + ')'; i = c + 1; n++; ty = 'text'; }
      else { out += tv(t); ara += ' ' + (t.u || t.v); i = k + 1; birlesti = t.v === '||'; ayr = t.v === '||' ? 'text' : /^(=|<|>|<=|>=|<>|!=)$/.test(t.v) || isW(t, 'AND', 'OR', 'NOT', 'IS', 'IN', 'LIKE', 'BETWEEN', 'EXISTS') ? 'bool' : ayr || 'x'; }
    }
    /* karşılaştırmalar: aralık > INTERVAL '1 hour' iki tarafta gün sayısına çevrilir; tarih = 'takvimde olmayan tarih' hata verir */
    const KAR = /^ (=|<|>|<=|>=|<>|!=|(NOT )?BETWEEN|(NOT )?IN|AND)$/; const deg = [];
    for (let z = 1; z < og.length; z++) { const y = og[z]; if (!KAR.test(y.once)) continue; let w = z - 1; while (w > 0 && / AND$/.test(og[w + 1].once) && KAR.test(og[w].once) && (og[w].r.ty === 'str' || og[w].r.ty === 'iv')) w--; const x = og[w];
      if (y.once === ' AND' && w === z - 1) continue; if (/\|\|/.test(x.once) || (og[z + 1] && /^ \|\|/.test(og[z + 1].once))) continue; /* 'a' || b = c || 'd': iki yan da birleşik */ if (isT(x.r.ty) && y.r.liste) y.r.liste.forEach(q => { if (q.ty === 'str') tarihDenetle(q.t.trim()); }); else if (isT(x.r.ty) && y.r.ty === 'str') tarihDenetle(y.r.t); if (isT(y.r.ty) && x.r.ty === 'str') tarihDenetle(x.r.t);
      const sn = q => q.r.ty === 'ivg' ? `ROUND((${q.r.t.trim()}) * 86400, 3)` : q.r.iv ? `ivsn_(${q.r.iv})` : null, koy = (q, m) => { if (!deg.some(w2 => w2[0] === q)) deg.push([q, m]); };
      if (x.r.ty === 'ivg' && y.r.ty === 'str' && !TS) { const v = ivOku(unq(y.r.t.trim())); if (v) { koy(x, sn(x)); koy(y, `ivsn_('${v}')`); } else throw new DErr(ORA ? 'ORA-01867: the interval is invalid' : `ERROR: invalid input syntax for type interval: ${y.r.t.trim().replace(/^'|'$/g, '"')}`, "İki zaman farkı bir süreyle karşılaştırılır: INTERVAL '15 minutes' gibi yaz."); }
      else if (x.r.ty === 'ivg' && y.r.liste && y.r.liste.every(q => q.iv)) { koy(x, sn(x)); koy(y, '(' + y.r.liste.map(q => `ivsn_(${q.iv})`).join(', ') + ')'); }
      else if ((x.r.ty === 'ivg' || x.r.iv) && (y.r.ty === 'ivg' || y.r.iv)) { koy(x, sn(x)); koy(y, sn(y)); }
      /* tarih sütunu = metin sabiti: PostgreSQL ve SQL Server '20240201', 'Mar 1 2024', '2024-2-28' yazımlarını da tarihe çevirir */
      for (const [u, v] of [[x, y], [y, x]]) if (!ORA) { if (isT(u.r.ty) && v.r.ty === 'str') { const m = tarihMetni(unq(v.r.t.trim()), TS); if (m) koy(v, `'${m}'`); } else if (isT(u.r.ty) && v.r.liste) { let ch = false; const l = v.r.liste.map(q => { const m = q.ty === 'str' ? tarihMetni(unq(q.t.trim()), TS) : null; if (m) ch = true; return m ? `'${m}'` : q.t.trim(); }); if (ch) koy(v, '(' + l.join(', ') + ')'); } else if (u.r.saat && v.r.ty === 'str' && /^'\s*\d{1,2}:\d{2}(:\d{2})?\s*'$/.test(v.r.t.trim())) koy(v, `'${unq(v.r.t.trim()).trim().split(':').concat('00').slice(0, 3).map(q => q.padStart(2, '0')).join(':')}'`); }
      if (/^ (=|<|>|<=|>=|<>|!=|(NOT )?BETWEEN)$/.test(y.once)) for (const [u, v] of [[x, y], [y, x]]) if (u.r.ty === 'date' && v.r.ty === 'int' && /^[\d\s()+-]+$/.test(v.r.t)) throw new DErr(TS ? 'Msg 206, Level 16, State 2: Operand type clash: date is incompatible with int' : ORA ? 'ORA-00932: inconsistent datatypes: expected DATE got NUMBER' : `ERROR: operator does not exist: date ${y.once.trim().toLowerCase()} integer`, `Tarihi tek tırnak içinde yaz: '2024-01-01'. Tırnaksız 2024-01-01 bir çıkarma işlemidir, sonucu 2022 sayısıdır.`); }
    deg.sort((p, q) => q[0].bas - p[0].bas).forEach(([y, m]) => { out = out.slice(0, y.bas) + m + out.slice(y.bas + y.boy); });
    const tekil = n === 1 && !ayr && og.length === 1; return { t: out, ty: n === 1 && !ayr ? ty : ayr === 'text' || ayr === 'bool' ? ayr : null, olc: tekil ? tek1.olc : undefined, saat: tekil ? tek1.saat : undefined, iv: tekil ? tek1.iv : undefined, yas: tekil ? tek1.yas : undefined };
  }
  function topla(k, b, S) {
    let A = carp(k, b, S);
    for (;;) { const j = sg(A.e, b); if (j >= b || !(op(j, '-') || op(j, '+'))) return A; const m = sg(j + 1, b); if (m >= b) return A; const B = carp(m, b, S); A = birles(A, raw(A.e, j), T[j].v, raw(j + 1, m), B); A.kar = A.top = true; }
  }
  function birles(A, w1, o, w2, B) {
    let L = A.ty, R = B.ty; const sO = x => typeof x === 'number', olc = A.olc === 'f' || B.olc === 'f' ? 'f' : sO(A.olc) && sO(B.olc) ? Math.max(A.olc, B.olc) : undefined; const e = B.e, duz = ty => ({ t: A.t + w1 + o + w2 + B.t, ty, e, olc: PG_SAYI.has(ty) ? olc : undefined });
    /* INTERVAL: tek birimli yazım eski kuralla çevrilir; bileşik ('2 months 3 days'), make_interval, ::interval, NUMTODSINTERVAL ve ayraçlı aralık çalışırken hesaplanır */
    if (!TS && B.iv && !B.basit && (isT(L) || L === null)) return { t: `ivekle_(${A.t.trim()}, ${B.iv}, ${o === '-' ? -1 : 1})`, ty: isT(L) && ORA ? L : 'ts', e };
    if (!TS && A.iv && o === '+' && (isT(R) || R === null) && !B.iv) return { t: `ivekle_(${B.t.trim()}, ${A.iv}, 1)`, ty: isT(R) && ORA ? R : 'ts', e };
    if (!TS && A.iv && B.iv) return { t: A.t + w1 + o + w2 + B.t, ty: 'iv', e, iv: `ivtop_(${A.iv}, ${B.iv}, ${o === '-' ? -1 : 1})` };
    if (!TS && L === 'ivg' && B.iv) return { t: `(${A.t} ${o} ivgun_(${B.iv}))`, ty: 'ivg', e };
    if (!TS && A.olc === 't' && B.olc === 't') { if (ORA) return { t: `(oranum_(${A.t.trim()}) ${o} oranum_(${B.t.trim()}))`, ty: 'num', e }; throw new DErr(`ERROR: operator does not exist: character varying ${o} character varying`, 'Metin birleştirmek için || kullan: ad || \' \' || soyad. Sayı içeriyorsa ::numeric ile çevir.'); }
    if (o === '+' && isT(L) && isT(R) && !TS) throw new DErr(ORA ? 'ORA-00975: date + date not allowed' : `ERROR: operator does not exist: ${L === 'date' ? 'date' : 'timestamp without time zone'} + ${R === 'date' ? 'date' : 'timestamp without time zone'}`, 'İki tarih toplanmaz. Aradaki gün sayısı için çıkar, ileri gitmek için gün sayısı ya da INTERVAL ekle.'); if (TS) return duz(PG_SAYI.has(L) && PG_SAYI.has(R) ? pgOrtak([L, R]) : null);
    if (ORA) {
      const sayi = x => PG_SAYI.has(x), cagri = ty => ({ t: `oratarih_(${A.t}, ${B.t}, ${o === '-' ? -1 : 1})`, ty, e });
      if (isT(A.ty) && isT(B.ty) && o === '-') return { t: `oratarih_(${A.t}, ${B.t}, -1, 1)`, ty: A.ty === 'ts' || B.ty === 'ts' ? 'ivg' : 'num', e };
      if (isT(A.ty) && sayi(B.ty)) return cagri('date'); if (sayi(A.ty) && isT(B.ty) && o === '+') return cagri('date');
      if (isT(A.ty) && B.ty === 'iv' || A.ty === 'iv' && isT(B.ty) && o === '+') return duz(A.ty === 'iv' ? B.ty : A.ty);
      if (isT(A.ty) && B.ty === 'ivg') return cagri(A.ty); if (A.ty === 'ivg' && isT(B.ty) && o === '+') return cagri(B.ty);
      /* öteki tarafın türü bilinmiyor: çalışırken değere bakılır (tarihse gün farkı, sayıysa gün ekleme) */
      if (isT(A.ty) && B.ty === null || isT(B.ty) && A.ty === null) return cagri(o === '+' ? 'date' : null);
      if (sayi(A.ty) && sayi(B.ty) && /^\s*TRUNC\s*\(/i.test(A.t)) return cagri('num'); /* TRUNC(sayı) - 1: sonraki eski kural TRUNC'u ada bakıp tarih sanıyordu */
      if (A.ty === 'ivg' && B.ty === 'ivg') return duz('ivg'); return duz(sayi(A.ty) && sayi(B.ty) ? 'num' : null);
    } if (L === 'str' && isT(R) && o === '-') L = R; if (R === 'str' && isT(L) && o === '-') R = L;
    if (L === 'date' && R === 'numeric') throw new DErr('ERROR: operator does not exist: date ' + o + ' numeric', 'PostgreSQL tarihe yalnız tam sayı (gün) ekler ya da çıkarır. Ondalık değeri ::int ile çevir ya da INTERVAL kullan.');
    if (o === '-') {
      if (L === 'date' && R === 'date') return { t: A.ty === 'str' || B.ty === 'str' ? `CAST(pgdsub_(${A.t}, ${B.t}) AS INTEGER)` : `CAST(julianday(${A.t}) - julianday(${B.t}) AS INTEGER)`, ty: 'int', e }; /* gün sayısı tam sayıdır: (tarih - tarih) / 7 tam bölünür */
      if (isT(L) && isT(R)) return { t: `(ROUND((julianday(${A.t}) - julianday(${B.t})) * 86400, 3) / 86400.0)`, ty: 'ivg', e }; /* saniyeye oturtulur: 15 dakika her satırda aynı değerdir, eşitlik ve gruplama kaymaz (rövanş B) */
    }
    if (isT(L) && R === 'iv') return duz('ts'); if (L === 'iv' && isT(R)) return duz(o === '+' ? 'ts' : null);
    if (isT(L) && R === 'ivg') return { t: `dayaddf_(${o === '-' ? '-' : ''}(${B.t}), ${A.t})`, ty: 'ts', e }; if (L === 'ivg' && isT(R) && o === '+') return { t: `dayaddf_(${A.t}, ${B.t})`, ty: 'ts', e };
    if (isT(L) && R !== 'str' && R !== 'text' && R !== 'bool') return { t: `${o === '-' ? 'pgdsub_' : 'pgdadd_'}(${A.t}, ${B.t})`, ty: PG_SAYI.has(R) || o === '+' ? L : null, e };
    if (isT(R) && (o === '+' ? PG_SAYI.has(L) || L === null : L === null)) return { t: `${o === '-' ? 'pgdsub_' : 'pgdadd_'}(${A.t}, ${B.t})`, ty: o === '+' ? R : null, e };
    if (L === 'ivg' && R === 'ivg') return duz('ivg'); if (L === 'iv' && R === 'iv') return duz('iv');
    if (PG_SAYI.has(L) && PG_SAYI.has(R)) return duz(L === 'numeric' || R === 'numeric' ? 'numeric' : L === 'int' && R === 'int' ? 'int' : 'num');
    return duz(null);
  }
  function carp(k, b, S) {
    if (op(k, '-') || op(k, '+')) { const m = sg(k + 1, b), r = carp(m, b, S); return { kar: true, t: raw(k, m) + r.t, ty: PG_SAYI.has(r.ty) || r.ty === 'ivg' ? r.ty : r.iv ? 'iv' : null, e: r.e, olc: PG_SAYI.has(r.ty) ? r.olc : undefined, iv: r.iv && op(k, '-') ? `ivcarp_(${r.iv}, -1)` : r.iv }; }
    let A = birincil(k, b, S);
    for (;;) { const j = sg(A.e, b); if (j >= b || !(op(j, '*') || op(j, '/') || op(j, '%'))) return A; const m = sg(j + 1, b); if (m >= b) return A;
      const B = op(m, '-') || op(m, '+') ? carp(m, b, S) : birincil(m, b, S), L = A.ty, R = B.ty;
      /* NUMERIC / tam sayı ondalık bölmedir. SQLite 500000.00 değerini tam sayı saklar ve 500000 / 12 bölmesini keser (41666); bir taraf
         ondalık türdeyse bölme ondalık yapılır, tam sayı / tam sayı olduğu gibi kalır (kesit-4-01) */
      const ondalik = !ORA && op(j, '/') && [L, R].some(x => x === 'numeric' || x === 'num') && ![A.t, B.t].some(x => /^\s*\d*\.\d*\s*$/.test(x));
      /* SQL Server: LEN, POWER, CONVERT(INT, …) gibi sonucu tam sayı olan işlevler burada JavaScript'te hesaplanır ve ondalık döner; SQLite'ta x | 0 tam sayıya çevirir, NULL kalır (kesit-5-06) */
      const tam = TS && op(j, '/') && L === 'int' && R === 'int' ? x => { const f = x.match(/\b\w+(?=\s*\()/g) || []; return f.some(y => !TS_YERLI.test(y)) ? `((${x.trim()}) | 0)` : x; } : x => x;
      if (!TS && ((isT(L) && PG_SAYI.has(R)) || (isT(R) && PG_SAYI.has(L)))) throw new DErr(ORA ? 'ORA-00932: inconsistent datatypes: expected NUMBER got DATE' : `ERROR: operator does not exist: ${L === 'date' ? 'date' : isT(L) ? 'timestamp without time zone' : L === 'int' ? 'integer' : 'numeric'} ${T[j].v} ${R === 'date' ? 'date' : isT(R) ? 'timestamp without time zone' : R === 'int' ? 'integer' : 'numeric'}`, 'Tarih çarpılmaz ve bölünmez. Gün eklemek için +, iki tarih arasındaki gün için - kullan.');
      if (!TS && (A.iv || B.iv) && !op(j, '%') && !(B.iv && op(j, '/'))) { const V = A.iv ? A : B, C = A.iv ? B : A, gunlu = V.birim && /^(day|week|hour|minute|second)$/.test(V.birim);
        A = { kar: true, t: A.t + raw(A.e, j) + T[j].v + raw(j + 1, m) + B.t, e: B.e, ty: 'iv', iv: `ivcarp_(${V.iv}, ${op(j, '/') ? '1.0 / ' : ''}(${C.t.trim()}))`, birim: V.birim, basit: V.basit && (gunlu || (C.ty === 'int' && op(j, '*'))) && (A.iv ? V.basit !== 'son' : !A.kar && V.icinde) ? (A.iv ? true : 'son') : false }; continue; }
      /* NUMERIC % n ondalığı korur; SQLite % iki tarafı tam sayıya çevirir */
      if (!ORA && op(j, '%') && [L, R].some(x => x === 'numeric' || x === 'num') && [L, R].every(x => PG_SAYI.has(x))) { A = { kar: true, t: `kalan_(${A.t.trim()}, ${B.t.trim()})`, e: B.e, ty: L === 'num' || R === 'num' ? 'num' : 'numeric', olc: typeof A.olc === 'number' && typeof B.olc === 'number' ? Math.max(A.olc, B.olc) : undefined }; continue; }
      const oC = op(j, '*') ? (A.olc === 'f' || B.olc === 'f' ? 'f' : typeof A.olc === 'number' && typeof B.olc === 'number' ? A.olc + B.olc : undefined) : op(j, '%') && L === 'int' && R === 'int' ? 0 : op(j, '/') && (A.olc === 'f' || B.olc === 'f') ? 'f' : op(j, '/') && L === 'int' && R === 'int' && !ORA ? 0 : undefined;
      A = { olc: oC, kar: true, t: tam(A.t) + raw(A.e, j) + (ondalik ? '* 1.0 /' : T[j].v) + raw(j + 1, m) + tam(B.t), e: B.e, ty: ORA && PG_SAYI.has(L) && PG_SAYI.has(R) ? 'num' : L === 'ivg' || R === 'ivg' ? 'ivg' : L === 'iv' || R === 'iv' ? 'iv' : PG_SAYI.has(L) && PG_SAYI.has(R) ? (L === 'numeric' || R === 'numeric' ? 'numeric' : L === 'int' && R === 'int' ? 'int' : 'num') : null }; }
  }
  function sonek(r, b) { // AT TIME ZONE '…'
    const j = sg(r.e, b); if (isW(T[j], 'AT') && isW(T[sg(j + 1, b)], 'TIME')) { const z = sg(sg(sg(j + 1, b) + 1, b) + 1, b); if (z < b) return { t: r.t + raw(r.e, z + 1), ty: 'ts', e: z + 1 }; } return r;
  }
  function birincil(k, b, S) { return sonek(birincil0(k, b, S), b); }
  function birincil0(k, b, S) {
    const t = T[k], k2 = sg(k + 1, b);
    if (isP(t, '(')) { const c = kap(k, b); if (sorguMu(k + 1, c)) { const q = sorgu(k + 1, c, S, S.cte); return { t: '(' + q.t + ')', ty: q.kol && q.kol.size === 1 ? [...q.kol.values()][0] : null, e: c + 1, olc: q.kol && q.kol.size === 1 && q.kol.olc ? [...q.kol.olc.values()][0] : undefined }; }
      const ps = bol(k + 1, c).map(([x, y]) => ifadeler(x, y, S)); return Object.assign({ t: '(' + ps.map(x => x.t).join(',') + ')', ty: ps.length === 1 ? ps[0].ty : null, e: c + 1 }, ps.length === 1 ? { olc: ps[0].olc, iv: ps[0].iv, yas: ps[0].yas, liste: ps } : { liste: ps }); }
    if (t.k === 's') return { t: tv(t), ty: 'str', e: k + 1 };
    if (t.k === 'n') return { t: tv(t), ty: /^\d+$/.test(t.v) ? 'int' : 'numeric', e: k + 1, olc: /^\d+$/.test(t.v) ? 0 : /^\d*\.\d*$/.test(t.v) ? t.v.split('.')[1].length : undefined };
    if (t.k === 'w') {
      const sab = k2 < b && T[k2].k === 's';
      if (sab && (t.u === 'DATE' || t.u === 'TIMESTAMP' || t.u === 'TIMESTAMPTZ')) return { t: raw(k, k2 + 1), ty: t.u === 'DATE' ? 'date' : 'ts', e: k2 + 1 };
      if (t.u === 'INTERVAL' && sab) { let s2 = k2; const u = sg(k2 + 1, b); if (u < b && isW(T[u], ...PG_BIRIM)) { s2 = u; const to = sg(u + 1, b), v = sg(to + 1, b); if (v < b && isW(T[to], 'TO') && isW(T[v], ...PG_BIRIM)) s2 = v; }
        const br = raw(k2 + 1, s2 + 1).trim().toUpperCase().replace(/\s+/g, ' '), ic = unq(T[k2].v).trim(), z = br && !/ TO /.test(br) && /^[-+]?\d+(\.\d+)?$/.test(ic) ? ivOku(ic + ' ' + br) : br ? ivOku(ic, br) : ivOku(ic), sm = ic.match(/^-?\d+\s*(years?|months?|weeks?|days?|hours?|minutes?|seconds?)$/i), bs = br ? /^-?\d+$/.test(ic) && !/ TO /.test(br) : !!sm; if (PG_KIP === 'oracle' && !br) throw new DErr('ORA-30089: missing or invalid <datetime field>', "Oracle'da birim tırnağın dışındadır: INTERVAL '3' DAY.");
        if (!z && PG_KIP === 'pg' && !/^P/i.test(ic)) throw new DErr(`ERROR: invalid input syntax for type interval: "${ic}"`, "INTERVAL '3 days', '2 months 3 days' ya da '02:30:00' gibi yazılır. Birimler: year, month, week, day, hour, minute, second.");
        return { t: raw(k, s2 + 1), ty: 'iv', e: s2 + 1, iv: z ? `'${z}'` : undefined, basit: bs || !z, birim: bs ? part(br || sm[1]) : null, icinde: !br }; }
      if (ORA && (t.u === 'SYSDATE' || t.u === 'SYSTIMESTAMP') && !isP(T[k2], '(')) return { t: tv(t), ty: t.u === 'SYSDATE' ? 'date' : 'ts', e: k + 1 };
      if (t.u === 'CURRENT_DATE') return { t: tv(t), ty: 'date', e: k + 1 }; if (t.u === 'CURRENT_TIMESTAMP' || t.u === 'LOCALTIMESTAMP') return { t: tv(t), ty: 'ts', e: k + 1 };
      if (t.u === 'TRUE' || t.u === 'FALSE') return { t: tv(t), ty: 'bool', e: k + 1 }; if (t.u === 'NULL') return { t: tv(t), ty: 'null', e: k + 1 };
      if (t.u === 'CASE') { let d = 0, i = k, bas = k + 1, out = tv(t), bol0 = null, e = -1; const dal = [], dalO = [];
        for (; i < b; i++) { if (isP(T[i], '(')) { i = kap(i, b); continue; } if (isW(T[i], 'CASE')) { d++; continue; } if (isW(T[i], 'END')) { d--; if (d) continue; } else if (!(d === 1 && isW(T[i], 'WHEN', 'THEN', 'ELSE'))) continue;
          const r = ifadeler(bas, i, S); out += r.t + tv(T[i]); if (bol0 === 'THEN' || bol0 === 'ELSE') { dal.push(r.ty); if (r.ty !== 'null') dalO.push(r.olc); } bol0 = T[i].u; bas = i + 1; if (!d) { e = i + 1; break; } }
        if (e < 0) throw new Error('CASE'); return { t: out, ty: pgOrtak(dal), e, olc: olcAyni(dalO) }; }
      if (k2 < b && isP(T[k2], '(')) return islev(k, k2, b, S);
    }
    // sütun: a | t.a | s.t.a | t.*
    let i = k, ad = [t]; for (;;) { const p = sg(i + 1, b); if (!isP(T[p], '.')) break; const q = sg(p + 1, b); if (q >= b) break; ad.push(T[q]); i = q; if (T[q].v === '*') break; }
    const sonu = ad[ad.length - 1]; if (sonu.v === '*') return { t: raw(k, i + 1), ty: null, e: i + 1 };
    const kol = pgAd(sonu), ty = coz(S, kol, ad.length > 1 ? pgAd(ad[ad.length - 2]) : null); if (isT(ty)) tarih.add(kol); else if (ty) degil.add(kol);
    if (ty === 'ivt') return { t: raw(k, i + 1), ty: 'iv', e: i + 1, ad: kol, iv: `ivoku_(${raw(k, i + 1).trim()})` };
    return { t: raw(k, i + 1), ty, e: i + 1, ad: kol, saat: saatK.has(kol), olc: cozO(S, kol, ad.length > 1 ? pgAd(ad[ad.length - 2]) : null) };
  }
  function islev(k, o, b, S) {
    const N1 = T[k].u, c = kap(o, b); let olc, iv, yas, saat = false;
    if (N1 === 'MAKE_INTERVAL' && PG_KIP === 'pg') { const y = ['years', 'months', 'weeks', 'days', 'hours', 'mins', 'secs'], v = y.map(() => '0'); bol(o + 1, c).forEach(([p, q], z) => { const g = sg(p, q); if (g >= q) return; const h = sg(g + 1, q); if (T[g].k === 'w' && (op(h, '=') || op(h, '=>'))) { const n = y.indexOf(pgAd(T[g])), w = op(h, '=>') ? h : sg(h + 1, q); if (n < 0) throw new Error('make_interval'); v[n] = ifadeler(w + 1, q, S).t.trim(); } else v[z] = ifadeler(p, q, S).t.trim(); }); return { t: raw(k, c + 1), ty: 'iv', e: c + 1, iv: `ivkur_(${v.join(', ')})`, ad: 'make_interval' }; }
    let t, ty = (TS ? TS_ISLEV : ORA ? ORA_ISLEV : PG_ISLEV)[N1] || null, ad = null;
    if (N1 === 'CAST' || (TS && N1 === 'TRY_CAST')) { let as = -1; for (let i = o + 1; i < c; i++) { if (isP(T[i], '(')) i = kap(i, c); else if (isW(T[i], 'AS')) as = i; } if (as < 0) throw new Error('CAST'); const x = ifadeler(o + 1, as, S); t = raw(k, o + 1) + x.t + raw(as, c + 1); ty = pgTipi(raw(as + 1, c)) || (/CHAR|TEXT/i.test(raw(as + 1, c)) ? 'text' : null); if (ORA && !ty && /^\s*NUMBER/i.test(raw(as + 1, c))) ty = 'numeric';
      if (/^\s*TIME(\s*\(\d+\))?(\s+WITHOUT\s+TIME\s+ZONE)?\s*$/i.test(raw(as + 1, c))) { if (PG_KIP === 'pg' && x.ty === 'date') throw new DErr('ERROR: cannot cast type date to time without time zone', 'DATE sütununda saat yoktur. Saat gerekiyorsa TIMESTAMP sütunu kullan.'); saat = true; }
      if (ty === 'iv' && PG_KIP === 'pg') iv = `ivoku_(${x.t.trim()})`; else if (ty === 'text' && PG_SAYI.has(x.ty)) { const y = metne(x); if (y !== x.t) t = raw(k, o + 1) + y + ' ' + raw(as, c + 1); } else if (PG_SAYI.has(ty)) { olc = olcekTipi(raw(as + 1, c)); if (olc === 't') olc = undefined; } const g = sg(o + 1, as); if (T[g] && son(o + 1, as) === g + 1 && kimlik(T[g])) ad = pgAd(T[g]); }
    else if (N1 === 'EXTRACT' && ust(o + 1, c, 'FROM') < c) { const f = ust(o + 1, c, 'FROM'), x = ifadeler(f + 1, c, S), p = part(raw(o + 1, f).trim());
      if (x.yas) { t = `agep_('${p}', ${x.yas})`; ty = 'num'; } else if (x.iv && PG_KIP === 'pg') { t = `ivparca_('${p}', ${x.iv})`; ty = 'num'; } else if ((x.ty === 'ivg' || (x.ty === 'int' && /pgdsub_|julianday/.test(x.t) && !ORA)) && /^(day|hour|minute|second)$/.test(p)) t = `CAST(ivpart_('${p}', ${x.t}) AS INTEGER)`; else if (x.ty === 'ivg' && p === 'epoch') t = `ROUND((${x.t}) * 86400, 3)`; else t = raw(k, f + 1) + x.t + ')'; }
    else if (sorguMu(o + 1, c)) { const q = sorgu(o + 1, c, S, S.cte); t = raw(k, o + 1) + q.t + ')'; }
    else { const ar = bol(o + 1, c).map(([x, y]) => ifadeler(x, y, S)); t = raw(k, o + 1) + ar.map(x => x.t).join(',') + ')';
      if (N1 === 'TRUNC' && ORA && ar.length === 1 && isT(ar[0].ty)) return { t: `orakirp_(${ar[0].t.trim()})`, ty: 'date', e: c + 1, ad: 'trunc' };
      if (N1 === 'ROUND' && ORA && ar.length === 1 && isT(ar[0].ty)) return { t: `round_date_(${ar[0].t.trim()})`, ty: 'date', e: c + 1, ad: 'round' };
      if (N1 === 'ROUND' && PG_KIP === 'pg' && ar.length === 1 && ar[0].olc === 'f') return { t: `roundeven_(${ar[0].t.trim()})`, ty: 'num', olc: 'f', e: c + 1, ad: 'round' }; /* double precision yarımı çift sayıya yuvarlar */
      if (N1 === 'AGE' && PG_KIP === 'pg' && ar.length <= 2) { const p = ar.length === 2 ? ar.map(x => x.t.trim()).join(', ') : 'CURRENT_DATE, ' + ar[0].t.trim(); return { t: `age_(${p})`, ty: 'iv', e: c + 1, iv: `ageiv_(${p})`, yas: p, ad: 'age' }; }
      if (N1 === 'DATE_PART' && PG_KIP === 'pg' && ar.length === 2 && /^\s*'[a-z]+'\s*$/i.test(ar[0].t)) { const p = part(ar[0].t.trim()); if (ar[1].yas) t = `agep_('${p}', ${ar[1].yas})`; else if (ar[1].iv) t = `ivparca_('${p}', ${ar[1].iv})`; else if (ar[1].ty === 'ivg' && /^(day|hour|minute|second)$/.test(p)) t = `ivpart_('${p}', ${ar[1].t.trim()})`; }
      if (ORA && /^NUMTO(DS|YM)INTERVAL$/.test(N1) && ar.length === 2) iv = `ivbirim_(${ar[0].t.trim()}, ${ar[1].t.trim()})`; if (ORA && N1 === 'TO_DSINTERVAL') iv = `ivoku_(${ar[0].t.trim()}, 'DAY TO SECOND')`; if (ORA && N1 === 'TO_YMINTERVAL') iv = `ivoku_(${ar[0].t.trim()}, 'YEAR TO MONTH')`;
      if ((N1 === 'SUM' || N1 === 'AVG') && ar.length === 1 && ar[0].olc === 't' && !ORA) throw TS ? new DErr(`Msg 8117, Level 16, State 1: Operand data type nvarchar is invalid for ${N1.toLowerCase()} operator.`, 'Metin sütunu toplanmaz. Sayı içeriyorsa CAST ile sayıya çevir; satır saymak için COUNT kullan.') : new DErr(`ERROR: function ${N1.toLowerCase()}(character varying) does not exist`, 'Metin sütunu toplanmaz. Sayı içeriyorsa ::numeric ile çevir; satır saymak için COUNT kullan.');
      if (N1 === 'MOD' && ar.length === 2 && !TS) { if (ORA ? ar.every(x => x.ty === 'int') && /^\s*[1-9]\d*\s*$/.test(ar[1].t) : false) return { t: `((${ar[0].t.trim()}) % (${ar[1].t.trim()}))`, ty: 'int', olc: 0, e: c + 1, ad: 'mod' }; if (!ORA && ar.every(x => PG_SAYI.has(x.ty)) && ar.some(x => x.ty !== 'int')) return { t: `kalan_(${ar[0].t.trim()}, ${ar[1].t.trim()})`, ty: 'numeric', e: c + 1, ad: 'mod' }; }
      if (/^CONCAT(_WS)?$/.test(N1)) { const y = ar.map(x => PG_SAYI.has(x.ty) && !ORA ? metne(x) : x.t); if (y.some((x, z) => x !== ar[z].t)) t = raw(k, o + 1) + y.join(', ') + ')'; }
      if (TS && /^(TRY_)?CONVERT$/.test(N1) && ar.length === 2 && /CHAR/i.test(ar[0].t) && PG_SAYI.has(ar[1].ty)) { const y = metne(ar[1]); if (y !== ar[1].t) t = raw(k, o + 1) + ar[0].t + ', ' + y + ')'; }
      { const a0 = ar[0] || {}, lit = ar[1] && ar[1].t.trim(); if (N1 === 'COUNT') olc = 0; else if (/^(SUM|MIN|MAX|ABS|LAG|LEAD|FIRST_VALUE|LAST_VALUE)$/.test(N1)) olc = a0.olc === 't' ? undefined : a0.olc; else if (/^(ROUND|TRUNC)$/.test(N1) && !TS) olc = a0.olc === 'f' ? 'f' : ar.length === 1 ? 0 : /^\d+$/.test(lit) && PG_SAYI.has(a0.ty) ? +lit : undefined; else if (N1 === 'ROUND' && TS) olc = a0.olc; else if (/^(FLOOR|CEIL|CEILING)$/.test(N1)) olc = a0.olc === 'f' ? 'f' : typeof a0.olc === 'number' ? 0 : undefined; else if (/^(COALESCE|NVL|ISNULL|GREATEST|LEAST)$/.test(N1)) olc = olcAyni(ar.map(x => x.olc)); else if (/^(TRY_)?CONVERT$/.test(N1) && TS) olc = olcekTipi(ar[0].t); if (olc === 't') olc = undefined; }
      if (TS) { if (TS_AYNI.has(N1)) ty = ar[0].ty === 'str' || ar[0].ty === 'null' ? null : ar[0].ty; else if (/^(COALESCE|IIF|CHOOSE)$/.test(N1)) ty = pgOrtak(ar.slice(N1 === 'COALESCE' ? 0 : 1).map(x => x.ty)); else if (/^(TRY_)?CONVERT$/.test(N1)) ty = pgTipi(ar[0].t); }
      else if (ORA && /^(TRUNC|ROUND)$/.test(N1)) ty = isT(ar[0].ty) ? 'date' : PG_SAYI.has(ar[0].ty) ? 'num' : null; /* TRUNC(tarih) tarih, TRUNC(sayı) sayıdır */
      else if (ORA && /^(NVL|NVL2|DECODE)$/.test(N1)) ty = pgOrtak((N1 === 'NVL' ? ar : N1 === 'NVL2' ? ar.slice(1) : ar.filter((x, z) => z > 1 && (z % 2 === 0 || z === ar.length - 1))).map(x => x.ty));
      else if (/^(COALESCE|GREATEST|LEAST|NULLIF)$/.test(N1) && ar.some(x => x.ty === 'ivg') && ar.every(x => x.ty === 'ivg' || x.iv)) { ty = 'ivg'; t = raw(k, o + 1) + ar.map(x => x.ty === 'ivg' ? x.t : ` ivgun_(${x.iv})`).join(',') + ')'; } /* satırdaki zaman farkı ile INTERVAL yazımı aynı ölçüde (gün) karşılaşır */
      else if (PG_AYNI.has(N1)) { const say = /^(LAG|LEAD|NTH_VALUE|NULLIF)$/.test(N1) ? ar.slice(0, 1) : ar; ty = pgOrtak(say.map(x => x.ty)); }
      else if (N1 === 'SUM' || N1 === 'AVG' || N1 === 'ABS') ty = ar[0].ty === 'ivg' ? 'ivg' : ar[0].ty === 'int' && N1 !== 'AVG' ? 'int' : PG_SAYI.has(ar[0].ty) ? 'num' : null; }
    let e = c + 1;
    for (;;) { const j = sg(e, b); let p = sg(j + 1, b); if (isW(T[j], 'WITHIN') && isW(T[p], 'GROUP')) p = sg(p + 1, b); else if (!isW(T[j], 'FILTER', 'OVER')) break;
      if (isP(T[p], '(')) { const z = kap(p, b); t += raw(e, p + 1) + ifadeler(p + 1, z, S).t + ')'; e = z + 1; } else if (isW(T[j], 'OVER') && kimlik(T[p])) { t += raw(e, p + 1); e = p + 1; } else break; }
    return { t, ty: iv ? 'iv' : ty, e, ad: ad || T[k].v.toLowerCase(), olc: iv ? undefined : olc, iv, saat };
  }
  const BIRLESIM = ['JOIN', 'LEFT', 'RIGHT', 'FULL', 'INNER', 'CROSS', 'NATURAL'];
  function kaynaklar(a, b, S) { // FROM … : tabloları kapsama ekler, metni döndürür
    let out = '', i = a;
    while (i < b) {
      let k = sg(i, b); out += raw(i, k); if (k >= b) break;
      if (isP(T[k], ',') || isW(T[k], ...BIRLESIM, 'OUTER', 'LATERAL', 'ONLY')) { out += tv(T[k]); i = k + 1; continue; }
      if (isW(T[k], 'ON')) { let z = k + 1; for (; z < b; z++) { if (isP(T[z], '(')) { z = kap(z, b); continue; } if (isP(T[z], ',') || (isW(T[z], ...BIRLESIM) && !(isW(T[z], 'LEFT', 'RIGHT') && isP(T[sg(z + 1, b)], '(')))) break; } out += tv(T[k]) + ifadeler(k + 1, z, S).t; i = z; continue; }
      if (isW(T[k], 'USING')) { const o = sg(k + 1, b); if (!isP(T[o], '(')) throw new Error('USING'); const c = kap(o, b); out += raw(k, c + 1); i = c + 1; continue; }
      const oge = { ad: null, kol: null }; let e;
      if (isP(T[k], '(')) { const c = kap(k, b); if (sorguMu(k + 1, c)) { const q = sorgu(k + 1, c, S, S.cte); out += '(' + q.t + ')'; oge.kol = q.kol; } else out += '(' + kaynaklar(k + 1, c, S) + ')'; e = c + 1; }
      else if (kimlik(T[k])) { let q = k; for (;;) { const p = sg(q + 1, b); if (!isP(T[p], '.')) break; q = sg(p + 1, b); } const o = sg(q + 1, b);
        if (isP(T[o], '(')) { const c = kap(o, b); const ar = bol(o + 1, c).map(([x, y]) => ifadeler(x, y, S)); out += raw(k, o + 1) + ar.map(x => x.t).join(',') + ')'; e = c + 1; if (isW(T[q], 'GENERATE_SERIES')) { oge.seri = ar[0].ty === 'date' ? 'ts' : ar[0].ty; oge.ad = 'generate_series'; } }
        else { oge.ad = pgAd(T[q]); oge.kol = tablo(oge.ad, S.cte); out += raw(k, q + 1); e = q + 1; } }
      else throw new Error('FROM');
      let j = sg(e, b); const as = isW(T[j], 'AS'); const n = as ? sg(j + 1, b) : j;
      if (n < b && kimlik(T[n]) && !isW(T[n], 'TABLESAMPLE')) { oge.ad = pgAd(T[n]); out += raw(e, n + 1); e = n + 1; const o = sg(e, b);
        if (isP(T[o], '(')) { const c = kap(o, b); const ns = bol(o + 1, c).map(([x]) => pgAd(T[sg(x, c)])); out += raw(e, c + 1); e = c + 1; if (oge.seri) oge.kol = new Map([[ns[0], oge.seri]]); else if (oge.kol && !oge.kol.acik) { const v = [...oge.kol.values()]; oge.kol = new Map(ns.map((x, z) => [x, v[z] || null])); } else oge.kol = null; }
        else if (oge.seri) oge.kol = new Map([[oge.ad, oge.seri]]); }
      else if (oge.seri) oge.kol = new Map([['generate_series', oge.seri]]);
      S.ogeler.push(oge); i = e;
      if (e === k) throw new Error('ilerleme');
    }
    return out;
  }
  function sorgu(a, b, ustS, cte) { // SELECT | WITH | VALUES | (…) ve UNION zinciri
    let out = '', i = sg(a, b); out += raw(a, i);
    if (isW(T[i], 'WITH')) {
      cte = new Map(cte); out += tv(T[i]); i++; let j = sg(i, b); const oz = isW(T[j], 'RECURSIVE'); if (oz) { out += raw(i, j + 1); i = j + 1; }
      for (;;) { const n = sg(i, b); let p = sg(n + 1, b), ns = null; if (isP(T[p], '(')) { const c = kap(p, b); ns = bol(p + 1, c).map(([x]) => pgAd(T[sg(x, c)])); p = sg(c + 1, b); }
        if (!isW(T[p], 'AS')) throw new Error('CTE'); let o = sg(p + 1, b); while (o < b && !isP(T[o], '(')) o = sg(o + 1, b); const c = kap(o, b), ad = pgAd(T[n]);
        const kur = k => { if (!ns || !k) return k; if (k.acik) { const m = new Map(); m.acik = true; return m; } const v = [...k.values()]; return new Map(ns.map((x, z) => [x, v[z] || null])); };
        const ic = () => sorgu(o + 1, c, ustS, cte); if (oz) { const c0 = new Map(cte); cte = new Map(c0); cte.set(ad, null); const k0 = kur(ic().kol); cte = new Map(c0); cte.set(ad, k0); }
        const q = ic(); cte = new Map(cte); cte.set(ad, kur(q.kol)); out += raw(i, o + 1) + q.t + ')'; i = c + 1; const v = sg(i, b); if (isP(T[v], ',')) { out += raw(i, v + 1); i = v + 1; continue; } break; }
    }
    if (isW(T[sg(i, b)], 'INSERT', 'UPDATE', 'DELETE')) return { t: out + komut(i, b, cte), kol: null };
    let kol = null, bas = i;
    for (;;) { const z = ust(bas, b, 'UNION', 'EXCEPT', 'INTERSECT', ...(ORA ? ['MINUS'] : [])); const r = tek(bas, z, ustS, cte); out += r.t;
      if (bas === i) kol = r.kol; else if (kol && r.kol && !kol.acik && !r.kol.acik) { const v = [...r.kol.values()]; let y = 0; kol = new Map([...kol].map(([x, t]) => [x, pgOrtak([t, v[y]]) || t].concat(y++)).map(x => [x[0], x[1]])); }
      if (z >= b) break; let s = z + 1; const q = sg(s, b); if (isW(T[q], 'ALL', 'DISTINCT')) s = q + 1; out += raw(z, s); bas = s; }
    return { t: out, kol };
  }
  function tek(a, b, ustS, cte) {
    const i = sg(a, b); if (isP(T[i], '(')) { const c = kap(i, b); const q = sorgu(i + 1, c, ustS, cte); return { t: raw(a, i + 1) + q.t + ')' + raw(c + 1, b), kol: q.kol }; }
    if (isW(T[i], 'VALUES')) { const S = { ogeler: [], ust: ustS, cte }; const o = sg(i + 1, b); let kol = null; if (isP(T[o], '(')) { const c = kap(o, b); kol = new Map(bol(o + 1, c).map(([x, y], z) => ['column' + (z + 1), ifadeler(x, y, S).ty])); } return { t: raw(a, i + 1) + ifadeler(i + 1, b, S).t, kol }; }
    if (!isW(T[i], 'SELECT')) throw new Error('SELECT');
    const S = { ogeler: [], ust: ustS, cte }; let f = -1, fs = b;
    for (let z = i + 1; z < b; z++) { if (isP(T[z], '(')) { z = kap(z, b); continue; } if (f < 0 && isW(T[z], 'FROM') && !(isW(T[pv(T, z)], 'DISTINCT'))) { f = z; continue; } if (isW(T[z], 'WHERE', 'GROUP', 'HAVING', 'WINDOW', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH') && !isP(T[pv(T, z)], '.')) { fs = z; break; } }
    const fm = f >= 0 ? tv(T[f]) + kaynaklar(f + 1, fs, S) : ''; const ls = f >= 0 ? f : fs;
    let out = raw(a, i + 1), s = i + 1; const q = sg(s, ls); if (isW(T[q], 'DISTINCT', 'ALL')) { out += raw(s, q + 1); s = q + 1; const o = sg(s, ls); if (isW(T[o], 'ON') && isP(T[sg(o + 1, ls)], '(')) { const p = sg(o + 1, ls), c = kap(p, ls); out += raw(s, p + 1) + ifadeler(p + 1, c, S).t + ')'; s = c + 1; } }
    const kol = new Map(); kol.olc = new Map(); let sira = 0;
    out += bol(s, ls).map(([x, y]) => {
      const e = son(x, y), g = sg(x, y), l = e - 1; let ad = null, z = y; sira++;
      const yildiz = T[l] && T[l].v === '*' && T[l].k !== 's' && (l === g || isP(T[pv(T, l)], '.'));
      if (yildiz) { const nit = l === g ? null : pgAd(T[pv(T, pv(T, l))]); for (const o of S.ogeler) if (!nit || o.ad === nit) { if (!o.kol || o.kol.acik) kol.acik = true; if (o.kol) for (const [n, t] of o.kol) if (!kol.has(n)) { kol.set(n, t); if (o.kol.olc && o.kol.olc.has(n)) kol.olc.set(n, o.kol.olc.get(n)); } } return raw(x, y); }
      if (l > g && (T[l].k === 'w' || T[l].k === 'q')) { const p = pv(T, l); if (isW(T[p], 'AS')) { ad = pgAd(T[l]); z = p; } else if (isW(T[l], ...PG_BIRIM) && T[p].k === 's' && isW(T[pv(T, p)], 'INTERVAL')) { /* INTERVAL '3' DAY: DAY aralığın birimidir, takma ad değil (kesit-5-01) */ } else if (kimlik(T[l]) && !isW(T[l], 'NULL', 'TRUE', 'FALSE', 'CURRENT_DATE', 'CURRENT_TIMESTAMP') && (T[p].k === 's' || T[p].k === 'n' || T[p].k === 'q' || isP(T[p], ')') || isW(T[p], 'END') || kimlik(T[p])) && !isW(T[p], 'ZONE')) { ad = pgAd(T[l]); z = l; } }
      const r = ifadeler(x, z, S); if (!ad) { if (kimlik(T[l]) || T[l].k === 'q') ad = pgAd(T[l]); else if (T[g].k === 'w' && T[g].u === 'CAST') { const o = sg(g + 1, y), m = sg(o + 1, y); ad = T[m] && kimlik(T[m]) ? pgAd(T[m]) : null; } else if (T[g].k === 'w') ad = T[g].v.toLowerCase(); }
      if (r.iv && r.ty === 'iv' && !r.yas && PG_KIP === 'pg') { r.t = r.t.match(/^\s*/)[0] + `ivyaz_(${r.iv})` + (r.t.match(/\s+$/) || [''])[0]; r.ty = 'ivt'; } /* SELECT INTERVAL '3 days': PostgreSQL yazımıyla gösterilir */
      if (r.olc !== undefined) kol.olc.set(ad && !kol.has(ad) ? ad : '?' + sira, r.olc); kol.set(ad && !kol.has(ad) ? ad : '?' + sira, r.ty === 'str' ? 'text' : r.ty === 'null' ? null : r.ty); return r.t + raw(z, y);
    }).join(',');
    return { t: out + fm + (fs < b ? ifadeler(fs, b, S).t : ''), kol };
  }
  function komut(a, b, cte) { // UPDATE / DELETE / INSERT
    const i = sg(a, b), S = { ogeler: [], ust: null, cte };
    if (isW(T[i], 'INSERT')) { const q = ust(i, b, 'SELECT', 'WITH', 'VALUES'); if (q >= b) return raw(a, b); let z = q; for (; z < b; z++) { if (isP(T[z], '(')) z = kap(z, b); else if ((isW(T[z], 'ON') && isW(T[sg(z + 1, b)], 'CONFLICT')) || isW(T[z], 'RETURNING')) break; } return raw(a, q) + sorgu(q, z, null, cte).t + raw(z, b); }
    const upd = isW(T[i], 'UPDATE'); let n = sg(i + 1, b); if (!upd) { if (!isW(T[n], 'FROM')) return raw(a, b); n = sg(n + 1, b); }
    if (!kimlik(T[n])) return raw(a, b); const oge = { ad: pgAd(T[n]), kol: tablo(pgAd(T[n]), cte) }; S.ogeler.push(oge); let j = sg(n + 1, b); if (isW(T[j], 'AS')) j = sg(j + 1, b); if (kimlik(T[j]) && !isW(T[j], 'SET')) oge.ad = pgAd(T[j]);
    const st = upd ? ust(n, b, 'SET') : n, fr = ust(st + 1, b, upd ? 'FROM' : 'USING'), wh = ust(st + 1, b, 'WHERE', 'RETURNING'); let fm = ''; if (fr < wh) fm = tv(T[fr]) + kaynaklar(fr + 1, wh, S);
    return raw(a, st + 1) + (fr < wh ? ifadeler(st + 1, fr, S).t + fm : ifadeler(st + 1, wh, S).t) + ifadeler(wh, b, S).t;
  }
  function adDegis(i, b) { // ALTER TABLE t RENAME TO y | RENAME [COLUMN] a TO b: CREATE TABLE AS ile kurulan tablonun tür kaydı yeni ada kopyalanır (kesit-4-05)
    const kayit = PG_DB && PG_KAYIT.get(PG_DB); let n = sg(i + 1, b); if (!kayit || !isW(T[n], 'TABLE', 'VIEW')) return; n = sg(n + 1, b); if (isW(T[n], 'IF')) n = sg(sg(n + 1, b) + 1, b);
    const ad = pgAd(T[n]), tur = kayit.get(ad); let j = sg(n + 1, b); if (!tur || !isW(T[j], 'RENAME')) return; j = sg(j + 1, b);
    if (isW(T[j], 'TO')) { const y = T[sg(j + 1, b)]; if (y && pgTabloTur(PG_DB, ad) && !pgTabloTur(PG_DB, pgAd(y))) kayit.set(pgAd(y), new Map(tur)); return; }
    if (isW(T[j], 'COLUMN')) j = sg(j + 1, b); const x = T[j], k = sg(j + 1, b), y = T[sg(k + 1, b)]; const var0 = pgTabloTur(PG_DB, ad);
    if (x && y && isW(T[k], 'TO') && var0 && var0.has(pgAd(x)) && !var0.has(pgAd(y))) kayit.set(ad, new Map([...tur, [pgAd(y), tur.get(pgAd(x)) || null]]));
  }
  try {
    const i = sg(0, N), t = T[i]; if (!t) return sql; let out = null; const bos = new Map(); let sonN = N; while (sonN > 0 && (!sigk(T[sonN - 1]) || isP(T[sonN - 1], ';'))) sonN--; const kuyruk = raw(sonN, N);
    if (isW(t, 'SELECT', 'WITH', 'VALUES') || isP(t, '(')) out = sorgu(0, sonN, null, bos).t;
    else if (isW(t, 'UPDATE', 'DELETE', 'INSERT')) out = komut(0, sonN, bos);
    else if (isW(t, 'EXPLAIN')) { const q = ust(i, sonN, 'SELECT', 'WITH'); if (q < sonN) out = raw(0, q) + sorgu(q, sonN, null, bos).t; }
    else if (isW(t, 'CREATE')) { let j = sg(i + 1, sonN); while (isW(T[j], 'OR', 'REPLACE', 'TEMP', 'TEMPORARY', 'GLOBAL', 'PRIVATE', 'UNLOGGED', 'MATERIALIZED', 'RECURSIVE')) j = sg(j + 1, sonN);
      if (isW(T[j], 'TABLE', 'VIEW')) { let n = sg(j + 1, sonN); if (isW(T[n], 'IF')) n = sg(sg(sg(n + 1, sonN) + 1, sonN) + 1, sonN); const ad = pgAd(T[n]), as = ust(n, sonN, 'AS'); if (PG_DB && PG_KAYIT.has(PG_DB)) PG_KAYIT.get(PG_DB).delete(ad);
        if (as < sonN && sorguMu(as + 1, sonN)) { const q = sorgu(as + 1, sonN, null, bos); out = raw(0, as + 1) + q.t; if (PG_DB && q.kol && !q.kol.acik) { let k = q.kol; const p = sg(n + 1, sonN); if (isP(T[p], '(')) { const v = [...k.values()]; k = new Map(bol(p + 1, kap(p, sonN)).map(([x], z) => [pgAd(T[sg(x, sonN)]), v[z] || null])); } if (!PG_KAYIT.has(PG_DB)) PG_KAYIT.set(PG_DB, new Map()); PG_KAYIT.get(PG_DB).set(ad, k); } } } }
    else if (isW(t, 'ALTER')) adDegis(i, sonN);
    degil.forEach(x => { if (!tarih.has(x)) PG_DEGIL.add(x); });
    return out === null ? sql : out + kuyruk;
  } catch (e) { if (e instanceof DErr) throw e; return sql; /* çözümlenemeyen yazım: eski kurallar */ }
}
/* Sağ işlenenin sonu: * / % zinciri toplama ve çıkarmadan önce gelir (tarih - n * 2 → tarih - (n * 2)) */
function pgCarpimSonu(T, e) { for (;;) { const o = nx(T, e); if (!(T[o] && (isP(T[o], '*') || isP(T[o], '/') || isP(T[o], '%')))) return e; const s2 = nx(T, o); if (!T[s2]) return e; e = primEndFwd(T, s2); } }
const pgGecersizTarih = v => { const m = String(v).match(/^'(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T][\d:.]*)?'$/); if (!m) return null; const y = +m[1], mo = +m[2], g = +m[3]; const son = mo >= 1 && mo <= 12 ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 0; return g >= 1 && g <= son ? null : new DErr('ERROR: date/time field value out of range: "' + String(v).slice(1, -1) + '"', 'Takvimde olmayan bir tarih (ör. 30 Şubat). PostgreSQL böyle bir değeri tarihe çevirmez, hata verir.'); };
/* PostgreSQL: DATE '…' sabitiyle aritmetik. revDateLits DATE sözcüğünü atınca geriye düz metin kalıyordu ve SQLite metni sayıya çevirip
   yılları çıkarıyordu (DATE '2024-03-10' - DATE '2024-02-10' = 0). Sözcük atılmadan önce işlem pgdsub_/pgdadd_ çağrısına çevrilir (kesit-04) */
function revPgDateLit(sql) {
  let T = rt(sql);
  const ar = t => t && (isP(t, '+') || isP(t, '-') || isP(t, '*') || isP(t, '/') || isP(t, '%'));
  const ok = t => t && (t.k === 'w' || t.k === 'q' || t.k === 's' || t.k === 'n');
  for (let g = 0; g < 60; g++) {
    let changed = false;
    for (let i = 0; i < T.length; i++) {
      if (!isW(T[i], 'DATE')) continue; const k = nx(T, i); if (!(T[k] && T[k].k === 's')) continue; const lo = pv(T, i); if (lo >= 0 && isP(T[lo], '.')) continue;
      const bad = pgGecersizTarih(T[k].v); if (bad) throw bad;
      if (lo >= 0 && (isP(T[lo], '+') || isP(T[lo], '-'))) { // sol + DATE '…'  /  sol - DATE '…'
        const le = pv(T, lo); if (le < 0 || !(ok(T[le]) || isP(T[le], ')'))) continue; const ls = primStartBack(T, le); const once = pv(T, ls);
        if (once >= 0 && ar(T[once])) continue; if (isW(T[ls], 'SELECT', 'WHERE', 'AND', 'OR', 'ON', 'BY', 'THEN', 'ELSE', 'WHEN', 'HAVING', 'BETWEEN', 'IN', 'NOT', 'AS', 'FROM')) continue;
        T = rt(txt(T.slice(0, ls)) + `${isP(T[lo], '-') ? 'pgdsub_' : 'pgdadd_'}(${txt(T.slice(ls, le + 1))}, ${T[k].v})` + txt(T.slice(k + 1))); changed = true; break;
      }
      if (lo >= 0 && ar(T[lo])) continue;
      const op = nx(T, k); if (!(T[op] && (isP(T[op], '+') || isP(T[op], '-')))) continue; // DATE '…' ± sağ
      const rs = nx(T, op); if (!T[rs] || isW(T[rs], 'INTERVAL')) continue;
      let re, sag;
      if (isW(T[rs], 'DATE') && T[nx(T, rs)] && T[nx(T, rs)].k === 's') { re = nx(T, rs); const b2 = pgGecersizTarih(T[re].v); if (b2) throw b2; sag = T[re].v; }
      else if (ok(T[rs]) || isP(T[rs], '(')) { re = pgCarpimSonu(T, primEndFwd(T, rs)); if (T[rs].k === 'n' && re === rs) continue; /* DATE '…' ± 3: revDateLits */ sag = txt(T.slice(rs, re + 1)); }
      else continue;
      T = rt(txt(T.slice(0, i)) + `${isP(T[op], '-') ? 'pgdsub_' : 'pgdadd_'}(${T[k].v}, ${sag})` + txt(T.slice(re + 1))); changed = true; break;
    }
    if (!changed) break;
  }
  return txt(T);
}
function revDateArith(sql, d) { // oracle/pg: tarih_sütunu ± n  ve  tarih - tarih
  if (d !== 'oracle' && d !== 'pg') return sql;
  let T = rt(sql);
  const isDateExpr = (s, e) => { const toks = T.slice(s, e + 1).filter(sigk); if (!toks.length) return false; const last = toks[toks.length - 1]; if (toks.length === 1 && last.k === 'w' && DATE_COLS.has(last.u.toLowerCase())) return true; if (toks.length >= 3 && isP(toks[toks.length - 2], '.') && DATE_COLS.has(last.u ? last.u.toLowerCase() : '')) return true; if (toks.length === 2 && isW(toks[0], 'DATE') && toks[1].k === 's') return true; if (toks[0].k === 'w' && /^(DATEADD_|DATE|DATETIME|SYSDATE|TRUNC|DATETRUNC_|TO_DATE)$/i.test(toks[0].u) && !isP(toks[0], '.')) return true; if (toks[0].k === 'w' && toks[0].u === 'CAST' && /AS\s+(DATE|TIMESTAMP)\s*\)$/i.test(txt(T.slice(s, e + 1)))) return true; if (toks[0].k === 'w' && /^(MAX|MIN)$/.test(toks[0].u) && toks.length >= 4 && DATE_COLS.has((toks[toks.length - 2].u || '').toLowerCase())) return true; return false; };
  /* PostgreSQL: sorgunun kendi verdiği tarih takma adları (SELECT order_date AS d ... d - ROW_NUMBER()): ada (gaps and islands) yazımı.
     Takma ad başka yerde sayı için de kullanılmış olabilir; bu yüzden takma adlı işlem her zaman türe çalışırken bakan pgdsub_/pgdadd_ ile yapılır */
  const yerel = new Set();
  if (d === 'pg') for (let i = 0; i < T.length; i++) { if (!isW(T[i], 'AS')) continue; const an = nx(T, i); if (!(T[an] && T[an].k === 'w')) continue; const le = pv(T, i); if (le < 0) continue; const ls = primStartBack(T, le); const on = pv(T, ls); if (on >= 0 && (isP(T[on], ',') || isW(T[on], 'SELECT', 'DISTINCT')) && isDateExpr(ls, le)) yerel.add(T[an].u.toLowerCase()); }
  const yerelMi = (s, e) => { if (!yerel.size) return false; const toks = T.slice(s, e + 1).filter(sigk); const last = toks[toks.length - 1]; return !!last && last.k === 'w' && yerel.has(last.u.toLowerCase()) && (toks.length === 1 || (toks.length === 3 && isP(toks[1], '.'))); };
  for (let g = 0; g < 40; g++) {
    let changed = false;
    for (let i = 0; i < T.length; i++) {
      if (!(isP(T[i], '+') || isP(T[i], '-'))) continue;
      const le = pv(T, i); if (le < 0) continue; const ls = primStartBack(T, le);
      if (d === 'pg' && !isDateExpr(ls, le) && yerelMi(ls, le)) { const rs0 = nx(T, i); if (T[rs0] && !isW(T[rs0], 'INTERVAL') && (T[rs0].k === 'w' || T[rs0].k === 'q' || T[rs0].k === 's' || T[rs0].k === 'n' || isP(T[rs0], '('))) { const re0 = pgCarpimSonu(T, primEndFwd(T, rs0)); T = rt(txt(T.slice(0, ls)) + `${isP(T[i], '-') ? 'pgdsub_' : 'pgdadd_'}(${txt(T.slice(ls, le + 1))}, ${txt(T.slice(rs0, re0 + 1))})` + txt(T.slice(re0 + 1))); changed = true; break; } }
      let rs = nx(T, i); if (isW(T[rs], 'DATE') && T[nx(T, rs)] && T[nx(T, rs)].k === 's') { /* DATE 'x' */ }
      const re = isW(T[rs], 'DATE') ? nx(T, rs) : primEndFwd(T, rs);
      const L = isDateExpr(ls, le), Rr = isDateExpr(rs, re);
      /* PostgreSQL: tarih - sütun, tarih - CAST(...), tarih - işlev(...), tarih - n * 2. Sağ tarafın türü çeviri sırasında bilinmez;
         pgdsub_/pgdadd_ çalışırken bakar: sayıysa gün ekler ya da çıkarır (tarih döner), tarihse gün farkını verir (kesit-01, 27 Aralık 2026) */
      if (d === 'pg' && L && !Rr && T[rs] && !isW(T[rs], 'INTERVAL')) { const re2 = pgCarpimSonu(T, re); const duzSayi = T[rs].k === 'n' && re2 === re;
        if (!duzSayi && (T[rs].k === 'w' || T[rs].k === 'q' || T[rs].k === 's' || T[rs].k === 'n' || isP(T[rs], '('))) { T = rt(txt(T.slice(0, ls)) + `${isP(T[i], '-') ? 'pgdsub_' : 'pgdadd_'}(${txt(T.slice(ls, le + 1))}, ${txt(T.slice(rs, re2 + 1))})` + txt(T.slice(re2 + 1))); changed = true; break; } }
      if (L && Rr && isP(T[i], '-')) { T = rt(txt(T.slice(0, ls)) + `(julianday(${txt(T.slice(ls, le + 1))}) - julianday(${txt(T.slice(rs, re + 1))}))` + txt(T.slice(re + 1))); changed = true; break; }
      if (L && !Rr && T[rs] && (T[rs].k === 'n' || isP(T[rs], '('))) { const n = txt(T.slice(rs, re + 1)); T = rt(txt(T.slice(0, ls)) + `${d === 'oracle' ? 'dayaddf_(' : "dateadd_('day', "}${isP(T[i], '-') ? '-' : ''}(${n}), ${txt(T.slice(ls, le + 1))})` + txt(T.slice(re + 1))); changed = true; break; }
    }
    if (!changed) break;
  }
  return txt(T);
}
function revTsqlPlus(sql) { // '+' metin birleştirme sezgisi
  const T = rt(sql); let out = '';
  const isTextish = (s, e) => { const toks = T.slice(s, e + 1).filter(sigk); if (!toks.length) return false; if (toks.length === 1 && toks[0].k === 's') return true; const last = toks[toks.length - 1]; if (last.k === 'w' && TEXT_COLS.has(last.u.toLowerCase()) && (toks.length === 1 || isP(toks[toks.length - 2], '.'))) return true; if (toks[0].k === 'w' && /^(CAST|CONVERT|TRY_CAST)$/.test(toks[0].u) && /(N?VARCHAR|N?CHAR|TEXT)/i.test(txt(T.slice(s, e + 1)))) return true; if (toks[0].k === 'w' && /^(UPPER|LOWER|LTRIM|RTRIM|TRIM|LEFT|RIGHT|SUBSTRING|REPLACE|CONCAT|FORMAT|DATENAME|REPLICATE|STR|ISNULL|COALESCE)$/.test(toks[0].u) && !(toks[0].u === 'ISNULL' || toks[0].u === 'COALESCE') ) return true; if (toks[0].k === 'w' && /^(ISNULL|COALESCE)$/.test(toks[0].u) && /'/.test(txt(T.slice(s, e + 1)))) return true; return false; };
  for (let i = 0; i < T.length; i++) {
    if (isP(T[i], '+')) {
      const le = pv(T, i), rs = nx(T, i);
      if (le >= 0 && rs < T.length) { const ls = primStartBack(T, le), re = primEndFwd(T, rs);
        /* Tip önceliği: metin sabiti + sayı → SQL Server metni sayıya çevirir ('5' + 1 = 6) */
        const numLit = (s, e) => { const x = T.slice(s, e + 1).filter(sigk); return x.length === 1 && x[0].k === 'n'; }; const strLit = (s, e) => { const x = T.slice(s, e + 1).filter(sigk); return x.length === 1 && x[0].k === 's'; };
        if ((numLit(ls, le) && strLit(rs, re)) || (strLit(ls, le) && numLit(rs, re))) { const sv = unq(T[strLit(ls, le) ? ls : rs].v).trim(); if (!/^-?\d+(\.\d+)?$/.test(sv)) throw new DErr(`Msg 245, Level 16, State 1: Conversion failed when converting the varchar value '${sv}' to data type int.`, 'Sayı ile metni + ile toplayamazsın. Birleştirmek istiyorsan önce sayıyı CAST ile metne çevir.'); out += '+'; continue; }
        if (isTextish(ls, le) || isTextish(rs, re)) {
          /* metin + sayısal ifade: SQL Server metni sayıya çevirmeye çalışır; sayı değilse Msg 245 */
          const lit = (a, b) => { const x = T.slice(a, b + 1).filter(sigk); return x.length === 1 && x[0].k === 's'; };
          if (isTextish(ls, le) && !isTextish(rs, re) && !lit(rs, re) && re > rs - 1) { out += '|| tcatchk_('; for (let k = rs; k <= re; k++) out += tv(T[k]); out += ')'; i = re; continue; }
          out += '||'; continue; } }
    }
    out += tv(T[i]);
  }
  return out;
}
function revLikeBrackets(sql) { // T-SQL LIKE '[a-c]%' → GLOB
  if (TSQL_COLL) return sql; // harmanlama taklidi açıkken LIKE köşeli parantezleri tlike_ ile çözülür
  const T = rt(sql); let out = '';
  for (let i = 0; i < T.length; i++) {
    if (isW(T[i], 'LIKE')) { const r = nx(T, i); if (T[r] && T[r].k === 's' && /\[[^\]]+\]/.test(T[r].v)) { const p = unq(T[r].v).toLowerCase().replace(/\*/g, '[*]').replace(/\?/g, '[?]').replace(/%/g, '*').replace(/_/g, '?').replace(/\[\^/g, '[^'); const neg = isW(T[pv(T, i)], 'NOT'); const le = pv(T, neg ? pv(T, i) : i); const ls = primStartBack(T, le); out = out.slice(0, out.length - txt(T.slice(ls, i)).length); out += `${neg ? 'NOT ' : ''}lower(${txt(T.slice(ls, le + 1))}) GLOB ${lit(p)}`; i = r; continue; } }
    out += tv(T[i]);
  }
  return out;
}
function revDivision(sql) { // MySQL/Oracle: / her zaman ondalıklı
  const T = rt(sql); let out = '';
  for (let i = 0; i < T.length; i++) { if (isP(T[i], '/')) { out += '* 1.0 /'; continue; } out += tv(T[i]); }
  return out;
}
/* MySQL: kesin (DECIMAL/tamsayı) bölmenin sonucu bölünenin ölçeği + 4 basamağa yuvarlanır (div_precision_increment).
   ((a.x + b.x) * 1.0 / (a.n + b.n)) gibi ara sonuçlar 5 basamağa iner; zincirli hesaplarda son basamak bundan etkilenir.
   Her bölme mydiv_(a, b, ölçek_a, ölçek_b) olur; ölçek sütun türünden (DEC_SCALE), değişmezden ya da çalışma anında
   değerin türünden (tamsayı → 0, kayan nokta → NULL) bulunur. Kayan noktalı bir taraf varsa bölme yuvarlanmaz. */
function myDivision(sql) {
  const T = rt(sql); const N = T.length;
  if (!T.some(t => isP(t, '/'))) return sql;
  const isOp = t => t && (t.k === 'o' || t.k === 'p');
  const caseEndBack = j => { let d = 0; for (let k = j; k >= 0; k--) { if (isW(T[k], 'END')) d++; else if (isW(T[k], 'CASE')) { d--; if (!d) return k; } } return -1; };
  const caseEndFwd = j => { let d = 0; for (let k = j; k < N; k++) { if (isW(T[k], 'CASE')) d++; else if (isW(T[k], 'END')) { d--; if (!d) return k; } } return -1; };
  const KW = /^(SELECT|FROM|WHERE|AND|OR|NOT|ON|AS|BY|WHEN|THEN|ELSE|CASE|IN|IS|LIKE|BETWEEN|HAVING|SET|VALUES|RETURN|DISTINCT|OVER|PARTITION|ORDER|GROUP|UNION|ALL|JOIN|LIMIT|EXISTS)$/;
  /* sola doğru bir birincil ifadenin başı; -1: tanınmadı */
  const primBack = j => {
    const t = T[j]; if (!t) return -1;
    if (isP(t, ')')) { const o = openP(T, j); const f = pv(T, o); if (isW(T[f], 'OVER')) { const c0 = pv(T, f); return isP(T[c0], ')') ? primBack(c0) : -1; } if (T[f] && T[f].k === 'w' && !KW.test(T[f].u)) return f; return o; }
    if (isW(t, 'END')) return caseEndBack(j);
    if (t.k === 'n' || t.k === 's') return j;
    if (t.k === 'w' && KW.test(t.u)) return -1;
    if (t.k === 'w' || t.k === 'q') { const a = pv(T, j); if (isP(T[a], '.')) { const b = pv(T, a); if (T[b] && (T[b].k === 'w' || T[b].k === 'q')) return b; } return j; }
    return -1;
  };
  const primFwd = j => {
    const t = T[j]; if (!t) return -1;
    if (isP(t, '-') || isP(t, '+')) { const r = primFwd(nx(T, j)); return r; }
    if (isP(t, '(')) return closeP(T, j);
    if (isW(t, 'CASE')) return caseEndFwd(j);
    if (t.k === 'n' || t.k === 's') return j;
    if (t.k === 'w' && KW.test(t.u)) return -1;
    if (t.k === 'w' || t.k === 'q') { const a = nx(T, j); if (isP(T[a], '(')) { const c = closeP(T, a); const ov = nx(T, c); if (isW(T[ov], 'OVER')) { const o2 = nx(T, ov); return isP(T[o2], '(') ? closeP(T, o2) : -1; } return c; } if (isP(T[a], '.')) { const b = nx(T, a); if (T[b] && (T[b].k === 'w' || T[b].k === 'q')) return b; } return j; }
    return -1;
  };
  /* ölçek: sayı (bilinen), dize (SQL ifadesi), null (kayan nokta / bilinmiyor) */
  const smax = (a, b) => a === null || b === null ? null : typeof a === 'number' && typeof b === 'number' ? Math.max(a, b) : `mymax_(${a}, ${b})`;
  const ssum = (a, b, c) => a === null || b === null ? null : typeof a === 'number' && typeof b === 'number' ? a + b + (c || 0) : `(${a} + ${b}${c ? ' + ' + c : ''})`;
  function scale(a, b) { // T[a..b] ifadesi
    const S = []; for (let k = a; k <= b; k++) if (sigk(T[k])) S.push(k);
    let p = 0;
    const add = () => { let v = mul(); while (p < S.length && (isP(T[S[p]], '+') || isP(T[S[p]], '-'))) { p++; v = smax(v, mul()); } return v; };
    const mul = () => { let v = un(); while (p < S.length && (isP(T[S[p]], '*') || isP(T[S[p]], '/') || isP(T[S[p]], '%'))) { const op = T[S[p]].v; p++; const w = un(); v = op === '*' ? ssum(v, w) : op === '/' ? (w === null ? null : ssum(v, 0, 4)) : smax(v, w); } return v; };
    const un = () => { if (p < S.length && (isP(T[S[p]], '-') || isP(T[S[p]], '+'))) p++; return prim(); };
    const prim = () => {
      if (p >= S.length) throw 0; const k = S[p], t = T[k];
      if (t.k === 'n') { p++; if (/e/i.test(t.v)) return null; const m = t.v.match(/\.(\d*)$/); return m ? m[1].length : 0; }
      if (t.k === 's') { p++; return null; }
      if (isP(t, '(')) { const c = closeP(T, k); if (isW(T[nx(T, k)], 'SELECT', 'WITH')) { p = S.indexOf(c) + 1; return `myscl_(${txt(T.slice(k, c + 1))})`; } const v = scale(k + 1, c - 1); p = S.indexOf(c) + 1; return v; }
      if (isW(t, 'CASE')) { const e = caseEndFwd(k); let v = 0, d = 0, st = -1; for (let q = k + 1; q < e; q++) { const x = T[q]; if (isW(x, 'CASE')) d++; else if (isW(x, 'END')) d--; if (d) continue; if (isW(x, 'THEN', 'ELSE')) { if (st >= 0) return null; st = q + 1; } else if (isW(x, 'WHEN') && st >= 0) { v = smax(v, scale(st, q - 1)); st = -1; } } if (st >= 0) v = smax(v, scale(st, e - 1)); p = S.indexOf(e) + 1; return v; }
      if (t.k === 'w' || t.k === 'q') {
        const o = nx(T, k);
        if (isP(T[o], '(')) { const c = closeP(T, o); p = S.indexOf(c) + 1; { const ov = nx(T, c); if (isW(T[ov], 'OVER') && isP(T[nx(T, ov)], '(')) p = S.indexOf(closeP(T, nx(T, ov))) + 1; } const F = t.u || '';
          const args = []; { let d = 0, st = o + 1; for (let q = o + 1; q <= c; q++) { if (isP(T[q], '(')) d++; else if (isP(T[q], ')')) { if (q === c) { args.push([st, q - 1]); break; } d--; } else if (!d && isP(T[q], ',')) { args.push([st, q - 1]); st = q + 1; } } }
          const sa = i => args[i] && T.slice(args[i][0], args[i][1] + 1).some(sigk) ? scale(args[i][0], args[i][1]) : null;
          if (F === 'COUNT') return 0;
          if (/^(SUM|MIN|MAX|ABS|TMIN_|TMAX_)$/.test(F)) { const q0 = args[0] && T.slice(args[0][0], args[0][1] + 1).findIndex(sigk); if (args[0] && isW(T[args[0][0] + q0], 'DISTINCT')) return scale(args[0][0] + q0 + 1, args[0][1]); return sa(0); }
          if (/^(COALESCE|IFNULL|GREATEST|LEAST)$/.test(F)) { let v = sa(0); for (let i = 1; i < args.length; i++) v = smax(v, sa(i)); return v; }
          if (/^(ROUND|TROUND_|TRUNCATE|TRUNC_)$/.test(F)) { const s1 = sa(0); if (s1 === null) return null; const n = args[1] ? txt(T.slice(args[1][0], args[1][1] + 1)).trim() : '0'; return /^\d+$/.test(n) ? +n : null; }
          if (F === 'CAST') { const ct = txt(T.slice(o + 1, c)).toUpperCase(); if (/\bAS\s+(SIGNED|UNSIGNED|INTEGER|INT|BIGINT)\b/.test(ct)) return 0; const m = ct.match(/\bAS\s+DECIMAL\s*\(\s*\d+\s*,\s*(\d+)\s*\)/); if (m) return +m[1]; if (/\bAS\s+DECIMAL\b/.test(ct)) return 0; return null; }
          return null;
        }
        let j = k, nm = t; if (isP(T[o], '.')) { j = nx(T, o); nm = T[j]; }
        p = S.indexOf(j) + 1; const n = String(nm.k === 'q' ? nm.v.slice(1, -1) : nm.v).toLowerCase();
        if (nm.k === 'w' && /^(NULL|TRUE|FALSE)$/.test(nm.u)) return 0;
        const ds = DEC_SCALE.get(n); if (ds > 0) return ds;
        return `myscl_(${txt(T.slice(k, j + 1))})`;
      }
      throw 0;
    };
    try { const v = add(); return p >= S.length ? v : null; } catch (e) { return null; }
  }
  const pre = new Map(), suf = new Map(), rep = new Map(); let ok = true;
  const sq = v => v === null ? 'NULL' : String(v);
  for (let k = 0; k < N; k++) {
    if (!isP(T[k], '/')) continue;
    // sol: * / % ile bağlı birincil ifadeler zinciri
    let L = primBack(pv(T, k)); if (L < 0) { ok = false; break; }
    for (;;) { const q = pv(T, L); if (!(isP(T[q], '*') || isP(T[q], '/') || isP(T[q], '%'))) break; const L2 = primBack(pv(T, q)); if (L2 < 0) break; L = L2; }
    { const q = pv(T, L); if ((isP(T[q], '-') || isP(T[q], '+')) && (pv(T, q) < 0 || isOp(T[pv(T, q)]) && !isP(T[pv(T, q)], ')') || (T[pv(T, q)].k === 'w' && KW.test(T[pv(T, q)].u)))) L = q; }
    const R = primFwd(nx(T, k)); if (R < 0) { ok = false; break; }
    const sa = scale(L, pv(T, k)), sb = scale(nx(T, k), R);
    if (!pre.has(L)) pre.set(L, []); pre.get(L).push({ R }); rep.set(k, ', ');
    if (!suf.has(R)) suf.set(R, []); suf.get(R).push({ L, s: `, ${sq(sa)}, ${sq(sb)})` });
  }
  if (!ok) return revDivision(sql);
  let out = '';
  for (let k = 0; k < N; k++) {
    if (pre.has(k)) out += pre.get(k).sort((a, b) => b.R - a.R).map(() => 'mydiv_(').join('');
    out += rep.has(k) ? rep.get(k) : tv(T[k]);
    if (suf.has(k)) out += suf.get(k).sort((a, b) => b.L - a.L).map(x => x.s).join('');
  }
  return out;
}
/* MySQL: ROW_NUMBER/RANK/DENSE_RANK/NTILE BIGINT UNSIGNED döndürür; çıkarma sonucu eksiye düşerse sunucu hata verir
   (ERROR 1690). Öğrencinin kendi sorgusunda da aynı hata görünsün diye bu çıkarmalar myusub_(a, b) olur. */
function myUnsigned(sql) {
  if (!/\b(ROW_NUMBER|RANK|DENSE_RANK|NTILE)\s*\(/i.test(sql) || !sql.includes('-')) return sql;
  const T = rt(sql); const N = T.length;
  const wins = []; // [baş, son] pencere çağrıları
  for (let k = 0; k < N; k++) { if (!isW(T[k], 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE') || isP(T[pv(T, k)], '.')) continue; const o = nx(T, k); if (!isP(T[o], '(')) continue; const c = closeP(T, o); const ov = nx(T, c); if (!isW(T[ov], 'OVER')) continue; const o2 = nx(T, ov); if (!isP(T[o2], '(')) continue; wins.push([k, closeP(T, o2)]); }
  if (!wins.length) return sql;
  const primF = j => { const t = T[j]; if (!t) return -1; if (isP(t, '(')) return closeP(T, j); if (t.k === 'n') return j; if (t.k === 'w' || t.k === 'q') { const a = nx(T, j); if (isP(T[a], '(')) return closeP(T, a); if (isP(T[a], '.')) return nx(T, a); return j; } return -1; };
  const primB = j => { const t = T[j]; if (!t) return -1; if (isP(t, ')')) { const o = openP(T, j); const f = pv(T, o); return T[f] && T[f].k === 'w' && !/^(AND|OR|NOT|IN|WHEN|THEN|ELSE|SELECT|WHERE|ON|BY|AS)$/.test(T[f].u) ? f : o; } if (t.k === 'n') return j; if (t.k === 'w' || t.k === 'q') { const a = pv(T, j); if (isP(T[a], '.')) return pv(T, a); return j; } return -1; };
  const pre = new Map(), suf = new Map(), rep = new Map();
  for (const [a, b] of wins) {
    const m = nx(T, b);
    if (isP(T[m], '-') && !isP(T[pv(T, a)], '*') && !isP(T[pv(T, a)], '/')) { const r = primF(nx(T, m)); const after = nx(T, r); if (r >= 0 && !(isP(T[after], '*') || isP(T[after], '/'))) { pre.set(a, (pre.get(a) || '') + 'myusub_('); rep.set(m, ', '); suf.set(r, (suf.get(r) || '') + ')'); continue; } }
    const q = pv(T, a);
    if (isP(T[q], '-')) { const l = primB(pv(T, q)); const bef = pv(T, l); if (l >= 0 && !(isP(T[bef], '*') || isP(T[bef], '/') || isP(T[bef], '-') || isP(T[bef], '+'))) { pre.set(l, (pre.get(l) || '') + 'myusub_('); rep.set(q, ', '); suf.set(b, (suf.get(b) || '') + ')'); } }
  }
  if (!rep.size) return sql;
  let out = ''; for (let k = 0; k < N; k++) { if (pre.has(k)) out += pre.get(k); out += rep.has(k) ? rep.get(k) : tv(T[k]); if (suf.has(k)) out += suf.get(k); }
  return out;
}
function revNullsOrder(sql) { // PG/Oracle: ASC'de NULL sonda, DESC'de başta
  const T = rt(sql); const D = depthAt(T); const ins = [];
  for (let i = 0; i < T.length; i++) {
    if (!(isW(T[i], 'ORDER') && isW(T[nx(T, i)], 'BY'))) continue;
    const dep = D[i]; let j = nx(T, nx(T, i)); let itemStart = j;
    const finishItem = (end) => { // [itemStart, end)
      const toks = T.slice(itemStart, end); if (toks.some(t => isW(t, 'NULLS'))) return;
      const sig = toks.filter(sigk); if (!sig.length) return; const last = sig[sig.length - 1];
      let k = end; while (k > itemStart && !sigk(T[k - 1])) k--;
      ins.push({ at: k, s: isW(last, 'DESC') ? ' NULLS FIRST' : ' NULLS LAST' });
    };
    for (; j < T.length; j++) {
      if (D[j] < dep || (D[j] === dep && (isP(T[j], ';') || isW(T[j], 'LIMIT', 'OFFSET', 'FETCH', 'ROWS', 'RANGE', 'GROUPS', 'UNION', 'INTERSECT', 'EXCEPT')))) { finishItem(j); break; }
      if (D[j] === dep && isP(T[j], ',')) { finishItem(j); itemStart = j + 1; }
    }
    if (j >= T.length) finishItem(T.length);
  }
  if (!ins.length) return sql;
  ins.sort((a, b) => b.at - a.at); let arr = T.map(tv);
  for (const x of ins) arr.splice(x.at, 0, x.s);
  return arr.join('');
}
function revOracleEmpty(sql) { const T = rt(sql); return T.map(t => t.k === 's' && t.v === "''" ? 'NULL' : tv(t)).join(''); }
function revRatio(sql) { // Oracle RATIO_TO_REPORT(x) OVER (…) → x / SUM(x) OVER (…)
  let T = rt(sql); for (let g = 0; g < 20; g++) { const i = T.findIndex(t => isW(t, 'RATIO_TO_REPORT')); if (i < 0) break; const o = nx(T, i); if (!isP(T[o], '(')) break; const c = closeP(T, o), v = nx(T, c); if (!isW(T[v], 'OVER')) break; const p = nx(T, v), z = isP(T[p], '(') ? closeP(T, p) : p, x = txt(T.slice(o + 1, c)); T = rt(txt(T.slice(0, i)) + `((${x}) / NULLIF(SUM(${x}) ${txt(T.slice(v, z + 1))}, 0))` + txt(T.slice(z + 1))); } return txt(T);
}
function revOracleConcat(sql) { return rewriteChains(sql, '||', ops => ops.every(x => !/^\s*'[^']/.test(x)) ? 'NULLIF(concat(' + ops.join(', ') + "), '')" : 'concat(' + ops.join(', ') + ')'); } /* Oracle'da bütün parçaları boş olan birleşim NULL'dır */
function revDateLits(sql) { const T = rt(sql); let out = ''; for (let i = 0; i < T.length; i++) { if (isW(T[i], 'DATE', 'TIMESTAMP') && T[nx(T, i)] && T[nx(T, i)].k === 's') { const k = nx(T, i); const op = nx(T, k), num = nx(T, op); if (T[op] && (isP(T[op], '+') || isP(T[op], '-')) && T[num] && T[num].k === 'n' && !(T[nx(T, num)] && (isP(T[nx(T, num)], '*') || isP(T[nx(T, num)], '/')))) { const fn = isW(T[i], 'TIMESTAMP') ? 'datetime' : 'date'; out += fn + '(' + T[k].v + ", '" + (isP(T[op], '-') ? '-' : '+') + T[num].v + " days')"; i = num; continue; } out += T[k].v; i = k; continue; } out += tv(T[i]); } return out; }
let IDENT_PENDING = [];
function identFlush(db) { const L = IDENT_PENDING; IDENT_PENDING = []; for (const x of L) { const ag = x.inc >= 0 ? 'MAX' : 'MIN'; db.exec(`CREATE TRIGGER "__ident_${x.t}_${x.col}" AFTER INSERT ON "${x.t}" WHEN NEW."${x.col}" IS NULL BEGIN UPDATE "${x.t}" SET "${x.col}" = COALESCE((SELECT ${ag}("${x.col}") FROM "${x.t}"), ${x.sd - x.inc}) + ${x.inc} WHERE rowid = NEW.rowid; END`); } }
function revDdlTsql(sql) {
  let s = sql;
  s = s.replace(/\b(N?VARCHAR|VARBINARY)\s*\(\s*MAX\s*\)/gi, 'TEXT');
  /* IDENTITY(başlangıç, artış): başlangıç/artış 1 değilse ya da sütun anahtar değilse, ekleme sonrası tetikleyiciyle numara verilir (gerçek SQL Server: IDENTITY(100, 10) → 100, 110) */
  const cm = s.match(/^\s*CREATE\s+TABLE\s+\[?(\w+)\]?/i);
  if (cm) s = s.replace(/(\[?\w+\]?)\s+(INT|INTEGER|BIGINT|SMALLINT)\s+IDENTITY\s*(?:\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\))?(\s+NOT\s+NULL)?(\s+PRIMARY\s+KEY)?/gi, (m, col, ty, sd, inc, nn, pk) => {
    sd = sd === undefined ? 1 : +sd; inc = inc === undefined ? 1 : +inc;
    if (pk && sd === 1 && inc === 1) return `${col} INTEGER PRIMARY KEY`;
    IDENT_PENDING.push({ t: cm[1], col: col.replace(/^\[|\]$/g, ''), sd, inc });
    return `${col} INT${pk ? ' PRIMARY KEY' : ''}`;
  });
  s = s.replace(/\bIDENTITY\s*(\(\s*-?\d+\s*,\s*-?\d+\s*\))?/gi, '');
  s = s.replace(/\bGETDATE\s*\(\s*\)/gi, 'CURRENT_TIMESTAMP').replace(/\bSYSDATETIME\s*\(\s*\)/gi, 'CURRENT_TIMESTAMP');
  s = s.replace(/ALTER\s+TABLE\s+(\S+)\s+ADD\s+(?!COLUMN\b|CONSTRAINT\b|PRIMARY\b|FOREIGN\b|UNIQUE\b|CHECK\b)/gi, 'ALTER TABLE $1 ADD COLUMN ');
  s = s.replace(/ALTER\s+TABLE\s+(\S+)\s+ALTER\s+COLUMN\b[^;]*/gi, m => { throw new DErr('ALTER COLUMN bu tarayıcı motorunda desteklenmiyor (SQLite sınırlaması).', 'Gerçek SQL Server\'da çalışır: ' + m.trim()); });
  return s;
}
function revSelectInto(sql) { // SELECT ... INTO t FROM → CREATE TABLE t AS SELECT ...
  const T = rt(sql); const D = depthAt(T);
  const ii = T.findIndex((t, i) => isW(t, 'INTO') && D[i] === 0 && !T.slice(0, i).some(x => isW(x, 'INSERT', 'MERGE')));
  if (ii < 0) return sql;
  const nm = nx(T, ii); let ne = nm; while (isP(T[nx(T, ne)], '.')) ne = nx(T, nx(T, ne));
  const name = txt(T.slice(nm, ne + 1));
  const startSel = (() => { if (isW(T[nx(T, -1)], 'WITH')) return nx(T, -1); return T.findIndex((t, i) => isW(t, 'SELECT') && D[i] === 0); })();
  return txt(T.slice(0, startSel)) + 'CREATE TABLE ' + name + ' AS ' + txt(T.slice(startSel, ii)).replace(/\s+$/, ' ') + txt(T.slice(ne + 1)).replace(/^\s+/, '');
}
function revTemp(sql) { // #tablo → tmp_tablo
  const T = rt(sql); let out = '';
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.k === 'tmp') { const nm = 'tmp_' + t.v.replace(/^#+/, ''); const p = pv(T, i), pp = pv(T, p); if (isW(T[p], 'TABLE') && isW(T[pp], 'CREATE')) { out = out.replace(/CREATE(\s+)TABLE(\s*)$/i, 'CREATE$1TEMP TABLE$2'); } out += nm; continue; }
    out += tv(t);
  }
  return out;
}
function revOutput(sql) { // OUTPUT inserted.x, deleted.y → RETURNING (basit)
  const T = rt(sql); const oi = T.findIndex(t => isW(t, 'OUTPUT')); if (oi < 0) return sql;
  const D = depthAt(T); const head = T.slice(0, oi).find(sigk);
  let e = T.length; const stops = ['FROM', 'WHERE', 'VALUES', 'SELECT', 'DEFAULT'];
  for (let j = nx(T, oi); j < T.length; j++) if (D[j] === D[oi] && (isW(T[j], ...stops) || isP(T[j], ';') || isW(T[j], 'INTO'))) { e = j; break; }
  const list = txt(T.slice(nx(T, oi), e)).trim();
  if (/\bdeleted\./i.test(list) && isW(head, 'UPDATE')) throw new DErr('UPDATE ile OUTPUT deleted.* bu tarayıcı motorunda desteklenmiyor.', 'Gerçek SQL Server\'da eski değerleri döndürür; burada inserted.* kullanabilirsin.');
  const ret = list.replace(/\b(inserted|deleted)\./gi, '');
  let rest = txt(T.slice(e)); const semi = rest.match(/;\s*$/);
  if (semi) rest = rest.slice(0, semi.index);
  return txt(T.slice(0, oi)).replace(/\s+$/, ' ') + rest.replace(/^\s+/, '') + ' RETURNING ' + ret + (semi ? ';' : '');
}
function revInfoSchema(sql) {
  const TBL = "(SELECT 'anadolu' AS TABLE_CATALOG, 'dbo' AS TABLE_SCHEMA, name AS TABLE_NAME, CASE type WHEN 'table' THEN 'BASE TABLE' ELSE 'VIEW' END AS TABLE_TYPE FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%')";
  const COL = "(SELECT m.name AS TABLE_NAME, p.name AS COLUMN_NAME, p.cid + 1 AS ORDINAL_POSITION, tsqltype_(p.type) AS DATA_TYPE, CASE p.\"notnull\" WHEN 1 THEN 'NO' ELSE 'YES' END AS IS_NULLABLE, p.dflt_value AS COLUMN_DEFAULT FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%')";
  const SYST = "(SELECT name, rowid AS object_id, 'U' AS type, 'USER_TABLE' AS type_desc FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%')";
  const SYSC = "(SELECT p.name, (SELECT rowid FROM sqlite_master x WHERE x.name = m.name) AS object_id, p.cid + 1 AS column_id, tsqltype_(p.type) AS type_name, CASE p.\"notnull\" WHEN 1 THEN 0 ELSE 1 END AS is_nullable FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%')";
  const SYSI = "(SELECT name, tbl_name AS table_name, 'NONCLUSTERED' AS type_desc FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%')";
  const SYSV = "(SELECT name FROM sqlite_master WHERE type = 'view')";
  return sql.replace(/\bINFORMATION_SCHEMA\s*\.\s*TABLES\b/gi, TBL).replace(/\bINFORMATION_SCHEMA\s*\.\s*COLUMNS\b/gi, COL)
    .replace(/\bsys\s*\.\s*tables\b/gi, SYST).replace(/\bsys\s*\.\s*columns\b/gi, SYSC).replace(/\bsys\s*\.\s*indexes\b/gi, SYSI).replace(/\bsys\s*\.\s*views\b/gi, SYSV)
    .replace(/\buser_tables\b/gi, "(SELECT ascii_upper_(name) AS TABLE_NAME FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%')")
    .replace(/\buser_tab_columns\b/gi, "(SELECT ascii_upper_(m.name) AS TABLE_NAME, ascii_upper_(p.name) AS COLUMN_NAME, p.cid + 1 AS COLUMN_ID, CASE WHEN ascii_upper_(p.type) LIKE '%INT%' THEN 'NUMBER' WHEN ascii_upper_(p.type) IN ('REAL','FLOAT','DOUBLE') OR ascii_upper_(p.type) LIKE 'DEC%' OR ascii_upper_(p.type) LIKE 'NUM%' THEN 'NUMBER' WHEN ascii_upper_(p.type) LIKE '%DATE%' THEN 'DATE' ELSE 'VARCHAR2' END AS DATA_TYPE, CASE p.\"notnull\" WHEN 1 THEN 'N' ELSE 'Y' END AS NULLABLE FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%')")
    .replace(/\ball_tables\b/gi, "(SELECT 'ANADOLU' AS OWNER, ascii_upper_(name) AS TABLE_NAME FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%')");
}

/* GROUP BY ROLLUP / CUBE / GROUPING SETS / WITH ROLLUP taklitsi */
function revGrouping(sql, d) {
  if (!/\b(ROLLUP|CUBE|GROUPING\s+SETS)\b/i.test(sql)) return sql;
  const T = rt(sql); const D = depthAt(T);
  const gi = T.findIndex((t, i) => isW(t, 'GROUP') && D[i] === 0 && isW(T[nx(T, i)], 'BY'));
  if (gi < 0) throw new DErr('ROLLUP/CUBE yalnızca ana sorgunun GROUP BY kısmında destekleniyor.');
  // ana SELECT
  let si = -1; for (let i = 0; i < gi; i++) if (D[i] === 0 && isW(T[i], 'SELECT')) { si = i; break; }
  let fi = -1; for (let i = si + 1; i < gi; i++) if (D[i] === 0 && isW(T[i], 'FROM')) { fi = i; break; }
  const clauseEnd = (from) => { for (let i = from; i < T.length; i++) if (D[i] === 0 && (isW(T[i], 'HAVING', 'ORDER', 'LIMIT') || isP(T[i], ';'))) return i; return T.length; };
  const gbStart = nx(T, nx(T, gi)); const gbEnd = clauseEnd(gbStart);
  let hv = null, ob = null, tailI = gbEnd;
  if (isW(T[gbEnd], 'HAVING')) { const e = (() => { for (let i = gbEnd + 1; i < T.length; i++) if (D[i] === 0 && (isW(T[i], 'ORDER', 'LIMIT') || isP(T[i], ';'))) return i; return T.length; })(); hv = txt(T.slice(gbEnd, e)); tailI = e; }
  if (isW(T[tailI], 'ORDER')) { const e = (() => { for (let i = tailI + 1; i < T.length; i++) if (D[i] === 0 && (isW(T[i], 'LIMIT') || isP(T[i], ';'))) return i; return T.length; })(); ob = txt(T.slice(tailI, e)); tailI = e; }
  const tail = txt(T.slice(tailI));
  const prefix = txt(T.slice(0, si));
  const selDistinct = isW(T[nx(T, si)], 'DISTINCT');
  const listToks = T.slice(selDistinct ? nx(T, si) + 1 : si + 1, fi);
  const fromTxt = txt(T.slice(fi, gi));
  // grup ifadeleri
  let gbToks = T.slice(gbStart, gbEnd);
  let withRollup = false;
  { const s = gbToks.filter(sigk); if (s.length >= 2 && isW(s[s.length - 1], 'ROLLUP') && isW(s[s.length - 2], 'WITH')) { withRollup = true; const wi = gbToks.lastIndexOf(s[s.length - 2]); gbToks = gbToks.slice(0, wi); } }
  const items = splitTop(gbToks, ',').map(trimT).filter(x => x.length);
  let plain = [], sets = null;
  const norm = s => s.replace(/\s+/g, '').toLowerCase();
  for (const it of items) {
    if (isW(it[0], 'ROLLUP', 'CUBE')) { const cols = argsOf(it, nx(it, 0), closeP(it, nx(it, 0))).map(a => txt(trimT(a))); if (isW(it[0], 'ROLLUP')) { sets = []; for (let k = cols.length; k >= 0; k--) sets.push(cols.slice(0, k)); } else { sets = []; const n = cols.length; for (let m = (1 << n) - 1; m >= 0; m--) sets.push(cols.filter((_, b) => m & (1 << (n - 1 - b)))); } }
    else if (isW(it[0], 'GROUPING') && isW(it[nx(it, 0)], 'SETS')) { const o = nx(it, nx(it, 0)); sets = argsOf(it, o, closeP(it, o)).map(a => { a = trimT(a); if (isP(a[0], '(')) return argsOf(a, 0, closeP(a, 0)).map(x => txt(trimT(x))); return [txt(a)]; }); }
    else plain.push(txt(it));
  }
  if (withRollup) { const cols = plain; plain = []; sets = []; for (let k = cols.length; k >= 0; k--) sets.push(cols.slice(0, k)); }
  if (!sets) return sql;
  const all = [...new Set(plain.concat(...sets))];
  const selItems = splitTop(listToks, ',').map(trimT);
  const branch = (S, first) => {
    const grouped = new Set(plain.concat(S).map(norm));
    const outItems = selItems.map(toks => {
      // takma ad
      let ai = -1, dd = 0; for (let i = 0; i < toks.length; i++) { if (isP(toks[i], '(')) dd++; if (isP(toks[i], ')')) dd--; if (!dd && isW(toks[i], 'AS')) ai = i; }
      let expr = ai >= 0 ? txt(trimT(toks.slice(0, ai))) : txt(toks); let alias = ai >= 0 ? txt(toks.slice(ai + 1)).trim() : null;
      if (!alias) { const sg = toks.filter(sigk); if (sg.length >= 2 && (sg[sg.length - 1].k === 'w' || sg[sg.length - 1].k === 'q') && !isP(sg[sg.length - 2], '.') && sg[sg.length - 2].k !== 'o' && !isW(sg[sg.length - 2], 'CASE', 'END') && !(sg.length === 1)) { /* örtük takma ad */ const last = sg[sg.length - 1]; if (!isP(sg[sg.length - 2], '(')) { const k = toks.lastIndexOf(last); const e2 = txt(trimT(toks.slice(0, k))); if (/[)\w"\]]$/.test(e2) && !/^\w+$/.test(txt(toks).trim())) { expr = e2; alias = last.v; } } } }
      if (!alias) { const m = expr.match(/^(?:\w+\.)?(\w+)$/); if (m) alias = m[1]; }
      let e = expr;
      // GROUPING(x) / GROUPING_ID
      e = e.replace(/\bGROUPING\s*\(\s*([^()]+?)\s*\)/gi, (mm, x) => grouped.has(norm(x)) ? '0' : '1');
      if (all.some(c => norm(c) === norm(expr)) && !grouped.has(norm(expr))) e = 'NULL';
      return e + (alias ? ' AS ' + alias : '');
    });
    return 'SELECT ' + (selDistinct ? 'DISTINCT ' : '') + outItems.join(', ') + ' ' + fromTxt.trim() + (grouped.size ? ' GROUP BY ' + plain.concat(S).join(', ') : '') + (hv ? ' ' + hv.trim() : '');
  };
  const u = sets.map((S, k) => branch(S, k === 0)).join('\nUNION ALL\n');
  let obx = ob ? ' ' + ob.replace(/\b\w+\.(\w+)/g, '$1').replace(/\bGROUPING\s*\([^)]*\)/gi, '0') : '';
  void d;
  return prefix + 'SELECT * FROM (\n' + u + '\n)' + obx + tail;
}
/* PIVOT / UNPIVOT taklitsi */
function revPivot(sql, d, db) {
  if (!/\b(UN)?PIVOT\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 5; g++) {
    const pi = T.findIndex(t => isW(t, 'PIVOT', 'UNPIVOT')); if (pi < 0) break;
    const isUn = T[pi].u === 'UNPIVOT';
    // kaynak: PIVOT'tan önce gelen öğe (tablo [takma ad] veya (alt sorgu) [AS] takma ad)
    let se = pv(T, pi); let alias = null;
    if (T[se].k === 'w' && !isP(T[se], ')')) { const p2 = pv(T, se); if (isW(T[p2], 'AS')) { alias = T[se].v; se = pv(T, p2); } else if (isP(T[p2], ')') || T[p2].k === 'w' || T[p2].k === 'q') { if (!isW(T[p2], 'FROM', 'JOIN')) { alias = T[se].v; se = p2; } } }
    let ss = isP(T[se], ')') ? openP(T, se) : se;
    const srcTxt = txt(T.slice(ss, se + 1));
    const o = nx(T, pi), c = closeP(T, o);
    const inner = T.slice(o + 1, c);
    const forI = inner.findIndex(t => isW(t, 'FOR')), inI = inner.findIndex(t => isW(t, 'IN'));
    const aggTxt = txt(inner.slice(0, forI)).trim(); const pcol = txt(inner.slice(forI + 1, inI)).trim().replace(/^\[|\]$/g, '');
    const lo = inner.findIndex((t, k) => k > inI && isP(t, '(')); const lc = closeP(inner, lo);
    const vals = argsOf(inner, lo, lc).map(a => trimT(a)).map(a => { const tt = a.filter(sigk); let v = tt[0]; let al = null; if (tt.length >= 3 && isW(tt[1], 'AS')) al = tt[2].v; else if (tt.length === 2) al = tt[1].v; const raw = v.k === 'q' ? v.v.slice(1, -1) : v.k === 's' ? unq(v.v) : v.v; return { raw, lit: v.k === 'n' ? v.v : lit(raw), name: (al || raw).replace(/^"|"$/g, '') }; });
    // dış takma ad
    let after = nx(T, c), oalias = null, endI = c;
    if (isW(T[after], 'AS')) { oalias = T[nx(T, after)].v; endI = nx(T, after); } else if (T[after] && (T[after].k === 'w' || T[after].k === 'q') && !isW(T[after], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'ON')) { oalias = T[after].v; endI = after; }
    const srcSql = (isP(T[se], ')') ? srcTxt : srcTxt) + (alias ? ' AS ' + alias : '');
    let ctePrefix = ''; { const DD = depthAt(T); if (isW(T[nx(T, -1)], 'WITH')) { const ms = T.findIndex((t, z) => DD[z] === 0 && isW(t, 'SELECT')); if (ms > 0) ctePrefix = txt(T.slice(0, ms)); } }
    let cols = null; try { const st = db.prepare(revSimple(ctePrefix + 'SELECT * FROM ' + srcSql, d)); cols = st.getColumnNames(); st.free(); } catch (er) { throw new DErr('PIVOT kaynağı çalıştırılamadı: ' + er.message); }
    let rep;
    if (!isU(isUn)) {
      const am = aggTxt.match(/^(\w+)\s*\(\s*(.+?)\s*\)$/); if (!am) throw new DErr('PIVOT toplama ifadesi anlaşılamadı.');
      const vcol = am[2].replace(/^\[|\]$/g, '');
      const others = cols.filter(c2 => c2.toLowerCase() !== pcol.toLowerCase() && c2.toLowerCase() !== vcol.toLowerCase());
      rep = `(SELECT ${others.map(q2).join(', ')}${others.length ? ', ' : ''}${vals.map(v => `${am[1]}(CASE WHEN ${q2(pcol)} = ${v.lit} THEN ${q2(vcol)} END) AS ${q2(v.name)}`).join(', ')} FROM ${srcSql}${others.length ? ' GROUP BY ' + others.map(q2).join(', ') : ''})`;
    } else {
      const vcol = aggTxt.replace(/^\[|\]$/g, '');
      const names = vals.map(v => v.raw); const others = cols.filter(c2 => !names.map(x => x.toLowerCase()).includes(c2.toLowerCase()));
      rep = '(' + vals.map(v => `SELECT ${others.map(q2).join(', ')}${others.length ? ', ' : ''}${lit(v.name)} AS ${q2(pcol)}, ${q2(v.raw)} AS ${q2(vcol)} FROM ${srcSql} WHERE ${q2(v.raw)} IS NOT NULL`).join(' UNION ALL ') + ')';
    }
    T = rt(txt(T.slice(0, ss)) + rep + (oalias ? ' AS ' + oalias : '') + txt(T.slice(endI + 1)));
  }
  return txt(T);
  function isU(x) { return x; }
}
const q2 = c => '"' + String(c).replace(/^\[|\]$/g, '').replace(/^"|"$/g, '').replace(/"/g, '""') + '"';


/* CROSS / OUTER APPLY taklitsi: ilişkili alt sorguyu pencere fonksiyonlu JOIN'e çevirir */
function outerAliases(T, upto) {
  const D = depthAt(T); const set = new Set(); const dep = D[upto];
  let inFrom = false;
  for (let i = 0; i < upto; i++) {
    if (D[i] !== dep) continue;
    if (isW(T[i], 'FROM', 'JOIN', 'APPLY')) { inFrom = true; const n = nx(T, i); if (!T[n]) continue; let e = n; if (isP(T[n], '(')) e = closeP(T, n); else while (isP(T[nx(T, e)], '.')) e = nx(T, nx(T, e)); if (T[e].k === 'w' || T[e].k === 'q') set.add(T[e].v.replace(/^\[|\]$/g, '').toLowerCase()); let a = nx(T, e); if (isW(T[a], 'AS')) a = nx(T, a); if (T[a] && (T[a].k === 'w' || T[a].k === 'q') && !isW(T[a], 'WHERE', 'ON', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'FULL', 'CROSS', 'OUTER', 'GROUP', 'ORDER', 'APPLY')) set.add(T[a].v.replace(/^\[|\]$/g, '').toLowerCase()); }
    else if (inFrom && isP(T[i], ',')) { const n = nx(T, i); if (T[n] && (T[n].k === 'w' || T[n].k === 'q')) { set.add(T[n].v.toLowerCase()); let a = nx(T, n); if (isW(T[a], 'AS')) a = nx(T, a); if (T[a] && T[a].k === 'w' && !isW(T[a], 'WHERE', 'ON', 'JOIN')) set.add(T[a].v.toLowerCase()); } }
  }
  return set;
}
function refsOuter(toks, outerSet, innerSet) {
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if ((t.k === 'w' || t.k === 'q') && isP(toks[nx(toks, i)], '.')) { const nm = t.v.replace(/^\[|\]$/g, '').toLowerCase(); if (outerSet.has(nm) && !innerSet.has(nm)) return true; } }
  return false;
}
function revApply(sql, d, db) {
  if (!/\bAPPLY\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 6; g++) {
    const ai = T.findIndex((t, i) => isW(t, 'APPLY') && isW(T[pv(T, i)], 'CROSS', 'OUTER'));
    if (ai < 0) break;
    const kindI = pv(T, ai); const isOuter = T[kindI].u === 'OUTER';
    const o = nx(T, ai);
    if (isW(T[o], 'STRING_SPLIT', 'OPENJSON', 'GENERATE_SERIES') && isP(T[nx(T, o)], '(')) {
      const fo = nx(T, o), fc = closeP(T, fo); const A = argsOf(T, fo, fc).map(a => txt(a).trim());
      let end = fc, src, w = null;
      if (T[o].u === 'STRING_SPLIT') src = `json_each(${splitJson(A[0], A[1])})`;
      else if (T[o].u === 'OPENJSON') { src = `json_each(${A.join(', ')})`; w = ojWith(T, fc); if (w) end = w.end; }
      else throw new DErr('Bu taklit katmanında GENERATE_SERIES APPLY ile kullanılamıyor; FROM içinde kullan.');
      let k = nx(T, end), alias = null, aEnd = end;
      if (isW(T[k], 'AS')) { alias = T[nx(T, k)].v; aEnd = nx(T, k); } else if (T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'OUTER', 'LEFT', 'INNER', 'ON')) { alias = T[k].v; aEnd = k; }
      if (!alias) alias = '__ap' + g;
      let before = txt(T.slice(0, kindI)), after = txt(T.slice(aEnd + 1));
      if (w) { const repl = (s, sel) => { let out = s; for (const df of w.defs) { const ex = ojExpr(df, alias + '.value'); out = out.replace(new RegExp('(^|[^.\\w])(?:' + alias + '\\s*\\.\\s*)?\\[?' + df.name + '\\]?(?![\\w(])', 'g'), (m, p1, off, str) => /\bAS\s*$/i.test(str.slice(0, off + p1.length)) || /'[^']*$/.test(str.slice(0, off).replace(/'[^']*'/g, '')) ? m : p1 + ex + (sel && /^\s*(,|FROM\b)/i.test(str.slice(off + m.length)) ? ' AS ' + df.name : '')); } return out; }; before = repl(before, true); after = repl(after, false); }
      T = rt(before + (isOuter ? 'LEFT JOIN ' : 'JOIN ') + src + ' AS ' + alias + (isOuter ? ' ON 1 = 1' : '') + after);
      continue;
    }
    if (!isP(T[o], '(')) throw new DErr('APPLY bu tarayıcı motorunda yalnızca (alt sorgu) veya satır içi tablo değerli fonksiyonla destekleniyor.', 'STRING_SPLIT / OPENJSON gibi yerleşik fonksiyonlar gerçek SQL Server\'da çalışır.');
    const c = closeP(T, o);
    let k = nx(T, c), alias = null, endI = c;
    if (isW(T[k], 'AS')) { alias = T[nx(T, k)].v; endI = nx(T, k); }
    else if (T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'OUTER', 'LEFT', 'INNER', 'ON')) { alias = T[k].v; endI = k; }
    if (!alias) throw new DErr("Msg 102, Level 15: Incorrect syntax near ')'.", 'APPLY ile kullanılan alt sorguya takma ad ver: CROSS APPLY (...) AS x');
    const inner = trimT(T.slice(o + 1, c)); const ID = depthAt(inner);
    const at = w => inner.findIndex((t, i) => ID[i] === 0 && isW(t, w));
    const sel = at('SELECT'); if (sel < 0) throw new DErr('APPLY alt sorgusu SELECT ile başlamalı.');
    let p = nx(inner, sel), topN = null;
    if (isW(inner[p], 'TOP')) { const q = nx(inner, p); if (isP(inner[q], '(')) { const cc = closeP(inner, q); topN = txt(inner.slice(q + 1, cc)).trim(); p = nx(inner, cc); } else { topN = inner[q].v; p = nx(inner, q); } }
    if (at('FROM') < 0 && !refsOuter(inner, outerAliases(T, kindI), new Set())) { T = rt(txt(T.slice(0, kindI)) + (isOuter ? 'LEFT JOIN ' : 'CROSS JOIN ') + txt(T.slice(o, c + 1)) + ' AS ' + alias + (isOuter ? ' ON 1 = 1' : '') + txt(T.slice(endI + 1))); continue; }
    const fromI = at('FROM'); if (fromI < 0) throw new DErr('APPLY alt sorgusunda FROM bulunamadı.');
    const starts = ['WHERE', 'GROUP', 'HAVING', 'ORDER'].map(w => [w, at(w)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]);
    const clause = w => { const ix = starts.findIndex(x => x[0] === w); if (ix < 0) return null; const s0 = starts[ix][1]; const e0 = ix + 1 < starts.length ? starts[ix + 1][1] : inner.length; let b = nx(inner, s0); if (w === 'GROUP' || w === 'ORDER') b = nx(inner, b); return inner.slice(b, e0); };
    const fromEnd = starts.length ? starts[0][1] : inner.length;
    const listToks = inner.slice(p, fromI), fromToks = inner.slice(fromI + 1, fromEnd);
    const innerSet = outerAliases(inner, inner.length - 1 >= 0 ? inner.length - 1 : 0); innerSet.add(alias.toLowerCase());
    const outerSet = outerAliases(T, kindI);
    const W = clause('WHERE'), G = clause('GROUP'), H = clause('HAVING'), O = clause('ORDER');
    const conds = W ? splitTop(W, 'AND').map(trimT) : [];
    const ki = [], ko = [], keep = [];
    for (const cnd of conds) {
      if (!refsOuter(cnd, outerSet, innerSet)) { keep.push(txt(cnd)); continue; }
      const sides = splitTop(cnd, '=').map(trimT);
      if (sides.length !== 2) throw new DErr('APPLY içindeki ilişkili koşullar yalnızca eşitlik (=) olabilir.', 'Örn: WHERE o.customer_id = c.customer_id');
      const lo = refsOuter(sides[0], outerSet, innerSet), ro = refsOuter(sides[1], outerSet, innerSet);
      if (lo === ro) throw new DErr('APPLY koşulu çözümlenemedi.');
      ki.push(txt(lo ? sides[1] : sides[0])); ko.push(txt(lo ? sides[0] : sides[1]));
    }
    if ([listToks, fromToks, G || [], H || [], O || []].some(x => refsOuter(x, outerSet, innerSet))) throw new DErr('APPLY alt sorgusunda dış tabloya yalnızca WHERE içindeki eşitliklerle başvurulabilir (bu taklitnin sınırı).');
    const listTxt = txt(listToks).trim();
    const isAgg = /\b(COUNT|SUM|AVG|MIN|MAX|STRING_AGG)\s*\(/i.test(listTxt) && !G;
    let cols = listTxt + (ki.length ? ', ' + ki.map((x, i) => `${x} AS __k${i}`).join(', ') : '');
    if (topN && !isAgg) cols += `, ROW_NUMBER() OVER (${ki.length ? 'PARTITION BY ' + ki.join(', ') + ' ' : ''}ORDER BY ${O ? txt(O).trim() : '(SELECT NULL)'}) AS __rn`;
    let q = `SELECT ${cols} FROM ${txt(fromToks).trim()}${keep.length ? ' WHERE ' + keep.join(' AND ') : ''}`;
    if (isAgg && ki.length) q += ' GROUP BY ' + ki.join(', ');
    else if (G) q += ' GROUP BY ' + txt(G).trim() + (ki.length ? ', ' + ki.join(', ') : '');
    if (H) q += ' HAVING ' + txt(H).trim();
    const on = ki.map((x, i) => `${alias}.__k${i} = ${ko[i]}`).concat(topN && !isAgg ? [`${alias}.__rn <= ${topN}`] : []);
    const join = `${isOuter || isAgg ? 'LEFT JOIN' : 'JOIN'} (${q}) AS ${alias} ON ${on.length ? on.join(' AND ') : '1 = 1'}`;
    // alias.* → açık sütun listesi
    let before = txt(T.slice(0, kindI));
    if (new RegExp('\\b' + alias + '\\s*\\.\\s*\\*').test(before)) {
      let names = null; try { const st = db.prepare(revSimple(`SELECT ${listTxt} FROM ${txt(fromToks)} LIMIT 0`, d)); names = st.getColumnNames(); st.free(); } catch (er) { names = null; }
      if (names) before = before.replace(new RegExp('\\b' + alias + '\\s*\\.\\s*\\*', 'g'), names.map(n => `${alias}.${q2(n)}`).join(', '));
    }
    if (isAgg) { for (const it of splitTop(listToks, ',').map(trimT)) { const sg = it.filter(sigk); if (/^COUNT$/i.test(sg[0] && sg[0].v) && sg.length >= 3 && isW(sg[sg.length - 2], 'AS')) { const al = sg[sg.length - 1].v; before = before.replace(new RegExp('\\b' + alias + '\\s*\\.\\s*' + al + '\\b', 'g'), `COALESCE(${alias}.${al}, 0) AS ${al}`).replace(new RegExp('(COALESCE\\(' + alias + '\\.' + al + ', 0\\) AS ' + al + ')(\\s+AS\\s+\\w+)'), 'COALESCE(' + alias + '.' + al + ', 0)$2'); } } }
    T = rt(before + join + txt(T.slice(endI + 1)));
  }
  return txt(T);
}

/* (VALUES (...), (...)) AS t(a, b) → (SELECT column1 AS a, ... FROM (VALUES ...)) AS t */
function revValuesAlias(sql) {
  if (!/\bVALUES\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 10; g++) {
    let hit = -1;
    for (let i = 0; i < T.length; i++) { if (!isP(T[i], '(')) continue; const v = nx(T, i); if (!isW(T[v], 'VALUES')) continue; const c = closeP(T, i); let a = nx(T, c); if (isW(T[a], 'AS')) a = nx(T, a); const o = nx(T, a); if (T[a] && (T[a].k === 'w' || T[a].k === 'q') && isP(T[o], '(')) { hit = i; break; } }
    if (hit < 0) break;
    const c = closeP(T, hit); let a = nx(T, c); if (isW(T[a], 'AS')) a = nx(T, a); const o = nx(T, a), oc = closeP(T, o);
    const cols = argsOf(T, o, oc).map(x => txt(x).trim());
    const inner = txt(T.slice(hit + 1, c)).trim();
    const rep = `(SELECT ${cols.map((cn, k) => `column${k + 1} AS ${cn}`).join(', ')} FROM (${inner})) AS ${T[a].v}`;
    T = rt(txt(T.slice(0, hit)) + rep + txt(T.slice(oc + 1)));
  }
  return txt(T);
}

/* SQL Server FOR JSON / FOR XML PATH → json_group_array / group_concat */
const JSON_COL = 'JSON_F52E2B61-18A1-11d1-B105-00805F49916B', XML_COL = 'XML_F52E2B61-18A1-11d1-B105-00805F49916B';
function revForJsonXml(sql, db) {
  if (!/\bFOR\s+(JSON|XML)\b/i.test(sql)) return sql;
  for (let g = 0; g < 12; g++) {
    const T = rt(sql), D = depthAt(T);
    let i = -1; for (let k = 0; k < T.length; k++) if (isW(T[k], 'FOR') && isW(T[nx(T, k)], 'JSON', 'XML') && (i < 0 || D[k] > D[i])) i = k;
    if (i < 0) break;
    const dd = D[i];
    let o = -1; for (let j = i - 1; j >= 0; j--) if (isP(T[j], '(') && D[j] === dd - 1 && closeP(T, j) > i) { o = j; break; }
    let segS = 0, segE; if (o >= 0) { segS = o + 1; segE = closeP(T, o); } else { for (let j = i - 1; j >= 0; j--) if (D[j] === 0 && isP(T[j], ';')) { segS = j + 1; break; } segE = T.findIndex((t, j) => j > i && D[j] === 0 && isP(t, ';')); if (segE < 0) segE = T.length; }
    const s = T.findIndex((t, j) => j >= segS && j < i && D[j] === dd && isW(t, 'SELECT'));
    if (s < 0) throw new DErr('FOR JSON / FOR XML bir SELECT ifadesinin sonunda olmalı.');
    const opt = T.slice(nx(T, i), segE).filter(sigk); const kind = opt[0].u; const mode = (opt[1] && opt[1].u) || 'PATH';
    const optTxt = txt(T.slice(nx(T, i), segE));
    let rowTag = 'row'; { const m = optTxt.match(/\b(?:PATH|RAW)\s*\(\s*'([^']*)'\s*\)/i); if (m) rowTag = m[1]; else if (/\bAUTO\b/i.test(optTxt)) rowTag = null; }
    const root = (optTxt.match(/\bROOT\s*\(\s*'([^']*)'\s*\)/i) || [])[1] || (/\bROOT\b(?!\s*\()/i.test(optTxt) ? 'root' : null);
    const inclNull = /\bINCLUDE_NULL_VALUES\b/i.test(optTxt), noWrap = /\bWITHOUT_ARRAY_WRAPPER\b/i.test(optTxt);
    // .value('.', 'NVARCHAR(MAX)') takibi
    let tail = segE, asText = false;
    if (o >= 0) { const a1 = nx(T, segE); if (isP(T[a1], '.') && isW(T[nx(T, a1)], 'VALUE')) { const vo = nx(T, nx(T, a1)); tail = closeP(T, vo); asText = true; } }
    // seçim listesi
    const inner = T.slice(s, i); const ID = depthAt(inner);
    let p = nx(inner, 0); let head = 'SELECT ';
    if (isW(inner[p], 'DISTINCT')) { head += 'DISTINCT '; p = nx(inner, p); }
    if (isW(inner[p], 'TOP')) { const q = nx(inner, p); let e2 = q; if (isP(inner[q], '(')) e2 = closeP(inner, q); head += 'TOP ' + txt(inner.slice(q, e2 + 1)) + ' '; p = nx(inner, e2); }
    let fI = inner.findIndex((t, j) => j > p && ID[j] === 0 && isW(t, 'FROM')); const rest = fI < 0 ? '' : txt(inner.slice(fI));
    const items = splitTop(inner.slice(p, fI < 0 ? inner.length : fI), ',').map(trimT);
    let cols = [];
    if (items.length === 1 && items[0].filter(sigk).length === 1 && isP(items[0].find(sigk), '*') || items.some(it => { const sg = it.filter(sigk); return isP(sg[sg.length - 1], '*'); })) {
      let names = null; try { const st = db.prepare(reverse('SELECT ' + txt(inner.slice(p)), 'tsql', db)); names = st.getColumnNames(); st.free(); } catch (e) { names = null; }
      if (!names) throw new DErr('FOR JSON/XML ile SELECT * bu taklit katmanında ilişkili alt sorguda kullanılamıyor; sütunları tek tek yaz.');
      cols = names.map(n => ({ expr: q2(n), name: n }));
    } else {
      cols = items.map(it => { const sg = it.filter(sigk); let name = null, expr = txt(it).trim();
        if (sg.length >= 3 && isW(sg[sg.length - 2], 'AS')) { name = sg[sg.length - 1].v; expr = txt(it.slice(0, it.indexOf(sg[sg.length - 2]))).trim(); }
        else if (sg.length >= 3 && (sg[0].k === 'w' || sg[0].k === 'q') && isP(sg[1], '=')) { name = sg[0].v; expr = txt(it.slice(it.indexOf(sg[1]) + 1)).trim(); }
        else if (sg.length >= 2 && (sg[sg.length - 1].k === 'w' || sg[sg.length - 1].k === 'q') && !isP(sg[sg.length - 2], '.') && !isW(sg[sg.length - 1], 'END')) { name = sg[sg.length - 1].v; expr = txt(it.slice(0, it.indexOf(sg[sg.length - 1]))).trim(); }
        else if (sg.length && (sg[sg.length - 1].k === 'w' || sg[sg.length - 1].k === 'q') && sg.every(t => t.k === 'w' || t.k === 'q' || isP(t, '.'))) name = sg[sg.length - 1].v;
        if (name) name = name.replace(/^[\["']|[\]"']$/g, '');
        return { expr, name }; });
    }
    const sub = `${head}${cols.map((c, k) => `${c.expr} AS __c${k}`).join(', ')} ${rest}`;
    let agg;
    if (kind === 'JSON') {
      if (cols.some(c => !c.name)) throw new DErr('Msg 13605, Level 16: Column expressions and data sources without names or aliases cannot be formatted as JSON text using FOR JSON clause. Add alias to the unnamed column or table.', 'Hesaplanan her sütuna AS ile bir ad ver.');
      const scOf = e => { const m = String(e).trim().match(/^(?:\w+\.)?(\w+)$/); const v = m && DEC_SCALE.get(m[1].toLowerCase()); return v > 0 ? v : 0; };
      const tree = {}; cols.forEach((c, k) => { const parts = mode === 'PATH' ? c.name.split('.') : [c.name]; let node = tree; parts.slice(0, -1).forEach(pp => { node = node[pp] = node[pp] || {}; }); const sc = scOf(c.expr); node[parts[parts.length - 1]] = sc ? `(CASE WHEN __c${k} IS NULL THEN NULL ELSE json(printf('%.${sc}f', __c${k})) END)` : `__c${k}`; });
      const build = n => 'json_object(' + Object.keys(n).map(key => `'${key.replace(/'/g, "''")}', ${typeof n[key] === 'string' ? n[key] : build(n[key])}`).join(', ') + ')';
      let obj = build(tree); if (!inclNull) obj = `json_patch('{}', ${obj})`;
      agg = noWrap ? `group_concat(${obj}, ',')` : `json_group_array(json(${obj}))`;
      if (root) agg = `json_object('${root}', json(${agg}))`;
      agg = `nullif(${agg}, '[]')`;
    } else {
      const esc = x => asText ? x : `replace(replace(replace(CAST(${x} AS TEXT), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')`;
      const parts = cols.map((c, k) => { const v = `__c${k}`; if (!c.name || c.name === 'text()' || c.name === '*' || asText) return `coalesce(${esc(v)}, '')`; if (c.name.startsWith('@')) return `coalesce(${esc(v)}, '')`; return `coalesce('<${c.name}>' || ${esc(v)} || '</${c.name}>', '')`; });
      let rowE = parts.join(' || ');
      if (rowTag && !asText) rowE = `'<${rowTag}>' || ${rowE} || '</${rowTag}>'`;
      agg = `group_concat(${rowE}, '')`;
      if (root && !asText) agg = `'<${root}>' || ${agg} || '</${root}>'`;
    }
    const colName = o >= 0 ? '' : ` AS "${kind === 'JSON' ? JSON_COL : XML_COL}"`;
    const rep = `SELECT ${agg}${colName} FROM (${sub})`;
    let out;
    if (o >= 0) out = txt(T.slice(0, o)) + (kind === 'JSON' ? `json((${rep}))` : `(${rep})`) + txt(T.slice(tail + 1));
    else out = txt(T.slice(0, s)) + rep + txt(T.slice(segE));
    sql = out;
  }
  return sql;
}

/* GENERATE_SERIES (SQL Server 2022, PostgreSQL) → özyinelemeli CTE alt sorgusu */
let gsSeq = 0;
function revGenSeries(sql, d) {
  if (!/\bGENERATE_SERIES\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 10; g++) {
    const i = T.findIndex((t, k) => isW(t, 'GENERATE_SERIES') && isP(T[nx(T, k)], '('));
    if (i < 0) break;
    const prev = T[pv(T, i)];
    if (!(isW(prev, 'FROM', 'JOIN') || isP(prev, ','))) throw new DErr(d === 'tsql' ? 'GENERATE_SERIES tablo döndüren bir fonksiyondur; FROM içinde kullan.' : 'Bu taklit katmanında generate_series yalnızca FROM içinde destekleniyor.', 'Örn: SELECT value FROM GENERATE_SERIES(1, 10)');
    const o = nx(T, i), c = closeP(T, o); const A = argsOf(T, o, c).map(a => txt(a).trim());
    let k = nx(T, c), alias = null, col = null, end = c;
    if (isW(T[k], 'AS')) k = nx(T, k);
    if (T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'LEFT', 'INNER', 'ON', 'LIMIT', 'UNION', 'HAVING', 'OUTER', 'RIGHT', 'FULL')) { alias = T[k].v; end = k; const o2 = nx(T, k); if (isP(T[o2], '(')) { const c2 = closeP(T, o2); col = txt(T.slice(o2 + 1, c2)).trim(); end = c2; } }
    const cte = '__gs' + (++gsSeq);
    if (!col) col = d === 'tsql' ? 'value' : (alias || 'generate_series');
    if (!alias) alias = d === 'tsql' ? cte + 't' : 'generate_series';
    const st = A[2]; let base;
    const iv = st && st.match(/'\s*(-?\d+)\s*(day|days|week|weeks|month|months|year|years|hour|hours|minute|minutes)\s*'/i);
    if (iv) {
      let n = +iv[1], u = iv[2].toLowerCase().replace(/s$/, ''); if (u === 'week') { n *= 7; u = 'day'; }
      const fn = /\d\d:\d\d/.test(A[0] + A[1]) || u === 'hour' || u === 'minute' ? 'datetime' : 'date';
      const nextE = `${fn}(v, '${n >= 0 ? '+' : ''}${n} ${u}s')`;
      base = `SELECT ${fn}(${A[0]}) AS v UNION ALL SELECT ${nextE} FROM ${cte} WHERE ${nextE} ${n >= 0 ? '<=' : '>='} ${fn}(${A[1]})`;
    } else {
      const neg = st && /^\s*-/.test(st); const stp = st || '1';
      base = `SELECT ${A[0]} AS v UNION ALL SELECT v + (${stp}) FROM ${cte} WHERE v + (${stp}) ${neg ? '>=' : '<='} (${A[1]})`;
    }
    const rep = `(WITH RECURSIVE ${cte}(v) AS (${base}) SELECT v AS ${col} FROM ${cte}) AS ${alias}`;
    T = rt(txt(T.slice(0, i)) + rep + txt(T.slice(end + 1)));
  }
  return txt(T);
}
/* PostgreSQL ~ ~* !~ !~* → regexp_like */
function revPgRegex(sql) {
  if (!/~/.test(sql.replace(/'(?:[^']|'')*'/g, ''))) return sql;
  let T = rt(sql);
  for (let g = 0; g < 30; g++) {
    const i = T.findIndex(t => t.k === 'o' && t.v === '~');
    if (i < 0) break;
    let s = i, e = i; let neg = false, ci = false;
    if (isP(T[i - 1], '!')) { neg = true; s = i - 1; }
    if (isP(T[i + 1], '*')) { ci = true; e = i + 1; }
    const le = pv(T, s), ls = primStartBack(T, le); const rs = nx(T, e), re = primEndFwd(T, rs);
    const rep = `${neg ? 'NOT ' : ''}regexp_like(${txt(T.slice(ls, le + 1))}, ${txt(T.slice(rs, re + 1))}${ci ? ", 'i'" : ''})`;
    T = rt(txt(T.slice(0, ls)) + rep + txt(T.slice(re + 1)));
  }
  return txt(T);
}
/* SQL Server: FROM STRING_SPLIT(...) / FROM OPENJSON(...) [WITH (...)] (yanal olmayan kullanım) */
const OJ_TYPE = "CASE type WHEN 'null' THEN 0 WHEN 'text' THEN 1 WHEN 'integer' THEN 2 WHEN 'real' THEN 2 WHEN 'true' THEN 3 WHEN 'false' THEN 3 WHEN 'array' THEN 4 ELSE 5 END";
function ojWith(T, c) { // OPENJSON(...) sonrası WITH (...) → [{name, type, path, asJson}], bitiş
  const w = nx(T, c); if (!isW(T[w], 'WITH')) return null; const o = nx(T, w); if (!isP(T[o], '(')) return null; const cc = closeP(T, o);
  const defs = splitTop(trimT(T.slice(o + 1, cc)), ',').map(trimT).map(p => { const s = p.filter(sigk); const name = s[0].v.replace(/^\[|\]$/g, ''); const pi = s.findIndex(t => t.k === 's'); const aj = s.some(t => isW(t, 'JSON')); const type = txt(p.slice(p.indexOf(s[1]), pi >= 0 ? p.indexOf(s[pi]) : (aj ? p.indexOf(s.find(t => isW(t, 'AS'))) : p.length))).trim(); return { name, type, path: pi >= 0 ? unq(s[pi].v) : '$.' + name, asJson: aj }; });
  return { defs, end: cc };
}
function ojExpr(def, src) { const e = `json_extract(${src}, '${def.path.replace(/'/g, "''")}')`; return def.asJson ? e : revType(def.type, 'tsql', true).wrap(e); }
function revTsqlTvf(sql) {
  if (!/\b(STRING_SPLIT|OPENJSON)\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 10; g++) {
    const i = T.findIndex((t, k) => isW(t, 'STRING_SPLIT', 'OPENJSON') && isP(T[nx(T, k)], '(') && !T[k].lat);
    if (i < 0) break;
    const o = nx(T, i), c = closeP(T, o); const A = argsOf(T, o, c).map(a => txt(a).trim());
    let rep, end = c;
    if (T[i].u === 'STRING_SPLIT') rep = `(SELECT value${A[2] && A[2] !== '0' ? ', CAST(key AS INTEGER) + 1 AS ordinal' : ''} FROM json_each(${splitJson(A[0], A[1])}))`;
    else { const w = ojWith(T, c); const src = `json_each(${A.join(', ')})`; if (w) { rep = `(SELECT ${w.defs.map(df => ojExpr(df, 'value') + ' AS ' + q2(df.name)).join(', ')} FROM ${src})`; end = w.end; } else rep = `(SELECT key, value, ${OJ_TYPE} AS type FROM ${src})`; }
    let k = nx(T, end); if (!isW(T[k], 'AS') && !(T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'LEFT', 'INNER', 'ON', 'UNION', 'OUTER', 'OPTION'))) rep += ' AS __tvf' + g;
    T = rt(txt(T.slice(0, i)) + rep + txt(T.slice(end + 1)));
  }
  return txt(T);
}

/* BigQuery: proje.veriseti.tablo adları, dizi sabitleri ve [OFFSET(n)] erişimi */
function revBqNames(sql) {
  let T = rt(sql.replace(/\banadolu\s*\.\s*(?=[A-Za-z_])/gi, ''));
  let out = [];
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.k === 'q' && t.v[0] === '`') { const parts = t.v.slice(1, -1).split('.'); out.push({ k: 'w', v: parts[parts.length - 1], u: parts[parts.length - 1].toUpperCase() }); continue; }
    /* GoogleSQL'de çift tırnak metin sabitidir; tanımlayıcı ters tırnakla yazılır */
    if (t.k === 'q' && t.v[0] === '"') { out.push({ k: 's', v: "'" + t.v.slice(1, -1).replace(/""/g, '"').replace(/'/g, "''") + "'" }); continue; }
    if (t.k === 'q' && t.v[0] === '[') {
      const m = t.v.match(/^\[\s*(SAFE_)?(OFFSET|ORDINAL)\s*\(\s*([\s\S]+?)\s*\)\s*\]$/i);
      if (m) {
        let k = out.length - 1; while (k >= 0 && !sigk(out[k])) k--;
        const OT = out.slice(0, k + 1); const st = primStartBack(OT, k);
        const prim = txt(OT.slice(st)); const idx = /^\d+$/.test(m[3]) ? String(+m[3] - (m[2].toUpperCase() === 'ORDINAL' ? 1 : 0)) : `' || ((${m[3]})${m[2].toUpperCase() === 'ORDINAL' ? ' - 1' : ''}) || '`;
        out = out.slice(0, st); out.push({ k: 'w', v: `json_extract(${prim}, '$[${idx}]')`, u: 'JSON_EXTRACT' }); continue;
      }
      out.push({ k: 'w', v: `json_array(${t.v.slice(1, -1)})`, u: 'JSON_ARRAY' }); continue;
    }
    out.push(t);
  }
  return out.map(tv).join('');
}
function revBqUnnest(sql) {
  if (!/\bUNNEST\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 10; g++) {
    const i = T.findIndex((t, k) => isW(t, 'UNNEST') && isP(T[nx(T, k)], '('));
    if (i < 0) break;
    const o = nx(T, i), c = closeP(T, o); const inner = trimT(T.slice(o + 1, c)); const inTxt = txt(inner).trim();
    const prev = T[pv(T, i)];
    if (isW(prev, 'IN')) { T = rt(txt(T.slice(0, i)) + `(SELECT value FROM json_each(${inTxt}))` + txt(T.slice(c + 1))); continue; }
    let k = nx(T, c), end = c, alias = null, off = null;
    if (isW(T[k], 'AS')) k = nx(T, k);
    if (T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'LEFT', 'INNER', 'ON', 'LIMIT', 'UNION', 'WITH', 'HAVING')) { alias = T[k].v; end = k; k = nx(T, k); }
    if (isW(T[k], 'WITH') && isW(T[nx(T, k)], 'OFFSET')) { end = nx(T, k); let m = nx(T, end); if (isW(T[m], 'AS')) m = nx(T, m); if (T[m] && T[m].k === 'w' && !isW(T[m], 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'LIMIT')) { off = T[m].v; end = m; } else off = 'offset'; }
    if (!alias) alias = '__un' + g;
    const fT = inner.filter(sigk);
    if (isW(fT[0], 'GENERATE_DATE_ARRAY', 'GENERATE_ARRAY') && isP(fT[1], '(')) {
      const fo = inner.indexOf(fT[1]), fc = closeP(inner, fo); const A = argsOf(inner, fo, fc).map(x => txt(x).trim());
      const cte = '__ga' + (++gsSeq); let base;
      if (fT[0].u === 'GENERATE_DATE_ARRAY') { const mm = A[2] && A[2].match(/INTERVAL\s+(-?\d+)\s+(DAY|WEEK|MONTH|YEAR)/i); let n = mm ? +mm[1] : 1, u = mm ? mm[2].toLowerCase() : 'day'; if (u === 'week') { n *= 7; u = 'day'; } const nextE = `date(v, '${n >= 0 ? '+' : ''}${n} ${u}s')`; base = `SELECT date(${A[0]}) AS v UNION ALL SELECT ${nextE} FROM ${cte} WHERE ${nextE} ${n >= 0 ? '<=' : '>='} date(${A[1]})`; }
      else { const stp = A[2] || '1'; const neg = /^\s*-/.test(stp); base = `SELECT ${A[0]} AS v UNION ALL SELECT v + (${stp}) FROM ${cte} WHERE v + (${stp}) ${neg ? '>=' : '<='} (${A[1]})`; }
      const rep = `(WITH RECURSIVE ${cte}(v) AS (${base}) SELECT v AS ${alias}${off ? `, ROW_NUMBER() OVER () - 1 AS ${off}` : ''} FROM ${cte}) AS ${alias}`;
      T = rt(txt(T.slice(0, i)) + rep + txt(T.slice(end + 1))); continue;
    }
    const fix = s0 => { let s1 = s0.replace(new RegExp('(^|[^.\\w])' + alias + '(?![\\w.(])', 'g'), (m, p1, o2, str) => /\bAS\s*$/i.test(str.slice(0, o2 + p1.length)) || /'[^']*$/.test(str.slice(0, o2).replace(/'[^']*'/g, '')) ? m : p1 + alias + '.value'); if (off) s1 = s1.replace(new RegExp('(^|[^.\\w])' + off + '(?![\\w.(])', 'g'), (m, p1, o2, str) => /\bAS\s*$/i.test(str.slice(0, o2 + p1.length)) ? m : p1 + alias + '.key'); return s1; };
    T = rt(fix(txt(T.slice(0, i))) + `json_each(${inTxt}) AS ${alias}` + fix(txt(T.slice(end + 1))));
  }
  return txt(T);
}
/* BigQuery SELECT * EXCEPT (a, b) */
function revBqStarExcept(sql, db) {
  if (!/\*\s*EXCEPT\s*\(/i.test(sql)) return sql;
  const T = rt(sql), D = depthAt(T);
  const i = T.findIndex((t, k) => isP(t, '*') && isW(T[nx(T, k)], 'EXCEPT') && isP(T[nx(T, nx(T, k))], '('));
  if (i < 0) return sql;
  const e = nx(T, i), o = nx(T, e), c = closeP(T, o);
  const ex = argsOf(T, o, c).map(x => txt(x).trim().toLowerCase());
  let pre = '', st = i; const p = pv(T, i); if (isP(T[p], '.')) { st = pv(T, p); pre = T[st].v + '.'; }
  const plain = txt(T.slice(0, i)) + '*' + txt(T.slice(c + 1));
  let names = null; try { const q = reverse(plain.replace(/;\s*$/, ''), 'bq', db); const stt = db.prepare(q); names = stt.getColumnNames(); stt.free(); } catch (er) { names = null; }
  if (!names) throw new DErr('SELECT * EXCEPT bu taklit katmanında yalnızca ana sorguda destekleniyor.');
  const keep = names.filter(n => !ex.includes(n.toLowerCase())); void D;
  return txt(T.slice(0, st)) + keep.map(n => pre + q2(n)).join(', ') + txt(T.slice(c + 1));
}
/* x op ANY/SOME/ALL (alt sorgu) → SQLite karşılığı */
function revAnyAll(sql) {
  if (!/\b(ANY|SOME|ALL)\s*\(/i.test(sql)) return sql;
  for (let g = 0; g < 10; g++) {
    const T = rt(sql);
    const i = T.findIndex((t, k) => isW(t, 'ANY', 'SOME', 'ALL') && isP(T[nx(T, k)], '(') && T[pv(T, k)] && T[pv(T, k)].k === 'o' && ['>', '>=', '<', '<=', '=', '<>', '!='].includes(T[pv(T, k)].v));
    if (i < 0) break;
    const op = T[pv(T, i)].v, o = nx(T, i), c = closeP(T, o), q = txt(T.slice(o + 1, c)).trim();
    const all = isW(T[i], 'ALL'); let rep;
    const agg = (f, empty) => `(WITH __aa(__v) AS (${q}) SELECT ${empty ? `CASE WHEN COUNT(*) = 0 THEN ${empty} ELSE ${f}(__v) END` : `${f}(__v)`} FROM __aa)`;
    if (op === '=' && !all) rep = `IN (${q})`;
    else if ((op === '<>' || op === '!=') && all) rep = `NOT IN (${q})`;
    else if (op === '=' || op === '<>' || op === '!=') throw new DErr(`${op} ${T[i].u} bu taklit katmanında desteklenmiyor.`, 'Eşdeğerini IN / NOT IN veya EXISTS ile yaz.');
    else if (all) rep = op[0] === '>' ? `${op} ${agg('MAX', '-1e308')}` : `${op} ${agg('MIN', 'char(1114111)')}`;
    else rep = op[0] === '>' ? `${op} ${agg('MIN')}` : `${op} ${agg('MAX')}`;
    sql = txt(T.slice(0, pv(T, i))) + rep + txt(T.slice(c + 1));
  }
  return sql;
}
/* PostgreSQL SELECT DISTINCT ON (anahtar) ... ORDER BY ... */
function revDistinctOn(sql, db) {
  if (!/\bDISTINCT\s+ON\s*\(/i.test(sql)) return sql;
  const T = rt(sql), D = depthAt(T);
  const s = T.findIndex((t, k) => isW(t, 'SELECT') && isW(T[nx(T, k)], 'DISTINCT') && isW(T[nx(T, nx(T, k))], 'ON'));
  if (s < 0) return sql;
  const dep = D[s], o = nx(T, nx(T, nx(T, s))), c = closeP(T, o);
  const keys = txt(T.slice(o + 1, c)).trim();
  let fr = -1, ob = -1, end = T.length;
  for (let j = c + 1; j < T.length; j++) { if (D[j] < dep || (D[j] === dep && isP(T[j], ')'))) { end = j; break; } if (D[j] !== dep) continue; if (isP(T[j], ';')) { end = j; break; } if (fr < 0 && isW(T[j], 'FROM')) fr = j; if (isW(T[j], 'ORDER') && isW(T[nx(T, j)], 'BY')) ob = j; }
  if (fr < 0) return sql;
  let lim = end; if (ob > 0) for (let j = ob; j < end; j++) if (D[j] === dep && isW(T[j], 'LIMIT', 'OFFSET', 'FETCH')) { lim = j; break; }
  const sel = txt(T.slice(c + 1, fr)).trim(), body = txt(T.slice(fr, ob > 0 ? ob : end)).trim();
  const order = ob > 0 ? txt(T.slice(nx(T, nx(T, ob)) - 0, lim)).trim() : keys;
  const inner = `SELECT ${sel} ${body}`;
  let cols = null; try { const st = db.prepare(reverse(inner, 'pg', db)); cols = st.getColumnNames(); st.free(); } catch (e) { cols = null; }
  const proj = cols ? cols.map(q2).join(', ') : '*';
  const rep = `SELECT ${proj} FROM (SELECT ${sel}, ROW_NUMBER() OVER (PARTITION BY ${keys} ORDER BY ${order}) AS __rn ${body}) AS __d WHERE __rn = 1 ORDER BY ${keys}${lim < end ? ' ' + txt(T.slice(lim, end)).trim() : ''}`;
  return txt(T.slice(0, s)) + rep + txt(T.slice(end));
}
/* Oracle hiyerarşik sorgu: START WITH ... CONNECT BY PRIOR ... ve CONNECT BY LEVEL <= n satır üreteci */
function revConnectBy(sql) {
  if (!/\bCONNECT\s+BY\b/i.test(sql)) return sql;
  const T = rt(sql), D = depthAt(T);
  const cb = T.findIndex((t, k) => isW(t, 'CONNECT') && isW(T[nx(T, k)], 'BY') && D[k] === 0);
  if (cb < 0) {
    const k = T.findIndex((t, j) => isW(t, 'CONNECT') && isW(T[nx(T, j)], 'BY'));
    if (k < 0) return sql;
    let o = -1, dd = 0; for (let j = k; j >= 0; j--) { if (isP(T[j], ')')) dd++; else if (isP(T[j], '(')) { if (dd === 0) { o = j; break; } dd--; } }
    if (o < 0) return sql; const c = closeP(T, o);
    return txt(T.slice(0, o + 1)) + revConnectBy(txt(T.slice(o + 1, c))) + txt(T.slice(c));
  }
  const sel = T.findIndex((t, k) => isW(t, 'SELECT') && D[k] === 0);
  const fr = T.findIndex((t, k) => k > sel && isW(t, 'FROM') && D[k] === 0);
  if (sel < 0 || fr < 0) return sql;
  const at = (w, from, to) => { for (let j = from; j < to; j++) if (D[j] === 0 && isW(T[j], w)) return j; return -1; };
  let end = T.length; for (let j = cb; j < T.length; j++) if (D[j] === 0 && isP(T[j], ';')) { end = j; break; }
  const sw = at('START', fr, end), wh = at('WHERE', fr, end);
  let ob = -1; for (let j = cb; j < end; j++) if (D[j] === 0 && isW(T[j], 'ORDER')) { ob = j; break; }
  const cbEnd = ob > 0 ? ob : end;
  const fromEnd = Math.min(...[sw, wh, cb].filter(x => x > 0));
  const fromTxt = txt(T.slice(fr + 1, fromEnd)).trim();
  const list = txt(T.slice(sel + 1, fr)).trim();
  let cond = txt(T.slice(nx(T, nx(T, cb)), cbEnd)).trim().replace(/^NOCYCLE\s+/i, '');
  const startTxt = sw > 0 ? txt(T.slice(nx(T, nx(T, sw)), Math.min(...[cb, wh].filter(x => x > sw).concat([cb])))).trim() : null;
  const whereTxt = wh > 0 ? txt(T.slice(nx(T, wh), Math.min(...[sw, cb].filter(x => x > wh).concat([cb])))).trim() : null;
  let orderTxt = ob > 0 ? txt(T.slice(ob, end)).trim() : '';
  let sib = null; const ms = orderTxt.match(/^ORDER\s+SIBLINGS\s+BY\s+([\s\S]+)$/i); if (ms) { sib = ms[1].trim(); orderTxt = ''; }
  // satır üreteci
  const gen = cond.match(/^LEVEL\s*(<=|<)\s*(.+)$/i);
  if (gen && /^dual$/i.test(fromTxt)) {
    const lim = gen[1] === '<' ? `(${gen[2]}) - 1` : `(${gen[2]})`;
    const lst = splitTop(rt(list), ',').map(x => txt(x)).map(it => /^\s*LEVEL\s*$/i.test(it) ? ' __lvl AS LEVEL' : it.replace(/\bLEVEL\b/gi, '__lvl')).join(',');
    return txt(T.slice(0, sel)) + `WITH RECURSIVE __cb(__lvl) AS (SELECT 1 UNION ALL SELECT __lvl + 1 FROM __cb WHERE __lvl < ${lim}) SELECT ${lst} FROM __cb` + (whereTxt ? ' WHERE ' + whereTxt.replace(/\bLEVEL\b/gi, '__lvl') : '') + (orderTxt ? ' ' + orderTxt.replace(/\bLEVEL\b/gi, '__lvl') : '') + txt(T.slice(end));
  }
  const fm = fromTxt.match(/^([\w.]+)(?:\s+(?:AS\s+)?(\w+))?$/i);
  if (!fm) throw new DErr('Bu CONNECT BY biçimi taklit katmanında desteklenmiyor (tek tablo olmalı).');
  const tbl = fm[1], al = fm[2] || fm[1].split('.').pop();
  const strip = x => x.replace(new RegExp('\\b' + al + '\\s*\\.\\s*', 'gi'), '');
  let pc = strip(cond), parentCol, childCol;
  let m2 = pc.match(/^PRIOR\s+(\w+)\s*=\s*(\w+)$/i); if (m2) { parentCol = m2[1]; childCol = m2[2]; }
  else { m2 = pc.match(/^(\w+)\s*=\s*PRIOR\s+(\w+)$/i); if (m2) { childCol = m2[1]; parentCol = m2[2]; } }
  if (!parentCol) throw new DErr('CONNECT BY koşulu PRIOR a = b biçiminde olmalı.');
  const paths = [], roots = [];
  let lst = list.replace(/\bSYS_CONNECT_BY_PATH\s*\(\s*([^,()]+?)\s*,\s*('(?:[^']|'')*')\s*\)/gi, (mm, c, sep) => { paths.push({ c: strip(c).trim(), sep }); return `${al}.__path${paths.length}`; });
  lst = lst.replace(/\bCONNECT_BY_ROOT\s+(\w+(?:\s*\.\s*\w+)?)/gi, (mm, c) => { roots.push(strip(c).trim()); return `${al}.__root${roots.length}`; });
  const leaf = `(CASE WHEN EXISTS (SELECT 1 FROM ${tbl} __c WHERE __c.${childCol} = ${al}.${parentCol}) THEN 0 ELSE 1 END)`;
  const fix = x => x.replace(/\bCONNECT_BY_ISLEAF\b/gi, leaf).replace(/\bLEVEL\b/gi, `${al}.__lvl`);
  lst = splitTop(rt(lst), ',').map(x => txt(x)).map(it => /^\s*LEVEL\s*$/i.test(it) ? ` ${al}.__lvl AS __LEVELAS` : it).join(',');
  lst = fix(lst).replace(/__LEVELAS/g, 'LEVEL');
  const skE = x => `CASE WHEN typeof(${x}) IN ('integer', 'real') THEN printf('%020.4f', ${x}) ELSE CAST(${x} AS TEXT) END`;
  const sk0 = sib ? skE(sib.replace(/\s+(ASC|DESC)$/i, '')) : `printf('%012d', ${al}.rowid)`;
  const sk1 = sib ? skE(sib.replace(/\s+(ASC|DESC)$/i, '').replace(new RegExp('\\b' + al + '\\s*\\.', 'gi'), '__k.')) : `printf('%012d', __k.rowid)`;
  const sibK = sib ? sib.replace(/\s+(ASC|DESC)$/i, '').replace(new RegExp('\\b' + al + '\\s*\\.\\s*', 'gi'), '') : null;
  const sk1b = sib ? skE('__k.' + sibK.trim()) : sk1;
  const extra0 = paths.map((p, i) => `, ${p.sep} || CAST(${al}.${p.c} AS TEXT) AS __path${i + 1}`).join('') + roots.map((r, i) => `, ${al}.${r} AS __root${i + 1}`).join('');
  const extra1 = paths.map((p, i) => `, __p.__path${i + 1} || ${p.sep} || CAST(__k.${p.c} AS TEXT)`).join('') + roots.map((r, i) => `, __p.__root${i + 1}`).join('');
  const anchor = `SELECT ${al}.*, 1 AS __lvl, ${sk0} AS __sk${extra0} FROM ${tbl} ${al}${startTxt ? ' WHERE ' + startTxt : ''}`;
  const rec = `SELECT __k.*, __p.__lvl + 1, __p.__sk || '/' || ${sk1b}${extra1} FROM ${tbl} __k JOIN __h __p ON __k.${childCol} = __p.${parentCol} WHERE __p.__lvl < 100`;
  const outer = `SELECT ${lst} FROM __h ${al}` + (whereTxt ? ' WHERE ' + fix(whereTxt) : '') + ' ' + (orderTxt ? fix(orderTxt) : `ORDER BY ${al}.__sk`);
  return txt(T.slice(0, sel)) + `WITH RECURSIVE __h AS (${anchor} UNION ALL ${rec}) ${outer}` + txt(T.slice(end));
}
/* BigQuery QUALIFY → dış sorguda WHERE */
function revBqQualify(sql, db) {
  if (!/\bQUALIFY\b/i.test(sql)) return sql;
  for (let g = 0; g < 6; g++) {
    const T = rt(sql), D = depthAt(T);
    const q = T.findIndex(t => isW(t, 'QUALIFY')); if (q < 0) break;
    const dep = D[q];
    let s = -1; for (let j = q - 1; j >= 0; j--) { if (D[j] < dep) break; if (D[j] === dep && isW(T[j], 'SELECT')) s = j; if (D[j] === dep && isP(T[j], ';')) break; }
    if (s < 0) throw new DErr('QUALIFY bir SELECT içinde olmalı.');
    let e = T.length, bal = 0; for (let j = q + 1; j < T.length; j++) { if (isP(T[j], '(')) bal++; else if (isP(T[j], ')')) { if (bal === 0) { e = j; break; } bal--; } else if (bal === 0 && (isP(T[j], ';') || isW(T[j], 'ORDER', 'LIMIT', 'UNION', 'EXCEPT', 'INTERSECT'))) { e = j; break; } }
    let te = e; bal = 0; for (let j = e; j < T.length; j++) { if (isP(T[j], '(')) bal++; else if (isP(T[j], ')')) { if (bal === 0) { te = j; break; } bal--; } else if (bal === 0 && (isP(T[j], ';') || isW(T[j], 'UNION', 'EXCEPT', 'INTERSECT'))) { te = j; break; } te = j + 1; }
    const inner = txt(T.slice(s, q)).trim(), cond = txt(T.slice(q + 1, e)).trim(), tail = txt(T.slice(e, te)).trim().replace(/\b[A-Za-z_]\w*\s*\.\s*([A-Za-z_]\w*)\b/g, '$1');
    let cols = null; try { const st = db.prepare(reverse(inner, 'bq', db)); cols = st.getColumnNames(); st.free(); } catch (er) { cols = null; }
    const proj = cols ? cols.map(q2).join(', ') : '*';
    let fr = -1; for (let j = s + 1; j < q; j++) if (D[j] === dep && isW(T[j], 'FROM')) { fr = j; break; }
    const rep = fr > 0 && !isW(T[nx(T, s)], 'DISTINCT')
      ? `SELECT ${proj} FROM (${txt(T.slice(s, fr)).trim()}, (${cond}) AS __q ${txt(T.slice(fr, q)).trim()}) AS __qo WHERE __q${tail ? ' ' + tail : ''}`
      : `SELECT ${proj} FROM (SELECT __qi.*, (${cond}) AS __q FROM (${inner}) AS __qi) AS __qo WHERE __q${tail ? ' ' + tail : ''}`;
    sql = txt(T.slice(0, s)) + rep + txt(T.slice(te));
  }
  return sql;
}

/* Tek bir ifadeyi SQLite'a çevir (veritabanı gerektirmeyen adımlar) */
/* case_sensitive_like açıkken ILIKE, iki tarafı küçülterek taklit edilir */
function revIlike(sql) {
  let T = rt(sql);
  for (let g = 0; g < 40; g++) {
    const i = T.findIndex(t => isW(t, 'ILIKE')); if (i < 0) break;
    const pe0 = pv(T, i); const neg = isW(T[pe0], 'NOT'); const le = neg ? pv(T, pe0) : pe0; const ls = primStartBack(T, le); const rs = nx(T, i); const re = primEndFwd(T, rs);
    T = rt(txt(T.slice(0, ls)) + `lower(${txt(T.slice(ls, le + 1))})${neg ? ' NOT' : ''} LIKE lower(${txt(T.slice(rs, re + 1))})` + txt(T.slice(re + 1)));
  }
  return txt(T);
}
const DEC_COLS = new Set();
const DEC_SCALE = new Map(); // sütun → SQL Server ondalık ölçeği (FOR JSON çıktısı için); çakışan adlar -1
function avgDecimal(x) {
  const t = String(x).trim();
  if (/^DISTINCT\b/i.test(t)) return true; // AVG(DISTINCT ...) olduğu gibi kalır
  if (/\d\.\d|\bCAST\s*\([\s\S]*\bAS\s+(DECIMAL|NUMERIC|FLOAT|REAL|MONEY|DOUBLE)/i.test(t)) return true;
  const m = t.match(/^(?:\w+\.)?(\w+)$/); return !!(m && DEC_COLS.has(m[1].toLowerCase()));
}
/* SQL Server'da tamsayı ifadenin AVG'si tamsayıdır (bölme kesilir): AVG(siparis) 5,95 değil 5 verir. Gerçek SQL Server ile karşılaştırıldı.
   Girdideki NULL olmayan değerlerin hepsi tamsayıysa sonuç kesilir; ROUND(tamsayı, n) de tamsayı kalır. */
let tavgCut = false;
function revTsqlAvg(sql, fn, nested) {
  fn = fn || 'tavg_';
  if (!/\bAVG\s*\(/i.test(sql)) return sql;
  const T = rt(sql); let out = ''; let i = 0, dep = 0;
  /* MySQL: tamsayı ortalamasının 4 basamağa yuvarlanması yalnızca dış sorgunun doğrudan seçim sütununda görünür;
     ifade içinde, alt sorguda ya da CTE'de sunucu tam duyarlığı taşır (ROUND(AVG(x), 2) gerçek değeri yuvarlar). */
  const myTop = (a, b) => { if (nested || dep) return false; let k = a - 1; while (k >= 0 && !sigk(T[k])) k--; if (!(isW(T[k], 'SELECT', 'DISTINCT', 'ALL') || isP(T[k], ','))) return false; const n = T[nx(T, b - 1)]; return !n || [',', ';', ')'].some(v => isP(n, v)) || isW(n, 'AS', 'FROM', 'UNION', 'ORDER', 'LIMIT') || (n && /^[A-Za-z_`"]/.test(tv(n)) && !isW(n, 'AND', 'OR', 'IS', 'BETWEEN', 'IN', 'LIKE', 'NOT')); };
  while (i < T.length) {
    const t = T[i];
    if (isP(t, '(')) dep++; else if (isP(t, ')')) dep--;
    if (isW(t, 'AVG') && !isP(T[i - 1], '.')) {
      const o = nx(T, i);
      if (isP(T[o], '(')) {
        const c = closeP(T, o); let inner = T.slice(o + 1, c); const k0 = inner.findIndex(sigk);
        const arg = txt(k0 >= 0 && isW(inner[k0], 'DISTINCT', 'ALL') ? inner.slice(k0 + 1) : inner);
        let j = nx(T, c), over = '';
        if (isW(T[j], 'OVER')) { const o2 = nx(T, j); if (isP(T[o2], '(')) { const c2 = closeP(T, o2); over = ' ' + txt(T.slice(j, c2 + 1)); j = c2 + 1; } else j = c + 1; } else j = c + 1;
        if (fn === 'myavg_' && !myTop(i, j)) { out += `AVG(${revTsqlAvg(txt(inner), fn, true)})${over}`; i = j; continue; }
        out += `${fn}(AVG(${revTsqlAvg(txt(inner), fn, true)})${over}, MIN(CASE WHEN (${revTsqlAvg(arg, fn, true)}) IS NULL OR typeof(${revTsqlAvg(arg, fn, true)}) = 'integer' THEN 1 ELSE 0 END)${over})`;
        i = j; continue;
      }
    }
    out += tv(t); i++;
  }
  return out;
}
function revSimple(sql, d, ctx) {
  let s = sql;
  if (d === 'sqlite') return s;
  if (d === 'tsql') {
    s = s.replace(/\bdbo\s*\.\s*/gi, ''); s = revTemp(s); s = revDdlTsql(s);
    s = s.replace(/\bWITH\s*\(\s*(NOLOCK|READUNCOMMITTED|UPDLOCK|HOLDLOCK|ROWLOCK|PAGLOCK|TABLOCKX?|XLOCK|READPAST|NOEXPAND|INDEX\s*\([^)]*\))(\s*,\s*(\w+|INDEX\s*\([^)]*\)))*\s*\)/gi, '');
    s = s.replace(/\bOPTION\s*\(\s*(MAXRECURSION\s+\d+|RECOMPILE|OPTIMIZE\s+FOR\s+UNKNOWN|(HASH|LOOP|MERGE)\s+JOIN|(HASH|ORDER)\s+GROUP|(HASH|MERGE|CONCAT)\s+UNION|FORCE\s+ORDER|MAXDOP\s+\d+|FAST\s+\d+|KEEP\s+PLAN|KEEPFIXED\s+PLAN)(\s*,\s*[^)]*)?\)/gi, '');
    s = s.replace(/\b(NON)?CLUSTERED\b(?=(?:[^']*'[^']*')*[^']*$)/gi, '').replace(/\bINCLUDE\s*\([^)]*\)/gi, '').replace(/(\bON\s+\w+\s*\([^)]*\)[^;]*?)\bWITH\s*\(\s*(FILLFACTOR|PAD_INDEX|ONLINE|DATA_COMPRESSION|SORT_IN_TEMPDB)[^)]*\)/gi, '$1');
    s = s.replace(/\bWITH\s+SCHEMABINDING\b/gi, '');
    s = s.replace(/\bNEXT\s+VALUE\s+FOR\s+\[?(\w+)\]?(\s+OVER\s*\([^)]*\))?/gi, "seq_next_('$1')");
    s = revTsqlTvf(s);
    if (/^\s*CREATE\s+(UNIQUE\s+)?\s*COLUMNSTORE\s+INDEX/i.test(s)) return "SELECT 'Columnstore indeksi taklit katmanında sembolik olarak oluşturuldu' AS bilgi WHERE 0";
  }
  if (d === 'bq') {
    s = s.replace(/\bWEEK\s*\(\s*MONDAY\s*\)/gi, 'ISOWEEK').replace(/\bWEEK\s*\(\s*SUNDAY\s*\)/gi, 'WEEK').replace(/\bDATETIME\s+(?='\d)/gi, '');
    s = s.replace(/\b(UNION|INTERSECT|EXCEPT)\s+DISTINCT\b/gi, '$1').replace(/\bNOT\s+ENFORCED\b/gi, '');
    s = s.replace(/\b(INT64|FLOAT64|STRING|BOOL|BIGNUMERIC|BYTES)\b/gi, m => ({ INT64: 'INTEGER', FLOAT64: 'REAL', STRING: 'TEXT', BOOL: 'INTEGER', BIGNUMERIC: 'REAL', BYTES: 'BLOB' })[m.toUpperCase()]);
    if (/^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TABLE\b/i.test(s)) { const TT = rt(s), DD = depthAt(TT); let cut = -1, end = TT.length; for (let j = 0; j < TT.length; j++) { if (DD[j] !== 0) continue; if (cut < 0 && (isW(TT[j], 'PARTITION', 'CLUSTER') && isW(TT[nx(TT, j)], 'BY') || isW(TT[j], 'OPTIONS'))) cut = j; if (cut >= 0 && isW(TT[j], 'AS')) { end = j; break; } } if (cut >= 0) s = txt(TT.slice(0, cut)) + ' ' + txt(TT.slice(end)); }
    if (/\/\s*\(?\s*0+(\.0+)?\s*\)?(?![\d.\w])/.test(s.replace(/'(?:[^']|'')*'/g, "''")) && !/\bIF\s*\(|\bCASE\b/i.test(s)) throw new DErr('Query error: division by zero: 1 / 0', 'Sıfıra bölme hatası. BigQuery\'de SAFE_DIVIDE(pay, payda) sıfırda NULL döndürür.');
  }
  s = revInfoSchema(s);
  s = revValuesAlias(s);
  s = revPercentile(s);
  if (d === 'pg') s = revIlike(revPgTur(revPgKosul(revPgCast(s))));
  if (d === 'oracle' && /RATIO_TO_REPORT/i.test(s)) s = revRatio(s);
  if (d === 'tsql' || d === 'oracle') s = revPgTur(s, d);
  if (d === 'pg') s = s.replace(/\bctid\b/gi, 'rowid');
  if (d === 'pg') s = revPgRegex(s);
  if (d === 'pg' || d === 'tsql') s = revGenSeries(s, d);
  if (d === 'oracle') s = s.replace(/\b(\w+)\s*\.\s*NEXTVAL\b/gi, "seq_next_('$1')").replace(/\b(\w+)\s*\.\s*CURRVAL\b/gi, "seq_curr_('$1')");
  if (d === 'mysql') { s = s.replace(/\bRLIKE\b/gi, 'REGEXP'); if (s.includes('\\')) s = rt(s).map(t => t.k === 's' && t.v.includes('\\') ? "'" + t.v.slice(1, -1).replace(/\\(.)/g, (m, c) => c === 'n' ? '\n' : c === 't' ? '\t' : c === "'" ? "''" : (c === '%' || c === '_') ? m : c) + "'" : tv(t)).join(''); }
  /* Oracle UPPER/LOWER dilden bağımsızdır: i ve ı -> I, İ ve I -> i (gerçek Oracle 23 ile yoklandı); Türkçe kural NLS_UPPER ile */
  if (d === 'oracle' && !ORA_TR_HARF) { const T = rt(s); s = T.map((t, i) => t.k === 'w' && (t.u === 'UPPER' || t.u === 'LOWER') && isP(T[nx(T, i)], '(') ? 'ora_' + t.u.toLowerCase() + '_' : tv(t)).join(''); }
  if (d === 'oracle') { s = s.replace(/\bFROM\s+dual\b/gi, '').replace(/\bMINUS\b/gi, 'EXCEPT'); s = revRownum(s); s = revOracleEmpty(s); s = s.replace(/\bSYSDATE\b(?!\s*\()/gi, 'SYSDATE()').replace(/\bSYSTIMESTAMP\b(?!\s*\()/gi, 'SYSDATE()').replace(/\bDBMS_RANDOM\s*\.\s*VALUE\b/gi, '((abs(random()) % 1000000) / 1000000.0)').replace(/\bROWID\b/g, 'rowid'); }
  if (d === 'mysql') { s = revMyIslec(s); s = revMysqlLimit(s).replace(/\bFROM\s+dual\b/gi, ''); s = s.replace(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/gi, 'ON CONFLICT DO UPDATE SET').replace(/\bVALUES\s*\(\s*(\w+)\s*\)(?=\s*(,|;|$))/gi, 'excluded.$1'); s = s.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO'); }
  if (d === 'oracle') s = s.replace(/(ALTER\s+TABLE\s+\S+\s+ADD)\s*\(([\s\S]*)\)\s*$/i, '$1 COLUMN $2');
  if (d === 'pg') s = s.replace(/\bOFFSET\s+(\d+|\([^()]*\))\s+LIMIT\s+(\d+|ALL|\([^()]*\))/gi, (m, o, l) => /^ALL$/i.test(l) ? 'LIMIT -1 OFFSET ' + o : 'LIMIT ' + l + ' OFFSET ' + o);
  if (d !== 'mysql') s = revOffsetFetch(s);
  s = s.replace(/\bCURRENT_DATE\b(?!\s*\()/gi, 'CURRENT_DATE()').replace(/\bCURRENT_TIMESTAMP\b(?!\s*\()/gi, (m, off, str) => /DEFAULT\s+$/i.test(str.slice(0, off)) ? m : 'CURRENT_TIMESTAMP()');
  if (d === 'pg') s = revPgDateLit(s);
  s = revDateLits(s);
  if (d === 'pg' || d === 'oracle' || d === 'mysql') s = revInterval(s, d);
  if (d === 'oracle' || d === 'pg') { const D0 = DATE_COLS; if (PG_DEGIL.size) DATE_COLS = new Set([...D0].filter(x => !PG_DEGIL.has(x))); /* türü tarih olmadığı bilinen sütun adı yüzünden tarih sanılmaz (gun INT) */ try { s = revDateArith(s, d); } finally { DATE_COLS = D0; } }
  if (d === 'tsql') { s = revLikeBrackets(s); s = revTsqlPlus(s); s = revSelectInto(s); s = revOutput(s); s = s.replace(/\bTRAN\b/gi, 'TRANSACTION'); s = revTsqlAvg(s); }
  if (d === 'mysql') s = revTsqlAvg(s, 'myavg_');
  s = revInner(s, d, ctx);
  if (d === 'oracle') s = revOracleConcat(s);
  if (d === 'mysql') { s = myUnsigned(s); s = myDivision(s); }
  else if (d === 'oracle' || d === 'bq') s = revDivision(s);
  if (d === 'pg' || d === 'oracle') s = revNullsOrder(s);
  if (d === 'tsql' && /\bBEGIN\s+TRANSACTION\b/i.test(s)) s = s.replace(/\bBEGIN\s+TRANSACTION\s+\w+/gi, 'BEGIN TRANSACTION');
  if (d === 'mysql') s = s.replace(/\bSTART\s+TRANSACTION\b/gi, 'BEGIN TRANSACTION');
  return s;
}
/* Bütün kiplerde ortak yazım köprüleri: SQLite'ın tanımadığı ama sunucuların kabul ettiği birleştirme yazımları */
const JOIN_SON = ['WHERE', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'UNION', 'EXCEPT', 'INTERSECT', 'MINUS', 'WINDOW', 'QUALIFY', 'RETURNING', 'SELECT', 'OPTION', 'FOR', 'SET', 'CONNECT', 'START'];
function revIcIceJoin(sql) { // a JOIN b JOIN c ON k1 ON k2 → a JOIN (b JOIN c ON k1) ON k2
  if ((sql.match(/\bJOIN\b/gi) || []).length < 2) return sql; let T = rt(sql);
  for (let g = 0; g < 12; g++) { const yig = [[]]; let hit = null;
    for (let i = 0; i < T.length && !hit; i++) { const t = T[i], Y = yig[yig.length - 1]; if (isP(t, '(')) { yig.push([]); continue; } if (isP(t, ')')) { if (yig.length > 1) yig.pop(); continue; } if (isP(t, ';')) { yig.length = 1; yig[0] = []; continue; } if (t.k !== 'w' || isP(T[pv(T, i)], '.')) continue;
      if (t.u === 'JOIN') { let j = pv(T, i); while (isW(T[j], 'INNER', 'OUTER', 'LEFT', 'RIGHT', 'FULL')) j = pv(T, j); if (!isW(T[j], 'CROSS', 'NATURAL')) Y.push(nx(T, i)); }
      else if ((t.u === 'ON' || t.u === 'USING') && Y.length) { Y.pop(); if (Y.length) { let d = 0, z = i + 1; for (; z < T.length; z++) { if (isP(T[z], '(')) d++; else if (isP(T[z], ')')) { if (!d) break; d--; } else if (!d && (isP(T[z], ';') || isP(T[z], ',') || isW(T[z], 'ON', 'JOIN', 'INNER', 'FULL', 'CROSS', 'NATURAL', ...JOIN_SON) || (isW(T[z], 'LEFT', 'RIGHT') && !isP(T[nx(T, z)], '(')))) break; } hit = [Y[Y.length - 1], z]; } }
      else if (JOIN_SON.includes(t.u)) Y.length = 0; }
    if (!hit) break; T = rt(txt(T.slice(0, hit[0])) + '(' + txt(T.slice(hit[0], hit[1])).trimEnd() + ') ' + txt(T.slice(hit[1]))); }
  return txt(T);
}
function revTakmaKolon(sql) { // FROM (SELECT …) t(a, b) → (WITH kx_(a, b) AS (SELECT …) SELECT * FROM kx_) t
  let T = rt(sql); for (let g = 0; g < 10; g++) { let hit = null; for (let i = 0; i < T.length; i++) { if (!isP(T[i], '(') || !isW(T[pv(T, i)], 'FROM', 'JOIN', 'LATERAL') && !isP(T[pv(T, i)], ',') || !isW(T[nx(T, i)], 'SELECT', 'WITH')) continue; const c = closeP(T, i); let a = nx(T, c); if (isW(T[a], 'AS')) a = nx(T, a); const o = nx(T, a); if (T[a] && (T[a].k === 'q' || (T[a].k === 'w' && !/^(ON|WHERE|JOIN|CROSS|INNER|LEFT|RIGHT|FULL|GROUP|ORDER|UNION|USING|LIMIT|HAVING|PIVOT|UNPIVOT|OUTER|WITH|SET|OVER|IN|VALUES)$/.test(T[a].u))) && isP(T[o], '(')) { const z = closeP(T, o); if (argsOf(T, o, z).every(x => trimT(x).filter(sigk).length === 1)) { hit = [i, c, a, o, z]; break; } } }
    if (!hit) break; const [i, c, a, o, z] = hit; T = rt(txt(T.slice(0, i)) + `(WITH kx_${txt(T.slice(o, z + 1))} AS ${txt(T.slice(i, c + 1))} SELECT * FROM kx_) AS ${T[a].v}` + txt(T.slice(z + 1))); } return txt(T);
}
function revOraDis(sql) { // Oracle eski dış birleştirme: a.x = b.y(+) → LEFT JOIN b ON …
  if (!/\(\s*\+\s*\)/.test(sql)) return sql; let T = rt(sql);
  for (let g = 0; g < 12; g++) { const p0 = T.findIndex((t, i) => isP(t, '(') && isP(T[nx(T, i)], '+') && isP(T[nx(T, nx(T, i))], ')')); if (p0 < 0) break;
    let d = 0, b = p0; for (; b >= 0; b--) { if (isP(T[b], ')')) d++; else if (isP(T[b], '(') && b !== p0) { if (!d) break; d--; } } b++; d = 0; let fr = -1, wh = -1, e = b; for (; e < T.length; e++) { const t = T[e]; if (isP(t, '(')) d++; else if (isP(t, ')')) { if (!d) break; d--; } else if (!d) { if (isP(t, ';')) break; if (isW(t, 'FROM') && fr < 0) fr = e; else if (isW(t, 'WHERE') && wh < 0) wh = e; else if (wh > 0 && isW(t, 'GROUP', 'ORDER', 'HAVING', 'UNION', 'MINUS', 'INTERSECT', 'FETCH', 'CONNECT', 'START')) break; if (isW(t, 'UNION', 'MINUS', 'INTERSECT') && wh < 0) { fr = -1; } } }
    if (fr < 0 || wh < 0) break; const bol = (a, z, ayr) => { const o = []; let s0 = a, dd = 0, bt = 0; for (let i = a; i < z; i++) { if (isP(T[i], '(')) dd++; else if (isP(T[i], ')')) dd--; else if (!dd && isW(T[i], 'BETWEEN')) bt++; else if (!dd && ayr(T[i])) { if (bt && isW(T[i], 'AND')) { bt--; continue; } o.push(T.slice(s0, i)); s0 = i + 1; } } o.push(T.slice(s0, z)); return o; };
    if (T.slice(fr, wh).some(t => isW(t, 'JOIN')) || bol(wh + 1, e, t => isW(t, 'OR')).length > 1) break; const kay = bol(fr + 1, wh, t => isP(t, ',')).map(x => { const S = x.filter(sigk), l = S[S.length - 1]; return { m: txt(x).trim(), ad: String(l.v).replace(/"/g, '').toUpperCase() }; });
    const dis = new Map(), kal = []; let bozuk = false; for (const x of bol(wh + 1, e, t => isW(t, 'AND'))) { const S = x.filter(sigk); let ad = null; const y = []; for (let i = 0; i < S.length; i++) { if (isP(S[i], '(') && isP(S[i + 1], '+') && isP(S[i + 2], ')')) { const a = isP(S[i - 2], '.') ? String(S[i - 3].v).replace(/"/g, '').toUpperCase() : null; if (!a || (ad && ad !== a)) bozuk = true; ad = a; i += 2; continue; } y.push(S[i]); } if (ad) { if (!dis.has(ad)) dis.set(ad, []); dis.get(ad).push(txt(x).replace(/\(\s*\+\s*\)/g, ' ').trim()); } else kal.push(txt(x).trim()); }
    if (bozuk || ![...dis.keys()].every(a => kay.some(k => k.ad === a))) break; const ic = kay.filter(k => !dis.has(k.ad)); if (!ic.length) break; let f = ic.map(k => k.m).join(' CROSS JOIN '); const var0 = new Set(ic.map(k => k.ad)), bek = [...dis.keys()];
    while (bek.length) { const i = bek.findIndex(a => { const u = (dis.get(a).join(' ').match(/([\w"]+)\s*\./g) || []).map(q => q.replace(/[\s."]/g, '').toUpperCase()); return u.every(q => q === a || var0.has(q)); }); if (i < 0) break; const a = bek.splice(i, 1)[0]; f += ` LEFT JOIN ${kay.find(k => k.ad === a).m} ON ${dis.get(a).join(' AND ')}`; var0.add(a); } if (bek.length) break;
    T = rt(txt(T.slice(0, fr + 1)) + ' ' + f + (kal.length ? ' WHERE ' + kal.join(' AND ') : '') + ' ' + txt(T.slice(e))); }
  return txt(T);
}
/* LATERAL alt sorgularını APPLY biçimine çevirir (PostgreSQL, MySQL, Oracle); alt sorgudaki LIMIT / FETCH FIRST → TOP */
function lateralLimitToTop(inner) {
  let m, n = null, body = inner;
  if ((m = body.match(/\s+LIMIT\s+(\d+)\s*$/i))) { n = m[1]; body = body.slice(0, m.index); }
  else if ((m = body.match(/\s+FETCH\s+(?:FIRST|NEXT)\s+(\d+)\s+ROWS?\s+ONLY\s*$/i))) { n = m[1]; body = body.slice(0, m.index); }
  if (n === null) return inner;
  return body.replace(/^(\s*SELECT)(\s+DISTINCT)?\b/i, (x, a, b) => a + (b || '') + ' TOP ' + n);
}
function revLateral(sql) {
  if (!/\b(LATERAL|APPLY)\b/i.test(sql)) return sql;
  let T = rt(sql);
  for (let g = 0; g < 6; g++) {
    const li = T.findIndex((t, i) => isW(t, 'LATERAL') && isW(T[pv(T, i)], 'JOIN'));
    if (li < 0) break;
    const ji = pv(T, li); const p1 = pv(T, ji); let outer = false, startI = ji;
    if (isW(T[p1], 'OUTER') && isW(T[pv(T, p1)], 'LEFT')) { outer = true; startI = pv(T, p1); }
    else if (isW(T[p1], 'LEFT')) { outer = true; startI = p1; }
    else if (isW(T[p1], 'CROSS', 'INNER')) startI = p1;
    const o = nx(T, li);
    if (!isP(T[o], '(')) throw new DErr('LATERAL bu tarayıcı motorunda yalnızca (alt sorgu) ile destekleniyor.', 'Örn: CROSS JOIN LATERAL (SELECT ... FROM orders o WHERE o.customer_id = c.customer_id ORDER BY ... LIMIT 3) AS s');
    const c = closeP(T, o);
    let k = nx(T, c), endI = c;
    if (isW(T[k], 'AS')) endI = nx(T, k);
    else if (T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], 'ON', 'WHERE', 'ORDER', 'GROUP', 'JOIN', 'CROSS', 'LEFT', 'INNER', 'LIMIT')) endI = k;
    let tail = endI + 1; const on = nx(T, endI);
    if (isW(T[on], 'ON')) {
      const a = nx(T, on);
      if (isW(T[a], 'TRUE')) tail = a + 1;
      else if (T[a] && T[a].v === '1' && isP(T[nx(T, a)], '=') && T[nx(T, nx(T, a))] && T[nx(T, nx(T, a))].v === '1') tail = nx(T, nx(T, a)) + 1;
      else throw new DErr('Bu taklit katmanında LATERAL birleşimi yalnızca ON TRUE ile destekleniyor.', 'İlişkili koşulu alt sorgunun WHERE kısmına yaz, birleşimi ON TRUE ile kapat.');
    }
    T = rt(txt(T.slice(0, startI)) + (outer ? 'OUTER APPLY (' : 'CROSS APPLY (') + txt(T.slice(o + 1, c)) + ')' + txt(T.slice(c + 1, endI + 1)) + txt(T.slice(tail)));
  }
  /* APPLY alt sorgularındaki LIMIT / FETCH FIRST */
  for (let i = 0; i < T.length; i++) {
    if (isW(T[i], 'APPLY') && isW(T[pv(T, i)], 'CROSS', 'OUTER')) {
      const o = nx(T, i); if (!isP(T[o], '(')) continue; const c = closeP(T, o);
      const inner = txt(T.slice(o + 1, c)), conv = lateralLimitToTop(inner);
      if (conv !== inner) { T = rt(txt(T.slice(0, o + 1)) + conv + txt(T.slice(c))); }
    }
  }
  return txt(T);
}
/* MySQL NULL güvenli eşitlik: a <=> b → a IS b */
function revNullSafeEq(sql) {
  if (!/<=>/.test(sql)) return sql;
  const T = rt(sql); const out = [];
  for (let i = 0; i < T.length; i++) {
    if (T[i].k === 'o' && T[i].v === '<=' && T[i + 1] && T[i + 1].k === 'o' && T[i + 1].v === '>') { out.push({ k: 'w', v: 'IS', u: 'IS' }); i++; continue; }
    if (T[i].k === 'o' && T[i].v === '<=>') { out.push({ k: 'w', v: 'IS', u: 'IS' }); continue; }
    out.push(T[i]);
  }
  return txt(out);
}
/* T-SQL: gerçek sistem görünümü yazımı, sis.js içindeki kurgu kopyalara yönlenir. Gerçek DMV çalışmaz. */
function revKatalog(s) {
  if (!/\bsys\s*\.|\bmsdb\s*\./i.test(s)) return s;
  s = s.replace(/\b(CROSS|OUTER)\s+APPLY\s+sys\s*\.\s*dm_exec_sql_text\s*\(\s*([\w.]+)\s*\)\s*(?:AS\s+)?(\w+)/gi, (m, k, h, a) => `${/outer/i.test(k) ? 'LEFT ' : ''}JOIN sys_dm_exec_sql_text ${a} ON ${a}.sql_handle = ${h}`);
  s = s.replace(/\bsys\s*\.\s*dm_db_index_physical_stats\s*\((?:[^()]|\([^()]*\))*\)/gi, 'sys_dm_db_index_physical_stats');
  s = s.replace(/\bsys\s*\.\s*(dm_\w+|query_store_\w+|database_principals|database_permissions|database_role_members|objects)\b/gi, (m, a) => 'sys_' + a.toLowerCase());
  if (/\b(object_id|index_id|fill_factor|is_primary_key|is_unique)\b/i.test(s)) s = s.replace(/\bsys\s*\.\s*indexes\b/gi, 'sys_indexes');
  s = s.replace(/\bmsdb\s*\.\s*(?:dbo\s*)?\.\s*(\w+)/gi, (m, a) => 'msdb_' + a.toLowerCase());
  return s;
}
function reverse(sql, d, db, ctx) {
  if (d === 'sqlite') return revIcIceJoin(sql);
  let s = sql; if (d === 'tsql' && /\bJOIN\b/i.test(s)) s = s.replace(/\b(INNER|LEFT|RIGHT|FULL)(\s+OUTER)?\s+(HASH|LOOP|MERGE|REMOTE)\s+JOIN\b/gi, '$1$2 JOIN');
  if (d === 'oracle') s = revOraDis(s); if (d === 'pg' || d === 'oracle' || d === 'mysql') s = s.replace(/,\s*LATERAL\b/gi, ' CROSS JOIN LATERAL'); s = revIcIceJoin(s); if ((d === 'tsql' || d === 'pg') && /\)\s*(AS\s+)?[\w"\[\]]+\s*\(/i.test(s)) s = revTakmaKolon(s);
  if (d === 'tsql') s = revKatalog(s);
  if (d !== 'sqlite') s = revAnyAll(s);
  if (d === 'mysql' && /%|\bDIV\b|\bMOD\b|\bCONCAT\s*\(/i.test(sql)) myOlcekKur(sql, db); if (d === 'pg' || d === 'tsql' || d === 'oracle') PG_DB = db || null;
  if (d === 'pg') s = revDistinctOn(s, db);
  if (d === 'oracle') s = revConnectBy(s);
  if (d === 'bq') { s = revBqNames(s); s = s.replace(/\bSAFE\s*\.\s*(PARSE_DATE|PARSE_DATETIME)\s*\(/gi, 'SAFE_$1('); s = revBqUnnest(s); s = revBqStarExcept(s, db); s = revBqQualify(s, db); }
  if (d === 'tsql' || d === 'oracle' || d === 'pg' || d === 'mysql' || d === 'bq') s = revGrouping(s, d);
  if (d === 'tsql' || d === 'oracle' || d === 'bq') s = revPivot(s, d, db);
  if (d === 'tsql') s = revForJsonXml(s, db);
  if (d === 'tsql') { s = revApply(s, d, db); s = revTop(s, d, db); }
  if (d === 'pg' || d === 'mysql' || d === 'oracle') { const s0 = s; s = revLateral(s); if (s !== s0 || /\bAPPLY\b/i.test(s)) s = revApply(s, d, db); }
  if (d === 'mysql') s = revNullSafeEq(s);
  return revSimple(s, d, ctx);
}

/* ------------------------------------------------------------------ Çalıştırma */
function splitSemis(sql) { const T = tokenize(sql); const parts = []; let cur = [], dd = 0, inTrig = false; for (let i = 0; i < T.length; i++) { const t = T[i]; if (isP(t, '(')) dd++; if (isP(t, ')')) dd--; if (isW(t, 'TRIGGER') && cur.some(x => isW(x, 'CREATE'))) inTrig = true; if (inTrig && isW(t, 'END')) { cur.push(t); const n = nx(T, i); if (isP(T[n], ';')) { i = n; cur.push(T[n]); } parts.push(cur); cur = []; inTrig = false; continue; } if (dd === 0 && !inTrig && isP(t, ';')) { parts.push(cur); cur = []; continue; } cur.push(t); } parts.push(cur); return parts.map(p => txt(p)).filter(p => tokenize(p).some(sigk)); }
let lastFnError = null;
/* UPDATE t ... (SELECT ... FROM t x ...): PostgreSQL ve Oracle alt sorguyu güncellemeden ÖNCEKİ veriye göre hesaplar; SQLite ise
   satır satır güncellenmiş tabloyu görür. Alt sorgulardaki t, ifadeden önce alınan anlık kopyaya yönlendirilir (gerçek Oracle ile doğrulandı). */
function updSnapshot(q) {
  const m = q.match(/^\s*UPDATE\s+(?:"([^"]+)"|(\w+))/i); if (!m) return null; const tn = (m[1] || m[2]).toUpperCase();
  const T = rt(q); const Dp = depthAt(T); let hit = false;
  const out = T.map((t, i) => { if (Dp[i] > 0 && (t.k === 'w' || t.k === 'q') && t.u.replace(/"/g, '') === tn && isW(T[pv(T, i)], 'FROM', 'JOIN')) { hit = true; return 'temp.__kx_snap'; } return tv(t); }).join('');
  return hit ? { pre: 'CREATE TEMP TABLE __kx_snap AS SELECT * FROM "' + (m[1] || m[2]) + '"', sql: out } : null;
}
/* Özyinelemeli CTE koruması: sql.js sayfanın ana iş parçacığında çalışır ve SQLite'ın kesme (progress) işlevi dışa açık
   değildir; durma koşulu unutulmuş bir özyineleme sekmeyi kalıcı olarak dondurur. Her özyinelemeli CTE'nin son (özyinelemeli)
   üyesine ozy_tur_() koşulu eklenir; OZY_SINIR satırı aşınca anlaşılır bir hata döner. Kullanıcıya gösterilen çeviri değişmez. */
const OZY_SINIR = 1000000, SATIR_SINIR = 2000000; let OZY_N = 0;
const ozyAd = t => String(t.v).replace(/^["\[`]|["\]`]$/g, '').toUpperCase();
function ozyUye(T, o, c, ad, ek) {
  let d = 0, sonUnion = -1;
  for (let i = o + 1; i < c; i++) { if (isP(T[i], '(')) d++; else if (isP(T[i], ')')) d--; else if (d === 0 && isW(T[i], 'UNION')) sonUnion = i; }
  if (sonUnion < 0) return;
  let s = nx(T, sonUnion); if (isW(T[s], 'ALL', 'DISTINCT')) s = nx(T, s);
  if (!isW(T[s], 'SELECT')) return;
  const ozne = ozyAd(ad);
  if (!T.slice(s, c).some(t => (t.k === 'w' || t.k === 'q') && ozyAd(t) === ozne)) return;
  d = 0; let where = -1, son = c;
  for (let i = s + 1; i < c; i++) {
    if (isP(T[i], '(')) d++; else if (isP(T[i], ')')) d--;
    else if (d === 0) { if (isW(T[i], 'WHERE') && where < 0) where = i; else if (isW(T[i], 'GROUP', 'ORDER', 'LIMIT', 'WINDOW')) { son = i; break; } }
  }
  if (where >= 0) { ek.push([where + 1, ' ozy_tur_() AND (']); ek.push([son, ') ']); }
  else ek.push([son, ' WHERE ozy_tur_() ']);
}
function ozyKoru(sql) {
  if (!/\bWITH\b/i.test(sql) || !/\bUNION\b/i.test(sql)) return sql;
  const T = tokenize(sql), ek = [];
  for (let i = 0; i < T.length; i++) {
    if (!isW(T[i], 'WITH')) continue;
    let j = nx(T, i); if (isW(T[j], 'RECURSIVE')) j = nx(T, j);
    for (let g = 0; g < 200; g++) {
      const ad = T[j]; if (!ad || !(ad.k === 'w' || ad.k === 'q')) break;
      let k = nx(T, j); if (isP(T[k], '(')) k = nx(T, closeP(T, k));
      if (!isW(T[k], 'AS')) break; k = nx(T, k);
      if (isW(T[k], 'NOT')) k = nx(T, k); if (isW(T[k], 'MATERIALIZED')) k = nx(T, k);
      if (!isP(T[k], '(')) break; const kap = closeP(T, k);
      ozyUye(T, k, kap, ad, ek);
      j = nx(T, kap); if (!isP(T[j], ',')) break; j = nx(T, j);
    }
  }
  if (!ek.length) return sql;
  const parca = T.map(tv); ek.sort((a, b) => b[0] - a[0]).forEach(([at, s]) => parca.splice(at, 0, s));
  return parca.join('');
}
function execOne(db, sql) {
  lastFnError = null; OZY_N = 0; const asil = sql; sql = ozyKoru(hizla(sifirKoru(sql)));
  /* JS fonksiyonları indeks ifadesinde kullanılamaz; UPPER/LOWER indeksleri düz sütun indeksi olarak kurulur (sonucu etkilemez) */
  if (/^\s*CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(sql)) sql = sql.replace(/\b(UPPER|LOWER|ora_upper_|ora_lower_)\s*\(\s*([\w."]+)\s*\)/gi, '$2');
  let st;
  try { st = db.prepare(sql); } catch (e) { if (lastFnError) throw new DErr(lastFnError, iletiIpucu(lastFnError)); throw e; }
  try {
    let cols = st.getColumnNames(); const rows = [];
    /* adsız sütunun başlığı sorgu metninden gelir: korumanın eklediği metin başlığa çıkmasın */
    if (sql !== asil && cols.some(x => /sifir_\(|sifirnot_\(|unixepoch\(|printf\(|COALESCE\(date\(/.test(x))) { try { const s2 = db.prepare(asil), c2 = s2.getColumnNames(); s2.free(); if (c2.length === cols.length) cols = c2; } catch (e) { /* yok */ } }
    while (st.step()) { rows.push(st.get()); if (rows.length > SATIR_SINIR) throw new DErr('Sonuç 2.000.000 satırı aştı; sorgu durduruldu.', 'Birleştirme koşulunu (JOIN ... ON) ve filtreleri kontrol et; çapraz birleştirme satırları çarpar.'); }
    return cols.length ? { columns: cols, values: rows } : null;
  } catch (e) { if (lastFnError) throw new DErr(lastFnError, iletiIpucu(lastFnError)); throw e; }
  finally { st.free(); }
}
function iletiIpucu(m) {
  if (/division by zero|ORA-01476|Msg 8134/.test(m)) return SIFIR_IPUCU;
  if (/ORA-018(4[0-9]|5[0-9]|61|30)|invalid value ".*" for the format/.test(m)) return 'Metin ile biçim uyuşmuyor. Biçimdeki her parça metinde aynı sırada olmalı: \'05.03.2024 08:30\' için \'DD.MM.YYYY HH24:MI\'. Gün, ay ve saat takvimde var olan değerler olmalı.';
  if (/ORA-01722/.test(m)) return 'Metin sayıya çevrilemedi. Metin birleştirmek istiyorsan || kullan; sayıya çevireceksen değerde yalnız rakam ve ondalık nokta olmalı.'; if (/date\/time field value out of range/.test(m)) return 'Takvimde olmayan bir tarih (ör. 30 Şubat, 13. ay).';
  if (/invalid input syntax for type (integer|bigint|smallint|numeric|real|double)|out of range for type/.test(m)) return 'PostgreSQL sayı olmayan metni sayıya çevirmez ve sorguyu durdurur. Boş metin için NULLIF(x, \'\')::int, ondalıklı metin için önce ::numeric kullan; bozuk satırları WHERE ya da CASE ile ayır (ör. x ~ \'^[0-9]+$\').'; return undefined;
}
function fnErr(msg) { lastFnError = msg; throw new Error(msg); }
function friendly(e, d) {
  const m = String(e && e.message || e); const V = VENDOR[d] || VENDOR.sqlite;
  let mm;
  if (e instanceof DErr) return { message: m, hint: e.hint };
  if ((mm = m.match(/no such table: (?:\w+\.)?((?:sys|msdb)_\S+)/))) return { message: `Msg 208, Level 16: Invalid object name '${mm[1].replace(/^sys_/, 'sys.').replace(/^msdb_/, 'msdb.dbo.')}'.`, hint: 'Motor gerçek sistem görünümü çalıştırmaz; yalnız Veri Seti sayfasındaki Sistem kataloğu kopyaları vardır.' };
  if ((mm = m.match(/no such table: (?:\w+\.)?(\S+)/))) return { message: V.table(mm[1].replace(/^tmp_/, '#')), hint: 'Tablo adını kontrol et; tablolar Veri Seti sayfasında listeleniyor.' };
  if ((mm = m.match(/no such column: (\S+)/))) return { message: V.col(mm[1]), hint: 'Sütun adını ve hangi tabloya ait olduğunu kontrol et.' };
  if ((mm = m.match(/no such function: (\S+)/))) return { message: V.fn(mm[1].replace(/_$/, '')), hint: 'Bu fonksiyon seçili SQL türünde yok ya da adı farklı.' };
  if ((mm = m.match(/near "([^"]*)": syntax error/))) return { message: V.syntax(mm[1]), hint: 'Virgül, parantez ve anahtar kelime sırasını kontrol et.' };
  if (/incomplete input/.test(m)) return { message: d === 'tsql' ? "Msg 102, Level 15: Incorrect syntax near the end of input." : d === 'oracle' ? 'ORA-00921: unexpected end of SQL command' : d === 'pg' ? 'ERROR: syntax error at end of input' : d === 'mysql' ? "ERROR 1064 (42000): ... near '' at end of input" : m, hint: 'Sorgu yarım kalmış: kapanmayan parantez veya tırnak olabilir.' };
  if ((mm = m.match(/ambiguous column name: (\S+)/))) return { message: d === 'tsql' ? `Msg 209, Level 16: Ambiguous column name '${mm[1]}'.` : d === 'pg' ? `ERROR: column reference "${mm[1]}" is ambiguous` : d === 'oracle' ? 'ORA-00918: column ambiguously defined' : d === 'mysql' ? `ERROR 1052 (23000): Column '${mm[1]}' in field list is ambiguous` : m, hint: 'Sütun birden fazla tabloda var; başına tablo takma adını ekle (ör. o.' + mm[1] + ').' };
  if (/misuse of aggregate/.test(m)) return { message: d === 'tsql' ? 'Msg 147, Level 15: An aggregate may not appear in the WHERE clause unless it is in a subquery contained in a HAVING clause.' : d === 'pg' ? 'ERROR: aggregate functions are not allowed in WHERE' : d === 'oracle' ? 'ORA-00934: group function is not allowed here' : d === 'mysql' ? 'ERROR 1111 (HY000): Invalid use of group function' : m, hint: 'Toplama sonucuna göre filtrelemek için HAVING kullan.' };
  if ((mm = m.match(/UNIQUE constraint failed: (\S+)/))) return { message: d === 'tsql' ? `Msg 2627, Level 14: Violation of PRIMARY KEY/UNIQUE constraint. Cannot insert duplicate key (${mm[1]}).` : d === 'pg' ? `ERROR: duplicate key value violates unique constraint (${mm[1]})` : d === 'oracle' ? 'ORA-00001: unique constraint violated' : d === 'mysql' ? `ERROR 1062 (23000): Duplicate entry for key '${mm[1]}'` : m, hint: 'Bu anahtar değeri zaten var.' };
  if ((mm = m.match(/NOT NULL constraint failed: (\S+)/))) return { message: d === 'tsql' ? `Msg 515, Level 16: Cannot insert the value NULL into column '${mm[1]}'.` : d === 'pg' ? `ERROR: null value in column violates not-null constraint (${mm[1]})` : d === 'oracle' ? `ORA-01400: cannot insert NULL into (${mm[1].toUpperCase()})` : d === 'mysql' ? `ERROR 1048 (23000): Column '${mm[1]}' cannot be null` : m, hint: 'Bu sütun boş bırakılamaz.' };
  if (/CHECK constraint failed/.test(m)) return { message: d === 'tsql' ? 'Msg 547, Level 16: The INSERT statement conflicted with the CHECK constraint.' : d === 'pg' ? 'ERROR: new row violates check constraint' : d === 'oracle' ? 'ORA-02290: check constraint violated' : d === 'mysql' ? 'ERROR 3819 (HY000): Check constraint is violated.' : m, hint: 'Değer CHECK kuralına uymuyor.' };
  if (/FOREIGN KEY constraint failed/.test(m)) return { message: d === 'tsql' ? 'Msg 547, Level 16: The statement conflicted with the FOREIGN KEY constraint.' : m, hint: 'Bağlı kayıt var ya da referans verilen kayıt yok.' };
  if ((mm = m.match(/CHECK_OPTION_(\w+)/))) return { message: d === 'tsql' ? `Msg 550, Level 16: The attempted insert or update failed because the target view '${mm[1]}' either specifies WITH CHECK OPTION or spans a view that specifies WITH CHECK OPTION and one or more rows resulting from the operation did not qualify under the CHECK OPTION constraint.` : d === 'pg' ? `ERROR: new row violates check option for view "${mm[1]}"` : d === 'oracle' ? 'ORA-01402: view WITH CHECK OPTION where-clause violation' : `ERROR 1369 (HY000): CHECK OPTION failed '${mm[1]}'`, hint: 'WITH CHECK OPTION, view üzerinden yazılan satırın view\'de görünmeye devam etmesini ister.' };
  if ((mm = m.match(/cannot modify (\S+) because it is a view/))) return { message: `Bu motor '${mm[1]}' view'ine yazmayı desteklemiyor: yalnız tek tablolu, hesaplama ve gruplama içermeyen view doğrudan yazılabilir.`, hint: 'Gerçek sunucu birleştirmeli view\'de tek tablonun sütununa dokunan UPDATE\'e izin verir. Burada INSTEAD OF tetikleyici yaz ya da taban tabloya yaz.' };
  if ((mm = m.match(/table (\S+) has \d+ columns but \d+ values were supplied/))) return { message: d === 'tsql' ? 'Msg 213, Level 16: Column name or number of supplied values does not match table definition.' : m, hint: 'Tablonun sütun sayısı ile verilen değer sayısı tutmuyor.' };
  if ((mm = m.match(/table (\S+) already exists/))) return { message: d === 'tsql' ? `Msg 2714, Level 16: There is already an object named '${mm[1].replace(/^tmp_/, '#')}' in the database.` : d === 'pg' ? `ERROR: relation "${mm[1]}" already exists` : d === 'oracle' ? 'ORA-00955: name is already used by an existing object' : d === 'mysql' ? `ERROR 1050 (42S01): Table '${mm[1]}' already exists` : m, hint: '' };
  if (/do not have the same number of result columns/.test(m)) return { message: d === 'tsql' ? 'Msg 205, Level 16: All queries combined using a UNION, INTERSECT or EXCEPT operator must have an equal number of expressions in their target lists.' : d === 'oracle' ? 'ORA-01789: query block has incorrect number of result columns' : m, hint: 'Küme işleminin iki tarafı aynı sayıda sütun döndürmeli.' };
  if (/cannot (commit|rollback) - no transaction is active/.test(m)) return { message: d === 'tsql' ? 'Msg 3902, Level 16: The COMMIT/ROLLBACK TRANSACTION request has no corresponding BEGIN TRANSACTION.' : m, hint: 'Önce BEGIN TRANSACTION ile işlem başlat.' };
  if (/TSQL_CONV_245/.test(m)) return { message: 'Msg 245, Level 16, State 1: Conversion failed when converting the nvarchar value to data type int.', hint: 'SQL Server\'da + ile metin ve sayı birleştirilemez; sayıyı CAST(x AS NVARCHAR(20)) ile metne çevir ya da CONCAT() kullan.' };
  if (/MYSQL_UNSIGNED_OUT_OF_RANGE/.test(m)) return { message: 'ERROR 1690 (22003): BIGINT UNSIGNED value is out of range', hint: 'MySQL\'de ROW_NUMBER, RANK, DENSE_RANK ve NTILE işaretsiz (UNSIGNED) döner; sonuç eksiye düşen çıkarmada CAST(ROW_NUMBER() OVER (...) AS SIGNED) yaz.' };
  if (/wrong number of arguments to function (\S+)/.test(m)) { const f = m.match(/function (\S+?)_?\(/); return { message: d === 'tsql' ? `Msg 174, Level 15: The ${f ? f[1] : ''} function requires a different number of arguments.` : m, hint: 'Fonksiyona verilen argüman sayısını kontrol et.' }; }
  return { message: m, hint: '' };
}
/* Dış SELECT listesinin öğeleri (yazıldığı gibi); MySQL takma adsız sütun başlığı ifadenin kendisidir */
function selectItems(sql) {
  const T = rt(sql); let d = 0, sel = -1; const items = []; let cur = [];
  for (let k = 0; k < T.length; k++) { const t = T[k]; if (isP(t, '(')) d++; else if (isP(t, ')')) d--; if (!d && isW(t, 'SELECT')) sel = k; }
  if (sel < 0) return null; d = 0; let k = nx(T, sel); if (isW(T[k], 'DISTINCT', 'ALL')) k = nx(T, k);
  for (; k < T.length; k++) { const t = T[k]; if (isP(t, '(')) d++; else if (isP(t, ')')) { if (!d) break; d--; } if (!d && (isP(t, ',') || isW(t, 'FROM', 'UNION', 'EXCEPT', 'INTERSECT', 'ORDER', 'LIMIT', 'WHERE', 'GROUP', 'HAVING', 'WINDOW', 'INTO') || isP(t, ';'))) { items.push(txt(cur).trim()); cur = []; if (!isP(t, ',')) break; continue; } cur.push(t); }
  if (cur.length) items.push(txt(cur).trim());
  return items;
}
function headerize(sets, d) {
  if (d === 'sqlite') return sets;
  for (const s of sets) {
    let bqAnon = 0;
    if (d === 'mysql' && s._src && s.columns.some(c => /\b\w+_\(/.test(c))) { const it = selectItems(s._src); if (it && it.length === s.columns.length) s.columns = s.columns.map((c, i) => /\b\w+_\(/.test(c) && !/\*$/.test(it[i]) ? it[i] : c); }
    s.columns = s.columns.map(c => {
      { const m = String(c).match(/^seq_(next|curr)_\('([^']*)'\)$/i); if (m) return d === 'oracle' ? (m[2] + '.' + (m[1].toLowerCase() === 'next' ? 'NEXTVAL' : 'CURRVAL')).toUpperCase() : d === 'pg' ? (m[1].toLowerCase() === 'next' ? 'nextval' : 'currval') : d === 'tsql' ? '(No column name)' : c; }
      const simple = /^[A-Za-z_À-ɏİı][\wÀ-ɏİı]*$/.test(c) || /^".*"$/.test(c) || /^(JSON|XML)_F52E2B61/.test(c);
      if (d === 'oracle') return simple ? c.toUpperCase() : c.toUpperCase().replace(/\s+/g, '');
      if (d === 'bq') return simple ? c : 'f' + (bqAnon++) + '_';
      if (simple) return d === 'pg' ? c.toLowerCase() : c;
      if (d === 'tsql') return '(No column name)';
      if (d === 'pg') { const m = c.match(/^\s*(\w+)\s*\(/); return m ? m[1].toLowerCase().replace(/_$/, '').replace(/^(len|left|right|charindex|datepart|datediff|dateadd|format|to_char|date_format|extract)$/, x => x) : '?column?'; }
      return c;
    });
  }
  return sets;
}


/* MERGE → UPDATE/DELETE/INSERT dizisi (T-SQL ve Oracle) */
/* T-SQL: UPDATE ... FROM JOIN ve DELETE ... JOIN, TOP. rowid üstünden tek tablolu SQLite ifadesine çevrilir. */
const FROM_DUR = ['ON', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'OUTER', 'WHERE', 'GROUP', 'ORDER', 'OPTION', 'WITH', 'APPLY'];
function fromKaynaklari(T, a, b, D, d0) { // a..b: FROM sonrası tokenlar
  const out = []; let bek = true;
  for (let i = a; i < b; i++) { const t = T[i]; if (!sigk(t) || D[i] !== d0) continue;
    if (isW(t, 'JOIN') || isP(t, ',')) { bek = true; continue; }
    if (!bek) continue; bek = false;
    if (isP(t, '(')) { let z = closeP(T, i); let k = nx(T, z); if (isW(T[k], 'AS')) k = nx(T, k); if (T[k] && !isW(T[k], ...FROM_DUR)) out.push({ ad: null, alias: T[k].v }); i = z; continue; }
    let e = i; while (isP(T[nx(T, e)], '.')) e = nx(T, nx(T, e));
    let k = nx(T, e); if (isW(T[k], 'AS')) k = nx(T, k);
    const al = T[k] && (T[k].k === 'w' || T[k].k === 'q') && !isW(T[k], ...FROM_DUR) ? T[k].v : null;
    out.push({ ad: T[e].v, tam: txt(T.slice(i, e + 1)), alias: al || T[e].v }); i = e; }
  return out;
}
function adEsit(x, y) { return String(x).replace(/^\[|\]$/g, '').toLowerCase() === String(y).replace(/^\[|\]$/g, '').toLowerCase(); }
function basIfade(T, D, ...kw) { for (let i = 0; i < T.length; i++) if (D[i] === 0 && T[i].k === 'w' && kw.includes(T[i].u)) return i; return -1; }
function topParcala(T, i) { // i: TOP; döner {metin, son}
  const o = nx(T, i); if (isP(T[o], '(')) { const c = closeP(T, o); return { metin: txt(T.slice(i, c + 1)), son: c }; } return { metin: txt(T.slice(i, o + 1)), son: o };
}
function dmlOutputAyir(T, D, a, b) { for (let i = a; i < b; i++) if (D[i] === 0 && isW(T[i], 'OUTPUT')) { let e = b; for (let j = i + 1; j < b; j++) if (D[j] === 0 && isW(T[j], 'FROM', 'WHERE')) { e = j; break; } return { i, e, liste: txt(T.slice(nx(T, i), e)).trim() }; } return null; }
function revDmlJoin(text, tetik) {
  const T = rt(text.replace(/;\s*$/, '')); const D = depthAt(T); const hi = basIfade(T, D, 'UPDATE', 'DELETE'); if (hi < 0) return null;
  const once = T.slice(0, hi).filter(sigk); if (once.length && !isW(once[0], 'WITH')) return null;
  const on = txt(T.slice(0, hi));
  { const n1 = nx(T, hi); if (isW(T[n1], 'TOP') && !isP(T[nx(T, n1)], '(')) throw new DErr(`Msg 102, Level 15: Incorrect syntax near '${T[nx(T, n1)] ? T[nx(T, n1)].v : 'TOP'}'.`, 'UPDATE ve DELETE içinde TOP parantez ister: TOP (n).'); if (T.some((t, z) => z > hi && D[z] === 0 && isW(t, 'ORDER'))) throw new DErr("Msg 156, Level 15: Incorrect syntax near the keyword 'ORDER'.", 'UPDATE ve DELETE doğrudan ORDER BY almaz. Sıra gerekiyorsa CTE ya da alt sorguda TOP ve ORDER BY yaz.'); }
  if (isW(T[hi], 'DELETE')) {
    let i = nx(T, hi), top = ''; if (isW(T[i], 'TOP')) { const tp = topParcala(T, i); top = tp.metin + ' '; i = nx(T, tp.son); }
    let ilkFrom = false; if (isW(T[i], 'FROM')) { ilkFrom = true; i = nx(T, i); }
    let e = i; while (isP(T[nx(T, e)], '.')) e = nx(T, nx(T, e));
    const hedef = T[e].v; let k = nx(T, e); let al0 = null; if (T[k] && isW(T[k], 'AS')) { k = nx(T, k); al0 = T[k].v; k = nx(T, k); }
    const f2 = isW(T[k], 'FROM') ? k : -1; const wi = T.findIndex((t, z) => z > e && D[z] === 0 && isW(t, 'WHERE'));
    const oi2 = T.findIndex((t, z) => z > e && D[z] === 0 && isW(t, 'OUTPUT'));
    if (f2 < 0 && !top && oi2 < 0) return null;
    if (f2 < 0 && !top && oi2 >= 0 && !/\bdeleted\./i.test(txt(T.slice(oi2)))) return null;
    let cikti0 = null, son = T.length; if (oi2 >= 0) { let e2 = wi > oi2 ? wi : son; for (let j = oi2 + 1; j < son; j++) if (D[j] === 0 && isW(T[j], 'FROM', 'WHERE')) { e2 = j; break; } cikti0 = txt(T.slice(nx(T, oi2), e2)).trim(); if (f2 >= 0 && f2 > oi2) throw new DErr('Bu motor OUTPUT ile birlikte ikinci FROM desteklemiyor.', 'Gerçek SQL Server\'da geçerli olabilir; burada önce silinecekleri seç.'); }
    const wT = wi >= 0 ? ' ' + txt(T.slice(wi, son)) : '';
    if (f2 < 0) return { tur: 'delete', hedef, cikti: cikti0, sql: `${on}DELETE FROM ${hedef} WHERE rowid IN (SELECT ${top}rowid FROM ${hedef}${wT})` };
    void ilkFrom; const fs = nx(T, f2); const fe = wi >= 0 ? wi : son; const K = fromKaynaklari(T, fs, fe, D, 0);
    const es = K.find(x => adEsit(x.alias, hedef)) || K.find(x => x.ad && adEsit(x.ad, hedef));
    if (!es || !es.ad) throw new DErr(`Msg 208, Level 16: Invalid object name '${hedef}'.`, 'DELETE sonrasındaki ad, FROM içindeki tablo ya da takma ad olmalı.');
    return { tur: 'delete', hedef: es.tam, cikti: cikti0, sql: `${on}DELETE FROM ${es.tam} WHERE rowid IN (SELECT ${top}${es.alias}.rowid FROM ${txt(T.slice(fs, fe))}${wT})` };
  }
  let i = nx(T, hi), top = ''; if (isW(T[i], 'TOP')) { const tp = topParcala(T, i); top = tp.metin + ' '; i = nx(T, tp.son); }
  let e = i; while (isP(T[nx(T, e)], '.')) e = nx(T, nx(T, e)); const hedef = T[e].v; const hedefTam = txt(T.slice(i, e + 1));
  const si = T.findIndex((t, z) => z > e && D[z] === 0 && isW(t, 'SET')); if (si < 0) return null;
  const ot = dmlOutputAyir(T, D, si, T.length);
  const aramaBas = ot ? ot.e : si;
  const fi = T.findIndex((t, z) => z >= aramaBas && D[z] === 0 && isW(t, 'FROM')); const wi = T.findIndex((t, z) => z >= aramaBas && D[z] === 0 && isW(t, 'WHERE'));
  const delOut = ot && /\bdeleted\./i.test(ot.liste);
  if (fi < 0 && !top && !delOut) return null;
  const son = T.length; const setS = nx(T, si); const setE = ot ? ot.i : fi >= 0 ? fi : wi >= 0 ? wi : son;
  const atama = splitTop(T.slice(setS, setE), ',').map(a0 => { const A = trimT(a0); const eq = A.findIndex(t => isP(t, '=')); if (eq < 0) throw new DErr("Msg 102, Level 15: Incorrect syntax near 'SET'."); const sol = A.slice(0, eq).filter(sigk); const son0 = sol[sol.length - 1]; const bilesik = son0.k !== 'w' && son0.k !== 'q' && /^[+\-*/]$/.test(son0.v); const kol = (bilesik ? sol[sol.length - 2] : son0).v; let ex = txt(trimT(A.slice(eq + 1))); if (bilesik) { const oncu = sol.slice(0, -1).map(t => t.v).join(''); ex = `${oncu} ${son0.v} (${ex})`; } return { kol, ex }; });
  const fT = fi >= 0 ? txt(T.slice(nx(T, fi), wi >= 0 ? wi : son)) : ''; const wT = wi >= 0 ? ' ' + txt(T.slice(wi, son)) : '';
  let gercek = hedefTam, alias = hedef, kaynak = fT;
  if (fi >= 0) { const K = fromKaynaklari(T, nx(T, fi), wi >= 0 ? wi : son, D, 0); const es = K.find(x => adEsit(x.alias, hedef)) || K.find(x => x.ad && adEsit(x.ad, hedef)); if (es && es.ad) { gercek = es.tam; alias = es.alias; } else kaynak = `${hedefTam} , ${fT}`; }
  else kaynak = hedefTam;
  if (fi >= 0 && !top && !ot && !tetik && !T.slice(nx(T, fi), wi >= 0 ? wi : son).some((t, z) => D[nx(T, fi) + z] === 0 && (isW(t, 'JOIN') || isP(t, ','))) && !/^\s*\(/.test(fT)) return { tur: 'update', sql: `${on}UPDATE ${gercek} AS ${alias} SET ${atama.map(a => `${a.kol} = ${a.ex}`).join(', ')}${wT}` };
  const sec = atama.map((a, z) => `${a.ex} AS __v${z}`).join(', ');
  if (tetik) { const ic = `(SELECT ${top}${alias}.rowid AS __r, ${sec} FROM ${kaynak}${wT})`; const gt = gercek.replace(/^.*\./, ''); return { tur: 'update', sql: `${on}UPDATE ${gt} SET ${atama.map((a, z) => `${a.kol} = (SELECT __x.__v${z} FROM ${ic} AS __x WHERE __x.__r = ${gt}.rowid)`).join(', ')} WHERE rowid IN (SELECT __x.__r FROM ${ic} AS __x)` }; }
  return { tur: 'update', hedef: gercek, cikti: ot ? ot.liste : null, sql: `${on}UPDATE ${gercek} AS __u SET ${atama.map((a, z) => `${a.kol} = __x.__v${z}`).join(', ')} FROM (SELECT ${top}${alias}.rowid AS __r, ${sec} FROM ${kaynak}${wT}) AS __x WHERE __u.rowid = __x.__r` };
}
/* Tek tablolu view: tsql, pg, mysql, oracle'da gerçek motordaki gibi yazılabilir. SQLite INSTEAD OF tetikleyicisiyle taklit edilir. */
function viewAyikla(sql) { const m = String(sql).match(/\s+WITH\s+(?:LOCAL\s+|CASCADED\s+)?CHECK\s+OPTION\s*;?\s*$/i); return m && /^\s*CREATE\s+(OR\s+(?:ALTER|REPLACE)\s+)?VIEW\b/i.test(sql) ? { sql: sql.slice(0, m.index), check: true } : { sql, check: false }; }
function viewTetik(db, q, check) {
  const T = rt(q.replace(/;\s*$/, '')); const D = depthAt(T); const vi = T.findIndex(t => isW(t, 'VIEW')); if (vi < 0) return; let n = nx(T, vi); let e = n; while (isP(T[nx(T, e)], '.')) e = nx(T, nx(T, e)); const vad = T[e].v.replace(/^["\[]|["\]]$/g, '');
  const ai = T.findIndex((t, z) => z > e && D[z] === 0 && isW(t, 'AS')); if (ai < 0 || T.slice(e + 1, ai).some(sigk)) return; const si = nx(T, ai); if (!isW(T[si], 'SELECT')) return;
  if (T.some((t, z) => z > si && D[z] === 0 && isW(t, 'JOIN', 'UNION', 'EXCEPT', 'INTERSECT', 'GROUP', 'HAVING', 'DISTINCT', 'LIMIT', 'ORDER')) || isW(T[nx(T, si)], 'DISTINCT')) return;
  const fi = T.findIndex((t, z) => z > si && D[z] === 0 && isW(t, 'FROM')); if (fi < 0) return; const wi = T.findIndex((t, z) => z > fi && D[z] === 0 && isW(t, 'WHERE')); const fe = wi >= 0 ? wi : T.length;
  const ft = T.slice(fi + 1, fe).filter(sigk); if (!ft.length || ft.some(t => isP(t, ',') || isP(t, '('))) return; const tb = ft[0].v.replace(/^["\[]|["\]]$/g, ''); const al = ft.length > 1 ? ft[ft.length - 1].v : tb;
  if (!db.exec(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='${tb.replace(/'/g, "''")}'`).length) return;
  const kols = db.exec(`SELECT name FROM pragma_table_info('${tb.replace(/'/g, "''")}')`)[0].values.map(r => r[0]);
  const eslem = []; for (const p of splitTop(T.slice(si + 1, fi), ',')) { const P = p.filter(sigk); if (P.length === 1 && isP(P[0], '*') || (P.length === 1 && P[0].v === '*')) { kols.forEach(c => eslem.push([c, c])); continue; } let A = P; if (isP(A[1], '.')) A = A.slice(2); if (!A.length) return; const b = A[0].v.replace(/^["\[]|["\]]$/g, ''); if (!kols.some(c => adEsit(c, b))) return; if (A.length === 1) { eslem.push([b, b]); continue; } if (A.length === 3 && isW(A[1], 'AS')) { eslem.push([b, A[2].v.replace(/^["\[]|["\]]$/g, '')]); continue; } if (A.length === 2 && A[1].k === 'w') { eslem.push([b, A[1].v]); continue; } return; }
  let wn = '', w0 = ''; if (wi >= 0) { const W = T.slice(nx(T, wi)); if (W.some(t => isW(t, 'SELECT'))) return; w0 = txt(W);
    for (let z = 0; z < W.length; z++) { const t = W[z]; if ((t.k === 'w' || t.k === 'q') && isP(W[z + 1], '.') && adEsit(t.v, al)) { z++; continue; } if ((t.k === 'w' || t.k === 'q') && kols.some(c => adEsit(c, t.v))) { const es = eslem.find(x => adEsit(x[0], t.v)); wn += es ? `NEW."${es[1]}"` : 'NULL'; continue; } wn += tv(t); } }
  const wsArg = w0 ? `(${w0.replace(new RegExp('\\b' + al + '\\s*\\.', 'gi'), '')}) AND ` : '';
  const eslesen = o => `rowid IN (SELECT rowid FROM ${tb} WHERE ${wsArg}${eslem.map(x => `"${x[0]}" IS ${o}."${x[1]}"`).join(' AND ')})`;
  const koruma = check && wn ? `SELECT RAISE(ABORT, 'CHECK_OPTION_${vad}') WHERE (${wn}) IS NOT TRUE; ` : '';
  const ad = ev => `"__v_${vad}_${ev}"`;
  db.exec(`CREATE TRIGGER ${ad('insert')} INSTEAD OF INSERT ON "${vad}" FOR EACH ROW BEGIN ${koruma}INSERT INTO ${tb} (${eslem.map(x => `"${x[0]}"`).join(', ')}) VALUES (${eslem.map(x => `NEW."${x[1]}"`).join(', ')}); END`);
  db.exec(`CREATE TRIGGER ${ad('update')} INSTEAD OF UPDATE ON "${vad}" FOR EACH ROW BEGIN ${koruma}UPDATE ${tb} SET ${eslem.map(x => `"${x[0]}" = NEW."${x[1]}"`).join(', ')} WHERE ${eslesen('OLD')}; END`);
  db.exec(`CREATE TRIGGER ${ad('delete')} INSTEAD OF DELETE ON "${vad}" FOR EACH ROW BEGIN DELETE FROM ${tb} WHERE ${eslesen('OLD')}; END`);
}
function viewMi(db, q) { const m = String(q).match(/^\s*(?:WITH[\s\S]*?\)\s*)?(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:"?\w+"?\s*\.\s*)?"?(\w+)"?/i); if (!m) return false; try { return !!db.exec(`SELECT 1 FROM sqlite_master WHERE type='view' AND name='${m[1]}'`).length; } catch (e) { return false; } }
function toplamDegisen(db) { try { return db.exec('SELECT total_changes()')[0].values[0][0]; } catch (e) { return 0; } }
/* Motorda karşılığı olmayan komutlar: hatasız kabul edilir, davranış üretmez. Arayüz bunu açıkça yazar. */
const ETKISIZ = [
  [/\bSET\s+TRANSACTION\s+ISOLATION\s+LEVEL\b|\bSET\s+TRANSACTION\s+(READ|SERIALIZABLE)\b/i, 'İzolasyon düzeyi bu motorda etkisizdir: tarayıcıda tek bağlantı var, başka oturum yok. Kirli okuma, kilit ya da bekleme burada görülmez; komut yalnız yazım için kabul edilir.'],
  [/\bWITH\s*\(\s*(NOLOCK|READUNCOMMITTED|READCOMMITTED|REPEATABLEREAD|SERIALIZABLE|UPDLOCK|HOLDLOCK|ROWLOCK|PAGLOCK|TABLOCKX?|XLOCK|READPAST)\b/i, 'Tablo kilit ipucu bu motorda etkisizdir: tek bağlantı olduğu için kilit alınmaz, beklenmez. Sonuç gerçek sunucudaki eşzamanlı davranışı göstermez.'],
  [/\bSET\s+LOCK_TIMEOUT\b|\bSET\s+DEADLOCK_PRIORITY\b/i, 'LOCK_TIMEOUT ve DEADLOCK_PRIORITY bu motorda etkisizdir: tek bağlantıda kilit beklemesi ya da deadlock oluşmaz.'],
  [/\bFILLFACTOR\b|\bCOLUMNSTORE\b|\bCREATE\s+PARTITION\s+(FUNCTION|SCHEME)\b/i, 'Depolama seçenekleri (FILLFACTOR, COLUMNSTORE, bölümleme) bu motorda yazım olarak kabul edilir, fiziksel etkisi yoktur.']
];
/* Gerçek sunucuda geçerli ama motorda karşılığı olmayan komutlar: "Incorrect syntax" yerine dürüst ileti. */
const DESTEKSIZ = /(?:^|[;\n]|\bBEGIN\b|\bELSE\b|\bGO\b)\s*(GRANT|DENY|REVOKE|KILL|DBCC|RECONFIGURE|BACKUP\s+(?:DATABASE|LOG)|RESTORE\s+(?:DATABASE|LOG|VERIFYONLY|HEADERONLY|FILELISTONLY)|UPDATE\s+STATISTICS|ALTER\s+(?:INDEX|DATABASE|ROLE|LOGIN|USER|SERVER|AUTHORIZATION)|(?:CREATE|DROP)\s+(?:LOGIN|USER|ROLE|TYPE|DATABASE|SERVER\s+\w+)|ALTER\s+TABLE\s+[\w.\[\]#]+\s+(?:ADD\s+CONSTRAINT|DROP\s+CONSTRAINT|WITH\s+(?:NO)?CHECK|(?:NO)?CHECK\s+CONSTRAINT)|EXEC(?:UTE)?\s+(?:sys\s*\.\s*)?(?:sp_configure|sp_query_store_force_plan|sp_query_store_unforce_plan|sp_who2?|sp_recompile|sp_addrolemember))\b/i;
function desteksizKomut(sql, d) { if (d !== 'tsql') return null; const temiz = tokenize(sql).filter(t => t.k !== 's' && (sigk(t) || t.k === 'ws')).map(t => t.v).join(''); const m = temiz.match(DESTEKSIZ); if (!m) return null; const ad = m[1].replace(/\s+/g, ' ').toUpperCase(); return new DErr(`Bu motor desteklemiyor: ${ad}. Komut gerçek SQL Server'da geçerli olabilir, bu tarayıcı motoru çalıştırmaz; yazımın yanlış olduğu anlamına gelmez.`, 'Motorda tek bağlantı ve tek kullanıcı var; sunucu yönetimi, yetki, yedek ve fiziksel depolama komutları yok.'); }
function etkisizUyari(sql) { const temiz = tokenize(sql).filter(t => t.k !== 's' && (sigk(t) || t.k === 'ws')).map(t => t.v).join(''); const o = []; for (const [re, m] of ETKISIZ) if (re.test(temiz)) o.push(m); { const pm = sql.match(/\bdm_db_index_physical_stats\s*\(((?:[^()]|\([^()]*\))*)\)/i); if (pm) { const ar = splitTop(rt(pm[1]), ',').map(x => txt(x).trim().toUpperCase()); if (ar.slice(1, 4).some(x => x && x !== 'NULL' && x !== 'DEFAULT') || (ar[4] && !/SAMPLED|DETAILED/.test(ar[4]))) o.push('sys.dm_db_index_physical_stats parametreleri bu motorda yok sayılır: nesne ve mod ne olursa olsun kurgu kopyanın bütün satırları döner. Gerçek sunucuda filtrelenir; LIMITED modda sayfa doluluğu NULL gelir. Tabloyu WHERE ile süz.'); } } return o; }
function mergeToSql(text) {
  const T2 = rt(text.replace(/;\s*$/, '')); const D2 = depthAt(T2); const sg = i => T2[i];
  let i = nx(T2, -1); i = nx(T2, i); if (isW(sg(i), 'INTO')) i = nx(T2, i);
  while (isP(T2[nx(T2, i)], '.')) i = nx(T2, nx(T2, i));
  const tgt = T2[i].v; let j = nx(T2, i); let ta = tgt; if (isW(sg(j), 'AS')) j = nx(T2, j); if (!isW(sg(j), 'USING')) { ta = T2[j].v; j = nx(T2, j); }
  if (!isW(sg(j), 'USING')) throw new DErr('MERGE sözdizimi anlaşılamadı (USING bekleniyor).');
  const us = nx(T2, j); let ue = us; if (isP(sg(us), '(')) ue = closeP(T2, us);
  const srcTxt = txt(T2.slice(us, ue + 1)); let k = nx(T2, ue); let sa = srcTxt; if (isW(sg(k), 'AS')) k = nx(T2, k); let saKol = ''; if (!isW(sg(k), 'ON')) { sa = T2[k].v; k = nx(T2, k); if (isP(sg(k), '(')) { const kc = closeP(T2, k); saKol = ' ' + txt(T2.slice(k, kc + 1)); k = nx(T2, kc); } }
  const onS = nx(T2, k); const onE = T2.findIndex((t, z) => z > onS && D2[z] === 0 && isW(t, 'WHEN')); const onTxt = txt(T2.slice(onS, onE)).trim();
  const whens = []; let cur = null;
  for (let z = onE; z < T2.length; z++) { if (D2[z] === 0 && isW(T2[z], 'WHEN')) { if (cur) whens.push(cur); cur = { s: z }; } }
  if (cur) whens.push(cur);
  whens.forEach((w, idx) => { w.e = idx + 1 < whens.length ? whens[idx + 1].s : T2.length; w.t = txt(T2.slice(w.s, w.e)).trim().replace(/;\s*$/, ''); });
  const srcFrom = `${srcTxt} AS ${sa}${saKol}`; const out = [];
  if (whens.some(w => /^WHEN\s+MATCHED/i.test(w.t))) { const yy = whens.filter(w => /^WHEN\s+MATCHED/i.test(w.t)).map(w => { const m0 = w.t.match(/^WHEN\s+MATCHED(?:\s+AND\s+([\s\S]+?))?\s+THEN/i); return m0 && m0[1] ? '(' + m0[1] + ')' : '1 = 1'; }).join(' OR '); out.kontrol = `SELECT 1 FROM ${tgt} AS ${ta} JOIN ${srcFrom} ON ${onTxt} WHERE ${yy} GROUP BY ${ta}.rowid HAVING COUNT(*) > 1 LIMIT 1`; }
  for (const w of whens) {
    let m;
    if ((m = w.t.match(/^WHEN\s+MATCHED(?:\s+AND\s+([\s\S]+?))?\s+THEN\s+UPDATE\s+SET\s+([\s\S]+)$/i))) {
      const sets = splitTop(rt(m[2]), ',').map(x => txt(x).trim()).map(x => { const e = x.indexOf('='); const col = x.slice(0, e).trim().replace(/^\w+\./, ''); const ex = x.slice(e + 1).trim(); return `${col} = (SELECT ${ex} FROM ${srcFrom} WHERE ${onTxt}${m[1] ? ' AND ' + m[1] : ''})`; });
      out.push(`UPDATE ${tgt} AS ${ta} SET ${sets.join(', ')} WHERE EXISTS (SELECT 1 FROM ${srcFrom} WHERE ${onTxt}${m[1] ? ' AND ' + m[1] : ''})`);
    } else if ((m = w.t.match(/^WHEN\s+MATCHED(?:\s+AND\s+([\s\S]+?))?\s+THEN\s+DELETE$/i))) {
      out.push(`DELETE FROM ${tgt} AS ${ta} WHERE EXISTS (SELECT 1 FROM ${srcFrom} WHERE ${onTxt}${m[1] ? ' AND ' + m[1] : ''})`);
    } else if ((m = w.t.match(/^WHEN\s+NOT\s+MATCHED(?:\s+BY\s+TARGET)?(?:\s+AND\s+([\s\S]+?))?\s+THEN\s+INSERT\s*(\([^)]*\))?\s*VALUES\s*(\([\s\S]*\))$/i))) {
      const vals = m[3].trim().slice(1, -1);
      out.push(`INSERT INTO ${tgt} ${m[2] || ''} SELECT ${vals} FROM ${srcFrom} WHERE NOT EXISTS (SELECT 1 FROM ${tgt} AS ${ta} WHERE ${onTxt})${m[1] ? ' AND ' + m[1] : ''}`);
    } else if ((m = w.t.match(/^WHEN\s+NOT\s+MATCHED\s+BY\s+SOURCE(?:\s+AND\s+([\s\S]+?))?\s+THEN\s+DELETE$/i))) {
      out.push(`DELETE FROM ${tgt} AS ${ta} WHERE NOT EXISTS (SELECT 1 FROM ${srcFrom} WHERE ${onTxt})${m[1] ? ' AND ' + m[1] : ''}`);
    } else throw new DErr('Bu MERGE kolu desteklenmiyor: ' + w.t.slice(0, 60));
  }
  return out;
}

/* ------------------------------------------------------------------ T-SQL yorumlayıcısı */
const STMT_KW = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'DECLARE', 'SET', 'PRINT', 'IF', 'ELSE', 'WHILE', 'BEGIN', 'END', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'EXEC', 'EXECUTE', 'WITH', 'RETURN', 'THROW', 'RAISERROR', 'BREAK', 'CONTINUE', 'COMMIT', 'ROLLBACK', 'SAVE', 'USE', 'GRANT', 'REVOKE', 'DENY', 'OPEN', 'FETCH', 'CLOSE', 'DEALLOCATE']);
function isCursorFetch(T, i) {
  const n1 = T[nx(T, i)], n2 = T[nx(T, nx(T, i))];
  if (isW(n1, 'NEXT', 'PRIOR', 'FIRST', 'LAST')) return isW(n2, 'FROM');
  if (isW(n1, 'ABSOLUTE', 'RELATIVE')) return true;
  return !!n1 && (n1.k === 'w' || n1.k === 'q' || n1.k === 'var') && !isW(n1, 'NEXT', 'FIRST');
}
function splitTsql(T) {
  // T: tüm tokenlar. Sonuç: ifade token dizileri (GO ve ; ayırır)
  const out = []; let cur = [], d = 0, caseD = 0, head = null, sawSel = false, extendAll = false, prevSig = null, withIns = false;
  const flush = () => { if (cur.some(sigk)) out.push(cur); cur = []; caseD = 0; head = null; sawSel = false; extendAll = false; withIns = false; };
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.k === 'w' && t.u === 'GO' && d === 0) { const p = T[i - 1], n = T[i + 1]; if ((!p || (p.k === 'ws' && /\n/.test(p.v)) || i === 0) && (!n || (n.k === 'ws' && /\n/.test(n.v)) || (n.k === 'n'))) { flush(); out.push('GO'); continue; } }
    if (isP(t, '(')) d++; if (isP(t, ')')) d--;
    if (!sigk(t)) { cur.push(t); continue; }
    if (d === 0 && isP(t, ';') && !extendAll) { cur.push(t); flush(); prevSig = t; continue; }
    if (d === 0 && t.k === 'w' && !extendAll) {
      let boundary = STMT_KW.has(t.u) && head !== null;
      const ps = prevSig;
      if (boundary) {
        if (t.u === 'SELECT') { if (withIns) { boundary = false; withIns = false; } else if (isW(ps, 'UNION', 'ALL', 'EXCEPT', 'INTERSECT', 'AS', 'FOR', 'DISTINCT') || (head === 'WITH' && !sawSel) || (head === 'INSERT' && !sawSel) || isP(ps, '(')) boundary = false; }
        if (head === 'WITH' && !sawSel && ['MERGE', 'UPDATE', 'DELETE', 'INSERT'].includes(t.u)) { boundary = false; sawSel = true; if (t.u === 'INSERT') withIns = true; }
        if (t.u === 'SET' && (head === 'UPDATE' || head === 'MERGE' || cur.some(x => isW(x, 'UPDATE', 'MERGE')) || isW(ps, 'ON', 'DELETE', 'UPDATE'))) boundary = false;
        if (t.u === 'MERGE' && isW(T[nx(T, i)], 'JOIN')) boundary = false; /* INNER MERGE JOIN: birleştirme ipucu, MERGE deyimi değil */
        if ((t.u === 'UPDATE' || t.u === 'DELETE' || t.u === 'INSERT') && (head === 'MERGE' || isW(ps, 'AFTER', 'FOR', 'OF', 'ON', 'THEN', 'INSTEAD') || isP(ps, ','))) boundary = false;
        if (t.u === 'WITH') { const n1 = nx(T, i), n2 = nx(T, n1); const cte = T[n1] && (T[n1].k === 'w' || T[n1].k === 'q') && (isW(T[n2], 'AS') || isP(T[n2], '(')) && !isW(T[n1], 'TIES', 'ROLLUP', 'CUBE', 'CHECK', 'NOCHECK', 'RECOMPILE', 'SCHEMABINDING', 'ENCRYPTION', 'EXECUTE'); if (!cte || head === 'CREATE' || head === 'MERGE' || head === 'DECLARE') boundary = false; }
        if (t.u === 'END' && caseD > 0) { boundary = false; caseD--; }
        else if (t.u === 'ELSE' && caseD > 0) boundary = false;
        if ((t.u === 'COMMIT' || t.u === 'ROLLBACK') && head === 'BEGIN' && false) boundary = false;
        if (t.u === 'BEGIN' && head === 'CREATE') boundary = false;
        if (t.u === 'ALTER' && isW(ps, 'OR')) boundary = false;
        if (t.u === 'EXEC' && head === 'INSERT') boundary = false;
        if (t.u === 'FETCH' && !isCursorFetch(T, i)) boundary = false;
        if (t.u === 'OPEN' || t.u === 'CLOSE') { const n1 = T[nx(T, i)]; if (!n1 || !(n1.k === 'w' || n1.k === 'q' || n1.k === 'var')) boundary = false; }
        if (t.u === 'IF' && isW(ps, 'DROP', 'EXISTS', 'TABLE', 'VIEW', 'PROC', 'PROCEDURE', 'FUNCTION', 'INDEX', 'TRIGGER', 'SCHEMA', 'SEQUENCE')) boundary = false;
      }
      if (boundary) { flush(); }
      if (head === null) { head = t.u; const n1 = T[nx(T, i)]; if ((t.u === 'CREATE' || t.u === 'ALTER') && n1) { let k = nx(T, i); if (isW(T[k], 'OR')) k = nx(T, nx(T, k)); if (isW(T[k], 'PROC', 'PROCEDURE', 'FUNCTION', 'TRIGGER')) extendAll = true; } }
      if (t.u === 'CASE') caseD++;
      if (t.u === 'SELECT' || t.u === 'VALUES' || t.u === 'EXEC') sawSel = true;
      // END sonrası: END, BEGIN, ELSE gibi tek kelimelik ifadeler hemen biter
      cur.push(t); prevSig = t;
      if ((t.u === 'BEGIN' && !isW(T[nx(T, i)], 'TRAN', 'TRANSACTION', 'TRY', 'CATCH', 'DISTRIBUTED')) || t.u === 'ELSE' || t.u === 'BREAK' || t.u === 'CONTINUE') { if (cur.filter(sigk).length === 1) flush(); }
      if ((t.u === 'TRY' || t.u === 'CATCH') && cur.filter(sigk).length === 2 && (head === 'BEGIN' || head === 'END')) flush();
      if (t.u === 'END' && cur.filter(sigk).length === 1) { const n = nx(T, i); if (!isW(T[n], 'TRY', 'CATCH')) flush(); }
      if ((t.u === 'TRAN' || t.u === 'TRANSACTION') && head === 'BEGIN') { const n = nx(T, i); if (T[n] && T[n].k === 'w' && !STMT_KW.has(T[n].u)) { cur.push(...T.slice(i + 1, n + 1)); i = n; } flush(); }
      continue;
    }
    if (head === null && t.k !== 'ws') head = t.k === 'w' ? t.u : '?';
    cur.push(t); prevSig = t;
  }
  flush();
  return out;
}
function headOf(S) { const s = S.filter(sigk); return s.map(t => t.u || t.v); }
function parseTsql(stmts) {
  let i = 0;
  function one() {
    const S = stmts[i];
    if (S === 'GO') { i++; return { t: 'go' }; }
    const h = headOf(S);
    if (h[0] === 'BEGIN' && h[1] === 'TRY') { i++; const body = seq(x => x[0] === 'END' && x[1] === 'TRY'); i++; const c = stmts[i]; const hc = c && c !== 'GO' ? headOf(c) : []; if (!(hc[0] === 'BEGIN' && hc[1] === 'CATCH')) throw new DErr("Msg 102: Incorrect syntax: BEGIN TRY bloğundan sonra BEGIN CATCH gelmeli."); i++; const cat = seq(x => x[0] === 'END' && x[1] === 'CATCH'); i++; return { t: 'try', body, cat }; }
    if (h[0] === 'BEGIN' && h.length === 1) { i++; const body = seq(x => x[0] === 'END' && x.length <= 1); i++; return { t: 'block', body }; }
    if (h[0] === 'IF') { i++; const cond = trimT(S.slice(S.findIndex(t => isW(t, 'IF')) + 1)); const then = one(); let els = null; const n = stmts[i]; if (n && n !== 'GO' && headOf(n)[0] === 'ELSE' && headOf(n).length === 1) { i++; els = one(); } return { t: 'if', cond, then, els }; }
    if (h[0] === 'WHILE') { i++; const cond = trimT(S.slice(S.findIndex(t => isW(t, 'WHILE')) + 1)); const body = one(); return { t: 'while', cond, body }; }
    i++;
    const map = { OPEN: 'copen', FETCH: 'cfetch', CLOSE: 'cclose', DEALLOCATE: 'cdealloc', DECLARE: 'declare', PRINT: 'print', THROW: 'throw', RAISERROR: 'raiserror', RETURN: 'return', BREAK: 'break', CONTINUE: 'continue', EXEC: 'exec', EXECUTE: 'exec', USE: 'use' };
    if (h[0] === 'SET' && S.filter(sigk)[1] && S.filter(sigk)[1].k === 'var') return { t: 'set', S };
    if (h[0] === 'SET') return { t: 'noop', S };
    if ((h[0] === 'CREATE' || h[0] === 'ALTER') && (h.includes('PROC') || h.includes('PROCEDURE')) && h.indexOf('PROC') < 4 | h.indexOf('PROCEDURE') < 4) { const k = Math.max(h.indexOf('PROC'), h.indexOf('PROCEDURE')); if (k >= 1 && k <= 3) return { t: 'createproc', S }; }
    if ((h[0] === 'CREATE' || h[0] === 'ALTER') && h.slice(1, 4).includes('FUNCTION')) return { t: 'createfunc', S };
    if ((h[0] === 'CREATE' || h[0] === 'ALTER') && h.slice(1, 4).includes('TRIGGER')) return { t: 'createtrigger', S };
    if (map[h[0]]) return { t: map[h[0]], S };
    if (h[0] === 'ELSE' || h[0] === 'END') throw new DErr(`Msg 156, Level 15: Incorrect syntax near the keyword '${h[0]}'.`, h[0] === 'ELSE' ? 'ELSE, bir IF ifadesinden hemen sonra gelmeli.' : 'Fazladan END var; BEGIN/END eşleşmelerini kontrol et.');
    return { t: 'sql', S };
  }
  function seq(stop) {
    const out = [];
    while (i < stmts.length) { const S = stmts[i]; if (S !== 'GO' && stop && stop(headOf(S))) return out; out.push(one()); }
    if (stop) throw new DErr('Msg 102, Level 15: Incorrect syntax near the end of the batch.', 'BEGIN ile açılan bir blok END ile kapanmamış.');
    return out;
  }
  return seq(null);
}
class Signal { constructor(kind, val) { this.kind = kind; this.val = val; } }
function tsqlRun(db, sql, opt) {
  const R = { sets: [], messages: [], changes: 0, translated: [] };
  const env = opt.env || (opt.env = { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false });
  const T = tokenize(sql);
  const nodes = parseTsql(splitTsql(T));
  const scope = { vars: {}, tables: {}, rowcount: 0 };
  execNodes(nodes, scope, null);
  return R;

  function sqlOfVal(v) { return lit(v); }
  /* Değişkenin türü sabite taşınır: DECLARE @m DECIMAL(10,2) = 500000 → 500000.00, @m / 12 kesilmez; FLOAT kayan nokta kalır */
  function degiskenSql(x) { const v = x.v, t = String(x.type || '').trim().toUpperCase(); if (typeof v !== 'number' || !Number.isFinite(v)) return lit(v); let m;
    if ((m = t.match(/^(?:DECIMAL|DEC|NUMERIC)\s*\(\s*\d+\s*,\s*(\d+)\s*\)$/)) && +m[1]) return tsYuvarla(v, +m[1]); if (/^(SMALL)?MONEY$/.test(t)) return tsYuvarla(v, Number.isInteger(v * 100) ? 2 : 4); if (/^(FLOAT|REAL|DOUBLE)/.test(t)) return `CAST(${lit(v)} AS FLOAT)`; return lit(v); }
  function subst(S, sc, ctx) {
    // değişkenler, tablo değişkenleri, @@ fonksiyonları
    let out = '';
    for (let k = 0; k < S.length; k++) {
      const t = S[k];
      if (t.k === 'w' && t.u === 'XACT_STATE') { const o = nx(S, k); if (isP(S[o], '(')) { out += String(env.tran === 0 ? 0 : env.doomed ? -1 : 1); k = closeP(S, o); continue; } }
      if (t.k === 'var') {
        const n = t.v.toLowerCase();
        if (n === '@@nestlevel') { out += String(env.nest || 0); continue; }
        if (n === '@@rowcount') { out += String(sc.rowcount); continue; }
        if (n === '@@trancount') { out += String(env.tran); continue; }
        if (n === '@@fetch_status') { out += String(env.fetchStatus === undefined ? -1 : env.fetchStatus); continue; }
        if (n === '@@cursor_rows') { out += String(env.cursorRows || 0); continue; }
        if (n === '@@error') { out += ctx && ctx.err ? String(ctx.err.number) : '0'; continue; }
        if (n === '@@identity') { out += 'last_insert_rowid()'; continue; }
        if (n === '@@version') { out += "'Microsoft SQL Server 2022 (Kesit SQL taklitsi)'"; continue; }
        if (n === '@@servername') { out += "'SQLPATIKA'"; continue; }
        if (sc.tables[n]) { out += sc.tables[n]; continue; }
        if (!(n in sc.vars)) throw new DErr(`Msg 137, Level 15: Must declare the scalar variable "${t.v}".`, 'Değişkeni önce DECLARE ile tanımla.');
        out += degiskenSql(sc.vars[n]); continue;
      }
      out += tv(t);
    }
    return out;
  }
  function udfExpand(s) {
    for (const name in (env.mtvf || {})) {
      for (let g = 0; g < 10; g++) {
        const TT = rt(s); const idx = TT.findIndex((t, k) => isW(t, name.toUpperCase()) && isP(TT[nx(TT, k)], '('));
        if (idx < 0) break;
        const o = nx(TT, idx), c = closeP(TT, o); const args = argsOf(TT, o, c).map(a => txt(a).trim());
        let start = idx; const p = pv(TT, idx); if (isP(TT[p], '.') && isW(TT[pv(TT, p)], 'DBO')) start = pv(TT, p);
        s = txt(TT.slice(0, start)) + mtvfCalistir(name, args) + txt(TT.slice(c + 1));
      }
    }
    // satır içi tablo değerli fonksiyonlar: FROM dbo.f(args)
    for (const name in env.tvfs) {
      const f = env.tvfs[name]; const re = new RegExp('(?:\\bdbo\\s*\\.\\s*)?\\b' + name + '\\s*\\(', 'i');
      for (let g = 0; g < 10; g++) {
        const TT = rt(s); const idx = TT.findIndex((t, k) => isW(t, name.toUpperCase()) && isP(TT[nx(TT, k)], '('));
        if (idx < 0) break; void re;
        const o = nx(TT, idx), c = closeP(TT, o); const args = argsOf(TT, o, c).map(a => txt(a).trim());
        let start = idx; const p = pv(TT, idx); if (isP(TT[p], '.') && isW(TT[pv(TT, p)], 'DBO')) start = pv(TT, p);
        let body = f.body; f.params.forEach((pp, k) => { body = body.replace(new RegExp(pp.name.replace('@', '@') + '\\b', 'gi'), '(' + (args[k] !== undefined ? args[k] : pp.def || 'NULL') + ')'); });
        s = txt(TT.slice(0, start)) + '(' + body + ')' + txt(TT.slice(c + 1));
      }
    }
    return s;
  }
  function mtvfCalistir(name, args) {
    const f = env.mtvf[name]; env.mtvfSay = (env.mtvfSay || 0) + 1; const tn = `mtvf_${name}_${env.mtvfSay}`;
    const sc2 = { vars: {}, tables: { [f.tvar]: tn }, rowcount: 0 };
    f.params.forEach((pp, z) => { let v = null; const a = args[z]; if (a !== undefined && !/^default$/i.test(a)) { try { v = evalExpr(rt(a), { vars: {}, tables: {}, rowcount: 0 }, null); } catch (e) { throw new DErr(`Çok ifadeli tablo işlevi ${name}: bu motorda yalnız sabit ya da değişken verilebilir, satır sütunu verilemez (CROSS APPLY desteklenmiyor).`, 'Gerçek SQL Server\'da CROSS APPLY ile sütun da verilebilir.'); } } else if (pp.def !== undefined) v = evalExpr(rt(pp.def), sc2, null); sc2.vars[pp.name] = { type: pp.type, v: coerce(pp.type, v) }; });
    db.exec(`DROP TABLE IF EXISTS temp.${tn}`); db.exec(reverse(`CREATE TEMP TABLE ${tn} ${f.def}`, 'tsql', db, {}));
    const keep = R.sets; R.sets = []; const ksay = R.messages.length;
    try { execNodes(f.nodes, sc2, null); } catch (s) { if (!(s instanceof Signal && s.kind === 'return')) throw s; }
    const yan = R.sets.length; R.sets = keep; R.messages.length = ksay;
    if (yan) throw new DErr('Msg 444, Level 16: Select statements included within a function cannot return data to a client.', 'İşlev içindeki SELECT sonucunu @tablo değişkenine INSERT ile yaz.');
    return `temp.${tn}`;
  }
  function toSqlite(text, ctx) {
    const sq = reverse(udfExpand(text), 'tsql', db, { err: ctx && ctx.err, udf: env.funcs });
    if (!TSQL_COLL) return sq; const cq = collateSql(sq); if (cq !== sq) COLL_RAW.set(cq, sq); return cq;
  }
  function evalExpr(exprToks, sc, ctx) {
    const e = subst(exprToks, sc, ctx);
    const q = toSqlite('SELECT ' + e, ctx);
    R.translated.push(q);
    const r = execOne(db, q);
    return r && r.values.length ? r.values[0][0] : null;
  }
  function evalCond(condToks, sc, ctx) {
    const e = subst(condToks, sc, ctx);
    const q = toSqlite('SELECT CASE WHEN ' + e + ' THEN 1 ELSE 0 END', ctx);
    R.translated.push(q);
    const r = execOne(db, q); return r && r.values[0][0] === 1;
  }
  function coerce(type, v) {
    if (v === null || v === undefined) return null;
    const T = (type || '').toUpperCase();
    if (/^(INT|BIGINT|SMALLINT|TINYINT|BIT)/.test(T)) { const n = Number(v); return isNaN(n) ? (() => { throw new DErr(`Msg 245, Level 16: Conversion failed when converting the varchar value '${v}' to data type int.`); })() : Math.trunc(n); }
    let m;
    if ((m = T.match(/^(DECIMAL|NUMERIC)\s*\(\s*\d+\s*,\s*(\d+)\s*\)/))) { const n = Number(v); return Math.round(n * Math.pow(10, +m[2])) / Math.pow(10, +m[2]); }
    if (/^(FLOAT|REAL|MONEY|DECIMAL|NUMERIC)/.test(T)) return Number(v);
    if ((m = T.match(/^N?(VAR)?CHAR\s*\(\s*(\d+)\s*\)/))) return String(v).slice(0, +m[2]);
    if (/^N?(VAR)?CHAR/.test(T) && !/\(/.test(T)) return String(v).slice(0, 1);
    if (/^DATE$/.test(T)) { const s = String(v); return s.slice(0, 10); }
    return v;
  }
  function execNodes(list, sc, ctx) { for (const n of list) execNode(n, sc, ctx); }
  function execNode(n, sc, ctx) {
    switch (n.t) {
      case 'go': return;
      case 'noop': { const s = txt(n.S).toUpperCase(); if (/NOCOUNT\s+ON/.test(s)) env.nocount = true; if (/NOCOUNT\s+OFF/.test(s)) env.nocount = false; if (/XACT_ABORT\s+ON/.test(s)) env.xabort = true; if (/XACT_ABORT\s+OFF/.test(s)) env.xabort = false; return; }
      case 'use': R.messages.push('Veritabanı bağlamı değiştirildi (taklit katmanında tek veritabanı var: anadolu).'); return;
      case 'block': return execNodes(n.body, sc, ctx);
      case 'if': if (evalCond(n.cond, sc, ctx)) execNode(n.then, sc, ctx); else if (n.els) execNode(n.els, sc, ctx); return;
      case 'while': { let g = 0; while (evalCond(n.cond, sc, ctx)) { if (++g > 5000) throw new DErr('WHILE döngüsü 5000 turu aştı; sonsuz döngü olabilir.'); try { execNode(n.body, sc, ctx); } catch (s) { if (s instanceof Signal && s.kind === 'break') break; if (s instanceof Signal && s.kind === 'continue') continue; throw s; } } return; }
      case 'break': throw new Signal('break');
      case 'continue': throw new Signal('continue');
      case 'return': { const S = n.S.filter(t => sigk(t) && !isP(t, ';')); let v = null; if (S.length > 1) { const ex = trimT(n.S.slice(n.S.indexOf(S[1]))); v = evalExpr(isP(ex[ex.length - 1], ';') ? trimT(ex.slice(0, -1)) : ex, sc, ctx); } throw new Signal('return', v); }
      case 'try': {
        const before = env.tran;
        try { execNodes(n.body, sc, ctx); }
        catch (e) {
          if (e instanceof Signal) throw e;
          const info = errInfo(e); void before; if (env.xabort && env.tran > 0) env.doomed = true;
          execNodes(n.cat, sc, { err: info });
        }
        return;
      }
      case 'throw': {
        let S = trimT(n.S.slice(n.S.findIndex(t => isW(t, 'THROW')) + 1)); if (S.length && isP(S[S.length - 1], ';')) S = trimT(S.slice(0, -1));
        if (!S.length) { if (ctx && ctx.err) throw Object.assign(new Error(ctx.err.message), { tsql: ctx.err }); throw new DErr('Msg 10704: THROW without parameters must be inside a CATCH block.'); }
        const A = splitTop(S, ',').map(a => trimT(a));
        const num = evalExpr(A[0], sc, ctx), msg = evalExpr(A[1], sc, ctx);
        if (!(Number(num) >= 50000 && Number(num) <= 2147483647)) throw new DErr(`Msg 35100, Level 16: Error number ${num} in the THROW statement is outside the valid range. Specify an error number in the valid range of 50000 to 2147483647.`, 'THROW yalnız 50000 ve üstü kendi hata numaranı kabul eder.');
        const er = new Error(`Msg ${num}, Level 16, State 1: ${msg}`); er.tsql = { number: num, message: msg, severity: 16 }; throw er;
      }
      case 'raiserror': {
        const S = n.S; const o = S.findIndex(t => isP(t, '(')); const c = closeP(S, o); const A = argsOf(S, o, c).map(trimT);
        let msg = String(evalExpr(A[0], sc, ctx)); const sev = A[1] ? Number(evalExpr(A[1], sc, ctx)) : 16;
        A.slice(3).forEach(a => { const v = evalExpr(a, sc, ctx); msg = msg.replace(/%[sd]/, v === null ? '(null)' : String(v)); });
        if (sev <= 10) { R.messages.push(msg); return; }
        const er = new Error(`Msg 50000, Level ${sev}, State 1: ${msg}`); er.tsql = { number: 50000, message: msg, severity: sev }; throw er;
      }
      case 'print': { const S = trimT(n.S.slice(n.S.findIndex(t => isW(t, 'PRINT')) + 1)); const v = evalExpr(S, sc, ctx); R.messages.push(v === null ? '' : String(v)); return; }
      case 'declare': return doDeclare(n.S, sc, ctx);
      case 'set': {
        const S = n.S.filter(sigk); const vtok = S[1]; const nm = vtok.v.toLowerCase();
        if (!(nm in sc.vars)) throw new DErr(`Msg 137, Level 15: Must declare the scalar variable "${vtok.v}".`, 'Değişkeni önce DECLARE ile tanımla.');
        const opT = S[2]; const compound = /^[+\-*/%]$/.test(opT.v) && S[3] && S[3].v === '=';
        const ei = n.S.indexOf(compound ? S[4] : S[3]);
        let exprToks = trimT(n.S.slice(ei)); if (isP(exprToks[exprToks.length - 1], ';')) exprToks = trimT(exprToks.slice(0, -1));
        let v = evalExpr(exprToks, sc, ctx);
        const cur = sc.vars[nm].v;
        if (compound) { if (cur === null || v === null) v = null; else if (opT.v === '+') v = typeof cur === 'string' || typeof v === 'string' ? String(cur) + String(v) : cur + v; else if (opT.v === '-') v = cur - v; else if (opT.v === '*') v = cur * v; else if (opT.v === '/') v = (/^(INT|BIGINT|SMALLINT|TINYINT)/i.test(sc.vars[nm].type) ? Math.trunc(cur / v) : cur / v); else if (opT.v === '%') v = cur % v; }
        sc.vars[nm].v = coerce(sc.vars[nm].type, v); return;
      }
      case 'exec': return doExec(n.S, sc, ctx);
      case 'copen': case 'cfetch': case 'cclose': case 'cdealloc': return doCursor(n.t, n.S, sc, ctx);
      case 'createproc': return doCreateProc(n.S);
      case 'createfunc': return doCreateFunc(n.S);
      case 'createtrigger': return doCreateTrigger(n.S, ctx);
      case 'sql': return doSql(n.S, sc, ctx);
    }
  }
  function errInfo(e) {
    if (e.tsql) return e.tsql;
    const f = friendly(e, 'tsql'); const m = f.message.match(/^Msg (\d+), Level (\d+)[^:]*: (.*)$/);
    return m ? { number: +m[1], severity: +m[2], message: m[3] } : { number: 50000, severity: 16, message: f.message };
  }
  function doDeclare(S0, sc, ctx) {
    let S = trimT(S0.slice(S0.findIndex(t => isW(t, 'DECLARE')) + 1)); if (isP(S[S.length - 1], ';')) S = trimT(S.slice(0, -1));
    // tablo değişkeni
    const sig = S.filter(sigk);
    if (sig[0] && sig[0].k === 'var' && isW(sig[1], 'TABLE')) {
      const nm = sig[0].v.toLowerCase(); const tname = 'tv_' + nm.slice(1);
      const o = S.findIndex(t => isP(t, '(')); const c = closeP(S, o);
      db.exec(`DROP TABLE IF EXISTS temp.${tname}`);
      const q = toSqlite(`CREATE TEMP TABLE ${tname} ` + txt(S.slice(o, c + 1)), ctx);
      R.translated.push(q); db.exec(q); sc.tables[nm] = tname; return;
    }
    if (sig[0] && (sig[0].k === 'w' || sig[0].k === 'q') && sig.slice(1, 6).some(t => isW(t, 'CURSOR'))) {
      const nm = sig[0].v.replace(/^\[|\]$/g, '').toLowerCase(); env.cursors = env.cursors || {};
      if (env.cursors[nm]) throw new DErr(`Msg 16915, Level 16: A cursor with the name '${sig[0].v}' already exists.`, 'Önceki imleci DEALLOCATE ile serbest bırakmayı unutmuş olabilirsin.');
      const fi = S.findIndex((t, z) => isW(t, 'FOR') && z > S.indexOf(sig[1]));
      if (fi < 0) throw new DErr("Msg 102, Level 15: Incorrect syntax near 'CURSOR'.", 'Doğru biçim: DECLARE imlec CURSOR FOR SELECT ...');
      const opts = S.slice(0, fi).filter(sigk).map(t => t.u);
      let q = trimT(S.slice(fi + 1)); const qs = q.filter(sigk); const fu = qs.findIndex((t, z) => isW(t, 'FOR') && isW(qs[z + 1], 'UPDATE', 'READ')); if (fu >= 0) q = trimT(q.slice(0, q.indexOf(qs[fu])));
      const scroll = opts.some(o => ['SCROLL', 'STATIC', 'KEYSET', 'DYNAMIC'].includes(o)) && !opts.some(o => ['FORWARD_ONLY', 'FAST_FORWARD'].includes(o));
      env.cursors[nm] = { name: sig[0].v, q, scroll, rows: null, pos: -1 };
      return;
    }
    if (sig[0] && sig[0].k === 'var' && isW(sig[1], 'CURSOR')) throw new DErr('İmleçler (CURSOR) bu tarayıcı motorunda desteklenmiyor.', 'Çoğu imleç kullanımı küme tabanlı bir sorgu veya WHILE döngüsüyle yazılabilir.');
    for (const part of splitTop(S, ',')) {
      const P = trimT(part); const ps = P.filter(sigk); if (!ps.length) continue;
      const nm = ps[0].v.toLowerCase(); let k = 1; if (isW(ps[1], 'AS')) k = 2;
      const eqI = P.findIndex(t => isP(t, '='));
      const typeTxt = txt(P.slice(P.indexOf(ps[k]), eqI < 0 ? P.length : eqI)).trim();
      let v = null; if (eqI >= 0) v = evalExpr(trimT(P.slice(eqI + 1)), sc, ctx);
      sc.vars[nm] = { type: typeTxt, v: coerce(typeTxt, v) };
    }
  }
  function doSql(S0, sc, ctx) {
    let S = trimT(S0); if (isP(S[S.length - 1], ';')) S = trimT(S.slice(0, -1));
    const sig = S.filter(sigk); if (!sig.length) return;
    // değişkene atayan SELECT
    let k0 = 1; if (isW(sig[1], 'DISTINCT')) k0 = 2; if (isW(sig[k0], 'TOP')) k0 += 2;
    if (isW(sig[0], 'SELECT') && sig[k0] && sig[k0].k === 'var' && isP(sig[k0 + 1], '=')) {
      const T2 = S; const D2 = depthAt(T2); const sI = T2.indexOf(sig[0]); let fI = T2.length;
      for (let j = sI + 1; j < T2.length; j++) if (D2[j] === 0 && isW(T2[j], 'FROM', 'WHERE', 'ORDER', 'GROUP')) { fI = j; break; }
      const items = splitTop(T2.slice(T2.indexOf(sig[k0]), fI), ',').map(trimT);
      const targets = [], exprs = [];
      for (const it of items) { const vt = it.find(sigk); const eq = it.findIndex(t => isP(t, '=')); targets.push(vt.v.toLowerCase()); exprs.push(txt(trimT(it.slice(eq + 1)))); }
      const q0 = txt(T2.slice(0, T2.indexOf(sig[k0]))) + exprs.join(', ') + ' ' + txt(T2.slice(fI));
      const q = toSqlite(subst(rt(q0), sc, ctx), ctx); R.translated.push(q);
      const r = execOne(db, q);
      if (r && r.values.length) { const row = r.values[r.values.length - 1]; targets.forEach((tn, j) => { if (!(tn in sc.vars)) throw new DErr(`Msg 137: Must declare the scalar variable "${tn}".`); sc.vars[tn].v = coerce(sc.vars[tn].type, row[j]); }); }
      sc.rowcount = r ? r.values.length : 0; return;
    }
    // INSERT INTO ... EXEC proc
    const ei = S.findIndex(t => isW(t, 'EXEC', 'EXECUTE'));
    if (isW(sig[0], 'INSERT') && ei > 0) {
      const sub = { sets: [] }; const keep = R.sets; R.sets = sub.sets; doExec(S.slice(ei), sc, ctx); R.sets = keep;
      const last = sub.sets[sub.sets.length - 1]; if (!last) return;
      const head = txt(S.slice(0, ei));
      for (const row of last.values) { const q = toSqlite(subst(rt(head + ' VALUES (' + row.map(lit).join(', ') + ')'), sc, ctx), ctx); db.exec(q); }
      sc.rowcount = last.values.length; if (!env.nocount) R.messages.push(`(${last.values.length} satır etkilendi)`); return;
    }
    const text = subst(S, sc, ctx).replace(/^(\s*INSERT)\s+(?!INTO\b)/i, '$1 INTO ');
    if (/^\s*(CREATE|DROP|ALTER)\s+SEQUENCE\b/i.test(text)) { const msg = seqDdl(text, env, 'tsql'); if (msg && msg !== 'skip') R.messages.push(msg); return; }
    if (/\bNEXT\s+VALUE\s+FOR\b/i.test(text) && /\b(TOP|OFFSET)\b/i.test(text)) throw new DErr('Msg 11739, Level 15: NEXT VALUE FOR function cannot be used if ROWCOUNT option has been set, or the query contains TOP or OFFSET.', 'NEXT VALUE FOR, TOP veya OFFSET içeren sorgularda kullanılamaz; önce satırları geçici tabloya al ya da WHERE ile süz.');
    if (/\bWHERE\s+CURRENT\s+OF\b/i.test(text)) throw new DErr('WHERE CURRENT OF bu taklit katmanında desteklenmiyor.', 'İmleçten okuduğun anahtar değeriyle güncelle: UPDATE ... WHERE id = @id');
    { const m = text.match(/^\s*DROP\s+(PROC|PROCEDURE|FUNCTION)\s+(IF\s+EXISTS\s+)?(?:dbo\s*\.\s*)?\[?(\w+)\]?/i); if (m) { const nm = m[3].toLowerCase(); const had = env.procs[nm] || env.tvfs[nm] || env.funcs[nm.toUpperCase()]; delete env.procs[nm]; delete env.tvfs[nm]; delete env.funcs[nm.toUpperCase()]; if (!had && !m[2]) throw new DErr(`Msg 3701, Level 11: Cannot drop the ${m[1].toLowerCase().startsWith('f') ? 'function' : 'procedure'} '${m[3]}', because it does not exist or you do not have permission.`); return; } }
    { const m = text.match(/^\s*(CREATE\s+OR\s+ALTER|ALTER)\s+VIEW\s+(?:dbo\s*\.\s*)?(\w+)/i); if (m) { db.exec(`DROP VIEW IF EXISTS ${m[2]}`); const va0 = viewAyikla(text); const q = toSqlite(va0.sql.replace(/^\s*(CREATE\s+OR\s+ALTER|ALTER)\s+VIEW/i, 'CREATE VIEW'), ctx); R.translated.push(q); db.exec(q); viewTetik(db, q, va0.check); R.messages.push('Komutlar başarıyla tamamlandı.'); return; } }
    if (/^\s*MERGE\b/i.test(text) || (/^\s*WITH\b/i.test(text) && (() => { const TT = rt(text); const DD = depthAt(TT); return TT.some((t, z) => DD[z] === 0 && isW(t, 'MERGE')); })())) { const sonT = S0.filter(sigk).pop(); if (!isP(sonT, ';')) throw new DErr('Msg 10713, Level 15: A MERGE statement must be terminated by a semi-colon (;).', 'MERGE ifadesinin sonuna noktalı virgül koy.'); return doMerge(text, sc, ctx); }
    if (/^\s*(BEGIN)\s+(TRAN|TRANSACTION)\b/i.test(text)) { if (env.tran === 0) db.exec('BEGIN TRANSACTION'); env.tran++; return; }
    if (env.doomed && /^\s*(INSERT|UPDATE|DELETE|MERGE|COMMIT)\b/i.test(text)) throw new DErr('Msg 3930, Level 16: The current transaction cannot be committed and cannot support operations that write to the log file. Roll back the transaction.', 'XACT_STATE() -1 iken yalnız okuma ve tam ROLLBACK yapılabilir.');
    if (/^\s*ROLLBACK\b/i.test(text)) env.doomed = false;
    if (/^\s*COMMIT\b/i.test(text)) { if (env.tran === 0) throw new DErr('Msg 3902, Level 16: The COMMIT TRANSACTION request has no corresponding BEGIN TRANSACTION.'); env.tran--; if (env.tran === 0) db.exec('COMMIT'); return; }
    if (/^\s*ROLLBACK\b/i.test(text)) { const m = text.match(/^\s*ROLLBACK\s+(?:TRAN|TRANSACTION)\s+(\w+)/i); if (m && env.saves && env.saves.includes(m[1].toLowerCase())) { db.exec('ROLLBACK TO ' + m[1]); return; } if (env.tran === 0) throw new DErr('Msg 3903, Level 16: The ROLLBACK TRANSACTION request has no corresponding BEGIN TRANSACTION.'); env.tran = 0; db.exec('ROLLBACK'); return; }
    if (/^\s*SAVE\s+(TRAN|TRANSACTION)\s+(\w+)/i.test(text)) { const m = text.match(/(\w+)\s*$/); (env.saves = env.saves || []).push(m[1].toLowerCase()); db.exec('SAVEPOINT ' + m[1]); return; }
    if (/^\s*TRUNCATE\s+TABLE\s+/i.test(text)) { const q = toSqlite(text.replace(/^\s*TRUNCATE\s+TABLE/i, 'DELETE FROM'), ctx); db.exec(q); return; }
    { const dj = revDmlJoin(text); if (dj) {
        if (dj.cikti) { const n = ciktiCalistir(dj.hedef, [{ tur: dj.tur === 'delete' ? 'DELETE' : 'UPDATE', sql: toSqlite(dj.sql, ctx) }], dj.cikti, sc, ctx); sc.rowcount = n; if (!env.nocount) R.messages.push(`(${n} satır etkilendi)`); return; }
        const q = toSqlite(dj.sql, ctx); R.translated.push(q); const vm = viewMi(db, q); const on0 = toplamDegisen(db); execOne(db, q); const n = vm ? toplamDegisen(db) - on0 : db.getRowsModified(); sc.rowcount = n; if (!env.nocount) R.messages.push(`(${n} satır etkilendi)`); return; } }
    { const va = viewAyikla(text); if (/^\s*CREATE\s+VIEW\b/i.test(va.sql)) { const q = toSqlite(va.sql, ctx); R.translated.push(q); db.exec(q); viewTetik(db, q, va.check); R.messages.push('Komutlar başarıyla tamamlandı.'); return; } }
    if (viewMi(db, toSqlite(text, ctx))) { const q = toSqlite(text, ctx); R.translated.push(q); const on0 = toplamDegisen(db); const res = execOne(db, q); if (res) R.sets.push(res); const n = toplamDegisen(db) - on0; sc.rowcount = n; if (!env.nocount) R.messages.push(`(${n} satır etkilendi)`); return; }
    for (const part of splitSemis(text)) {
      IDENT_PENDING = []; const q = toSqlite(part, ctx); R.translated.push(q); tsqlUniqueCheck(db, q);
      const isSel = /^\s*(WITH|SELECT|VALUES)\b/i.test(q) || /\bRETURNING\b/i.test(q);
      const before = db.getRowsModified ? null : null; void before;
      const res = execOne(db, q); identFlush(db);
      if (res) { R.sets.push(res); sc.rowcount = res.values.length; }
      if (!isSel || /\bRETURNING\b/i.test(q)) { const ch = db.getRowsModified(); if (/^\s*(INSERT|UPDATE|DELETE|CREATE\s+TABLE\s+\S+\s+AS)/i.test(q)) { const n = /^\s*CREATE/i.test(q) ? (execOne(db, 'SELECT COUNT(*) FROM ' + q.match(/CREATE\s+TABLE\s+(\S+)/i)[1]).values[0][0]) : ch; sc.rowcount = n; R.changes += n; if (!env.nocount) R.messages.push(`(${n} satır etkilendi)`); } }
    }
  }
  function mergeKontrol(adm, prefix, ctx) { if (!adm.kontrol) return; const r = execOne(db, toSqlite(prefix + adm.kontrol, ctx)); if (r && r.values.length) throw new DErr('Msg 8672, Level 16: The MERGE statement attempted to UPDATE or DELETE the same row more than once. A target row matched more than one source row.', 'Kaynakta aynı anahtar birden çok kez var. Önce kaynağı tekilleştir.'); }
  function doMerge(text, sc, ctx) {
    let total = 0; let prefix = '';
    { const TT = rt(text); const DD = depthAt(TT); const mi = TT.findIndex((t, z) => DD[z] === 0 && isW(t, 'MERGE')); if (mi > 0) { prefix = txt(TT.slice(0, mi)); text = txt(TT.slice(mi)); } }
    let cikti = null;
    { const TT = rt(text.replace(/;\s*$/, '')); const DD = depthAt(TT); let oi = -1; for (let z = TT.length - 1; z >= 0; z--) if (DD[z] === 0 && isW(TT[z], 'OUTPUT')) { oi = z; break; } if (oi >= 0) { cikti = txt(TT.slice(nx(TT, oi))).trim(); text = txt(TT.slice(0, oi)); } }
    if (cikti) {
      const TT = rt(text); let i0 = nx(TT, -1); i0 = nx(TT, i0); if (isW(TT[i0], 'INTO')) i0 = nx(TT, i0); let e0 = i0; while (isP(TT[nx(TT, e0)], '.')) e0 = nx(TT, nx(TT, e0));
      const hedef = txt(TT.slice(i0, e0 + 1)); mergeKontrol(mergeToSql(text), prefix, ctx); const adimlar = mergeToSql(text).map(q00 => ({ tur: /^\s*(INSERT|UPDATE|DELETE)/i.exec(q00)[1].toUpperCase(), sql: toSqlite(prefix + q00, ctx) }));
      total = ciktiCalistir(hedef, adimlar, cikti, sc, ctx);
    } else { const adm = mergeToSql(text); mergeKontrol(adm, prefix, ctx); for (const q00 of adm) { const q0 = prefix + q00; const qq = toSqlite(q0, ctx); R.translated.push(qq); db.exec(qq); total += db.getRowsModified(); } }
    sc.rowcount = total; if (!env.nocount) R.messages.push(`(${total} satır etkilendi)`);
  }
  /* OUTPUT: eski değerler anlık kopyadan, yeni değerler tablodan. Sıra garanti değildir (gerçek sunucuda da). */
  function ciktiCalistir(hedefTam, adimlar, liste, sc, ctx) {
    const hedef = reverse(`SELECT 1 FROM ${hedefTam}`, 'tsql', db, {}).replace(/^SELECT 1 FROM\s+/i, '').trim();
    const kolR = execOne(db, `SELECT name FROM pragma_table_info('${hedef.replace(/^temp\./, '').replace(/'/g, "''")}')`); const kols = kolR ? kolR.values.map(r => r[0]) : [];
    if (!kols.length) throw new DErr(`Msg 208, Level 16: Invalid object name '${hedefTam}'.`);
    db.exec('DROP TABLE IF EXISTS temp.__c_eski'); db.exec(`CREATE TEMP TABLE __c_eski AS SELECT rowid AS __r, * FROM ${hedef}`);
    let into = null, into_kol = ''; { const LT = rt(liste); const DL = depthAt(LT); const ii = LT.findIndex((t, z) => DL[z] === 0 && isW(t, 'INTO')); if (ii >= 0) { let y = nx(LT, ii); let ye = y; while (isP(LT[nx(LT, ye)], '.')) ye = nx(LT, nx(LT, ye)); into = txt(LT.slice(y, ye + 1)); into_kol = txt(LT.slice(ye + 1)).trim(); liste = txt(LT.slice(0, ii)).trim(); } }
    const ogeler = []; for (const p0 of splitTop(rt(liste), ',')) { const P = trimT(p0); const t0 = txt(P).trim(); let m; if ((m = t0.match(/^(inserted|deleted)\s*\.\s*\*$/i))) { kols.forEach(c => ogeler.push(`${m[1]}."${c}" AS "${c}"`)); continue; } ogeler.push(t0); }
    let toplam = 0; const sonuc = { columns: null, values: [] };
    for (const a of adimlar) {
      const r = execOne(db, a.sql.replace(/;\s*$/, '') + ' RETURNING rowid'); R.translated.push(a.sql); const ids = r ? r.values.map(v => v[0]) : []; toplam += ids.length; if (!ids.length) continue;
      const liste2 = ogeler.map(o => o.replace(/\$action\b/gi, `'${a.tur}'${/\bAS\b/i.test(o) ? '' : ' AS "$action"'}`).replace(/^(inserted|deleted)\s*\.\s*(\w+)$/i, '$1.$2 AS $2')).join(', ');
      const kimlik = ids.join(',');
      const kaynak = a.tur === 'DELETE' ? `temp.__c_eski AS deleted LEFT JOIN ${hedef} AS inserted ON 1 = 0 WHERE deleted.__r IN (${kimlik})` : a.tur === 'INSERT' ? `${hedef} AS inserted LEFT JOIN temp.__c_eski AS deleted ON 1 = 0 WHERE inserted.rowid IN (${kimlik})` : `${hedef} AS inserted JOIN temp.__c_eski AS deleted ON deleted.__r = inserted.rowid WHERE inserted.rowid IN (${kimlik})`;
      const yr = execOne(db, reverse(`SELECT ${liste2} FROM ${kaynak}`, 'tsql', db, { err: ctx && ctx.err })); if (yr) { sonuc.columns = sonuc.columns || yr.columns; yr.values.forEach(v => sonuc.values.push(v)); }
    }
    db.exec('DROP TABLE IF EXISTS temp.__c_eski');
    if (into) { for (const v of sonuc.values) { db.exec(reverse(`INSERT INTO ${into} ${into_kol} VALUES (${v.map(lit).join(', ')})`, 'tsql', db, {})); } }
    else if (sonuc.columns) R.sets.push(sonuc); else { const bos = ogeler.map(o => { const m = o.match(/\bAS\s+"?(\w+)"?\s*$/i); return m ? m[1] : o.replace(/^(inserted|deleted)\s*\.\s*/i, ''); }); R.sets.push({ columns: bos, values: [] }); }
    return toplam;
  }
  function parseParams(T2, from, to) {
    const out = []; let toks = trimT(T2.slice(from, to)); if (isP(toks[0], '(') && closeP(toks, 0) === toks.length - 1) toks = trimT(toks.slice(1, -1));
    if (!toks.length) return out;
    for (const p of splitTop(toks, ',')) { const P = trimT(p); const ps = P.filter(sigk); if (!ps.length) continue; const eq = P.findIndex(t => isP(t, '=')); const outp = ps.some(t => isW(t, 'OUTPUT', 'OUT')); const typeEnd = eq >= 0 ? eq : (outp ? P.findIndex(t => isW(t, 'OUTPUT', 'OUT')) : P.length); out.push({ name: ps[0].v.toLowerCase(), type: txt(P.slice(P.indexOf(ps[1]) >= 0 ? P.indexOf(ps[1]) : 1, typeEnd)).trim().replace(/^AS\s+/i, ''), def: eq >= 0 ? txt(P.slice(eq + 1)).replace(/\b(OUTPUT|OUT|READONLY)\b/gi, '').trim() : undefined, out: outp }); }
    return out;
  }
  function doCreateProc(S) {
    const sig = S.filter(sigk); let k = 1; if (isW(sig[1], 'OR')) k = 3; const nameI = S.indexOf(sig[k + 1]); let ne = nameI; while (isP(S[nx(S, ne)], '.')) ne = nx(S, nx(S, ne));
    const name = S[ne].v.replace(/^\[|\]$/g, '').toLowerCase(); const D5 = depthAt(S); const asI = S.findIndex((t, z) => { if (z <= ne || !isW(t, 'AS') || D5[z] !== 0) return false; const on = S[pv(S, z)]; return !(on && on.k === 'var'); });
    let paramSon = asI; { const D3 = depthAt(S); for (let z = ne + 1; z < asI; z++) if (D3[z] === 0 && isW(S[z], 'WITH')) { paramSon = z; break; } }
    const params = parseParams(S, ne + 1, paramSon);
    const bodyToks = S.slice(asI + 1);
    env.procs[name] = { params, nodes: parseTsql(splitTsql(bodyToks)) };
    R.messages.push('Komutlar başarıyla tamamlandı. (Prosedür oluşturuldu: ' + S[ne].v + ')');
  }
  function doCreateFunc(S) {
    const sig = S.filter(sigk); let k = 1; if (isW(sig[1], 'OR')) k = 3; const nameI = S.indexOf(sig[k + 1]); let ne = nameI; while (isP(S[nx(S, ne)], '.')) ne = nx(S, nx(S, ne));
    const name = S[ne].v.replace(/^\[|\]$/g, ''); const o = nx(S, ne); const c = closeP(S, o);
    const params = parseParams(S, o, c + 1);
    const ri = S.findIndex((t, z) => z > c && isW(t, 'RETURNS')); const asI = S.findIndex((t, z) => z > ri && isW(t, 'AS') && depthAt(S)[z] === 0);
    const retType = txt(S.slice(nx(S, ri), asI)).replace(/\bWITH\s+\w+/i, '').trim();
    const body = trimT(S.slice(asI + 1));
    { const r1 = nx(S, ri); if (S[r1] && S[r1].k === 'var' && isW(S[nx(S, r1)], 'TABLE')) { const po = nx(S, nx(S, r1)); const pc = closeP(S, po); let b2 = body; const bs2 = b2.filter(sigk); if (isW(bs2[0], 'BEGIN') && isW(bs2[bs2.length - 1], 'END')) b2 = trimT(b2.slice(b2.indexOf(bs2[0]) + 1, b2.lastIndexOf(bs2[bs2.length - 1]))); env.mtvf = env.mtvf || {}; env.mtvf[name.toLowerCase()] = { params, tvar: S[r1].v.toLowerCase(), def: txt(S.slice(po, pc + 1)), nodes: parseTsql(splitTsql(b2)) }; R.messages.push('Komutlar başarıyla tamamlandı. (Çok ifadeli tablo işlevi oluşturuldu: ' + name + ')'); return; } }
    if (/^TABLE$/i.test(retType)) {
      let b = body.filter(() => true); const bs = b.filter(sigk); if (isW(bs[0], 'RETURN')) b = trimT(b.slice(b.indexOf(bs[0]) + 1)); if (isP(b[0], '(') && closeP(b, 0) === b.length - 1 - (isP(b[b.length - 1], ';') ? 1 : 0)) b = b.slice(1, closeP(b, 0));
      env.tvfs[name.toLowerCase()] = { params, body: txt(b).trim().replace(/;\s*$/, '') };
      R.messages.push('Komutlar başarıyla tamamlandı. (Tablo değerli fonksiyon oluşturuldu: ' + name + ')'); return;
    }
    const nodes = parseTsql(splitTsql(body));
    const sqlName = 'udf_' + name.toLowerCase();
    const fn = function () { const args = arguments; const sc2 = { vars: {}, tables: {}, rowcount: 0 }; params.forEach((p, z) => { sc2.vars[p.name] = { type: p.type, v: coerce(p.type, args[z] === undefined ? null : args[z]) }; }); try { execNodes(nodes, sc2, null); } catch (s) { if (s instanceof Signal && s.kind === 'return') return coerce(retType, s.val); throw s; } return null; };
    Object.defineProperty(fn, 'length', { value: params.length });
    db.create_function(sqlName, fn);
    env.funcs[name.toUpperCase()] = { sqlName };
    R.messages.push('Komutlar başarıyla tamamlandı. (Skaler fonksiyon oluşturuldu: dbo.' + name + ')');
  }
  function doCreateTrigger(S, ctx) {
    const sig = S.filter(sigk); let k = 1; if (isW(sig[1], 'OR')) k = 3;
    const nameT = sig[k + 1]; let z = S.indexOf(nameT); while (isP(S[nx(S, z)], '.')) z = nx(S, nx(S, z)); const tname = S[z].v.replace(/^\[|\]$/g, '');
    const onI = S.findIndex((t, q) => q > z && isW(t, 'ON')); let tb = nx(S, onI); while (isP(S[nx(S, tb)], '.')) tb = nx(S, nx(S, tb)); const table = S[tb].v.replace(/^\[|\]$/g, '');
    const asI = S.findIndex((t, q) => q > tb && isW(t, 'AS')); const evs = S.slice(tb + 1, asI).filter(sigk).map(t => t.u);
    const yerine = evs.includes('INSTEAD');
    if (yerine && !execOne(db, `SELECT 1 FROM sqlite_master WHERE type='view' AND name='${table.replace(/'/g, "''")}'`).values.length) throw new DErr('Bu motorda INSTEAD OF yalnız view üzerinde çalışır; gerçek SQL Server tabloda da kabul eder.', 'Tabloda AFTER tetikleyici kullan ya da önce view oluştur.');
    const events = evs.filter(e => ['INSERT', 'UPDATE', 'DELETE'].includes(e));
    let body = trimT(S.slice(asI + 1)); while (body.length && isP(body.filter(sigk).slice(-1)[0], ';')) body = trimT(body.slice(0, body.lastIndexOf(body.filter(sigk).slice(-1)[0]))); const bs = body.filter(sigk); if (isW(bs[0], 'BEGIN') && isW(bs[bs.length - 1], 'END')) body = trimT(body.slice(body.indexOf(bs[0]) + 1, body.lastIndexOf(bs[bs.length - 1])));
    const cols = execOne(db, `SELECT name FROM pragma_table_info('${table}')`).values.map(r => r[0]);
    const pseudo = (which) => '(SELECT ' + cols.map(c => `${which}."${c}" AS "${c}"`).join(', ') + ')';
    const stmts = parseTsql(splitTsql(body)).filter(n => !(n.t === 'noop'));
    if (stmts.some(n => n.t !== 'sql')) throw new DErr('Tetikleyici gövdesinde yalnızca SQL ifadeleri destekleniyor (IF/PRINT gibi akış komutları değil).');
    for (const ev of events) {
      const parts = stmts.map(n => { let s = txt(trimT(n.S)).replace(/;\s*$/, ''); { const dj = revDmlJoin(s, true); if (dj) s = dj.sql; } s = s.replace(/\binserted\b/gi, ev === 'DELETE' ? pseudo('OLD') : pseudo('NEW')).replace(/\bdeleted\b/gi, pseudo('OLD')); return toSqlite(s, ctx); });
      if (yerine) db.exec(`DROP TRIGGER IF EXISTS "__v_${table}_${ev.toLowerCase()}"`);
      const q = `CREATE TRIGGER "${tname}_${ev.toLowerCase()}" ${yerine ? 'INSTEAD OF' : 'AFTER'} ${ev} ON ${table} FOR EACH ROW BEGIN ${parts.join('; ')}; END`;
      R.translated.push(q); db.exec(q);
    }
    R.messages.push('Komutlar başarıyla tamamlandı. (Tetikleyici oluşturuldu: ' + tname + ')');
  }
  function doExec(S0, sc, ctx) {
    let S = trimT(S0.slice(S0.findIndex(t => isW(t, 'EXEC', 'EXECUTE')) + 1)); if (isP(S[S.length - 1], ';')) S = trimT(S.slice(0, -1));
    const sig = S.filter(sigk);
    if (isP(sig[0], '(')) { const v = evalExpr(trimT(S.slice(1, closeP(S, S.indexOf(sig[0])))), sc, ctx); return runBatch(String(v), {}, ctx); }
    let k = 0; let retVar = null; if (sig[0].k === 'var' && isP(sig[1], '=')) { retVar = sig[0].v.toLowerCase(); k = 2; }
    let ni = S.indexOf(sig[k]); let ne = ni; while (isP(S[nx(S, ne)], '.')) ne = nx(S, nx(S, ne));
    const name = S[ne].v.replace(/^\[|\]$/g, '').toLowerCase();
    let argToks = trimT(S.slice(ne + 1)); { const wi2 = argToks.findIndex(t => isW(t, 'WITH')); if (wi2 >= 0 && argToks.slice(wi2 + 1).filter(sigk).every(t => isW(t, 'RECOMPILE'))) argToks = trimT(argToks.slice(0, wi2)); } const args = argToks.length ? splitTop(argToks, ',').map(trimT) : [];
    const parsed = args.map(a => { const as = a.filter(sigk); const outp = as.some(t => isW(t, 'OUTPUT', 'OUT')); let a2 = a.filter(t => !isW(t, 'OUTPUT', 'OUT')); if (as[0] && as[0].k === 'var' && isP(as[1], '=')) { return { name: as[0].v.toLowerCase(), expr: trimT(a2.slice(a2.indexOf(as[1]) + 1)), out: outp }; } return { name: null, expr: trimT(a2), out: outp }; });
    if (name === 'sp_executesql') {
      const sqlText = String(evalExpr(parsed[0].expr, sc, ctx));
      const defs = parsed[1] ? String(evalExpr(parsed[1].expr, sc, ctx)) : '';
      const pdefs = defs ? parseParams(rt(defs), 0, rt(defs).length) : [];
      const vals = {}; pdefs.forEach((p, z) => { const a = parsed.slice(2).find(x => x.name === p.name) || parsed[2 + z]; vals[p.name] = { type: p.type, v: a ? coerce(p.type, evalExpr(a.expr, sc, ctx)) : null }; });
      return runBatch(sqlText, vals, ctx);
    }
    if (name === 'sp_help' || name === 'sp_columns') {
      const t = String(evalExpr(parsed[0].expr, sc, ctx)).replace(/^dbo\./i, '');
      const r = execOne(db, `SELECT name AS Column_name, tsqltype_(type) AS Type, CASE "notnull" WHEN 1 THEN 'no' ELSE 'yes' END AS Nullable, CASE pk WHEN 0 THEN '' ELSE 'PK' END AS [Key] FROM pragma_table_info('${t.replace(/'/g, "''")}')`);
      if (!r || !r.values.length) throw new DErr(`Msg 15009, Level 16: The object '${t}' does not exist in database 'anadolu'.`);
      R.sets.push(r); return;
    }
    if (name === 'sp_rename') {
      const a = parsed.map(p => String(evalExpr(p.expr, sc, ctx)));
      if ((a[2] || '').toUpperCase() === 'COLUMN') { const [tb, col] = a[0].split('.'); db.exec(`ALTER TABLE ${tb} RENAME COLUMN ${col} TO ${a[1]}`); }
      else db.exec(`ALTER TABLE ${a[0]} RENAME TO ${a[1]}`);
      R.messages.push('Uyarı: Bir nesne adının herhangi bir parçasını değiştirmek betikleri ve saklı yordamları bozabilir.'); return;
    }
    if (name === 'sp_helpindex') {
      const t = String(evalExpr(parsed[0].expr, sc, ctx)).replace(/^dbo\./i, '').replace(/'/g, "''");
      const r = execOne(db, `SELECT il.name AS index_name, CASE WHEN il."unique" = 1 THEN 'nonclustered, unique' ELSE 'nonclustered' END AS index_description, (SELECT group_concat(ii.name, ', ') FROM pragma_index_info(il.name) ii) AS index_keys FROM pragma_index_list('${t}') il WHERE il.origin = 'c'`);
      if (!r || !r.values.length) { R.messages.push(`The object '${t}' does not have any indexes, or you do not have permissions.`); return; }
      R.sets.push(r); return;
    }
    if (name === 'sp_tables') { R.sets.push(execOne(db, "SELECT 'anadolu' AS TABLE_QUALIFIER, 'dbo' AS TABLE_OWNER, name AS TABLE_NAME, ascii_upper_(type) AS TABLE_TYPE FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")); return; }
    const pr = env.procs[name];
    if (!pr) throw new DErr(`Msg 2812, Level 16: Could not find stored procedure '${S[ne].v}'.`, 'Prosedürü önce CREATE PROCEDURE ile aynı çalıştırmada oluştur.');
    const sc2 = { vars: {}, tables: Object.assign({}, sc.tables), rowcount: 0 };
    pr.params.forEach((p, z) => { const a = parsed.find(x => x.name === p.name) || (parsed[z] && !parsed[z].name ? parsed[z] : null); let v = null; if (a) v = evalExpr(a.expr, sc, ctx); else if (p.def !== undefined) v = evalExpr(rt(p.def), sc, ctx); else throw new DErr(`Msg 201, Level 16: Procedure or function '${S[ne].v}' expects parameter '${p.name}', which was not supplied.`); sc2.vars[p.name] = { type: p.type, v: coerce(p.type, v) }; });
    let ret = 0; env.nest = (env.nest || 0) + 1;
    if (env.nest > 32) { env.nest = 0; throw new DErr('Msg 217, Level 16: Maximum stored procedure, function, trigger, or view nesting level exceeded (limit 32).', 'Yordam kendini ya da çağıranını durmadan çağırıyor.'); }
    try { execNodes(pr.nodes, sc2, null); } catch (s) { if (s instanceof Signal && s.kind === 'return') ret = s.val; else throw s; } finally { if (env.nest > 0) env.nest--; }
    pr.params.forEach((p, z) => { if (!p.out) return; const a = parsed.find(x => x.name === p.name) || (parsed[z] && !parsed[z].name ? parsed[z] : null); if (a && a.out) { const vt = a.expr.find(sigk); if (vt && vt.k === 'var') sc.vars[vt.v.toLowerCase()].v = sc2.vars[p.name].v; } });
    if (retVar) sc.vars[retVar].v = ret;
  }
  function doCursor(kind, S0, sc, ctx) {
    let S = trimT(S0); if (isP(S[S.length - 1], ';')) S = trimT(S.slice(0, -1));
    const sig = S.filter(sigk); env.cursors = env.cursors || {};
    let k = 1, dir = 'NEXT', n = null;
    if (kind === 'cfetch') {
      if (isW(sig[1], 'NEXT', 'PRIOR', 'FIRST', 'LAST')) { dir = sig[1].u; k = 2; }
      else if (isW(sig[1], 'ABSOLUTE', 'RELATIVE')) { dir = sig[1].u; const ve = sig[2]; n = Number(ve.k === 'var' ? (sc.vars[ve.v.toLowerCase()] || {}).v : ve.v); k = 3; }
      if (isW(sig[k], 'FROM')) k++;
    }
    if (isW(sig[k], 'GLOBAL')) k++;
    const ct = sig[k]; if (!ct) throw new DErr('İmleç adı bekleniyordu.');
    const nm = ct.v.replace(/^\[|\]$/g, '').toLowerCase(); const c = env.cursors[nm];
    if (!c) throw new DErr(`Msg 16916, Level 16: A cursor with the name '${ct.v}' does not exist.`, 'İmleci önce DECLARE ad CURSOR FOR SELECT ... ile tanımla.');
    if (kind === 'copen') {
      if (c.rows) throw new DErr('Msg 16905, Level 16: The cursor is already open.');
      const q = toSqlite(subst(c.q, sc, ctx), ctx); R.translated.push(q);
      const r = execOne(db, q); c.rows = r ? r.values : []; c.cols = r ? r.columns : []; c.pos = -1; env.cursorRows = c.rows.length; return;
    }
    if (kind === 'cdealloc') { delete env.cursors[nm]; return; }
    if (!c.rows) throw new DErr('Msg 16917, Level 16: Cursor is not open.', 'FETCH/CLOSE öncesinde OPEN ' + ct.v + ' çalıştır.');
    if (kind === 'cclose') { c.rows = null; return; }
    if (dir !== 'NEXT' && !c.scroll) throw new DErr(`Msg 16911, Level 16: fetch: The fetch type ${dir} cannot be used with forward only cursors.`, 'Bu yönler için imleci SCROLL veya STATIC olarak tanımla.');
    const L = c.rows.length;
    if (dir === 'NEXT') c.pos = Math.min(c.pos + 1, L); else if (dir === 'PRIOR') c.pos = Math.max(c.pos - 1, -1); else if (dir === 'FIRST') c.pos = L ? 0 : -1; else if (dir === 'LAST') c.pos = L - 1; else if (dir === 'ABSOLUTE') c.pos = n > 0 ? n - 1 : L + n; else if (dir === 'RELATIVE') c.pos = c.pos + n;
    const ok = c.pos >= 0 && c.pos < L; env.fetchStatus = ok ? 0 : -1;
    const ii = S.findIndex(t => isW(t, 'INTO'));
    if (ii >= 0) {
      const vs = splitTop(trimT(S.slice(ii + 1)), ',').map(x => x.find(sigk));
      if (ok && vs.length !== c.cols.length) throw new DErr('Msg 16924, Level 16: Cursorfetch: The number of variables declared in the INTO list must match that of selected columns.');
      if (ok) vs.forEach((vt, z) => { const vn = vt.v.toLowerCase(); if (!(vn in sc.vars)) throw new DErr(`Msg 137, Level 15: Must declare the scalar variable "${vt.v}".`); sc.vars[vn].v = coerce(sc.vars[vn].type, c.rows[c.pos][z]); });
    } else if (ok) R.sets.push({ columns: c.cols.slice(), values: [c.rows[c.pos].slice()] });
  }
  function runBatch(text, vars, ctx) {
    const sc2 = { vars: Object.assign({}, vars), tables: {}, rowcount: 0 };
    const nodes2 = parseTsql(splitTsql(tokenize(text)));
    try { execNodes(nodes2, sc2, ctx); } catch (s) { if (!(s instanceof Signal)) throw s; }
  }
}
function errOut(e, d) { if (e instanceof Signal) return null; if (e && e.tsql) return { message: `Msg ${e.tsql.number}, Level ${e.tsql.severity || 16}, State 1: ${e.tsql.message}`, hint: '' }; return friendly(e, d); }

function seqDdl(text, env, d) {
  const s = String(text).replace(/^(\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, '').replace(/;\s*$/, '').trim(); let m;
  env.seqs = env.seqs || {};
  const okMsg = d === 'tsql' ? 'Komutlar başarıyla tamamlandı.' : d === 'pg' ? 'CREATE SEQUENCE' : 'Sequence created.';
  if ((m = s.match(/^CREATE\s+SEQUENCE\s+(IF\s+NOT\s+EXISTS\s+)?(?:\w+\s*\.\s*)?["\[]?(\w+)["\]]?([\s\S]*)$/i))) {
    const nm = m[2].toLowerCase(), o = m[3];
    if (env.seqs[nm]) { if (m[1]) return 'skip'; throw new DErr(d === 'tsql' ? `Msg 2714, Level 16: There is already an object named '${m[2]}' in the database.` : d === 'pg' ? `ERROR: relation "${nm}" already exists` : 'ORA-00955: name is already used by an existing object'); }
    const num = re => { const x = o.match(re); return x ? Number(x[1]) : null; };
    const inc = num(/\bINCREMENT\s+(?:BY\s+)?(-?\d+)/i) ?? 1;
    const typ = ((o.match(/\bAS\s+(\w+)/i) || [])[1] || 'BIGINT').toUpperCase();
    const tmin = { TINYINT: 0, SMALLINT: -32768, INT: -2147483648, INTEGER: -2147483648, BIGINT: -9223372036854775808 }[typ];
    const tmax = { TINYINT: 255, SMALLINT: 32767, INT: 2147483647, INTEGER: 2147483647 }[typ] ?? null;
    const min = num(/\bMINVALUE\s+(-?\d+)/i) ?? (d === 'tsql' ? (tmin ?? null) : (inc > 0 ? 1 : null));
    const max = num(/\bMAXVALUE\s+(-?\d+)/i) ?? (d === 'tsql' ? tmax : null);
    let start = num(/\bSTART\s+(?:WITH\s+)?(-?\d+)/i); let warn = '';
    if (start === null) { start = inc > 0 ? (min ?? 1) : (max ?? -1); if (d === 'tsql') warn = `\nNot: START WITH yazılmadığı için sıra ${typ} tipinin en küçük değerinden (${start}) başlar. Gerçek projelerde START WITH 1 yazmayı unutma.`; }
    env.seqs[nm] = { start, inc, min, max, cycle: /\bCYCLE\b/i.test(o) && !/\bNO\s*CYCLE\b/i.test(o), cur: null };
    return okMsg + warn;
  }
  if ((m = s.match(/^DROP\s+SEQUENCE\s+(IF\s+EXISTS\s+)?(?:\w+\s*\.\s*)?["\[]?(\w+)["\]]?$/i))) {
    const nm = m[2].toLowerCase(); if (!env.seqs[nm]) { if (m[1]) return 'skip'; throw new DErr(d === 'tsql' ? `Msg 3701, Level 11: Cannot drop the sequence '${m[2]}', because it does not exist or you do not have permission.` : d === 'pg' ? `ERROR: sequence "${nm}" does not exist` : 'ORA-02289: sequence does not exist'); }
    delete env.seqs[nm]; return d === 'tsql' ? okMsg : d === 'pg' ? 'DROP SEQUENCE' : 'Sequence dropped.';
  }
  if ((m = s.match(/^ALTER\s+SEQUENCE\s+(?:\w+\s*\.\s*)?["\[]?(\w+)["\]]?\s+RESTART(?:\s+(?:WITH\s+)?(-?\d+))?/i))) {
    const q = env.seqs[m[1].toLowerCase()]; if (!q) throw new DErr(d === 'tsql' ? `Msg 15151: Cannot find the object '${m[1]}'.` : 'sequence does not exist');
    if (m[2] !== undefined) q.start = Number(m[2]); q.cur = null; return d === 'tsql' ? okMsg : d === 'pg' ? 'ALTER SEQUENCE' : 'Sequence altered.';
  }
  return null;
}
function bindSeq(db, env, d) {
  const get = n => { const s = env.seqs[String(n).toLowerCase().replace(/^.*\./, '')]; if (!s) fnErr(d === 'tsql' ? `Msg 208, Level 16: Invalid object name '${n}'.` : d === 'pg' ? `ERROR: relation "${n}" does not exist` : d === 'oracle' ? 'ORA-02289: sequence does not exist' : 'no such sequence: ' + n); return s; };
  db.create_function('seq_next_', n => { const s = get(n); let v = s.cur === null ? s.start : s.cur + s.inc; if ((s.max !== null && v > s.max) || (s.min !== null && v < s.min)) { if (!s.cycle) return fnErr(d === 'tsql' ? `Msg 11728, Level 16: The sequence object '${n}' has reached its minimum or maximum value. Restart the sequence object to allow new values to be generated.` : d === 'pg' ? `ERROR: nextval: reached maximum value of sequence "${n}"` : `ORA-08004: sequence ${String(n).toUpperCase()}.NEXTVAL exceeds MAXVALUE and cannot be instantiated`); v = s.inc > 0 ? s.min : s.max; } s.cur = v; return v; });
  db.create_function('seq_curr_', n => { const s = get(n); if (s.cur === null) return fnErr(d === 'pg' ? `ERROR: currval of sequence "${n}" is not yet defined in this session` : `ORA-08002: sequence ${String(n).toUpperCase()}.CURRVAL is not yet defined in this session`); return s.cur; });
  db.create_function('seq_set_', (n, v) => { const s = get(n); s.cur = Number(v); return s.cur; });
}
/* Türkçe klavye: noktalı İ ya da noktasız ı içeren SQL sözcüğü ve kıvrık tırnak. Yalnız hata olduğunda açıklar, sorguyu değiştirmez. */
const TR_SOZ = new Set(('SELECT DISTINCT LIMIT OFFSET WHERE IN LIKE ILIKE BETWEEN IS NULL INNER JOIN LEFT RIGHT FULL OUTER CROSS UNION INTERSECT EXCEPT MINUS WITH RECURSIVE PARTITION OVER WINDOW INSERT INTO DELETE UPDATE CREATE DROP ALTER TABLE VIEW INDEX PRIMARY FOREIGN UNIQUE CHECK DEFAULT VALUES EXISTS HAVING TIES FIRST ROWS ORDER GROUP BY ASC DESC CASE WHEN THEN ELSE END AND OR NOT ON AS SET BEGIN COMMIT ROLLBACK TRIGGER PROCEDURE FUNCTION DECLARE PRINT IIF ISNULL IFNULL NVL COALESCE NULLIF MIN MAX COUNT SUM AVG CAST CONVERT SUBSTR SUBSTRING INSTR CHARINDEX TRIM LTRIM RTRIM REPLACE LENGTH LEN ROUND ROW_NUMBER RANK DENSE_RANK NTILE LAG LEAD FIRST_VALUE LAST_VALUE STRING_AGG GROUP_CONCAT DATEDIFF DATEADD DATEPART DATE_TRUNC EXTRACT STRFTIME JULIANDAY GETDATE TOP FETCH').split(' '));
function turkceIpucu(sql) {
  const duz = String(sql || '').replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''").replace(/"[^"]*"/g, '""');
  if (/[“”‘’]/.test(duz)) return 'Kıvrık tırnak (“ ” ‘ ’) SQL\'de geçmez. Tırnakları klavyedeki düz tek tırnakla yeniden yaz: \'Kitap\'. Telefon klavyesi kıvrık tırnak üretebilir.';
  const sutun = new Set(); const CM = root.SQLP_COLMETA || {}; for (const t of Object.keys(CM)) { sutun.add(t); for (const c of CM[t]) sutun.add(c[0]); }
  for (const w of duz.match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []) {
    if (!/[İı]/.test(w)) continue;
    const dogru = w.replace(/İ/g, 'I').replace(/ı/g, 'i');
    if (TR_SOZ.has(dogru.toUpperCase()) || sutun.has(dogru.toLowerCase())) return 'Türkçe klavye: ' + w + ' değil ' + dogru + ' yaz. SQL sözcüklerinde noktalı İ ve noktasız ı tanınmaz. Büyük I için ı tuşuna Shift ile bas.';
  }
  return '';
}
function tsqlUniqueCheck(db, q) { const um = q.match(/^\s*CREATE\s+UNIQUE\s+INDEX\s+\[?(\w+)\]?\s+ON\s+\[?(\w+)\]?\s*\(([^)]*)\)\s*(WHERE\b[\s\S]*)?;?\s*$/i); if (um && !um[4]) { const cols = um[3].split(',').map(x => x.trim().replace(/\s+(ASC|DESC)$/i, '')); const dup = execOne(db, `SELECT ${cols.join(', ')} FROM ${um[2]} GROUP BY ${cols.join(', ')} HAVING COUNT(*) > 1 LIMIT 1`); if (dup && dup.values.length) throw new DErr(`Msg 1505, Level 16, State 1: The CREATE UNIQUE INDEX statement terminated because a duplicate key was found for the object name 'dbo.${um[2]}' and the index name '${um[1]}'. The duplicate key value is (${dup.values[0].map(v => v === null ? '<NULL>' : v).join(', ')}).`, 'SQL Server benzersiz indekste NULL\'u da bir değer sayar: iki NULL çakışır. NULL\'ları dışarıda bırakmak için süzülmüş indeks yaz: CREATE UNIQUE INDEX ... WHERE sütun IS NOT NULL.'); }}
function runDialect(db, sql, d, opt) {
  opt = opt || {}; tavgCut = false; COLL_DB = db; SIFIR_ILETI = SIFIR[d] || null; SIFIR_NOT = false;
  const env0 = opt.env || (opt.env = { procs: {}, funcs: {}, tvfs: {}, tran: 0, nocount: false }); env0.seqs = env0.seqs || {}; env0.fetchStatus = -1;
  if (d !== 'sqlite') bindSeq(db, env0, d);
  if (d === 'oracle') oracleBlankToNull(db);
  LINT_DB = db;
  /* Yabancı anahtar: veri setleri bozulmasın diye kapalı. Çalıştırma kendi tablosunda FK tanımlıyorsa o çalıştırma boyunca açılır. */
  if (d !== 'bq' && /\bCREATE\s+TABLE\b/i.test(sql) && /\b(FOREIGN\s+KEY|REFERENCES)\b/i.test(sql)) { try { db.run('PRAGMA foreign_keys=ON'); } catch (e) { /* yok */ } }
  /* LIKE: PostgreSQL, Oracle ve BigQuery'de büyük/küçük harf duyarlıdır */
  try { db.run('PRAGMA case_sensitive_like=' + (d === 'pg' || d === 'oracle' || d === 'bq' ? 'ON' : 'OFF')); } catch (e) { /* yok */ }
  const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
  const res = { sets: [], messages: [], changes: 0, translated: [], d };
  try {
    if (d === 'tsql') {
      { const dk = desteksizKomut(sql, d); if (dk) throw dk; }
      COLL_RAW.clear();
      const r = tsqlRunChecked(db, (TSQL_COLL && !collInfo(TSQL_COLL).tr) ? latinLiterals(sql) : sql, opt);
      if (r && r.translated) r.translated = r.translated.map(q => COLL_RAW.get(q) || q); // plan ve gösterim harmanlama sarmalayıcısız sorguyu kullanır
      Object.assign(res, r);
    } else {
      const le = lint(sql, d); if (le) throw le;
      const parts = splitSemis(sql);
      let autoTx = false;
      const hd = p => p.replace(/^(\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, '');
      if (d === 'oracle' && parts.some(p => /^(INSERT|UPDATE|DELETE|MERGE)\b/i.test(hd(p))) && parts.some(p => /^(ROLLBACK|COMMIT)\b/i.test(hd(p)))) { db.exec('BEGIN TRANSACTION'); autoTx = true; }
      for (const p0 of parts) {
        const p = hd(p0);
        if (autoTx && /^\s*(CREATE|DROP|ALTER|TRUNCATE)\b/i.test(p)) { db.exec('COMMIT'); }
        if (d === 'oracle' && /^\s*ROLLBACK\s+TO\s+(SAVEPOINT\s+)?\w+/i.test(p)) { const sp = p.trim().match(/^ROLLBACK\s+TO\s+(?:SAVEPOINT\s+)?(\w+)/i)[1]; if (autoTx) db.exec('ROLLBACK TO ' + sp); continue; }
        if (d === 'oracle' && /^\s*(COMMIT|ROLLBACK)\b/i.test(p)) { if (autoTx) { db.exec(p.trim().split(/\s+/)[0].toUpperCase()); db.exec('BEGIN TRANSACTION'); } continue; }
        if (d !== 'sqlite' && d !== 'bq' && /^SET\s+TRANSACTION\b/i.test(p)) continue;
        if (d === 'pg' && /^\s*(CREATE|DROP)\s+EXTENSION\b/i.test(p)) { res.messages.push(/^\s*CREATE/i.test(p) ? 'CREATE EXTENSION' : 'DROP EXTENSION'); continue; } // eklenti işlevleri (fuzzystrmatch, pgcrypto) motorda hazır
        if (d !== 'sqlite' && /^(CREATE|DROP|ALTER)\s+SEQUENCE\b/i.test(p)) { const msg = seqDdl(p, env0, d); if (msg && msg !== 'skip') res.messages.push(msg); continue; }
        if (d === 'bq' && /^CREATE\s+OR\s+REPLACE/i.test(p)) { const m = p.match(/^CREATE\s+OR\s+REPLACE\s+(TEMP\s+|TEMPORARY\s+)?(TABLE|VIEW)\s+(`[^`]+`|[\w.]+)/i); if (m) { const nm = m[3].replace(/`/g, '').split('.').pop(); db.exec(`DROP ${m[2].toUpperCase()} IF EXISTS "${nm}"`); } }
        if ((d === 'oracle' || d === 'bq') && /^MERGE\b/i.test(p)) { let n = 0; const adm0 = mergeToSql(p); if (adm0.kontrol) { const k0 = execOne(db, reverse(adm0.kontrol, d, db)); if (k0 && k0.values.length) throw new DErr(d === 'oracle' ? 'ORA-30926: unable to get a stable set of rows in the source tables' : 'UPDATE/MERGE must match at most one source row for each target row', 'Kaynakta aynı anahtar birden çok kez var. Önce kaynağı tekilleştir.'); } for (const m0 of adm0) { const qq = reverse(m0, d, db); res.translated.push(qq); db.exec(qq); n += db.getRowsModified(); } res.messages.push(`(${n} satır birleştirildi)`); continue; }
        const va = (d === 'pg' || d === 'mysql' || d === 'oracle') ? viewAyikla(p) : { sql: p, check: false };
        const q = reverse(va.sql, d, db); res.translated.push(q);
        const vm = d !== 'sqlite' && d !== 'bq' && viewMi(db, q); const on0 = vm ? toplamDegisen(db) : 0;
        const snap = (d === 'pg' || d === 'oracle') ? updSnapshot(q) : null; if (snap) { try { db.exec('DROP TABLE IF EXISTS temp.__kx_snap'); db.exec(snap.pre); } catch (e) { /* yok say */ } }
        const r = execOne(db, (d === 'mysql' || d === 'pg') && COLL_D[d] ? collateSql(snap ? snap.sql : q, d) : (snap ? snap.sql : q));
        if (snap) { try { db.exec('DROP TABLE IF EXISTS temp.__kx_snap'); } catch (e) { /* yok say */ } }
        if (r) { if (d === 'mysql') Object.defineProperty(r, '_src', { value: va.sql, enumerable: false }); res.sets.push(r); }
        if ((d === 'pg' || d === 'mysql' || d === 'oracle') && /^\s*CREATE\s+VIEW\b/i.test(q)) viewTetik(db, q, va.check);
        if (vm) { const n = toplamDegisen(db) - on0; res.changes += n; res.messages.push(`(${n} satır etkilendi)`); }
        else if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(q)) { const n = db.getRowsModified(); res.changes += n; res.messages.push(`(${n} satır etkilendi)`); }
        if (autoTx && /^\s*(CREATE|DROP|ALTER)\b/i.test(p)) db.exec('BEGIN TRANSACTION');
      }
      if (autoTx) { try { db.exec('COMMIT'); } catch (er) { /* yok */ } }
    }
    if (d === 'tsql') { const L = lintTsqlPost(sql); if (L) throw L; }
  } catch (e) {
    const f = errOut(e, d); if (f) { res.error = f.message; res.hint = f.hint; }
    if (res.error) { const tr = turkceIpucu(sql); if (tr) res.hint = tr; }
    env0.doomed = false; env0.nest = 0;
    if (d !== 'sqlite' && res.error) { /* yarım kalan işlemi kapat */ try { db.exec('ROLLBACK'); } catch (er) { /* yok */ } }
  }
  res.ms = Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0);
  if (d !== 'sqlite') { const uy = etkisizUyari(sql); if (uy.length) res.uyari = uy; }
  if (d === 'tsql' && tavgCut && !res.error) res.not = ['Tamsayı bir ifadenin AVG sonucu SQL Server\'da tamsayıdır; kesirli kısım atılır (ör. 5,95 yerine 5). Ondalıklı ortalama için AVG(1.0 * ifade) ya da AVG(CAST(ifade AS DECIMAL(10,2))) yaz.'];
  if (SIFIR_NOT && !res.error) res.not = (res.not || []).concat(['En az bir satırda bölen 0: sonuç burada NULL gösterildi. ' + (d === 'pg' ? 'PostgreSQL' : d === 'oracle' ? 'Oracle' : 'SQL Server') + ' o satırı hesaplarsa sıfıra bölme hatası verir. Paydayı NULLIF(payda, 0) ile koru.']);
  headerize(res.sets, d);
  return res;
}
function lintTsqlPost() { return null; }
/* Oracle boş metni ('') NULL olarak saklar: örnek verideki boş metinleri bir kez NULL'a çevir */
function oracleBlankToNull(db) {
  if (db.__oraBlank) return; db.__oraBlank = true;
  try {
    const tabs = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    for (const [t] of (tabs[0] ? tabs[0].values : [])) {
      const cols = db.exec('PRAGMA table_info("' + t + '")');
      for (const c of (cols[0] ? cols[0].values : [])) {
        if (c[3]) continue; /* NOT NULL sütunlara dokunma */
        try { db.exec('UPDATE "' + t + '" SET "' + c[1] + '" = NULL WHERE "' + c[1] + '" = \'\''); } catch (er) { /* yok say */ }
      }
    }
  } catch (er) { /* yok say */ }
}

/* T-SQL modunda ön denetim (yorumlayıcıdan önce) */
const _tsqlRun = tsqlRun;
function tsqlRunChecked(db, sql, opt) { const le = lint(sql, 'tsql'); if (le) throw le; return _tsqlRun(db, sql, opt); }

/* ------------------------------------------------------------------ SQLite'a eklenen yardımcı fonksiyonlar */
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function pd(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?/))) return { y: +m[1], mo: +m[2], d: +m[3], H: +(m[4] || 0), Mi: +(m[5] || 0), S: +(m[6] || 0), t: !!m[4] };
  if ((m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/))) return { y: +m[3], mo: +m[2], d: +m[1], H: 0, Mi: 0, S: 0, t: false };
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return { y: +m[1], mo: +m[2], d: +m[3], H: 0, Mi: 0, S: 0, t: false };
  return null;
}
const p2 = n => String(n).padStart(2, '0');
const D = p => new Date(Date.UTC(p.y, p.mo - 1, p.d, p.H, p.Mi, p.S));
const fmtD = (dt, t) => dt.getUTCFullYear() + '-' + p2(dt.getUTCMonth() + 1) + '-' + p2(dt.getUTCDate()) + (t ? ' ' + p2(dt.getUTCHours()) + ':' + p2(dt.getUTCMinutes()) + ':' + p2(dt.getUTCSeconds()) : '');
const dayNum = p => Math.floor(Date.UTC(p.y, p.mo - 1, p.d) / 86400000);
function addMonths(p, n) { const tot = p.y * 12 + (p.mo - 1) + n; const y = Math.floor(tot / 12), mo = tot - y * 12 + 1; const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return Object.assign({}, p, { y, mo, d: Math.min(p.d, last) }); }
function dateadd(pt, n, v) {
  const p = pd(v); if (!p || n === null) return null; n = Math.trunc(Number(n));
  let r;
  switch (pt) {
    case 'year': r = addMonths(p, 12 * n); break; case 'quarter': r = addMonths(p, 3 * n); break; case 'month': r = addMonths(p, n); break;
    case 'week': r = D(p); r = new Date(r.getTime() + 7 * n * 86400000); return fmtD(r, p.t);
    case 'day': case 'dayofyear': case 'weekday': r = new Date(D(p).getTime() + n * 86400000); return fmtD(r, p.t);
    case 'hour': return fmtD(new Date(D(p).getTime() + n * 3600000), true);
    case 'minute': return fmtD(new Date(D(p).getTime() + n * 60000), true);
    case 'second': return fmtD(new Date(D(p).getTime() + n * 1000), true);
    default: return null;
  }
  return fmtD(D(r), p.t);
}
function datediff(pt, a, b) {
  const A = pd(a), B = pd(b); if (!A || !B) return null;
  switch (pt) {
    case 'year': return B.y - A.y;
    case 'quarter': return (B.y * 4 + Math.floor((B.mo - 1) / 3)) - (A.y * 4 + Math.floor((A.mo - 1) / 3));
    case 'month': return (B.y * 12 + B.mo) - (A.y * 12 + A.mo);
    case 'day': case 'dayofyear': case 'weekday': return dayNum(B) - dayNum(A);
    case 'week': return Math.floor((dayNum(B) + 4) / 7) - Math.floor((dayNum(A) + 4) / 7);
    case 'hour': return Math.floor(D(B).getTime() / 3600000) - Math.floor(D(A).getTime() / 3600000);
    case 'minute': return Math.floor(D(B).getTime() / 60000) - Math.floor(D(A).getTime() / 60000);
    case 'second': return Math.round((D(B).getTime() - D(A).getTime()) / 1000);
  }
  return null;
}
/* MySQL TIMESTAMPDIFF: tam birim sayısı (sıfıra doğru kesilir); ay/yıl tam ay sayar. SQL Server DATEDIFF ise sınır sayar. */
function mysqlTsDiff(pt, a, b) {
  const A = pd(a), B = pd(b); if (!A || !B) return null;
  const ta = D(A).getTime(), tb = D(B).getTime(), ms = tb - ta;
  const per = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000 }[pt];
  if (per) return Math.trunc(ms / per);
  if (pt === 'month' || pt === 'quarter' || pt === 'year') {
    const da = D(A), db = D(B);
    let m = (db.getUTCFullYear() * 12 + db.getUTCMonth()) - (da.getUTCFullYear() * 12 + da.getUTCMonth());
    const rest = x => ((x.getUTCDate() * 24 + x.getUTCHours()) * 60 + x.getUTCMinutes()) * 60000 + x.getUTCSeconds() * 1000 + x.getUTCMilliseconds();
    if (m > 0 && rest(db) < rest(da)) m--; else if (m < 0 && rest(db) > rest(da)) m++;
    return pt === 'month' ? m : pt === 'quarter' ? Math.trunc(m / 3) : Math.trunc(m / 12);
  }
  return datediff(pt, a, b);
}
function datepart(pt, v) {
  const p = pd(v); if (!p) return null; const dt = D(p);
  const doy = dayNum(p) - dayNum({ y: p.y, mo: 1, d: 1 }) + 1; const dow = dt.getUTCDay();
  switch (pt) {
    case 'year': return p.y; case 'quarter': return Math.floor((p.mo - 1) / 3) + 1; case 'month': return p.mo; case 'day': return p.d;
    case 'dayofyear': return doy; case 'weekday': return dow + 1; case 'dow': return dow; case 'isodow': return dow === 0 ? 7 : dow;
    case 'week': { const j1 = new Date(Date.UTC(p.y, 0, 1)).getUTCDay(); return Math.floor((doy - 1 + j1) / 7) + 1; }
    case 'isoyear': { const t = new Date(Date.UTC(p.y, p.mo - 1, p.d)); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3); return t.getUTCFullYear(); }
    case 'isoweek': { const t = new Date(Date.UTC(p.y, p.mo - 1, p.d)); const dn = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dn + 3); const fy = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - fy) / 86400000 - 3 + ((fy.getUTCDay() + 6) % 7)) / 7); }
    case 'hour': return p.H; case 'minute': return p.Mi; case 'second': return p.S;
  }
  return null;
}
function datetrunc(pt, v) {
  const p = pd(v); if (!p) return null; pt = part(pt);
  switch (pt) {
    case 'year': return `${p.y}-01-01`; case 'quarter': return `${p.y}-${p2(Math.floor((p.mo - 1) / 3) * 3 + 1)}-01`; case 'month': return `${p.y}-${p2(p.mo)}-01`;
    case 'week': { const dt = D(Object.assign({}, p, { H: 0, Mi: 0, S: 0 })); return fmtD(new Date(dt.getTime() - dt.getUTCDay() * 86400000), false); }
    case 'isoweek': { const dt = D(Object.assign({}, p, { H: 0, Mi: 0, S: 0 })); return fmtD(new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 86400000), false); } /* pazartesi */
    case 'day': return `${p.y}-${p2(p.mo)}-${p2(p.d)}`;
    case 'hour': return `${p.y}-${p2(p.mo)}-${p2(p.d)} ${p2(p.H)}:00:00`;
  }
  return v;
}
const INTL = {};
function intlF(loc, kind, style) { const k = loc + kind + style; return INTL[k] || (INTL[k] = new Intl.DateTimeFormat(loc, { [kind]: style, timeZone: 'UTC' })); }
function dnetFormat(v, f, culture) {
  if (v === null || v === undefined || f === null) return null;
  const p = pd(v); const num = typeof v === 'number' || (/^-?\d+(\.\d+)?$/.test(String(v)) && !p);
  const loc = culture || 'en-US';
  if (num || /^[NCPFD]\d*$/i.test(f)) {
    const n = Number(v); const m = f.match(/^([NCPFD])(\d*)$/i);
    if (m) { const k = m[2] === '' ? (m[1].toUpperCase() === 'D' ? 0 : 2) : +m[2]; const L = m[1].toUpperCase(); if (L === 'N') return n.toLocaleString(loc, { minimumFractionDigits: k, maximumFractionDigits: k }); if (L === 'F') return n.toFixed(k); if (L === 'D') return String(Math.trunc(n)).padStart(k, '0'); if (L === 'P') return (n * 100).toLocaleString(loc, { minimumFractionDigits: k, maximumFractionDigits: k }) + (loc.startsWith('tr') ? ' %' : '%').replace(' %', '%'); if (L === 'C') return n.toLocaleString(loc, { style: 'currency', currency: loc.startsWith('tr') ? 'TRY' : 'USD', minimumFractionDigits: k, maximumFractionDigits: k }); }
    const dec = (f.split('.')[1] || '').replace(/[^0#]/g, '').length; const grp = /,/.test(f.split('.')[0]);
    return grp ? n.toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec }) : n.toFixed(dec);
  }
  if (!p) return String(v);
  const dt = D(p);
  const mname = (style) => intlF(loc, 'month', style).format(dt);
  const dname = (style) => intlF(loc, 'weekday', style).format(dt);
  const F = { yyyy: () => p.y, yy: () => String(p.y).slice(2), MMMM: () => mname('long'), MMM: () => mname('short'), MM: () => p2(p.mo), M: () => p.mo, dddd: () => dname('long'), ddd: () => dname('short'), dd: () => p2(p.d), d: () => p.d, HH: () => p2(p.H), H: () => p.H, hh: () => p2((p.H % 12) || 12), h: () => (p.H % 12) || 12, mm: () => p2(p.Mi), ss: () => p2(p.S), tt: () => p.H < 12 ? 'AM' : 'PM' };
  return f.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|ss|tt/g, t => F[t]());
}
/* Oracle TRUNC(tarih, birim) */
function tarihKirp(v, ff) {
  if (/^(MM|MONTH|MON|RM)$/.test(ff)) return datetrunc('month', v); if (/^(SYYYY|YYYY|YEAR|YYY|YY|Y)$/.test(ff)) return datetrunc('year', v); if (ff === 'Q') return datetrunc('quarter', v);
  if (ff === 'IW') return datetrunc('isoweek', v); /* ISO haftası pazartesi başlar (kesit-5-03) */ if (/^(DAY|DY|D)$/.test(ff)) return datetrunc('week', v);
  const p = pd(v), g = n => fmtD(new Date(Date.UTC(p.y, p.mo - 1, p.d - n)), false); if (ff === 'WW') return g((datepart('dayofyear', v) - 1) % 7); if (ff === 'W') return g((p.d - 1) % 7);
  if (/^(HH|HH12|HH24)$/.test(ff)) return fmtD(new Date(Date.UTC(p.y, p.mo - 1, p.d, p.H)), true); if (ff === 'MI') return fmtD(new Date(Date.UTC(p.y, p.mo - 1, p.d, p.H, p.Mi)), true);
  return datetrunc('day', v);
}
/* TO_DATE / TO_TIMESTAMP (Oracle, PostgreSQL): metin, verilen biçime göre okunur. Eskiden biçim yok sayılıyordu: '05.03.2024 08:00' NULL, 'MM/DD/YYYY' gün ile ay yer değiştirmiş çıkıyordu */
const TARIH_BICIM = new Map();
function bicimCoz(f) {
  let c = TARIH_BICIM.get(f); if (c !== undefined) return c; const E = []; let s = f.replace(/^(FX|FM)+/i, ''), m;
  while (s) { if ((m = s.match(/^(SYYYY|IYYY|YYYY|RRRR|YY|RR|IW|ID|MONTH|MON|MM|DDD|DD|HH24|HH12|HH|MI|SS|A\.M\.|P\.M\.|AM|PM|US|MS|FF\d?)/i))) E.push(m[1].toUpperCase()); else if ((m = s.match(/^"([^"]*)"/))) E.push({ l: m[1] }); else if ((m = s.match(/^FM/i))) { /* yok */ } else if ((m = s.match(/^[^A-Za-z0-9]/))) E.push({ a: 1 }); else { E.length = 0; break; } s = s.slice(m[0].length); }
  c = E.length ? E : null; if (TARIH_BICIM.size > 200) TARIH_BICIM.clear(); TARIH_BICIM.set(f, c); return c;
}
function bicimTarih(v, f, d, ts) {
  if (v === null || v === undefined || f === null || f === undefined) return null; const ora = d === 'oracle', E = bicimCoz(String(f)); if (!E) { const q = pd(v); return q ? fmtD(D(q), q.t) : null; }
  const hata = (o, g) => fnErr(ora ? o : 'ERROR: ' + (g || 'invalid value "' + v + '" for the format "' + f + '"')); let s = String(v).trim(), m; const x = { y: null, mo: 1, d: 1, H: 0, Mi: 0, S: 0 }; let yy = null, pm = null, t = false, doy = null, isoY = null, isoW = null, isoG = 1;
  const say = n => { const q = s.match(new RegExp('^\\s*(\\d{1,' + n + '})')); if (!q) hata('ORA-01858: a non-numeric character was found where a numeric was expected'); s = s.slice(q[0].length); return +q[1]; };
  for (let i = 0; i < E.length; i++) { const e = E[i]; if (!s.trim()) { if (E.slice(i).some(z => /^(S?YYYY|RRRR|YY|RR|MM|MON|MONTH|DD)$/.test(z))) hata('ORA-01840: input value not long enough for date format'); if (typeof e === 'string' && /^(HH|MI|SS)/.test(e)) t = true; continue; }
    if (e.a) { if ((m = s.match(/^[^A-Za-z0-9]+/))) s = s.slice(m[0].length); continue; } if (e.l !== undefined) { s = s.replace(/^\s+/, ''); if (s.slice(0, e.l.length) !== e.l && ora) hata('ORA-01861: literal does not match format string'); s = s.slice(e.l.length); continue; }
    if (e === 'IYYY') x.y = isoY = say(4); else if (e === 'IW') isoW = say(2); else if (e === 'ID') isoG = say(1); else if (/YYYY|RRRR/.test(e)) x.y = say(4); else if (e === 'YY' || e === 'RR') { yy = say(E[i + 1] && !E[i + 1].a ? 2 : 4); x.y = yy > 99 ? yy : e === 'RR' || !ora ? (yy < (ora ? 50 : 70) ? 2000 : 1900) + yy : 2000 + yy; }
    else if (e === 'MM') x.mo = say(2); else if (e === 'MON' || e === 'MONTH') { const q = s.match(/^\s*([A-Za-zÇĞİÖŞÜçğıöşü]+)/), k = q ? MONTHS_EN.findIndex(z => e === 'MON' ? z.slice(0, 3).toLowerCase() === q[1].slice(0, 3).toLowerCase() : z.toLowerCase() === q[1].toLowerCase()) : -1; if (k < 0) hata('ORA-01843: not a valid month'); x.mo = k + 1; s = s.slice(e === 'MON' ? q[0].length - q[1].length + 3 : q[0].length); if (e === 'MON' && q[1].length > 3 && ora) hata('ORA-01861: literal does not match format string'); }
    else if (e === 'DD') x.d = say(2); else if (e === 'DDD') doy = say(3); else if (/^HH/.test(e)) { x.H = say(2); t = true; if (e !== 'HH24' && (x.H < 1 || x.H > 12)) hata('ORA-01849: hour must be between 1 and 12'); } else if (e === 'MI') { x.Mi = say(2); t = true; } else if (e === 'SS') { x.S = say(2); t = true; }
    else if (/^[AP]\.?M/.test(e)) { const q = s.match(/^\s*([AP])\.?M\.?/i); if (!q) hata('ORA-01855: AM/A.M. or PM/P.M. required'); pm = q[1].toUpperCase(); s = s.slice(q[0].length); } else say(6); }
  if (s.trim() && ora) hata('ORA-01830: date format picture ends before converting entire input string');
  if (pm === 'P' && x.H < 12) x.H += 12; if (pm === 'A' && x.H === 12) x.H = 0; if (x.y === null) x.y = new Date().getUTCFullYear(); const sinir = 'date/time field value out of range: "' + v + '"';
  if (isoY !== null && isoW !== null) { const z = new Date(Date.UTC(isoY, 0, 4)); z.setUTCDate(z.getUTCDate() - ((z.getUTCDay() + 6) % 7) + (isoW - 1) * 7 + isoG - 1); x.y = z.getUTCFullYear(); x.mo = z.getUTCMonth() + 1; x.d = z.getUTCDate(); }
  if (doy !== null) { const z = new Date(Date.UTC(x.y, 0, doy)); x.mo = z.getUTCMonth() + 1; x.d = z.getUTCDate(); }
  if (x.mo < 1 || x.mo > 12) hata('ORA-01843: not a valid month', sinir); if (x.d < 1 || x.d > 31) hata('ORA-01847: day of month must be between 1 and last day of month', sinir); if (x.d > new Date(Date.UTC(x.y, x.mo, 0)).getUTCDate()) hata('ORA-01839: date not valid for month specified', sinir);
  if (x.H > 23) hata('ORA-01850: hour must be between 0 and 23', sinir); if (x.Mi > 59) hata('ORA-01851: minutes must be between 0 and 59', sinir); if (x.S > 59) hata('ORA-01852: seconds must be between 0 and 59', sinir);
  return fmtD(D(x), ora ? t || !!ts : !!ts); /* PostgreSQL TO_DATE saati atar */
}
const tsYuvarla = (x, k) => { const c = Math.pow(10, k), z = Number((Math.abs(x) * c).toPrecision(15)); return (Math.sign(x) * Math.floor(z + 0.5) / c || 0).toFixed(k); };
/* Sıfıra bölme: SQLite NULL döndürür, PostgreSQL, Oracle ve SQL Server hata verir. Hata YALNIZ sunucunun o satırı değerlendireceği kesinse verilir
   (ana sorgunun SELECT listesi, tek tablolu ve tek koşullu WHERE, sınırsız ORDER BY). AND / OR, birden çok kaynaklı WHERE, JOIN koşulu, alt sorgu, CTE,
   FILTER, LAG / LEAD ve satır sınırı altında sunucu bölmeyi hiç yapmayabilir: orada eski davranış (NULL) sürer, bölen korunmamışsa kısa not düşülür. Gösterilen çeviri değişmez */
let SIFIR_ILETI = null, SIFIR_NOT = false; const SIFIR = { pg: 'ERROR: division by zero', oracle: 'ORA-01476: divisor is equal to zero', tsql: 'Msg 8134, Level 16, State 1: Divide by zero error encountered.' };
const SIFIR_IPUCU = 'Bölen (payda) en az bir satırda 0. Paydayı NULLIF ile koru: pay / NULLIF(payda, 0); o satırda sonuç NULL olur. İstersen COALESCE ile yerine bir değer yaz.';
const SIFIR_TEMBEL = /^(decode_?|nvl2_|lag|lead|first_value|last_value|nth_value)$/i;
function sifirKesin(T, i) { // T[i] bölme işleci: sunucu bu bölmeyi kesin yapar mı?
  const sinir = t => isW(t, 'SELECT', 'FROM', 'WHERE', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'EXCEPT', 'INTERSECT', 'WINDOW', 'SET', 'VALUES', 'RETURNING'); let k = i;
  for (;;) { // içten dışa: her ayraç düzeyi
    let a = k, der = 0, kasa = 0; for (a = k - 1; a >= 0; a--) { const t = T[a]; if (isP(t, ')')) der++; else if (isP(t, '(')) { if (!der) break; der--; } else if (!der) { if (isW(t, 'END')) kasa++; else if (isW(t, 'CASE') && kasa) kasa--; else if (!kasa && (sinir(t) || isP(t, ',') || isP(t, ';'))) break; else if (!kasa && isW(t, 'AND', 'OR', 'ON', 'USING', 'BETWEEN')) return false; } }
    der = 0; kasa = 0; let z = k + 1; for (; z < T.length; z++) { const t = T[z]; if (isP(t, '(')) der++; else if (isP(t, ')')) { if (!der) break; der--; } else if (!der) { if (isW(t, 'CASE')) kasa++; else if (isW(t, 'END') && kasa) kasa--; else if (!kasa && (sinir(t) || isP(t, ',') || isP(t, ';'))) break; else if (!kasa && isW(t, 'AND', 'OR')) return false; } }
    if (a >= 0 && isP(T[a], ',')) { let d2 = 0; for (; a >= 0; a--) { if (isP(T[a], ')')) d2++; else if (isP(T[a], '(')) { if (!d2) break; d2--; } else if (!d2 && sinir(T[a])) break; } }
    if (a >= 0 && isP(T[a], '(')) { const f = T[pv(T, a)]; if (f && f.k === 'w' && (SIFIR_TEMBEL.test(f.v) || isW(f, 'FILTER', 'OVER', 'IN', 'EXISTS'))) return false; const c = closeP(T, a), n = nx(T, c); if (isW(T[n], 'FILTER')) return false; k = a; continue; }
    if (a < 0) return false; const yer = T[a]; let d3 = 0; for (let q = 0; q < a; q++) { if (isP(T[q], '(')) d3++; else if (isP(T[q], ')')) d3--; } if (d3) return false; // alt sorgu ya da CTE
    const duz = []; for (let q = 0, d4 = 0; q < T.length; q++) { if (isP(T[q], '(')) d4++; else if (isP(T[q], ')')) d4--; else if (!d4 && T[q].k === 'w') duz.push(q); else if (!d4 && isP(T[q], ',')) duz.push(q); }
    if (isW(yer, 'SET', 'VALUES')) return true; const son = duz.find(q => q > a && isW(T[q], 'UNION', 'EXCEPT', 'INTERSECT')) || T.length, bas = duz.filter(q => q <= a && isW(T[q], 'SELECT')).pop(); if (bas === undefined) return false;
    if (duz.some(q => q > bas && isW(T[q], 'LIMIT', 'OFFSET', 'FETCH'))) return false; if (isW(yer, 'SELECT')) return true; if (!isW(yer, 'WHERE', 'ORDER', 'GROUP', 'HAVING')) return false;
    if (isW(yer, 'ORDER', 'GROUP')) return true; const fr = duz.find(q => q > bas && isW(T[q], 'FROM')), wh = duz.find(q => q > bas && isW(T[q], 'WHERE')); return isW(yer, 'HAVING') || !duz.some(q => q > fr && q < Math.min(wh || son, son) && (isW(T[q], 'JOIN') || isP(T[q], ',')));
  }
}
function sifirKorunmus(sql, x) { // sorguda bölenin 0 ile karşılaştırıldığı bir koruma var mı?
  const ad = x.replace(/[()\s"]/g, '').split('.').pop().toLowerCase(); if (!/^[\wçğıöşü]+$/i.test(ad)) return true; const q = sql.toLowerCase().replace(/"/g, ''); return new RegExp('\\b' + ad + '\\s*(<>|!=|=|>=?|<=?|between|in\\b|is\\b)|(<>|!=|>|<)\\s*(\\w+\\.)?' + ad + '\\b').test(q);
}
function sifirKoru(sql) {
  if (!SIFIR_ILETI || !/[/%]/.test(sql) || !/^\s*(SELECT|WITH|INSERT|UPDATE|DELETE)\b/i.test(sql)) return sql; const T = rt(sql), ek = [];
  for (let i = 0; i < T.length; i++) { if (!(isP(T[i], '/') || isP(T[i], '%'))) continue; let a = nx(T, i); if (!T[a] || T[a].k === 's' || isP(T[a], '-') || isP(T[a], '+')) continue;
    if (T[a].k === 'n') { if (Number(T[a].v) === 0) ek.push([a, a, sifirKesin(T, i) ? 'sifir_()' : 'NULL']); continue; }
    let e = primEndFwd(T, a); for (;;) { const o = nx(T, e); if (isW(T[o], 'OVER', 'FILTER') && isP(T[nx(T, o)], '(')) e = closeP(T, nx(T, o)); else break; } const x = txt(T.slice(a, e + 1)); if (x.length > 160 || /\bSELECT\b|\bNULLIF\s*\(|\bCASE\b/i.test(x) || /[/%]/.test(x) || /\brandom\b/i.test(x)) continue; if (/^\(\s*\d*\.?\d+\s*\)$/.test(x) && Number(x.replace(/[()\s]/g, ''))) continue;
    if (sifirKesin(T, i)) ek.push([a, e, `(CASE WHEN ${x} = 0 THEN sifir_() ELSE ${x} END)`]); else if (!sifirKorunmus(sql, x)) ek.push([a, e, `(CASE WHEN ${x} = 0 THEN sifirnot_() ELSE ${x} END)`]); else continue; i = e; }
  if (!ek.length) return sql; let out = '', z = 0; for (const [a, e, m] of ek) { out += txt(T.slice(z, a)) + m; z = e + 1; } return out + txt(T.slice(z));
}
/* Aralık metni → 'ay|gün|saniye'. Okunamayan yazım null (görünür hata kalır) */
const IV_BIRIM = { year: [12, 0, 0], yr: [12, 0, 0], y: [12, 0, 0], month: [1, 0, 0], mon: [1, 0, 0], week: [0, 7, 0], w: [0, 7, 0], day: [0, 1, 0], d: [0, 1, 0], hour: [0, 0, 3600], hr: [0, 0, 3600], h: [0, 0, 3600], minute: [0, 0, 60], min: [0, 0, 60], m: [0, 0, 60], second: [0, 0, 1], sec: [0, 0, 1], s: [0, 0, 1], decade: [120, 0, 0], century: [1200, 0, 0], millennium: [12000, 0, 0], millisecond: [0, 0, 1e-3], msec: [0, 0, 1e-3], ms: [0, 0, 1e-3], microsecond: [0, 0, 1e-6], usec: [0, 0, 1e-6], us: [0, 0, 1e-6] };
function ivOku(x, br) {
  let s = String(x).trim().toLowerCase().replace(/^@\s*/, ''), m; if (!br) { s = s.replace(/,/g, ' '); if ((m = s.match(/^p(?:(\d+)y)?(?:(\d+)m)?(?:(\d+)w)?(?:(\d+)d)?(?:t(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?)?$/)) && s.length > 1) return [(m[1] || 0) * 12 + +(m[2] || 0), (m[3] || 0) * 7 + +(m[4] || 0), (m[5] || 0) * 3600 + (m[6] || 0) * 60 + +(m[7] || 0)].join('|'); if (/^[-+]?\d+(\.\d+)?$/.test(s)) return '0|0|' + Number(s); if (/^[-+]?\d+-\d+$/.test(s)) br = 'YEAR TO MONTH'; else if ((m = s.match(/^([-+]?\d+) (\d+:\d.*)$/))) s = m[1] + ' day ' + m[2]; }
  const o = [0, 0, 0], ek = (n, b) => b.forEach((k, i) => { o[i] += n * k; }); if (!s) return null;
  if (br) { const B = br.toUpperCase().split(/\s+TO\s+/); if (B.length === 2) { if (B[0] === 'YEAR') { m = s.match(/^([-+]?)(\d+)-(\d+)$/); if (!m) return null; ek((m[1] === '-' ? -1 : 1) * (m[2] * 12 + +m[3]), [1, 0, 0]); return o.join('|'); }
      const S = ['DAY', 'HOUR', 'MINUTE', 'SECOND'], K = [[0, 1, 0], [0, 0, 3600], [0, 0, 60], [0, 0, 1]], a = S.indexOf(B[0]), z = S.indexOf(B[1]); m = s.match(/^([-+]?)([\d.:\s]+)$/); if (!m || a < 0 || z <= a) return null; const p = m[2].trim().split(/[\s:]+/); if (p.length !== z - a + 1) return null; p.forEach((v, i) => ek((m[1] === '-' ? -1 : 1) * v, K[a + i])); return o.join('|'); } }
  let onceki = 1; while (s) { if ((m = s.match(/^([-+]?)\s*(\d+):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?(?=\s|$)/))) { ek((m[1] === '-' ? -1 : 1) * (m[2] * 3600 + m[3] * 60 + +(m[4] || 0)), [0, 0, 1]); }
    else if ((m = s.match(/^([-+]?)\s*(\d+(?:\.\d+)?|\.\d+)\s*([a-z]+)/))) { const ad = m[3], b = IV_BIRIM[ad] || IV_BIRIM[ad.replace(/s$/, '')] || (ad === 'centuries' ? IV_BIRIM.century : null); if (!b) return null; ek((m[1] === '-' ? -1 : 1) * m[2], b); }
    else if (/^ago$/.test(s)) { o.forEach((v, i) => { o[i] = -v; }); break; } else return null; s = s.slice(m[0].length).trim(); }
  const am = Math.trunc(o[0]); o[1] += (o[0] - am) * 30; o[0] = am; const ag = Math.trunc(Number(o[1].toFixed(9))); o[2] += (o[1] - ag) * 86400; o[1] = ag; o[2] = Number(o[2].toFixed(6)); return o.map(v => v || 0).join('|');
}
function oraFormat(v, f, pg) {
  if (v === null || v === undefined) return null;
  if (f === undefined || f === null) return String(v);
  const p = pd(v);
  if (!p && !isNaN(Number(v))) { const n = Number(v); const F = f.replace(/^FM/i, ''); const dec = (F.split(/[.D]/)[1] || '').length; const grp = /[,G]/.test(F.split(/[.D]/)[0]); let s = grp ? n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : n.toFixed(dec); return s; }
  if (!p) return String(v);
  /* Biçim sorgu başına bir kez çözülür, satırda yalnız geçen parçalar hesaplanır (42.284 satırda 1.100 ms → 100 ms) */
  let c = ORA_BICIM.get(f + (pg ? '\u0001' : '')); if (!c) { c = bicimDerle(f, pg); if (ORA_BICIM.size > 200) ORA_BICIM.clear(); ORA_BICIM.set(f + (pg ? '\u0001' : ''), c); }
  let o = ''; for (let i = 0; i < c.length; i++) o += typeof c[i] === 'string' ? c[i] : c[i](p, v); return o;
}
const ORA_BICIM = new Map();
const haftaGunu = p => D(p).getUTCDay(), saat12 = p => p2((p.H % 12) || 12);
const ORA_PARCA = { IYYY: (p, v) => datepart('isoyear', v), ID: (p, v) => datepart('isodow', v), IDDD: (p, v) => String((datepart('isoweek', v) - 1) * 7 + datepart('isodow', v)).padStart(3, '0'), YYYY: p => p.y, YY: p => String(p.y).slice(2), Q: p => Math.floor((p.mo - 1) / 3) + 1, MONTH: p => MONTHS_EN[p.mo - 1].toUpperCase().padEnd(9), Month: p => MONTHS_EN[p.mo - 1].padEnd(9), MON: p => MONTHS_EN[p.mo - 1].slice(0, 3).toUpperCase(), Mon: p => MONTHS_EN[p.mo - 1].slice(0, 3), MM: p => p2(p.mo), DDD: (p, v) => String(datepart('dayofyear', v)).padStart(3, '0'), DD: p => p2(p.d), DAY: p => DAYS_EN[haftaGunu(p)].toUpperCase().padEnd(9), Day: p => DAYS_EN[haftaGunu(p)].padEnd(9), DY: p => DAYS_EN[haftaGunu(p)].slice(0, 3).toUpperCase(), Dy: p => DAYS_EN[haftaGunu(p)].slice(0, 3), D: p => haftaGunu(p) + 1, HH24: p => p2(p.H), HH12: saat12, HH: saat12, MI: p => p2(p.Mi), SS: p => p2(p.S), WW: (p, v) => p2(Math.floor((datepart('dayofyear', v) - 1) / 7) + 1), IW: (p, v) => p2(datepart('isoweek', v)), AM: p => p.H < 12 ? 'AM' : 'PM', PM: p => p.H < 12 ? 'AM' : 'PM' };
function bicimDerle(f, pg) {
  const re = pg ? /IYYY|IDDD|ID|YYYY|YY|Q|MONTH|Month|MON|Mon|MM|DDD|DD|DAY|Day|DY|Dy|D|HH24|HH12|HH|MI|SS|WW|IW|AM|PM/g : /IYYY|YYYY|YY|Q|MONTH|Month|MON|Mon|MM|DDD|DD|DAY|Day|DY|Dy|D|HH24|HH12|HH|MI|SS|WW|IW|AM|PM/g; const o = [];
  /* FM: dolgu yazılmaz (FMMonth = March, FMDD = 5). PostgreSQL'de yalnız sonraki parçayı, Oracle'da bir sonraki FM'ye kadar hepsini etkiler */
  if (/FM/.test(f)) { const r2 = new RegExp('FM|' + re.source, 'g'); let fm = false; for (const x of f.split(/("[^"]*")/)) { if (/^".*"$/.test(x)) { o.push(x.slice(1, -1)); continue; } let z = 0; for (const m of x.matchAll(r2)) { if (m.index > z) o.push(x.slice(z, m.index)); z = m.index + m[0].length; if (m[0] === 'FM') { fm = pg ? true : !fm; continue; } const g = ORA_PARCA[m[0]]; o.push(fm ? (p, v) => String(g(p, v)).trimEnd().replace(/^0+(?=\d)/, '') : g); if (pg) fm = false; } if (z < x.length) o.push(x.slice(z)); } return o; }
  /* Çift tırnak içindeki metin olduğu gibi yazılır ('YYYY-"Q"Q' -> 2024-Q1) */
  for (const x of f.split(/("[^"]*")/)) { if (/^".*"$/.test(x)) { o.push(x.slice(1, -1)); continue; } let z = 0; for (const m of x.matchAll(re)) { if (m.index > z) o.push(z === 0 ? x.slice(0, m.index).replace(/^FM/, '') : x.slice(z, m.index)); o.push(ORA_PARCA[m[0]]); z = m.index + m[0].length; } if (z < x.length) o.push(z === 0 ? x.replace(/^FM/, '') : x.slice(z)); }
  return o;
}
/* Çalıştırma hızlandırması: satır başına JavaScript çağrısı yerine SQLite'ın kendi işlevi. Gösterilen çeviri değişmez; ISO olmayan ya da boş değerde JavaScript yolu sürer */
function hizla(sql) {
  if (!/\b(oratarih_|orakirp_|sayimetin_)\(/.test(sql)) return sql; const T = rt(sql); const isle = (a, b) => { let o = ''; for (let i = a; i < b; i++) { const t = T[i], ac = nx(T, i);
    if (t.k === 'w' && /^(oratarih_|orakirp_|sayimetin_)$/.test(t.v) && isP(T[ac], '(')) { const c = closeP(T, ac), p = []; let s = ac + 1; for (let k = ac + 1; k < c; k++) { if (isP(T[k], '(')) k = closeP(T, k); else if (isP(T[k], ',')) { p.push(isle(s, k).trim()); s = k + 1; } } p.push(isle(s, c).trim()); const duz = `${t.v}(${p.join(', ')})`; i = c;
      if (t.v === 'orakirp_') o += p[0].length < 200 ? `COALESCE(date(${p[0]}), trunc_(${p[0]}))` : `trunc_(${p[0]})`;
      else if (t.v === 'oratarih_') o += p[2] === '-1' && p[3] === '1' && p[0].length + p[1].length < 300 ? `COALESCE((unixepoch(${p[0]}) - unixepoch(${p[1]})) / 86400.0, oratarih_(${p[0]}, ${p[1]}, -1))` : `oratarih_(${p.slice(0, 3).join(', ')})`;
      else o += /^[\w."]+$/.test(p[0]) && /^\d+$/.test(p[1]) ? `CASE WHEN ${p[0]} IS NULL THEN NULL WHEN typeof(${p[0]}) = 'text' THEN ${p[0]} ELSE printf('%.${p[1]}f', ${p[0]}) END` : duz; continue; }
    o += tv(t); } return o; }; return isle(0, T.length);
}
function mysqlFormat(v, f) {
  const p = pd(v); if (!p || f === null) return null; const dt = D(p); const dow = dt.getUTCDay();
  return f.replace(/%([a-zA-Z%])/g, (m, c) => ({ Y: p.y, y: String(p.y).slice(2), m: p2(p.mo), c: p.mo, d: p2(p.d), e: p.d, H: p2(p.H), h: p2((p.H % 12) || 12), i: p2(p.Mi), s: p2(p.S), S: p2(p.S), M: MONTHS_EN[p.mo - 1], b: MONTHS_EN[p.mo - 1].slice(0, 3), W: DAYS_EN[dow], a: DAYS_EN[dow].slice(0, 3), j: String(datepart('dayofyear', v)).padStart(3, '0'), w: dow, p: p.H < 12 ? 'AM' : 'PM', u: p2(datepart('isoweek', v)), U: p2(datepart('week', v) - 1), '%': '%' })[c] ?? m);
}
function convertStyle(v, style) {
  const p = pd(v); if (!p) return v === null ? null : String(v); style = Number(style);
  switch (style) {
    case 23: case 126: return `${p.y}-${p2(p.mo)}-${p2(p.d)}`;
    case 120: case 121: return `${p.y}-${p2(p.mo)}-${p2(p.d)} ${p2(p.H)}:${p2(p.Mi)}:${p2(p.S)}`;
    case 103: return `${p2(p.d)}/${p2(p.mo)}/${p.y}`; case 104: return `${p2(p.d)}.${p2(p.mo)}.${p.y}`; case 105: return `${p2(p.d)}-${p2(p.mo)}-${p.y}`;
    case 101: return `${p2(p.mo)}/${p2(p.d)}/${p.y}`; case 112: return `${p.y}${p2(p.mo)}${p2(p.d)}`; case 108: return `${p2(p.H)}:${p2(p.Mi)}:${p2(p.S)}`;
    case 106: return `${p2(p.d)} ${MONTHS_EN[p.mo - 1].slice(0, 3)} ${p.y}`;
  }
  return `${p.y}-${p2(p.mo)}-${p2(p.d)}`;
}
function likeToRe(pat) { let s = ''; for (let i = 0; i < pat.length; i++) { const c = pat[i]; if (c === '%') s += '.*'; else if (c === '_') s += '.'; else if (c === '[') { const j = pat.indexOf(']', i); s += pat.slice(i, j + 1); i = j; } else s += c.replace(/[.*+?^${}()|\\]/g, '\\$&'); } return new RegExp('^' + s, 'i'); }
function trUpper(s) { if (s === null || s === undefined) return s === undefined ? null : s; s = String(s); return (s.includes('@') ? s : s.replace(/i/g, 'İ').replace(/ı/g, 'I')).toUpperCase(); }
function trLower(s) { if (s === null || s === undefined) return s === undefined ? null : s; s = String(s); return (s.includes('@') ? s.replace(/İ/g, 'i') : s.replace(/İ/g, 'i').replace(/I/g, 'ı')).toLowerCase(); }
/* ===== SQL Server harmanlama (collation) taklidi =====
   sql.js'te create_collation yok. Bu yüzden T-SQL kipinde karşılaştırma, sıralama, gruplama ve DISTINCT
   noktalarında metin ck_() anahtar işlevinden geçirilir. Anahtar, Windows harmanlamalarının katmanlarını taklit eder:
   1) birincil (harf; Türkçe'de ç ğ ı ö ş ü ayrı harf), 2) aksan, 3) büyük/küçük harf (yalnız _CS), 4) kelime sıralaması
   (kesme işareti ve kısa çizgi birincil düzeyde yok sayılır). Kurallar gerçek SQL Server 2019 ile karşılaştırılarak çıkarıldı. */
let TSQL_COLL = 'Turkish_CI_AS';
let ORA_TR_HARF = false; /* yalnız denetim için: Oracle UPPER/LOWER'ı Türkçe kuralla çalıştırıp farkın harf dönüşümünden geldiğini ayırmak */
const COLL_D = { mysql: 'utf8mb4_0900_ai_ci', pg: 'C' }; // MySQL ve PostgreSQL için seçili harmanlama
/* Birleştirme hızlandırması: iki temel tablo sütunu arasındaki = / <> karşılaştırmasında, iki sütunun değerleri
   harmanlamada çakışmıyorsa (farklı iki değer aynı anahtara düşmüyorsa) ikili karşılaştırma aynı sonucu verir.
   O zaman ck_ sarmalanmaz ve SQLite dizini kullanabilir (ör. öz-birleştirmede 13 kat hız). Veri değişince yeniden bakılır. */
let COLL_DB = null; const stableCache = new Map();
function collStable(t1, c1, t2, c2, coll) {
  const db = COLL_DB; if (!db) return false;
  try {
    const tc = db.exec('SELECT total_changes()')[0].values[0][0];
    const key = [t1, c1, t2, c2, coll || TSQL_COLL, tc].join('\u0001'); const h = stableCache.get(key); if (h !== undefined) return h;
    const qi = x => '"' + String(x).replace(/"/g, '""') + '"';
    const isT = n => db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND lower(name) = lower('" + String(n).replace(/'/g, "''") + "')").length > 0;
    let ok = isT(t1) && isT(t2);
    if (ok) { const r = db.exec(`SELECT DISTINCT ${qi(c1)} FROM ${qi(t1)} WHERE typeof(${qi(c1)}) = 'text' UNION SELECT DISTINCT ${qi(c2)} FROM ${qi(t2)} WHERE typeof(${qi(c2)}) = 'text'`); const seen = new Map(); for (const [v] of (r[0] ? r[0].values : [])) { const k = collKey(v, coll); const o = seen.get(k); if (o !== undefined && o !== v) { ok = false; break; } seen.set(k, v); } }
    if (stableCache.size > 500) stableCache.clear(); stableCache.set(key, ok); return ok;
  } catch (e) { return false; }
}
const COLL_RAW = new Map(); // harmanlamalı sorgu → sarmalayıcısız hâli (plan ve çeviri gösterimi için)
const COLL_LIST = ['Turkish_CI_AS', 'SQL_Latin1_General_CP1_CI_AS'];
const collInfoCache = new Map();
function collInfo(name) {
  const k = String(name || TSQL_COLL); let c = collInfoCache.get(k.toUpperCase()); if (c) return c;
  c = { name: k, tr: /^Turkish|^utf8mb4_tr_/i.test(k), bin: /_BIN2?$|^utf8mb4_bin$/i.test(k), cs: /_CS(_|$)/i.test(k), ai: /_AI(_|$)/i.test(k), known: /^(Turkish|SQL_Latin1_General|Latin1_General|utf8mb4_|C$|POSIX$|Turkish_T)/i.test(k),
    my: /^utf8mb4_/i.test(k), pgC: /^(C|POSIX|C\.UTF-?8)$/i.test(k), pgWin: /^Turkish_T(ü|u)rk/i.test(k) };
  if (c.pgWin) c.tr = false;
  collInfoCache.set(k.toUpperCase(), c); return c;
}
const CK_PUNCT = ' \t!"#$%&()*,./:;?@[\\]^_`{|}~+<=>';
const CK_TR = 'abcçdefgğhıijklmnoöpqrsştuüvwxyz', CK_LAT = 'abcdefghijklmnopqrstuvwxyz';
const CK_MARK = { '\u0301': 1, '\u0300': 2, '\u0306': 3, '\u0302': 4, '\u0308': 5, '\u0304': 6, '\u0303': 7, '\u030A': 8, '\u030B': 9, '\u0328': 10, '\u0131': 11, '\u0307': 12, '\u030C': 13, '\u0327': 14, '\u0338': 15 };
const CK_SPECIAL = { 'ø': ['o', 15], 'đ': ['d', 15], 'ł': ['l', 15], 'ħ': ['h', 15], 'ŧ': ['t', 15] };
const CK_EXPAND = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ǆ': 'dž', 'ǅ': 'dž', 'Ǆ': 'dž', 'Æ': 'ae', 'Œ': 'oe', 'ĳ': 'ij', 'Ĳ': 'ij' };
/* Harfin harmanlamaya göre küçük hâli (tek karakter döner) */
function collLowerCh(c, tr) { if (c === 'I') return tr ? 'ı' : 'i'; if (c === 'İ') return 'i'; const l = c.toLowerCase(); return l.length === 1 ? l : c; }
function collUpperCh(c, tr) { if (c === 'i') return tr ? 'İ' : 'I'; if (c === 'ı') return 'I'; if (c === 'ß') return 'ß'; const u = c.toUpperCase(); return u.length === 1 ? u : c; }
/* PostgreSQL büyük/küçük harf: C yerel ayarı yalnız ASCII'yi çevirir; Windows Türkçe ayarı 1254 kod sayfasındaki harfleri çevirir ama ı ve İ'ye dokunmaz (gerçek sunucuda görüldü). */
const CP1254_X = new Set([...'ĞğİıŞşŒœŠšŸ']);
const PGW_KEEP = new Set([...'ıİßÐðÝýÞþǅ']);
function pgUpperCh(c, ci) { if (ci.pgC) return /[a-z]/.test(c) ? c.toUpperCase() : c; if (PGW_KEEP.has(c)) return c; const u = c.toUpperCase(); return u.length === 1 && !PGW_KEEP.has(u) ? u : c; }
function pgLowerCh(c, ci) { if (ci.pgC) return /[A-Z]/.test(c) ? c.toLowerCase() : c; if (PGW_KEEP.has(c)) return c; const l = c.toLowerCase(); return l.length === 1 && !PGW_KEEP.has(l) ? l : c; }
function collUpper(s, name) { if (s === null || s === undefined) return null; if (typeof s !== 'string') s = String(s); const ci = collInfo(name); let o = ''; if (ci.pgC || ci.pgWin) { for (const c of s) o += pgUpperCh(c, ci); return o; } const tr = ci.tr && !ci.my; for (const c of s) o += collUpperCh(c, tr); return o; }
function collLower(s, name) { if (s === null || s === undefined) return null; if (typeof s !== 'string') s = String(s); const ci = collInfo(name); let o = ''; if (ci.pgC || ci.pgWin) { for (const c of s) o += pgLowerCh(c, ci); return o; } const tr = ci.tr && !ci.my; for (const c of s) o += collLowerCh(c, tr); return o; }
function collInitcap(s, name) { if (s === null || s === undefined) return null; s = String(s); const ci = collInfo(name); const al = ci.pgC ? (c => /[A-Za-z0-9]/.test(c)) : (c => /[\p{L}\p{N}]/u.test(c)); let o = '', prev = false; for (const c of s) { const a = al(c); o += a ? (prev ? pgLowerCh(c, ci) : pgUpperCh(c, ci)) : c; prev = a; } return o; }
/* MySQL utf8mb4_0900_ai_ci / utf8mb4_tr_0900_ai_ci: UCA 9.0 birincil ağırlık (büyük/küçük harf ve aksan duyarsız), NO PAD (sondaki boşluk sayılır). Gerçek MySQL 9.7 ile yoklandı. */
const MY_PUNCT = ' _-,;:!?.\'"()[]{}@*/\\&#%`^+<=>|~$';
const MY_LAT = 'abcdefghiıjklmnopqrstuvwxyz';
function myKey(s, tr) {
  const ALPHA = tr ? CK_TR : MY_LAT; let P = '';
  const put = b => { const ai = ALPHA.indexOf(b); let p; if (ai >= 0) p = 0x100 + ai * 4; else if (/[0-9]/.test(b)) p = 0x60 + (+b); else { const pi = MY_PUNCT.indexOf(b); p = pi >= 0 ? 0x30 + pi : (b.codePointAt(0) < 0x9000 ? 0x1000 + b.codePointAt(0) : 0xE000 + (b.codePointAt(0) & 0xFFF)); } P += String.fromCharCode(p); };
  for (const ch of s) {
    const ex = { 'ß': 'ss', 'æ': 'ae', 'Æ': 'ae', 'œ': 'oe', 'Œ': 'oe', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ǆ': 'dz', 'ǅ': 'dz', 'Ǆ': 'dz' }[ch]; if (ex) { for (const e of ex) put(e); continue; }
    if (ch === 'İ') { put('i'); continue; } if (ch === 'ı') { put('ı'); continue; } if (ch === 'I') { put(tr ? 'ı' : 'i'); continue; }
    const lo = ch.toLowerCase(); if (tr && lo.length === 1 && 'çğıöşü'.includes(lo)) { put(lo); continue; }
    const sp = { 'ł': 'l', 'Ł': 'l', 'đ': 'd', 'Đ': 'd', 'ø': 'o', 'Ø': 'o', 'ħ': 'h', 'Ħ': 'h' }[ch]; if (sp) { put(sp); continue; }
    const b = ch.normalize('NFD')[0]; put(b === 'I' ? (tr ? 'ı' : 'i') : b.toLowerCase());
  }
  return P;
}
/* PostgreSQL, Windows Türkçe yerel ayarı (Turkish_Türkiye.1254): karakter karakter birincil (harf büyük/küçük ve aksan duyarsız; ç ğ ö ş ü ayrı harf, ı ve İ i ile aynı harf),
   sonra aksan, sonra büyük/küçük (küçük önce). Eşitlik ikilidir; bu anahtar yalnız sıralamada kullanılır. Gerçek PostgreSQL 15 (Windows) ile yoklandı; kısa çizgi ve kesme işaretinin bazı sıraları ayrılabilir. */
const PGW_PUNCT = "'- !\"#$%&()*,./:;?@[\\]^_`{|}~+<=>";
const PGW_ALPHA = 'abcçdefgğhijklmnoöpqrsştuüvwxyz';
const PGW_MARK = { 'dotless': 1, '\u0301': 2, '\u0300': 3, '\u0302': 4, '\u0308': 5, '\u0304': 6, '\u0303': 7, '\u030A': 8, '\u030B': 9, '\u0328': 10, '\u0307': 11, '\u030C': 12, '\u0327': 13, '\u0306': 14, 'stroke': 9.5 };
function pgWinKey(s) {
  let P = '', S2 = '', C = '';
  /* Windows: sondaki kısa çizgi / kesme işareti birincil düzeyde yok sayılır, en son düzeyde karşılaştırılır (ab < ab- < aB < äb) */
  let tail = ''; { const m = s.match(/^(.*[^-'])([-']+)$/s); if (m) { tail = m[2]; s = m[1]; } }
  const put = (b, w2, cs) => { const ai = PGW_ALPHA.indexOf(b); let p; if (ai >= 0) p = 0x100 + ai * 4; else if (/[0-9]/.test(b)) p = 0x60 + (+b); else { const pi = PGW_PUNCT.indexOf(b); p = pi >= 0 ? 0x30 + pi : (b.codePointAt(0) < 0x9000 ? 0x1000 + b.codePointAt(0) : 0xE000 + (b.codePointAt(0) & 0xFFF)); } P += String.fromCharCode(p); S2 += String.fromCharCode(0x21 + Math.round(w2 * 2)); C += cs; };
  for (const ch of s) {
    const ex = { 'ß': ['ss', 1], 'æ': ['ae', 1], 'Æ': ['ae', 1], 'œ': ['oe', 1], 'ﬁ': ['fi', 1], 'ﬂ': ['fl', 1], 'ǆ': ['dz', 0], 'ǅ': ['dz', 0], 'Ǆ': ['dz', 0] }[ch];
    if (ex) { const up = ch === 'Ǆ' ? 'c' : ch === 'ǅ' ? 'b' : (ch !== ch.toLowerCase() ? 'c' : 'a'); [...ex[0]].forEach((e, k) => put(e, k === ex[0].length - 1 ? ex[1] : 0, up)); continue; }
    if (ch === 'ı') { put('i', PGW_MARK.dotless, 'a'); continue; } if (ch === 'İ') { put('i', PGW_MARK.dotless, 'c'); continue; }
    const up = ch !== ch.toLowerCase() ? 'c' : 'a'; const lo = ch.toLowerCase();
    if (lo.length === 1 && 'çğöşü'.includes(lo)) { put(lo, 0, up); continue; }
    const sp = { 'ł': 'l', 'đ': 'd', 'ø': 'o', 'ħ': 'h' }[lo]; if (sp) { put(sp, PGW_MARK.stroke, up); continue; }
    const d = lo.normalize('NFD'); let w2 = 0; for (const m of d.slice(1)) w2 = Math.max(w2, PGW_MARK[m] || 15);
    put(d[0], w2, up);
  }
  return P + '\u0001' + S2 + '\u0001' + C + '\u0001' + tail + '\u0001' + s + tail;
}
const ckCache = new Map();
function collKey(s, name) {
  if (s === null || s === undefined) return null;
  if (typeof s !== 'string') return s;
  const ci = collInfo(name);
  if (ci.my) { if (ci.bin) return s; const k0 = 'M' + ci.name + '\u0000' + s; const h = ckCache.get(k0); if (h !== undefined) return h; const v = myKey(s, ci.tr); ckCache.set(k0, v); return v; }
  if (ci.pgC) return s;
  if (ci.pgWin) { const k0 = 'W\u0000' + s; const h = ckCache.get(k0); if (h !== undefined) return h; const v = pgWinKey(s); ckCache.set(k0, v); return v; }
  const s0 = s.replace(/ +$/, '');
  if (ci.bin) return s0;
  const ck = ci.name + '\u0000' + s0; const hit = ckCache.get(ck); if (hit !== undefined) return hit;
  const ALPHA = ci.tr ? CK_TR : CK_LAT;
  let P = '', S = '', C = '', L = '', pos = 0;
  const prim = (b, w2, up) => {
    let p;
    const ai = ALPHA.indexOf(b);
    if (ai >= 0) p = 0x100 + ai * 4;
    else if (/[0-9]/.test(b)) p = 0x60 + (+b);
    else { const pi = CK_PUNCT.indexOf(b); p = pi >= 0 ? 0x30 + pi : (b.codePointAt(0) < 0x9000 ? 0x1000 + b.codePointAt(0) : 0xE000 + (b.codePointAt(0) & 0xFFF)); }
    P += String.fromCharCode(p); S += String.fromCharCode(0x21 + (ci.ai ? 0 : w2)); C += up ? 'b' : 'a';
  };
  for (const ch0 of s0) {
    if (ch0 === "'" || ch0 === '-') { L += String.fromCharCode(0x21 + Math.min(pos, 0xF000)) + (ch0 === "'" ? 'a' : 'b'); pos++; continue; }
    pos++;
    const exp = CK_EXPAND[ch0]; if (exp) { for (const e of exp.normalize('NFD')) { if (CK_MARK[e]) { S = S.slice(0, -1) + String.fromCharCode(0x21 + (ci.ai ? 0 : CK_MARK[e])); continue; } prim(e, 0, ch0 !== ch0.toLowerCase()); } continue; }
    if (!ci.tr && ch0 === 'ı') { prim('i', CK_MARK['\u0131'], false); continue; }
    if (!ci.tr && ch0 === 'İ') { prim('i', CK_MARK['\u0307'], true); continue; }
    const up = ch0 !== collLowerCh(ch0, ci.tr);
    let c = collLowerCh(ch0, ci.tr);
    if (ci.tr && 'çğıöşü'.includes(c)) { prim(c, 0, up); continue; }
    const sp = CK_SPECIAL[c]; if (sp) { prim(sp[0], sp[1], up); continue; }
    const d = c.normalize('NFD'); const b = d[0]; let w2 = 0; for (const m of d.slice(1)) w2 = Math.max(w2, CK_MARK[m] || 16);
    prim(b, w2, up);
  }
  const key = P + '\u0001' + S + (ci.cs ? '\u0001' + C : '') + '\u0001' + L;
  if (ckCache.size > 200000) ckCache.clear(); ckCache.set(ck, key);
  return key;
}
/* Harmanlamaya göre tek karakter eşitliği için katlama (büyük/küçük ve gerekirse aksan) */
function collFoldCh(c, ci) { if (ci.my) return ci.bin ? c : myKey(c, ci.tr); if (ci.pgC || ci.pgWin) return c; if (ci.bin) return c; if (!ci.tr && (c === 'İ' || c === 'ı')) return c; let x = ci.cs ? c : collLowerCh(c, ci.tr); if (ci.ai) { const d = x.normalize('NFD'); x = d[0]; } return x; }
function collFold(s, ci) { let o = []; for (const c of s) o.push(collFoldCh(c, ci)); return o; }
/* LIKE: % _ [abc] [a-z] [^x] ve ESCAPE; karakterler harmanlamaya göre eşleşir */
function collLike(s, pat, esc, name) {
  if (s === null || pat === null) return null;
  const ci = collInfo(name); s = String(s); pat = String(pat);
  const items = []; const P = [...pat];
  for (let i = 0; i < P.length; i++) {
    const c = P[i];
    if (esc && c === esc && i + 1 < P.length) { items.push({ lit: P[++i] }); continue; }
    if (c === '%') { items.push({ any: true }); continue; }
    if (c === '_') { items.push({ one: true }); continue; }
    if (c === '[') { const j = P.indexOf(']', i + 2); if (j > i) { let body = P.slice(i + 1, j); let neg = false; if (body[0] === '^') { neg = true; body = body.slice(1); } const set = []; for (let k = 0; k < body.length; k++) { if (body[k + 1] === '-' && k + 2 < body.length) { set.push([body[k], body[k + 2]]); k += 2; } else set.push([body[k], body[k]]); } items.push({ set, neg }); i = j; continue; } }
    items.push({ lit: c });
  }
  const S = [...(ci.my ? s : s.replace(/ +$/, ''))], SF = S.map(c => collFoldCh(c, ci));
  const inSet = (c, set) => { const k = collKey(c, ci.name); return set.some(([a, b]) => a === b ? collFoldCh(a, ci) === collFoldCh(c, ci) : (k >= collKey(a, ci.name) && k <= collKey(b, ci.name))); };
  const memo = new Map();
  const m = (i, j) => {
    const key = i * 100000 + j; if (memo.has(key)) return memo.get(key);
    let r;
    if (j === items.length) r = i === S.length || (!ci.my && S.slice(i).every(c => c === ' '));
    else { const it = items[j];
      if (it.any) r = m(i, j + 1) || (i < S.length && m(i + 1, j));
      else if (i >= S.length) r = false;
      else if (it.one) r = m(i + 1, j + 1);
      else if (it.set) r = (inSet(S[i], it.set) !== it.neg) && m(i + 1, j + 1);
      else r = collFoldCh(it.lit, ci) === SF[i] && m(i + 1, j + 1); }
    memo.set(key, r); return r;
  };
  return m(0, 0) ? 1 : 0;
}
function collIndexOf(hay, needle, from, ci) {
  const H = collFold(hay, ci), N = collFold(needle, ci);
  if (!N.length) return -1;
  for (let i = Math.max(0, from); i + N.length <= H.length; i++) { let ok = true; for (let k = 0; k < N.length; k++) if (H[i + k] !== N[k]) { ok = false; break; } if (ok) return i; }
  return -1;
}
function collReplace(s, f, r, name) {
  if (s === null || f === null || r === null) return null; s = String(s); f = String(f); r = String(r);
  const ci = collInfo(name); if (!f.length) return s;
  const A = [...s], n = [...f].length; let out = '', i = 0;
  while (true) { const k = collIndexOf(A.slice(i).join(''), f, 0, ci); if (k < 0) { out += A.slice(i).join(''); break; } out += A.slice(i, i + k).join('') + r; i += k + n; }
  return out;
}
function collCharIndex(sub, s, st, name) { if (s === null || sub === null) return null; const ci = collInfo(name); const A = [...String(s)]; const k = collIndexOf(A.join(''), String(sub), Math.max(0, (st || 1) - 1), ci); return k + 1; }

/* Latin harmanlamalı veritabanında N öneki olmayan metin sabiti 1252 kod sayfasına iner: ı ş ğ İ Ş Ğ gibi harfler en yakın
   ASCII harfe döner ('kısa' → 'kisa'), karşılığı olmayan karakter '?' olur. Gerçek sunucuda görülen davranış. */
const CP1252_EXTRA = new Set([...'ŒœŠšŽžŸƒˆ˜–—‘’‚“”„†‡•…‰‹›€™']);
function cp1252Fit(str) { let o = ''; for (const c of str) { const k = c.codePointAt(0); if (k <= 0xFF || CP1252_EXTRA.has(c)) { o += c; continue; } const m = { 'ı': 'i', 'İ': 'I', 'ş': 's', 'Ş': 'S', 'ğ': 'g', 'Ğ': 'G' }[c]; if (m) { o += m; continue; } const b = c.normalize('NFD')[0]; o += b.codePointAt(0) <= 0x7F ? b : '?'; } return o; }
function latinLiterals(text) {
  if (!/'/.test(text)) return text;
  const T = tokenize0(text); let ch = false;
  const S = T.filter(sigk);
  for (let i = 0; i < S.length; i++) { const t = S[i]; if (t.k !== 's' || t.np) continue;
    if (i >= 3 && isP(S[i - 1], ',') && isW(S[i - 3], 'THROW')) continue; // THROW iletisi nvarchar parametredir (gerçek sunucuda Türkçe harf korunuyor)
    const v = cp1252Fit(t.v); if (v !== t.v) { t.v = v; ch = true; } }
  return ch ? T.map(t => t.k === 's' && t.np ? 'N' + t.v : tv(t)).join('') : text;
}
/* T-SQL'den çevrilmiş SQLite metninde harmanlama noktalarını ck_() ile sarar. */
const CK_STOP = new Set(['AND', 'OR', 'NOT', 'WHERE', 'ON', 'WHEN', 'THEN', 'ELSE', 'SELECT', 'FROM', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'EXCEPT', 'INTERSECT', 'IS', 'IN', 'BETWEEN', 'LIKE', 'GLOB', 'ESCAPE', 'AS', 'BY', 'ASC', 'DESC', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'SET', 'VALUES', 'RETURNING', 'DISTINCT', 'ALL', 'NULLS', 'FIRST', 'LAST', 'ROWS', 'RANGE', 'GROUPS', 'PARTITION', 'OVER', 'WINDOW', 'USING', 'INTO', 'EXISTS', 'COLLATE', 'DO', 'UPDATE', 'DELETE', 'INSERT', 'WITH', 'RECURSIVE', 'FILTER']);
const CK_CMP = new Set(['=', '==', '<>', '!=', '<', '>', '<=', '>=']);
const CK_TEXTFN = /^(LOWER|UPPER|TLOWER_|TUPPER_|TRIM|LTRIM|RTRIM|SUBSTR|SUBSTRING|SUBSTRING_|REPLACE|TREPLACE_|LEFT_|RIGHT_|LEFT|RIGHT|CONCAT|CONCAT_WS|FORMAT_|REPLICATE_|STUFF_|REVERSE_|STR_|DATENAME_|CHAR|NCHAR|QUOTENAME_|SOUNDEX|TSOUNDEX_|PRINTF|STRING_AGG|GROUP_CONCAT|TRANSLATE_|INITCAP_)$/;
/* Birleşik sorgunun (UNION/EXCEPT/INTERSECT) sonundaki ORDER BY yalnız sütun adı kabul eder; harmanlama anahtarı
   uygulanabilsin diye sorgu SELECT * FROM (…) içine alınır ve sıralama dışarıda yapılır. */
function compoundOrderWrap(sql) {
  if (!/\b(UNION|EXCEPT|INTERSECT)\b/i.test(sql) || !/\bORDER\s+BY\b/i.test(sql)) return sql;
  const T = tokenize(sql); let dep = 0, sel = -1, comp = false, ord = -1, end = T.length;
  for (let k = 0; k < T.length; k++) {
    const x = T[k];
    if (isP(x, '(')) { dep++; continue; } if (isP(x, ')')) { dep--; continue; }
    if (dep) continue;
    if (isP(x, ';')) { end = k; break; }
    if (isW(x, 'SELECT') && sel < 0) sel = k;
    else if (sel >= 0 && isW(x, 'UNION', 'EXCEPT', 'INTERSECT')) comp = true;
    else if (comp && isW(x, 'ORDER') && isW(T[nx(T, k)], 'BY') && ord < 0) ord = k;
  }
  if (sel < 0 || !comp || ord < 0) return sql;
  let lim = end; for (let k = ord; k < end; k++) if (isW(T[k], 'LIMIT', 'OFFSET', 'FETCH')) { lim = k; break; }
  const items = txt(T.slice(nx(T, nx(T, ord) - 1) + 1, lim)).trim();
  if (!/^((`[^`]+`|"[^"]+"|[\p{L}_][\p{L}\p{N}_]*|\d+)(\s+(ASC|DESC))?(\s+NULLS\s+(FIRST|LAST))?\s*,\s*)*(`[^`]+`|"[^"]+"|[\p{L}_][\p{L}\p{N}_]*|\d+)(\s+(ASC|DESC))?(\s+NULLS\s+(FIRST|LAST))?$/iu.test(items)) return sql;
  /* ORDER BY 2 gibi sıra numaraları ilk SELECT listesindeki sütun adına çevrilir (ad bulunamazsa sorguya dokunulmaz) */
  let ordTxt = txt(T.slice(ord, lim));
  if (/(^|,|BY)\s*\d+\b/i.test(ordTxt)) {
    const names = []; let d2 = 0, st = nx(T, sel) ; if (isW(T[st], 'DISTINCT', 'ALL')) st = nx(T, st); let cur = [];
    for (let k = st; k < end; k++) { const x = T[k]; if (isP(x, '(')) d2++; else if (isP(x, ')')) d2--; if (!d2 && (isP(x, ',') || isW(x, 'FROM', 'UNION', 'EXCEPT', 'INTERSECT'))) { names.push(cur.filter(sigk)); cur = []; if (!isP(x, ',')) break; continue; } cur.push(x); }
    const nm = it => { const L = it[it.length - 1]; if (!L || !(L.k === 'w' || L.k === 'q') || (L.k === 'w' && /^(END|NULL|TRUE|FALSE|DISTINCT)$/.test(L.u))) return null; if (it.length === 1 || isW(it[it.length - 2], 'AS') || (it.length === 3 && isP(it[1], '.'))) return tv(L); if (it.length >= 2 && !isP(it[it.length - 2], '.') && !(it[it.length - 2].k === 'o')) return tv(L); return null; };
    let bad = false; ordTxt = ordTxt.replace(/(^|,|BY)(\s*)(\d+)\b/gi, (m, a, w, n) => { const it = names[+n - 1]; const v = it && nm(it); if (!v) { bad = true; return m; } return a + w + v; });
    if (bad) return sql;
  }
  return txt(T.slice(0, sel)) + 'SELECT * FROM (' + txt(T.slice(sel, ord)).replace(/\s+$/, '') + ') AS kx_birlesik ' + ordTxt + txt(T.slice(lim, T.length));
}
function collateSql(sql, dl) {
  if (!/['"\w]/.test(sql)) return sql;
  dl = dl || 'tsql';
  const CN = dl === 'tsql' ? null : (COLL_D[dl] || null); if (dl !== 'tsql' && !CN) return sql;
  const CI = collInfo(CN || TSQL_COLL);
  const FULL = dl === 'tsql' || CI.my, ORD = FULL || CI.pgWin; // FULL: karşılaştırma ve gruplama da harmanlamaya göre; ORD: yalnız sıralama (PostgreSQL'de eşitlik ikilidir)
  const ca = CN ? `, '${CN}'` : '';
  if (ORD) sql = compoundOrderWrap(sql);
  if (/^\s*(CREATE\s+(UNIQUE\s+)?(TABLE|INDEX|TEMP|TEMPORARY)|ALTER\s+TABLE|DROP|PRAGMA)\b/i.test(sql) && !/^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TABLE\s+[\w"\[\].]+\s+AS\s/i.test(sql)) return sql;
  const T = tokenize(sql);
  const N = T.length;
  const pre = new Map(), suf = new Map(), rep = new Map();
  const addWrap = (a, b, open, close) => { if (!pre.has(a)) pre.set(a, []); pre.get(a).push({ b, s: open }); if (!suf.has(b)) suf.set(b, []); suf.get(b).push({ a, s: close }); };
  const isStop = t => t && ((t.k === 'w' && CK_STOP.has(t.u)) || ((t.k === 'p' || t.k === 'o') && (CK_CMP.has(t.v) || t.v === ',' || t.v === ';')));
  const caseEnd = i => { let d = 0; for (let j = i; j < N; j++) { const t = T[j]; if (isP(t, '(')) { j = closeP(T, j); continue; } if (isW(t, 'CASE')) d++; else if (isW(t, 'END')) { d--; if (d === 0) return j; } } return N - 1; };
  const caseStart = i => { let d = 0; for (let j = i; j >= 0; j--) { const t = T[j]; if (isP(t, ')')) { j = openP(T, j); continue; } if (isW(t, 'END')) d++; else if (isW(t, 'CASE')) { d--; if (d === 0) return j; } } return 0; };
  const leftOf = i => { let j = pv(T, i), a = -1; while (j >= 0) { const t = T[j]; if (isP(t, '(')) break; if (isP(t, ')')) { j = openP(T, j); a = j; j = pv(T, j); continue; } if (isW(t, 'END')) { j = caseStart(j); a = j; j = pv(T, j); continue; } if (isStop(t) || isW(t, 'CASE')) break; a = j; j = pv(T, j); } return a; };
  const rightOf = i => { let j = nx(T, i), b = -1; while (j < N) { const t = T[j]; if (isP(t, ')')) break; if (isP(t, '(')) { j = closeP(T, j); b = j; j = nx(T, j); continue; } if (isW(t, 'CASE')) { j = caseEnd(j); b = j; j = nx(T, j); continue; } if ((isStop(t) && !isW(t, 'COLLATE')) || isW(t, 'END')) break; if (isW(t, 'COLLATE')) { const k = nx(T, j); b = k; j = nx(T, k); continue; } b = j; j = nx(T, j); } return b; };
  const sig = (a, b) => { const o = []; for (let k = a; k <= b; k++) if (sigk(T[k])) o.push(k); return o; };
  const isDateLit = t => t.k === 's' && /^'\d{4}-\d\d(-\d\d)?([ T]\d\d:\d\d(:\d\d(\.\d+)?)?)?'$/.test(t.v);
  const isNumLit = t => t.k === 's' && /^'-?\d+(\.\d+)?'$/.test(t.v);
  const textish = (a, b) => {
    if (a < 0 || b < a) return 0;
    let tx = 0;
    for (let k = a; k <= b; k++) { const t = T[k]; if (!sigk(t)) continue;
      if (isP(t, '(')) { const c = closeP(T, k); const f = nx(T, k); if (!isW(T[f], 'SELECT', 'WITH') && !(k > a && T[pv(T, k)].k === 'w')) { const r = textish(f, pv(T, c)); if (r < 0) return -1; if (r) tx = 1; } k = c; continue; }
      if (isW(t, 'CASE')) { const e = caseEnd(k); let st = -1; for (let j = k; j <= e; j++) { if (isP(T[j], '(')) { j = closeP(T, j); continue; } if (isW(T[j], 'THEN', 'ELSE')) st = nx(T, j); else if (isW(T[j], 'WHEN', 'END') && st >= 0) { const r = textish(st, pv(T, j)); if (r < 0) return -1; if (r) tx = 1; st = -1; } } k = e; continue; }
      if (t.k === 's') { if (isDateLit(t)) return -1; if (!isNumLit(t)) tx = 1; continue; }
      if (t.k === 'w') { const nt = T[nx(T, k)]; const low = t.u.toLowerCase();
        if (isP(nt, '(')) { if (/^(CK_|TMIN_|TMAX_|TYPEOF)$/.test(t.u)) return -1; if (CK_TEXTFN.test(t.u) || (/^(CAST|CONVERT)$/.test(t.u) && /\bAS\s+(N?VARCHAR|N?CHAR|TEXT|NTEXT)\b/i.test(txt(T.slice(nx(T, k), closeP(T, nx(T, k)) + 1))))) tx = 1; k = closeP(T, nx(T, k)); continue; }
        if (DATE_COLS.has(low) || DT_COLS.has(low)) return -1;
        if (TEXT_COLS.has(low) && !isP(nt, '.')) tx = 1; }
      if (isP(t, '||')) tx = 1; }
    return tx;
  };
  /* Sıralama/gruplama öğesi metin olabilir mi? Bilinen sayısal/tarih sütunu ve metin içermeyen ifade sarılmaz; bilinmeyen takma ad sarılır. */
  const needCk = (a, b) => { const t = textish(a, b); if (t < 0) return false; if (t === 1) return true; const ks = sig(a, b); if (collateIn(a, b)) return true;
    const lastW = ks.length && T[ks[ks.length - 1]]; const simple = ks.length === 1 || (ks.length === 3 && isP(T[ks[1]], '.'));
    if (simple && lastW && (lastW.k === 'w' || lastW.k === 'q')) { const nm = lastW.v.replace(/^[\["`]|[\]"`]$/g, '').toLowerCase(); return !ALL_COLS.has(nm) || TEXT_COLS.has(nm); }
    return false; };
  /* COLLATE adı (sağdaki) */
  const collateIn = (a, b) => { for (const k of sig(a, b)) if (isW(T[k], 'COLLATE')) { const nk = nx(T, k); return { k, nk, name: T[nk].v.replace(/^\[|\]$/g, '') }; } return null; };
  const wrapOp = (a, b, coll) => { const c = collateIn(a, b); const nm = c ? c.name : (coll || CN); if (c) { rep.set(c.k, ''); rep.set(c.nk, ''); } addWrap(a, b, 'ck_(', nm ? `, '${nm}')` : ')'); };
  const distinctJobs = [];
  let setDepth = -1; const D = depthAt(T);
  for (let i = 0; i < N; i++) {
    const t = T[i]; if (!sigk(t)) continue;
    if (isW(t, 'SET')) { setDepth = D[i]; continue; }
    if (setDepth === D[i] && isW(t, 'WHERE', 'FROM', 'RETURNING')) setDepth = -1;
    /* karşılaştırma */
    if ((t.k === 'o' || t.k === 'p') && CK_CMP.has(t.v) && setDepth !== D[i]) {
      if (!ORD || (!FULL && !['<', '>', '<=', '>='].includes(t.v))) continue;
      const a = leftOf(i), b = rightOf(i); if (a < 0 || b < 0) continue;
      const lt = textish(a, pv(T, i)), rt2 = textish(nx(T, i), b);
      if (lt < 0 || rt2 < 0 || (lt + rt2) === 0) continue;
      const cl = collateIn(a, pv(T, i)) || collateIn(nx(T, i), b);
      if (!cl && (t.v === '=' || t.v === '<>' || t.v === '!=') && COLL_DB) { const L = sig(a, pv(T, i)), R = sig(nx(T, i), b);
        const ref = S2 => S2.length === 3 && isP(T[S2[1]], '.') && (T[S2[0]].k === 'w' || T[S2[0]].k === 'q') && (T[S2[2]].k === 'w' || T[S2[2]].k === 'q') ? [T[S2[0]].v.replace(/^[\["`]|[\]"`]$/g, ''), T[S2[2]].v.replace(/^[\["`]|[\]"`]$/g, '')] : null;
        const rl = ref(L), rr = ref(R);
        if (rl && rr) { const tab = al => { if (new RegExp('\\bWITH\\b[\\s\\S]*\\b' + al + '\\s+AS\\s*\\(', 'i').test(sql)) return null; const m = sql.match(new RegExp('\\b(?:FROM|JOIN|,)\\s*([\\w.\\[\\]"`#]+)\\s+(?:AS\\s+)?' + al.replace(/[^\w]/g, '') + '\\b(?!\\s*\\.)', 'i')); if (m && !/^(SELECT|LATERAL)$/i.test(m[1])) return m[1].replace(/^dbo\./i, '').replace(/[\[\]"`]/g, '').replace(/^#/, 'tmp_'); if (new RegExp('\\b(?:FROM|JOIN)\\s+' + al.replace(/[^\w]/g, '') + '\\b', 'i').test(sql)) return al; return null; };
          const t1 = tab(rl[0]), t2 = tab(rr[0]); if (t1 && t2 && collStable(t1, rl[1], t2, rr[1], CN || TSQL_COLL)) continue; } }
      wrapOp(a, pv(T, i), cl && cl.name); wrapOp(nx(T, i), b, cl && cl.name); continue;
    }
    /* [NOT] IN (liste) */
    if (FULL && isW(t, 'IN') && isP(T[nx(T, i)], '(') && !isW(T[nx(T, nx(T, i))], 'SELECT', 'WITH', 'VALUES')) {
      let op = pv(T, i); const notK = isW(T[op], 'NOT') ? op : -1; const a = leftOf(notK >= 0 ? notK : i); if (a < 0) continue;
      const o = nx(T, i), c = closeP(T, o); const items = []; let s0 = nx(T, o);
      for (let k = s0; k <= c; k++) { if (isP(T[k], '(')) { k = closeP(T, k); continue; } if (k === c || (isP(T[k], ',') && D[k] === D[o] + 1)) { items.push([s0, pv(T, k)]); s0 = nx(T, k); } }
      const lt = textish(a, pv(T, notK >= 0 ? notK : i)); const anyT = items.some(([x, y]) => textish(x, y) === 1);
      if (lt < 0 || items.some(([x, y]) => textish(x, y) < 0) || (!lt && !anyT)) continue;
      const cl = collateIn(a, pv(T, notK >= 0 ? notK : i));
      wrapOp(a, pv(T, notK >= 0 ? notK : i), cl && cl.name); for (const [x, y] of items) if (y >= x) wrapOp(x, y, cl && cl.name); continue;
    }
    /* [NOT] IN (SELECT tek_sütun FROM ...): sol taraf ve alt sorgunun seçtiği ifade harmanlamaya göre karşılaştırılır */
    if (FULL && isW(t, 'IN') && isP(T[nx(T, i)], '(') && isW(T[nx(T, nx(T, i))], 'SELECT')) {
      const notK = isW(T[pv(T, i)], 'NOT') ? pv(T, i) : -1; const a = leftOf(notK >= 0 ? notK : i); if (a < 0) continue;
      const o = nx(T, i), c = closeP(T, o), sk = nx(T, o); let x0 = nx(T, sk);
      if (isW(T[x0], 'DISTINCT', 'ALL', 'TOP')) continue;
      let fromK = -1, bad = false; for (let k = x0; k < c; k++) { if (isP(T[k], '(')) { k = closeP(T, k); continue; } if (isP(T[k], ',') || isW(T[k], 'UNION', 'EXCEPT', 'INTERSECT')) { bad = true; break; } if (isW(T[k], 'FROM') && fromK < 0) fromK = k; }
      if (bad) continue; const y0 = pv(T, fromK >= 0 ? fromK : c); if (y0 < x0) continue;
      const lt = textish(a, pv(T, notK >= 0 ? notK : i)), it = textish(x0, y0);
      if (lt < 0 || it < 0 || (!lt && !it)) continue;
      const cl = collateIn(a, pv(T, notK >= 0 ? notK : i));
      wrapOp(a, pv(T, notK >= 0 ? notK : i), cl && cl.name); wrapOp(x0, y0, cl && cl.name); continue;
    }
    /* BETWEEN */
    if (ORD && isW(t, 'BETWEEN')) {
      const nk = pv(T, i); const notK = isW(T[nk], 'NOT') ? nk : -1; const a = leftOf(notK >= 0 ? notK : i); if (a < 0) continue;
      let j = nx(T, i), andK = -1; for (; j < N; j++) { if (isP(T[j], '(')) { j = closeP(T, j); continue; } if (isW(T[j], 'AND') && D[j] === D[i]) { andK = j; break; } }
      if (andK < 0) continue; const b = rightOf(andK); if (b < 0) continue;
      const xs = [[a, pv(T, notK >= 0 ? notK : i)], [nx(T, i), pv(T, andK)], [nx(T, andK), b]];
      const tt = xs.map(([x, y]) => textish(x, y)); if (tt.some(v => v < 0) || !tt.some(v => v > 0)) continue;
      for (const [x, y] of xs) wrapOp(x, y); continue;
    }
    /* [NOT] LIKE */
    if (FULL && isW(t, 'LIKE')) {
      const nk = pv(T, i); const notK = isW(T[nk], 'NOT') ? nk : -1; const a = leftOf(notK >= 0 ? notK : i); if (a < 0) continue;
      const b = rightOf(i); if (b < 0) continue; let e = b, escK = -1; const nn = nx(T, b); if (isW(T[nn], 'ESCAPE')) { escK = nn; e = nx(T, nn); }
      const cl = collateIn(a, pv(T, notK >= 0 ? notK : i)) || collateIn(nx(T, i), b);
      if (cl) { rep.set(cl.k, ''); rep.set(cl.nk, ''); }
      addWrap(a, e, notK >= 0 ? '(NOT tlike_(' : 'tlike_(', (escK < 0 ? (CI.my ? ", '\\'" : ', NULL') : '') + (cl ? `, '${cl.name}'` : ca) + (notK >= 0 ? '))' : ')'));
      if (notK >= 0) rep.set(notK, ''); rep.set(i, ','); if (escK >= 0) rep.set(escK, ','); continue;
    }
    /* basit CASE x WHEN 'a' */
    if (FULL && isW(t, 'CASE') && !isW(T[nx(T, i)], 'WHEN')) {
      const ce = caseEnd(i); const xs = []; let s0 = nx(T, i);
      for (let k = s0; k <= ce; k++) { if (isP(T[k], '(')) { k = closeP(T, k); continue; } if (isW(T[k], 'CASE') && k !== i) { k = caseEnd(k); continue; } if (isW(T[k], 'WHEN', 'THEN', 'ELSE', 'END')) { if (isW(T[k], 'WHEN', 'THEN') && s0 <= pv(T, k)) xs.push([s0, pv(T, k), T[k].u]); s0 = nx(T, k); } }
      const opers = xs.filter(x => x[2] === 'WHEN'); // [önce: case ifadesi (WHEN'den önceki), sonra WHEN değerleri (THEN'den önceki)]
      const vals = xs.filter(x => x[2] === 'THEN').map(x => [x[0], x[1]]);
      if (!opers.length) continue; const head = [opers[0][0], opers[0][1]];
      const all = [head, ...vals]; const tt = all.map(([x, y]) => textish(x, y)); if (tt.some(v => v < 0) || !tt.some(v => v > 0)) continue;
      for (const [x, y] of all) wrapOp(x, y); continue;
    }
    /* ORDER BY / PARTITION BY / GROUP BY öğeleri */
    if (isW(t, 'BY') && isW(T[pv(T, i)], 'ORDER', 'PARTITION', 'GROUP')) {
      const kind = T[pv(T, i)].u;
      if (!ORD || (!FULL && kind !== 'ORDER')) continue;
      if (kind === 'ORDER') { // birleşik sorguda (UNION) ORDER BY yalnız sütun adı kabul eder: dokunma
        let k = pv(T, pv(T, i)), comp = false; for (; k >= 0; k--) { if (isP(T[k], ')')) { k = openP(T, k); continue; } if (isP(T[k], '(')) break; if (isW(T[k], 'UNION', 'EXCEPT', 'INTERSECT')) { comp = true; break; } } if (comp) continue; }
      let s0 = nx(T, i);
      const ends = j => { const x = T[j]; return !x || isP(x, ')') || isP(x, ';') || isW(x, 'LIMIT', 'OFFSET', 'HAVING', 'UNION', 'EXCEPT', 'INTERSECT', 'ROWS', 'RANGE', 'GROUPS', 'WINDOW', 'ORDER', 'FETCH', 'FOR', 'SELECT', 'FROM', 'WHERE'); };
      let j = s0; const items = []; let cur = s0;
      for (; j < N; j = nx(T, j)) { if (j >= N) break; const x = T[j]; if (isP(x, '(')) { j = closeP(T, j); continue; } if (isW(x, 'CASE')) { j = caseEnd(j); continue; } if (ends(j)) break; if (isP(x, ',')) { items.push([cur, pv(T, j)]); cur = nx(T, j); } }
      items.push([cur, pv(T, j)]);
      for (let [x, y] of items) { if (y < x) continue;
        let ks = sig(x, y); while (ks.length > 1 && (isW(T[ks[ks.length - 1]], 'ASC', 'DESC', 'FIRST', 'LAST', 'NULLS'))) { ks.pop(); } y = ks[ks.length - 1];
        if (ks.length === 1 && T[ks[0]].k === 'n') continue; // sıra numarası
        if (!needCk(x, y)) continue;
        wrapOp(x, y); }
      continue;
    }
    /* COUNT(DISTINCT x) */
    if (FULL && isW(t, 'COUNT') && isP(T[nx(T, i)], '(') && isW(T[nx(T, nx(T, i))], 'DISTINCT')) {
      const o = nx(T, i), c = closeP(T, o), s0 = nx(T, nx(T, o)); if (pv(T, c) >= s0 && needCk(s0, pv(T, c))) wrapOp(s0, pv(T, c)); continue;
    }
    /* MIN/MAX(metin) */
    if (ORD && isW(t, 'MIN', 'MAX') && isP(T[nx(T, i)], '(')) {
      const o = nx(T, i), c = closeP(T, o); const inner = sig(nx(T, o), pv(T, c)); if (inner.some(k => isP(T[k], ',') && D[k] === D[o] + 1)) continue;
      if (isW(T[nx(T, c)], 'OVER')) continue; // pencere: sql.js toplamı pencere işlevi olamaz
      { const f = inner[0], L = inner[inner.length - 1]; const plain = (inner.length === 1 || (inner.length === 3 && isP(T[inner[1]], '.'))) && T[L].k === 'w' && TEXT_COLS.has(T[L].u.toLowerCase()); const fn = T[f] && T[f].k === 'w' && CK_TEXTFN.test(T[f].u) && isP(T[nx(T, f)], '(') && closeP(T, nx(T, f)) === L; if (!plain && !fn) continue; }
      if (textish(nx(T, o), pv(T, c)) === 1) { rep.set(i, t.u === 'MIN' ? 'tmin_' : 'tmax_'); rep.set(c, (ca || ', NULL') + ')'); } // tmin_/tmax_ her zaman iki argümanlı continue;
    }
    /* UPPER/LOWER/REPLACE/CHARINDEX harmanlamaya göre */
    if (dl === 'tsql' && isW(t, 'UPPER', 'LOWER', 'REPLACE') && isP(T[nx(T, i)], '(')) { rep.set(i, { UPPER: 'tupper_', LOWER: 'tlower_', REPLACE: 'treplace_' }[t.u]); continue; }
    if (dl !== 'tsql' && isW(t, 'UPPER', 'LOWER', 'INITCAP_', 'INSTR', 'LOCATE') && isP(T[nx(T, i)], '(')) { // MySQL: REPLACE ikilidir, LOCATE/INSTR harmanlamaya göre; PostgreSQL: harf dönüşümü yerel ayara göre
      if ((t.u === 'INSTR' || t.u === 'LOCATE') && !CI.my) continue; if (t.u === 'INITCAP_' && CI.my) continue;
      rep.set(i, { UPPER: 'tupper_', LOWER: 'tlower_', INITCAP_: 'tinitcap_', INSTR: 'tinstr_', LOCATE: 'tlocate_' }[t.u]); rep.set(closeP(T, nx(T, i)), ca + ')'); continue; }
    /* SELECT DISTINCT → GROUP BY anahtarlar */
    if (FULL && isW(t, 'DISTINCT') && isW(T[pv(T, i)], 'SELECT')) {
      const d = D[i]; let fromK = -1, endK = N, hasGroup = false, ordK = -1;
      for (let k = nx(T, i); k < N; k++) { const x = T[k]; if (isP(x, '(')) { k = closeP(T, k); continue; } if (isP(x, ')') || isP(x, ';')) { endK = k; break; } if (D[k] !== d) continue; if (isW(x, 'FROM') && fromK < 0) fromK = k; if (isW(x, 'GROUP')) hasGroup = true; if ((isW(x, 'ORDER', 'LIMIT', 'UNION', 'EXCEPT', 'INTERSECT', 'WINDOW')) && ordK < 0) ordK = k; }
      if (hasGroup || fromK < 0) continue;
      const list = T.slice(nx(T, i), fromK); if (/\b(COUNT|SUM|AVG|MIN|MAX|GROUP_CONCAT|STRING_AGG|TOTAL|OVER|MEDIAN|VARIANCE|VAR_\w+|STDDEV\w*|STDEV\w*|PERCENTILE\w*|APPROX\w*|TAVG_|TMIN_|TMAX_|JSON_GROUP_\w+|ANY_VALUE)\s*\(|\bOVER\b|\*/i.test(txt(list).replace(/'[^']*'/g, ''))) continue;
      const exprRanges = []; let st = nx(T, i), ok = true;
      for (let k = st; k <= fromK; k++) { if (isP(T[k], '(')) { k = closeP(T, k); continue; } if (k === fromK || (isP(T[k], ',') && D[k] === d)) { const ks = sig(st, pv(T, k)); const n = ks.length; if (!n) { ok = false; break; } let e = ks[n - 1]; if (n >= 3 && isW(T[ks[n - 2]], 'AS')) e = ks[n - 3]; else if (n >= 2 && (T[ks[n - 1]].k === 'w' || T[ks[n - 1]].k === 'q') && !isP(T[ks[n - 2]], '.') && T[ks[n - 2]].k !== 'o' && !isP(T[ks[n - 2]], '(') && !isW(T[ks[n - 1]], 'END')) e = ks[n - 2]; exprRanges.push([ks[0], e]); st = nx(T, k); } }
      if (!ok || !exprRanges.length) continue;
      if (!exprRanges.some(([x, y]) => needCk(x, y))) continue; // metin yok: SQLite DISTINCT yeterli
      distinctJobs.push({ at: ordK >= 0 ? ordK : endK, ranges: exprRanges });
      continue;
    }
    /* sütun ifadesindeki kalan COLLATE ad → kaldır */
    if (isW(t, 'COLLATE') && !rep.has(i)) { rep.set(i, ''); rep.set(nx(T, i), ''); }
  }
  const render = (a, b) => { let o = ''; for (let k = a; k <= b; k++) { const p = (pre.get(k) || []).filter(w => w.b <= b && w.b >= 0); o += p.slice().sort((x, y) => y.b - x.b).map(w => w.s).join(''); o += rep.has(k) ? rep.get(k) : tv(T[k]); const s = (suf.get(k) || []).filter(w => w.a >= a); o += s.slice().sort((x, y) => y.a - x.a).map(w => w.s).join(''); } return o; };
  for (const j of distinctJobs) { const gb = ' GROUP BY ' + j.ranges.map(([x, y]) => `ck_(${render(x, y)})`).join(', ') + ' '; if (j.at >= N) suf.set(N - 1, [...(suf.get(N - 1) || []), { a: -1, s: gb }]); else { if (!pre.has(j.at)) pre.set(j.at, []); pre.get(j.at).unshift({ b: -1, s: gb }); } }
  if (!pre.size && !suf.size && !rep.size) return sql;
  let out = '';
  for (let i = 0; i < N; i++) {
    const p = pre.get(i); if (p) out += p.slice().sort((x, y) => y.b - x.b).map(w => w.s).join('');
    out += rep.has(i) ? rep.get(i) : tv(T[i]);
    const s = suf.get(i); if (s) out += s.slice().sort((x, y) => y.a - x.a).map(w => w.s).join('');
  }
  return out;
}

function register(db) {
  const F = (name, fn, variadic) => { if (variadic) Object.defineProperty(fn, 'length', { value: -1 }); db.create_function(name, fn); };
  /* SQLite'ın UPPER ve LOWER'ı yalnız ASCII dönüştürür; Türkçe metinler bozulmasın diye yerine yazılır. E-posta içeren metinlerde i/I İngilizce kurala göre çevrilir. */
  F('upper', s => trUpper(s)); F('lower', s => trLower(s));
  F('ozy_tur_', () => (++OZY_N > OZY_SINIR ? fnErr('Özyinelemeli sorgu 1.000.000 satırı aştı ve durduruldu. Özyinelemeli bölümde durma koşulu eksik olabilir (ör. WHERE n < 100).') : 1));
  F('ascii_upper_', s => s === null || s === undefined ? null : String(s).toUpperCase());
  F('dateadd_', (pt, n, v) => dateadd(part(pt), n, v));
  /* PostgreSQL tarih ± değer: türe çalışırken bakılır. tarih ± sayı → tarih; tarih - tarih → gün (tam sayı), saat varsa kesirli gün; ikisi de sayıysa düz işlem */
  const pgTarihIslem = (a, b, yon) => {
    if (a === null || a === undefined || b === null || b === undefined) return null;
    const as = typeof a === 'number', bs = typeof b === 'number';
    if (as && bs) return a + yon * b;
    const pa = as ? null : pd(a), pb = bs ? null : pd(b);
    if (pa && bs) return dateadd('day', yon * b, a);
    if (as && pb && yon > 0) return dateadd('day', a, b);
    if (pa && pb && yon < 0) return !pa.t && !pb.t ? dayNum(pa) - dayNum(pb) : (D(pa).getTime() - D(pb).getTime()) / 86400000;
    if (pa && typeof b === 'string' && /^\s*-?\d+\s*$/.test(b)) return dateadd('day', yon * Number(b), a);
    const r = Number(a) + yon * Number(b); return Number.isFinite(r) ? r : null;
  };
  F('pgdsub_', (a, b) => pgTarihIslem(a, b, -1));
  F('pgdadd_', (a, b) => pgTarihIslem(a, b, 1));
  /* Oracle: tarih - tarih = kesirli gün (saniye hassasiyeti), tarih ± sayı = tarih (kesir saat olur); iki taraf da sayıysa düz işlem */
  /* Oracle: bölünen sıfırsa MOD(a, 0) = a; sonuç bölünenin işaretini taşır */
  F('oramod_', (a, b) => { if (a === null || a === undefined || b === null || b === undefined) return null; const x = Number(a), y = Number(b); if (!Number.isFinite(x) || !Number.isFinite(y)) return null; if (y === 0) return x; const k = Number((x % y).toPrecision(12)); return Math.abs(Math.abs(k) - Math.abs(y)) < Math.abs(y) * 1e-9 ? 0 : k; /* 1 % 0.1 kayan noktada 0.0999… kalır, Oracle 0 der */ });
  /* Oracle ADD_MONTHS: tarih ayın son günüyse sonuç da ayın son günüdür (29 Şubat 2024 + 1 ay = 31 Mart), saat korunur (kesit-5-04) */
  F('oraaddmonths_', (v, n) => { const p = pd(v); if (!p || n === null || n === undefined) return null; const son = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate(); const r = addMonths(p, Math.trunc(Number(n))); if (p.d === son) r.d = new Date(Date.UTC(r.y, r.mo, 0)).getUTCDate(); return fmtD(D(r), p.t); });
  F('orakirp_', v => typeof v === 'string' && pd(v) ? tarihKirp(v, 'DD') : v);
  F('oratarih_', function (a, b, yon) {
    if (a === null || a === undefined || b === null || b === undefined) return null;
    const pa = typeof a === 'number' ? null : pd(a), pb = typeof b === 'number' ? null : pd(b), an = p => D(p).getTime();
    if (pa && pb) return yon < 0 ? Math.round((an(pa) - an(pb)) / 1000) / 86400 : null;
    const p = pa || pb, n = Number(pa ? b : a); if (!Number.isFinite(n)) return null; if (!p) return Number(a) + yon * Number(b); if (!pa && yon < 0) return null;
    const r = new Date(an(p) + yon * Math.round(n * 86400) * 1000); return fmtD(r, p.t || r.getUTCHours() + r.getUTCMinutes() + r.getUTCSeconds() > 0);
  }, true);
  F('ivpart_', (pt, gun) => { if (gun === null || gun === undefined) return null; const sn = Math.round(Number(gun) * 86400); if (!Number.isFinite(sn)) return null; const y = sn < 0 ? -1 : 1, m = Math.abs(sn); const r = pt === 'day' ? Math.floor(m / 86400) : pt === 'hour' ? Math.floor((m % 86400) / 3600) : pt === 'minute' ? Math.floor((m % 3600) / 60) : m % 60; return r === 0 ? 0 : y * r; });
  F('roundeven_', v => { if (v === null || v === undefined) return null; const n = Number(v); if (!Number.isFinite(n)) return null; const k = Math.floor(n); const f = n - k; return f === 0.5 ? (k % 2 === 0 ? k : k + 1) : Math.round(n); });
  /* Oracle DATE + kesirli gün: 0.5 = 12 saat (saat kısmı oluşursa yazılır) */
  F('dayaddf_', (n, v) => { const p = pd(v); if (!p || n === null) return null; const r = new Date(D(p).getTime() + Math.round(Number(n) * 86400) * 1000); return fmtD(r, p.t || r.getUTCHours() + r.getUTCMinutes() + r.getUTCSeconds() > 0); });
  F('substring_index_', (str, delim, cnt) => { if (str === null || delim === null || cnt === null) return null; str = String(str); delim = String(delim); const n = Math.trunc(Number(cnt)); if (!delim || !n) return ''; const parts = str.split(delim); return n > 0 ? parts.slice(0, n).join(delim) : parts.slice(n).join(delim); });
  F('datediff_', (pt, a, b) => datediff(part(pt), a, b));
  F('myjson_sort_', s => { if (s === null || s === undefined) return null; try { const srt = v => Array.isArray(v) ? v.map(srt) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((x, y) => { const u8 = z => unescape(encodeURIComponent(z)).length, bx = u8(x), by = u8(y); return bx - by || (x < y ? -1 : x > y ? 1 : 0); }).map(k => [k, srt(v[k])])) : v; return JSON.stringify(srt(JSON.parse(s))); } catch (e) { return s; } });
  F('mysql_tsdiff_', (pt, a, b) => mysqlTsDiff(part(pt), a, b));
  F('datepart_', (pt, v) => datepart(part(pt), v));
  F('datename_', (pt, v) => { const p = pd(v); if (!p) return null; pt = part(pt); if (pt === 'month') return MONTHS_EN[p.mo - 1]; if (pt === 'weekday') return DAYS_EN[D(p).getUTCDay()]; const r = datepart(pt, v); return r === null ? null : String(r); });
  F('datetrunc_', (pt, v) => datetrunc(pt, v));
  F('extract_', (pt, v) => { pt = part(pt); return pt === 'epoch' ? (pd(v) ? D(pd(v)).getTime() / 1000 : null) : datepart(pt, v); });
  F('eomonth_', function (v, n) { const p = pd(v); if (!p) return null; const q = addMonths(Object.assign({}, p, { d: 1 }), Number(n || 0)); return fmtD(new Date(Date.UTC(q.y, q.mo, 0)), false); }, true);
  F('datefromparts_', (y, m, d) => (y === null || m === null || d === null) ? null : fmtD(new Date(Date.UTC(y, m - 1, d)), false));
  F('getdate_', () => { const n = new Date(); return n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate()) + ' ' + p2(n.getHours()) + ':' + p2(n.getMinutes()) + ':' + p2(n.getSeconds()); });
  F('mysql_datediff_', (a, b) => { const A = pd(a), B = pd(b); return A && B ? dayNum(A) - dayNum(B) : null; });
  F('months_between_', (a, b) => { const A = pd(a), B = pd(b); if (!A || !B) return null; return (A.y * 12 + A.mo) - (B.y * 12 + B.mo) + (A.d - B.d) / 31; });
  F('format_', function (v, f, c) { return dnetFormat(v, f, c); }, true);
  F('to_char_', function (v, f, pg) { return oraFormat(v, f, pg); }, true);
  /* PostgreSQL TO_DATE takvimde olmayan günü sonraki aya kaydırmaz, hata verir (kesit-2-04) */
  F('pgto_date_', function (v) { const p = pd(v); if (!p) return null; if (p.mo < 1 || p.mo > 12 || p.d < 1 || p.d > new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate()) fnErr('ERROR: date/time field value out of range: "' + v + '"'); return fmtD(D(p), p.t); }, true);
  F('to_date_', function (v) { const p = pd(v); return p ? fmtD(D(p), p.t) : null; }, true);
  F('date_format_', (v, f) => mysqlFormat(v, f));
  F('convert_style_', (v, s) => convertStyle(v, s));
  F('len_', s => s === null ? null : String(s).replace(/\s+$/, '').length);
  /* SQL Server ondalık (DECIMAL) aritmetiği kesindir: 57922,35 → 57922,4. Kayan noktadaki 57922,349999… payını 15 anlamlı basamakla giderir */
  F('cp1252_', s => s === null || s === undefined ? null : typeof s === 'string' ? cp1252Fit(s) : s);
  F('ck_', function (x, c) { return collKey(x, c); }, true);
  F('tlike_', function (x, p, e, c) { return collLike(x, p, e, c); }, true);
  F('tinitcap_', function (x, c) { return collInitcap(x, c); }, true);
  F('tinstr_', function (s, sub, c) { return collCharIndex(sub, s, 1, c); }, true);
  F('tlocate_', function (...a) { const c = a.length && typeof a[a.length - 1] === 'string' && /^utf8mb4_/i.test(a[a.length - 1]) ? a.pop() : undefined; return collCharIndex(a[0], a[1], a[2] || 1, c); }, true);
  F('ora_upper_', x => { if (x === null || x === undefined) return null; let o = ''; for (const c of String(x)) o += collUpperCh(c, false); return o; });
  F('ora_lower_', x => { if (x === null || x === undefined) return null; let o = ''; for (const c of String(x)) o += collLowerCh(c, false); return o; });
  F('tupper_', function (x, c) { return collUpper(x, c); }, true);
  F('tlower_', function (x, c) { return collLower(x, c); }, true);
  F('treplace_', function (x, f, r, c) { return collReplace(x, f, r, c); }, true);
  try {
    const best = dir => ({ init: () => ({ v: null, k: null }), step: (st, v, c) => { if (v === null || v === undefined) return st; const k = collKey(v, c); if (st.k === null || (typeof k === typeof st.k ? (dir < 0 ? k < st.k : k > st.k) : (dir < 0 ? typeof k === 'number' : typeof k !== 'number'))) { st.v = v; st.k = k; } return st; }, finalize: st => st.v });
    db.create_aggregate('tmin_', best(-1)); db.create_aggregate('tmax_', best(1));
  } catch (e) { /* eski sql.js: create_aggregate yok */ }
  F('tsoundex_', s => tsoundex(s));
  F('tdifference_', (a, b) => { const x = tsoundex(a), y = tsoundex(b); if (x === null || y === null) return null; if (x === '0000' || y === '0000') return x === y ? 4 : 0; let n = 0; for (let i = 0; i < 4; i++) if (x[i] === y[i]) n++; return n; });
  F('tround_', (x, n) => { if (x === null || n === null) return null; const p = Math.pow(10, n); const v = Number((Math.abs(x) * p).toPrecision(15)); return Math.sign(x) * Math.floor(v + 0.5) / p; });
  F('myscl_', v => v === null || v === undefined || typeof v === 'number' && Number.isInteger(v) && !(typeof v === 'number' && Object.is(v, -0)) ? (typeof v === 'string' ? null : 0) : null); // çalışma anında ölçek: tamsayı 0, diğerleri kayan nokta
  F('mymax_', (a, b) => a === null || b === null ? null : Math.max(a, b));
  F('tcatchk_', v => { if (typeof v === 'number') throw 'TSQL_CONV_245'; return v; });
  F('myusub_', (a, b) => { if (a === null || b === null) return null; const v = a - b; if (v < 0) throw 'MYSQL_UNSIGNED_OUT_OF_RANGE'; return v; });
  F('mydiv_', (a, b, sa, sb) => { if (a === null || b === null) return null; a = +a; b = +b; if (!b) return null; const v = a / b; if (sa === null || sb === null) return v; const s = Math.min(sa + 4, 30); if (s > 14) return v; const q = Math.pow(10, s); const w = Number((Math.abs(v) * q).toPrecision(15)); return Math.sign(v) * Math.floor(w + 0.5) / q; });
  F('myavg_', (v, allInt) => v === null || allInt !== 1 ? v : Math.round(v * 1e4) / 1e4); // MySQL: tamsayı ortalaması DECIMAL(… ,4)
  F('tavg_', (v, allInt) => { if (v === null || allInt !== 1) return v; const t = Math.trunc(v); if (t !== v) tavgCut = true; return t; });
  F('left_', (s, n, pg) => s === null || (pg && n === null) ? null : String(s).slice(0, pg ? n : Math.max(0, n)), true);
  F('right_', (s, n, pg) => s === null || (pg && n === null) ? null : (n < 0 && pg ? String(s).slice(-n) : n <= 0 ? '' : String(s).slice(-n)), true);
  F('pgsayi_', (v, tip) => { if (typeof v !== 'string') return v; const t = v.trim(), hata = 'invalid input syntax for type ' + tip + ': "' + v + '"';
    if (!/int/.test(tip)) return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) || /^([-+]?inf(inity)?|nan)$/i.test(t) ? t : fnErr('ERROR: ' + hata);
    if (!/^[-+]?\d+(_\d+)*$/.test(t)) return fnErr('ERROR: ' + hata);
    const n = Number(t.replace(/_/g, '')), ust = { smallint: 32768, integer: 2147483648, bigint: 2 ** 63 }[tip]; return n >= ust || n < -ust ? fnErr(`ERROR: value "${v}" is out of range for type ${tip}`) : n; });
  F('replicate_', (s, n) => s === null ? null : String(s).repeat(Math.max(0, n)));
  F('reverse_', s => s === null ? null : [...String(s)].reverse().join(''));
  F('stuff_', (s, st, ln, ins) => s === null ? null : String(s).slice(0, st - 1) + (ins === null ? '' : ins) + String(s).slice(st - 1 + ln));
  F('charindex_', function (sub, s, st) { return collCharIndex(sub, s, st); }, true);
  F('patindex_', (pat, s) => { if (s === null) return null; const p = String(pat); const re = likeToRe(p.replace(/^%/, '').replace(/%$/, '')); const str = String(s); for (let i = 0; i < str.length; i++) if (re.test(str.slice(i))) return i + 1; return 0; });
  F('lpad_', function (s, n, c) { if (s === null) return null; s = String(s); c = c === undefined ? ' ' : String(c); if (s.length >= n) return s.slice(0, n); return (c.repeat(n)).slice(0, n - s.length) + s; }, true);
  F('rpad_', function (s, n, c) { if (s === null) return null; s = String(s); c = c === undefined ? ' ' : String(c); if (s.length >= n) return s.slice(0, n); return s + (c.repeat(n)).slice(0, n - s.length); }, true);
  F('initcap_', s => s === null ? null : String(s).toLocaleLowerCase('tr').replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('tr')));
  F('split_part_', (s, sep, n) => s === null ? null : (String(s).split(sep)[n - 1] || ''));
  F('nvl2_', (a, b, c) => a !== null ? b : c);
  F('decode_', function () { const a = [...arguments]; const x = a[0]; for (let i = 1; i + 1 < a.length; i += 2) if (a[i] === x || (a[i] === null && x === null) || String(a[i]) === String(x)) return a[i + 1]; return a.length % 2 === 0 ? a[a.length - 1] : null; }, true);
  F('choose_', function () { const a = [...arguments]; const i = a[0]; return i >= 1 && i < a.length ? a[i] : null; }, true);
  F('mysql_concat_', function () { const a = [...arguments]; if (a.some(x => x === null)) return null; return a.join(''); }, true);
  F('instr4_', function (s, sub, pos, occ) { if (s === null || sub === null) return null; s = String(s); sub = String(sub); pos = Number(pos || 1); occ = Number(occ || 1); if (pos > 0) { let i = pos - 2; for (let k = 0; k < occ; k++) { i = s.indexOf(sub, i + 1); if (i < 0) return 0; } return i + 1; } let i = s.length + pos + 1; for (let k = 0; k < occ; k++) { i = s.lastIndexOf(sub, i - 1); if (i < 0) return 0; } return i + 1; }, true);
  F('next_day_', function (v, dn) { const p = pd(v); if (!p || dn === null) return null; const names = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6, PAZ: 0, PZT: 1, SAL: 2, ÇAR: 3, CAR: 3, PER: 4, CUM: 5, CMT: 6 }; const key = String(dn).trim().toUpperCase(); let t = names[key.slice(0, 3)]; if (/^PAZARTES/.test(key)) t = 1; if (/^CUMARTES/.test(key)) t = 6; if (t === undefined) return null; const dt = D(p); let k = (t - dt.getUTCDay() + 7) % 7; if (k === 0) k = 7; return fmtD(new Date(dt.getTime() + k * 86400000), p.t); }, true);
  /* Oracle ROUND(tarih, birim): gün öğlede, saat 30. dakikada, ay 16'sında, çeyrek ikinci ayın 16'sında, yıl 1 Temmuz'da yukarı yuvarlanır */
  F('round_date_', function (v, f) { const p = pd(v); if (!p) return null; const ff = String(f || 'DD').toUpperCase(), ust = tarihKirp(v, ff);
    if (/^(MM|MONTH|MON|RM)$/.test(ff)) return p.d >= 16 ? fmtD(D(addMonths(pd(ust), 1)), false) : ust; if (/^(SYYYY|YYYY|YEAR|YYY|YY|Y)$/.test(ff)) return p.mo >= 7 ? `${p.y + 1}-01-01` : ust;
    if (ff === 'Q') { const a = (p.mo - 1) % 3; return a === 2 || (a === 1 && p.d >= 16) ? fmtD(D(addMonths(pd(ust), 3)), false) : ust; }
    const ek = /^(DD|DDD|J)$/.test(ff) ? 43200 : /^(HH|HH12|HH24)$/.test(ff) ? 1800 : ff === 'MI' ? 30 : /^(IW|WW|W|DAY|DY|D)$/.test(ff) ? 302400 : 0; const t = new Date(D(p).getTime() + ek * 1000); return tarihKirp(fmtD(t, true), ff); }, true);
  F('trunc_', function (v, f) { if (typeof v === 'string' && pd(v)) return tarihKirp(v, String(f || 'DD').toUpperCase()); if (v === null) return null; const k = Math.pow(10, Number(f || 0)); return Math.trunc(Number(v) * k) / k; }, true);
  F('oralastday_', v => { const p = pd(v); if (!p) return null; p.d = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate(); return fmtD(D(p), p.t); }); /* LAST_DAY saati korur */
  /* Oracle MONTHS_BETWEEN: aynı gün ya da ikisi de ay sonu ise tam sayı; değilse kalan gün ve saat 31'e bölünür */
  F('oramonths_', (a, b) => { const A = pd(a), B = pd(b); if (!A || !B) return null; const ay = (A.y - B.y) * 12 + A.mo - B.mo, son = p => p.d === new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate(); if (A.d === B.d || (son(A) && son(B))) return ay; const gun = p => p.d + (p.H * 3600 + p.Mi * 60 + p.S) / 86400; return ay + (gun(A) - gun(B)) / 31; });
  F('bicimtarih_', (v, f, d, ts) => bicimTarih(v, f, d, ts));
  F('tstr_', function (v, n, o) { if (v === null || v === undefined) return null; const w = n === undefined || n === null ? 10 : Number(n), k = Math.min(Number(o || 0), 16), x = tsYuvarla(Number(v), k); return x.length > w ? (x.split('.')[0].length > w ? '*'.repeat(w) : x.slice(0, w).replace(/\.$/, '').padStart(w)) : x.padStart(w); }, true);
  F('sayimetin_', (v, o, d) => { if (v === null || v === undefined) return null; const x = Number(v); if (typeof v !== 'number' && !Number.isFinite(x)) return String(v); if (o >= 0) return tsYuvarla(x, o);
    if (d === 'tsql') { if (x === 0) return '0'; let g = x.toPrecision(6); const us = Math.floor(Math.log10(Math.abs(Number(g)))); if (us < -5 || us >= 6) { const [m, e] = Number(g).toExponential().split('e'); return m + 'e' + e[0] + e.slice(1).padStart(3, '0'); } return String(Number(g)); }
    const y = String(Number(x.toPrecision(15))); return d === 'oracle' ? y.replace(/^(-?)0\./, '$1.') : y; }); /* Oracle 0.25'i .25 yazar (gerçek Oracle 23) */
  F('kalan_', (a, b) => { if (a === null || a === undefined || b === null || b === undefined) return null; const x = Number(a), y = Number(b); if (y === 0) return fnErr(SIFIR_ILETI || 'division by zero'); const k = Number((x % y).toPrecision(12)); return Math.abs(Math.abs(k) - Math.abs(y)) < Math.abs(y) * 1e-9 ? 0 : k; });
  const ivA = v => String(v).split('|').map(Number), ivY = (m, g, s) => { const am = Math.trunc(m); g += (m - am) * 30; const ag = Math.trunc(Number(g.toFixed(9))); s += (g - ag) * 86400; return am + '|' + ag + '|' + Number(s.toFixed(6)); };
  F('ivoku_', function (v, b) { if (v === null || v === undefined) return null; const z = ivOku(String(v), b || undefined); if (z === null) fnErr('ERROR: invalid input syntax for type interval: "' + v + '"'); return z; }, true);
  F('ivcarp_', (v, n) => { if (v === null || n === null || v === undefined || n === undefined) return null; const [m, g, s] = ivA(v), k = Number(n); return ivY(m * k, g * k, s * k); });
  F('ivtop_', (a, b, y) => { if (a === null || b === null) return null; const p = ivA(a), q = ivA(b); return p.map((x, i) => x + y * q[i]).join('|'); });
  F('ivkur_', (y, mo, w, g, h, mi, s) => [y, mo, w, g, h, mi, s].some(x => x === null) ? null : ivY(y * 12 + Number(mo), w * 7 + Number(g), h * 3600 + mi * 60 + Number(s)));
  F('ivbirim_', (n, b) => { if (n === null || b === null) return null; const k = Number(n), z = { DAY: [0, k, 0], HOUR: [0, 0, k * 3600], MINUTE: [0, 0, k * 60], SECOND: [0, 0, k], YEAR: [k * 12, 0, 0], MONTH: [k, 0, 0] }[String(b).trim().toUpperCase()]; if (!z) fnErr('ORA-01760: illegal argument for function'); return ivY(...z); });
  F('ivgun_', v => { if (v === null) return null; const [m, g, s] = ivA(v); return Math.round(((m * 30 + g) * 86400 + s) * 1000) / 1000 / 86400; });
  F('ivsn_', v => { if (v === null) return null; const [m, g, s] = ivA(v); return Math.round(((m * 30 + g) * 86400 + s) * 1000) / 1000; });
  F('ivyaz_', v => { if (v === null) return null; const z = ivBol(v), o = [], e = (n, a) => { if (n) o.push(n + ' ' + a + (Math.abs(n) === 1 ? '' : 's')); }; e(z.year, 'year'); e(z.month, 'mon'); e(z.day, 'day'); const [, , s] = ivA(v); if (s || !o.length) { const q = Math.abs(s), k = Number((q % 60).toFixed(6)); o.push((s < 0 ? '-' : '') + p2(Math.trunc(q / 3600)) + ':' + p2(Math.trunc((q % 3600) / 60)) + ':' + (k < 10 ? '0' : '') + k); } return o.join(' '); });
  F('ivekle_', (v, z, y) => { if (v === null || z === null || v === undefined) return null; let p = pd(v); if (!p) return null; const [m, g, s] = ivA(z); if (m) { const g0 = p.d; p = addMonths(p, y * m); if (p.d !== g0 && /^ORA/.test(SIFIR_ILETI || '')) fnErr('ORA-01839: date not valid for month specified'); } const ms = D(p).getTime() + y * (g * 86400 + s) * 1000; const kes = Math.round(ms) % 1000, tam = Math.floor(Math.round(ms) / 1000) * 1000; return fmtD(new Date(tam), p.t || s !== 0) + (kes ? '.' + String((kes + 1000) % 1000).padStart(3, '0').replace(/0+$/, '') : ''); });
  const ivBol = v => { const [m, g, s] = ivA(v), t = Math.trunc; return { year: t(m / 12), month: m % 12, day: g, hour: t(s / 3600), minute: t((s % 3600) / 60), second: s % 60, epoch: t(m / 12) * 31557600 + (m % 12) * 2592000 + g * 86400 + s, quarter: t((m % 12) / 3) + 1 }; };
  F('ivparca_', (b, v) => { if (v === null) return null; const z = ivBol(v)[b]; return z === undefined ? null : z; });
  /* PostgreSQL age(): önce yıl ve ay, sonra gün; gün eksiye düşerse küçük tarihin ayının gün sayısı eklenir */
  const yasIv = (a, b) => { const A = pd(a), B = pd(b); if (!A || !B) return null; const y = D(A) < D(B) ? -1 : 1, p = y < 0 ? B : A, q = y < 0 ? A : B; let s = (p.H - q.H) * 3600 + (p.Mi - q.Mi) * 60 + p.S - q.S, g = p.d - q.d, m = (p.y - q.y) * 12 + p.mo - q.mo; if (s < 0) { s += 86400; g--; } if (g < 0) { g += new Date(Date.UTC(q.y, q.mo, 0)).getUTCDate(); m--; } return [y * m || 0, y * g || 0, y * s || 0].join('|'); };
  F('ageiv_', yasIv); F('agep_', (b, x, y) => { const v = yasIv(x, y); if (v === null) return null; const z = ivBol(v)[b]; return z === undefined ? null : z; });
  F('age_', (x, y) => { const v = yasIv(x, y); if (v === null) return null; const z = ivBol(v), o = [], e = (n, a) => { if (n) o.push(n + ' ' + a + (n === 1 ? '' : 's')); }; e(z.year, 'year'); e(z.month, 'mon'); e(z.day, 'day'); if (z.hour || z.minute || z.second || !o.length) { const n = [z.hour, z.minute, z.second]; o.push((n.some(q => q < 0) ? '-' : '') + n.map(q => p2(Math.abs(q))).join(':')); } return o.join(' '); });
  F('mykalan_', (a, b) => { if (a === null || b === null || !Number(b)) return null; return Number((Number(a) % Number(b)).toPrecision(12)); });
  F('mytamdiv_', (a, b) => { if (a === null || b === null || !Number(b)) return null; return Math.trunc(Number((Number(a) / Number(b)).toPrecision(15))); });
  F('makedate_', (y, g) => y === null || g === null || g < 1 ? null : fmtD(new Date(Date.UTC(Number(y), 0, Number(g))), false));
  F('mystrdate_', (v, f) => { if (v === null || f === null) return null; const m = { d: 'DD', e: 'DD', m: 'MM', c: 'MM', Y: 'YYYY', y: 'YY', H: 'HH24', k: 'HH24', h: 'HH12', I: 'HH12', l: 'HH12', i: 'MI', s: 'SS', S: 'SS', M: 'MONTH', b: 'MON', p: 'AM', j: 'DDD', T: 'HH24:MI:SS' }; let bz = false; const g = String(f).replace(/%(.)/g, (q, c) => { if (!(c in m)) bz = true; return m[c]; }).replace(/[A-Za-z]+/g, q => q); if (bz) { const p = pd(v); return p ? fmtD(D(p), p.t) : null; } const e0 = lastFnError; try { return bicimTarih(v, g, 'mysql', /%[HkhIlisST]/.test(f)); } catch (e) { lastFnError = e0; return null; } });
  F('wsbirlestir_', function (a) { if (a === null || a === undefined) return null; const o = []; for (let i = 1; i < arguments.length; i++) if (arguments[i] !== null && arguments[i] !== undefined) o.push(String(arguments[i])); return o.join(String(a)); }, true);
  F('pgformat_', function (f) { if (f === null || f === undefined) return null; const A = [...arguments].slice(1); let n = 0; return String(f).replace(/%(?:(\d+)\$)?([sIL%])/g, (m, p, t) => { if (t === '%') return '%'; const v = A[p ? p - 1 : n++]; if (v === undefined) return fnErr('ERROR: too few arguments for format()'); if (t === 'L') return v === null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'"; if (t === 'I') return /^[a-z_][a-z0-9_]*$/.test(v) ? v : '"' + String(v).replace(/"/g, '""') + '"'; return v === null ? '' : String(v); }); }, true);
  F('orakalan_', (a, b) => { if (a === null || b === null) return null; const x = Number(a), y = Number(b); if (!y) return fnErr('ORA-01476: divisor is equal to zero'); const q = x / y, k = Math.floor(q), z = q - k, t = Math.abs(z - 0.5) < 1e-12 ? (k % 2 === 0 ? k : k + 1) : Math.round(q); return Number((x - y * t).toPrecision(12)) || 0; });
  F('oranum_', function (v, f) { if (v === null || v === undefined) return null; if (typeof v === 'number') return v; let x = String(v).trim(); if (f !== undefined && f !== null) x = x.replace(/[,$\s]/g, ''); if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(x)) return fnErr('ORA-01722: invalid number'); return Number(x); }, true);
  F('sifirnot_', () => { SIFIR_NOT = true; return null; });
  F('sifir_', () => fnErr(SIFIR_ILETI || 'division by zero'));
  F('isnumeric_', v => v !== null && v !== '' && !isNaN(Number(v)) ? 1 : 0);
  F('newid_', () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16).toUpperCase(); }));
  F('tsql_int_', (v, tr, ty) => { if (v === null) return null; if (typeof v === 'number') return Math.trunc(v); const t = String(v).trim(); if (t === '') return 0; if (/^[-+]?\d+$/.test(t)) return parseInt(t, 10); if (tr) return null; return fnErr(`Msg 245, Level 16, State 1: Conversion failed when converting the varchar value '${v}' to data type ${ty}.`); });
  F('tsql_dec_', (v, tr, p, sc) => { if (v === null) return null; let n; if (typeof v === 'number') n = v; else { const t = String(v).trim(); if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) { if (tr) return null; return fnErr('Msg 8114, Level 16, State 5: Error converting data type varchar to numeric.'); } n = Number(t); } const u = Math.pow(10, sc); if (Math.abs(Math.round(n * u) / u) >= Math.pow(10, p - sc)) { if (tr) return null; return fnErr('Msg 8115, Level 16, State 8: Arithmetic overflow error converting to data type numeric.'); } return n; });
  F('tsql_num_', (v, tr) => { if (v === null) return null; if (typeof v === 'number') return v; const t = String(v).trim(); if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return Number(t); if (tr) return null; return fnErr(`Msg 8114, Level 16, State 5: Error converting data type varchar to numeric.`); });
  F('tsql_date_', (v, tr, dt) => { if (v === null) return null; if (String(v).trim() === '') return dt ? '1900-01-01 00:00:00' : '1900-01-01'; const p = pd(v); if (p && p.mo >= 1 && p.mo <= 12 && p.d >= 1 && p.d <= new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate()) return fmtD(D(p), !!dt); if (tr) return null; return fnErr(`Msg 241, Level 16, State 1: Conversion failed when converting date and/or time from character string.`); });
  F('quotename_', function (s, q) { if (s === null) return null; q = q || '['; return q === '[' ? '[' + String(s).replace(/]/g, ']]') + ']' : q + s + q; }, true);
  F('tsqltype_', t => { const T = String(t || '').toUpperCase(); if (/INT/.test(T)) return 'int'; if (/REAL|FLOA|DOUB|DEC|NUM/.test(T)) return 'decimal'; if (/DATE|TIME/.test(T)) return 'date'; return 'nvarchar'; });
  F('affinity_', t => { const T = String(t || '').toUpperCase(); if (/INT/.test(T)) return 'INTEGER'; if (/^NUMBER\s*\(\s*\d+\s*\)$/.test(T)) return 'INTEGER'; if (/CHAR|CLOB|TEXT|DATE|TIME/.test(T)) return 'TEXT'; if (/BLOB/.test(T) || T === '') return 'BLOB'; return 'REAL'; });
  const pct = (cont) => ({ init: () => ({ p: null, a: [] }), step: (s, p, x) => { if (s.p === null) s.p = Number(p); if (x !== null && !isNaN(+x)) s.a.push(+x); return s; }, finalize: s => { const a = s.a.sort((x, y) => x - y); if (!a.length) return null; if (!cont) return a[Math.max(0, Math.ceil(s.p * a.length) - 1)]; const r = s.p * (a.length - 1); const lo = Math.floor(r), hi = Math.ceil(r); return a[lo] + (a[hi] - a[lo]) * (r - lo); } });
  try { db.create_aggregate('percentile_cont_', pct(true)); db.create_aggregate('percentile_disc_', pct(false)); } catch (e) { /* yok */ }
  /* düzenli ifadeler (Oracle / MySQL 8 / SQL Server 2025 / PostgreSQL 15 imzaları) */
  F('regexp', (p, v) => (p === null || v === null) ? null : (mkRe(p, 'i').test(String(v)) ? 1 : 0));
  F('regexp_like', function (v, p, f) { if (v === null || p === null) return null; return mkRe(p, f).test(String(v)) ? 1 : 0; }, true);
  F('regexp_count', function (v, p, pos, f) { if (v === null || p === null) return null; const s = String(v).slice((pos || 1) - 1); return (s.match(mkRe(p, f, true)) || []).length; }, true);
  F('regexp_substr', function (v, p, pos, occ, f, sub) { if (v === null || p === null) return null; const re = mkRe(p, f, true); const s = String(v).slice((pos || 1) - 1); let m, k = 0; while ((m = re.exec(s))) { if (++k === (occ || 1)) return m[sub || 0] === undefined ? null : m[sub || 0]; if (m[0] === '') re.lastIndex++; } return null; }, true);
  F('regexp_instr', function (v, p, pos, occ, ro, f) { if (v === null || p === null) return null; const re = mkRe(p, f, true); const st = (pos || 1) - 1; const s = String(v).slice(st); let m, k = 0; while ((m = re.exec(s))) { if (++k === (occ || 1)) return st + m.index + 1 + (ro ? m[0].length : 0); if (m[0] === '') re.lastIndex++; } return 0; }, true);
  F('regexp_replace', function (v, p, r, pos, occ, f) { if (v === null || p === null) return null; const st = (pos || 1) - 1; const s = String(v); const rep = jsRepl(r); occ = occ || 0; const re = mkRe(p, f, true); if (!occ) return s.slice(0, st) + s.slice(st).replace(re, rep); let k = 0; return s.slice(0, st) + s.slice(st).replace(re, function (m) { k++; if (k !== occ) return m; const a = [...arguments]; return m.replace(mkRe(p, f), rep); void a; }); }, true);
  F('regexp_replace_pg_', function (v, p, r, f) { if (v === null || p === null) return null; f = f || ''; return String(v).replace(mkRe(p, f.replace('g', ''), f.includes('g')), jsRepl(r)); }, true);
  F('translate_', (s, a, b, strict) => { if (s === null || a === null || b === null) return null; const A = [...String(a)], B = [...String(b)]; if (strict && A.length !== B.length) return fnErr('Msg 9828, Level 16, State 1: The second and third arguments of the TRANSLATE built-in function must contain an equal number of characters.'); return [...String(s)].map(ch => { const i = A.indexOf(ch); return i < 0 ? ch : (i < B.length ? B[i] : ''); }).join(''); });
  F('soundex', s => soundex(s));
  F('difference', (a, b) => { const x = soundex(a), y = soundex(b); if (x === null || y === null) return null; let n = 0; for (let i = 0; i < 4; i++) if (x[i] === y[i]) n++; return n; });
  F('bq_int_', (v, tr) => { if (v === null) return null; if (typeof v === 'number') return v < 0 ? -Math.round(-v) : Math.round(v); const t = String(v).trim(); if (/^[-+]?\d+$/.test(t)) return parseInt(t, 10); if (tr) return null; return fnErr(`Bad int64 value: ${v}`); });
  F('bq_num_', (v, tr) => { if (v === null) return null; if (typeof v === 'number') return v; const t = String(v).trim(); if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return Number(t); if (tr) return null; return fnErr(`Bad double value: ${v}`); });
  F('bq_date_', (v, tr) => { if (v === null) return null; const p = pd(v); if (p && p.mo >= 1 && p.mo <= 12 && p.d >= 1 && p.d <= new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate() && /^\d{4}-/.test(String(v).trim())) return fmtD(D(p), false); if (tr) return null; return fnErr(`Invalid date: '${v}'`); });
  F('bqfmt_', (f, v) => bqFormat(f, v));
  F('parse_date_', function (f, s, dt, safe) { if (safe) { try { return bqParse(f, s, dt); } catch (e) { lastFnError = null; return null; } } return bqParse(f, s, dt); }, true);
  F('regexp_extract_', function (v, p, pos, occ) { if (v === null || p === null) return null; const re = mkRe(p, '', true); const s = String(v).slice((pos || 1) - 1); let m, k = 0; while ((m = re.exec(s))) { if (++k === (occ || 1)) return m.length > 1 ? (m[1] === undefined ? null : m[1]) : m[0]; if (m[0] === '') re.lastIndex++; } return null; }, true);
  F('arr_to_str_', (a, sep) => { if (a === null) return null; let arr; try { arr = JSON.parse(a); } catch (e) { return String(a); } return Array.isArray(arr) ? arr.filter(x => x !== null).join(sep === null ? '' : sep) : String(a); });
  try { db.create_aggregate('approx_quantiles_', { init: () => ({ a: [], n: null }), step: (st, x, n) => { if (st.n === null) st.n = Number(n); if (x !== null && x !== undefined) st.a.push(x); return st; }, finalize: st => { const a = st.a.sort((x, y) => (typeof x === 'number' && typeof y === 'number') ? x - y : String(x) < String(y) ? -1 : 1); if (!a.length) return null; const n = st.n || 1; const out = []; for (let i = 0; i <= n; i++) out.push(a[Math.round(i * (a.length - 1) / n)]); return JSON.stringify(out); } }); } catch (e) { /* yok */ }
  F('tedit_', function (a, b, mx) { if (a === null || b === null || a === undefined || b === undefined) return null; if (arguments.length > 2 && (mx === null || mx === undefined)) return null; const k = osaDistance(fuzzyChars(a), fuzzyChars(b)); return arguments.length > 2 && mx >= 0 && k > mx ? Math.trunc(mx) + 1 : k; }, true);
  F('tedit_sim_', (a, b) => { if (a === null || b === null) return null; const x = fuzzyChars(a), y = fuzzyChars(b), n = Math.max(x.length, y.length); return n ? Math.round((1 - osaDistance(x, y) / n) * 100) : 100; });
  F('tjw_dist_', (a, b) => a === null || b === null ? null : 1 - jaroWinkler(fuzzyChars(a), fuzzyChars(b)));
  F('tjw_sim_', (a, b) => a === null || b === null ? null : Math.round(jaroWinkler(fuzzyChars(a), fuzzyChars(b)) * 100));
  F('levenshtein', (a, b) => { if (a === null || b === null) return null; a = String(a); b = String(b); const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; });
}
/* SQL Server 2025 bulanık eşleme (EDIT_DISTANCE, JARO_WINKLER_*): karakterler oturumun harmanlamasıyla karşılaştırılır
   (Turkish_CI_AS'de büyük/küçük harf eşit, aksan ayrı). Gerçek sunucu SQL_ ile başlayan ikili olmayan harmanlamaları
   (SQL_Latin1_General_CP1_CI_AS) desteklemez ve COLLATE ister; taklit bu kısıtı uygulamaz (NASIL.md 4e). */
function fuzzyChars(s) { const c = collInfo(TSQL_COLL); return Array.from(String(s)).map(ch => c.bin || c.cs ? ch : collLowerCh(ch, c.tr)); }
/* Damerau-Levenshtein, Optimal String Alignment: ekleme, silme, değiştirme ve yan yana iki karakterin yer değiştirmesi 1'er. */
function osaDistance(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => { const r = new Array(n + 1).fill(0); r[0] = i; return r; });
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const k = a[i - 1] === b[j - 1] ? 0 : 1; d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + k);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
/* Jaro-Winkler benzerliği (0–1): ortak önek en çok 4 karakter, ölçek 0,1. Learn örnekleriyle aynı: Colour/Color 0,9667; DWAYNE/DUANE 0,84; CRATE/TRACE 0,7333. */
function jaroWinkler(a, b) {
  const m = a.length, n = b.length; if (!m && !n) return 1; if (!m || !n) return 0;
  const w = Math.max(0, Math.floor(Math.max(m, n) / 2) - 1), ma = new Array(m).fill(false), mb = new Array(n).fill(false); let c = 0;
  for (let i = 0; i < m; i++) for (let j = Math.max(0, i - w); j < Math.min(n, i + w + 1); j++) if (!mb[j] && a[i] === b[j]) { ma[i] = mb[j] = true; c++; break; }
  if (!c) return 0;
  let t = 0, k = 0; for (let i = 0; i < m; i++) if (ma[i]) { while (!mb[k]) k++; if (a[i] !== b[k]) t++; k++; }
  const jaro = (c / m + c / n + (c - t / 2) / c) / 3; let p = 0; while (p < Math.min(4, m, n) && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}
const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function bqFormat(f, v) {
  if (f === null || v === null || v === undefined) return null; const p = pd(v); if (!p) return null; const dt = D(p);
  const doy = Math.floor((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(p.y, 0, 1)) / 864e5) + 1; const wd = dt.getUTCDay();
  const map = { Y: () => p.y, y: () => p2(p.y % 100), m: () => p2(p.mo), d: () => p2(p.d), e: () => String(p.d).padStart(2, ' '), H: () => p2(p.H), I: () => p2((p.H % 12) || 12), M: () => p2(p.Mi), S: () => p2(p.S), p: () => p.H < 12 ? 'AM' : 'PM', B: () => MON_EN[p.mo - 1], b: () => MON_EN[p.mo - 1].slice(0, 3), h: () => MON_EN[p.mo - 1].slice(0, 3), A: () => DAYS_EN[wd], a: () => DAYS_EN[wd].slice(0, 3), j: () => String(doy).padStart(3, '0'), w: () => wd, u: () => wd || 7, Q: () => Math.ceil(p.mo / 3), F: () => `${p.y}-${p2(p.mo)}-${p2(p.d)}`, D: () => `${p2(p.mo)}/${p2(p.d)}/${p2(p.y % 100)}`, T: () => `${p2(p.H)}:${p2(p.Mi)}:${p2(p.S)}`, R: () => `${p2(p.H)}:${p2(p.Mi)}`, U: () => p2(Math.floor((doy + 6 - wd) / 7)), W: () => p2(Math.floor((doy + 6 - ((wd + 6) % 7)) / 7)), '%': () => '%' };
  return String(f).replace(/%([A-Za-z%])/g, (m, c) => map[c] ? map[c]() : m);
}
function bqParse(f, s, dt) {
  if (f === null || s === null) return null;
  const groups = []; let re = '';
  const spec = { Y: '(\\d{4})', y: '(\\d{2})', m: '(\\d{1,2})', d: '(\\d{1,2})', e: '\\s?(\\d{1,2})', H: '(\\d{1,2})', M: '(\\d{1,2})', S: '(\\d{1,2})', B: '([A-Za-z]+)', b: '([A-Za-z]{3})', F: '(\\d{4})-(\\d{1,2})-(\\d{1,2})' };
  for (let i = 0; i < f.length; i++) { const c = f[i]; if (c === '%' && i + 1 < f.length) { const k = f[++i]; if (spec[k]) { re += spec[k]; if (k === 'F') groups.push('Y', 'm', 'd'); else groups.push(k); } else re += k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  const m = String(s).trim().match(new RegExp('^' + re + '$', 'i')); if (!m) return fnErr(`Failed to parse input string "${s}"`);
  const o = { Y: 1970, m: 1, d: 1, H: 0, M: 0, S: 0 };
  groups.forEach((g, i) => { const v = m[i + 1]; if (g === 'B' || g === 'b') o.m = MON_EN.findIndex(x => x.toLowerCase().startsWith(v.toLowerCase().slice(0, 3))) + 1; else if (g === 'y') o.Y = 2000 + +v; else if (g === 'e') o.d = +v; else o[g] = +v; });
  if (o.m < 1 || o.m > 12 || o.d < 1 || o.d > new Date(Date.UTC(o.Y, o.m, 0)).getUTCDate()) return fnErr(`Failed to parse input string "${s}"`);
  return `${o.Y}-${p2(o.m)}-${p2(o.d)}` + (dt ? ` ${p2(o.H)}:${p2(o.M)}:${p2(o.S)}` : '');
}
function mkRe(p, f, g) {
  let src = String(p); f = String(f || '');
  const cls = { alpha: '\\p{L}', digit: '0-9', alnum: '\\p{L}\\p{N}', upper: '\\p{Lu}', lower: '\\p{Ll}', space: '\\s', punct: '\\p{P}', xdigit: '0-9A-Fa-f' };
  src = src.replace(/\[:(\w+):\]/g, (m, c) => cls[c] || m);
  if (f.includes('x')) src = src.replace(/\s+/g, '');
  let fl = 'u'; const iI = f.lastIndexOf('i'), cI = f.lastIndexOf('c'); if (iI > cI) fl += 'i'; if (f.includes('m')) fl += 'm'; if (f.includes('n') || f.includes('s')) fl += 's'; if (g) fl += 'g';
  try { return new RegExp(src, fl); } catch (e) { try { return new RegExp(src, fl.replace('u', '')); } catch (e2) { return fnErr('Geçersiz düzenli ifade: ' + p); } }
}
function jsRepl(r) { if (r === null || r === undefined) return ''; return String(r).replace(/\$/g, '$$$$').replace(/\\(\d)/g, '$$$1'); }
/* SQL Server SOUNDEX: ilk karakter ASCII harf değilse '0000'; ilk ASCII olmayan/harf olmayan karakterde durur; H ve W ünlü gibi ayırıcıdır (gerçek sunucuyla karşılaştırıldı). */
function tsoundex(s) {
  if (s === null || s === undefined) return null;
  const o = String(s); if (!/^[A-Za-z]/.test(o)) return '0000';
  const t = o.replace(/[a-z]/g, c => c.toUpperCase());
  const code = c => 'BFPV'.includes(c) ? '1' : 'CGJKQSXZ'.includes(c) ? '2' : 'DT'.includes(c) ? '3' : c === 'L' ? '4' : 'MN'.includes(c) ? '5' : c === 'R' ? '6' : '';
  let out = t[0], last = code(t[0]);
  for (let i = 1; i < t.length && out.length < 4; i++) { const c = t[i]; if (!/[A-Z]/.test(c)) break; const k = code(c); if (k && k !== last) out += k; last = k; }
  return (out + '000').slice(0, 4);
}
function soundex(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).replace(/[çÇ]/g, 'C').replace(/[şŞ]/g, 'S').replace(/[ğĞ]/g, 'G').replace(/[üÜ]/g, 'U').replace(/[öÖ]/g, 'O').replace(/[ıİ]/g, 'I').toUpperCase().replace(/[^A-Z]/g, '');
  if (!t) return '';
  const code = c => 'BFPV'.includes(c) ? '1' : 'CGJKQSXZ'.includes(c) ? '2' : 'DT'.includes(c) ? '3' : c === 'L' ? '4' : 'MN'.includes(c) ? '5' : c === 'R' ? '6' : '';
  let out = t[0], last = code(t[0]);
  for (let i = 1; i < t.length && out.length < 4; i++) { const c = t[i], k = code(c); if (k && k !== last) out += k; if (c !== 'H' && c !== 'W') last = k; }
  return (out + '000').slice(0, 4);
}

/* İçerik yardımcısı: lehçe varyantlı kod kutusu */
root.CODE = function (src, v, o) {
  o = o || {}; const enc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return '<pre class="code"' + (v ? ' data-v="' + enc(JSON.stringify(v)) + '"' : '') + (o.base ? ' data-base="' + o.base + '"' : '') + (o.nr ? ' data-nr="' + o.nr.join(' ') + '"' : '') + (o.norun ? ' data-norun' : '') + (o.diff ? ' data-diff="' + o.diff.join(' ') + '"' : '') + (o.na ? ' data-na="' + o.na.join(' ') + '"' : '') + (o.err ? ' data-err' : '') + '>' + enc(src) + '</pre>';
};
/* Yöntem kuralları: görev bir yöntem istiyorsa sonuç tek başına yetmez. Yorum ve metin sabitleri kuralları etkilemez.
   Arayüz (index.html) ve denetim (araclar/denetim/run.js) bu tek işlevi kullanır. */
/* Göreve özgü sabit sonuç koruması. FROM tablo içeren bir sarmalayıcı, sabit
   projeksiyonu veri hesabına dönüştürmez. Yorumlar ve AS takma adları sayılmaz.
   Yıldız sarmalayıcıları da içeride gerçek bir hesap/sütun okuması gerektirir. */
function literalResultOnly(code) {
  const T = tokenize(code).filter(sigk); let selected = false;
  const constants = new Set(('NULL TRUE FALSE DISTINCT ALL CASE WHEN THEN ELSE END AS ' +
    'CAST CONVERT TRY_CAST TRY_CONVERT TEXT VARCHAR NVARCHAR CHAR NCHAR INTEGER INT REAL NUMERIC DECIMAL FLOAT DOUBLE PRECISION ' +
    'COALESCE IFNULL ISNULL NULLIF ABS ROUND LOWER UPPER TRIM LTRIM RTRIM LENGTH LEN CONCAT REPLACE SUBSTR SUBSTRING ' +
    'DATE DATETIME STRFTIME SOUNDEX DIFFERENCE').split(' '));
  for (let i = 0; i < T.length; i++) {
    if (!isW(T[i], 'SELECT')) continue;
    selected = true; let j = i + 1;
    if (isW(T[j], 'DISTINCT', 'ALL')) j++;
    if (isW(T[j], 'TOP')) { j++; if (isP(T[j], '(')) j = closeP(T, j) + 1; else j++; if (isW(T[j], 'PERCENT')) j++; if (isW(T[j], 'WITH') && isW(T[j+1], 'TIES')) j += 2; }
    let depth = 0;
    for (; j < T.length; j++) {
      const t = T[j];
      if (!depth && (isW(t, 'FROM', 'WHERE', 'UNION', 'INTERSECT', 'EXCEPT', 'ORDER', 'GROUP', 'LIMIT', 'INTO') || isP(t, ';') || isP(t, ')'))) break;
      if (isW(t, 'AS') && !depth) { j++; continue; }
      if (isP(t, '(')) depth++;
      if (isP(t, ')')) depth--;
      if (t.k === 'var' || t.k === 'tmp') return false;
      if (t.k === 'q') return false; // tanımlayıcı olabilir; kesin olmayanı engelleme
      if (t.k === 'w' && !constants.has(t.u)) return false;
    }
  }
  return selected;
}
/* Yöntem şartı (19 Aralık 2026, kullanıcı kararı): görev metni "X ile", "X kullanarak" ya da "X kullan" diyorsa ve anahtar çözüm X'i kullanıyorsa,
   cevap da X'i kullanmalı. Önce yalnız PIVOT'ta elle yazılmıştı; CROSS APPLY, DENSE_RANK, CTE gibi yöntem adı geçen 150'yi aşkın
   görevde aynı sonucu başka yöntemle veren cevap "Doğru" alıyordu, öğrenci konuyu öğrenmeden geçiyordu. Görevin kendi `must`
   şartları önce gelir; `yontemSerbest: true` olan görev muaftır. */
const YONTEM_DESEN = /(?:^|[\s(,;:'"“])((?:[A-Z][A-Z_]{1,}(?:\s+[A-Z][A-Z_]{1,}){0,2})(?:\s*\(\))?|pencere (?:fonksiyonu|işlevi)|alt ?sorgu|[öÖ]zyinelemeli CTE)['"”]?\s+(?:ile|kullanarak|kullan(?![A-Za-zÇĞİÖŞÜçğıöşü]))\b(?!\s+(?:değil|yapma|yazma|de|da|taşınabilir)\b)/g;
/* JOIN adında OUTER isteğe bağlıdır: RIGHT JOIN = RIGHT OUTER JOIN, FULL JOIN = FULL OUTER JOIN (KSQ-02) */
const yontemRe = ad => { const j = ad.match(/^(LEFT|RIGHT|FULL)(?:\s+OUTER)?\s+JOIN$/i); return j ? '\\b' + j[1] + '\\s+(?:OUTER\\s+)?JOIN\\b' : '\\b' + ad.split(/\s+/).join('\\s+') + '\\b'; };
const YONTEM_OZEL = { 'CTE': '\\bWITH\\b', 'özyinelemeli CTE': '\\bWITH\\b', 'Özyinelemeli CTE': '\\bWITH\\b', 'alt sorgu': '\\(\\s*SELECT\\b', 'altsorgu': '\\(\\s*SELECT\\b', 'pencere fonksiyonu': '\\bOVER\\s*\\(', 'pencere işlevi': '\\bOVER\\s*\\(' };
const yontemCache = new WeakMap();
function yontemSartlari(e) {
  if (!e || typeof e !== 'object') return [];
  if (yontemCache.has(e)) return yontemCache.get(e);
  const sonuc = [];
  if (!e.yontemSerbest && e.sol) {
    const metin = String(e.q || '').replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, ' ');
    const sol = tokenize(e.sol).filter(t => t.k !== 'com' && t.k !== 's').map(t => t.v).join('');
    const gorulen = new Set();
    for (const m of metin.matchAll(YONTEM_DESEN)) {
      const ad = m[1].replace(/\s*\(\)$/, '').trim();
      const tek = x => YONTEM_OZEL[x] || yontemRe(x);
      // "ALL veya MAX ile": ikisinden biri yeter; "ROW_NUMBER ve COUNT ile": ikisi de gerekir
      const once = metin.slice(0, m.index + 1).match(/([A-Z][A-Z_]{1,})\s+(veya|ya da|ve)\s*$/);
      if (once && once[2] === 've' && new RegExp(tek(once[1]), 'i').test(sol) && !gorulen.has(tek(once[1]))) {
        gorulen.add(tek(once[1])); sonuc.push({ re: tek(once[1]), msg: `Bu görev ${once[1]} ile yapılmasını istiyor; aynı sonucu veren başka bir yöntem bu alıştırmada sayılmaz.`, turetildi: true });
      }
      const re = once && once[2] !== 've' ? tek(once[1]) + '|' + tek(ad) : tek(ad);
      if (gorulen.has(re) || !new RegExp(re, 'i').test(sol)) continue;   // anahtar çözüm kullanmıyorsa şart koşulmaz
      gorulen.add(re);
      sonuc.push({ re, msg: `Bu görev ${ad} ile yapılmasını istiyor; aynı sonucu veren başka bir yöntem bu alıştırmada sayılmaz.`, turetildi: true });
    }
    /* "#sehir geçici tablosunu oluştur" (KSQ-03): metinde adı geçen ve çözümün kurduğu geçici tablo cevapta da kurulmalı */
    for (const ad of new Set(metin.match(/#[A-Za-z_]\w*/g) || [])) {
      const re = '(?:\\bCREATE\\s+TABLE|\\bINTO)\\s+(?:tempdb\\s*\\.\\s*\\w*\\s*\\.\\s*)?' + ad + '\\b';
      if (new RegExp(re, 'i').test(sol)) sonuc.push({ re, msg: `Bu görev ${ad} geçici tablosunu oluşturmanı istiyor (CREATE TABLE ${ad} ya da SELECT ... INTO ${ad}); aynı sonucu geçici tablo olmadan vermek bu alıştırmada sayılmaz.`, turetildi: true });
    }
  }
  yontemCache.set(e, sonuc);
  return sonuc;
}
function mustFail(e, code, d) {
  const bareOf = s => tokenize(s).filter(t => t.k !== 'com' && t.k !== 's').map(t => t.v).join('');
  const bare = bareOf(code);
  if (e.noLiteralResult && literalResultOnly(code)) return 'Bu görevde sonucu tablolardan hesaplamalısın; tabloyu FROM içinde anıp sonuç değerlerini sabit yazmak yeterli değil.';
  if (e.explainResult) { const statements = splitSemis(code).map(x => tokenize(x).filter(sigk)).filter(x => x.length); const last = statements[statements.length - 1] || []; if (!isW(last[0], 'EXPLAIN') || !isW(last[1], 'QUERY') || !isW(last[2], 'PLAN')) return 'Bu görevde son sonuç gerçek EXPLAIN QUERY PLAN komutundan gelmeli.'; }
  if (e.must) for (const m of e.must) { if (m.d && !m.d.includes(d)) continue; if (!new RegExp(m.re, 'i').test(bare)) return m.msg; }
  const taban = e.base || 'sqlite';
  for (const m of yontemSartlari(e)) {
    // Başka diyalektte o yöntemin karşılığı yoksa (IFNULL → COALESCE) şart o diyalektte aranmaz: çevrilmiş anahtar çözüme bakılır.
    if (d && d !== taban) { let ceviri = null; try { ceviri = (e.v && e.v[d]) || (taban === 'sqlite' ? forward(e.sol, d) : null); } catch (er) { ceviri = null; } if (!ceviri || !new RegExp(m.re, 'i').test(bareOf(ceviri))) continue; }
    if (!new RegExp(m.re, 'i').test(bare)) return m.msg;
  }
  if (e.mustNot) for (const m of e.mustNot) { if (m.d && !m.d.includes(d)) continue; if (new RegExp(m.re, 'i').test(bare)) return m.msg; }
  /* Çözüm tablodan okuyorsa (FROM metin sabitinde değil, kodda) cevap da okumalı. Dinamik SQL'de FROM metnin içindedir, kural uygulanmaz. */
  if (!e.check && e.sol && /\bFROM\b/i.test(bareOf(e.sol))) { const adlar = s => { const T = tokenize(s).filter(sigk); const out = new Set(), cte = new Set(); T.forEach((t, i) => { if (isW(t, 'WITH') || isP(t, ',')) { const a = T[i + 1], b = T[i + 2]; if (a && a.k === 'w' && (isW(b, 'AS') || isP(b, '('))) cte.add(a.u); } if (isW(t, 'FROM', 'JOIN')) { let j = i + 1; if (!T[j] || !(T[j].k === 'w' || T[j].k === 'q')) return; while (isP(T[j + 1], '.') && T[j + 2]) j += 2; out.add(String(T[j].u || T[j].v).replace(/["`\[\]]/g, '').toUpperCase()); } }); return [...out].filter(x => !cte.has(x)); }; const istenen = adlar(e.sol); if (istenen.length) { const kod = new Set(tokenize(code).filter(sigk).map(t => String(t.u || t.v).replace(/["`\[\]]/g, '').toUpperCase())); if (!istenen.some(x => kod.has(x))) return 'Bu görevde sonucu görevin tablolarından hesaplaman gerekiyor; sabit değer yazmak sayılmaz.'; } }
  return '';
}
/* Gizli varyant: sonuç doğru çıktıktan sonra görevin tablolarından satır silinmiş kopyada çözüm ve cevap yeniden çalışır. Elle yazılmış sabit sonuç ya da bugünkü satırlara uydurulmuş koşul burada ayrışır.
   Yalnız silme yapılır, yabancı anahtarla bağlı alt satırlar da silinir: bütünlük bozulmaz, veride her zaman doğru olan bir şey doğru kalır, geçerli cevap reddedilmez.
   ctx: { fresh(): db, run(db, kod, tur): sonuç, esit(u, s, ord): bool, beklenen }. Dönüş: sorun yoksa '', varsa ileti. */
function varyantTablolar(db, sol) { const t = revKatalog(tokenize(sol).filter(x => x.k !== 'com').map(x => x.v).join('')).replace(/\bsys\s*\.\s*indexes\b/gi, 'sys_indexes'); const ad = new Set((t.match(/[A-Za-z_]\w*/g) || []).map(x => x.toLowerCase())); const r = execOne(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"); return r.values.map(x => x[0]).filter(x => ad.has(x.toLowerCase())); }
function varyantUygula(db, tablolar, mod, kalan) {
  const bag = {}; for (const ro of execOne(db, "SELECT m.name, f.\"table\", f.\"from\", f.\"to\" FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table'").values) (bag[String(ro[1]).toLowerCase()] = bag[String(ro[1]).toLowerCase()] || []).push(ro);
  const kuyruk = []; for (const t of tablolar) { db.run(`DELETE FROM "${t}" WHERE rowid % ${mod} = ${kalan}`); if (db.getRowsModified()) kuyruk.push(t); }
  for (let g = 0; g < 200 && kuyruk.length; g++) { const t = kuyruk.shift(); for (const [c, , f, u] of bag[t.toLowerCase()] || []) { const pk = u || 'rowid'; db.run(`DELETE FROM "${c}" WHERE "${f}" IS NOT NULL AND "${f}" NOT IN (SELECT "${pk}" FROM "${t}")`); if (db.getRowsModified() && !kuyruk.includes(c)) kuyruk.push(c); } }
}
function varyantGenel(e, code, d, ctx) {
  const taban = e.base || 'sqlite'; if (!e.sol || e.noVar || (!e.variants && String(code).trim() === String(e.sol).trim())) return ''; // noVar: sonucu veriden bağımsız (ör. mutabakat 0/0) ve çok yavaş görevler
  const son = (db, r) => { let s = r.sets && r.sets.length ? r.sets[r.sets.length - 1] : null; if (e.check) { try { s = db.exec(e.check).pop() || null; } catch (er) { s = null; } } return s; };
  /* Göreve özgü senaryolar, ortak tabanı değiştirmeyen ayrı kopyalarda çalışır.
     Hazırlık bozuksa ya da cevap yeni veride hata verirse başarı verilmez. */
  /* SQL Server, MySQL ve PostgreSQL kipinde çözüm de o türe çevrilip aynı motorda (harmanlamayla) çalışır */
  let solRef = [e.sol, taban];
  if ((d === 'tsql' ? TSQL_COLL : (d === 'mysql' || d === 'pg') && COLL_D[d]) && taban !== d) { const tq = (e.solv && e.solv[d]) || (taban === 'sqlite' ? (() => { try { return forward(e.sol, d); } catch (er) { return null; } })() : null); if (tq) solRef = [tq, d]; }
  for (const v of e.variants || []) {
    const sets = [];
    for (const [sql, dialect] of [solRef, [code, d]]) {
      const db = ctx.fresh();
      try { if (v.sql) db.exec(v.sql); let query = sql; if (v.beforeLast) { const parts = splitSemis(query); const last = parts.pop(); if (parts.length) { const pre = ctx.run(db, parts.join(';') + ';', dialect); if (pre.error) return 'Başlangıç tabloları gizli senaryoda kurulamadı.'; } db.exec(v.beforeLast); query = last; } if (v.tail) query += '\n' + v.tail; const r = ctx.run(db, query, dialect); if (r.error) return 'Gizli veri senaryosu doğrulanamadı (' + v.ad + '). Sorguyu ve sınır durumlarını kontrol et.'; sets.push(son(db, r)); }
      catch (er) { return 'Gizli veri senaryosu doğrulanamadı (' + v.ad + ').'; }
      finally { db.close(); }
    }
    if (!ctx.esit(sets[1], sets[0], e.ord)) return 'Sonuç başlangıç verisinde doğru ama ' + v.ad + ' senaryosunda farklı. Değerleri sabitlemeden tablolardan hesapla.';
  }
  // Bu görevler için kapsayıcılığı sabit_regresyon.js ile doğrulanan senaryolar
  // kullanılır; aynı göreve ilgisiz genel silme desenleri tekrar uygulanmaz.
  if (e.variants && e.variants.length) return '';
  let tablolar; { const db = ctx.fresh(); try { tablolar = varyantTablolar(db, e.sol); } finally { db.close(); } } if (!tablolar.length) return '';
  const vt0 = Date.now(); // ağır sorgularda (ör. büyük öz-birleştirme) en az bir senaryo doğrulandıktan sonra 4 sn'yi aşınca durulur
  for (const [mod, kalan] of [[5, 0], [3, 1], [2, 0]]) {
    const db = ctx.fresh(); let sb = null, hata = false; try { varyantUygula(db, tablolar, mod, kalan); const r = ctx.run(db, solRef[0], solRef[1]); if (r.error) hata = true; else sb = son(db, r); } catch (er) { hata = true; } db.close();
    if (hata || ctx.esit(sb, ctx.beklenen, e.ord)) continue;
    const db2 = ctx.fresh(); let ok = false; try { varyantUygula(db2, tablolar, mod, kalan); const r2 = ctx.run(db2, code, d); if (!r2.error) { const su = son(db2, r2); /* TOP eşitlikleri ve lehçe farkları eski görevlerde farklı geçerli satırlar seçebilir. Göreve özgü senaryolar yukarıda tam karşılaştırılır. */ const yumusak = d !== taban || /\b(TOP|LIMIT|FETCH|ROWNUM)\b/i.test(String(e.sol) + ' ' + String(code)); ok = ctx.esit(su, sb, e.ord) || (yumusak && !ctx.esit(su, ctx.beklenen, e.ord)); } } catch (er) { ok = false; } finally { db2.close(); }
    if (!ok) return 'Sonuç bu veride doğru görünüyor ama aynı sorgu başka veride tutmuyor. Değerleri elle yazmış olabilirsin ya da koşul yalnız bugünkü satırlara uyuyor; sonucu tablolardan hesapla.';
    if (Date.now() - vt0 > 4000) break;
  }
  return '';
}
/* Sınır denetimi (24 Aralık 2026, KSQ-01): "500 TL ve üzeri" diyen görevde veride tam 500 yoksa `> 500` yazan yanlış cevap da aynı sonucu veriyordu.
   e.sinir (sinir-senaryolari.js) sınırın üstüne satır koyan gizli kopyaları tutar: [işaretin çözümdeki yerleri, işaret, sınır, veri değişikliği].
   Cevap yalnız iki şart birden tutunca reddedilir: o kopyada çözümden ayrılıyor VE işareti bir kaydırılmış çözümle birebir aynı.
   Başka bir nedenle ayrılan (hata veren, eşitlikte başka satır seçen) cevap burada reddedilmez: doğru cevabı reddetmek yanlışı kabul etmekten kötüdür. */
const SINIR_TERS = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' };
function sinirFail(e, code, d, ctx) {
  if (!e.sinir || !e.sol || String(code).trim() === String(e.sol).trim()) return '';
  const taban = e.base || 'sqlite', T = tokenize(e.sol);
  const cevir = q => { if (d === taban) return [q, taban]; if (taban !== 'sqlite') return null; try { const t = forward(q, d); return t ? [t, d] : null; } catch (er) { return null; } };
  const kos = (q, tur, sql) => { const db = ctx.fresh(); try { db.exec(sql); const r = ctx.run(db, q, tur); if (r.error) return null; let s = r.sets && r.sets.length ? r.sets[r.sets.length - 1] : null; if (e.check) s = db.exec(e.check).pop() || null; return s; } catch (er) { return null; } finally { db.close(); } };
  const t0 = Date.now(); // ağır sorguda en az bir sınır denendikten sonra 4 sn'de durulur
  for (const [yer, op, sinir, sql] of e.sinir) {
    if (yer.some(i => !T[i] || T[i].v !== op)) continue; // çözüm değişmiş, senaryo eskimiş: karar verilmez (sinir_uret.js --denetle yakalar)
    const u = kos(code, d, sql); if (!u) continue;
    const kayik = T.map((t, j) => yer.includes(j) ? SINIR_TERS[op] : t.v).join('');
    let ayrildi = false, ayni = false;
    for (const yol of [[e.sol, taban, kayik, taban], cevir(e.sol) && cevir(kayik) && [...cevir(e.sol), ...cevir(kayik)]]) {
      if (!yol) continue; const s = kos(yol[0], yol[1], sql); if (!s) continue;
      if (ctx.esit(u, s, e.ord)) { ayrildi = ayni = false; break; }
      ayrildi = true; if (!ayni) { const k = kos(yol[2], yol[3], sql); ayni = !!k && ctx.esit(u, k, e.ord); }
      if (d === taban) break;
    }
    if (ayrildi && ayni) return 'Sınır değerinde sonuç değişiyor: değer tam ' + sinir + ' olunca sorgun başka satırları getiriyor ya da sayıyor. Bugünkü veride tam ' + sinir + ' olmadığı için fark görünmüyor. Soru metnini yeniden oku: sınırın kendisi dahil mi? Büyük (>) ile büyük ya da eşit (>=), küçük (<) ile küçük ya da eşit (<=) aynı şey değildir.';
    if (Date.now() - t0 > 4000) break;
  }
  return '';
}
function varyantFail(e, code, d, ctx) { return varyantGenel(e, code, d, ctx) || sinirFail(e, code, d, ctx); }
/* Plan denetimi: alıştırmanın e.plan alanı varsa sonuç doğru olduktan sonra SQLite planına da bakılır.
   e.plan = { setup: gizli hazırlık (ör. CREATE INDEX IF NOT EXISTS), q: planı alınacak sabit sorgu (yoksa cevabın son SELECT'i),
              must: planda geçmesi gereken düzenli ifade, not: geçmemesi gereken düzenli ifade, msg: geri bildirim }.
   Motor her SQL türünde SQLite olduğu için plan da SQLite planıdır. Dönüş: sorun yoksa null, varsa { msg, plan }. */
function planOf(db, q) {
  const r = db.exec('EXPLAIN QUERY PLAN ' + String(q).trim().replace(/;\s*$/, ''));
  return r.length ? r[0].values.map(v => v[3]).join('\n') : '';
}
function planFail(e, db, res) {
  const p = e && e.plan; if (!p) return null;
  let q = p.q;
  if (!q) { const t = (res && res.translated) || []; for (let i = t.length - 1; i >= 0 && !q; i--) if (/^\s*(--[^\n]*\n\s*)*(SELECT|WITH)\b/i.test(t[i])) q = t[i]; }
  const msg = p.msg || 'Sonuç doğru ama plan beklenen gibi değil.';
  if (p.index) { const ix = db.exec('PRAGMA index_info(' + lit(p.index.ad) + ')'); const cols = ix.length ? ix[0].values.map(x => x[2]) : []; if (cols.join(',') !== p.index.cols.join(',')) return { msg: 'İstenen indeks doğru sütunlarla oluşturulmalı.', plan: '' }; }
  if (!q) return { msg, plan: '' };
  let det = '';
  try { if (p.setup) db.exec(p.setup); det = planOf(db, q); } catch (er) { return { msg, plan: '' }; }
  if (p.must && !new RegExp(p.must, 'i').test(det)) return { msg, plan: det };
  if (p.not && new RegExp(p.not, 'i').test(det)) return { msg, plan: det };
  return null;
}
root.SQLP_DIALECT = { DIALECTS, DNAME, mustFail, yontemSartlari, varyantFail, sinirFail, planFail, planOf, tokenize, forward, reverse, lint, runDialect, register, splitSemis, execOne, friendly,
  convert, isProcedural, forwardCanon,
  setOraTrHarf(b) { ORA_TR_HARF = !!b; },
  setCollation(c, d) { if (!d || d === 'tsql') TSQL_COLL = c || null; else COLL_D[d] = c || null; ckCache.clear(); }, getCollation(d) { return !d || d === 'tsql' ? TSQL_COLL : COLL_D[d]; }, COLLATIONS: COLL_LIST, collKey, collateSql,
  setSchemaHints(dateCols, textCols, allCols, dtCols, decCols) { decCols = (decCols || []).map(c => { const m = String(c).match(/^(!?[^:]+):(\d+)$/); if (!m) return c; const k = m[1].toLowerCase(), v = +m[2]; DEC_SCALE.set(k, DEC_SCALE.has(k) && DEC_SCALE.get(k) !== v ? -1 : v); return m[1]; }); (decCols || []).forEach(c => { if (!/^!/.test(c)) DEC_COLS.add(String(c).toLowerCase()); }); (decCols || []).forEach(c => { if (/^!/.test(c)) DEC_COLS.delete(String(c).slice(1).toLowerCase()); }); (dtCols || []).forEach(c => DT_COLS.add(c)); dateCols.forEach(c => DATE_COLS.add(c)); textCols.forEach(c => TEXT_COLS.add(c)); (allCols || []).forEach(c => ALL_COLS.add(String(c).toLowerCase())); } };
// T-SQL yolunda da önce denetim uygula
root.SQLP_DIALECT._tsqlLint = true;
void tsqlRunChecked; void DATE_TYPES;
})(typeof window !== 'undefined' ? window : globalThis);
