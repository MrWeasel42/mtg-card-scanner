var sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function __analyze(D){
  try{
  DV.cards=new Map(); const cs=[]; const names=[...D.cmd.map(n=>[n,1,'commander']),...D.main.map(([n,q])=>[n,q,'main'])];
  const uniq=[...new Set(names.map(x=>x[0].split(' // ')[0]))], got=new Map();
  for(let i=0;i<uniq.length;i+=75){ const r=await Cards.api('/cards/collection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifiers:uniq.slice(i,i+75).map(name=>({name}))})}).catch(()=>null);
    for(const x of r?.data||[]){const c=Cards.fromScryfall(x); got.set(c.name,c); got.set(c.name.split(' // ')[0],c);} await sleep(120); }
  let k=0; for(const [n,q,b] of names){const c=got.get(n)||got.get(n.split(' // ')[0]); if(!c) continue; const id='c'+(k++); DV.cards.set(id,c); cs.push({name:c.name,card_id:id,board:b,qty:q});}
  __ci=[...new Set(cs.filter(c=>c.board==='commander').flatMap(c=>(DV.cards.get(c.card_id).colorIdentity||'').split('')))].join('');
  const d={id:D.id}; SYN.budget=0; SYN.read=null; FT.cands=null; FT.sig=''; FT.theme=null; FT.deck=d.id; FT.combos=null; FT.open={};
  await bracketCheck(d,cs);
  await ftRun(d,cs);
  for(let i=0;i<80 && !FT.combos;i++) await sleep(500);
  const G=ftGoal(d,cs), e=bracketEstimate(d,cs,BK.cache[d.id]), F=FT.read;
  const sh=n=>n.split(' // ')[0].split(',')[0];
  return { id:D.id, n:D.name.slice(0,28), cmd:D.cmd.map(sh).join('+'), ub:D.b, est:e.label, p:G.p, B:FT.bal?.B, size:cs.reduce((t,c)=>t+c.qty,0),
    bal:(FT.bal?.rows||[]).map(r=>`${r.k[0]}${r.k==='counter'?'c':''}${r.v}${r.st==='ok'?'':r.st==='low'?'↓':'↑'}`).join(' '),
    wants:F.active.slice(0,4).map(I=>`${I.label.slice(0,22)}:${I.weight}/${I.n}`).join('; '),
    box:(FT.cands||[]).slice(0,3).map(x=>`${sh(x.c.name)}(${x.fed.length+x.pays.length})`).join(', '),
    fill:(FT.fill||[]).map(f=>f.row.k+':'+f.list.slice(0,2).map(x=>sh(x.c.name)).join('/')).join('; '),
    swaps:(FT.swaps||[]).slice(0,3).map(x=>`${sh(x.out)}>${sh(x.c.name)}`).join(', '),
    cuts:F.cuts.filter(r=>!FT.comboCards?.has(r.c.name)&&!gcCategory(r.c.name)&&(!((G.p??0)>=6.5)||(r.cd.edhrecRank??99999)>1500)).slice(0,4).map(r=>sh(r.c.name)).join(', '), trim:(FT.trim||[]).map(t=>t.row.k+':'+t.cut.map(sh).join('/')).join(';'),
    cp:(()=>{const C=comboPlan(d,cs);return C?C.verdict+' | '+C.lines.slice(0,3).map(g=>g.text+' ['+g.size+'c,'+g.findAny+'t]').join(' ; ')+' | '+JSON.stringify(C.m)+' | need: '+C.need.join(', '):'none'})(), cedh:FT.cedh?('tut:'+FT.cedh.tut.slice(0,3).map(c=>c.name).join('/')+' prot:'+FT.cedh.prot.slice(0,3).map(c=>c.name).join('/')+' fast:'+FT.cedh.fast.slice(0,3).map(c=>c.name).join('/')):'', combos:`${FT.combos?.have??'?'} have; near: `+(FT.combos?.list||[]).slice(0,2).map(x=>sh(x.card.name)).join('/') + (FT.combos?.err?' ERR '+FT.combos.err:''), err:FT.err||'' };
  }catch(e){ return {id:D.id,n:D.name,err:String(e&&e.stack||e).slice(0,300)}; }
}
