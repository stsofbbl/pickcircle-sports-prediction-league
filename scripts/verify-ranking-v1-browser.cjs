// Real isolated Chrome / mocked RPC. No package install or network.
"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),os=require("node:os");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const run=promisify(execFile),chrome=process.env.CHROME_BIN;
assert.ok(chrome);
const dir=path.join(__dirname,"../prototypes/ranking-v1");
const names=["contract.cjs","api-client.cjs","view-model.cjs","controller.cjs","draft-form.cjs","panel.cjs","creation-journal.cjs","workspace.cjs","host-bridge.cjs","host-entry.cjs"];
// Fixed allowlist of CommonJS modules wrapped in ordinary script functions.
// No eval, dynamic loading or production bundle creation.
const source="(()=>{const modules={"+names.map(n=>JSON.stringify("./"+n)+":(module,exports,require)=>{\n"+fs.readFileSync(path.join(dir,n),"utf8")+"\n}").join(",")+"};const cache={};function require(id){if(!Object.hasOwn(modules,id))throw Error('unknown fixture module');if(cache[id])return cache[id].exports;const module={exports:{}};cache[id]=module;modules[id](module,module.exports,require);return module.exports;}window.RankingFixture={...require('./controller.cjs'),...require('./panel.cjs'),...require('./workspace.cjs'),...require('./host-entry.cjs')};})();";
const actualIndex=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const actualSection=actualIndex.match(/<section[^>]+id="rankingV1Section"[^>]*>[\s\S]*?<\/section>/)?.[0];
assert.ok(actualSection&&actualIndex.includes('<script src="./js/ranking-v1.generated.js"></script>'));
const actualBundle=fs.readFileSync(path.join(__dirname,"../js/ranking-v1.generated.js"),"utf8");
const checks=`
const root=document.getElementById("root");
const actorId="00000000-0000-0000-0000-000000000001",leagueId="00000000-0000-0000-0000-000000000010",eventId="demo";
const playerId="00000000-0000-0000-0000-000000000011",rev="a".repeat(32);
const config={version:1,candidates:["a","b","c","d"].map(id=>({id,label:id==="a"?"<img src=x onerror=alert(1)>":id,multiplierTenths:10}))};
const pick={version:1,candidateIds:["a","b","c","d"]};
const scope={actorId,leagueId,eventId};
let snapshot={...scope,name:"<script>bad</script>",sportType:"baseball",deadline:"2027-01-01T00:00:00Z",config,status:"open",canManage:false,canSubmit:true,predictionsPublic:false,ownPrediction:null,publishedPredictions:[],result:null,ranking:[]};
const calls=[];
const controller=RankingFixture.createRankingController({client:{rpc:async(name,args)=>{
 calls.push({name,args});
 if(name.endsWith("_snapshot"))return {data:snapshot};
 if(name.endsWith("_save")){
  snapshot={...snapshot,ownPrediction:args.p_prediction};
  return {data:{...scope,prediction:args.p_prediction}};
 }
 if(name.endsWith("_draft_review"))return {data:{...snapshot,revision:rev,recovered:false}};
 if(name.endsWith("_edit_draft")){
  snapshot={...snapshot,name:args.p_name,sportType:args.p_sport,deadline:args.p_deadline,config:args.p_config};
  return {data:{...snapshot,revision:"b".repeat(32),recovered:false}};
 }
 if(name.endsWith("_review"))return {data:{...scope,revision:rev}};
 if(name.endsWith("_finalize")){
  snapshot={...snapshot,status:"finalized",result:args.p_result,ranking:[{playerId,name:"player",rank:1,score:25,breakdown:{version:1,scoreTenths:250,breakdown:[10,7,5,3].map((basePoints,i)=>({candidateId:pick.candidateIds[i],predictedRank:i+1,actualRank:i+1,basePoints,multiplierTenths:10,scoreTenths:basePoints*10}))}}]};
  return {data:{...scope,status:"finalized",scoreCount:1,recovered:false}};
 }
 throw Error("unexpected RPC "+name);
}}});
const panel=RankingFixture.mountRankingPanel(root,controller);
const check=(ok,message)=>{if(!ok)throw Error(message);};
const action=name=>root.querySelector('[data-action="'+name+'"]');
async function idle(){for(let i=0;i<50;i++){await Promise.resolve();if(!controller.getState().busy){await Promise.resolve();await Promise.resolve();return;}}throw Error("operation did not finish");}
function fill(kind){
 for(let i=0;i<4;i++){
  const field=root.querySelector('[data-pick="'+kind+'-'+i+'"]');
  field.value=pick.candidateIds[i];field.dispatchEvent(new Event("change"));
 }
}
(async()=>{
 const draftDeadline=new Date(Date.now()+86400000).toISOString();
 snapshot={...snapshot,sportType:"custom-cup_9",status:"draft",canManage:true,canSubmit:false,deadline:draftDeadline};
 controller.select(scope);await panel.refresh();
 check(action("review-draft")&&root.textContent.includes("先着200人"),"draft review or capacity notice missing");
 snapshot={...snapshot,name:"大".repeat(119)+"🏆",sportType:"mma"};
 action("review-draft").click();await idle();
 check(root.querySelector("h2").textContent==="大".repeat(119)+"🏆"&&root.textContent.includes("総合格闘技（mma）")&&!root.textContent.includes("custom-cup_9"),"stale draft title or sport");
 snapshot={...snapshot,sportType:"custom-cup_9"};
 await panel.refresh();
 action("review-draft").click();await idle();
 check(action("edit-draft")&&action("open"),"review controls missing");
 check(action("open").parentElement.textContent.includes("custom-cup_9"),"unknown sport lost at review");
 const oldOpen=action("open");
 action("edit-draft").click();await idle();
 check(!action("open"),"open exposed while editing");
 oldOpen.click();
 check(!calls.some(c=>c.name.endsWith("_open")),"detached open invoked");
 const draftName=root.querySelector('[data-draft-field="name"]');
 draftName.value="Updated Cup";draftName.dispatchEvent(new Event("input",{bubbles:true}));
 const candidate=root.querySelector('[data-draft-field="candidate-label"]');
 candidate.value="Renamed";candidate.dispatchEvent(new Event("input",{bubbles:true}));
 action("save-draft").click();await idle();
 const edited=calls.find(c=>c.name.endsWith("_edit_draft"));
 check(edited.args.p_sport==="custom-cup_9","custom sport lost on edit");
 check(edited.args.p_revision===rev&&edited.args.p_config.candidates[0].id==="a"&&edited.args.p_config.candidates[0].label==="Renamed","draft edit ID or revision lost");
 check(Date.parse(edited.args.p_deadline)===Date.parse(draftDeadline),"untouched deadline shifted during edit");
 check(!action("open")&&action("review-draft"),"edit left old review usable");
 snapshot={...snapshot,sportType:"baseball",name:"<script>bad</script>",config,status:"open",canManage:false,canSubmit:true,deadline:"2027-01-01T00:00:00Z"};
 controller.select(scope);await panel.refresh();
 check(root.textContent.includes("先着200人")&&root.textContent.includes("他の会員の予想は締切まで非公開"),"entry limit or privacy text absent");
 check(!root.querySelector("[data-published-predictions]"),"public list shown before deadline");
 check(!action("finalize")&&!action("review-result")&&!action("open"),"member got management controls");
 check(action("save").disabled,"incomplete prediction enabled");
 check(root.querySelector('[data-pick-feedback="own"]').textContent.includes("あと4枠"),"missing progress feedback");
 const deadlineTime=root.querySelector("time");
 check(deadlineTime.textContent.includes("2027/01/01")&&deadlineTime.textContent.includes("9:00（日本時間）")&&Date.parse(deadlineTime.dateTime)===Date.parse(snapshot.deadline),"deadline display changed timestamp");
 const field=root.querySelector('[data-pick="own-0"]');
 check(field.getBoundingClientRect().height>=44&&field.getBoundingClientRect().width<=root.clientWidth,"mobile select sizing");
 fill("own");check(!action("save").disabled,"valid prediction disabled");
 const duplicate=root.querySelector('[data-pick="own-3"]');duplicate.value="a";duplicate.dispatchEvent(new Event("change"));
 check(action("save").disabled,"duplicate prediction enabled");
 check(root.querySelector('[data-pick-feedback="own"]').textContent.includes("同じ候補")&&duplicate.getAttribute("aria-invalid")==="true","duplicate feedback missing");
 fill("own");action("save").click();await idle();
 check(calls.filter(c=>c.name.endsWith("_save")).length===1,"save not dispatched exactly once");
 check(controller.getState().view.ownPrediction.candidateIds.join(",")==="a,b,c,d","save not reloaded");
 check(root.textContent.includes("保存応答・再取得"),"confirmation not displayed");
 check(!root.querySelector("img")&&!root.querySelector("script"),"untrusted label was parsed as HTML");
 snapshot={...snapshot,status:"resultWait",canManage:true,canSubmit:false,predictionsPublic:true,publishedPredictions:[]};
 controller.select(scope);await panel.refresh();
 check(!action("review-result")&&!action("finalize")&&root.textContent.includes("提出者ゼロ"),"zero submissions allowed futile finalize");
 snapshot={...snapshot,publishedPredictions:Array.from({length:200},(_,i)=>({playerId:"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),name:"participant "+(i+1),prediction:pick}))};
 controller.select(scope);await panel.refresh();
 const publicList=root.querySelector("details[data-published-predictions]");
 check(publicList&&!publicList.open&&publicList.querySelector("summary").textContent.includes("200件"),"long public list not collapsed by default");
 check(action("review-result").compareDocumentPosition(publicList)&Node.DOCUMENT_POSITION_FOLLOWING,"public list precedes result controls");
 publicList.querySelector("summary").click();
 check(publicList.open&&publicList.querySelectorAll("section").length===200&&publicList.textContent.includes("participant 200"),"public list cannot be expanded completely");
 snapshot={...snapshot,publishedPredictions:[{playerId,name:"player",prediction:pick}]};
 controller.select(scope);await panel.refresh();
 check(!action("save")&&action("review-result"),"closed manager controls invalid");
 fill("result");action("review-result").click();await idle();
 check(action("finalize")&&!calls.some(c=>c.name.endsWith("_finalize")),"review automatically finalized");
 check(root.textContent.includes("確定する公式結果")&&root.textContent.includes("野球（baseball）"),"result review missing sport");
 action("finalize").click();await idle();
 check(calls.filter(c=>c.name.endsWith("_finalize")).length===1,"finalize count");
 check(root.textContent.includes("1位 player 25pt"),"server ranking not displayed");
 check(root.querySelector(".ranking-v1-score-list").tagName==="UL","ordinal list conflicts with tied rank");
 const finalPublicList=root.querySelector("details[data-published-predictions]");
 check(finalPublicList&&!finalPublicList.open&&(root.querySelector(".ranking-v1-score-list").compareDocumentPosition(finalPublicList)&Node.DOCUMENT_POSITION_FOLLOWING),"final ranking hidden behind public list");
 const detail=root.querySelector(".ranking-v1-score-list details");detail.open=true;
 check(detail.textContent.includes("10pt × 1 = 10pt")&&detail.querySelectorAll("li").length===4,"server score details missing");
 check(!action("finalize")&&!action("save"),"finalized edit allowed");
 controller.select(null);panel.render();
 check(!root.textContent.includes("player")&&!root.textContent.includes("25pt"),"logout retained private view");
 panel.dispose();
 let created=null,attempt=0,firstArgs=null,catalogExtras=[];
 const existing={...snapshot,eventId:"existing-event",name:"Existing Cup",status:"open",canManage:true,canSubmit:true,predictionsPublic:false,ownPrediction:null,publishedPredictions:[],result:null,ranking:[]};
 const catalogRow=e=>({id:e.eventId,name:e.name,sport_type:e.sportType,status:e.status,prediction_deadline:e.deadline});
 const wsCalls=[];
 const wsOptions={client:{rpc:async(name,args)=>{
  wsCalls.push({name,args});
  if(name.endsWith("_list"))return {data:{actorId,leagueId,events:[...(created?[catalogRow(created)]:[]),catalogRow(existing),...catalogExtras],truncated:false}};
  if(name.endsWith("_create_draft")){
   attempt++;
   if(attempt===1){firstArgs=JSON.stringify(args);return {error:{message:"timeout"}};}
   check(JSON.stringify(args)===firstArgs,"creation retry changed ID or content");
   created={actorId,leagueId,eventId:args.p_event_id,name:args.p_name,sportType:args.p_sport,deadline:args.p_deadline,config:args.p_config,
    status:"draft",canManage:true,canSubmit:false,predictionsPublic:false,ownPrediction:null,publishedPredictions:[],result:null,ranking:[]};
   return {data:{...created,revision:rev,recovered:true}};
  }
  if(name.endsWith("_snapshot")&&args.p_event_id==="same-name-event")return {data:{...existing,eventId:args.p_event_id}};
  if(name.endsWith("_snapshot"))return args.p_event_id===existing.eventId?{data:existing}:created?{data:created}:{error:{code:"42501"}};
  throw Error("unexpected workspace RPC "+name);
 }}};
 let ws=RankingFixture.mountRankingWorkspace(root,wsOptions);
 await ws.setContext({actorId,leagueId,canManage:false});
 check(!action("new-draft"),"member creation UI exposed");
 catalogExtras=Array.from({length:99},(_,i)=>catalogRow({...existing,eventId:"extra-"+i,name:i===0?existing.name:"Cup "+i,sportType:"soccer",deadline:"2027-01-02T01:00:00Z"}));
 await ws.setContext({actorId,leagueId,canManage:true});
 const catalogButtons=[...root.querySelectorAll('[data-action="select-event"]')];
 check(catalogButtons.length===100&&(action("new-draft").compareDocumentPosition(catalogButtons[0])&Node.DOCUMENT_POSITION_FOLLOWING),"creation hidden behind long catalog");
 check(catalogButtons[0].textContent.includes("baseball")&&catalogButtons[0].textContent.includes("2027/01/01")&&catalogButtons[1].textContent.includes("soccer")&&catalogButtons[1].textContent.includes("2027/01/02")&&catalogButtons[1].textContent.includes("日本時間"),"same-name events not distinguishable by sport and deadline");
 check(catalogButtons[0].textContent.includes("野球（baseball）")&&catalogButtons[1].textContent.includes("サッカー（soccer）"),"missing Japanese sport");
 const sameName={...existing,eventId:"same-name-event"};
 catalogExtras=[catalogRow(sameName),catalogRow({...existing,eventId:"custom",sportType:"floorball-7"})];
 await ws.setContext({actorId,leagueId,canManage:true});
 const events=()=>[...root.querySelectorAll('[data-action="select-event"]')];
 check(events()[0].textContent.includes(existing.eventId)&&events()[1].textContent.includes(sameName.eventId),"identical events ambiguous");
 const filter=()=>root.querySelector('[data-action="filter-sport"]');
 const beforeFilter=wsCalls.length;
 function chooseSport(key){filter().value=key;filter().dispatchEvent(new Event("change"));}
 chooseSport("floorball-7");
 check(events().length===1&&events()[0].textContent.includes("floorball-7"),"custom sport missing");
 chooseSport("baseball");
 check(events().length===2&&wsCalls.length===beforeFilter,"filter reloaded catalog");
 events()[1].click();await until(()=>!!action("save"));
 check(wsCalls.at(-1).args.p_event_id===sameName.eventId&&root.textContent.includes(sameName.eventId)&&root.textContent.includes("野球（baseball）"),"wrong event context");
 action("back-catalog").click();await until(()=>!!filter());
 check(filter().value==="baseball"&&events().length===2,"filter lost on back");
 await ws.setContext({actorId,leagueId,canManage:true});
 check(!filter().value&&events().length===3,"filter leaked across contexts");
 chooseSport("floorball-7");
 catalogExtras=[catalogRow(sameName)];
 action("reload-catalog").click();await until(()=>!!action("select-event"));
 check(!filter()&&events().length===2,"missing filter option hid the remaining events");
 catalogExtras=[];await ws.setContext({actorId,leagueId,canManage:true});
 action("new-draft").click();
 function change(field,value){field.value=value;field.dispatchEvent(new Event("input",{bubbles:true}));}
 change(root.querySelector('[data-draft-field="name"]'),"New Cup");
 const nativeDeadline=root.querySelector('[data-draft-field="deadline"]');
 check(nativeDeadline.type==="datetime-local","native date/time input absent");
 [...root.querySelectorAll('[data-draft-field="candidate-label"]')].forEach((e,i)=>change(e,"Team "+i));
 const localMinute=instant=>new Date(instant+9*3600000).toISOString().slice(0,16);
 change(nativeDeadline,localMinute(Date.now()-86400000));
 check(action("create-draft").disabled&&root.textContent.includes("締切は未来"),"past deadline enabled");
 nativeDeadline.closest("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
 check(attempt===0&&!sessionStorage.getItem("yoso:ranking-v1:pending:"+actorId+":"+leagueId),"expired deadline persisted or sent");
 const futureInstant=Math.floor(Date.now()/60000)*60000+86400000;
 change(nativeDeadline,localMinute(futureInstant));
 check(nativeDeadline.value===localMinute(futureInstant),"native deadline value lost");
 check(!action("create-draft").disabled,"complete creation disabled");
 const createName=root.querySelector('[data-draft-field="name"]');
 change(createName,"🏆".repeat(120));
 check(createName.maxLength>=240&&!action("create-draft").disabled,"120 supplementary characters rejected");
 change(createName,"大".repeat(120)+"🏆");
 check(action("create-draft").disabled&&root.textContent.includes("120文字"),"overlong name accepted");
 change(createName,"New Cup");
 const sport=root.querySelector('select[data-draft-field="sport"]');
 const code=root.querySelector('[data-draft-field="custom-sport"]');
 check(sport?.value==="baseball"&&code.disabled,"default sport or custom control");
 check(sport.getBoundingClientRect().height>=44,"sport touch target too small");
 for(const [key,label] of [["soccer","サッカー"],["basketball","バスケットボール"],["boxing","ボクシング"],["combat","格闘技"],["mma","総合格闘技"]]){
  change(sport,key);
  check(sport.selectedOptions[0]?.textContent===label&&!action("create-draft").disabled,"sport unavailable "+key);
 }
 change(sport,"");
 change(code,"サッカー");
 check(!code.disabled&&action("create-draft").disabled&&root.textContent.includes("半角英小文字"),"custom sport validation");
 change(code,"custom-9");
 check(!action("create-draft").disabled,"valid custom sport rejected");
 change(code,"bad code");
 check(action("create-draft").disabled,"invalid code unexpectedly accepted");
 change(sport,"soccer");
 check(code.disabled&&!action("create-draft").disabled,"inactive custom sport blocked submission");
 action("create-draft").click();
 async function until(fn){for(let i=0;i<100;i++){await Promise.resolve();if(fn())return;}throw Error("workspace operation incomplete");}
 await until(()=>!!action("verify-creation"));
 check(!action("new-draft")&&!action("retry-creation"),"ambiguous create allowed immediate retry or new ID");
 check(Date.parse(JSON.parse(firstArgs).p_deadline)===futureInstant,"JST input sent wrong UTC instant");
 check(JSON.parse(firstArgs).p_sport==="soccer","wrong sport submitted");
 const savedId=JSON.parse(firstArgs).p_event_id;
 ws.dispose();ws=RankingFixture.mountRankingWorkspace(root,wsOptions);
 await ws.setContext({actorId,leagueId,canManage:true});
 check(action("verify-creation")&&root.textContent.includes(savedId),"reload did not restore exact ID");
 check(!action("retry-creation"),"restored pending allowed retry before read");
 check(root.textContent.includes("サッカー（soccer）")&&root.textContent.includes("日本時間"),"missing pending event context");
 const journalKey="yoso:ranking-v1:pending:"+actorId+":"+leagueId,unchangedJournal=sessionStorage.getItem(journalKey);
 action("browse-existing").click();await until(()=>!!action("select-event"));
 check(!action("new-draft")&&action("resume-creation"),"pending catalog allowed new creation");
 check(root.textContent.includes("Existing Cup"),"existing tournament unavailable");
 action("select-event").click();await until(()=>!!action("save"));
 check(root.textContent.includes("Existing Cup")&&action("resume-creation"),"existing event inaccessible while pending");
 check(sessionStorage.getItem(journalKey)===unchangedJournal&&attempt===1,"browsing changed pending journal or resent create");
 action("resume-creation").click();
 check(action("verify-creation")&&!action("retry-creation")&&root.textContent.includes(savedId),"return did not restore original creation");
 await ws.setContext({actorId:"00000000-0000-0000-0000-000000000099",leagueId,canManage:false});
 check(!root.textContent.includes(savedId),"other actor saw pending draft");
 await ws.setContext({actorId,leagueId,canManage:true});
 check(action("verify-creation"),"pending lost after context change");
 action("verify-creation").click();await until(()=>!!action("retry-creation"));
 action("retry-creation").click();await until(()=>!!action("back-catalog"));
 check(root.textContent.includes("New Cup"),"created draft not displayed");
 check(attempt===2,"unexpected creation attempts");
 check(!sessionStorage.getItem("yoso:ranking-v1:pending:"+actorId+":"+leagueId),"completed creation retained journal");
 action("back-catalog").click();await until(()=>!!action("select-event"));
 action("select-event").click();await until(()=>!!action("back-catalog"));
 check(root.textContent.includes("New Cup"),"selected draft not displayed");
 await ws.setContext(null);
 check(!root.textContent.includes("New Cup"),"workspace logout retained draft");
 ws.dispose();
 // A page is scoped to a club and fetched again when returning from an event.
 const member={actorId,leagueId,canManage:false};
 const rows=Array.from({length:201},(_,i)=>catalogRow({...existing,eventId:"p"+(100+i),name:"Cup "+i}));
 rows[0].sport_type=rows[102].sport_type="soccer";
 let delayPage=false,finishPage,denyPage=false;
 const otherClub="00000000-0000-0000-0000-000000000020";
 const pages=RankingFixture.mountRankingWorkspace(root,{client:{rpc:async(name,args)=>{
   const base={actorId,leagueId:args.p_league_id};
   if(name.endsWith("_snapshot"))return {data:{...existing,eventId:args.p_event_id,name:"Selected cup"}};
   if(base.leagueId===otherClub)return {data:{...base,events:[],truncated:false}};
   const more=name.endsWith("_more");
   check(more||name.endsWith("_list"),"unexpected catalog call");
   const start=more?rows.findIndex(e=>e.id===args.p_after)+1:0;
   check(!more||start>0,"missing page cursor");
   if(more&&denyPage)return {error:{code:"42501"}};
   if(more&&delayPage)await new Promise(resolve=>finishPage=resolve);
   return {data:{...base,events:rows.slice(start,start+100),truncated:start+100<rows.length}};
 }}});
 await pages.setContext(member);
 async function turn(key,title){
   const b=action(key);
   check(b&&b.getBoundingClientRect().height>=44,"missing or small "+key);
   b.click();await until(()=>!!action("select-event"));
   check(events()[0].textContent.startsWith(title+" /"),"wrong first event "+title);
 }
 check(!action("prev-page"),"previous exposed on first page");
 chooseSport("soccer");
 check(events().length===1&&root.textContent.includes("このページを競技"),"sport filter not scoped to page");
 await turn("next-page","Cup 100");
 action("select-event").click();await until(()=>!!action("save"));
 await turn("back-catalog","Cup 100");
 await turn("next-page","Cup 200");
 check(events().length===1&&!action("next-page"),"last page overrun");
 await turn("prev-page","Cup 100");
 await turn("prev-page","Cup 0");
 check(filter().value==="soccer"&&events().length===1,"previous page sport not restored");
 await turn("next-page","Cup 100");
 rows.unshift({...rows[0],id:"p099",name:"Inserted"});
 await turn("reload-catalog","Inserted");
 check(!action("prev-page"),"refresh retained history");
 denyPage=true;action("next-page").click();await until(()=>!!action("reload-catalog"));
 check(!events().length&&!action("next-page")&&root.textContent.includes("所属"),"failed page retained data or hid access error");
 denyPage=false;await turn("reload-catalog","Inserted");
 delayPage=true;action("next-page").click();await until(()=>!!finishPage);
 await pages.setContext({...member,leagueId:otherClub});
 check(!events().length&&!action("prev-page"),"page leaked to another club");
 await pages.setContext(member);finishPage();
 await new Promise(resolve=>setTimeout(resolve,0));
 check(events()[0].textContent.startsWith("Inserted /")&&!action("prev-page"),"stale page or cursor restored");
 pages.dispose();
 // Verify the release flag, explicit opening and synchronous scope cleanup.
 const actualSection=document.getElementById("rankingV1Section"),actualButton=document.getElementById("rankingV1Open");
 let unexpected=0;
 window.YosoSupabase={client:async()=>{unexpected++;throw Error("unexpected connection");}};
 window.YosoDataService={isAuthEnabled:()=>{unexpected++;return true;}};
 check(window.YosoRankingV1.enabled===false,"actual shipped flag enabled");
 window.YosoRankingV1.sync({...scope,provider:"supabase",page:"active",authRecoveryMode:false});
 actualButton.click();
 await Promise.resolve();
 check(actualSection.hidden&&getComputedStyle(actualSection).display==="none"&&unexpected===0,"actual disabled section visible or made a request");
 window.YosoRankingV1.invalidate();
 const section=document.createElement("section"),entryButton=document.createElement("button"),entryRoot=document.createElement("div");
 section.append(entryButton,entryRoot);root.append(section);
 let mounts=0,disposed=0;
 const hostContext={...scope,provider:"supabase",page:"active",authRecoveryMode:false};
 const options={section,button:entryButton,root:entryRoot,getHostContext:()=>hostContext,
  makeBridge:()=>{mounts++;return {open:async()=>{entryRoot.textContent="private tournament";return true;},dispose:()=>{disposed++;entryRoot.replaceChildren();}};}};
 check(RankingFixture.RELEASE_ENABLED===false,"release enabled unexpectedly");
 const disabled=RankingFixture.createRankingEntry(options);
 disabled.sync(hostContext);entryButton.click();
 check(section.hidden&&mounts===0,"disabled entry mounted");
 disabled.dispose();
 const enabled=RankingFixture.createRankingEntry({...options,enabled:true});
 enabled.sync(hostContext);
 check(!section.hidden&&mounts===0,"entry did not require explicit action");
 await enabled.open();check(entryRoot.textContent==="private tournament","entry failed");
 enabled.sync({...hostContext,page:"home"});
 check(section.hidden&&entryRoot.textContent===""&&disposed===1,"page exit retained data");
 enabled.sync(hostContext);await enabled.open();
 enabled.sync({...hostContext,leagueId:"00000000-0000-0000-0000-000000000020"});
 check(entryRoot.textContent===""&&disposed===2,"club switch retained data");
 enabled.dispose();
 document.documentElement.dataset.result="pass";document.getElementById("result").textContent="PASS: member save, duplicate rejection, manager explicit review/finalize, safe rendering, logout";
})().catch(error=>{document.documentElement.dataset.result="fail";document.getElementById("result").textContent=String(error.stack||error);});
`;
const page='<!doctype html><html lang="ja"><meta charset="utf-8"><title>Ranking panel fixture</title><link rel="stylesheet" href="/style.css"><div id="root" class="ranking-v1-fixture"></div>'+actualSection+'<pre id="result">pending</pre><script src="/bundle.js"></script><script src="/actual.js"></script><script src="/checks.js"></script></html>';
const routes={"/":page,"/bundle.js":source,"/actual.js":actualBundle,"/style.css":fs.readFileSync(path.join(__dirname,"../styles.css"),"utf8"),"/checks.js":checks};
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,"http://127.0.0.1").pathname;
 res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; form-action 'none'");
 res.setHeader("Content-Type",pathname==="/"? "text/html; charset=utf-8":pathname==="/style.css"?"text/css; charset=utf-8":"application/javascript; charset=utf-8");
 res.writeHead(Object.hasOwn(routes,pathname)?200:404);res.end(routes[pathname]||"");
});
(async()=>{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"yoso-ranking-browser-"));
 try{
  const {stdout}=await run(chrome,["--headless","--no-sandbox","--disable-gpu","--disable-background-networking","--no-proxy-server","--user-data-dir="+profile,"--window-size=390,844","--dump-dom","--virtual-time-budget=10000","http://127.0.0.1:"+server.address().port+"/"],{timeout:30000,maxBuffer:1024*1024});
  assert.ok(stdout.includes('data-result="pass"'),stdout.slice(-6000));
  console.log("PASS: actual Chrome ranking panel / mocked RPC / no external network");
 }finally{fs.rmSync(profile,{recursive:true,force:true});server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
