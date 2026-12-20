const test=require("node:test");
const assert=require("node:assert/strict");
const {createRankingApi}=require("../prototypes/ranking-v1/api-client.cjs");
const actorId="00000000-0000-0000-0000-000000000001",leagueId="00000000-0000-0000-0000-000000000010",eventId="event";
const config={version:1,candidates:["a","b","c","d"].map(id=>({id,label:id,multiplierTenths:10}))};
const prediction={version:1,candidateIds:["a","b","c","d"]};
const pickRevision="12345678-aaaa-4000-8000-123456789abc";
const revision="a".repeat(32);
function harness(){
  let scope={actorId,leagueId,eventId,generation:1};
  const calls=[];
  let handler=async()=>({data:{actorId,leagueId,eventId,prediction},error:null});
  const api=createRankingApi({getScope:()=>scope,client:{rpc:(name,args)=>{calls.push({name,args});return handler(name,args);}}});
  return {api,calls,change:patch=>{scope={...scope,...patch};},respond:fn=>{handler=fn;}};
}
test("save sends explicit expected identity and validated prediction only",async()=>{
  const h=harness();await h.api.save(prediction,config,null,pickRevision);
  assert.deepEqual(h.calls,[{name:"ranking_v1_api_checked_save",args:{p_league_id:leagueId,p_actor_id:actorId,p_event_id:eventId,p_prediction:prediction,p_expected:null,p_pick_revision:pickRevision}}]);
  assert.throws(()=>h.api.save({...prediction,score:100},config,null,pickRevision));assert.equal(h.calls.length,1);
});
test("stale response discarded even when event switches away and back",async()=>{
  const h=harness();let resolve;h.respond(()=>new Promise(r=>resolve=r));
  const pending=h.api.save(prediction,config,null,pickRevision);
  h.change({eventId:"other",generation:2});h.change({eventId,generation:3});
  resolve({data:{actorId,leagueId,eventId,prediction},error:null});
  await assert.rejects(pending,/scope changed/);
});
test("mismatched actor, club, event or saved value never reports success",async()=>{
  for(const data of [{actorId:"wrong"},{leagueId:"wrong"},{eventId:"wrong"},{prediction:{version:1,candidateIds:["b","a","c","d"]}}]){
    const h=harness();h.respond(async()=>({data:{actorId,leagueId,eventId,prediction,...data},error:null}));
    await assert.rejects(h.api.save(prediction,config,null,pickRevision));
  }
});
test("server errors propagate without retry or local fallback",async()=>{
  const h=harness();h.respond(async()=>({error:{code:"42501",message:"denied"}}));
  await assert.rejects(h.api.save(prediction,config,null,pickRevision),e=>e.code==="42501");assert.equal(h.calls.length,1);
});
test("snapshot rejects early publication and malformed final response",async()=>{
  const h=harness();const base={pickRevision,actorId,leagueId,eventId,config,status:"open",canManage:false,canSubmit:true,predictionsPublic:false,ownPrediction:prediction,publishedPredictions:[],ranking:[],result:null};
  h.respond(async()=>({data:base}));assert.deepEqual(await h.api.snapshot(),base);
  h.respond(async()=>({data:{...base,publishedPredictions:[{}]}}));await assert.rejects(h.api.snapshot(),/publication/);
  h.respond(async()=>({data:{...base,status:"finalized"}}));await assert.rejects(h.api.snapshot());
});
test("review and finalize preserve reviewed revision and exact result, not score",async()=>{
  const h=harness();h.respond(async()=>({data:{actorId,leagueId,eventId,revision}}));
  assert.equal((await h.api.review()).revision,revision);
  h.respond(async()=>({data:{actorId,leagueId,eventId,status:"finalized",scoreCount:2,recovered:false}}));
  await h.api.finalize(revision,prediction,config);
  assert.deepEqual(h.calls[1].args,{p_league_id:leagueId,p_actor_id:actorId,p_event_id:eventId,p_revision:revision,p_result:prediction});
});

test("management create retains exact caller-provided ID and rejects mismatched draft responses",async()=>{
  const h=harness(),id="a0000000-0000-4000-8000-000000000001";
  const input={name:"Cup",sportType:"baseball",deadline:"2027-01-01T12:00:00+09:00",config};
  h.change({eventId:id});
  const data={actorId,leagueId,eventId:id,...input,deadline:"2027-01-01T03:00:00.000Z",status:"draft",revision,recovered:false};
  h.respond(async()=>({data}));
  await h.api.createDraft(input);
  assert.deepEqual(h.calls[0].args,{p_actor_id:actorId,p_league_id:leagueId,p_event_id:id,p_name:"Cup",p_sport:"baseball",p_deadline:data.deadline,p_config:config});
  h.respond(async()=>({data:{...data,recovered:true}}));
  assert.equal((await h.api.createDraft(input)).recovered,true);
  h.respond(async()=>({data:{...data,name:"Wrong"}}));
  await assert.rejects(h.api.createDraft(input),/draft response mismatch/);
  assert.throws(()=>h.api.createDraft({...input,deadline:"2027-01-01T12:00:00"}));
});
test("reviewed revision is preserved for edit and open; stale response fails",async()=>{
  const h=harness(),input={name:"Cup",sportType:"baseball",deadline:"2027-01-01T03:00:00Z",config};
  const data={actorId,leagueId,eventId,...input,status:"draft",revision,recovered:false};
  h.respond(async()=>({data}));await h.api.draftReview();
  await h.api.editDraft(revision,input);assert.equal(h.calls[1].args.p_revision,revision);
  h.respond(async()=>({data:{...data,status:"open",revision:"b".repeat(32)}}));
  await assert.rejects(h.api.open(revision),/revision mismatch/);
  h.respond(async()=>({data:{...data,status:"open"}}));await h.api.open(revision);
  h.respond(async()=>({data:{...data,status:"resultWait"}}));await h.api.close();
});

test("draft review requires a displayable name, sport and unambiguous deadline",async()=>{
  const h=harness();
  const data={actorId,leagueId,eventId,name:"Cup",sportType:"floorball-7",deadline:"2027-01-01T03:00:00Z",config,status:"draft",revision,recovered:false};
  h.respond(async()=>({data}));
  assert.equal((await h.api.draftReview()).sportType,data.sportType);
  const name="大".repeat(119)+"🏆";
  h.respond(async()=>({data:{...data,name}}));
  assert.equal((await h.api.draftReview()).name,name);
  for(const patch of [{name:""},{name:"🏆".repeat(121)},{sportType:null},{deadline:"invalid"},{deadline:"2027-01-01T12:00:00"}]){
    h.respond(async()=>({data:{...data,...patch}}));
    await assert.rejects(h.api.draftReview(),/invalid/);
  }
});

test("catalog continuation binds a cursor to the current member and discards late pages",async()=>{
  const h=harness(),base={actorId,leagueId,events:[],truncated:false};
  h.respond(async()=>({data:base}));
  await h.api.list();
  assert.deepEqual(h.calls[0],{name:"ranking_v1_api_list",args:{p_actor_id:actorId,p_league_id:leagueId}});
  await h.api.list("last");
  assert.deepEqual(h.calls[1],{name:"ranking_v1_api_more",args:{p_actor_id:actorId,p_league_id:leagueId,p_after:"last"}});
  for(const after of ["","x".repeat(129),1])assert.throws(()=>h.api.list(after));
  assert.equal(h.calls.length,2);
  for(const patch of [{leagueId:"wrong"},{events:[{id:"last"}]},{truncated:true}]){
    h.respond(async()=>({data:{...base,...patch}}));
    await assert.rejects(h.api.list("last"));
  }
  let finish;h.respond(()=>new Promise(resolve=>finish=resolve));
  const pending=h.api.list("last");
  h.change({generation:2});finish({data:base});
  await assert.rejects(pending,/scope changed/);
});

test("accepting pages preserve exact server deadlines and reject wrong status or cursor",async()=>{
  const h=harness(),deadline="2027-01-01T00:00:00.123456+00:00";
  const row={id:"one",status:"open",submitted:false,prediction_deadline:deadline};
  const data={actorId,leagueId,events:[row],truncated:false};
  h.respond(async()=>({data}));
  await h.api.accepting();
  await h.api.accepting({eventId:"previous",deadline});
  assert.deepEqual(h.calls.map(c=>c.args),[null,"previous"].map(id=>({
    p_actor_id:actorId,p_league_id:leagueId,p_after_id:id,p_after_deadline:id?deadline:null,p_unsubmitted_only:false
  })));
  assert.ok(h.calls.every(c=>c.name==="ranking_v1_api_accepting"));
  for(const cursor of [{eventId:"one"},{deadline},{eventId:"one",deadline:"2027-01-01"}]){
    assert.throws(()=>h.api.accepting(cursor));
  }
  assert.equal(h.calls.length,2);
  await assert.rejects(h.api.accepting({eventId:row.id,deadline}));
  for(const patch of [{events:[{...row,status:"draft"}]},{actorId:"another"},{truncated:true}]){
    h.respond(async()=>({data:{...data,...patch}}));
    await assert.rejects(h.api.accepting());
  }
});

test("accepting requires a real personal submission flag and honors unsubmitted-only requests",async()=>{
  const h=harness(),row={id:"one",status:"open",prediction_deadline:"2027-01-01T00:00:00Z"};
  function respond(patch){
    h.respond(async()=>({data:{actorId,leagueId,events:[{...row,...patch}],truncated:false}}));
  }
  for(const patch of [{},{submitted:null},{submitted:"false"},{submitted:0}]){
    respond(patch);await assert.rejects(h.api.accepting(),/invalid accepting event/);
  }
  respond({submitted:true});
  assert.equal((await h.api.accepting()).events[0].submitted,true);
  await assert.rejects(h.api.accepting(null,true),/invalid accepting event/);
  respond({submitted:false});
  await h.api.accepting(null,true);
  assert.equal(h.calls.at(-1).args.p_unsubmitted_only,true);
});

test("write status is club and account scoped, boolean only, with no event payload",async()=>{
  const h=harness();
  for(const patch of [{paused:null},{paused:"false"},{paused:0},{actorId:"other"},{leagueId:"other"}]){
    h.respond(async()=>({data:{actorId,leagueId,paused:false,...patch}}));
    await assert.rejects(h.api.writeStatus());
  }
  h.respond(async()=>({data:{actorId,leagueId,paused:true}}));
  assert.equal((await h.api.writeStatus()).paused,true);
  assert.deepEqual(h.calls.at(-1),{name:"ranking_v1_api_write_status",args:{p_actor_id:actorId,p_league_id:leagueId}});
});

test("checked save validates the baseline and never falls back to unconditional upsert",async()=>{
  const h=harness();
  const prior={version:1,candidateIds:["b","a","d","c"]};
  assert.throws(()=>h.api.save(prediction,config,{...prior,score:1},pickRevision));
  h.respond(()=>({error:{code:"PGRST202",message:"missing candidate RPC"}}));
  await assert.rejects(h.api.save(prediction,config,prior,pickRevision),e=>e.code==="PGRST202");
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].name,"ranking_v1_api_checked_save");
  assert.deepEqual(h.calls[0].args.p_expected,prior);
});

test("missing snapshot or write revision never permits a blind save",async()=>{
  const h=harness();
  for(const revision of [null,undefined,"invalid"]){
    assert.throws(()=>h.api.save(prediction,config,null,revision),/pick revision/);
  }
  assert.equal(h.calls.length,0);
  h.respond(async()=>({data:{actorId,leagueId,eventId,config,status:"open",canSubmit:true,
    canManage:false,predictionsPublic:false,ownPrediction:null,publishedPredictions:[],ranking:[],result:null}}));
  await assert.rejects(h.api.snapshot(),/pick revision/);
  assert.equal(h.calls.length,1);
});
