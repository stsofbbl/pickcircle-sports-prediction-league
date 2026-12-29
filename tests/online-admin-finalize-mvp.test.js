const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const path = require("node:path");
const serviceSource = fs.readFileSync(path.join(__dirname, "../js/data-service.js"), "utf8");
const appSource = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");

test("online admin finalization uses the revision captured when data was loaded", async () => {
  const calls = [];
  const window = { YosoSupabase: {
    client: async () => ({ rpc: async (name, params) => {
      calls.push([name, params]);
      return { data: { event_status: "finalized", reviewed_revision: "a".repeat(32) }, error: null };
    }}),
    sessionUser: async () => ({ id: "owner" }),
  }};
  vm.runInNewContext(serviceSource, { window, localStorage: {} });
  const result = await window.YosoDataService.koshien.finalizeAdminResults("event-1", "a".repeat(32));
  assert.equal(result.event_status, "finalized");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["finalize_koshien_admin_results", { p_event_id: "event-1", p_expected_revision: "a".repeat(32) }],
  ]);
});

test("online Koshien cannot finalize or approve through the browser's local state", () => {
  assert.match(appSource, /if \(isOnlineKoshienResultFlow\(\)\) return finalizeKoshienOnlineAsAdmin\(\)/);
  assert.match(appSource, /if \(isOnlineKoshienResultFlow\(\)\) return;\s+ensureResultFlow\(\)/);
  assert.match(appSource, /await service\.finalizeAdminResults\(eventId, loadedKoshienResultRevision\)/);
  assert.match(appSource, /loadKoshienOnlineState\(\{ force: true, exactEventId: scope\.eventId, expectedLeagueId: scope\.leagueId \}\)/);
  assert.match(appSource, /!isResultFinalized\(state\.event\)/);
});


function installScopeFixture(ctx) {
  ctx.actorId = "owner";
  ctx.leagueId = "club-1";
  ctx.scopeVersion = 0;
  ctx.currentAuthUser = () => ({ id: ctx.actorId });
  ctx.captureOnlineKoshienScope = () => ({
    userId: ctx.actorId, leagueId: ctx.leagueId, eventId: ctx.state.event.id, version: ctx.scopeVersion,
  });
  ctx.isOnlineKoshienScopeCurrent = scope => Object.keys(scope).every(key => scope[key] === ctx.captureOnlineKoshienScope()[key]);
}
function resultOperationSection() {
  const start = appSource.indexOf("let koshienAdminFinalizeBusy = false;");
  const end = appSource.indexOf("\nfunction submitResults()", start);
  assert.ok(start >= 0 && end > start);
  return appSource.slice(start, end);
}

// Run the actual app action in isolation: server confirmation must precede
// any local state change, and stale reads must not be reported as success.
function adminActionHarness({ confirmed = true, serverError = false, refreshOk = true,
                              loadedId = "event-1" } = {}) {
  const calls = [];
  const state = { event: { id: "event-1", templateId: "koshien", status: "resultWait",
    approvalPolicy: "admin", resultFlow: { status: "none" } } };
  const ctx = {
    state,
    loadedKoshienOnlineEventId: loadedId,
    loadedKoshienResultRevision: "a".repeat(32),
    onlineKoshienEventId: "event-1",
    currentAuthUser: () => ({ id: "owner" }),
    isCurrentUserAdmin: () => true,
    isResultFinalized: (event) => event.resultFlow?.status === "finalized",
    setKoshienMatchMessage: (message,kind) => calls.push(["message",kind,message]),
    render: () => calls.push(["render"]),
    window: {
      confirm: () => { calls.push(["confirm"]); return confirmed; },
      alert: (message) => calls.push(["alert",message]),
      YosoDataService: { koshien: { finalizeAdminResults: async (id, revision) => {
        calls.push(["server",id,state.event.status,revision]);
        if (serverError) throw new Error("RPC rejected");
        return { event_status: "finalized" };
      }}},
    },
    loadKoshienOnlineState: async ({force, exactEventId, expectedLeagueId}) => {
      ctx.scopeVersion++;
      calls.push(["refresh",force,exactEventId,expectedLeagueId]);
      if (!refreshOk) return null;
      state.event.status = "finalized";
      state.event.resultFlow.status = "finalized";
      return { ok: true };
    },
  };
  installScopeFixture(ctx);
  vm.createContext(ctx);
  vm.runInContext(resultOperationSection(),ctx);
  return {ctx,calls,state};
}

test("admin result finalization commits via server then reloads before reporting success", async () => {
  const {ctx,calls,state} = adminActionHarness();
  await ctx.finalizeKoshienOnlineAsAdmin();
  assert.deepEqual(calls.map(c=>c[0]),["confirm","server","refresh","message","render"]);
  assert.deepEqual(calls.find(c=>c[0]==="server"),["server","event-1","resultWait","a".repeat(32)]);
  assert.equal(state.event.resultFlow.status,"finalized");
  assert.deepEqual(calls.find(c=>c[0]==="refresh"),["refresh",true,"event-1","club-1"]);
  assert.equal(calls.find(c=>c[0]==="message")[1],"success");
});
test("cancelled or unloaded online event never sends a finalization request", async () => {
  const cancelled=adminActionHarness({confirmed:false});
  await cancelled.ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(cancelled.calls.some(c=>c[0]==="server"),false);
  const unloaded=adminActionHarness({loadedId:"stale"});
  await unloaded.ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(unloaded.calls.some(c=>c[0]==="server"),false);
  assert.equal(unloaded.calls[0][0],"alert");
});
test("server error or refresh error never reports an accepted finalization", async () => {
  const failed=adminActionHarness({serverError:true});
  await failed.ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(failed.state.event.resultFlow.status,"none");
  assert.equal(failed.calls.some(c=>c[0]==="message"&&c[1]==="success"),false);
  const stale=adminActionHarness({refreshOk:false});
  await stale.ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(stale.state.event.resultFlow.status,"none");
  assert.equal(stale.calls.some(c=>c[0]==="message"&&c[1]==="success"),false);
});

// Server-side reopen must be followed by a fresh snapshot; do not trust
// an optimistic local status or claim success on a failed refresh.
function reopenActionHarness({ rpcFailure = false, refreshFailure = false, archived = false, archiveStillSet = false } = {}) {
  const calls = [];
  const state = { event: { id: "event-1", templateId: "koshien", status: archived ? "archive" : "finalized",
    approvalPolicy: "admin", resultFlow: { status: "finalized" } } };
  const ctx = {
    state,
    isCurrentUserAdmin: () => true,
    isResultFinalized: (event) => event.resultFlow.status === "finalized",
    currentAuthUser: () => ({ id: "owner" }),
    baseTemplateId: () => "koshien",
    createResultFlow: () => ({ status: "none", approvals: {} }),
    saveLocalStateOnly: () => { throw new Error("online path must not optimistically persist"); },
    render: () => calls.push(["render"]),
    setKoshienMatchMessage: (message, kind) => calls.push(["message", kind, message]),
    window: {
      confirm: () => true,
      YosoDataService: {
        shouldAutoSaveKoshien: () => true,
        koshien: {
          reopenKoshienResults: async (eventId) => {
            calls.push(["rpc", eventId, state.event.status]);
            if (rpcFailure) throw new Error("reopen rejected");
          },
        },
      },
    },
    loadKoshienOnlineState: async ({exactEventId, expectedLeagueId}) => {
      ctx.scopeVersion++;
      calls.push(["refresh",exactEventId,expectedLeagueId]);
      if (refreshFailure) return null;
      state.event.status = "resultWait";
      state.event.resultFlow.status = "none";
      return { ok: true, event: { archived_at: archiveStillSet ? "2026-11-24T00:00:00Z" : null } };
    },
  };
  installScopeFixture(ctx);
  vm.createContext(ctx);
  const begin = appSource.indexOf("async function reopenFinalizedResults()");
  const end = appSource.indexOf("\nfunction updatePresetSummary()", begin);
  assert.ok(begin >= 0 && end > begin);
  vm.runInContext(resultOperationSection() + "\n" + appSource.slice(begin, end), ctx);
  return {ctx, state, calls};
}

test("official reopen reflects server-owned status only after successful reload", async () => {
  const {ctx, state, calls} = reopenActionHarness();
  await ctx.reopenFinalizedResults();
  assert.equal(state.event.status, "resultWait");
  assert.deepEqual(calls.map(c => c[0]), ["rpc", "refresh", "message", "render"]);
  assert.equal(calls.find(c => c[0] === "message")[1], "success");
});
test("archived reopen requires a cleared archive timestamp after server reload", async () => {
  const restored = reopenActionHarness({ archived: true });
  await restored.ctx.reopenFinalizedResults();
  assert.equal(restored.state.event.status, "resultWait");
  assert.ok(restored.calls.some(c => c[0] === "message" && c[1] === "success"));
  const stale = reopenActionHarness({ archived: true, archiveStillSet: true });
  await stale.ctx.reopenFinalizedResults();
  // Keep the returned server snapshot, but do not claim success when the archive timestamp disagrees.
  assert.equal(stale.state.event.status, "resultWait");
  assert.ok(stale.calls.some(c => c[0] === "message" && c[1] === "error"));
  assert.match(appSource, /アーカイブと結果確定を取り消しますか/);
  assert.match(serviceSource, /status, archived_at, prediction_deadline/);
});

test("failed reopen or refresh never reports confirmed cancellation", async () => {
  for (const options of [{ rpcFailure: true }, { refreshFailure: true }]) {
    const {ctx, state, calls} = reopenActionHarness(options);
    await ctx.reopenFinalizedResults();
    assert.equal(state.event.status, "finalized");
    assert.ok(calls.some(c => c[0] === "message" && c[1] === "error"));
    assert.equal(calls.some(c => c[0] === "message" && c[1] === "success"), false);
  }
});


test("online confirmation uses the identity-to-display projection without altering server approvals", () => {
  const { displayOnlineResultApprovals, buildOfficialScoreRows, rankScoreRows } =
    require("../js/koshien-results.js");
  const stored = { status: "finalized", submittedBy: "owner-uuid",
    approvals: { "owner-uuid": "2026-11-24T01:00:00Z" } };
  const names = new Map([["owner-uuid","管理者"], ["member-uuid","参加者"]]);
  const visible = displayOnlineResultApprovals(stored, names);
  assert.deepEqual(visible.approvals, { "管理者": "2026-11-24T01:00:00Z" });
  assert.equal(visible.status, "finalized");
  assert.deepEqual(stored.approvals, { "owner-uuid": "2026-11-24T01:00:00Z" });
  assert.match(appSource, /const displayedResultFlow = window\.YosoKoshienResults\.displayOnlineResultApprovals\(/);
  assert.match(appSource, /resultFlow: displayedResultFlow/);

  const snapshot = {
    members: [{ user_id: "owner-uuid", display_name: "管理者" },
      { user_id: "member-uuid", display_name: "参加者" }],
    players: [{ id: "player-1", profile_id: "owner-uuid" },
      { id: "player-2", profile_id: "member-uuid" }],
    scores: [{ player_id: "player-1", total_score: 10 },
      { player_id: "player-2", total_score: 20 }],
  };
  const ranking = rankScoreRows(buildOfficialScoreRows(snapshot));
  assert.deepEqual(ranking.map(x => [x.name,x.rank,x.score]),
    [["参加者",1,20],["管理者",2,10]]);
});

test("online admin may finalize a submitted result, but no local approve button is shown", () => {
  const start = appSource.indexOf("function resultFlowPanel()");
  const end = appSource.indexOf("\nfunction resultFlowMessage()",start);
  assert.ok(start>=0 && end>start);
  const state = {
    participants: ["管理者","参加者"],
    approvalPolicy: "admin",
    event: {
      templateId: "koshien", status:"resultWait", approvalPolicy:"admin",
      resultFlow:{ status:"submitted", approvals:{"管理者":"2026-11-24T01:00:00Z"} }
    }
  };
  const ctx = {
    state, ensureResultFlow:()=>{},
    baseTemplateId:()=> "koshien", requiredApprovalCountForEvent:()=>1,
    isCurrentUserAdmin:()=>true, isResultFinalized:()=>false,
    isOnlineKoshienResultFlow:()=>true,
    approvalCount:()=>1, resultFlowMessage:()=>"",
    escapeHtml:(x)=>String(x), escapeAttr:(x)=>String(x)
  };
  vm.createContext(ctx);
  vm.runInContext(appSource.slice(start,end),ctx);
  let html=ctx.resultFlowPanel();
  assert.match(html,/data-result-submit/);
  assert.doesNotMatch(html,/data-result-approve/);
  state.event.approvalPolicy="half";
  html=ctx.resultFlowPanel();
  assert.doesNotMatch(html,/data-result-submit/);
  assert.doesNotMatch(html,/data-result-approve/);
});

test("snapshot revision is checked before and after data reads", () => {
  assert.match(serviceSource, /const revisionBefore = await readResultRevision\(\)/);
  assert.match(serviceSource, /const revisionAfter = await readResultRevision\(\)/);
  assert.match(serviceSource, /if \(revisionBefore !== revisionAfter\)/);
  assert.match(serviceSource, /resultRevision: revisionAfter/);
  assert.match(appSource, /loadedKoshienResultRevision = String\(snapshot\.resultRevision \|\| ""\)/);
});

test("no reviewed revision means no online finalization", async () => {
  const {ctx,calls} = adminActionHarness();
  ctx.loadedKoshienResultRevision = "";
  await ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(calls.some(row=>row[0]==="server"),false);
  assert.equal(calls[0][0],"alert");
});

test("old finalize response cannot reload or display success for a different actor on the same event",async()=>{
  const {ctx,calls}=adminActionHarness();
  let resolve;
  ctx.window.YosoDataService.koshien.finalizeAdminResults=()=>new Promise(r=>resolve=r);
  const task=ctx.finalizeKoshienOnlineAsAdmin();
  ctx.actorId="another";ctx.scopeVersion++;
  resolve({event_status:"finalized"});await task;
  assert.deepEqual(calls.map(c=>c[0]),["confirm"]);
});
test("failed old reopen cannot restore status and approvals into a different event",async()=>{
  const {ctx,state,calls}=reopenActionHarness();
  let reject;
  ctx.window.YosoDataService.koshien.reopenKoshienResults=()=>new Promise((_,r)=>reject=r);
  const task=ctx.reopenFinalizedResults();
  const newEvent={id:"new",status:"open",resultFlow:{status:"none",approvals:{}}};
  state.event=newEvent;ctx.scopeVersion++;
  reject(Error("old failure"));await task;
  assert.equal(state.event,newEvent);
  assert.equal(newEvent.status,"open");
  assert.equal(newEvent.resultFlow.status,"none");
  assert.deepEqual(calls,[]);
});
test("old result refresh cannot report success after an ABA actor switch",async()=>{
  const {ctx,calls}=adminActionHarness();
  let resolve, markStarted;
  const started = new Promise(r => markStarted = r);
  ctx.loadKoshienOnlineState=()=>{
    ctx.scopeVersion++;
    const pending = new Promise(r=>resolve=r);
    markStarted();
    return pending;
  };
  const task=ctx.finalizeKoshienOnlineAsAdmin();
  await Promise.race([started, task.then(()=>{throw new Error("strict reload never started");})]);
  assert.ok(resolve);
  ctx.actorId="other";ctx.scopeVersion++;
  ctx.actorId="owner";ctx.scopeVersion++;
  resolve({ok:true});await task;
  assert.equal(calls.some(c=>c[0]==="message"||c[0]==="render"),false);
});
test("old finalize finally cannot unlock a new actor's result operation",async()=>{
  const {ctx,calls}=adminActionHarness();
  const pending=[];
  ctx.window.YosoDataService.koshien.finalizeAdminResults=()=>new Promise(r=>pending.push(r));
  const old=ctx.finalizeKoshienOnlineAsAdmin();
  ctx.actorId="another";ctx.scopeVersion++;
  const next=ctx.finalizeKoshienOnlineAsAdmin();
  pending[0]({event_status:"finalized"});await old;
  await ctx.finalizeKoshienOnlineAsAdmin();
  assert.equal(pending.length,2);
  pending[1]({event_status:"finalized"});await next;
  assert.equal(calls.filter(c=>c[0]==="message"&&c[1]==="success").length,1);
});
