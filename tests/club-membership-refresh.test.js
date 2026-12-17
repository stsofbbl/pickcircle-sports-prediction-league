const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");
const start = app.indexOf("function activeClubRecord()");
const end = app.indexOf("\nfunction renderDashboard()", start);
const clubFunctions = app.slice(start, end);

function harness({ listMyClubs, listMyJoinRequests, activeLeagueId = "stale-club" }) {
  const savedConfigs = [];
  let onlineLoads = 0;
  const context = {
    console,
    URL,
    URLSearchParams,
    state: { leagueName: "未所属", connection: {} },
    clubPathwayState: {
      mode: "",
      busy: false,
      message: "",
      messageKind: "",
      searchQuery: "",
      inviteCode: "",
      inviteMatch: null,
      searchResults: [],
      renameLeagueId: "",
      renameName: null,
      myClubs: [],
      myRequests: [{ request_id: "r1", league_id: "club-1", request_status: "pending", league_name: "予想クラブ" }],
      pendingRequests: [],
    },
    onlineLeagueId: "",
    onlineKoshienEventId: "",
    onlineKoshienCatalogSequence: 0,
    onlineKoshienCatalog: { scope: "", rows: [], busy: false, error: "", truncated: false },
    onlineAuthUser: { clubRole: "member", role: "member" },
    loadedKoshienOnlineEventId: "",
    lastKoshienOnlineLoadUserId: "",
    els: { clubPathwayHosts: [] },
    window: {
      location: { pathname: "/", origin: "https://example.test" },
      YosoSupabase: {
        config: () => ({ activeLeagueId }),
        saveConfig: (value) => savedConfigs.push(value),
      },
      YosoDataService: {
        league: {
          listMyClubs,
          listMyJoinRequests,
          listPendingJoinRequests: async () => [],
        },
      },
    },
    isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => ({ id: "user-1", clubRole: "member" }),
    normalizeConnectionSettings: (value) => value,
    captureOnlineKoshienScope: () => ({ configLeagueId: activeLeagueId, leagueId: "" }),
    isOnlineKoshienScopeCurrent: () => true,
    invalidateOnlineKoshienScope: () => {},
    refreshOnlineKoshienCatalog: async () => {},
    activateScopedLocalWorkspace: () => false,
    renderAuthState: () => {},
    render: () => {},
    loadKoshienOnlineState: async () => { onlineLoads += 1; },
  };
  vm.runInNewContext(`${clubFunctions}\nthis.handleClubPathwayAction = handleClubPathwayAction;`, context);
  context.refreshOnlineKoshienCatalog = async () => {};
  return {
    context,
    savedConfigs,
    onlineLoads: () => onlineLoads,
    button: {
      dataset: { clubAction: "refresh-membership" },
      closest: () => ({ querySelector: () => null }),
    },
  };
}

test("refreshing an approved first membership selects the club and loads its events", async () => {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: "member", invite_code: "ABCDEF" };
  const h = harness({
    listMyClubs: async () => [club],
    listMyJoinRequests: async () => [{ request_id: "r1", league_id: "club-1", request_status: "approved", league_name: club.league_name }],
  });

  await h.context.handleClubPathwayAction(h.button);

  assert.equal(h.context.onlineLeagueId, club.league_id);
  assert.equal(h.onlineLoads(), 1);
  assert.equal(h.context.clubPathwayState.message, "「予想クラブ」に参加しました。受付中の大会を確認できます。");
  assert.equal(h.context.clubPathwayState.busy, false);
  assert.ok(h.savedConfigs.some((value) => value.activeLeagueId === club.league_id));
});

test("refresh failure stays visible and never claims membership success", async () => {
  const h = harness({
    listMyClubs: async () => { throw new Error("通信に失敗しました"); },
    listMyJoinRequests: async () => [],
  });

  await h.context.handleClubPathwayAction(h.button);

  assert.equal(h.context.onlineLeagueId, "");
  assert.equal(h.onlineLoads(), 0);
  assert.equal(h.context.clubPathwayState.message, "通信に失敗しました");
  assert.equal(h.context.clubPathwayState.messageKind, "error");
});

test("a verified saved membership restores the runtime club after an identity switch", async () => {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: "member", invite_code: "ABCDEF" };
  const h = harness({
    activeLeagueId: club.league_id,
    listMyClubs: async () => [club],
    listMyJoinRequests: async () => [],
  });

  await h.context.handleClubPathwayAction(h.button);

  assert.equal(h.context.onlineLeagueId, club.league_id);
  assert.ok(h.savedConfigs.some((value) => value.activeLeagueId === club.league_id));
});

test("automatic club recovery leaves a retry action when no tournament request starts", async () => {
  const h = harness({
    listMyClubs: async () => [{ league_id: "club-1", league_name: "予想クラブ", membership_role: "member" }],
    listMyJoinRequests: async () => [],
  });
  h.context.onlineKoshienLoadState = { status: "unavailable", reason: "league is not ready" };
  await h.context.refreshClubPathwayData({ renderAfter: false });
  assert.equal(h.onlineLoads(), 0);
  h.context.escapeAttr = h.context.escapeHtml = String;
  const view = h.context.onlineTournamentLoadView();
  assert.equal(view.status, "unavailable");
  assert.match(h.context.onlineTournamentLoadMarkup(view), /data-online-tournament-retry/);
});

test("a lost receipt followed by first membership loads the newly joined club once", async () => {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: "member" };
  const h = harness({
    listMyClubs: async () => [club],
    listMyJoinRequests: async () => [{ ...club, request_status: "approved", request_id: "r1" }],
  });
  h.context.window.YosoDataService.league.requestJoin = async () => { throw Error("offline"); };
  Object.assign(h.context.clubPathwayState, { myRequests: [], searchResults: [club] });
  h.button.dataset = { clubAction: "request", clubLeagueId: club.league_id };
  await h.context.handleClubPathwayAction(h.button);
  assert.equal(h.onlineLoads(), 1);
  assert.equal(h.context.onlineLeagueId, club.league_id);
  assert.match(h.context.clubPathwayState.message, /参加中/);
});
