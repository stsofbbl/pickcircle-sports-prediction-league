const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");
const start = app.indexOf("function activeClubRecord()");
const end = app.indexOf("\nfunction renderDashboard()", start);
const clubFunctions = app.slice(start, end);

function harness() {
  const clubs = [
    { league_id: "club-1", league_name: "甲子園部", membership_role: "owner", invite_code: "ABCDEF" },
    { league_id: "club-2", league_name: "格闘技部", membership_role: "member", invite_code: null },
  ];
  const savedConfigs = [];
  let reloads = 0;
  let renders = 0;
  let refreshes = 0;
  const storage = new Map();
  const context = {
    console,
    URL,
    URLSearchParams,
    state: { leagueName: clubs[0].league_name, connection: { leagueId: clubs[0].invite_code } },
    clubPathwayState: {
      mode: "", busy: false, message: "", messageKind: "", searchQuery: "", inviteCode: "",
      inviteMatch: null, searchResults: [], renameLeagueId: "", renameName: null,
      myClubs: clubs, myRequests: [], pendingRequests: [],
    },
    onlineLeagueId: clubs[0].league_id,
    onlineKoshienEventId: "event-1",
    loadedKoshienOnlineEventId: "event-1",
    onlineKoshienCatalogSequence: 0,
    onlineKoshienCatalog: { scope: "club-1", rows: [], busy: false, error: "", truncated: false },
    lastKoshienOnlineLoadUserId: "user-1",
    scopedLocalWorkspace: { identity: "user-1/club-1" },
    scopedLocalWorkspaceReady: () => true,
    saveLocalStateOnly: () => true,
    STORAGE_KEY: "yoso-league-state-v1",
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    els: { clubPathwayHosts: [] },
    window: {
      location: { pathname: "/", origin: "https://example.test", reload: () => { reloads += 1; } },
      YosoSupabase: {
        config: () => ({ activeLeagueId: clubs[0].league_id }),
        saveConfig: (value) => savedConfigs.push(value),
      },
      YosoDataService: { league: {} },
    },
    isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => ({ id: "user-1", clubRole: "owner" }),
    clubRoleLabel: (role) => role === "owner" ? "CLUB Owner" : role === "co_owner" || role === "admin" ? "Co-Owner" : "Member",
    normalizeConnectionSettings: (value) => value,
    captureOnlineKoshienScope: () => ({ leagueId: context.onlineLeagueId, configLeagueId: context.onlineLeagueId }),
    isOnlineKoshienScopeCurrent: (scope) => String(scope.leagueId) === String(context.onlineLeagueId),
    invalidateOnlineKoshienScope: () => {
      context.onlineKoshienEventId = "";
      context.loadedKoshienOnlineEventId = "";
    },
    normalizeState: (value) => value,
    createDefaultState: () => ({ leagueName: "新しいクラブ", connection: {}, activeEventId: null, events: null, event: null }),
    escapeHtml: (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
    escapeAttr: (value) => String(value).replaceAll('"', "&quot;"),
    formatDateTime: (value) => value,
    render: () => { renders += 1; },
    refreshClubPathwayData: async () => { refreshes += 1; return true; },
    loadKoshienOnlineState: async () => {},
  };
  vm.runInNewContext(`${clubFunctions}\nthis.clubPathwayMarkup = clubPathwayMarkup; this.handleClubPathwayAction = handleClubPathwayAction;`, context);
  return {
    context,
    clubs,
    storage,
    savedConfigs,
    reloads: () => reloads,
    renders: () => renders,
    refreshes: () => refreshes,
    button: (leagueId) => ({
      dataset: { clubAction: "switch-club", clubLeagueId: leagueId },
      closest: () => ({ querySelector: () => null }),
    }),
  };
}

test("multi-club members see the active club and a switch action", () => {
  const h = harness();
  const markup = h.context.clubPathwayMarkup();

  assert.match(markup, /所属クラブを切り替える/);
  assert.match(markup, /data-club-league-id="club-1" disabled>使用中/);
  assert.match(markup, /data-club-league-id="club-2" >切り替える/);
});

test("switching persists an owned membership and reloads without refreshing old state", async () => {
  const h = harness();

  await h.context.handleClubPathwayAction(h.button("club-2"));

  assert.equal(h.context.onlineLeagueId, "club-2");
  assert.equal(h.context.onlineKoshienEventId, "");
  assert.equal(h.context.loadedKoshienOnlineEventId, "");
  assert.equal(h.savedConfigs.length, 1);
  assert.equal(h.savedConfigs[0].activeLeagueId, "club-2");
  assert.equal(h.savedConfigs[0].inviteCode, "");
  assert.equal(h.context.state.connection.leagueId, "");
  assert.equal(h.storage.size, 0);
  assert.equal(h.reloads(), 1);
  assert.equal(h.refreshes(), 0);
  assert.equal(h.renders(), 1);
});

test("a forged club id is rejected without persistence or reload", async () => {
  const h = harness();

  await h.context.handleClubPathwayAction(h.button("club-forged"));

  assert.equal(h.context.onlineLeagueId, "club-1");
  assert.equal(h.savedConfigs.length, 0);
  assert.equal(h.reloads(), 0);
  assert.equal(h.context.clubPathwayState.messageKind, "error");
  assert.match(h.context.clubPathwayState.message, /切り替え先のクラブを確認できません/);
});

test("old staged club records stay intact and are never promoted to shared storage", async () => {
  const h = harness();
  const key = "yoso-league-state-v1:online:user-1:club-2";
  const target = JSON.stringify({ leagueName: "格闘技部の保存状態", activeEventId: "fight-1" });
  h.storage.set(key, target);
  await h.context.handleClubPathwayAction(h.button("club-2"));
  assert.equal(h.storage.get(key), target);
  assert.equal(h.storage.has(h.context.STORAGE_KEY), false);
  assert.equal(h.reloads(), 1);
});

test("storage failure aborts the switch before changing active club", async () => {
  const h = harness();
  h.context.saveLocalStateOnly = () => false;

  await h.context.handleClubPathwayAction(h.button("club-2"));

  assert.equal(h.context.onlineLeagueId, "club-1");
  assert.equal(h.savedConfigs.length, 0);
  assert.equal(h.reloads(), 0);
  assert.equal(h.context.clubPathwayState.messageKind, "error");
  assert.match(h.context.clubPathwayState.message, /安全に切り替えられませんでした/);
});

test("single-club members do not see the switcher", () => {
  const h = harness();
  h.context.clubPathwayState.myClubs = [h.clubs[0]];

  assert.doesNotMatch(h.context.clubPathwayMarkup(), /所属クラブを切り替える/);
});

test("membership lookup prefers active club id over a stale invite code", async () => {
  const dataService = fs.readFileSync(path.resolve(__dirname, "..", "js", "data-service.js"), "utf8");
  const functionStart = dataService.indexOf("  async function ensureLeagueMembership");
  const functionEnd = dataService.indexOf("\n  async function clubRpc", functionStart);
  const source = dataService.slice(functionStart, functionEnd);
  const queryCalls = [];
  const query = {
    select: () => query,
    eq: (column, value) => { queryCalls.push([column, value]); return query; },
    limit: async () => ({ data: [{ id: "club-2", name: "格闘技部", invite_code: null }] }),
  };
  const context = {
    supabaseClient: async () => ({ from: () => query }),
    config: () => ({ activeLeagueId: "club-2", inviteCode: "STALE1" }),
    window: { YosoSupabase: { sessionUser: async () => ({ id: "user-1" }) } },
    getCurrentMembership: async () => ({ league_id: "club-2", role: "member" }),
  };
  vm.runInNewContext(`${source}\nthis.ensureLeagueMembership = ensureLeagueMembership;`, context);

  const league = await context.ensureLeagueMembership();

  assert.equal(league.id, "club-2");
  assert.deepEqual(queryCalls, [["id", "club-2"]]);
});

test("club switch assets use fresh production cache keys", () => {
  const index = fs.readFileSync(path.resolve(__dirname, "..", "index.html"), "utf8");

  assert.match(index, /styles\.css\?v=20261221-ranking-scope/);
  assert.match(index, /js\/data-service\.js\?v=20261221-review-sync/);
  assert.match(index, /app\.js\?v=20261227-deadline-lifecycle/);
});

test("a club switch cannot overwrite legacy storage or copy server predictions", async () => {
  const h = harness();
  h.context.state.event = { id: "event-1", predictions: { admin: ["private-pick"] } };
  h.storage.set(h.context.STORAGE_KEY, "legacy-data");
  await h.context.handleClubPathwayAction(h.button("club-2"));
  assert.equal(h.storage.get(h.context.STORAGE_KEY), "legacy-data");
  assert.ok(![...h.storage.values()].some(raw => raw.includes("private-pick")));
});
