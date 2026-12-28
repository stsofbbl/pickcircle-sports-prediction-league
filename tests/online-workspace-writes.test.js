const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");

// The same event ID may be loaded for a different viewer after a switch.
function pendingWrite(name) {
  const teams = Array.from({ length: 49 }, (_, i) => "T" + i);
  const match = { match_id: "R1-1", round: "R1", match_no: 1, status: "completed", score_a: 3, score_b: 1 };
  const { promise, resolve, reject } = Promise.withResolvers();
  let calls = 0;
  const write = () => { calls++; return promise; };
  const event = () => ({
    id: "cup", status: "open", templateId: "koshien", resultFlow: { status: "none" },
    results: { matches: [] }, config: { teamMeta: Object.fromEntries(teams.map(team => [team, {}])) },
  });
  const ctx = vm.createContext({
    state: { event: event() }, console, AUTH_DEFAULT_IDLE_TIMEOUT_MINUTES: 30, onlineLeagueId: "club", onlineKoshienScopeVersion: 0, koshienAdminFinalizeBusy: false,
    isOnlineKoshienStartRoundLocked: () => false, loadedKoshienOnlineEventId: "cup", loadedKoshienResultRevision: "r1",
    onlineLeagueMembers: [{ userId: "former", displayName: "Former member" }],
    onlineLeagueAdminSaving: false, onlineLeagueAdminMessage: "",
    window: { confirm: () => true, YosoKoshienResults: { clearOfficialAdvancement: () => ({ ok: true }) },
      YosoDataService: {
        shouldAutoSaveKoshien: () => true, auth: { updateProfile: write },
        league: { removeMember: write, manageAdmin: write },
        koshien: { saveRevengePick: write, setLaterPhaseStatus: write, savePhase2DraftPick: write,
          updateStartRounds: write, updateGameMultipliers: write,
          cancelKoshienMatchResult: write, reopenKoshienResults: write },
      } },
    getTeams: () => teams, koshienRepresentativeKey: team => team,
    ensureKoshienStartRoundDraft: () => Object.fromEntries(teams.map((t, i) => [t, i < 34 ? 1 : 2])),
    koshienStartRoundCounts: () => ({ 1: 34, 2: 15 }),
    ensureKoshienGameMultiplierDraft: () => Object.fromEntries(teams.map(t => [t, 3])),
    koshienStartRoundsSaving: false, koshienGameMultipliersSaving: false,
    koshienMatchById: () => match, koshienRoundLabel: () => "R1", koshienLaterPhaseView: { eventId: "cup", loadedFromDb: true, rounds: { revenge: { version: 1 } } },
    koshienPhase2DraftView: { eventId: "cup", canViewerPick: true, currentTurn: { pickNo: 2 } },
    koshienLaterAdminSaving: "", koshienPhase2DraftSaving: false, koshienLaterPhaseSaving: false,
    createKoshienPhase2RequestId: () => "request",
    applyKoshienLaterPhaseResponse() { calls++; }, applyKoshienPhase2DraftResponse() { calls++; },
    hasPreparedKoshienDownstream: () => false, koshienScoreRows: () => [], applyKoshienMatchFinishes() {},
    isCurrentUserAdmin: () => true, isClubAdmin: () => true, isClubOwner: () => true,
    isResultFinalized: () => true, baseTemplateId: () => "koshien", isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => ({ id: ctx.viewer }), viewer: "A",
    els: { eventForm: { querySelector: () => ({ value: "team" }) }, accountDisplayNameInput: { value: "Updated" } },
    setAccountMessage() {}, setKoshienMatchMessage() {}, renderScoresOnly() {}, renderEvent() {},
    renderActiveEventManager() {}, renderAuthState() {}, renderLeagueAdminManager() {}, render() {},
    saveLocalStateOnly() {}, syncActiveEvent() {}, refreshClubPathwayData() {},
    readOnlineAuthUser() { calls++; return true; }, loadKoshienOnlineState() { calls++; },
  });
  for (const [start, end] of [
    ["function captureOnlineKoshienScope(", "async function saveKoshienOnlineNow("],
    ["function koshienResultOperationBusy(", "async function finalizeKoshienOnlineAsAdmin("],
    ["function onlineLeagueAdminBusy(", "async function changeLeagueAdminRole("],
  ]) {
    const a = app.indexOf(start);
    const b = app.indexOf(end, a);
    assert.ok(a >= 0 && b > a);
    vm.runInContext(app.slice(a, b), ctx);
  }
  {
    const start = app.indexOf("async function " + name + "(");
    assert.ok(start >= 0);
    vm.runInContext(app.slice(start, app.indexOf("\n}", start) + 2), ctx);
  }
  ctx.state.event.results.matches = [match];
  ctx.state.event.status = "finalized";
  ctx.state.event.resultFlow.status = "finalized";
  const button = { dataset: { leagueMemberRemove: "former", leagueAdminToggle: "former" } };
  const task = ctx[name](name === "saveKoshienLaterChoice" ? "revenge" : button);
  assert.equal(calls, 1, "request started");
  ctx.viewer = "B";
  ctx.onlineKoshienScopeVersion++;
  ctx.state = { event: event() };
  ctx.onlineLeagueAdminMessage = "";
  return { task, ctx, event, calls: () => calls, resolve, reject };
}

for (const name of ["cancelKoshienMatchResult", "reopenFinalizedResults", "saveKoshienStartRounds",
  "saveKoshienGameMultipliers", "saveKoshienLaterChoice", "confirmKoshienPhase2DraftPick",
  "setKoshienLaterPhaseStatus", "changeLeagueAdminRole", "removeLeagueMember", "handleAccountSave"]) {
  test(name + " cannot update another viewer after a switch", async () => {
    const h = pendingWrite(name);
    if (["cancelKoshienMatchResult", "reopenFinalizedResults"].includes(name)) h.reject(Error("offline"));
    else h.resolve({ count: 49, startRoundsConfirmed: true });
    await h.task;
    assert.deepEqual(h.ctx.state.event, h.event());
    assert.equal(h.ctx.onlineLeagueAdminMessage, "");
    assert.equal(h.calls(), 1);
  });
}
