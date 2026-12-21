const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");
const start = app.indexOf("const CLUB_MEMBERSHIP_RESUME_MIN_INTERVAL_MS");
const functionsStart = app.indexOf("function hasPendingClubMembershipRequest()");
const end = app.indexOf("\nasync function handleClubPathwayAction", functionsStart);
const source = `${app.slice(start, app.indexOf("let pendingKoshienLoadPromise", start))}${app.slice(functionsStart, end)}`;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness({ clubs, requests }) {
  let userId = "user-1";
  let selectedClub = null;
  let loads = 0;
  let renders = 0;
  let pathwayRenders = 0;
  let clubCalls = 0;
  let requestCalls = 0;
  const pathway = {
    message: "Ownerの承認待ちです。",
    messageKind: "",
    myClubs: [],
    myRequests: [{ request_id: "r1", league_id: "club-1", request_status: "pending", league_name: "予想クラブ" }],
    pendingRequests: [],
  };
  const context = {
    console,
    Date,
    document: { visibilityState: "visible" },
    clubPathwayState: pathway,
    onlineLeagueId: "",
    onlineAuthUser: { id: userId, role: "member", clubRole: "member" },
    window: {
      YosoDataService: {
        league: {
          listMyClubs: async () => { clubCalls += 1; return await clubs; },
          listMyJoinRequests: async () => { requestCalls += 1; return await requests; },
        },
      },
    },
    currentAuthUser: () => userId ? { id: userId } : null,
    isSupabaseAuthEnabled: () => true,
    activeClubRecord: () => selectedClub,
    saveActiveClub: (club) => { selectedClub = club; },
    loadKoshienOnlineState: async () => { loads += 1; return { ok: true }; },
    render: () => { renders += 1; },
    renderClubPathways: () => { pathwayRenders += 1; },
  };
  vm.runInNewContext(`${source}\nthis.refreshPendingClubMembershipOnResume = refreshPendingClubMembershipOnResume;`, context);
  return {
    context,
    pathway,
    setUserId: (value) => { userId = value; },
    selectedClub: () => selectedClub,
    loads: () => loads,
    renders: () => renders,
    pathwayRenders: () => pathwayRenders,
    calls: () => ({ clubs: clubCalls, requests: requestCalls }),
  };
}

test("resume confirms an approved first membership and loads the club once", async () => {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: "member" };
  const h = harness({
    clubs: Promise.resolve([club]),
    requests: Promise.resolve([{ request_id: "r1", league_id: "club-1", request_status: "approved", league_name: club.league_name }]),
  });

  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), true);

  assert.equal(h.selectedClub(), club);
  assert.equal(h.loads(), 1);
  assert.equal(h.renders(), 1);
  assert.equal(h.pathway.message, "「予想クラブ」への参加が承認されました。");
  assert.deepEqual(h.calls(), { clubs: 1, requests: 1 });
  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), false);
  assert.deepEqual(h.calls(), { clubs: 1, requests: 1 });
});

test("resume discards a response after the signed-in user changes", async () => {
  const clubs = deferred();
  const requests = deferred();
  const h = harness({ clubs: clubs.promise, requests: requests.promise });
  const refresh = h.context.refreshPendingClubMembershipOnResume();
  h.setUserId("user-2");
  clubs.resolve([{ league_id: "club-1", league_name: "予想クラブ", membership_role: "member" }]);
  requests.resolve([{ request_id: "r1", league_id: "club-1", request_status: "approved", league_name: "予想クラブ" }]);

  assert.equal(await refresh, false);
  assert.equal(h.selectedClub(), null);
  assert.equal(h.loads(), 0);
  assert.equal(h.renders(), 0);
  assert.equal(h.pathway.message, "Ownerの承認待ちです。");
});

test("resume throttles repeated visibility checks while approval is still pending", async () => {
  const h = harness({
    clubs: Promise.resolve([]),
    requests: Promise.resolve([{ request_id: "r1", league_id: "club-1", request_status: "pending", league_name: "予想クラブ" }]),
  });

  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), true);
  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), false);
  assert.deepEqual(h.calls(), { clubs: 1, requests: 1 });
  assert.equal(h.pathwayRenders(), 1);
});

test("resume keeps the pending state when the network check fails", async () => {
  const h = harness({
    clubs: Promise.reject(new Error("offline")),
    requests: Promise.resolve([]),
  });

  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), false);
  assert.equal(h.selectedClub(), null);
  assert.equal(h.loads(), 0);
  assert.equal(h.renders(), 0);
  assert.equal(h.pathwayRenders(), 0);
  assert.equal(h.pathway.message, "Ownerの承認待ちです。");
});

test("resume discards incomplete history and responses racing a manual action", async () => {
  for (const busy of [false, true]) {
    const h = harness({ clubs: [], requests: busy ? [] : [{ request_status: "pending", league_id: "club-1" }] });
    const original = h.pathway.myRequests;
    const refresh = h.context.refreshPendingClubMembershipOnResume();
    h.pathway.busy = busy;
    assert.equal(await refresh, false);
    assert.equal(h.pathway.myRequests, original);
  }
});

test("resume names a newly rejected club, not an older decision", async () => {
  const rejected = { request_id: "r1", league_id: "club-1", request_status: "rejected", league_name: "予想クラブ" };
  const h = harness({ clubs: [], requests: [rejected, { ...rejected, request_id: "old", league_id: "other", league_name: "別クラブ" }] });
  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), true);
  assert.match(h.pathway.message, /「予想クラブ」.*承認されませんでした/);
  assert.doesNotMatch(h.pathway.message, /別クラブ/);
  assert.equal(h.loads(), 0);
});

test("a late resume cannot overwrite a completed manual decision", async () => {
  const requests = deferred();
  const h = harness({ clubs: [], requests: requests.promise });
  const old = h.pathway.myRequests;
  const refresh = h.context.refreshPendingClubMembershipOnResume();
  const manual = [{ ...old[0], request_status: "rejected" }];
  h.pathway.myRequests = manual;
  h.pathway.message = "手動更新の結果";
  requests.resolve(old);
  assert.equal(await refresh, false);
  assert.equal(h.pathway.myRequests, manual);
  assert.equal(h.pathway.message, "手動更新の結果");
});

test("resume rechecks a just-approved membership once and loads its events", async () => {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: "member" };
  const h = harness({ requests: [{ ...club, request_id: "r1", request_status: "approved" }] });
  let reads = 0;
  h.context.window.YosoDataService.league.listMyClubs = async () => ++reads === 1 ? [] : [club];
  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), true);
  assert.equal(reads, 2);
  assert.equal(h.loads(), 1);
  assert.match(h.pathway.message, /「予想クラブ」への参加が承認されました/);
});

test("an unrelated first membership does not turn a rejected application into an approval", async () => {
  const h = harness({
    clubs: [{ league_id: "other", league_name: "別クラブ", membership_role: "member" }],
    requests: [{ league_id: "club-1", request_id: "r1", request_status: "rejected", league_name: "予想クラブ" }],
  });
  assert.equal(await h.context.refreshPendingClubMembershipOnResume(), true);
  assert.match(h.pathway.message, /「予想クラブ」.*承認されませんでした/);
  assert.doesNotMatch(h.pathway.message, /承認されました/);
});
