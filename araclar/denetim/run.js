const c=require('./load.js'); const fs=require('fs');
// wasm derlemesi: asm.js ile aynı 10.425 sonucu 18-25 dk yerine 4 dk'da verir (22 Aralık 2026)
const initSqlJs=require('sql.js/dist/sql-wasm.js');
const DX=c.SQLP_DIALECT, DIDS=DX.DIALECTS.map(d=>d.id);
(function hints(){ const dc=[], tc=[], all=[], dt=[], nc=[]; for(const t of Object.keys(c.SQLP_COLMETA)) for(const [col,ty] of c.SQLP_COLMETA[t]){ all.push(col); if(/date/.test(ty)) dc.push(col); if(ty==='datetime') dt.push(col); if(/^text/.test(ty)) tc.push(col); if(/^(money|dec|rate|coord|real)$|^decimal/.test(ty)) nc.push(col+({money:':2',dec:':2',rate:':4',coord:':6'}[ty]||(/,\s*(\d+)\)/.test(ty)?':'+ty.match(/,\s*(\d+)\)/)[1]:''))); else if(/^(int|bigint|bit)$/.test(ty)) nc.push('!'+col);} DX.setSchemaHints(dc,tc,all,dt, nc); })();
const exBase=e=>e.base||'sqlite';
const exAllowed=e=>e.dl||(exBase(e)==='sqlite'?DIDS:[exBase(e)]);
function exText(src,e,d,v){ if(!src) return ''; if(v&&v[d]) return v[d]; const b=exBase(e); if(b===d) return src; if(b==='sqlite') return DX.forward(src,d); return null; }
function norm(v){ if(v===null||v===undefined) return '∅'; if(typeof v==='number') return String(Math.round(v*100)/100); if(typeof v==='string'){ const t=v.trim(); if(t!==''&&/^-?\d+(\.\d+)?$/.test(t)) return String(Math.round(+t*100)/100); return v;} return String(v); }
/* SQL Server ROUND ondalığı tam yarıda yukarı yuvarlar (gerçek sunucuyla doğrulandı); SQLite kayan noktayla yuvarlar. Yalnız son basamakta bir birimlik fark ise bilinen fark sayılır. */
function yuvarlamaFarki(u,s){ if(!u||!s||u.values.length!==s.values.length||u.columns.length!==s.columns.length) return false; const k=r=>r.map(v=>typeof v==='number'?'#':String(v)).join('␟'); const A=[...u.values].sort((x,y)=>k(x)<k(y)?-1:1), B=[...s.values].sort((x,y)=>k(x)<k(y)?-1:1); let fark=0; for(let i=0;i<A.length;i++) for(let j=0;j<A[i].length;j++){ const x=A[i][j], y=B[i][j]; if(x===y) continue; if(typeof x!=='number'||typeof y!=='number') return false; const dec=Math.max(...[x,y].map(v=>(String(v).split('.')[1]||'').length)); if(Math.abs(x-y)>Math.pow(10,-dec)+1e-9) return false; fark++; } return fark>0; }
function same(u,s,ord){ if(!u&&!s) return true; if(!u||!s) return false; if(u.columns.length!==s.columns.length||u.values.length!==s.values.length) return false; const A=u.values.map(r=>r.map(norm).join('␟')),B=s.values.map(r=>r.map(norm).join('␟')); if(ord) return A.every((x,i)=>x===B[i]) || [...A].sort().join('\n')===[...B].sort().join('\n'); return [...A].sort().join('\n')===[...B].sort().join('\n'); }
// Arayüzle aynı yöntem kuralı: tek kaynak dialect.js
const mustFail=DX.mustFail; process.setMaxListeners(0);
initSqlJs().then(SQL=>{
  const BASE=require("./base.js")(SQL,c);
  const fresh=()=>{ const db=new SQL.Database(BASE); c.SQLP_REGISTER(db); DX.register(db); return db; };
  let SH=null; const RO=(c,e)=>!e.check&&/^\s*(--[^\n]*\n\s*)*(WITH|SELECT)\b/i.test(c)&&!/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|INTO)\b/i.test(c);
  const runOne=(code,d,e)=>{ const ro=RO(code,e); if(ro&&!SH) SH=fresh(); const db=ro?SH:fresh(); let r; try{ r=DX.runDialect(db,code,d,{env:{procs:{},funcs:{},tvfs:{},tran:0,nocount:false}}); }catch(er){ r={error:'THROW '+er.message}; } let set=r&&r.sets&&r.sets.length?r.sets[r.sets.length-1]:null; if(!r.error&&e.check){ try{ set=db.exec(e.check).pop()||null; }catch(er){ r.error='CHECK '+er.message; } } let pf=null; if(!r.error&&e.plan){ const dbp=ro?fresh():db; if(ro) try{ DX.runDialect(dbp,code,d,{env:{procs:{},funcs:{},tvfs:{},tran:0,nocount:false}}); }catch(er){} pf=DX.planFail(e,dbp,r); if(ro) dbp.close(); } if(!ro) db.close(); if(pf) out.push({id:e.__id,kind:'planKurali',d,err:pf.msg,plan:pf.plan}); return {error:r.error,set}; };
  const items=[];
  const FL=process.env.FILTER?new RegExp(process.env.FILTER):null; const SF=process.env.SOLF?new RegExp(process.env.SOLF):null; const ok=(id,e)=>(!FL||FL.test(id))&&(!SF||SF.test(e.sol||''));
  c.SQLP_LESSONS.forEach(l=>(l.ex||[]).forEach((e,i)=>{ if(!ok(l.id,e)) return; if(e.t!=='mc') items.push({src:'ders',id:l.id+'#'+(i+1),lv:l.lv,e}); }));
  c.SQLP_PRACTICE.forEach(p=>!ok(p.id,p)||items.push({src:'pratik',id:p.id,lv:p.L,e:p}));
  const out=[]; let n=0;
  // sw.js'teki veritabanı dosyası adı gerçekten olmalı (ilk ziyarette önbelleğe alınır)
  { const R=require('./yol.js').ROOT+'', m=fs.readFileSync(R+'sw.js','utf8').match(/const BASE = '([^']+)'/); if(!m||!fs.existsSync(R+m[1])) out.push({id:'sw.js',src:'site',kind:'swTabanYok',err:m&&m[1]}); }
  for(const it of items){ const e=it.e; e.__id=it.id; const T0=Date.now(); process.on('exit',()=>{}); if(process.env.PROG) process.stderr.write('> '+it.id+'\n'); if(!e.sol){ out.push({...it,kind:'cozumYok'}); continue; }
    const b=exBase(e); const ref=runOne(e.sol,b,e); n++; { const mf=mustFail(e,e.sol,b); if(mf) out.push({id:it.id,src:it.src,kind:'yontemKurali',d:b,err:mf}); }
    if(ref.error){ out.push({id:it.id,src:it.src,kind:'cozumHata',d:b,err:ref.error}); continue; }
    // check'li görevde çözüm tablonun durumunu değiştirmiyorsa ve yöntem kuralı yoksa her cevap "Doğru" sayılır
    if(e.check && !(e.must&&e.must.length)){ const db0=fresh(); let once=null,hata=false; try{ once=db0.exec(e.check).pop()||null; }catch(er){ hata=true; } db0.close(); if(!hata&&same(once,ref.set,false)) out.push({id:it.id,src:it.src,kind:'checkDegismiyor',d:b}); }
    if(!ref.set && !e.check && !e.nr) out.push({id:it.id,src:it.src,kind:'sonucYok',d:b});
    else if(ref.set && ref.set.values.length===0) out.push({id:it.id,src:it.src,kind:'bosSonuc',d:b});
    if(e.ord && !/ORDER\s+BY/i.test(e.sol)) out.push({id:it.id,src:it.src,kind:'ordAmaOrderByYok'});
    if(!e.ord && /ORDER\s+BY/i.test(e.sol.replace(/OVER\s*\([^)]*\)/gi,'')) && ref.set && ref.set.values.length>1 && !/LIMIT|TOP|FETCH/i.test(e.sol)) out.push({id:it.id,src:it.src,kind:'orderByVarOrdYok'});
    for(const d of exAllowed(e)){ if(d===b) continue; const t=exText(e.sol,e,d,e.solv); if(t===null){ out.push({id:it.id,src:it.src,kind:'ceviriYok',d}); continue; } const r=runOne(t,d,e); n++;
      const mf=mustFail(e,t,d); if(mf) out.push({id:it.id,src:it.src,kind:'yontemKurali',d,err:mf,sql:t.slice(0,200)});
      if(r.error) out.push({id:it.id,src:it.src,kind:'lehceHata',d,err:String(r.error).slice(0,160),sql:t.slice(0,300)});
      else if(!same(r.set,ref.set,e.ord)) { let kind='lehceFarkli';
        if(['tsql','mysql','pg'].includes(d)){ const k0=DX.getCollation(d); DX.setCollation(null,d); let r0; try{ r0=runOne(t,d,e); } finally { DX.setCollation(k0,d); }
          if(!r0.error && same(r0.set,ref.set,e.ord)) kind='harmanlama'; // fark yalnız harmanlama taklidinden (gerçek sunucularla doğrulandı: sonuclar/mssql*.txt, pg.txt, mysql.txt)
          else if(yuvarlamaFarki(r.set,ref.set)) kind=d+'Yuvarlama';
          else if(d==='mysql' && /\b(TIMESTAMPDIFF|JSON_OBJECT)\s*\(/i.test(t)) kind='mysqlSemantik'; }
        if(d==='oracle'){ // Oracle NUMBER tam ondalık yuvarlar, UPPER/LOWER dilden bağımsızdır (gerçek Oracle 23 ile doğrulandı: NASIL.md 5a-3)
          if(yuvarlamaFarki(r.set,ref.set)) kind='oracleYuvarlama';
          else if(/\b(UPPER|LOWER)\s*\(/i.test(t)){ DX.setOraTrHarf(true); let r0; try{ r0=runOne(t,d,e); } finally { DX.setOraTrHarf(false); } if(!r0.error && same(r0.set,ref.set,e.ord)) kind='oracleHarf'; } } // MySQL TIMESTAMPDIFF tam birime keser, JSON_OBJECT anahtarları sıralar (gerçek sunucuyla doğrulandı: sonuclar/mysql_gercek_*.txt)
        out.push({id:it.id,src:it.src,kind,d,sql:t.slice(0,300)}); }
    } }
  if(process.env.PROG) console.error('items done'); fs.writeFileSync('sql_audit.json',JSON.stringify(out,null,1));
  const by={}; out.forEach(o=>{by[o.kind]=(by[o.kind]||0)+1}); console.log('calistirilan',n,'oge',items.length,by);
  const byd={}; out.filter(o=>/lehce/.test(o.kind)).forEach(o=>byd[o.d]=(byd[o.d]||0)+1); console.log(byd);
  process.exitCode = out.some(o => /^(cozumYok|cozumHata|ceviriYok|lehceHata|lehceFarkli|yontemKurali|planKurali|swTabanYok)$/.test(o.kind)) ? 1 : 0;
});
