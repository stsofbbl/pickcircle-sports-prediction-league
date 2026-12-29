// Disposable local Chrome + real SDK, GoTrue and PostgREST.
// Uses actual ranking bundle, host render hook, auth client and data service.
// The surrounding legacy app shell and list_my_clubs are synthetic fixtures.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),http=require("node:http");
const {spawn,execFileSync}=require("node:child_process");
const {createHmac,randomUUID}=require("node:crypto");
const cutover=require("../tests/support/ranking-http-cutover.cjs");
const {scoreRanking}=require("../prototypes/ranking-v1/contract.cjs");
const base=process.env.YOSO_RANKING_HTTP_URL,authBase=process.env.YOSO_RANKING_AUTH_URL,secret=process.env.YOSO_RANKING_HTTP_SECRET;
assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(base,"http://127.0.0.1:39117");assert.equal(authBase,"http://127.0.0.1:39118");
assert.ok(secret&&process.env.CHROME_BIN&&process.argv[2]);
const club="00000000-0000-0000-0000-000000000010";
const otherClub="00000000-0000-0000-0000-000000000020";
const root=path.join(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const msg=b64({alg:"HS256",typ:"JWT"})+"."+b64({role:"anon",aud:"authenticated",exp:Math.floor(Date.now()/1000)+3600});
const anon=msg+"."+createHmac("sha256",secret).update(msg).digest("base64url");
const sql=s=>execFileSync("sudo",["-u","postgres","psql","-X","-qAt","-v","ON_ERROR_STOP=1","-d","yoso_ranking_v1_test","-c",s],{encoding:"utf8",timeout:10000}).trim();
async function account(role,name){
 const email=randomUUID()+"@example.com",password="Fixture-"+randomUUID();
 const response=await fetch(authBase+"/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password})});
 const data=await response.json();
 assert.ok(response.ok,"fixture signup failed: "+response.status);
 const uid=data.user?.id||data.id;assert.match(uid,/^[0-9a-f-]{36}$/);
 const league=role==="outsider"?otherClub:club,r=role==="member"?"member":"owner";
 sql("BEGIN; INSERT INTO auth.users(id) VALUES('"+uid+"'); INSERT INTO public.profiles(id,auth_user_id,display_name) VALUES('"+uid+"','"+uid+"','"+name+"'); INSERT INTO public.league_members(league_id,user_id,role,membership_status) VALUES('"+league+"','"+uid+"','"+r+"','active'); INSERT INTO public.players(id,league_id,profile_id,display_name,is_admin) VALUES('"+randomUUID()+"','"+league+"','"+uid+"','"+name+"',"+(r==="owner")+"); COMMIT;");
 return {uid,email,password};
}
const index=read("index.html"),section=index.match(/<section[^>]+id="rankingV1Section"[^>]*>[\s\S]*?<\/section>/)?.[0];assert.ok(section);
const app=read("app.js");
function extract(start,end){const a=app.indexOf(start),b=app.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return app.slice(a,b);}
const bundle=read("js/ranking-v1.generated.js");
assert.equal(bundle.split("const RELEASE_ENABLED=false;").length,2);
const enabled=bundle.replace("const RELEASE_ENABLED=false;","const RELEASE_ENABLED=true;");
const hook=extract("function rankingV1HostContext()","function applyTheme(")+extract("function applyOnlineAuthUser(","async function bootstrapSupabaseAuth(")+extract("function invalidateOnlineKoshienScope(","function captureOnlineKoshienScope()");
const setup=`
// Count starts before SDK initialization. Never retain request contents.
let fixtureFetchCount=0;
const fixtureFetch=window.fetch.bind(window);
window.fetch=(...args)=>{fixtureFetchCount++;return fixtureFetch(...args);};
window.YOSO_SUPABASE_CONFIG={url:location.origin,anonKey:${JSON.stringify(anon)},sdkUrl:"/sdk.js",activeLeagueId:${JSON.stringify(club)},auth:{enabled:true}};
`;
const harness=`
let onlineAuthUser=null,onlineLeagueId=${JSON.stringify(club)},authRecoveryMode=false,lastRenderedPageId="",loadedKoshienOnlineEventId="",lastKoshienOnlineLoadUserId="";
let onlineKoshienCatalogSequence=0,onlineKoshienCatalog={scope:"",rows:[],busy:false,error:"",truncated:false};
let onlineKoshienSelectionBusy="",onlineKoshienSelectionRequest=null;
const clubEntryFields={mode:"",inviteCode:""};
let onlineKoshienLoadState={status:"idle",reason:""};
let onlineKoshienScopeVersion=0,pendingKoshienLoadPromise=null,pendingKoshienLoadScope=null,loadedKoshienResultRevision="",scopedLocalWorkspace=null;
let koshienPhase2LoadRequest=null,koshienLaterLoadRequest=null,koshienPhase2DraftLoading=false,koshienLaterPhaseLoading=false,koshienPhase2DraftSaving=false,koshienLaterPhaseSaving=false,koshienLaterAdminSaving="";
let koshienPhase2DraftView={},koshienLaterPhaseView={},koshienOnlineRankingView={};
let koshienPhase2DraftMessage="",koshienPhase2DraftMessageKind="",koshienLaterPhaseMessage="",koshienLaterPhaseMessageKind="";
let koshienStartRoundsSaving=false,koshienGameMultipliersSaving=false,koshienStartRoundsMessage="",koshienStartRoundsMessageKind="";
let state={events:[]},onlineLeagueMembers=[],onlineLeagueAdminMessage="",onlineKoshienEventId="",koshienLaterPreviewState=null,clubPathwayState={};
function createOnlineWorkspaceState(){return {events:[],participants:[]};}
function renderAuthState(){}
function render(){}
let pageId="active";
const els={pages:[],navLinks:[]};
const currentAuthUser=()=>onlineAuthUser,currentPageId=()=>pageId;
${hook}
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,attempts=250){for(let i=0;i<attempts;i++){if(fn())return;await sleep(40);}throw Error("timed out: "+label+" / "+document.getElementById("rankingV1Root").textContent.slice(0,200));}
const section=document.getElementById("rankingV1Section"),root=document.getElementById("rankingV1Root");
const button=key=>root.querySelector('[data-action="'+key+'"]');
async function action(key,next,attempts){const b=button(key);check(b&&!b.disabled,"missing action "+key);b.click();if(next)await until(next,key,attempts);}
function change(e,value){check(e,"field missing");e.value=value;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));}
function fill(kind,ids){ids.forEach((id,i)=>change(root.querySelector('[data-pick="'+kind+'-'+i+'"]'),id));}
window.fixture={
 async login(email,password,uid){
  const c=await YosoSupabase.client(),r=await c.auth.signInWithPassword({email,password});
  check(!r.error&&r.data.user.id===uid,"login failed");
  onlineKoshienCatalog={scope:"previous",rows:[{id:"old-event"}],busy:true,error:"old",truncated:true};
  const sequence=onlineKoshienCatalogSequence,scopeVersion=onlineKoshienScopeVersion;
  applyOnlineAuthUser({id:uid,provider:"supabase"});renderPage();
  check(onlineKoshienLoadState.status==="unavailable","login retained previous tournament load state");
  check(onlineKoshienScopeVersion===scopeVersion+1&&!loadedKoshienOnlineEventId&&!loadedKoshienResultRevision,"login retained Koshien scope");
  check(onlineKoshienCatalogSequence===sequence+1&&onlineKoshienCatalog.scope===""&&onlineKoshienCatalog.rows.length===0&&!onlineKoshienCatalog.busy&&!onlineKoshienCatalog.error&&!onlineKoshienCatalog.truncated,"login retained old Koshien catalog");
  check(!section.hidden,"entry hidden after login");return true;
 },
 async enter(expect){document.getElementById("rankingV1Open").click();
  await until(()=>root.textContent.includes(expect),"open workspace");return true;},
 async create(name,deadline,pendingExpected=false){
  if(button("back-catalog"))await action("back-catalog",()=>!!button("new-draft"));
  await action("new-draft",()=>!!button("create-draft"));
  change(root.querySelector('[data-draft-field="name"]'),name);
  const deadlineInput=root.querySelector('[data-draft-field="deadline"]');
  check(deadlineInput.type==="datetime-local","native deadline field missing");
  change(deadlineInput,new Date(Date.parse(deadline)+9*3600000).toISOString().slice(0,-1));
  [...root.querySelectorAll('[data-draft-field="candidate-label"]')].forEach((e,i)=>change(e,"Browser team "+(i+1)));
  await action("create-draft",()=>!!button(pendingExpected?"verify-creation":"review-draft"));return true;
 },
 async pendingDenied(name){
  const key="yoso:ranking-v1:pending:"+onlineAuthUser.id+":"+rankingV1HostContext().leagueId;
  const record=sessionStorage.getItem(key);
  check(record&&root.textContent.includes(name),"missing pending draft before revocation");
  await action("verify-creation",()=>root.textContent.includes("所属・権限"));
  check(!root.textContent.includes(name)&&!root.textContent.includes(JSON.parse(record).id),"revoked draft retained");
  check(!button("retry-creation")&&!button("browse-existing")&&sessionStorage.getItem(key)===record,"unsafe recovery");
  return true;
 },
 async browseAndRecover(name){
  const key="yoso:ranking-v1:pending:"+onlineAuthUser.id+":"+rankingV1HostContext().leagueId;
  const record=sessionStorage.getItem(key);check(record,"missing pending journal");
  await action("browse-existing",()=>!!button("resume-creation")&&!!button("select-event"));
  check(!button("new-draft"),"pending allowed new create");
  const existing=[...root.querySelectorAll('[data-action="select-event"]')].find(b=>b.textContent.includes(name));
  check(existing,"existing event not listed");existing.click();
  await until(()=>root.textContent.includes("ランキング")&&!!button("resume-creation"),"browse prior finalized event");
  check(sessionStorage.getItem(key)===record,"pending journal changed");
  await action("resume-creation",()=>!!button("verify-creation"));
  check(!button("retry-creation"),"retry without new verification");
  await action("verify-creation",()=>!!button("review-draft"));
  check(sessionStorage.getItem(key)===null,"verified creation journal remains");
  return JSON.parse(record).id;
 },
 async open(){await action("review-draft",()=>!!button("open"));await action("open",()=>!!button("save"));return true;},
 async accepting(name){
  await action("accepting-only",()=>!!button("all-events")&&root.textContent.includes(name));
  check(root.textContent.includes("締切順"),"missing accepting context");
  return true;
 },
 async search(name){
  const starts=fixtureFetchCount;
  const field=root.querySelector('[data-action="search-event"]');
  change(field,name+"-missing");
  check(!button("select-event"),"search retained unrelated events");
  change(field,name.toLowerCase());
  const matches=root.querySelectorAll('[data-action="select-event"]');
  check(matches.length===1&&matches[0].textContent.includes(name),"member search did not isolate new event");
  await sleep(0);
  check(fixtureFetchCount===starts,"search started a fetch");
  return true;
 },
 async verifyStatus(name,label){
  await action("back-catalog",()=>!!button("select-event"));
  const row=button("select-event");
  check(row.textContent.includes(name)&&row.textContent.includes(label),"wrong personal submission label");
  await window.fixture.choose(name);
  return true;
 },
 async choose(name){const b=[...root.querySelectorAll('[data-action="select-event"]')].find(e=>e.textContent.includes(name));check(b,"event absent");b.click();await until(()=>!!button("save")||!!button("refresh"),"select event");return true;},
 ids(){return [...root.querySelector('[data-pick="own-0"]').options].map(o=>o.value).filter(Boolean);},
 // Poll a read-only RPC, never a save. Wait for the actual schema cache,
 // not just the DDL commit or an arbitrary delay.
 async waitForStatus(league,actor,removed){
  const c=await YosoSupabase.client();
  let last="";
  for(let i=0;i<60;i++){
   const r=await c.rpc("ranking_v1_api_write_status",{p_league_id:league,p_actor_id:actor});
   last=String(Number(r.status))+" "+(/^(PGRST[0-9]{3}|[A-Z0-9]{5})$/.test(r.error?.code)?r.error.code:"-");
   if(removed?r.status===404&&r.error?.code==="PGRST202":
     !r.error&&r.data?.paused===true&&r.data.actorId===actor&&r.data.leagueId===league)return true;
   await sleep(100);
  }
  throw Error("schema reload not observed: "+last);
 },
 async unavailableSave(ids){
  fill("own",ids);
  await action("save",()=>root.textContent.includes("送信していません")&&!button("save"));
  check(!root.textContent.includes("Browser team")&&!root.querySelector("[data-pick]"),"old draft retained");
  await window.fixture.refresh("データを取得できませんでした");
  return true;
 },
 async pausedSave(ids){
  fill("own",ids);
  await action("save",()=>root.textContent.includes("保存を一時停止")&&!button("save"));
  return true;
 },
 async lateSave(ids){
  fill("own",ids);
  await action("save",()=>root.textContent.includes("締切を過ぎたか")&&!button("save"));
  check(!root.textContent.includes("Browser team")&&!root.textContent.includes("保存応答・再取得"),"rejected edit remained visible");
  return true;
 },
 async removeMember(leagueId,userId){
  const receipt=await YosoDataService.league.removeMember({leagueId,userId});
  check(receipt?.removed&&receipt.history_preserved&&receipt.league_id===leagueId&&receipt.user_id===userId,"removal receipt");
  return true;
 },
 async requestReturn(leagueId){
  const receipt=await YosoDataService.league.requestJoin({leagueId});
  check(receipt?.request_status==="pending"&&!!receipt.request_id,"rejoin not pending");
  return receipt.request_id;
 },
 async cannotSelfApprove(requestId){
  try{await YosoDataService.league.reviewJoinRequest({requestId,approve:true});}
  catch(error){check(error?.code==="42501","unexpected self-review error");return true;}
  throw Error("member approved own request");
 },
 async approveReturn(leagueId,userId,requestId){
  const api=YosoDataService.league;
  const rows=await api.listPendingJoinRequests({leagueId});
  check(rows.filter(r=>r.request_id===requestId&&r.requester_id===userId).length===1,"missing request");
  const receipt=await api.reviewJoinRequest({requestId,approve:true});
  check(receipt?.request_status==="approved"&&receipt.league_id===leagueId&&receipt.requester_id===userId
    &&receipt.request_id===requestId,"approval receipt");
  return true;
 },
 async deniedWhilePending(name){
  check(!root.textContent.includes(name)&&!root.textContent.includes("Browser team"),"event visible after removal");
  check(document.activeElement===button("refresh"),"missing recovery focus");
  await action("refresh",()=>root.textContent.includes("操作できません。所属・権限"));
  check(document.activeElement===button("refresh"),"missing pending recovery focus");
  check(!button("save")&&!root.querySelector("[data-pick]")&&!root.textContent.includes(name)
    &&!root.textContent.includes("Browser team"),"pending member could see private event");
  return true;
 },
 async interruptedSave(ids,message){
  fill("own",ids);
  // Two schema reloads can exceed the normal 10s UI wait. Stay below the 25s CDP timeout.
  await action("save",()=>root.textContent.includes(message)&&!button("save"),500);
  check(!root.querySelector("[data-pick]")&&!root.textContent.includes("保存応答・再取得"),"stale order or false confirmation");
  check(!root.textContent.includes("PGRST")&&!root.textContent.includes("ranking_v1_"),"internal error displayed");
  return true;
 },
 async uncertainSave(ids){
  fill("own",ids);
  await action("save",()=>root.textContent.includes("保存結果を確認できません")&&!button("save"));
  return true;
 },
 async conflictSave(ids){
  fill("own",ids);
  await action("save",()=>root.textContent.includes("この画面の情報が古いため")&&!button("save"));
  check(!root.textContent.includes("Browser team")&&!root.textContent.includes("保存応答・再取得"),"stale save displayed as successful");
  return true;
 },
 async verifyOrder(text,ids){
  await window.fixture.refresh(text);
  check(ids.every((id,i)=>root.querySelector('[data-pick="own-'+i+'"]').value===id),"wrong order after reload");
  return true;
 },
 unchangedSave(){
  const save=button("save");
  check(save&&save.disabled,"unchanged order enabled");
  save.closest("form").dispatchEvent(new Event("submit",{cancelable:true}));
  return true;
 },
 async save(ids){fill("own",ids);await action("save",()=>root.textContent.includes("保存応答・再取得"));return true;},
 async refresh(text){await action("refresh",()=>root.textContent.includes(text)&&!!button("refresh")&&!button("refresh").disabled);return root.textContent;},
 async finalize(ids){await action("close",()=>!!button("review-result"));fill("result",ids);await action("review-result",()=>!!button("finalize"));await action("finalize",()=>root.textContent.includes("ランキング"));return root.textContent;},
 async membershipDenied(){await action("refresh",()=>root.textContent.includes("所属・権限"));check(!root.textContent.includes("Browser team"),"revoked member retained view");return true;},
 async leave(){pageId="home";renderPage();check(section.hidden&&root.textContent==="","navigation retained data");pageId="active";renderPage();return true;},
 async logout(options){YosoRankingV1.invalidate();const c=await YosoSupabase.client();const {error}=await c.auth.signOut(options);check(!error,"logout failed");onlineKoshienCatalog={scope:"current",rows:[{id:"old-event"}],busy:true,error:"",truncated:false};const sequence=onlineKoshienCatalogSequence;applyOnlineAuthUser(null);renderPage();check(section.hidden&&root.textContent==="","logout retained data");check(onlineKoshienCatalogSequence===sequence+1&&onlineKoshienCatalog.scope===""&&onlineKoshienCatalog.rows.length===0&&!onlineKoshienCatalog.busy,"logout retained Koshien catalog");return true;},
 text(){return root.textContent;},canCreate(){return !!button("new-draft");},visible(){return !section.hidden;}
};
`;
const page='<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="/style.css">'+section+'<script src="/setup.js"></script><script src="/sdk.js"></script><script src="/client.js"></script><script src="/service.js"></script><script src="/ranking.js"></script><script src="/harness.js"></script></html>';
const routes={"/":page,"/style.css":read("styles.css"),"/setup.js":setup,"/sdk.js":fs.readFileSync(process.argv[2],"utf8"),"/client.js":read("js/supabase-client.js"),"/service.js":read("js/data-service.js"),"/ranking.js":enabled,"/harness.js":[harness,
  read("prototypes/club-reinvite/panel.js"),read("tests/support/ranking-reinvite-browser.js")].join("\n")};
let receiptProbe=null;
let inFlight=null,consentProbe=null,consentCalls=0,closeCalls=0;
let calls=0,legacySaveCalls=0,saveCalls=0,hideSaveResponse=false,createCalls=0,hideCreateResponse=false,hiddenCreateId=null;
const server=http.createServer(async(req,res)=>{
 let consent;
 try{
  const url=new URL(req.url,"http://127.0.0.1");
  if(Object.hasOwn(routes,url.pathname)){
   res.setHeader("Content-Type",url.pathname==="/"? "text/html; charset=utf-8":url.pathname.endsWith(".css")?"text/css":"application/javascript");
   res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:");
   res.end(routes[url.pathname]);return;
  }
  const auth=url.pathname.startsWith("/auth/v1/"),rest=url.pathname.startsWith("/rest/v1/");
  if(!auth&&!rest){res.writeHead(404);res.end();return;}
  calls++;
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const headers={};
  for(const key of ["authorization","apikey","content-type","accept","prefer","range","x-client-info","x-supabase-api-version","accept-profile","content-profile"])if(req.headers[key])headers[key]=req.headers[key];
  const isCreate=rest&&req.method==="POST"&&url.pathname.endsWith("/rpc/ranking_v1_api_create_draft");
  if(isCreate)createCalls++;
  const isSave=rest&&req.method==="POST"&&url.pathname.endsWith("/rpc/ranking_v1_api_checked_save");
  const isConsent=rest&&req.method==="POST"&&url.pathname.endsWith("/rpc/fixture_accept");
  if(isConsent)consentCalls++;
  if(rest&&req.method==="POST"&&url.pathname.endsWith("/rpc/fixture_cancel"))closeCalls++;
  consent=isConsent?consentProbe:null;
  if(consent){
   consentProbe=null;
   await consent.before();
  }
  if(isSave)saveCalls++;
  const probe=isSave?inFlight:null;
  if(probe){
   inFlight=null;
   assert.ok(probe.ready);
   await probe.before?.();
  }
  if(rest&&url.pathname.endsWith("/rpc/ranking_v1_api_save"))legacySaveCalls++;
  const upstream=await fetch((auth?authBase:base)+url.pathname.slice(8)+url.search,{method:req.method,headers,...(["GET","HEAD"].includes(req.method)?{}:{body:Buffer.concat(chunks)}),signal:AbortSignal.timeout(10000)});
  if(receiptProbe&&rest&&url.pathname.endsWith("/rpc/fixture_receipt")){
   const probe=receiptProbe;
   receiptProbe=null;
   try{
    assert.ok(upstream.ok);
    assert.equal(await upstream.json(),"cancel");
    await probe.logout();
    probe.completed=true;
   }catch(error){probe.failure=error;}
   res.writeHead(502,{"Content-Type":"application/json"});
   res.end(JSON.stringify({message:"fixture delayed receipt failure"}));return;
  }
  if(inFlight&&rest&&url.pathname.endsWith("/rpc/ranking_v1_api_write_status")&&upstream.ok){
   inFlight.ready=(await upstream.clone().json()).paused===false;
  }
  if(probe){
   probe.code=upstream.ok?"ok":(await upstream.clone().json()).code;
   if(upstream.ok)await probe.after?.();
  }
  if(consent){
   await consent.after();
   consent.code=upstream.ok?"ok":(await upstream.clone().json()).code;
  }
  if(upstream.ok&&((isSave&&hideSaveResponse)||consent)){
   await upstream.arrayBuffer();
   if(isSave)hideSaveResponse=false;
   res.writeHead(502,{"Content-Type":"application/json"});
   res.end(JSON.stringify({message:"fixture lost write response"}));return;
  }
  if(isCreate&&hideCreateResponse&&upstream.ok){
   // A real committed RPC succeeded; only its local proxy response is replaced.
   hideCreateResponse=false;
   const result=await upstream.json();
   hiddenCreateId=JSON.parse(Buffer.concat(chunks).toString("utf8")).p_event_id;
   assert.equal(result.eventId,hiddenCreateId);
   res.writeHead(502,{"Content-Type":"application/json"});
   res.end(JSON.stringify({message:"fixture lost creation response"}));return;
  }
  res.statusCode=upstream.status;
  for(const key of ["content-type","content-range","range-unit"])if(upstream.headers.has(key))res.setHeader(key,upstream.headers.get(key));
  res.end(Buffer.from(await upstream.arrayBuffer()));
 }catch(error){
  if(consent)consent.failure=error;
  res.writeHead(502);res.end("local fixture proxy failure");
 }
});
async function browser(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"ranking-http-chrome-"));
 // Preserve the launch mode from the successful browser run; do not detach Chrome.
 const proc=spawn(process.env.CHROME_BIN,["--headless","--no-sandbox","--disable-gpu","--disable-background-networking","--no-proxy-server","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:["ignore","ignore","pipe"]});
 let exitInfo=null,stderr="",ws;
 const exited=new Promise(resolve=>{
  proc.once("exit",(code,signal)=>{exitInfo={code,signal};resolve();});
  proc.once("error",error=>{exitInfo={error:error.message};resolve();});
 });
 proc.stderr.on("data",chunk=>{stderr=(stderr+chunk.toString()).slice(-4000);});
 async function close(){
  try{ws?.close();}finally{
   try{
    if(!exitInfo){
     proc.kill("SIGTERM");
     await Promise.race([exited,delay(3000)]);
    }
    if(!exitInfo){
     proc.kill("SIGKILL");
     await Promise.race([exited,delay(3000)]);
    }
    if(!exitInfo)throw Error("Chrome process did not exit");
   }finally{
    // A child may still be releasing profile files after the main process exits.
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
   }
  }
 }
 try{
  const portFile=path.join(profile,"DevToolsActivePort");
  let port="";
  for(let i=0;i<200;i++){
   if(exitInfo)throw Error("Chrome exited before DevTools ready: "+JSON.stringify(exitInfo)+" / "+stderr);
   try{
    const candidate=fs.readFileSync(portFile,"utf8").split("\n")[0].trim();
    if(/^\d+$/.test(candidate)&&Number(candidate)>0&&Number(candidate)<=65535){port=candidate;break;}
   }catch(error){if(error.code!=="ENOENT")throw error;}
   await delay(100);
  }
  if(!port)throw Error("Chrome DevTools startup timed out: "+stderr);
  const tabs=await(await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  const tab=tabs.find(t=>t.type==="page");assert.ok(tab);
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let seq=0;const pending=new Map();
  ws.addEventListener("message",e=>{const data=JSON.parse(e.data);const cb=pending.get(data.id);if(cb){pending.delete(data.id);cb(data);}});
  function send(method,params={}){return new Promise((resolve,reject)=>{
   const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout "+method));},25000);
   pending.set(id,data=>{clearTimeout(timer);if(data.error)reject(Error(data.error.message));else resolve(data.result);});
   ws.send(JSON.stringify({id,method,params}));
  });}
  async function evaluate(expression){const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
   if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
   return r.result.value;}
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  for(let i=0;i<100;i++){if(await evaluate("typeof window.fixture==='object'"))break;await delay(100);}
  assert.equal(await evaluate("typeof window.fixture"),"object");
  return {call:(method,...args)=>evaluate("fixture["+JSON.stringify(method)+"]("+args.map(a=>JSON.stringify(a)).join(",")+")"),close};
 }catch(error){try{await close();}catch(cleanupError){throw new AggregateError([error,cleanupError],"Chrome startup and cleanup failed");}throw error;}
}
(async()=>{
 const browsers=[];
 try{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const owner=await account("owner","Browser owner"),member=await account("member","Browser member"),outsider=await account("outsider","Browser outsider");
  for(let i=0;i<4;i++)browsers.push(await browser());
  const [a,m,x,second]=browsers;
  for(const [b,u] of [[a,owner],[m,member],[x,outsider],[second,member]])await b.call("login",u.email,u.password,u.uid);
  await a.call("enter","大会一覧");await m.call("enter","大会一覧");
  assert.equal(await a.call("canCreate"),true);assert.equal(await m.call("canCreate"),false);
  await x.call("enter","クラブ所属を確認できません");
  assert.equal(await x.call("canCreate"),false);
  const name="Browser E2E "+randomUUID().slice(0,8),deadline=new Date(Date.now()+60000).toISOString();
  await a.call("create",name,deadline);await a.call("open");
  const ids=await a.call("ids");assert.equal(ids.length,4);
  await m.call("leave");await m.call("enter",name);
  await m.call("accepting",name);
  await m.call("search",name);
  await m.call("choose",name);
  console.log("PASS: authenticated member found the newly opened event without another HTTP request");
  const other=[ids[1],ids[0],ids[3],ids[2]];
  async function checkPause(stop,resume){
    const beforePause=saveCalls;
    sql(stop);
    try{
      // Owner has an older editable view. Member reloads during the pause.
      await a.call("pausedSave",ids);
      const held=await m.call("refresh","保存を一時停止");
      assert.ok(held.includes("閲覧のみ")&&!held.includes("予想受付中"));
      assert.equal(saveCalls,beforePause,"paused client dispatched a save");
    }finally{
      sql(resume);
    }
    await a.call("refresh","予想受付中");
    await m.call("refresh","予想受付中");
    assert.equal(saveCalls,beforePause,"resume retried a prediction automatically");
  }
  const fixture="SET yoso.http_fixture='on';";
  await checkPause(fixture+read("tests/sql/ranking-hold-apply.sql"),fixture+read("tests/sql/ranking-hold-resume.sql"));
  console.log("PASS: authenticated pause, stale form blocked before save, read-only refresh and resume");
  // The HTTP fixture is discarded on exit. Exercise the rest of the lifecycle
  // under the alternative triggers, using the same client contract.
  const installGate=fixture+read("tests/sql/ranking-hold-switch.sql");
  // Only the disposable setup transaction can be retried. A rejected NOWAIT
  // rolls back its preceding DDL when psql exits. Never retry a client RPC.
  for(let attempt=1;;attempt++){
    try{
      sql(installGate);
      break;
    }catch(error){
      const contention=/^ERROR: +could not obtain lock on relation "public\.(events|predictions|results|scores)"$/;
      if(attempt>=4||!contention.test(error.stderr?.trim()))throw error;
      console.log("Disposable gate install: lock busy, retry after rollback",attempt);
      await delay(100*attempt);
    }
  }
  await checkPause("SELECT ranking_v1_private.set_hold(true);","SELECT ranking_v1_private.set_hold(false);");
  console.log("PASS: authenticated single-row pause and resume, no automatic save");
  const withdrawal="public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid)";
  await checkPause("REVOKE EXECUTE ON FUNCTION "+withdrawal+" FROM authenticated;",
    "GRANT EXECUTE ON FUNCTION "+withdrawal+" TO authenticated;");
  console.log("PASS: missing comparison permission stopped stale form, read-only refresh, no replay on repair");
  await a.call("save",ids);
  await m.call("verifyStatus",name,"未予想");
  await second.call("enter",name);
  await second.call("choose",name);
  const beforeLoss=saveCalls;
  hideSaveResponse=true;
  await m.call("uncertainSave",other);
  assert.equal(hideSaveResponse,false);
  await m.call("verifyOrder","送信した予想と一致しています",other);
  assert.equal(saveCalls,beforeLoss+1);
  await second.call("conflictSave",ids);
  await second.call("verifyOrder","取得時の提出内容と同じです",other);
  assert.equal(saveCalls,beforeLoss+2,"stale initial submission replayed");
  hideSaveResponse=true;
  await m.call("uncertainSave",ids);
  assert.equal(hideSaveResponse,false);
  await second.call("unchangedSave");
  assert.equal(saveCalls,beforeLoss+3,"unchanged stale form submitted");
  await second.call("conflictSave",[...ids].reverse());
  await second.call("verifyOrder","取得時の提出内容と同じです",ids);
  assert.equal(saveCalls,beforeLoss+4,"stale edit replayed");
  console.log("PASS: two real profiles, stale initial submission and stale edit rejected, latest order retained");
  console.log("PASS: stale unedited form did not replace the other profile's newer submission");
  await second.call("save",other);
  await m.call("verifyOrder","送信した予想と異なります",other);
  assert.equal(saveCalls,beforeLoss+5);
  console.log("PASS: lost save responses and same member in two profiles, server order verified without replay");
  // The other profile restores exactly the order still displayed by m.
  await second.call("save",ids);
  await second.call("save",other);
  const beforeConflict=saveCalls;
  await m.call("conflictSave",ids);
  await m.call("verifyOrder","取得時の提出内容と同じです",other);
  assert.equal(saveCalls,beforeConflict+1);
  console.log("PASS: stale edit after A-B-A rejected in separate Chrome profiles without replay");
  // Both profiles still have the same submitted order. Only the second
  // observes the outage. The first keeps its pre-cutover revision.
  const beforeSwap=saveCalls;
  sql(fixture+cutover.remove);
  try{
    await second.call("waitForStatus",club,member.uid,true);
    await second.call("unavailableSave",ids);
  }finally{
    sql(fixture+cutover.restore);
  }
  await second.call("waitForStatus",club,member.uid,false);
  await second.call("refresh","保存を一時停止");
  assert.equal(saveCalls,beforeSwap,"missing status allowed submission");
  assert.equal(sql("SELECT ranking_v1_private.set_hold(false);"),"f");
  await m.call("conflictSave",ids);
  await m.call("verifyOrder","取得時の提出内容と同じです",other);
  assert.equal(saveCalls,beforeSwap+1,"old revision replayed");
  hideSaveResponse=true;
  await m.call("uncertainSave",ids);
  assert.equal(hideSaveResponse,false);
  await m.call("verifyOrder","送信した予想と一致しています",ids);
  assert.equal(saveCalls,beforeSwap+2,"lost post-cutover save replayed");
  await m.call("save",other);
  assert.equal(saveCalls,beforeSwap+3);
  assert.equal(legacySaveCalls,0,"legacy save fallback");
  console.log("PASS: PostgREST schema removal and reload, no offline save, stale revision rejected, lost response reconciled");
  // Keep the user's save request intact. Only the separate profile probes
  // schema availability while the original request is in flight.
  async function removeApis(){
    sql(fixture+cutover.remove);
    await second.call("waitForStatus",club,member.uid,true);
  }
  async function restoreApis(){
    sql(fixture+cutover.restore);
    await second.call("waitForStatus",club,member.uid,false);
    assert.equal(sql("SELECT ranking_v1_private.set_hold(false);"),"f");
  }
  async function race({before,after,message,code,recover,order,notice}){
    const count=saveCalls;
    const probe={before,after,ready:false,code:null};
    inFlight=probe;
    try{
      await m.call("interruptedSave",ids,message);
      assert.equal(probe.ready,true,"no successful preflight");
      assert.equal(probe.code,code,"unexpected save response");
    }finally{
      inFlight=null;
    }
    if(recover)await recover();
    await m.call("verifyOrder",notice||"取得時の提出内容と同じです",order);
    assert.equal(saveCalls,count+1,"in-flight request replayed");
    assert.equal(legacySaveCalls,0,"in-flight save bypassed revision check");
  }
  await race({
    before:()=>assert.equal(sql("SELECT ranking_v1_private.set_hold(true);"),"t"),
    message:"保存を一時停止しています",code:"55000",order:other,
    recover:()=>assert.equal(sql("SELECT ranking_v1_private.set_hold(false);"),"f")
  });
  await race({before:removeApis,message:"現在、予想を受け付けられません",code:"PGRST202",recover:restoreApis,order:other});
  await race({
    before:async()=>{await removeApis();await restoreApis();},
    message:"この画面の情報が古いため",code:"PT409",order:other
  });
  await race({
    after:removeApis,message:"保存応答は確認済みです",code:"ok",recover:restoreApis,
    notice:"送信した予想と一致しています",order:ids
  });
  await m.call("save",other);
  console.log("PASS: in-flight save after ready: paused, unavailable, stale and acknowledged before read outage; no replay");
  // Start both profiles with the same receipt. No cutover or intervening
  // pick changes: only membership changes can invalidate the second form.
  await second.call("verifyOrder","取得時の提出内容と同じです",other);
  const slot=()=>sql("SELECT submission_slot FROM ranking_v1_private.prediction_players WHERE user_id='"+member.uid+"' AND league_id='"+club+"';");
  const retained=slot();
  assert.match(retained,/^[1-9][0-9]*$/);
  let firstRequest;
  const beforeRejoin=saveCalls;
  await race({
    before:()=>a.call("removeMember",club,member.uid),
    message:"クラブの所属・権限を確認してから",code:"42501",order:other,
    recover:async()=>{
      firstRequest=await m.call("requestReturn",club);
      await m.call("cannotSelfApprove",firstRequest);
      await m.call("deniedWhilePending",name);
      await a.call("approveReturn",club,member.uid,firstRequest);
    }
  });
  async function checkRestoredEdit(beforeConflict){
    await second.call("conflictSave",ids);
    await second.call("verifyOrder","取得時の提出内容と同じです",other);
    assert.equal(saveCalls,beforeConflict+1,"denied or stale request replayed");
    assert.equal(slot(),retained);
    await second.call("save",ids);
    await m.call("verifyOrder","取得時の提出内容と同じです",ids);
    await m.call("save",other);
    assert.equal(saveCalls,beforeConflict+3);
    assert.equal(legacySaveCalls,0);
    assert.equal(slot(),retained);
  }
  await checkRestoredEdit(beforeRejoin+1);
  console.log("PASS: in-flight membership removal, denied self-approval and pending read, owner approval, old profile rejected, fresh edits retain slot");
  // The member now has an approved request. Require an owner invitation,
  // explicit recipient consent and a new review before restoring access.
  await second.call("verifyOrder","取得時の提出内容と同じです",other);
  assert.match(firstRequest,/^[0-9a-f-]{36}$/);
  const priorApproval=()=>sql("SELECT to_jsonb(r) FROM public.league_join_requests r WHERE id='"+firstRequest+
    "' AND status='approved' AND reviewed_at IS NOT NULL AND reviewed_by='"+owner.uid+"';");
  const originalApproval=priorApproval();
  assert.ok(originalApproval,"prior review missing");
  const beforeInvite=saveCalls;
  await a.call("removeMember",club,member.uid);
  await m.call("membershipDenied");
  // Hold the member's request in the local proxy while another Chrome
  // profile confirms the opposite choice. No request is replayed.
  async function competeForInvite(winner,invitation){
    const beforeConsent=consentCalls,beforeClose=closeCalls;
    if(winner!=="withdraw")await second.call("prepareDecline");
    const probe={
      before:async()=>{
        if(winner==="withdraw")await a.call("closeInvitation","withdraw",true);
        if(winner==="cancel")await second.call("closeInvitation","cancel",true);
      },
      after:async()=>{
        if(winner!=="accept")return;
        await Promise.all([a.call("closeInvitation","withdraw",false),second.call("closeInvitation","cancel",false)]);
      }
    };
    consentProbe=probe;
    try{
      await m.call("consentAfterRemoval",winner);
      if(probe.failure)throw probe.failure;
      assert.equal(probe.code,winner==="accept"?"ok":"42501");
      assert.equal(consentCalls,beforeConsent+1,"consent replayed");
      assert.equal(closeCalls,beforeClose+(winner==="accept"?2:1),"close replayed");
    }catch(error){
      throw probe.failure || error;
    }finally{
      consentProbe=null;
    }
    assert.equal(sql("SELECT decision FROM reinvite.offers WHERE id='"+invitation+"' AND prior_id='"+firstRequest+
      "' AND closed_at IS NOT NULL;"),winner);
    assert.equal(sql("SELECT count(*) FROM public.league_join_requests WHERE previous_id='"+firstRequest+"';"),
      winner==="accept"?"1":"0");
    assert.equal(sql("SELECT membership_status FROM public.league_members WHERE league_id='"+club+
      "' AND user_id='"+member.uid+"';"),"removed","invitation granted access before approval");
    assert.ok(priorApproval()===originalApproval,"prior review changed in race");
    assert.equal(slot(),retained);
    if(winner!=="withdraw")await second.call("dismissReturn");
  }
  // Only this profile signs out. Other members still need their original sessions.
  async function checkSignedOutReceipt(){
    const beforeConsent=consentCalls,beforeClose=closeCalls;
    const probe={logout:()=>x.call("logoutPendingReceipt")};
    receiptProbe=probe;
    try{
      await x.call("acceptAfterDecline");
      assert.ok(probe.completed);
    }catch(error){
      throw probe.failure || error;
    }finally{
      receiptProbe=null;
    }
    assert.equal(consentCalls,beforeConsent+1);
    assert.equal(closeCalls,beforeClose);
    assert.equal(sql("SELECT count(*) FROM public.league_join_requests WHERE previous_id='"+firstRequest+"';"),"0");
    assert.ok(priorApproval()===originalApproval && slot()===retained);
    await x.call("login",outsider.email,outsider.password,outsider.uid);
    console.log("PASS: local logout before receipt HTTP 502, late error discarded without retry or new request");
  }
  for(const winner of ["withdraw","cancel"]){
    const closed=await a.call("offerReturn",club);
    assert.match(closed,/^[0-9a-f-]{36}$/);
    if(winner==="cancel"){
      await x.call("login",member.email,member.password,member.uid);
      await x.call("prepareDecline");
    }
    await competeForInvite(winner,closed);
    if(winner==="cancel")await checkSignedOutReceipt();
    await m.call("membershipDenied");
    // Prove the cooldown before advancing only this disposable offer's
    // test clock for the next scenario. No membership or decision is reset.
    await a.call("verifyNoOffer");
    assert.equal(sql("UPDATE reinvite.offers SET blocked_until=now()-interval '1 second' WHERE "+
      "current_database()='yoso_ranking_v1_test' AND id='"+closed+"' AND blocked_until-closed_at=interval '168 hours' RETURNING true;"),"t");
  }
  console.log("PASS: withdrawal and decline beat pending HTTP consent, no new request, 168-hour cooldown checked");
  const invitation=await a.call("offerReturn",club);
  assert.match(invitation,/^[0-9a-f-]{36}$/);
  await x.call("rejectWrongRecipient",invitation);
  await x.call("login",member.email,member.password,member.uid);
  await x.call("prepareDelayedReceipt");
  const beforeConsent=consentCalls;
  await competeForInvite("accept",invitation);
  const beforeSwitch=closeCalls;
  await x.call("switchDuringReceipt",outsider.email,outsider.password,outsider.uid,invitation);
  assert.equal(closeCalls,beforeSwitch+1,"decline replayed during account switch");
  assert.ok(priorApproval()===originalApproval && slot()===retained,"switch modified history or prediction");
  console.log("PASS: real SDK account switch during receipt delivery, old panel cleared, new account denied receipt");
  console.log("PASS: consent committed before withdrawal and decline, both rejected, recipient receipt and owner privacy verified");
  const pending=await a.call("pendingReturn",club,member.uid);
  assert.match(pending,/^[0-9a-f-]{36}$/);
  assert.notEqual(pending,firstRequest);
  const successor=()=>sql("SELECT status FROM public.league_join_requests WHERE id='"+pending+
    "' AND previous_id='"+firstRequest+"' AND requester_id='"+member.uid+"' AND league_id='"+club+"';");
  assert.equal(successor(),"pending");
  assert.ok(priorApproval()===originalApproval,"prior review changed on consent");
  await m.call("cannotSelfApprove",pending);
  await m.call("returnToPrediction");
  await m.call("deniedWhilePending",name);
  await a.call("approveReturn",club,member.uid,pending);
  assert.equal(successor(),"approved");
  assert.ok(priorApproval()===originalApproval,"prior review changed on approval");
  await m.call("verifyApprovedReturn");
  for(const profile of [a,m,x])await profile.call("dismissReturn");
  await m.call("verifyOrder","取得時の提出内容と同じです",other);
  await checkRestoredEdit(beforeInvite);
  assert.equal(consentCalls,beforeConsent+1);
  console.log("PASS: authenticated reinvite panel, outsider denied, lost consent receipt recovered once, approval, stale profile rejected, same slot");
  await m.call("verifyStatus",name,"提出済み");
  console.log("PASS: member catalog refreshed after own save, independent of owner submission");
  const privateText=await m.call("text");assert.ok(privateText.includes("他の会員の予想は締切まで非公開"));assert.ok(!privateText.includes("Browser owner")&&!privateText.includes("暫定"));
  await delay(Math.max(0,Date.parse(deadline)-Date.now()+400));
  const beforeLate=saveCalls;
  await m.call("lateSave",ids);
  for(const client of [a,m]){
    const snapshot=await client.call("refresh","公開予想");
    assert.ok(/公開予想は暫定[^「]*「再取得」を押してください/.test(snapshot));
  }
  assert.equal(saveCalls,beforeLate+1,"late edit missing or retried on refresh");
  const result=await a.call("finalize",ids);
  const memberResult=await m.call("refresh","ランキング");
  assert.ok(!result.includes("暫定")&&!memberResult.includes("暫定"));
  const config={version:1,candidates:ids.map((id,i)=>({id,label:"Browser team "+(i+1),multiplierTenths:10}))};
  const score=p=>scoreRanking({config,prediction:{version:1,candidateIds:p},result:{version:1,candidateIds:ids}}).scoreTenths/10;
  for(const t of [result,memberResult]){assert.ok(t.includes("1位 Browser owner "+score(ids)+"pt"));assert.ok(t.includes("2位 Browser member "+score(other)+"pt"));}
  console.log("PASS: rejected late edit explained, no replay, earlier pick scored");
  // Exercise the actual SDK/HTTP recovery path after a committed create.
  const beforeCreate=createCalls;
  hideCreateResponse=true;
  const recoveryName="Recovery "+randomUUID().slice(0,8);
  await a.call("create",recoveryName,new Date(Date.now()+86400000).toISOString(),true);
  assert.equal(hideCreateResponse,false);assert.match(hiddenCreateId,/^[0-9a-f-]{36}$/);
  assert.equal(sql("SELECT count(*) FROM public.events WHERE id='"+hiddenCreateId+"' AND status='draft'"),"1");
  assert.equal(await a.call("browseAndRecover",name),hiddenCreateId);
  assert.equal(createCalls,beforeCreate+1,"unexpected retry of committed create");
  assert.equal(sql("SELECT count(*) FROM public.events WHERE id='"+hiddenCreateId+"' AND status='draft'"),"1");
  console.log("PASS: committed creation with lost proxy response, browse another event, recover exact ID without resending");
  hideCreateResponse=true;
  const pendingName="Pending "+randomUUID().slice(0,8);
  await a.call("create",pendingName,new Date(Date.now()+86400000).toISOString(),true);
  sql("UPDATE public.league_members SET membership_status='removed' WHERE league_id='"+club+"' AND user_id IN ('"+owner.uid+"','"+member.uid+"')");
  await a.call("pendingDenied",pendingName);
  assert.equal(createCalls,beforeCreate+2,"denied creation retried");
  console.log("PASS: revoked manager loses pending draft display without resubmission");
  await m.call("membershipDenied");await second.call("membershipDenied");
  await a.call("leave");await a.call("logout");await m.call("logout");await second.call("logout");await x.call("logout");
  console.log("PASS: actual Chrome independent profiles + real GoTrue/SDK/PostgREST, creation/open/save/deadline/finalize/ranking/revocation/logout; "+calls+" local HTTP requests");
 }finally{
  // One cleanup failure must not leave other browsers or the proxy running.
  const closed=await Promise.allSettled(browsers.map(b=>b.close()));
  if(server.listening){
   await new Promise((resolve,reject)=>{
    server.close(error=>error?reject(error):resolve());
    server.closeAllConnections();
   });
  }
  const failures=closed.filter(result=>result.status==="rejected").map(result=>result.reason);
  if(failures.length)throw new AggregateError(failures,"Chrome fixture cleanup failed");
  console.log("PASS: all browser profiles and local HTTP proxy cleaned up");
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
