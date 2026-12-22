var IC={},DV={cards:new Map()},route={v:'x'},redraw=()=>{},esc=s=>String(s??''),isBasic=c=>/^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/.test(c.name),deckFmt=()=>'commander',mana=()=>'',cardImg=()=>'',moneyK=x=>x,resCtl=()=>'',icon=()=>'';
var __ci=''; function deckIdent(){return __ci}
var Sync={sb:{functions:{invoke:async(n,{body})=>({data:await __spellbook(body)})}}};
var Cards={ api: async(path,opts)=>{const o=Object.assign({},opts||{}); o.headers=Object.assign({'Accept':'application/json'},typeof window==='undefined'?{'User-Agent':'schmidt-tcg-test'}:{},o.headers||{}); let r; for(let t=0;t<5;t++){ r=await fetch('https://api.scryfall.com'+path,o); if(r.status!==429) break; await new Promise(z=>setTimeout(z,2000*(t+1))); } if(r.status===404) return null; if(!r.ok) throw new Error('Scryfall '+r.status); return r.json()},
 fromScryfall(c){const f0=(c.card_faces||[])[0]||{},f1=(c.card_faces||[])[1]||{};const p=c.prices||{};const num=v=>v==null?null:Number(v);
  return {id:c.id,name:c.name,typeLine:c.type_line||f0.type_line||'',manaCost:c.mana_cost??(c.card_faces||[]).map(f=>f.mana_cost).join(' // '),manaValue:c.cmc,colors:(c.colors||f0.colors||[]).join(''),colorIdentity:(c.color_identity||[]).join(''),oracleText:c.oracle_text??(c.card_faces||[]).map(f=>f.oracle_text).join('\n//\n'),power:c.power??f0.power,toughness:c.toughness??f0.toughness,prices:{usd:num(p.usd)},edhrecRank:c.edhrec_rank??null,gameChanger:!!c.game_changer}},
 price:()=>null };
// Swaps reads the collection too: here nobody owns anything
var Store={rows:()=>[],get:()=>null,byName:()=>[],cacheGetMany:async()=>new Map()},IBC=new Map(),ibKeep=()=>{},isWant=()=>false,isToken=()=>false,ownedCount=()=>0,whereIs=()=>[],lsGet=(k,d)=>d,navigator={onLine:true},$=()=>null,deckTarget=()=>100;
var typeOf=tl=>["Creature","Planeswalker","Battle","Instant","Sorcery","Artifact","Enchantment","Land"].find(t=>(tl||"").split(" // ")[0].includes(t))||"Other";
Cards.offline=()=>false; Cards.getMany=async()=>new Map();
