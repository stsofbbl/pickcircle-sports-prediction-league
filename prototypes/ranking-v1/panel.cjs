// REVIEW PROTOTYPE ONLY. A small DOM panel, deliberately not wired to app.js.
"use strict";
const {deadlineLabel,writeNotice}=require("./view-model.cjs");
const {mountDraftForm,sportLabel}=require("./draft-form.cjs");
const notices={
  server_acknowledged_and_reloaded:"保存応答・再取得を確認しました。",
  prediction_matches:"現在の提出内容は送信した予想と一致しています。",
  prediction_different:"現在の提出内容は送信した予想と異なります。「あなたの予想」で現在の順位を確認してください。",
  prediction_absent_after_close:"受付は終了しました。提出済みの予想はありません。",
  prediction_missing:"現在、提出済みの予想を確認できません。少し待って「再取得」を押してください。"
};
const messages={
  write_status_unknown:"保存状態を確認できないため、送信していません。再取得してください。",
  save_scope_denied:"今回の変更は保存されませんでした。クラブの所属・権限を確認してから「再取得」を押してください。",
  save_unavailable:"現在、予想を受け付けられません。今回の変更は保存されませんでした。時間をおいて「再取得」で提出内容を確認してください。",
  writes_paused:"保存を一時停止しています。今回の変更は保存されませんでした。予想の締切は変わりません。時間をおいて再取得してください。",
  conflict_reload_required:"他の操作で情報が変更されました。再取得して確認してください。",
  prediction_changed:"この画面の情報が古いため、今回の変更は保存されませんでした。最新の予想を確認してから編集してください。",
  prediction_version_unavailable:"予想の更新状況を確認できません。「再取得」を押しても解決しない場合は、ページを開き直してください。",
  prediction_rejected:"予想を保存できませんでした。再取得しても解決しない場合は主催者にご相談ください。",
  prediction_closed_or_denied:"今回の予想は保存されませんでした。締切を過ぎたか、提出権限がない可能性があります。「再取得」で提出状況を確認してください。",
  write_lock_conflict:"ほかの処理と重なり、今回の操作は完了しませんでした。少し待って「再取得」で状態を確認してください。",
  denied_reload_required:"操作できません。所属・権限を確認して再取得してください。",
  confirmed_reload_failed:"保存応答は確認済みです。再取得に失敗しました。再送せず再取得してください。",
  unconfirmed_reload_required:"保存結果を確認できません。再送せず再取得してください。",
  prediction_capacity_reached:"この大会は定員の200人に達したため、新しい予想を受け付けられません。",
  snapshot_capacity_exceeded:"公開予想が表示上限（200件）を超えています。この大会の表示・操作はできません。管理者にご相談ください。",
  load_failed:"データを取得できませんでした。再取得してください。"
};
function mountRankingPanel(root,controller,{newId=()=>globalThis.crypto.randomUUID(),showEventId=false}={}){
  const doc=root.ownerDocument;
  let disposed=false,renderEpoch=0,editReview=null;
  const element=(tag,value)=>{const e=doc.createElement(tag);if(value!==undefined)e.textContent=String(value);return e;};
  const add=(parent,tag,value)=>{const e=element(tag,value);parent.append(e);return e;};
  function button(parent,label,action,callback,disabled=false){
    const b=add(parent,"button",label);
    b.type="button";b.dataset.action=action;b.disabled=disabled;
    const epoch=renderEpoch;
    b.addEventListener("click",()=>{if(epoch===renderEpoch&&root.contains(b)&&!b.disabled)void invoke(callback);});
    return b;
  }
  async function invoke(operation){
    if(disposed)return;
    try{
      const pending=operation();
      render();
      await pending;
    }catch(_error){
      // Controller owns scoped failure state. Do not leak arbitrary RPC
      // messages or display an old request's error in the next event.
    }finally{
      if(!disposed)render();
    }
  }
  function orderForm(parent,v,kind,initial,submit,busy,{status,pending}={}){
    const form=add(parent,"form");
    const originalNotice=status?.textContent;
    const selects=[];
    for(let i=0;i<4;i++){
      const label=add(form,"label",(i+1)+"位");
      const field=add(label,"select");
      field.dataset.pick=kind+"-"+i;
      field.required=true;
      const empty=add(field,"option","選択してください");empty.value="";
      for(const candidate of v.candidates){
        const option=add(field,"option",candidate.label+" ×"+candidate.multiplier);
        option.value=candidate.id;
      }
      field.value=initial?.candidateIds?.[i]||"";
      field.disabled=busy;
      selects.push(field);
    }
    const b=add(form,"button",kind==="own"?"予想を保存":"公式結果を確認");
    b.type="submit";b.dataset.action=kind==="own"?"save":"review-result";
    const feedback=add(form,"p");feedback.dataset.pickFeedback=kind;feedback.setAttribute("role","status");
    const chosen=()=>selects.map(s=>s.value);
    function update(){
      const values=chosen();
      const filled=values.filter(Boolean);
      const duplicate=new Set(filled).size!==filled.length;
      const changed=kind==="own"&&values.some((id,i)=>id!==(initial?.candidateIds[i]||""));
      const unchanged=kind==="own"&&!!initial&&!changed;
      b.disabled=busy||filled.length!==4||duplicate||unchanged;
      if(status&&!busy){
        const warning="編集中の予想は未保存です。再取得や画面移動で変更は消えます。";
        const notice=changed?(pending?originalNotice+warning:warning):originalNotice;
        if(status.textContent!==notice)status.textContent=notice;
      }
      if(duplicate)feedback.textContent="同じ候補は複数の順位に選べません。";
      else if(filled.length!==4)feedback.textContent=`あと${4-filled.length}枠を選択してください。`;
      else if(unchanged)feedback.textContent="取得時の提出内容と同じです。";
      else if(changed&&pending)feedback.textContent="前の送信結果は未確認です。編集中の予想は未保存です。";
      else if(changed)feedback.textContent="未保存です。「予想を保存」を押してください。";
      else feedback.textContent="4枠の選択が完了しました。";
      selects.forEach(field=>field.setAttribute("aria-invalid",duplicate&&field.value&&values.filter(v=>v===field.value).length>1?"true":"false"));
    }
    selects.forEach(s=>s.addEventListener("change",update));update();
    const epoch=renderEpoch;
    form.addEventListener("submit",event=>{
      event.preventDefault();
      if(epoch!==renderEpoch||!root.contains(form))return;
      update();if(b.disabled)return;
      void invoke(()=>submit({version:1,candidateIds:chosen()}));
    });
  }
  function render(){
    if(disposed)return;
    const state=controller.getState(),busy=!!state.busy,v=state.view;
    const epoch=++renderEpoch;
    if(!v||state.review?.kind!=="draft"||editReview?.revision!==state.review.revision||editReview?.eventId!==v.eventId)editReview=null;
    root.replaceChildren();
    const status=add(root,"p",state.error?messages[state.error]||"再取得してください。":busy?"通信中…":notices[state.notice]||"");
    status.setAttribute("role","status");
    const stale=state.error==="prediction_changed";
    const refresh=button(root,stale?"最新の予想を確認":"再取得","refresh",()=>controller.refresh(),busy);
    const recoverWithRefresh=stale||["save_unavailable","save_scope_denied","denied_reload_required"].includes(state.error);
    if(recoverWithRefresh&&doc.activeElement===doc.body)refresh.focus();
    if(!v){
      if(!state.error&&!busy)add(root,"p","大会情報を取得してください。");
      return;
    }
    if(!state.error&&state.writeStatus!=="ready")add(root,"p",writeNotice(state.writeStatus)).setAttribute("role","status");
    // A fresh draft review may reflect edits made since the last snapshot.
    const event=state.review?.kind==="draft"?state.review:v;
    add(root,"h2",event.name);add(root,"p",v.statusLabel+" / "+sportLabel(event.sportType));
    if(showEventId)add(root,"p","大会ID："+v.eventId);
    const deadline=add(root,"p");
    const time=add(deadline,"time",deadlineLabel(event.deadline));
    deadline.prepend("締切：");time.dateTime=event.deadline;
    const provisional=v.status==="open"&&v.predictionsPublic;
    if(provisional)add(root,"p","公開予想は暫定です。締切直前の変更は反映に時間がかかることがあります。少し待って「再取得」を押してください。");
    if(v.actions.save||v.actions.open)add(root,"p","予想の受付は先着200人です。提出済みの予想は締切まで変更できます。");
    if(v.actions.save){
      add(root,"h3","あなたの予想");
      orderForm(root,v,"own",v.ownPrediction,p=>controller.save(p),busy,{status,pending:state.notice==="prediction_missing"});
    }else if(v.ownPicks.length){
      add(root,"h3","あなたの予想");
      const ol=add(root,"ol");v.ownPicks.forEach(p=>add(ol,"li",p.label));
    }
    if(!v.predictionsPublic)add(root,"p","他の会員の予想は締切まで非公開です。");
    if(v.actions.open){
      if(state.review?.kind==="draft"){
        const review=add(root,"section");add(review,"h3","受付開始前の確認");
        const reviewedTime=new Intl.DateTimeFormat("ja-JP",{dateStyle:"medium",timeStyle:"medium",timeZone:"Asia/Tokyo"}).format(new Date(state.review.deadline));
        add(review,"p",state.review.name+" / "+sportLabel(state.review.sportType)+" / "+reviewedTime+"（日本時間）");
        const ol=add(review,"ol");state.review.config.candidates.forEach(c=>add(ol,"li",c.label+" ×"+c.multiplierTenths/10));
        if(editReview&&!busy){
          mountDraftForm(review,{initial:state.review,newId,active:()=>epoch===renderEpoch&&!disposed,
            submit:input=>{editReview=null;void invoke(()=>controller.editDraft(input));},
            cancel:()=>{editReview=null;render();}});
        }else{
          button(review,"設定を編集","edit-draft",()=>{editReview={eventId:v.eventId,revision:state.review.revision};},busy);
          button(review,"確認した設定で受付開始","open",()=>controller.open(),busy);
        }
      }else button(root,"大会設定を確認","review-draft",()=>controller.reviewDraft(),busy);
    }
    if(v.actions.close)button(root,"結果待ちに移行","close",()=>controller.close(),busy);
    if(v.actions.reviewResult){
      if(state.review?.kind==="result"){
        add(root,"h3","確定する公式結果");
        const ol=add(root,"ol");
        state.review.result.candidateIds.forEach(id=>add(ol,"li",v.candidates.find(c=>c.id===id).label));
        button(root,"確認した結果で確定","finalize",()=>controller.finalize(),busy);
        button(root,"確認を取り消す","cancel-review",()=>controller.refresh(),busy);
      }else{
        add(root,"h3","公式結果の入力");
        orderForm(root,v,"result",null,p=>controller.reviewResult(p),busy);
      }
    }
    if(v.result){
      add(root,"h3","公式結果");const ol=add(root,"ol");v.result.forEach(p=>add(ol,"li",p.label));
      add(root,"h3","ランキング");
      // Use the server rank, including ties, not the browser's ordinal list marker.
      const list=add(root,"ul");list.className="ranking-v1-score-list";
      v.ranking.forEach(r=>{
        const row=add(list,"li");
        const detail=add(row,"details");
        add(detail,"summary",r.rank+"位 "+r.name+" "+r.score+"pt");
        const breakdown=add(detail,"ul");
        r.detail.forEach(d=>add(breakdown,"li",d.label+"：予想"+d.predictedRank+"位 / 結果"+(d.actualRank===null?"圏外":d.actualRank+"位")+" / "+d.basePoints+"pt × "+d.multiplier+" = "+d.score+"pt"));
      });
    }
    // Keep primary actions and the final ranking above potentially long public lists.
    if(v.predictionsPublic){
      const label="公開予想（"+v.publishedPredictions.length+"件）";
      if(!v.publishedPredictions.length){
        add(root,"h3",label);
        if(!provisional)add(root,"p","提出された予想はありません。現在の仕様では提出者ゼロの大会を結果確定できません。");
      }else{
        const disclosure=add(root,"details");disclosure.dataset.publishedPredictions="";
        add(disclosure,"summary",label);
        for(const entry of v.publishedPredictions){
          const row=add(disclosure,"section");add(row,"h4",entry.name);
          const ol=add(row,"ol");entry.picks.forEach(p=>add(ol,"li",p.label));
        }
      }
    }
  }
  render();
  return Object.freeze({render,refresh:()=>invoke(()=>controller.refresh()),dispose:()=>{disposed=true;root.replaceChildren();}});
}
module.exports={mountRankingPanel,pausedMessage:messages.writes_paused};
