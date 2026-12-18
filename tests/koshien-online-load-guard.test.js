const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const APP_PATH = path.join(__dirname, "..", "app.js");
const source = fs.readFileSync(APP_PATH, "utf8");

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${startMarker} section must exist`);
  return source.slice(start, end);
}

function snapshot(id = "event-id", leagueId = "league-id", userId = "user-id") {
  return { ok: true, currentUser: { id: userId }, league: { id: leagueId },
    event: { id, league_id: leagueId, preset_type: "koshien" }, predictions: [], results: null };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function createSyncHarness({ loadedEventId = "", loadSnapshot, refreshError = null, switchLeagueAfterSave = false, phaseRefresh } = {}) {
  const saveCalls = [];
  const context = vm.createContext({
    console: { ...console, warn() {} },
    clearTimeout() {},
    currentKoshienParticipantName: () => "Admin",
    currentAuthUser: () => ({ id: context.actorId }), actorId: "user-id",
    baseTemplateId: () => "koshien",
    koshienHasScorableResults: () => false,
    koshienScoreRows: () => [],
    normalizeConnectionSettings: (value) => value,
    saveLocalStateOnly() {},
    renderConnectionSettings() {},
    refreshKoshienPhase2DraftState: async () => {
      if (refreshError) throw refreshError;
      if (phaseRefresh) await phaseRefresh();
    },
    refreshKoshienLaterPhaseState: async () => {},
    applyKoshienOnlineSnapshot(snapshot) {
      context.onlineLeagueId = snapshot.league.id;
      context.onlineKoshienEventId = snapshot.event.id;
      context.state.event = { id: snapshot.event.id, templateId: "koshien", results: { matches: [], finishes: {} } };
      context.state.activeEventId = snapshot.event.id;
    },
    render() {
      context.persist();
    },
    renderOnlineTournamentLoadSurfaces() {},
    refreshOnlineKoshienCatalog: async () => null,
    setConnectionMessage() {},
    koshienLoadSkipMessage: (reason) => reason,
    state: {
      activeEventId: "event-id",
      event: {
        id: "event-id",
        templateId: "koshien",
        predictions: { Admin: { teams: ["old-local-team"], captain: "old-local-team" } },
        results: { matches: [{ status: "completed" }], finishes: { "old-local-team": "best8" } },
      },
      connection: {},
    },
    window: {
      YosoDataService: {
        shouldAutoSaveKoshien: () => true,
        koshien: {
          loadSnapshot: loadSnapshot || (async () => snapshot()),
          saveSnapshot: async (payload) => {
            saveCalls.push(payload);
            if (switchLeagueAfterSave) context.onlineLeagueId = "other-league";
            return { ok: true };
          },
        },
      },
      YosoDataServiceLocal: null,
    },
    localStorage: { setItem() {} },
    STORAGE_KEY: "yoso-state",
    onlineWorkspaceMode: true, scopedLocalWorkspace: null,
    isSupabaseAuthEnabled: () => true,
    syncActiveEvent() {},
    queueKoshienOnlineSave() {
      saveCalls.push({ automatic: true });
    },
    onlineLeagueId: "league-id",
    onlineKoshienEventId: "event-id",
    loadedKoshienOnlineEventId: loadedEventId,
    onlineKoshienLoadState: { status: "idle", reason: "" },
    pendingKoshienSyncTimer: null,
    pendingKoshienLoadPromise: null,
    pendingKoshienLoadScope: null, onlineKoshienScopeVersion: 0,
    koshienPhase2LoadRequest: null, koshienLaterLoadRequest: null,
    koshienPhase2DraftLoading: false, koshienLaterPhaseLoading: false,
    koshienPhase2DraftSaving: false, koshienLaterPhaseSaving: false, koshienLaterAdminSaving: "",
    koshienStartRoundsSaving: false, koshienGameMultipliersSaving: false,
    koshienStartRoundsMessage: "", koshienStartRoundsMessageKind: "",
    koshienPhase2DraftView: {}, koshienLaterPhaseView: {}, koshienOnlineRankingView: {},
    koshienPhase2DraftMessage: "", koshienPhase2DraftMessageKind: "",
    koshienLaterPhaseMessage: "", koshienLaterPhaseMessageKind: "",
    loadedKoshienResultRevision: "",
    lastKoshienOnlineLoadUserId: "",
  });

  vm.runInContext([
    section("function localWorkspaceIdentity()", "\nfunction saveLocalStateOnly"),
    section("function saveLocalStateOnly()", "\nasync function saveKoshienOnlineNow"),
    section("async function saveKoshienOnlineNow", "\nasync function loadKoshienOnlineState"),
    section("async function loadKoshienOnlineState", "\nfunction applyKoshienPhase2DraftResponse"),
  ].join("\n"), context);

  return { context, saveCalls };
}

test("initial render and local persistence never schedule an online Koshien save", () => {
  const { context, saveCalls } = createSyncHarness();

  context.persist();

  assert.deepEqual(saveCalls, []);
});

test("an empty online snapshot replaces startup state without sending old local data", async () => {
  const { context, saveCalls } = createSyncHarness();

  await context.loadKoshienOnlineState({ force: true });

  assert.deepEqual(saveCalls, []);
  assert.equal(context.loadedKoshienOnlineEventId, "event-id");
  assert.equal(context.onlineKoshienLoadState.status, "ready");
});

test("a club without an online event is exposed as empty instead of showing local data", async () => {
  const { context } = createSyncHarness({
    loadSnapshot: async () => ({ skipped: true, reason: "koshien event is not found" }),
  });

  await context.loadKoshienOnlineState({ force: true });

  assert.equal(context.onlineKoshienLoadState.status, "empty");
  assert.equal(context.onlineKoshienLoadState.reason, "koshien event is not found");
  assert.equal(context.loadedKoshienOnlineEventId, "");
});

test("an explicit save is allowed only after the formal online event has loaded", async () => {
  const beforeLoad = createSyncHarness();
  const skipped = await beforeLoad.context.saveKoshienOnlineNow();
  assert.equal(skipped?.skipped, true);
  assert.deepEqual(beforeLoad.saveCalls, []);

  const afterLoad = createSyncHarness({ loadedEventId: "event-id" });
  const saved = await afterLoad.context.saveKoshienOnlineNow();
  assert.equal(saved?.ok, true);
  assert.equal(afterLoad.saveCalls.length, 1);
  assert.equal(afterLoad.saveCalls[0].leagueId, "league-id");
  assert.equal(afterLoad.saveCalls[0].userId, "user-id");
});

test("a save response from a previous club cannot mark the current workspace synced", async () => {
  const h = createSyncHarness({ loadedEventId: "event-id", switchLeagueAfterSave: true });
  const result = await h.context.saveKoshienOnlineNow();
  assert.equal(result.skipped, true);
  assert.equal(result.reason, "online Koshien save scope changed");
  assert.equal(h.context.state.connection.lastSyncAt, undefined);
});

test("a local state from another event is never sent to the formal event", async () => {
  const { context, saveCalls } = createSyncHarness({ loadedEventId: "event-id" });
  context.state.event.id = "other-event-id";
  context.state.activeEventId = "other-event-id";

  const result = await context.saveKoshienOnlineNow();

  assert.equal(result?.skipped, true);
  assert.deepEqual(saveCalls, []);
});

test("a failed online reload clears the save gate and cannot send stale local state", async () => {
  const { context, saveCalls } = createSyncHarness({
    loadedEventId: "event-id",
    loadSnapshot: async () => { throw new Error("offline"); },
  });

  await context.loadKoshienOnlineState({ force: true });
  const result = await context.saveKoshienOnlineNow();

  assert.equal(result?.skipped, true);
  assert.deepEqual(saveCalls, []);
  assert.equal(context.onlineKoshienLoadState.status, "error");
});

test("a partially failed online refresh cannot leave saving enabled", async () => {
  const { context, saveCalls } = createSyncHarness({
    loadedEventId: "event-id",
    refreshError: new Error("later-phase refresh failed"),
  });

  await context.loadKoshienOnlineState({ force: true });
  const result = await context.saveKoshienOnlineNow();

  assert.equal(result?.skipped, true);
  assert.deepEqual(saveCalls, []);
});

test("ordinary reload rejects mismatched actor, league, preset and event ownership", async () => {
  for (const bad of [
    snapshot("event-id", "other-league"), snapshot("event-id", "league-id", "other-user"),
    { ...snapshot(), event: { ...snapshot().event, league_id: "other-league" } },
    { ...snapshot(), event: { ...snapshot().event, preset_type: "ranking_v1" } },
  ]) {
    const { context } = createSyncHarness({ loadedEventId: "event-id", loadSnapshot: async () => bad });
    const old = context.state.event;
    assert.equal(await context.loadKoshienOnlineState({ force: true }), null);
    assert.equal(context.state.event, old);
    assert.equal(context.loadedKoshienOnlineEventId, "");
  }
});

test("new scope can load immediately and old response cannot replace it or clear its gate", async () => {
  const old = deferred(), next = deferred();
  let calls = 0;
  const { context } = createSyncHarness({ loadSnapshot: () => (++calls === 1 ? old.promise : next.promise) });
  const first = context.loadKoshienOnlineState({ force: true });
  context.invalidateOnlineKoshienScope();
  context.onlineLeagueId = "other-league";
  const second = context.loadKoshienOnlineState({ force: true });
  next.resolve(snapshot("new-event", "other-league"));
  assert.equal((await second).ok, true);
  old.resolve(snapshot());
  assert.equal(await first, null);
  assert.equal(context.state.event.id, "new-event");
  assert.equal(context.loadedKoshienOnlineEventId, "new-event");
  assert.equal(calls, 2);
});

test("ABA switch invalidates an old response even when actor and club are restored", async () => {
  const d = deferred();
  const { context } = createSyncHarness({ loadSnapshot: () => d.promise });
  const first = context.loadKoshienOnlineState({ force: true });
  context.invalidateOnlineKoshienScope();
  context.actorId = "other-user";
  context.invalidateOnlineKoshienScope();
  context.actorId = "user-id";
  d.resolve(snapshot());
  assert.equal(await first, null);
  assert.equal(context.loadedKoshienOnlineEventId, "");
});

test("scope switch during secondary phase refresh never reopens the previous save gate", async () => {
  const phase = deferred(), entered = deferred();
  const { context } = createSyncHarness({ phaseRefresh: () => { entered.resolve(); return phase.promise; } });
  const first = context.loadKoshienOnlineState({ force: true });
  await entered.promise;
  context.invalidateOnlineKoshienScope();
  context.onlineLeagueId = "other-league";
  phase.resolve();
  assert.equal(await first, null);
  assert.equal(context.loadedKoshienOnlineEventId, "");
});

test("a load changing the selected event remains deduplicated during its phase refresh", async () => {
  const phase = deferred(), entered = deferred();
  let calls = 0;
  const { context } = createSyncHarness({
    loadSnapshot: async () => { calls++; return snapshot("new-event"); },
    phaseRefresh: () => { entered.resolve(); return phase.promise; },
  });
  const first = context.loadKoshienOnlineState({ force: true });
  await entered.promise;
  const second = context.loadKoshienOnlineState({ force: true });
  phase.resolve();
  assert.equal((await first).ok, true);
  assert.equal((await second).ok, true);
  assert.equal(calls, 1);
  assert.equal(context.loadedKoshienOnlineEventId, "new-event");
});

function phaseHarness() {
  const { context } = createSyncHarness();
  context.window.YosoKoshienPhase2Draft = { buildDraftViewState: value => value };
  vm.runInContext(section("function applyKoshienPhase2DraftResponse", "\nfunction createKoshienPhase2RequestId"), context);
  return context;
}

test("stale phase2 and later-phase responses cannot overwrite the new club state", async () => {
  const ctx = phaseHarness();
  const old2 = deferred(), oldLater = deferred();
  ctx.window.YosoDataService.koshien.loadPhase2DraftState = () => old2.promise;
  ctx.window.YosoDataService.koshien.loadLaterPhaseState = () => oldLater.promise;
  const p2 = ctx.refreshKoshienPhase2DraftState({ renderAfter: false });
  const pl = ctx.refreshKoshienLaterPhaseState({ renderAfter: false });
  ctx.invalidateOnlineKoshienScope();
  ctx.onlineLeagueId = "other-league";
  ctx.state.activeEventId = ctx.state.event.id = "new-event";
  ctx.window.YosoDataService.koshien.loadPhase2DraftState = async () => ({ tag: "new" });
  ctx.window.YosoDataService.koshien.loadLaterPhaseState = async () => ({ event_id: "new-event", tag: "new" });
  await ctx.refreshKoshienPhase2DraftState({ renderAfter: false });
  await ctx.refreshKoshienLaterPhaseState({ renderAfter: false });
  old2.resolve({ tag: "old" });
  oldLater.resolve({ event_id: "event-id", tag: "old" });
  await Promise.all([p2, pl]);
  assert.equal(ctx.koshienPhase2DraftView.tag, "new");
  assert.equal(ctx.koshienLaterPhaseView.tag, "new");
  assert.equal(ctx.koshienPhase2DraftLoading, false);
  assert.equal(ctx.koshienLaterPhaseLoading, false);
});

test("an older failed phase refresh cannot erase a newer success", async () => {
  const ctx = phaseHarness();
  const old2 = deferred(), oldLater = deferred();
  ctx.window.YosoDataService.koshien.loadPhase2DraftState = () => old2.promise;
  ctx.window.YosoDataService.koshien.loadLaterPhaseState = () => oldLater.promise;
  const p2 = ctx.refreshKoshienPhase2DraftState({ renderAfter: false });
  const pl = ctx.refreshKoshienLaterPhaseState({ renderAfter: false });
  ctx.window.YosoDataService.koshien.loadPhase2DraftState = async () => ({ tag: "new" });
  ctx.window.YosoDataService.koshien.loadLaterPhaseState = async () => ({ event_id: "event-id", tag: "new" });
  await ctx.refreshKoshienPhase2DraftState({ renderAfter: false });
  await ctx.refreshKoshienLaterPhaseState({ renderAfter: false });
  old2.reject(Error("old failure"));
  oldLater.reject(Error("old failure"));
  await Promise.all([p2, pl]);
  assert.equal(ctx.koshienPhase2DraftView.tag, "new");
  assert.equal(ctx.koshienLaterPhaseView.tag, "new");
  assert.equal(ctx.koshienPhase2DraftMessage, "");
  assert.equal(ctx.koshienLaterPhaseMessage, "");
});

function phaseWriteHarness() {
  const h=createSyncHarness(), c=h.context, calls=[];
  c.els={eventForm:{querySelector:()=>({value:"initial-choice"})}};
  c.createKoshienPhase2RequestId=()=>"fixture-request";
  c.koshienPhase2DraftView={eventId:"event-id",canViewerPick:true,draftId:"draft-id",currentTurn:{pickNo:1}};
  c.koshienLaterPhaseView={eventId:"event-id",loadedFromDb:true,rounds:{revenge:{version:3},zombie:{version:3},phase3:{version:3}}};
  c.applyKoshienPhase2DraftResponse=(response,eventId)=>calls.push(["phase2",response,eventId]);
  c.applyKoshienLaterPhaseResponse=(response,eventId)=>calls.push(["later",response,eventId]);
  c.refreshKoshienPhase2DraftState=async()=>{calls.push(["refresh2"]);return {loadedFromDb:true};};
  c.refreshKoshienLaterPhaseState=async()=>{calls.push(["refreshLater"]);return {loadedFromDb:true};};
  c.setKoshienMatchMessage=(message,kind)=>calls.push(["message",message,kind]);
  c.renderActiveEventManager=()=>{};
  c.koshienJapanInputToIso=x=>x;
  c.window.confirm=()=>true;
  c.render=()=>{c.els.eventForm.querySelector=()=>({value:"rerendered-default"});};
  vm.runInContext(section("async function confirmKoshienPhase2DraftPick()", "\nfunction koshienLoadSkipMessage"), c);
  return {c,calls};
}
test("phase2 old actor conflict cannot apply latest state or unset a new pending pick",async()=>{
  const {c,calls}=phaseWriteHarness(), first=deferred(), second=deferred();
  let count=0;
  c.window.YosoDataService.koshien.savePhase2DraftPick=()=>++count===1?first.promise:second.promise;
  const a=c.confirmKoshienPhase2DraftPick();
  c.invalidateOnlineKoshienScope();c.actorId="new-actor";
  c.koshienPhase2DraftView={eventId:"event-id",canViewerPick:true,draftId:"draft-id",currentTurn:{pickNo:1}};
  const b=c.confirmKoshienPhase2DraftPick(), newRequest=c.koshienPhase2DraftSaving;
  first.reject(Object.assign(Error("old conflict"),{latestState:{private:"old"}}));
  await a;
  assert.equal(c.koshienPhase2DraftSaving,newRequest);
  assert.equal(calls.length,0);
  second.resolve({private:"new"});await b;
  assert.deepEqual(calls,[["phase2",{private:"new"},"event-id"]]);
  assert.equal(c.koshienPhase2DraftSaving,false);
});
test("later choice sends the selected input before rerender and discards old actor success",async()=>{
  const {c,calls}=phaseWriteHarness(), wait=deferred();
  let sent;
  c.window.YosoDataService.koshien.saveRevengePick=x=>{sent=x;return wait.promise;};
  const pending=c.saveKoshienLaterChoice("revenge");
  assert.equal(sent.teamId,"initial-choice");
  c.invalidateOnlineKoshienScope();c.actorId="new-actor";
  wait.resolve({private:"old"});await pending;
  assert.equal(calls.length,0);
  assert.equal(c.koshienLaterPhaseMessage,"");
});
test("later admin response from old actor is not applied or followed by secondary requests",async()=>{
  const {c,calls}=phaseWriteHarness(), wait=deferred();
  c.window.YosoDataService.koshien.setLaterPhaseStatus=()=>wait.promise;
  const pending=c.setKoshienLaterPhaseStatus("zombie","open");
  c.invalidateOnlineKoshienScope();c.actorId="new-actor";
  calls.length=0;
  wait.resolve({private:"old"});await pending;
  assert.equal(calls.length,0);
  assert.equal(c.koshienLaterAdminSaving,"");
});

function cancelHarness() {
  const {context:c}=createSyncHarness();
  const calls=[];
  c.state.event.results={matches:[{id:"match-1",status:"completed",round:"R1",match_no:1,winner_id:"team-a"}],marker:"old"};
  c.koshienMatchById=id=>c.state.event.results.matches.find(m=>m.id===id);
  c.isCurrentUserAdmin=()=>true;
  c.hasPreparedKoshienDownstream=()=>false;
  c.window.confirm=()=>true;
  c.window.YosoKoshienResults={clearOfficialAdvancement:()=>({ok:true})};
  c.koshienRoundLabel=x=>x;
  c.applyKoshienMatchFinishes=()=>{};
  c.setKoshienMatchMessage=(message,kind)=>{c.state.event.results.matchMessage={text:message,type:kind};calls.push(["message",kind]);};
  c.renderScoresOnly=()=>{};
  c.renderActiveEventManager=()=>{};
  c.refreshKoshienPhase2DraftState=async()=>calls.push(["refresh2"]);
  c.refreshKoshienLaterPhaseState=async()=>calls.push(["refreshLater"]);
  const pending=deferred();
  c.window.YosoDataService.koshien.cancelKoshienMatchResult=payload=>{calls.push(["send",payload.eventId]);return pending.promise;};
  vm.runInContext(section("async function cancelKoshienMatchResult(matchId)","\nfunction setKoshienMatchMessage"),c);
  return {c,calls,pending};
}
test("failed cancellation from a prior workspace never rolls back the new event",async()=>{
  const {c,calls,pending}=cancelHarness();
  const task=c.cancelKoshienMatchResult("match-1");
  assert.ok(calls.some(x=>x[0]==="send"&&x[1]==="event-id"));
  c.invalidateOnlineKoshienScope();
  c.state.event={id:"other",results:{matches:[],marker:"new"}};
  c.state.activeEventId="other";
  const newer=c.state.event.results;
  calls.length=0;
  pending.reject(Error("old cancellation failure"));await task;
  assert.equal(c.state.event.results,newer);
  assert.equal(calls.length,0);
});
test("late cancellation success does not refresh a newly selected event",async()=>{
  const {c,calls,pending}=cancelHarness();
  const task=c.cancelKoshienMatchResult("match-1");
  c.invalidateOnlineKoshienScope();c.actorId="other";
  calls.length=0;pending.resolve({ok:true});await task;
  assert.equal(calls.length,0);
});
test("current cancellation failure rolls back only unchanged optimistic results",async()=>{
  for (const edit of [false,true]){
    const {c,pending}=cancelHarness();
    const task=c.cancelKoshienMatchResult("match-1");
    if(edit)c.state.event.results.marker="newer local edit";
    pending.reject(Error("fixture failure"));await task;
    assert.equal(c.state.event.results.marker,edit?"newer local edit":"old");
    assert.equal(c.state.event.results.matches[0].status,edit?"scheduled":"completed");
    assert.equal(c.state.event.results.matchMessage.type,"error");
  }
});

function teamSettingsHarness() {
  const {context:c}=createSyncHarness();
  const teams=Array.from({length:49},(_,i)=>"T"+i);
  const rounds=Object.fromEntries(teams.map((team,i)=>[team,i<34?1:2]));
  const multipliers=Object.fromEntries(teams.map(team=>[team,2]));
  const createEvent=id=>({id,config:{teamMeta:Object.fromEntries(teams.map(team=>[team,{startRound:1,odds:3,gameMultiplier:1}]))}});
  c.state.event=createEvent("event-id");
  c.getTeams=()=>teams;
  c.ensureKoshienStartRoundDraft=()=>rounds;
  c.ensureKoshienGameMultiplierDraft=()=>multipliers;
  c.koshienStartRoundCounts=()=>({1:34,2:15});
  c.koshienRepresentativeKey=team=>team;
  c.isOnlineKoshienStartRoundLocked=()=>false;
  c.renderActiveEventManager=()=>{};
  c.renderEvent=()=>{};
  c.renderScoresOnly=()=>{};
  const calls=[],pending=[];
  for(const method of ["updateStartRounds","updateGameMultipliers","updateOdds"]){
    c.window.YosoDataService.koshien[method]=payload=>{
      calls.push([method,payload]);const d=deferred();pending.push(d);return d.promise;
    };
  }
  vm.runInContext(section("async function saveKoshienStartRounds()", "\nfunction koshienTeamMetaEditor"),c);
  return {c,teams,rounds,multipliers,createEvent,calls,pending};
}
test("late start-round and multiplier responses cannot edit the next workspace or clear its busy flag",async()=>{
  for(const [method,flag] of [["saveKoshienStartRounds","koshienStartRoundsSaving"],["saveKoshienGameMultipliers","koshienGameMultipliersSaving"]]){
    const h=teamSettingsHarness(),{c,pending}=h;
    const old=c[method]();
    c.invalidateOnlineKoshienScope();
    c.state.event=h.createEvent("next");c.state.activeEventId="next";
    const next=c[method](),request=c[flag];
    assert.ok(request);
    pending[0].resolve({count:49,startRoundsConfirmed:true});await old;
    assert.equal(c[flag],request);
    assert.equal(c.state.event.config.startRoundsConfirmed,undefined);
    assert.equal(c.state.event.config.teamMeta.T48.startRound,1);
    assert.equal(c.state.event.config.teamMeta.T48.gameMultiplier,1);
    assert.equal(h.calls[0][1].eventId,"event-id");
    assert.equal(h.calls[1][1].eventId,"next");
    pending[1].resolve({count:49,startRoundsConfirmed:true});await next;
    assert.equal(c[flag],false);
    assert.equal(c.koshienStartRoundsMessageKind,"success");
  }
});
test("team settings retain the exact submitted values despite subsequent draft edits",async()=>{
  const h=teamSettingsHarness(),{c,pending}=h;
  const rounds=c.saveKoshienStartRounds();h.rounds.T48=1;
  pending[0].resolve({count:49,startRoundsConfirmed:true});await rounds;
  assert.equal(c.state.event.config.teamMeta.T48.startRound,2);
  const multipliers=c.saveKoshienGameMultipliers();h.multipliers.T48=4;
  pending[1].resolve({count:49});await multipliers;
  assert.equal(c.state.event.config.teamMeta.T48.gameMultiplier,2);
});
test("old odds and failed settings responses do not replace new workspace messages",async()=>{
  const h=teamSettingsHarness(),{c,pending}=h;
  const odds=c.saveKoshienOdds("T0"),rounds=c.saveKoshienStartRounds();
  c.invalidateOnlineKoshienScope();c.actorId="another";
  c.koshienStartRoundsMessage="new workspace";
  pending[0].resolve({ok:true});pending[1].reject(Error("old error"));
  await Promise.all([odds,rounds]);
  assert.equal(c.koshienStartRoundsMessage,"new workspace");
});


function matchSaveHarness() {
  const {context:c}=createSyncHarness();
  const calls=[],pending=deferred();
  c.state.event.results.matches=[{id:"m",round:"R1",match_no:1}];
  c.window.YosoKoshienResults={
    inferMatchWinner:()=>"A",
    completeMatch:match=>({match:{...match,status:"completed"}}),
    advanceOfficialWinner:()=>({ok:true}),
  };
  c.koshienMatchById=id=>c.state.event.results.matches.find(match=>match.id===id);
  c.validateKoshienMatchResult=()=>({ok:true});
  c.applyKoshienMatchFinishes=()=>{};
  c.setKoshienMatchMessage=(...args)=>calls.push(args);
  c.koshienRoundLabel=value=>value;
  c.renderScoresOnly=()=>{};
  c.renderActiveEventManager=()=>{};
  c.saveKoshienOnlineNow=()=>pending.promise;
  c.refreshKoshienPhase2DraftState=()=>calls.push("phase2");
  c.refreshKoshienLaterPhaseState=()=>calls.push("later");
  c.koshienSaveOutcomeMessage=()=>"saved";
  c.koshienStructuredSaveErrorMessage=error=>error.message;
  vm.runInContext(section("async function saveKoshienMatchResult(", "\nfunction hasPreparedKoshienDownstream"),c);
  return {c,calls,pending};
}

test("match save ignores stale success and failure after ABA actor switch or event replacement",async()=>{
  for(const replaceEvent of [false,true]){
    for(const fail of [false,true]){
      const {c,calls,pending}=matchSaveHarness();
      const task=c.saveKoshienMatchResult("m");
      if(replaceEvent){
        c.state.event={...c.state.event,results:{matches:[]}};
      }else{
        c.invalidateOnlineKoshienScope();c.actorId="other";
        c.invalidateOnlineKoshienScope();c.actorId="user-id";
      }
      calls.length=0;
      if(fail)pending.reject(Error("old failure"));else pending.resolve({ok:true});
      assert.equal(await task,false);
      assert.deepEqual(calls,[]);
    }
  }
});

test("current match save still refreshes phases and reports the save outcome",async()=>{
  const {c,calls,pending}=matchSaveHarness();
  const task=c.saveKoshienMatchResult("m");
  calls.length=0;pending.resolve({ok:true});
  assert.equal(await task,true);
  assert.deepEqual(calls,["phase2","later",["saved","success"]]);
});


function leagueAdminHarness() {
  const {context:c}=createSyncHarness();
  const calls=[],pending=[];
  c.onlineLeagueAdminSaving=null;
  c.onlineLeagueAdminMessage="";
  c.onlineLeagueMembers=[{userId:"member",displayName:"Member"}];
  c.isClubOwner=()=>true;c.isClubAdmin=()=>true;
  c.window.confirm=()=>true;
  c.renderLeagueAdminManager=()=>calls.push("renderManager");
  c.renderAuthState=()=>calls.push("renderAuth");
  c.loadKoshienOnlineState=({expectedLeagueId})=>{
    calls.push(["reload",expectedLeagueId]);c.onlineKoshienScopeVersion++;
    return Promise.resolve({ok:true});
  };
  c.applyOnlineAuthUser=user=>calls.push(["apply",user.id]);
  c.window.YosoDataService.auth={currentUser:()=>Promise.resolve({id:c.actorId})};
  c.window.YosoDataService.league={};
  for(const method of ["manageAdmin","removeMember"]){
    c.window.YosoDataService.league[method]=payload=>{
      calls.push([method,payload]);const d=deferred();pending.push(d);return d.promise;
    };
  }
  vm.runInContext(section("function onlineLeagueAdminBusy()", "\nfunction renderTemplates()"),c);
  return {c,calls,pending};
}

test("old member removal cannot replace a new club message or release a newer request",async()=>{
  const {c,calls,pending}=leagueAdminHarness();
  const button={dataset:{leagueMemberRemove:"member"}};
  const old=c.removeLeagueMember(button);
  c.invalidateOnlineKoshienScope();c.onlineLeagueId="next-club";
  const next=c.removeLeagueMember(button),request=c.onlineLeagueAdminSaving;
  calls.length=0;pending[0].resolve({});await old;
  assert.equal(c.onlineLeagueAdminSaving,request);
  assert.deepEqual(calls,[]);
  pending[1].resolve({});await next;
  assert.equal(c.onlineLeagueAdminSaving,null);
  assert.equal(c.onlineLeagueAdminMessage,"Memberさんを削除しました。");
  assert.deepEqual(calls,[["reload","next-club"],"renderAuth","renderManager"]);
});

test("role change ignores an auth lookup that completes after ABA actor switch",async()=>{
  const {c,calls,pending}=leagueAdminHarness();
  const auth=deferred(),started=deferred();
  c.window.YosoDataService.auth.currentUser=()=>{started.resolve();return auth.promise;};
  const task=c.changeLeagueAdminRole({dataset:{leagueAdminToggle:"member",makeAdmin:"true"}});
  pending[0].resolve({});
  await Promise.race([started.promise,task.then(()=>{throw Error("auth lookup never started");})]);
  c.invalidateOnlineKoshienScope();c.actorId="other";
  c.invalidateOnlineKoshienScope();c.actorId="user-id";
  c.onlineLeagueAdminMessage="new";
  calls.length=0;auth.resolve({id:"user-id"});await task;
  assert.equal(c.onlineLeagueAdminMessage,"new");
  assert.deepEqual(calls,[]);
});

test("role change rejects unexpected auth identity without applying it",async()=>{
  const {c,calls,pending}=leagueAdminHarness();
  c.window.YosoDataService.auth.currentUser=()=>Promise.resolve({id:"other"});
  const task=c.changeLeagueAdminRole({dataset:{leagueAdminToggle:"member",makeAdmin:"true"}});
  pending[0].resolve({});await task;
  assert.equal(c.onlineLeagueAdminMessage,"ログイン状態を再確認してください。");
  assert.equal(calls.some(row=>row[0]==="apply"||row[0]==="reload"),false);
  assert.equal(c.onlineLeagueAdminSaving,null);
});

test("same-school odds writes are serialized and obsolete queued edits are skipped",async()=>{
  const {c,calls,pending}=teamSettingsHarness();
  const first=c.saveKoshienOdds("T0");
  c.state.event.config.teamMeta.T0.odds=4;
  const middle=c.saveKoshienOdds("T0");
  c.state.event.config.teamMeta.T0.odds=5;
  const last=c.saveKoshienOdds("T0");
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].rows[0].odds,3);
  pending[0].resolve({ok:true});
  await first;await middle;
  // Cross-realm promise scheduling is not a fixed number of microtasks.
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,2);
  assert.equal(calls[1][1].rows[0].odds,5);
  pending[1].resolve({ok:true});await last;
  assert.equal(c.koshienStartRoundsMessageKind,"success");
});

test("queued odds never send after workspace replacement or ambiguous preceding failure",async()=>{
  for(const switched of [false,true]){
    const {c,calls,pending}=teamSettingsHarness();
    const first=c.saveKoshienOdds("T0");
    c.state.event.config.teamMeta.T0.odds=7;
    const next=c.saveKoshienOdds("T0");
    if(switched){c.invalidateOnlineKoshienScope();c.actorId="other";pending[0].resolve({ok:true});}
    else pending[0].reject(Error("connection lost"));
    await Promise.all([first,next]);
    assert.equal(calls.length,1);
    if(!switched)assert.match(c.koshienStartRoundsMessage,/再読込/);
  }
});

test("different schools can save independently",async()=>{
  const {c,calls,pending}=teamSettingsHarness();
  const a=c.saveKoshienOdds("T0"),b=c.saveKoshienOdds("T1");
  assert.equal(calls.length,2);
  pending[1].resolve({ok:true});pending[0].resolve({ok:true});
  await Promise.all([a,b]);
});

test("missing club or session prevents saving a loaded event", async () => {
  for (const overrides of [{ onlineLeagueId: "" }, { currentAuthUser: () => null }]) {
    const { context, saveCalls } = createSyncHarness({ loadedEventId: "event-id" });
    Object.assign(context, overrides);
    assert.equal((await context.saveKoshienOnlineNow()).skipped, true);
    assert.deepEqual(saveCalls, []);
  }
});

test("a late save cannot mark another viewer, club or reloaded event as synced", async () => {
  for (const change of [
    (ctx) => { ctx.onlineLeagueId = "other-club"; },
    (ctx) => { ctx.currentAuthUser = () => ({ id: "other" }); },
    (ctx) => { ctx.state.event = { ...ctx.state.event }; },
    (ctx) => { ctx.loadedKoshienOnlineEventId = ""; },
  ]) {
    const { context } = createSyncHarness({ loadedEventId: "event-id" });
    const pending = context.saveKoshienOnlineNow();
    change(context);
    assert.equal((await pending).skipped, true);
    assert.equal(context.state.connection.lastSyncAt, undefined);
  }
});

test("explicit club ID takes precedence when a member has a masked or stale invitation", async () => {
  for (const code of [null, "CURRENT"]) {
    const row = snapshot();
    row.league.invite_code = code;
    const { context } = createSyncHarness({ loadSnapshot: async () => row });
    context.window.YosoSupabase = { config: () => ({ activeLeagueId: "league-id", inviteCode: "STALE1" }) };
    assert.equal((await context.loadKoshienOnlineState({ force: true }))?.ok, true);
    assert.equal(context.loadedKoshienOnlineEventId, row.event.id);
  }
});

test("invite-only lookup still rejects a snapshot from another invitation", async () => {
  const row = snapshot();
  row.league.invite_code = "OTHER1";
  const { context } = createSyncHarness({ loadSnapshot: async () => row });
  context.window.YosoSupabase = { config: () => ({ inviteCode: "ACTIVE1" }) };
  assert.equal(await context.loadKoshienOnlineState({ force: true }), null);
  assert.equal(context.loadedKoshienOnlineEventId, "");
});
