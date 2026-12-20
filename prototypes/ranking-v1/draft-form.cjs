// Review-only management form; candidate IDs survive renaming.
"use strict";
const {validateConfig}=require("./contract.cjs");
const sports=new Map([
 ["baseball","野球"],["soccer","サッカー"],["basketball","バスケットボール"],
 ["volleyball","バレーボール"],["tennis","テニス"],["table-tennis","卓球"],
 ["rugby","ラグビー"],["swimming","水泳"],["judo","柔道"],
 ["boxing","ボクシング"],["combat","格闘技"],["mma","総合格闘技"],
]);
function sportLabel(code){
 return sports.has(code)?sports.get(code)+"（"+code+"）":code;
}
const validSport=code=>typeof code==="string"&&/^[a-z][a-z0-9_-]{0,31}$/.test(code);
// PostgreSQL char_length counts code points. Native maxlength counts UTF-16 units.
const tooLong=name=>name.length>240||[...name].length>120;
function normalizeDraft({name,sportType,deadline,candidates}){
 if(typeof name!=="string"||name.trim()!==name||name.length<1||tooLong(name)||/[\u0000-\u001f\u007f]/.test(name))throw Error("invalid name");
 if(!validSport(sportType))throw Error("invalid sport");
 if(typeof deadline!=="string"||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadline)||!Number.isFinite(Date.parse(deadline)))throw Error("explicit timezone required");
 return {name,sportType,deadline:new Date(deadline).toISOString(),config:validateConfig({version:1,candidates})};
}
function multiplierTenths(value){
 if(typeof value!=="string"||!/^\d{1,3}(?:\.\d)?$/.test(value))throw Error("invalid multiplier precision");
 const n=Math.round(Number(value)*10);
 if(n<1||n>1000)throw Error("invalid multiplier range");
 return n;
}
// datetime-local is timezone-free. Interpret it explicitly as Japan time,
// not the phone/browser timezone, and preserve sub-minute precision on edits.
function toJstLocal(instant){
 const date=new Date(instant);
 if(!Number.isFinite(date.getTime()))throw Error("invalid deadline instant");
 const local=new Date(date.getTime()+9*3600000).toISOString().slice(0,-1);
 if(!/^\d{4}-/.test(local))throw Error("invalid local year");
 return local;
}
function fromJstLocal(value){
 const m=typeof value==="string"&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
 if(!m||m[1].startsWith("0000-"))throw Error("invalid Japan time");
 const canonical=m[1]+":"+(m[2]||"00")+"."+(m[3]||"").padEnd(3,"0");
 const instant=new Date(canonical+"+09:00").toISOString();
 if(toJstLocal(instant)!==canonical)throw Error("invalid calendar date");
 return instant;
}
function mountDraftForm(parent,{initial=null,newId,submit,cancel,active=()=>true}){
 const doc=parent.ownerDocument;
 function add(parent,tag,value){const e=doc.createElement(tag);if(value!==undefined)e.textContent=value;parent.append(e);return e;}
 const form=add(parent,"form");
 function input(target,label,key,value,type="text"){
  const l=add(target,"label",label),e=add(l,"input");e.dataset.draftField=key;e.type=type;e.value=value;e.required=true;return e;
 }
 const name=input(form,"大会名","name",initial?.name||"");name.maxLength=240;
 const sport=add(add(form,"label","競技"),"select");sport.dataset.draftField="sport";
 for(const [code,label] of sports)add(sport,"option",label).value=code;
 add(sport,"option","その他（コードを指定）").value="";
 const initialSport=initial?.sportType??"baseball";
 sport.value=sports.has(initialSport)?initialSport:"";
 const custom=input(form,"競技コード（例：badminton）","custom-sport",sport.value?"":initialSport);
 custom.maxLength=32;custom.autocapitalize="none";custom.spellcheck=false;
 function sportCode(){return sport.value||custom.value;}
 const deadline=input(form,"締切（日本時間）","deadline",initial?.deadline?toJstLocal(initial.deadline):"","datetime-local");
 deadline.step="any";
 deadline.autocomplete="off";
 const table=add(form,"div"),rows=[];
 const status=add(form,"p");status.setAttribute("role","status");
 function control(target,label,action,fn){
  const b=add(target,"button",label);b.type="button";b.dataset.action=action;
  b.addEventListener("click",()=>{if(active()&&form.isConnected&&!b.disabled)fn();});return b;
 }
 const append=control(form,"候補を追加","add-candidate",()=>{if(rows.length<128)row({id:newId(),label:"",multiplierTenths:10});update();});
 const save=add(form,"button",initial?"設定変更を保存":"大会を作成");save.type="submit";save.dataset.action=initial?"save-draft":"create-draft";
 control(form,"取り消す","cancel-draft",cancel);
 function row(c){
  const box=add(table,"div");
  const label=input(box,"候補名","candidate-label",c.label);label.maxLength=100;
  const multiplier=input(box,"倍率","candidate-multiplier",String(c.multiplierTenths/10),"number");
  multiplier.min="0.1";multiplier.max="100";multiplier.step="0.1";
  const item={id:c.id,box,label,multiplier,remove:null};
  item.remove=control(box,"候補を削除","remove-candidate",()=>{if(rows.length<=4)return;rows.splice(rows.indexOf(item),1);box.remove();update();});
  rows.push(item);
 }
 function value(){return normalizeDraft({name:name.value,sportType:sportCode(),deadline:fromJstLocal(deadline.value),candidates:rows.map(x=>({id:x.id,label:x.label.value,multiplierTenths:multiplierTenths(x.multiplier.value)}))});}
 function update(){
  append.disabled=rows.length>=128;rows.forEach(x=>{x.remove.disabled=rows.length<=4;});
  custom.disabled=Boolean(sport.value);
  custom.parentElement.style.display=custom.disabled?"none":"";
  if(tooLong(name.value)){
   save.disabled=true;status.textContent="大会名は120文字以内で入力してください。";return null;
  }
  if(!validSport(sportCode())){
   save.disabled=true;status.textContent="競技コードは半角英小文字で始め、英小文字・数字・ハイフン・アンダースコアの32文字以内で入力してください。";return null;
  }
  try{
   const data=value();
   // Local UX guard only. The database still authoritatively checks time.
   if(Date.parse(data.deadline)<=Date.now()){
    save.disabled=true;status.textContent="締切は未来の日時を指定してください。端末の時計も確認してください。";return null;
   }
   save.disabled=false;status.textContent="";return data;
  }catch(_){save.disabled=true;status.textContent="大会名・締切・4件以上の重複しない候補と倍率を確認してください。";return null;}
 }
 const candidates=initial?.config?.candidates||Array.from({length:4},()=>({id:newId(),label:"",multiplierTenths:10}));
 candidates.forEach(row);
 sport.addEventListener("change",update);
 form.addEventListener("input",update);
 form.addEventListener("submit",event=>{
  event.preventDefault();if(!active()||!form.isConnected)return;
  const data=update();if(!data)return;save.disabled=true;submit(data);
 });
 update();return form;
}
module.exports={sportLabel,normalizeDraft,multiplierTenths,toJstLocal,fromJstLocal,mountDraftForm};
