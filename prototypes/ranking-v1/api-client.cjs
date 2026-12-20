// Review-only transport; not imported by app.js. Supabase-compatible rpc
// client and a caller-owned monotonic selection generation are injected.
"use strict";
const { validateConfig, validatePrediction, validateResult } = require("./contract.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REV=/^[0-9a-f]{32}$/;
function need(condition,message){if(!condition)throw new Error(message);}
class PickRevisionUnavailable extends Error {}
function createRankingApi({client,getScope,includeStatus=false}){
  need(client&&typeof client.rpc==="function"&&typeof getScope==="function","ranking API unavailable");
  const capture=()=>{
    const s=getScope();
    need(s&&UUID.test(s.actorId)&&UUID.test(s.leagueId)&&Number.isSafeInteger(s.generation),"ranking scope unavailable");
    return {actorId:s.actorId,leagueId:s.leagueId,generation:s.generation,eventId:s.eventId??null};
  };
  const assertCurrent=s=>{
    const n=capture();
    need(n.actorId===s.actorId&&n.leagueId===s.leagueId&&n.generation===s.generation&&n.eventId===s.eventId,"ranking scope changed");
  };
  async function call(name,extra={},event=false,check=()=>{}){
    const s=capture();
    if(event)need(typeof s.eventId==="string"&&s.eventId.length>0&&s.eventId.length<=128,"ranking event required");
    const args={p_league_id:s.leagueId,p_actor_id:s.actorId,...extra};
    if(event)args[name==="ranking_v1_api_read"?"p_id":"p_event_id"]=s.eventId;
    assertCurrent(s);
    const {data,error}=await client.rpc(name,args);
    assertCurrent(s);
    if(error)throw error;
    need(data&&data.actorId===s.actorId&&data.leagueId===s.leagueId&&(!event||data.eventId===s.eventId),"ranking response scope mismatch");
    check(data);
    return data;
  }
  function read(view,args,check){
    const event=view==="snapshot";
    if(!includeStatus&&!event)return call("ranking_v1_api_"+view,args,event,check);
    return call("ranking_v1_api_read",{
      p_view:view,p_id:args.p_after??args.p_after_id??null,
      p_deadline:args.p_after_deadline??null,p_unsubmitted_only:args.p_unsubmitted_only??false
    },event,check);
  }
  const validInstant=deadline=>typeof deadline==="string"&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadline)&&Number.isFinite(Date.parse(deadline));
  const validId=id=>typeof id==="string"&&id.length>0&&id.length<=128;
  function checkPage(data,after){
    need(Array.isArray(data.events)&&data.events.length<=100&&typeof data.truncated==="boolean"
      &&(!data.truncated||data.events.length===100)
      &&(after===null||!data.events.some(e=>e.id===after)),"invalid ranking catalog");
  }
  function validateDraftDetails({name,sportType,deadline}){
    need(typeof name==="string"&&name.trim()===name&&name.length>=1&&name.length<=240&&[...name].length<=120&&!/[\u0000-\u001f\u007f]/.test(name),"invalid tournament name");
    need(typeof sportType==="string"&&/^[a-z][a-z0-9_-]{0,31}$/.test(sportType),"invalid sport type");
    need(validInstant(deadline),"invalid deadline");
  }
  function draftArgs(input){
    validateDraftDetails(input);
    const {name,sportType,deadline,config}=input;
    return {p_name:name,p_sport:sportType,p_deadline:new Date(deadline).toISOString(),p_config:validateConfig(config)};
  }
  function managementCheck(data,status,args){
    need(data.status===status&&typeof data.revision==="string"&&REV.test(data.revision)&&typeof data.recovered==="boolean","invalid management response");
    const config=validateConfig(data.config);
    if(args)need(data.name===args.p_name&&data.sportType===args.p_sport&&Date.parse(data.deadline)===Date.parse(args.p_deadline)
      &&JSON.stringify(config)===JSON.stringify(args.p_config),"draft response mismatch");
  }
  return Object.freeze({
    writeStatus:()=>call("ranking_v1_api_write_status",{},false,data=>{
      need(typeof data.paused==="boolean","invalid ranking write status");
    }),
    createDraft:input=>{
      const s=capture();
      need(typeof s.eventId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s.eventId),"invalid creation ID");
      const args=draftArgs(input);
      return call("ranking_v1_api_create_draft",args,true,data=>managementCheck(data,"draft",args));
    },
    draftReview:()=>call("ranking_v1_api_draft_review",{},true,data=>{
      managementCheck(data,"draft");
      // Opening uses this independently fetched review, not the earlier catalog row.
      validateDraftDetails(data);
    }),
    editDraft:(revision,input)=>{
      need(typeof revision==="string"&&REV.test(revision),"invalid ranking revision");
      const args=draftArgs(input);
      return call("ranking_v1_api_edit_draft",{...args,p_revision:revision},true,data=>managementCheck(data,"draft",args));
    },
    open:revision=>{
      need(typeof revision==="string"&&REV.test(revision),"invalid ranking revision");
      return call("ranking_v1_api_open",{p_revision:revision},true,data=>{
        managementCheck(data,"open");
        need(data.revision===revision,"opened revision mismatch");
      });
    },
    close:()=>call("ranking_v1_api_close",{},true,data=>managementCheck(data,"resultWait")),
    list:(after=null)=>{
      const first=after===null;
      need(first||validId(after),"invalid catalog cursor");
      return read(first?"list":"more",first?{}:{p_after:after},data=>checkPage(data,after));
    },
    accepting:(cursor=null,unsubmittedOnly=false)=>{
      need(typeof unsubmittedOnly==="boolean","invalid accepting filter");
      need(cursor===null||validId(cursor.eventId)&&validInstant(cursor.deadline),"invalid accepting cursor");
      // Preserve PostgreSQL microseconds. Date.toISOString() would round the boundary.
      const args={p_after_id:cursor?.eventId??null,p_after_deadline:cursor?.deadline??null,p_unsubmitted_only:unsubmittedOnly};
      return read("accepting",args,data=>{
        checkPage(data,args.p_after_id);
        need(data.events.every(e=>e.status==="open"&&validInstant(e.prediction_deadline)
          &&typeof e.submitted==="boolean"&&(!unsubmittedOnly||!e.submitted)),"invalid accepting event");
      });
    },
    snapshot:()=>read("snapshot",{},data=>{
      const config=validateConfig(data.config);
      need(["draft","open","resultWait","finalized"].includes(data.status)&&typeof data.predictionsPublic==="boolean"
        &&typeof data.canSubmit==="boolean"&&typeof data.canManage==="boolean"&&Array.isArray(data.ranking)&&Array.isArray(data.publishedPredictions),"invalid ranking snapshot");
      if(typeof data.pickRevision!=="string"||!UUID.test(data.pickRevision))throw new PickRevisionUnavailable("invalid pick revision");
      if(data.ownPrediction!==null)validatePrediction(data.ownPrediction,config);
      if(!data.predictionsPublic)need(data.publishedPredictions.length===0,"unexpected prediction publication");
      if(data.status==="finalized"){
        validateResult(data.result,config);
        need(data.predictionsPublic&&data.ranking.length===data.publishedPredictions.length,"incomplete final ranking");
      }else need(data.result===null&&data.ranking.length===0,"unexpected ranking result");
    }),
    save:(prediction,config,expected,pickRevision)=>{
      need(typeof pickRevision==="string"&&UUID.test(pickRevision),"invalid pick revision");
      const p=validatePrediction(prediction,config);
      const previous=expected===null?null:validatePrediction(expected,config);
      return call("ranking_v1_api_checked_save",{p_prediction:p,p_expected:previous,p_pick_revision:pickRevision},true,data=>{
        const returned=validatePrediction(data.prediction,config);
        need(returned.candidateIds.every((id,i)=>id===p.candidateIds[i]),"ranking save not confirmed");
      });
    },
    review:()=>call("ranking_v1_api_review",{},true,data=>need(typeof data.revision==="string"&&REV.test(data.revision),"invalid ranking revision")),
    finalize:(revision,result,config)=>{
      need(typeof revision==="string"&&REV.test(revision),"invalid ranking revision");
      const p=validateResult(result,config);
      return call("ranking_v1_api_finalize",{p_revision:revision,p_result:p},true,data=>{
        need(data.status==="finalized"&&Number.isSafeInteger(data.scoreCount)&&data.scoreCount>0&&typeof data.recovered==="boolean","ranking finalization not confirmed");
      });
    }
  });
}
module.exports={createRankingApi,PickRevisionUnavailable};
