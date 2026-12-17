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

function createSyncHarness({ loadedEventId = "", loadSnapshot, refreshError = null } = {}) {
  const saveCalls = [];
  const context = vm.createContext({
    console: { ...console, warn() {} },
    clearTimeout() {},
    currentKoshienParticipantName: () => "Admin",
    currentAuthUser: () => ({ id: "user-id" }),
    baseTemplateId: () => "koshien",
    koshienHasScorableResults: () => false,
    koshienScoreRows: () => [],
    normalizeConnectionSettings: (value) => value,
    saveLocalStateOnly() {},
    renderConnectionSettings() {},
    refreshKoshienPhase2DraftState: async () => {
      if (refreshError) throw refreshError;
    },
    refreshKoshienLaterPhaseState: async () => {},
    applyKoshienOnlineSnapshot(snapshot) {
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
          loadSnapshot: loadSnapshot || (async () => ({
            ok: true,
            currentUser: { id: "user-id" },
            event: { id: "event-id" },
            predictions: [],
            results: null,
          })),
          saveSnapshot: async (payload) => {
            saveCalls.push(payload);
            return { ok: true };
          },
        },
      },
      YosoDataServiceLocal: null,
    },
    localStorage: { setItem() {} },
    STORAGE_KEY: "yoso-state",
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
    lastKoshienOnlineLoadUserId: "",
  });

  vm.runInContext([
    section("function persist()", "\nfunction saveLocalStateOnly"),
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
