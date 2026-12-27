// Review-only controller for the future online ranking page.
// One operation per scope, no local fallback, no implicit confirmation or retries.
"use strict";
const {createRankingApi,PickRevisionUnavailable}=require("./api-client.cjs");
const {validatePrediction,validateResult}=require("./contract.cjs");
const {catalogView,snapshotView}=require("./view-model.cjs");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const copy=v=>JSON.parse(JSON.stringify(v));
function need(ok,message){if(!ok)throw new Error(message);}
function createRankingController({client}){
  let scope=null,generation=0;
  // Private to this selection. Never expose, persist or replay the submitted order.
  let pendingOrder=null;
  const initialState=()=>({writeStatus:"unknown",accessDenied:false,catalog:null,view:null,review:null,busy:null,error:null,notice:null});
  let state=initialState();
  const api=createRankingApi({client,getScope:()=>scope,includeStatus:true});
  const reset=()=>{state=initialState();pendingOrder=null;};
  function select(next){
    if(next===null){scope=null;generation++;reset();return;}
    need(next&&typeof next.actorId==="string"&&uuid.test(next.actorId)&&typeof next.leagueId==="string"&&uuid.test(next.leagueId),"invalid selection");
    const eventId=next.eventId??null;
    need(eventId===null||typeof eventId==="string"&&eventId.length>0&&eventId.length<=128,"invalid event selection");
    // Switching screens or failing offline is not proof of restored membership.
    const denied=state.accessDenied&&scope?.actorId===next.actorId&&scope.leagueId===next.leagueId;
    scope={actorId:next.actorId,leagueId:next.leagueId,eventId,generation:++generation};reset();
    state.accessDenied=denied;
  }
  function current(s){need(scope===s,"ranking selection changed");}
  function errorKind(error,mutation,acknowledged,attempt){
    if(acknowledged)return "confirmed_reload_failed";
    if(error instanceof PickRevisionUnavailable)return "prediction_version_unavailable";
    if(attempt==="save"&&error?.code==="42501"&&error.message==="ranking scope denied")return "save_scope_denied";
    // A generic 404 or a lost response cannot establish whether the order was saved.
    if(attempt==="save"&&error?.code==="PGRST202")return "save_unavailable";
    if(attempt==="save"&&error?.code==="PT409"&&error.message==="ranking prediction changed")return "prediction_changed";
    if(attempt==="save"&&error?.code==="22023")return "prediction_rejected";
    if(attempt==="save"&&error?.code==="42501"&&error.message==="ranking prediction closed or unauthorized")return "prediction_closed_or_denied";
    if((attempt==="close"||attempt==="save")&&error?.code==="55P03")return "write_lock_conflict";
    if(mutation&&error?.code==="55000"&&error.message==="ranking writes paused")return "writes_paused";
    if(error?.code==="PT409"&&error.message==="ranking prediction capacity reached")return "prediction_capacity_reached";
    if(error?.code==="PT409")return "conflict_reload_required";
    if(error?.code==="42501")return "denied_reload_required";
    if(mutation)return "unconfirmed_reload_required";
    if(error?.code==="54000"&&error?.message==="ranking snapshot capacity exceeded")return "snapshot_capacity_exceeded";
    return "load_failed";
  }
  async function writeStatus(){
    try{return (await api.writeStatus()).paused?"paused":"ready";}
    catch(error){
      if(error?.code==="42501")throw error;
      return "unknown";
    }
  }
  async function withStatus(s,request){
    state.writeStatus="unknown";
    const data=await request;current(s);
    state.accessDenied=false;
    state.writeStatus=data.paused===false?"ready":data.paused===true?"paused":"unknown";
    return data;
  }
  // Only a pending creation needs a separate check if the read failed.
  // A missing draft and revoked membership can both return 42501.
  async function verifyCreation(s){
    try{return await read(s);}
    catch(error){
      current(s);
      state.writeStatus="unknown";
      const status=await writeStatus();current(s);
      state.writeStatus=status;
      // The draft may not exist. A successful independent membership check
      // distinguishes this case from loss of access to the whole club.
      if(status!=="unknown"){
        state.accessDenied=false;
        if(error?.code==="42501")throw new Error("draft unavailable");
      }
      throw error;
    }
  }
  async function run(name,operation,{mutation=false,keepReview=false}={}){
    need(scope!==null,"ranking selection required");
    need(!state.busy,"ranking operation in progress");
    const s=scope;
    state.busy=name;state.error=null;state.notice=null;
    if(!keepReview)state.review=null;
    let acknowledged=false,blocked=null,readOnlyView=null,attempt=null;
    try{
      if(mutation||name==="reviewDraft"||name==="reviewResult"){
        const status=await writeStatus();current(s);
        state.writeStatus=status;
        if(status!=="ready"){
          blocked=status==="paused"?"writes_paused":"write_status_unknown";
          // A form can predate the pause. Only show the latest server copy,
          // never the rejected input or a cached view of a former member.
          if(status==="paused"&&state.view){
            const fresh=await api.snapshot();current(s);
            readOnlyView=snapshotView(fresh,status);
            reconcile(readOnlyView);
          }
          throw new Error(blocked);
        }
      }
      if(mutation)attempt=name;
      const value=await operation(s,()=>{acknowledged=true;});
      current(s);return copy(value);
    }catch(error){
      if(scope===s){
        state.view=readOnlyView;state.catalog=null;state.review=null;
        if(error?.code==="42501"){
          state.writeStatus="unknown";
          state.accessDenied=true;pendingOrder=null;
          blocked=null;
        }
        state.error=blocked||errorKind(error,mutation,acknowledged,attempt);
        if(attempt==="save"&&!acknowledged&&state.error!=="unconfirmed_reload_required")pendingOrder=null;
      }
      throw error;
    }finally{
      if(scope===s)state.busy=null;
    }
  }
  async function read(s){
    const raw=await withStatus(s,api.snapshot());current(s);
    const view=snapshotView(raw,state.writeStatus);
    state.notice=reconcile(view);
    state.view=view;return view;
  }
  function requireAction(action){
    need(state.view?.actions?.[action]===true,"ranking action unavailable");
    return state.view;
  }
  function requireReview(kind){
    need(state.review?.kind===kind,"explicit review required");
    return state.review;
  }
  function reconcile({ownPrediction:own,status}){
    if(!pendingOrder)return null;
    // A first submission may still be in flight while the event is open.
    if(!own&&status==="open")return "prediction_missing";
    const ids=pendingOrder;
    pendingOrder=null;
    if(!own)return "prediction_absent_after_close";
    return ids.every((id,i)=>id===own.candidateIds[i])?"prediction_matches":"prediction_different";
  }
  async function mutate(name,call){
    return run(name,async(s,ack)=>{
      await call();current(s);ack();
      const view=await read(s);current(s);
      if(!state.notice||(name==="save"&&state.notice==="prediction_matches"))state.notice="server_acknowledged_and_reloaded";
      return view;
    },{mutation:true});
  }
  return Object.freeze({
    select,
    getState:()=>copy(state),
    list:(after=null,listing="all")=>run("list",async s=>{
      need(["all","accepting","unsubmitted"].includes(listing),"invalid catalog mode");
      const accepting=listing!=="all";
      const data=await withStatus(s,accepting?api.accepting(after,listing==="unsubmitted"):api.list(after));current(s);
      state.catalog=catalogView(data,accepting,state.writeStatus);return state.catalog;
    }),
    refresh:()=>run("refresh",read),
    verifyCreation:()=>run("verifyCreation",verifyCreation),
    createDraft:async input=>{
      need(!state.view,"select a new creation ID first");
      const draft=copy(input);
      return mutate("createDraft",()=>api.createDraft(draft));
    },
    save:async prediction=>{
      const {config,ownPrediction,pickRevision}=requireAction("save");
      const submitted=validatePrediction(prediction,config);
      return mutate("save",()=>{
        pendingOrder=submitted.candidateIds;
        return api.save(submitted,config,ownPrediction,pickRevision);
      });
    },
    reviewDraft:async()=>{
      requireAction("edit");
      return run("reviewDraft",async s=>{
        const d=await api.draftReview();current(s);
        state.review={kind:"draft",revision:d.revision,config:d.config,name:d.name,sportType:d.sportType,deadline:d.deadline};
        return state.review;
      });
    },
    editDraft:async input=>{
      requireAction("edit");const {revision}=requireReview("draft");
      const draft=copy(input);
      return mutate("editDraft",()=>api.editDraft(revision,draft));
    },
    open:async()=>{
      requireAction("open");const {revision}=requireReview("draft");
      return mutate("open",()=>api.open(revision));
    },
    close:async()=>{
      requireAction("close");return mutate("close",()=>api.close());
    },
    reviewResult:async result=>{
      const {config}=requireAction("reviewResult");
      const reviewed=validateResult(result,config);
      return run("reviewResult",async s=>{
        const d=await api.review();current(s);
        state.review={kind:"result",revision:d.revision,result:reviewed};
        return state.review;
      });
    },
    finalize:async()=>{
      const {config}=requireAction("reviewResult");
      const {revision,result}=requireReview("result");
      return mutate("finalize",()=>api.finalize(revision,result,config));
    }
  });
}
module.exports={createRankingController};
