const test=require("node:test");
const assert=require("node:assert/strict");
const {createRankingController}=require("../prototypes/ranking-v1/controller.cjs");
const {snapshotView,catalogView}=require("../prototypes/ranking-v1/view-model.cjs");
const actorId="00000000-0000-0000-0000-000000000001",leagueId="00000000-0000-0000-0000-000000000010",eventId="event";
const playerId="00000000-0000-0000-0000-000000000011";
const config={version:1,candidates:["a","b","c","d"].map(id=>({id,label:id,multiplierTenths:10}))};
const pick={version:1,candidateIds:["a","b","c","d"]},other={version:1,candidateIds:["b","a","c","d"]};
const base={pickRevision:playerId,actorId,leagueId,eventId,name:"Cup",sportType:"baseball",deadline:"2027-01-01T00:00:00Z",config,status:"open",canManage:false,canSubmit:true,predictionsPublic:false,ownPrediction:null,publishedPredictions:[],result:null,ranking:[]};
const rev="a".repeat(32);
const closed={...base,status:"resultWait",canManage:true,canSubmit:false,predictionsPublic:true};
const final={...closed,status:"finalized",result:pick,publishedPredictions:[{playerId,name:"<b>player</b>",prediction:pick}],ranking:[{playerId,name:"<b>player</b>",rank:1,score:25,breakdown:{version:1,scoreTenths:250,breakdown:[10,7,5,3].map((basePoints,i)=>({candidateId:pick.candidateIds[i],predictedRank:i+1,actualRank:i+1,basePoints,multiplierTenths:10,scoreTenths:basePoints*10}))}}]};
function harness(initial=base){
  let status=()=>({data:{actorId,leagueId,paused:false}});
  const calls=[];let snapshot=initial,handler=null;
  const controller=createRankingController({client:{rpc:async(name,args)=>{
    if(name==="ranking_v1_api_write_status")return status();
    calls.push({name,args});
    const response=handler?await handler(name,args):{data:snapshot,error:null};
    if(name!=="ranking_v1_api_read"||response.error)return response;
    const hold=await status();
    if(hold.error?.code==="42501")return hold;
    return {data:{...response.data,paused:hold.data?.paused}};
  }}});
  controller.select({actorId,leagueId,eventId});
  return {controller,calls,status:f=>{status=f;},set:next=>{snapshot=next;},respond:f=>{handler=f;}};
}
test("view exposes only authorized actions; renders final server score as plain data",()=>{
  const open=snapshotView(base);
  assert.equal(open.actions.save,true);assert.equal(open.actions.edit,false);assert.equal(open.actions.close,false);
  assert.deepEqual(open.publishedPredictions,[]);assert.deepEqual(open.ranking,[]);
  const waiting=snapshotView({...base,canManage:true,canSubmit:false,predictionsPublic:true});
  assert.equal(waiting.actions.close,true);assert.equal(waiting.actions.save,false);
  const done=snapshotView(final);
  assert.equal(done.ranking[0].name,"<b>player</b>");assert.equal(done.ranking[0].score,25);
  assert.equal(done.ranking[0].detail[0].score,10);assert.equal(done.actions.reviewResult,false);
  assert.throws(()=>snapshotView({...base,publishedPredictions:final.publishedPredictions}));
  assert.throws(()=>snapshotView({...final,ranking:[{...final.ranking[0],rank:2}]}));
  assert.throws(()=>snapshotView({...final,ranking:[{...final.ranking[0],score:999}]}));
});
test("catalog preserves server truncation and rejects duplicate IDs",()=>{
  const row={id:eventId,name:"Cup",sport_type:"baseball",status:"open",prediction_deadline:base.deadline};
  assert.equal(catalogView({events:[row],truncated:true}).truncated,true);
  assert.throws(()=>catalogView({events:[row,row],truncated:false}));
});
test("only a server-filtered catalog can advertise an open event as accepting",()=>{
  const row={id:eventId,name:"Cup",sport_type:"baseball",status:"open",submitted:false};
  const label=(event,accepting=false,mode="ready")=>
    catalogView({events:[event],truncated:false},accepting,mode).items[0].statusLabel;
  for(const prediction_deadline of ["2001-01-01T00:00:00Z","2099-12-31T23:59:59Z"]){
    const event={...row,prediction_deadline};
    assert.equal(label(event),"受付状況は詳細へ");
    assert.equal(label(event,true),"予想受付中");
    for(const mode of ["paused","unknown"])for(const filtered of [false,true]){
      assert.equal(label(event,filtered,mode),"閲覧のみ");
    }
    assert.equal(label({...event,status:"resultWait"}),"結果待ち");
    assert.equal(label({...event,status:"finalized"}),"結果確定");
  }
});
test("save is server-confirmed then reloaded, no automatic retry",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(async(name,args)=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:args.p_prediction}}:{data:{...base,ownPrediction:pick}});
  const view=await h.controller.save(pick);
  assert.deepEqual(view.ownPrediction,pick);
  assert.equal(h.controller.getState().notice,"server_acknowledged_and_reloaded");
  assert.deepEqual(h.calls.map(c=>c.name),["ranking_v1_api_read","ranking_v1_api_checked_save","ranking_v1_api_read"]);
});
test("acknowledged save plus failed reload is not reported as unsaved or success view",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(async(name,args)=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:args.p_prediction}}:{error:{message:"network"}});
  await assert.rejects(h.controller.save(pick));
  const state=h.controller.getState();
  assert.equal(state.view,null);assert.equal(state.notice,null);assert.equal(state.error,"confirmed_reload_failed");
  await assert.rejects(h.controller.save(pick),/unavailable/);
});
test("ambiguous save failure clears cached permissions and requires a reload",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(async()=>({error:{message:"timeout"}}));
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"unconfirmed_reload_required");
  assert.equal(h.calls.length,2);
});
test("scope change and return discards response, including old busy/failure state",async()=>{
  const h=harness();let release;h.respond(()=>new Promise(r=>release=r));
  const pending=h.controller.refresh();
  await assert.rejects(h.controller.refresh(),/in progress/);
  h.controller.select({actorId,leagueId,eventId:"other"});
  h.controller.select({actorId,leagueId,eventId});
  h.respond(async()=>({data:{...base,ownPrediction:other}}));
  await h.controller.refresh();
  release({data:base});
  await assert.rejects(pending,/scope changed/);
  assert.deepEqual(h.controller.getState().view.ownPrediction,other);
  assert.equal(h.controller.getState().error,null);
  h.controller.select(null);assert.equal(h.controller.getState().view,null);
});
test("result review binds exact result and revision; a stale conflict requires fresh review",async()=>{
  const h=harness({...closed,publishedPredictions:final.publishedPredictions});await h.controller.refresh();
  await assert.rejects(h.controller.finalize(),/explicit review/);
  h.respond(async(name,args)=>name.endsWith("_review")?{data:{actorId,leagueId,eventId,revision:rev}}:{error:{code:"PT409",message:"stale"}});
  const editable={version:1,candidateIds:[...pick.candidateIds]};
  const reviewed=await h.controller.reviewResult(editable);
  editable.candidateIds.reverse();reviewed.result.candidateIds.reverse();
  await assert.rejects(h.controller.finalize(),e=>e.code==="PT409");
  assert.deepEqual(h.calls.at(-1).args.p_result,pick);
  assert.equal(h.calls.at(-1).args.p_revision,rev);
  assert.equal(h.controller.getState().review,null);
  assert.equal(h.controller.getState().error,"conflict_reload_required");
});
test("draft opening requires explicit review; refresh invalidates review",async()=>{
  const draft={...base,status:"draft",canManage:true,canSubmit:false};
  const h=harness(draft);await h.controller.refresh();
  await assert.rejects(h.controller.open(),/explicit review/);
  h.respond(async()=>({data:{...draft,revision:rev,recovered:false}}));await h.controller.reviewDraft();
  h.respond(async()=>({data:draft}));await h.controller.refresh();
  await assert.rejects(h.controller.open(),/explicit review/);
  h.respond(async(name)=>name.endsWith("_draft_review")?{data:{...draft,revision:rev,recovered:false}}:name.endsWith("_open")?{data:{...draft,status:"open",revision:rev,recovered:false}}:{data:{...base,canManage:true}});
  await h.controller.reviewDraft();assert.equal((await h.controller.open()).status,"open");
});

test("zero submissions hide result review and prevent futile RPC",async()=>{
 const h=harness(closed);const v=await h.controller.refresh();
 assert.equal(v.actions.reviewResult,false);
 await assert.rejects(h.controller.reviewResult(pick),/unavailable/);
 await assert.rejects(h.controller.finalize(),/unavailable/);
 assert.deepEqual(h.calls.map(c=>c.name),["ranking_v1_api_read"]);
});
test("capacity failure is specific, clears stale view and preserves mutation uncertainty",async()=>{
 const h=harness();await h.controller.refresh();
 const cap={code:"54000",message:"ranking snapshot capacity exceeded"};
 h.respond(async()=>({error:cap}));
 await assert.rejects(h.controller.refresh(),e=>e===cap);
 assert.equal(h.controller.getState().error,"snapshot_capacity_exceeded");
 assert.equal(h.controller.getState().view,null);
 h.respond(async()=>({data:base}));await h.controller.refresh();
 h.respond(async(name,args)=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:args.p_prediction}}:{error:cap});
 await assert.rejects(h.controller.save(pick),e=>e===cap);
 assert.equal(h.controller.getState().error,"confirmed_reload_failed");
});

test("a full event reports a rejected new submission without retrying",async()=>{
 const h=harness();await h.controller.refresh();
 h.respond(async()=>({error:{code:"PT409",message:"ranking prediction capacity reached"}}));
 await assert.rejects(h.controller.save(pick));
 assert.equal(h.controller.getState().error,"prediction_capacity_reached");
 assert.deepEqual(h.calls.map(c=>c.name),["ranking_v1_api_read","ranking_v1_api_checked_save"]);
});

test("only a matching rejected write reports a pause, with no automatic retry",async()=>{
 const paused={code:"55000",message:"ranking writes paused"};
 for(const [error,expected] of [[paused,"writes_paused"],[{...paused,message:"ranking save not confirmed"},"unconfirmed_reload_required"],
  [{...paused,code:"500"},"unconfirmed_reload_required"]]){
  const h=harness();await h.controller.refresh();
  h.respond(async()=>({error}));
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,expected);
  assert.equal(h.controller.getState().view,null);
  assert.deepEqual(h.calls.map(c=>c.name),["ranking_v1_api_read","ranking_v1_api_checked_save"]);
 }
 const h=harness();await h.controller.refresh();
 h.respond(async name=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:pick}}:{error:paused});
 await assert.rejects(h.controller.save(pick));
 assert.equal(h.controller.getState().error,"confirmed_reload_failed");
 await assert.rejects(h.controller.refresh());
 assert.equal(h.controller.getState().error,"load_failed");
});

test("a pause or unknown status keeps reads but removes all write actions",async()=>{
 for(const response of [{data:{actorId,leagueId,paused:true}},{error:{message:"network"}},{data:{actorId,leagueId,paused:"false"}}]){
  const h=harness({...base,ownPrediction:pick});
  h.status(()=>response);
  const view=await h.controller.refresh();
  assert.deepEqual(view.ownPrediction,pick);
  assert.ok(Object.values(view.actions).every(value=>!value));
  await assert.rejects(h.controller.save(other),/unavailable/);
  h.set({...base,canManage:true,canSubmit:false,status:"draft"});
  assert.equal((await h.controller.refresh()).actions.open,false);
  h.set({...closed,publishedPredictions:final.publishedPredictions});
  assert.equal((await h.controller.refresh()).actions.reviewResult,false);
  h.set(final);
  assert.equal((await h.controller.refresh()).ranking[0].score,25);
  assert.ok(h.calls.every(c=>c.name.endsWith("_read")));
 }
});

test("a fresh pause between display and submission prevents dispatch, refresh never resends",async()=>{
 const h=harness();await h.controller.refresh();
 h.set({...base,ownPrediction:other});
 h.status(()=>({data:{actorId,leagueId,paused:true}}));
 await assert.rejects(h.controller.save(pick));
 assert.deepEqual(h.controller.getState().view.ownPrediction,other);
 assert.equal(h.controller.getState().view.actions.save,false);
 assert.equal(h.controller.getState().error,"writes_paused");
 h.status(()=>({data:{actorId,leagueId,paused:false}}));
 assert.ok((await h.controller.refresh()).actions.save);
 assert.deepEqual(h.calls.map(c=>c.name),Array(3).fill("ranking_v1_api_read"));
});

test("a delayed pre-write check cannot submit under a changed scope",async()=>{
 const h=harness();await h.controller.refresh();
 let release;
 h.status(()=>new Promise(resolve=>release=resolve));
 const pending=h.controller.save(pick);
 h.controller.select({actorId,leagueId,eventId:"different"});
 release({data:{actorId,leagueId,paused:false}});
 await assert.rejects(pending);
 assert.equal(h.controller.getState().error,null);
 assert.equal(h.calls.length,1);
});

test("a denied combined read clears the whole view",async()=>{
 const h=harness();await h.controller.refresh();
 h.status(()=>({error:{code:"42501"}}));
 await assert.rejects(h.controller.refresh(),e=>e.code==="42501");
 assert.equal(h.controller.getState().view,null);
 assert.equal(h.controller.getState().error,"denied_reload_required");
});

test("an unavailable status never dispatches a pending creation or a save",async()=>{
 const h=harness();await h.controller.refresh();
 h.status(()=>({error:{message:"network"}}));
 await assert.rejects(h.controller.save(pick),/write_status_unknown/);
 await assert.rejects(h.controller.createDraft({}),/write_status_unknown/);
 assert.equal(h.controller.getState().error,"write_status_unknown");
 assert.deepEqual(h.calls.map(c=>c.name),["ranking_v1_api_read"]);
});

test("catalog, detail and save use five requests including a fresh pre-save check",async()=>{
  const wire=[];
  const controller=createRankingController({client:{async rpc(name,args){
    wire.push([name,args.p_view]);
    if(name==="ranking_v1_api_read"){
      if(args.p_view==="list")return {data:{actorId,leagueId,events:[],truncated:false,paused:false}};
      assert.equal(args.p_id,eventId);
      return {data:{...base,paused:false,ownPrediction:wire.length===5?pick:null}};
    }
    if(name==="ranking_v1_api_write_status")return {data:{actorId,leagueId,paused:false}};
    assert.equal(name,"ranking_v1_api_checked_save");
    return {data:{actorId,leagueId,eventId,prediction:args.p_prediction}};
  }}});
  controller.select({actorId,leagueId});
  await controller.list();
  controller.select({actorId,leagueId,eventId});
  await controller.refresh();
  assert.deepEqual((await controller.save(pick)).ownPrediction,pick);
  assert.deepEqual(wire.map(([name,view])=>view||name),["list","snapshot","ranking_v1_api_write_status","ranking_v1_api_checked_save","snapshot"]);
});

test("failed draft lookup checks membership separately and never reuses prior write permission",async()=>{
  const h=harness();
  await h.controller.refresh();
  h.respond(async()=>({error:{code:"42501"}}));
  await assert.rejects(h.controller.verifyCreation());
  assert.equal(h.controller.getState().writeStatus,"ready");
  h.status(()=>({error:{code:"42501"}}));
  await assert.rejects(h.controller.verifyCreation());
  assert.equal(h.controller.getState().writeStatus,"unknown");
  assert.equal(h.controller.getState().view,null);
  assert.ok(h.calls.every(c=>c.name==="ranking_v1_api_read"));
});

test("a denied recovery check overrides a malformed draft that claimed writes were ready",async()=>{
  const controller=createRankingController({client:{async rpc(name){
    if(name==="ranking_v1_api_read")return {data:{...base,name:"",status:"draft",paused:false}};
    assert.equal(name,"ranking_v1_api_write_status");
    return {error:{code:"42501"}};
  }}});
  controller.select({actorId,leagueId,eventId});
  await assert.rejects(controller.verifyCreation(),error=>error.code==="42501");
  assert.equal(controller.getState().writeStatus,"unknown");
  assert.equal(controller.getState().view,null);
});

test("membership loss during a pause refresh overrides the pause notice",async()=>{
  const h=harness();
  await h.controller.refresh();
  h.status(()=>({data:{actorId,leagueId,paused:true}}));
  h.respond(async()=>({error:{code:"42501"}}));
  await assert.rejects(h.controller.save(pick),e=>e.code==="42501");
  assert.equal(h.controller.getState().view,null);
  assert.equal(h.controller.getState().error,"denied_reload_required");
  assert.equal(h.controller.getState().writeStatus,"unknown");
  assert.ok(h.calls.every(c=>c.name==="ranking_v1_api_read"));
});

test("access loss after save acknowledgement never implies a failed write",async()=>{
  const h=harness();
  await h.controller.refresh();
  h.respond(async(name,args)=>name.endsWith("_save")
    ?{data:{actorId,leagueId,eventId,prediction:args.p_prediction}}:{error:{code:"42501"}});
  await assert.rejects(h.controller.save(pick));
  const state=h.controller.getState();
  assert.equal(state.accessDenied,true);
  assert.equal(state.error,"confirmed_reload_failed");
  assert.equal(state.view,null);
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
});

test("late save clears private data and distinguishes the exact deadline denial from lost access",async()=>{
  const h=harness({...base,ownPrediction:pick});
  await h.controller.refresh();
  const rejection={code:"42501",message:"ranking prediction closed or unauthorized"};
  h.respond(async()=>({error:rejection}));
  await assert.rejects(h.controller.save(other),e=>e===rejection);
  const state=h.controller.getState();
  assert.equal(state.error,"prediction_closed_or_denied");
  assert.equal(state.accessDenied,true);
  assert.equal(state.writeStatus,"unknown");
  assert.equal(state.view,null);
  assert.equal(state.review,null);
  h.respond(async()=>({data:{...closed,ownPrediction:pick,publishedPredictions:final.publishedPredictions}}));
  const view=await h.controller.refresh();
  assert.deepEqual(view.ownPrediction,pick);
  assert.equal(view.actions.save,false);
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
  h.respond(async()=>({error:rejection}));
  await assert.rejects(h.controller.refresh());
  assert.equal(h.controller.getState().error,"denied_reload_required");
});

test("a close lock conflict requires a fresh view, never an implicit second close",async()=>{
  const h=harness({...closed,status:"open"});
  await h.controller.refresh();
  h.respond(async()=>({error:{code:"55P03",message:"internal-detail"}}));
  await assert.rejects(h.controller.close(),e=>e.code==="55P03");
  assert.equal(h.controller.getState().error,"write_lock_conflict");
  assert.equal(h.controller.getState().view,null);
  h.respond(async()=>({data:closed}));
  await h.controller.refresh();
  assert.equal(h.calls.filter(c=>c.name.endsWith("_close")).length,1);
});

test("only the attempted save can report a lock conflict or a deadline denial",async()=>{
  const h=harness();
  await h.controller.refresh();
  h.status(()=>({error:{code:"42501",message:"ranking prediction closed or unauthorized"}}));
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"denied_reload_required");
  assert.ok(!h.calls.some(c=>c.name.endsWith("_save")));

  h.status(()=>({data:{actorId,leagueId,paused:false}}));
  await h.controller.refresh();
  h.respond(async()=>({error:{code:"55P03"}}));
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"write_lock_conflict");
  h.respond(async()=>({data:base}));
  await h.controller.refresh();
  h.respond(async(name,args)=>name.endsWith("_save")
    ?{data:{actorId,leagueId,eventId,prediction:args.p_prediction}}:{error:{code:"55P03"}});
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"confirmed_reload_failed");
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,2);
});

test("an acknowledged save must not imply the reloaded order is still ours",async()=>{
  for(const ownPrediction of [other,null]){
    const h=harness();await h.controller.refresh();
    h.respond(name=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:pick}}:{data:{...base,ownPrediction}});
    const view=await h.controller.save(pick);
    assert.deepEqual(view.ownPrediction,ownPrediction);
    assert.equal(h.controller.getState().notice,ownPrediction?"prediction_different":"prediction_missing");
  }
});

test("lost response or failed read compares on recovery without replaying a save",async()=>{
  for(const acknowledged of [false,true])for(const ownPrediction of [pick,other,null]){
    const h=harness();await h.controller.refresh();
    const offline={error:{message:"offline"}};
    h.respond(name=>acknowledged&&name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:pick}}:offline);
    const input=structuredClone(pick);
    const saving=h.controller.save(input);input.candidateIds.reverse();
    await assert.rejects(saving);
    await assert.rejects(h.controller.refresh());
    assert.equal(JSON.stringify(h.controller.getState()).includes("candidateIds"),false);
    h.respond(()=>({data:{...base,ownPrediction}}));
    await h.controller.refresh();
    assert.equal(h.controller.getState().notice,ownPrediction===pick?"prediction_matches":ownPrediction?"prediction_different":"prediction_missing");
    await h.controller.refresh();
    assert.equal(h.controller.getState().notice,ownPrediction?null:"prediction_missing");
    if(!ownPrediction){
      h.respond(()=>({data:{...base,ownPrediction:pick}}));
      await h.controller.refresh();
      assert.equal(h.controller.getState().notice,"prediction_matches");
    }
    assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
  }
});

test("selection changes, membership loss and rejected writes discard comparison data",async()=>{
  const offline=()=>({error:{message:"offline"}});
  const denied=()=>({error:{code:"42501"}});
  const select=h=>h.controller.select({actorId,leagueId,eventId});
  const cases=[
    ["reselect",offline,select],
    ["logout",offline,h=>{h.controller.select(null);select(h);}],
    ["denied",offline,async h=>{h.respond(denied);await assert.rejects(h.controller.refresh());}],
    ["ackThenDenied",name=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:pick}}:denied()],
    ["rejected",()=>({error:{code:"55P03"}})],
    ["invalid",()=>({error:{code:"22023",message:"ranking historical player required"}})],
    ["paused",()=>({error:{code:"55000",message:"ranking writes paused"}})]
  ];
  for(const [mode,response,after] of cases){
    const h=harness();await h.controller.refresh();
    h.respond(response);
    await assert.rejects(h.controller.save(pick));
    await after?.(h);
    h.respond(()=>({data:{...base,ownPrediction:pick}}));
    await h.controller.refresh();
    assert.equal(h.controller.getState().notice,null,mode);
  }
});

test("a paused preflight that finds the prior submission clears the comparison",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(()=>({error:{message:"offline"}}));
  await assert.rejects(h.controller.save(pick));
  h.respond(()=>({data:base}));await h.controller.refresh();
  h.status(()=>({data:{actorId,leagueId,paused:true}}));
  h.respond(()=>({data:{...base,ownPrediction:pick}}));
  await assert.rejects(h.controller.save(other));
  assert.equal(h.controller.getState().error,"writes_paused");
  await h.controller.refresh();
  assert.equal(h.controller.getState().notice,null);
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
});

test("a manager closing the event still sees a different submitted order",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(()=>({error:{message:"offline"}}));
  await assert.rejects(h.controller.save(pick));
  h.respond(()=>({data:{...closed,status:"open"}}));
  await h.controller.refresh();
  h.respond(()=>({data:{...closed,revision:rev,recovered:false,ownPrediction:other}}));
  await h.controller.close();
  assert.equal(h.controller.getState().notice,"prediction_different");
});

test("an empty provisional read remains unresolved until a submission appears or the event closes",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(()=>({error:{message:"offline"}}));
  await assert.rejects(h.controller.save(pick));
  h.respond(()=>({data:{...base,canSubmit:false,predictionsPublic:true}}));
  await h.controller.refresh();
  assert.equal(h.controller.getState().notice,"prediction_missing");
  h.respond(()=>({data:closed}));
  await h.controller.refresh();
  assert.equal(h.controller.getState().notice,"prediction_absent_after_close");
  await h.controller.refresh();
  assert.equal(h.controller.getState().notice,null);
});

test("two edited forms cannot silently replace the first saved order",async()=>{
  const initial={...base,ownPrediction:pick};
  const a=harness(initial),b=harness(initial);
  await Promise.all([a.controller.refresh(),b.controller.refresh()]);
  let current=pick;
  const submit=(name,args)=>{
    if(name.endsWith("_save")){
      if(name==="ranking_v1_api_checked_save"&&JSON.stringify(args.p_expected?.candidateIds)!==JSON.stringify(current?.candidateIds)){
        return {error:{code:"PT409",message:"ranking prediction changed"}};
      }
      current=args.p_prediction;
      return {data:{actorId,leagueId,eventId,prediction:current}};
    }
    return {data:{...base,ownPrediction:current}};
  };
  a.respond(submit);b.respond(submit);
  const third={version:1,candidateIds:["d","a","b","c"]};
  await a.controller.save(other);
  await assert.rejects(b.controller.save(third),e=>e.code==="PT409");
  assert.equal(b.controller.getState().error,"prediction_changed");
  assert.equal(b.controller.getState().view,null);
  assert.deepEqual((await b.controller.refresh()).ownPrediction,other);
  assert.equal(b.calls.filter(c=>c.name.endsWith("_save")).length,1);
  assert.deepEqual((await b.controller.save(third)).ownPrediction,third);
  assert.deepEqual(b.calls.filter(c=>c.name.endsWith("_save")).map(c=>c.args.p_expected),[pick,other]);
});

test("save binds the revision seen with the pick even when the order returned to its old value",async()=>{
  const h=harness({...base,ownPrediction:pick,pickRevision:playerId});
  await h.controller.refresh();
  h.respond(()=>({error:{code:"PT409",message:"ranking prediction changed"}}));
  await assert.rejects(h.controller.save(other));
  assert.equal(h.calls.at(-1).args.p_pick_revision,playerId);
  assert.equal(h.controller.getState().view,null);
});

test("missing or malformed pick version requires reopening without exposing a stale form",async()=>{
  for(const pickRevision of [undefined,null,"old"]){
    const h=harness();await h.controller.refresh();
    h.respond(()=>({data:{...base,pickRevision}}));
    await assert.rejects(h.controller.refresh());
    assert.equal(h.controller.getState().error,"prediction_version_unavailable");
    assert.equal(h.controller.getState().view,null);
    await assert.rejects(h.controller.save(pick));
    h.respond(()=>({data:base}));
    await h.controller.refresh();
    assert.equal(h.controller.getState().error,null);
    assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,0);
  }
});

test("an acknowledged save retains its receipt when reload lacks the version",async()=>{
  const h=harness();await h.controller.refresh();
  h.respond(name=>name.endsWith("_save")?{data:{actorId,leagueId,eventId,prediction:pick}}
    :{data:{...base,ownPrediction:pick,pickRevision:null}});
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"confirmed_reload_failed");
  assert.equal(h.controller.getState().view,null);
  h.respond(()=>({data:{...base,ownPrediction:pick}}));
  await h.controller.refresh();
  assert.equal(h.controller.getState().notice,"prediction_matches");
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
});

test("a paused preflight keeps the stop notice if the read-only snapshot lacks a version",async()=>{
  const h=harness();await h.controller.refresh();
  h.status(()=>({data:{actorId,leagueId,paused:true}}));
  h.set({...base,pickRevision:null});
  await assert.rejects(h.controller.save(pick));
  assert.equal(h.controller.getState().error,"writes_paused");
  assert.equal(h.controller.getState().view,null);
  await assert.rejects(h.controller.refresh());
  assert.equal(h.controller.getState().error,"prediction_version_unavailable");
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,0);
});

test("missing save RPC is distinct from an unconfirmed write and a missing post-save read",async()=>{
  for(const [phase,expected,notice] of [
    ["status","write_status_unknown",null],
    ["save","save_unavailable",null],
    ["reload","confirmed_reload_failed","prediction_matches"],
    ["transport","unconfirmed_reload_required","prediction_matches"],
  ]){
    const h=harness();await h.controller.refresh();
    const missing=()=>({error:{code:"PGRST202",message:"internal endpoint detail"}});
    if(phase==="status")h.status(missing);
    h.respond((name,args)=>{
      if(phase==="transport")return {error:{status:404,message:"network gateway"}};
      if(phase==="reload"&&name.endsWith("_save"))return {data:{actorId,leagueId,eventId,prediction:args.p_prediction}};
      return missing();
    });
    await assert.rejects(h.controller.save(pick));
    assert.equal(h.controller.getState().error,expected,phase);
    assert.equal(h.controller.getState().view,null);
    await assert.rejects(h.controller.save(pick),/unavailable/);
    h.status(()=>({data:{actorId,leagueId,paused:false}}));
    h.respond(()=>({data:{...base,ownPrediction:pick}}));
    await h.controller.refresh();
    assert.equal(h.controller.getState().notice,notice,phase);
    assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,phase==="status"?0:1);
  }
});

test("scope lost during a save hides the old order and only a fresh authorized read can enable editing",async()=>{
  const h=harness({...base,ownPrediction:pick});
  const denied=()=>({error:{code:"42501",message:"ranking scope denied"}});
  await h.controller.refresh();
  h.respond(denied);
  await assert.rejects(h.controller.save(other));
  const state=h.controller.getState();
  assert.equal(state.error,"save_scope_denied");
  assert.equal(state.accessDenied,true);
  assert.equal(state.view,null);
  assert.equal(state.catalog,null);
  assert.equal(state.review,null);
  await assert.rejects(h.controller.refresh());
  assert.equal(h.controller.getState().error,"denied_reload_required");
  await assert.rejects(h.controller.save(other),/unavailable/);
  h.respond(()=>({data:{...base,ownPrediction:pick,pickRevision:actorId}}));
  const restored=await h.controller.refresh();
  assert.deepEqual(restored.ownPrediction,pick);
  assert.equal(restored.pickRevision,actorId);
  assert.equal(h.controller.getState().accessDenied,false);
  assert.equal(h.controller.getState().notice,null);
  assert.equal(h.calls.filter(c=>c.name.endsWith("_save")).length,1);
});
