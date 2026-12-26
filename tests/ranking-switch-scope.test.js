const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
const start = app.indexOf("function rankingOnlineEventReady()");
const end = app.indexOf("\nfunction renderArchive()", start);
assert.ok(start >= 0 && end > start);

function harness() {
  const local = { id: "local", name: "端末の大会", templateId: "rankingOdds", status: "finalized" };
  const cup = { id: "cup", name: "甲子園", templateId: "koshien", status: "finalized" };
  const cached = { id: "cached", name: "古い大会", templateId: "koshien" };
  const foreign = { id: "foreign", name: "別クラブ", templateId: "rankingOdds" };
  const select = {
    value: "", disabled: false, options: [],
    replaceChildren(...options) { this.options = options; },
    prepend(option) { this.options.unshift(option); },
  };
  const calls = [];
  const context = vm.createContext({
    state: { event: local, activeEventId: "local", events: [cup, local, cached, foreign] },
    rankingLocalReturn: null,
    els: { rankingEventSelect: select, rankingEventNote: {}, scoreboard: {}, insightBand: {}, saveButton: {} },
    onlineWorkspaceMode: true, onlineKoshienLoadState: { status: "ready" }, loadedKoshienOnlineEventId: "cup",
    lastKoshienOnlineLoadUserId: "actor", user: { id: "actor" },
    scopedLocalWorkspace: { ids: new Set(["local"]), conflict: false }, localReady: true,
    scopedLocalWorkspaceReady: () => context.localReady,
    currentAuthUser: () => context.user,
    onlineKoshienCatalogScope: () => context.user ? '["actor","club"]' : "",
    onlineKoshienCatalogView: () => ({ rows: context.user ? [{ id: "cup", name: "甲子園", status: "finalized" }] : [] }),
    baseTemplateId: id => id,
    Option: function Option(text, value) { this.text = text; this.value = value; },
    window: { confirm: () => context.approved },
    approved: true,
    setActiveEvent(id) { calls.push(["local", id]); context.state.event = context.state.events.find(e => e.id === id); context.state.activeEventId = id; },
    render() { context.renderRankingEventOptions(); },
    renderDashboard() {},
    async selectOnlineKoshienCatalogEvent(id) { calls.push(["online", id]); context.state.event = cup; context.state.activeEventId = cup.id; return true; },
  });
  vm.runInContext(app.slice(start, end), context);
  return { context, calls, select, local, cup };
}

test("verified scoped local ranking stays visible with only its own local and club choices", () => {
  const { context: c, select } = harness();
  c.renderRankingEventOptions();
  assert.equal(select.value, "local");
  assert.equal(c.els.scoreboard.hidden, false);
  assert.equal(c.els.saveButton.disabled, false);
  assert.deepEqual(select.options.map(o => o.value).sort(), ["cup", "local"]);
  assert.match(select.options.find(o => o.value === "local").text, /端末内/);
});

test("ranking switches between club and local events without sending a local id online", async () => {
  const { context: c, calls, select } = harness();
  c.renderRankingEventOptions();
  c.approved = false; select.value = "cup"; await c.changeRankingEvent();
  assert.equal(select.value, "local");
  c.approved = true; select.value = "cup"; await c.changeRankingEvent();
  assert.equal(select.value, "cup");
  select.value = "local"; await c.changeRankingEvent();
  assert.equal(select.value, "local");
  assert.deepEqual(calls, [["online", "cup"], ["local", "local"]]);
});

test("unverified local and previously loaded online scores are not offered as current", async () => {
  const { context: c, calls, select, cup } = harness();
  c.localReady = false;
  c.renderRankingEventOptions();
  assert.equal(c.els.scoreboard.hidden, true);
  assert.ok(!select.options.some(o => o.value === "local" || o.value === "foreign" || o.value === "cached"));
  select.value = "foreign"; await c.changeRankingEvent();
  assert.deepEqual(calls, []);
  c.state.event = cup; c.state.activeEventId = cup.id; c.lastKoshienOnlineLoadUserId = "old-actor";
  c.renderRankingEventOptions();
  assert.equal(c.els.scoreboard.hidden, true);
  assert.equal(c.els.saveButton.disabled, true);
  c.user = null; c.renderRankingEventOptions();
  assert.deepEqual(select.options.map(o => o.value), [""]);
});

test("a local id colliding with a club event is not silently replaced by that event", async () => {
  const { context: c, select, calls } = harness();
  c.onlineKoshienCatalogView = () => ({ rows: [{ id: "local", name: "同じIDの甲子園" }] });
  c.renderRankingEventOptions();
  assert.equal(c.els.scoreboard.hidden, true);
  assert.ok(!select.options.some(o => o.value === "local"));
  select.value = "local"; await c.changeRankingEvent();
  assert.deepEqual(calls, []);
});

test("failed online selection does not redisplay a previously selected scoped local score", async () => {
  const { context: c, select } = harness();
  c.selectOnlineKoshienCatalogEvent = async () => { c.onlineKoshienLoadState.status = "error"; return false; };
  c.renderRankingEventOptions();
  select.value = "cup"; await c.changeRankingEvent();
  assert.equal(select.value, "");
  assert.equal(c.els.scoreboard.hidden, true);
  assert.equal(c.els.saveButton.disabled, true);
  assert.ok(select.options.some(o => o.value === "local"));
  select.value = "local"; await c.changeRankingEvent();
  assert.equal(select.value, "local");
  assert.equal(c.els.scoreboard.hidden, false);
});
