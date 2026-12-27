const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function harness() {
  const start = app.indexOf("function onlineKoshienCatalogScope()");
  const end = app.indexOf("\nfunction onlineTournamentLoadView()", start);
  assert.ok(start >= 0 && end > start);
  const loadCalls = [];
  const alerts = [];
  const state = {
    leagueName: "甲子園クラブ",
    activeEventId: "event-1",
    event: { id: "event-1" },
  };
  const context = vm.createContext({
    console,
    currentAuthUser: () => ({ id: "user-1" }),
    isSupabaseAuthEnabled: () => true,
    onlineLeagueId: "league-1",
    onlineKoshienCatalog: {
      scope: JSON.stringify(["user-1", "league-1"]),
      rows: [
        { id: "event-1", league_id: "league-1", name: "夏の甲子園", preset_type: "koshien", status: "open", prediction_deadline: "2027-08-01T00:00:00Z" },
        { id: "event-2", league_id: "league-1", name: "春の甲子園", preset_type: "koshien", status: "finalized", prediction_deadline: "2027-03-01T00:00:00Z" },
      ],
      busy: false,
      error: "",
      truncated: false,
    },
    onlineKoshienCatalogSequence: 0,
    onlineKoshienSelectionBusy: "",
    pendingKoshienLoadPromise: null,
    loadedKoshienOnlineEventId: "event-1",
    state,
    activeClubRecord: () => ({ league_name: "甲子園クラブ" }),
    escapeHtml: (value) => String(value),
    escapeAttr: (value) => String(value),
    formatDeadline: (value) => String(value),
    onlineTournamentLoadMarkup: () => "empty",
    renderDashboard() {},
    loadKoshienOnlineState: async (options) => {
      loadCalls.push(options);
      state.activeEventId = options.exactEventId;
      state.event = { id: options.exactEventId };
      context.loadedKoshienOnlineEventId = options.exactEventId;
      return { ok: true, event: { id: options.exactEventId } };
    },
    window: {
      alert: (message) => alerts.push(message),
      YosoDataService: {
        shouldAutoSaveKoshien: () => true,
        koshien: { listEvents: async () => ({ events: [] }) },
      },
    },
  });
  vm.runInContext(app.slice(start, end), context);
  return { context, loadCalls, alerts };
}

test("club catalog renders every returned tournament with one exact selection action", () => {
  const { context } = harness();

  const markup = context.onlineKoshienCatalogMarkup();

  assert.match(markup, /夏の甲子園/);
  assert.match(markup, /春の甲子園/);
  assert.match(markup, /data-online-catalog-select="event-2"/);
  assert.doesNotMatch(markup, /data-event-id=/);
});

test("catalog selection forces an exact server load before changing tournament", async () => {
  const { context, loadCalls, alerts } = harness();

  const selected = await context.selectOnlineKoshienCatalogEvent("event-2");

  assert.equal(selected, true);
  assert.deepEqual(JSON.parse(JSON.stringify(loadCalls)), [{
    force: true,
    exactEventId: "event-2",
    expectedLeagueId: "league-1",
  }]);
  assert.deepEqual(alerts, []);
});

test("an old selection cannot clear or notify over a newer selection after an ABA scope change", async () => {
  const { context, alerts } = harness();
  let resolveOld;
  let resolveNew;
  const oldResponse = new Promise((resolve) => { resolveOld = resolve; });
  const newResponse = new Promise((resolve) => { resolveNew = resolve; });
  context.loadKoshienOnlineState = async ({ exactEventId }) => {
    const snapshot = await (exactEventId === "event-2" ? oldResponse : newResponse);
    if (snapshot?.ok) {
      context.state.activeEventId = exactEventId;
      context.state.event = { id: exactEventId };
    }
    return snapshot;
  };

  const oldSelection = context.selectOnlineKoshienCatalogEvent("event-2");
  context.onlineKoshienSelectionRequest = null;
  context.onlineKoshienSelectionBusy = "";
  context.onlineKoshienCatalog = {
    ...context.onlineKoshienCatalog,
    rows: [{ id: "event-3", league_id: "league-1", name: "次の大会", preset_type: "koshien", status: "open" }],
  };
  const newSelection = context.selectOnlineKoshienCatalogEvent("event-3");

  resolveOld({ ok: false });
  assert.equal(await oldSelection, false);
  assert.equal(context.onlineKoshienSelectionBusy, "event-3");
  assert.deepEqual(alerts, []);

  resolveNew({ ok: true, event: { id: "event-3" } });
  assert.equal(await newSelection, true);
  assert.equal(context.onlineKoshienSelectionBusy, "");
  assert.deepEqual(alerts, []);
});

test("an event outside the current scoped catalog is rejected without a request", async () => {
  const { context, loadCalls } = harness();

  const selected = await context.selectOnlineKoshienCatalogEvent("other-league-event");

  assert.equal(selected, false);
  assert.deepEqual(loadCalls, []);
});

test("production assets expose the club catalog heading with a fresh cache key", () => {
  assert.match(index, /id="homeTournamentHeading"/);
  assert.match(index, /app\.js\?v=20261227-deadline-lifecycle/);
});

test("stale selection errors cannot alert or clear a new selection after a context change", async () => {
  const { context, alerts } = harness();
  let fail;
  context.loadKoshienOnlineState = () => new Promise((_, reject) => { fail = reject; });
  const old = context.selectOnlineKoshienCatalogEvent("event-2");
  context.onlineKoshienSelectionRequest = null;
  context.onlineKoshienSelectionBusy = "event-1";
  fail(new Error("old request"));
  assert.equal(await old, false);
  assert.equal(context.onlineKoshienSelectionBusy, "event-1");
  assert.deepEqual(alerts, []);
});
