const fs=require('fs'),vm=require('vm'),path=require('path'),JS=path.join(__dirname,'../../app/js/');
const strip=s=>s.replace(/^"use strict";/m,'').replace(/localStorage\.setItem\([^;]*;/g,'');
const files=['bracket.js','power.js','synergy.js','playstyles.js','deckgoals.js','finetune.js','winplan.js','swaps.js','comboplan.js'].map(f=>strip(fs.readFileSync(JS+f,'utf8')));
const ctx={console,fetch,setTimeout,Map,Set,Math,JSON,Promise,Date,localStorage:{getItem:()=>null,setItem:()=>{}}};
ctx.__spellbook=async body=>{const req={main:body.main.map(card=>({card,quantity:1})),commanders:body.commanders.map(card=>({card,quantity:1}))};
  const r=await fetch('https://backend.commanderspellbook.com/find-my-combos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req)}); const f=(await r.json()).results;
  const W=/win the game|infinite damage|infinite life ?loss|infinite mill|lose the game|each opponent loses/i;   // same as the bracket-check function
  const nm=u=>u.card.name, shape=v=>({id:v.id,cards:v.uses.map(nm),results:v.produces.map(p=>p.feature.name).sort((a,b)=>W.test(b)-W.test(a)).slice(0,12),tag:v.bracket>=5?'R':v.bracket===4?'P':null,setup:v.notablePrerequisites||null,salt:v.salt});
  const have=new Set([...body.main,...body.commanders].map(n=>n.toLowerCase()));
  const almost=(f.almostIncluded||[]).sort((a,b)=>(b.popularity||0)-(a.popularity||0)).slice(0,60).map(v=>{const s=shape(v);s.missing=s.cards.filter(n=>!have.has(n.toLowerCase())&&!have.has(n.split(' // ')[0].toLowerCase()));s.popularity=v.popularity||0;return s}).filter(x=>x.missing.length===1);
  return {cards:[],combos:(f.included||[]).map(v=>({...shape(v),twoCard:v.uses.length===2,arguablyTwoCard:false,speed:null})),almost,comboSearch:'ok'};};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'pre.js'),'utf8')+'\n'+files.join('\n')+'\n'+fs.readFileSync(path.join(__dirname,'drv.js'),'utf8')+'\nthis.__analyze=__analyze;',ctx);
const decks=JSON.parse(fs.readFileSync(process.argv[2]||'decks.json'));
(async()=>{ for(const D of decks.filter(d=>!process.argv[3]||d.name.includes(process.argv[3]))){ const s=await ctx.__analyze(D); console.log(JSON.stringify(s)); } })();
