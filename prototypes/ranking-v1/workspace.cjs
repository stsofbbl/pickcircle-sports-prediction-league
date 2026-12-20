// Review-only navigation/creation shell. Role hint is not authorization.
"use strict";
const {createRankingController}=require("./controller.cjs");
const {mountRankingPanel,pausedMessage}=require("./panel.cjs");
const {deadlineLabel,writeNotice}=require("./view-model.cjs");
const {mountDraftForm,sportLabel}=require("./draft-form.cjs");
const {createCreationJournal}=require("./creation-journal.cjs");
const emptyFilters=()=>({sport:"",query:""});
const normalize=value=>value.normalize("NFKC").trim().replace(/\s+/g," ");
function mountRankingWorkspace(root,{client,newId=()=>globalThis.crypto.randomUUID(),storage}){
  if(storage===undefined){try{storage=root.ownerDocument.defaultView.sessionStorage;}catch(_){storage=null;}}
  const journal=createCreationJournal(storage);
  const controller=createRankingController({client}),doc=root.ownerDocument;
  // Only keep boundaries and filters in memory. Going back always rechecks membership.
  let pageTrail=[],listing="all";
  let filters=emptyFilters(),showEventId=false;
  let context=null,epoch=0,busy=false,mode="catalog",pending=null,message="",panel=null,creationBlocked=false;
  function add(parent,tag,value){const e=doc.createElement(tag);if(value!==undefined)e.textContent=value;parent.append(e);return e;}
  function button(parent,label,action,fn){
    const e=add(parent,"button",label),version=epoch;
    e.type="button";e.dataset.action=action;
    e.addEventListener("click",()=>{if(version===epoch&&root.contains(e)&&!busy)fn();});return e;
  }
  function clear(){panel?.dispose();panel=null;root.replaceChildren();}
  function scope(eventId=null){return {actorId:context.actorId,leagueId:context.leagueId,eventId};}
  function current(version){return version===epoch&&context!==null;}
  async function perform(operation){
    if(!context||busy)return;
    const version=epoch;busy=true;message="";render();
    try{await operation(version);}
    catch(_){
      if(!current(version))return;
      if(mode==="pending"&&controller.getState().error==="writes_paused")message=pausedMessage;
      else if(mode==="pending"&&controller.getState().error==="write_status_unknown")message=writeNotice("unknown");
      else if(mode!=="catalog")message="操作結果を確認できません。再取得してください。";
      else message=controller.getState().error==="denied_reload_required"
        ?"クラブの所属・権限を確認してください。":"大会一覧を取得できませんでした。先頭から再取得してください。";
    }
    finally{if(current(version)){busy=false;render();}}
  }
  async function catalog(next=pageTrail,nextFilters=filters,nextListing=listing){
    mode="catalog";controller.select(scope());
    await perform(async version=>{
      await controller.list(next.at(-1)?.after,nextListing);
      if(current(version)){pageTrail=next;filters=nextFilters;listing=nextListing;}
    });
  }
  function selectEvent(id,ambiguous){
    if(!context||busy||pending?.id===id)return;
    showEventId=ambiguous;
    mode="event";controller.select(scope(id));
    void perform(async()=>{await controller.refresh();});
  }
  function sameDraft(v,request){
    const p=request.input;
    return v.status==="draft"&&v.eventId===request.id&&v.name===p.name&&v.sportType===p.sportType&&
      Date.parse(v.deadline)===Date.parse(p.deadline)&&JSON.stringify(v.config)===JSON.stringify(p.config);
  }
  function create(input){
    if(!context?.canManage||pending||busy)return;
    if(creationBlocked)return;
    let request;
    try{request={...journal.save(context,{version:1,id:newId(),input}),checked:false};}
    catch(_){creationBlocked=true;message="作成情報を安全に保持できません。大会作成を停止しました。";mode="catalog";render();return;}
    showEventId=false;
    pending=request;controller.select(scope(request.id));mode="pending";
    void perform(async version=>{
      await controller.createDraft(request.input);
      if(!current(version))return;
      journal.complete(context,request);pending=null;mode="event";
    });
  }
  function showPending(){
    if(!pending||!context||busy||controller.getState().busy)return;
    showEventId=false;
    mode="pending";pending.checked=false;controller.select(scope(pending.id));render();
  }
  function verifyPending(){
    if(mode!=="pending"||!pending)return;
    const request=pending;request.checked=false;
    void perform(async version=>{
      try{
        const v=await controller.verifyCreation();
        if(!current(version))return;
        if(!sameDraft(v,request)){message="同じIDの大会内容が異なります。新規作成は停止しています。";return;}
        try{journal.complete(context,request);}catch(_){message="作成済み大会を確認しましたが、復旧情報を消去できません。再取得してください。";return;}
        pending=null;mode="event";
      }catch(_){
        if(!current(version))return;
        // A failed read does not prove absence. Only exact same-ID retry
        // is allowed, and server authorization remains authoritative.
        const status=controller.getState().writeStatus;
        if(status!=="ready"){message=writeNotice(status);return;}
        request.checked=true;
        message="大会の作成を確認できません。同じ作成ID・同じ内容でのみ再試行できます。";
      }
    });
  }
  function retryPending(){
    if(mode!=="pending"||!pending?.checked||!context?.canManage)return;
    const request=pending;request.checked=false;
    void perform(async version=>{
      await controller.createDraft(request.input);
      if(!current(version))return;
      journal.complete(context,request);pending=null;mode="event";
    });
  }
  function pageControls(list){
    if(pageTrail.length)button(root,"前のページ","prev-page",()=>{void catalog(pageTrail.slice(0,-1),pageTrail.at(-1).filters);});
    if(list.truncated){
      // Use the unfiltered server boundary even if this sport has fewer matches.
      const {eventId,deadline}=list.items.at(-1);
      const after=listing!=="all"?{eventId,deadline}:eventId;
      button(root,"次の100件","next-page",()=>{void catalog([...pageTrail,{after,filters}],emptyFilters());});
    }
  }
  function renderCatalog(items,paged){
    if(!items.length)return;
    const codes=new Set(items.map(e=>e.sportType));
    if(!codes.has(filters.sport))filters.sport="";
    const counts=new Map();
    const rows=items.map(event=>{
      const details=" / "+event.statusLabel+" / "+sportLabel(event.sportType)+" / 締切："+deadlineLabel(event.deadline);
      const key=normalize(event.name+details);
      counts.set(key,(counts.get(key)||0)+1);
      // Submission state can change and must not disambiguate identical events.
      const label=event.name+(event.submissionLabel?" / "+event.submissionLabel:"")+details;
      return {event,label,key,name:normalize(event.name).toLowerCase(),id:normalize(event.eventId).toLowerCase()};
    });
    const count=doc.createElement("p"),results=doc.createElement("div");
    count.setAttribute("role","status");
    const search=add(add(root,"label",(paged?"このページの":"")+"大会名・大会IDで検索"),"input");
    search.dataset.action="search-event";search.type="search";search.maxLength=256;
    search.autocomplete="off";search.spellcheck=false;search.value=filters.query;
    let sport=null;
    if(codes.size>1){
      sport=add(add(root,"label",paged?"このページを競技で絞り込む":"競技で絞り込む"),"select");
      sport.dataset.action="filter-sport";
      add(sport,"option","すべての競技").value="";
      for(const code of codes)add(sport,"option",sportLabel(code)).value=code;
      sport.value=filters.sport;
      sport.addEventListener("change",update);
    }
    search.addEventListener("input",update);
    const reset=button(root,"条件を解除","clear-filters",()=>{
      search.value="";if(sport)sport.value="";
      update();search.focus();
    });
    function update(){
      if(!root.contains(search)||busy)return;
      filters={query:search.value,sport:sport?.value||""};
      const term=normalize(filters.query).toLowerCase();
      reset.disabled=!filters.sport&&!filters.query;
      results.replaceChildren();
      for(const {event,label,key,name,id} of rows){
        if(filters.sport&&event.sportType!==filters.sport)continue;
        const matchesId=!!term&&id.includes(term);
        if(!matchesId&&!name.includes(term))continue;
        const showId=paged||counts.get(key)>1||matchesId;
        const title=showId?label+" / 大会ID："+event.eventId:label;
        button(results,title,"select-event",()=>selectEvent(event.eventId,showId));
      }
      count.textContent=results.childElementCount
        ?results.childElementCount+"件を表示（取得済み"+items.length+"件）"
        :(paged?"このページに":"")+"該当する大会はありません。条件を解除してお試しください。";
    }
    root.append(count,results);update();
  }
  function render(){
    clear();
    if(!context){add(root,"p","クラブを選択してください。");return;}
    if(mode==="pending"&&controller.getState().accessDenied){
      add(root,"p",busy?"通信中…":"クラブの所属・権限を確認できません。大会の作成情報を非表示にしています。").setAttribute("role","status");
      if(!busy)button(root,"所属と作成状況を再確認","verify-creation",verifyPending);
      return;
    }
    if(message){const e=add(root,"p",message);e.setAttribute("role","status");}
    if(busy){add(root,"p","通信中…");return;}
    if(mode==="pending"){
      add(root,"h2","大会作成の確認");add(root,"p",pending.input.name);
      add(root,"p",sportLabel(pending.input.sportType)+" / 締切："+deadlineLabel(pending.input.deadline));
      add(root,"p","作成ID："+pending.id);
      button(root,"同じ大会を再取得","verify-creation",verifyPending);
      if(pending.checked)button(root,"同じID・内容で再試行","retry-creation",retryPending);
      add(root,"p","作成確認が終わるまで新しい大会は作成できません。既存の別大会は利用できます。");
      button(root,"既存大会の一覧を見る","browse-existing",()=>{pending.checked=false;void catalog();});
      return;
    }
    if(mode==="event"){
      if(pending)button(root,"未確認の大会作成に戻る","resume-creation",showPending);
      button(root,"大会一覧に戻る","back-catalog",()=>{if(!controller.getState().busy)void catalog();});
      const child=add(root,"section");panel=mountRankingPanel(child,controller,{newId,showEventId});return;
    }
    if(mode==="create"){
      add(root,"h2","新規大会");
      const version=epoch;
      mountDraftForm(root,{newId,active:()=>current(version)&&mode==="create"&&!busy,
        submit:create,cancel:()=>{mode="catalog";render();}});
      return;
    }
    add(root,"h2","大会一覧");
    if(pending){
      add(root,"p","未確認の大会作成があります。新規作成は停止しています。");
      button(root,"未確認の大会作成に戻る","resume-creation",showPending);
    }
    const {catalog:list,writeStatus}=controller.getState();
    const writable=writeStatus==="ready";
    const accepting=listing!=="all",unsubmitted=listing==="unsubmitted";
    const label=writable?"受付中":"締切前";
    if(list&&!writable)add(root,"p",writeNotice(writeStatus)).setAttribute("role","status");
    if(accepting){
      add(root,"p",(unsubmitted?"あなたが未予想の大会":writable?"予想受付中":"締切前の大会")+"（締切順・取得時点）").setAttribute("role","status");
    }
    if(!unsubmitted)button(root,"未予想だけを見る","unsubmitted-only",()=>{void catalog([],emptyFilters(),"unsubmitted");});
    if(listing!=="accepting")button(root,label+"だけを見る（締切順）","accepting-only",()=>{void catalog([],emptyFilters(),"accepting");});
    if(accepting)button(root,"すべての大会を見る","all-events",()=>{void catalog([],emptyFilters(),"all");});
    button(root,unsubmitted?"未予想を先頭から再取得":accepting?label+"を先頭から再取得":"条件を解除して先頭から再取得","reload-catalog",()=>{void catalog([],emptyFilters());});
    if(!list)return;
    const paged=pageTrail.length>0||list.truncated;
    if(paged){
      add(root,"p",(pageTrail.length+1)+"ページ目（1ページ最大100件）").setAttribute("role","status");
      pageControls(list);
    }
    if(!list.items.length&&paged)add(root,"p","このページに大会はありません。");
    if(!list.items.length&&!paged&&accepting)add(root,"p",unsubmitted?label+"で未予想の大会はありません。":label+"の大会はありません。");
    if(!list.items.length&&!paged&&!accepting)add(root,"p",!writable?"大会がまだありません。":context.canManage?"大会がまだありません。新規大会を作成できます。":"大会がまだありません。クラブの管理者による作成をお待ちください。");
    if(writable&&context.canManage&&!creationBlocked&&!pending)button(root,"新規大会作成","new-draft",()=>{if(!pending){mode="create";render();}});
    if(context.canManage)add(root,"p","現在の試作仕様では、結果訂正・大会削除はできません。作成前に候補と締切を確認してください。");
    renderCatalog(list.items.filter(e=>e.eventId!==pending?.id),paged);
    if(paged&&list.items.length>10)pageControls(list);
    if(context.canManage&&creationBlocked)add(root,"p","作成情報の保存領域を確認できないため、新規作成を停止しています。");
  }
  return Object.freeze({
    setContext(next){
      pageTrail=[];listing="all";filters=emptyFilters();showEventId=false;
      epoch++;busy=false;pending=null;message="";mode="catalog";creationBlocked=false;
      controller.select(null);context=next?{actorId:next.actorId,leagueId:next.leagueId,canManage:next.canManage===true}:null;
      if(context?.canManage){
        try{const record=journal.load(context);if(record){pending={...record,checked:false};mode="pending";controller.select(scope(record.id));}}
        catch(_){creationBlocked=true;}
      }
      render();if(context&&!pending)return catalog();
    },
    getState:()=>controller.getState(),
    dispose(){pageTrail=[];listing="all";filters=emptyFilters();epoch++;context=null;pending=null;busy=false;controller.select(null);clear();}
  });
}
module.exports={mountRankingWorkspace};
