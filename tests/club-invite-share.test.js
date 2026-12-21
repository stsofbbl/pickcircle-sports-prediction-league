const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");
const start = app.indexOf("function activeClubRecord()");
const end = app.indexOf("\nfunction renderDashboard()", start);

function harness({ role = "owner", code = "ABCDEF", share, canShare, copy, userId = "user-1" } = {}) {
  const club = { league_id: "club-1", league_name: "予想クラブ", membership_role: role, invite_code: code };
  const host = { dataset: { clubPathwayContext: "home" }, innerHTML: "" };
  const shares = [];
  const copies = [];
  const prompts = [];
  let user = userId ? { id: userId, clubRole: role } : null;
  const context = {
    URL, URLSearchParams, console,
    onlineLeagueId: club.league_id,
    clubPathwayState: {
      mode: "", busy: false, message: "", messageKind: "", searchQuery: "", inviteCode: "",
      inviteMatch: null, searchResults: [], renameLeagueId: "", renameName: null,
      myClubs: [club], myClubsViewerId: userId, myRequests: [], pendingRequests: [],
    },
    els: { clubPathwayHosts: [host] },
    window: {
      location: { pathname: "/app/", origin: "https://example.test", search: "?secret=test", hash: "#settings" },
      YosoSupabase: { config: () => ({ activeLeagueId: club.league_id }) },
      prompt: (message, url) => prompts.push(url),
    },
    navigator: {
      ...(share ? { share: (payload) => { shares.push(payload); return share(payload); } } : {}),
      ...(canShare ? { canShare } : {}),
      clipboard: { writeText: (url) => { copies.push(url); return copy ? copy(url) : Promise.resolve(); } },
    },
    isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => user,
    onlineAuthUser: user,
    renderAccountRole: () => {},
    activateScopedLocalWorkspace: () => false,
    captureOnlineKoshienScope: () => ({
      userId: String(user?.id || ""), configLeagueId: context.onlineLeagueId, leagueId: context.onlineLeagueId,
    }),
    isOnlineKoshienScopeCurrent: (scope) => scope.userId === String(user?.id || "")
      && scope.leagueId === context.onlineLeagueId,
    clubRoleLabel: (value) => value,
    escapeHtml: (value) => String(value),
    escapeAttr: (value) => String(value),
    render: () => {},
  };
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(app.slice(start, end), context);
  context.refreshOnlineKoshienCatalog = async () => {};
  const click = (action, leagueId = club.league_id) => context.handleClubPathwayAction({
    dataset: { clubAction: action, clubLeagueId: leagueId },
    closest: () => ({ querySelector: () => null }),
  });
  return { context, club, shares, copies, prompts, click, setUser: (next) => { user = next; },
    markup: () => context.clubPathwayMarkup() };
}

test("on a supported phone an Owner can share the current invitation without copying or including page parameters", async () => {
  const h = harness({ share: async () => {}, canShare: () => true });
  assert.match(h.markup(), /data-club-action="share-invite"/);
  assert.match(h.markup(), /data-club-action="copy-invite"/);
  await h.click("share-invite");
  assert.equal(h.shares.length, 1);
  assert.equal(h.shares[0].url, "https://example.test/app/?joinCode=ABCDEF");
  assert.equal(h.shares[0].title, "YOSO クラブ招待");
  assert.deepEqual(h.copies, []);
  assert.deepEqual(h.prompts, []);
});

test("unsupported browsers keep ordinary copy and do not offer native share", async () => {
  const h = harness();
  assert.doesNotMatch(h.markup(), /data-club-action="share-invite"/);
  assert.match(h.markup(), /data-club-action="copy-invite"/);
  await h.click("copy-invite");
  assert.deepEqual(h.copies, ["https://example.test/app/?joinCode=ABCDEF"]);
  assert.match(h.context.clubPathwayState.message, /コピーしました/);
  const unavailable = harness({ share: async () => {}, canShare: () => false });
  assert.doesNotMatch(unavailable.markup(), /data-club-action="share-invite"/);
});

test("canceling the OS share sheet never copies or prompts or claims a successful send", async () => {
  const h = harness({ share: async () => { throw Object.assign(new Error("cancel"), { name: "AbortError" }); } });
  await h.click("share-invite");
  assert.equal(h.context.clubPathwayState.message, "");
  assert.deepEqual(h.copies, []);
  assert.deepEqual(h.prompts, []);
});

test("a rejected native share leaves a clear copy alternative, without automatically copying", async () => {
  const h = harness({ share: async () => { throw new Error("not supported"); } });
  await h.click("share-invite");
  assert.equal(h.context.clubPathwayState.messageKind, "error");
  assert.match(h.context.clubPathwayState.message, /招待リンクをコピー/);
  assert.deepEqual(h.copies, []);
  assert.deepEqual(h.prompts, []);
});

test("members, logged-out users, invalid codes and stale club buttons cannot share or copy", async () => {
  for (const options of [{ role: "member" }, { code: "invalid&secret" }, { userId: "" }]) {
    const h = harness({ ...options, share: async () => {} });
    assert.doesNotMatch(h.markup(), /data-club-action="(?:share|copy)-invite"/);
    await h.click("share-invite");
    await h.click("copy-invite");
    assert.deepEqual(h.shares, []);
    assert.deepEqual(h.copies, []);
  }
  const h = harness({ share: async () => {} });
  await h.click("share-invite", "old-club");
  await h.click("copy-invite", "old-club");
  assert.deepEqual(h.shares, []);
  assert.deepEqual(h.copies, []);
});

test("a delayed share or copy failure cannot display old-club feedback or a fallback link after account change", async () => {
  for (const action of ["share-invite", "copy-invite"]) {
    let reject;
    const wait = new Promise((_, fail) => { reject = fail; });
    const h = harness({ share: () => wait, copy: () => wait });
    const pending = h.click(action);
    h.setUser({ id: "user-2", clubRole: "owner" });
    reject(new Error("denied"));
    await pending;
    assert.equal(h.context.clubPathwayState.message, "");
    assert.deepEqual(h.prompts, []);
  }
});

test("Co-Owner can share, and failed copy uses the current invitation only", async () => {
  const h = harness({ role: "co_owner", share: async () => {}, copy: async () => { throw new Error("clipboard denied"); } });
  assert.match(h.markup(), /data-club-action="share-invite"/);
  await h.click("share-invite");
  assert.equal(h.shares.length, 1);
  await h.click("copy-invite");
  assert.deepEqual(h.prompts, ["https://example.test/app/?joinCode=ABCDEF"]);
});

test("a busy club pathway never launches a share sheet or clipboard write", async () => {
  const h = harness({ share: async () => {} });
  h.context.clubPathwayState.busy = true;
  await h.click("share-invite");
  await h.click("copy-invite");
  assert.deepEqual(h.shares, []);
  assert.deepEqual(h.copies, []);
});

test("a newly authenticated account cannot use the previous account's cached invitation", async () => {
  const h = harness({ share: async () => {} });
  h.setUser({ id: "user-2", clubRole: "owner" });
  assert.doesNotMatch(h.markup(), /data-club-action="(?:share|copy)-invite"|招待コード: ABCDEF/);
  await h.click("share-invite");
  await h.click("copy-invite");
  assert.deepEqual(h.shares, []);
  assert.deepEqual(h.copies, []);
});

test("a club response requested by another user cannot authorize an invitation", async () => {
  const h = harness({ share: async () => {} });
  let resolve;
  const wait = new Promise((done) => { resolve = done; });
  h.context.window.YosoDataService = { league: { listMyClubs: () => wait } };
  const refresh = h.context.refreshClubPathwayData();
  h.setUser({ id: "user-2", clubRole: "owner" });
  resolve([h.club]);
  assert.equal(await refresh, false);
  assert.doesNotMatch(h.markup(), /data-club-action="(?:share|copy)-invite"|招待コード: ABCDEF/);
});

function joinHarness(requestJoin) {
  const h = harness({ role: "member" });
  const c = h.context;
  const destination = { league_id: "club-2", league_name: "招待先" };
  Object.assign(c.clubPathwayState, { mode: "join", inviteCode: "JOIN42", inviteMatch: destination });
  c.clubEntryFields = { mode: "join", inviteCode: "JOIN42" };
  c.CLUB_INVITATION_KEY = "invite";
  let saved = JSON.stringify({ code: "JOIN42" });
  c.localStorage = { getItem: () => saved, removeItem: () => { saved = null; } };
  c.window.location.href = "https://example.test/app/?lang=ja&joinCode=JOIN42#home";
  c.window.history = { replaceState: (_, title, url) => { c.window.location.href = String(url); } };
  c.window.YosoDataService = { league: {
    requestJoin, listMyClubs: async () => [h.club], listMyJoinRequests: async () => [],
  } };
  return { ...h, destination, saved: () => saved, request: () => h.click("request", destination.league_id) };
}

const receipt = { request_id: "request-2", request_status: "pending", league_name: "招待先" };

test("a missing join service or unconfirmed receipt keeps the invitation available", async () => {
  for (const service of [undefined, async () => null, async () => ({}), async () => ({ ...receipt, request_status: "rejected" })]) {
    const h = joinHarness(service);
    await h.request();
    assert.equal(h.context.clubPathwayState.messageKind, "error");
    assert.doesNotMatch(h.markup(), /参加申請しました/);
    assert.match(h.markup(), /JOIN42/);
    assert.ok(h.saved());
  }
});

test("double-tapping join sends one request and consumes the confirmed link without removing unrelated URL state", async () => {
  let sends = 0;
  const h = joinHarness(async () => { sends++; return receipt; });
  await Promise.all([h.request(), h.request()]);
  assert.equal(sends, 1);
  assert.match(h.markup(), /参加申請しました/);
  assert.equal(h.saved(), null);
  assert.equal(h.context.clubEntryFields.inviteCode, "");
  assert.equal(h.context.window.location.href, "https://example.test/app/?lang=ja#home");
});

test("late join completion cannot consume another user's invitation or display a success", async () => {
  for (const result of [() => receipt, () => { throw Error("previous user error"); }]) {
    const h = joinHarness(async () => result());
    const pending = h.request();
    h.setUser({ id: "other", clubRole: "member" });
    h.context.clubPathwayState = { ...h.context.clubPathwayState, busy: false, message: "new form" };
    await pending;
    assert.equal(h.context.clubPathwayState.message, "new form");
    assert.ok(h.saved());
  }
});

test("already joined and pending clubs offer no second application from search or invite", async () => {
  const h = joinHarness(async () => receipt);
  h.context.clubPathwayState.myRequests = [{ ...h.destination, request_status: "pending" }];
  h.context.clubPathwayState.searchResults = [h.club];
  assert.doesNotMatch(h.markup(), /data-club-action="request"/);
  assert.match(h.markup(), /承認待ち/);
  assert.match(h.markup(), /参加中/);
});

test("consuming a link leaves another tab's newer stored invitation intact", async () => {
  const h = joinHarness(async () => receipt);
  h.context.localStorage.getItem = () => JSON.stringify({ code: "NEXT42" });
  await h.request();
  assert.ok(h.saved());
  assert.match(h.markup(), /参加申請しました/);
});

test("a delayed invitation lookup cannot clear the next account's form or busy state", async () => {
  const h = joinHarness(async () => receipt);
  const c = h.context;
  c.window.YosoDataService.league.lookupClubInvite = async () => h.destination;
  const pending = h.click("lookup-invite");
  h.setUser({ id: "other" });
  c.clubPathwayState = { ...c.clubPathwayState, message: "new form", inviteMatch: null, busy: true };
  await pending;
  assert.equal(c.clubPathwayState.busy, true);
  assert.equal(c.clubPathwayState.message, "new form");
  assert.equal(c.clubPathwayState.inviteMatch, null);
});

function reviewHarness(response) {
  const h = harness();
  const c = h.context;
  c.formatDateTime = String;
  c.clubPathwayState.pendingRequests = [{ request_id: "r1", requester_id: "p1", league_id: "club-1" }];
  c.window.YosoDataService = { league: {
    reviewJoinRequest: response && (async () => response),
    listMyClubs: async () => [h.club], listPendingJoinRequests: async () => [],
  } };
  return { ...h, review: (approve) => c.handleClubPathwayAction({
    dataset: { clubAction: "review", clubRequestId: "r1", clubApprove: String(approve) },
    closest: () => null,
  }) };
}

test("club review requires a matching request, club, applicant and decision", async () => {
  const ok = { league_id: "club-1", requester_id: "p1", request_id: "r1", request_status: "approved" };
  for (const response of [null, {}, { ...ok, request_id: "other" }, { ...ok, requester_id: "other" },
    { ...ok, league_id: "other" }, { ...ok, request_status: "rejected" }]) {
    const h = reviewHarness(response);
    await h.review(true);
    assert.equal(h.context.clubPathwayState.messageKind, "error");
    assert.doesNotMatch(h.markup(), /承認しました/);
  }
  for (const approve of [true, false]) {
    const h = reviewHarness({ ...ok, request_status: approve ? "approved" : "rejected" });
    await h.review(approve);
    assert.match(h.markup(), approve ? /承認しました/ : /拒否しました/);
  }
});

test("a failed invite lookup clears the previous destination before accepting a request", async () => {
  let sent = false;
  const h = joinHarness(async () => { sent = true; return receipt; });
  h.context.window.YosoDataService.league.lookupClubInvite = async () => { throw Error("offline"); };
  await h.context.handleClubPathwayAction({
    dataset: { clubAction: "lookup-invite" },
    closest: () => ({ querySelector: () => ({ value: "OTHER4" }) }),
  });
  assert.equal(h.context.clubPathwayState.inviteMatch, null);
  await h.request();
  assert.equal(sent, false);
  assert.ok(h.saved());
});

test("admin review cannot act on a request from another club", async () => {
  const h = reviewHarness(null);
  const c = h.context;
  let sends = 0;
  c.window.YosoDataService.league.reviewJoinRequest = async () => { sends++; };
  c.clubPathwayState.pendingRequests[0].league_id = "other-club";
  await h.review(true);
  assert.equal(sends, 0);
});

test("pending reviews belong only to the active club, even after a failed refresh", async () => {
  const h = reviewHarness(null);
  const c = h.context;
  const second = { ...h.club, league_id: "club-2", league_name: "新クラブ" };
  c.clubPathwayState.myClubs.push(second);
  c.onlineLeagueId = second.league_id;
  assert.doesNotMatch(h.markup(), /data-club-action="review"/);
  const league = c.window.YosoDataService.league;
  league.listMyClubs = async () => [h.club, second];
  league.listPendingJoinRequests = async () => { throw Error("offline"); };
  assert.equal(await c.refreshClubPathwayData(), false);
  assert.equal(c.clubPathwayState.pendingRequests.length, 0);
  league.listPendingJoinRequests = async () => [{ request_id: "r2", requester_id: "p2" }];
  assert.equal(await c.refreshClubPathwayData(), true);
  assert.match(h.markup(), /data-club-request-id="r2"/);
  assert.equal(c.clubPathwayState.pendingRequests[0].league_id, "club-2");
  c.onlineLeagueId = h.club.league_id;
  assert.doesNotMatch(h.markup(), /data-club-action="review"/);
});

test("a search application keeps the unrelated pending link", async () => {
  const h = joinHarness(async () => receipt);
  const c = h.context;
  c.clubPathwayState.inviteMatch = null;
  c.clubPathwayState.searchResults = [h.destination];
  await h.request();
  assert.match(h.markup(), /参加申請しました/);
  assert.ok(h.saved());
  assert.equal(c.clubEntryFields.inviteCode, "JOIN42");
});

function historyHarness(status, requestJoin = async () => {
  throw Object.assign(new Error("join request is already pending"), { code: "23505" });
}) {
  const h = joinHarness(requestJoin);
  const league = h.context.window.YosoDataService.league;
  const history = { ...h.destination, request_id: "history", request_status: status };
  league.listMyJoinRequests = async () => [history];
  return { ...h, league, history };
}

test("a prior rejection or old approval is not a pending application or current membership", async () => {
  for (const [status, label] of [["rejected", "前回の申請は承認されませんでした"], ["approved", "過去に承認"]]) {
    const h = historyHarness(status);
    await h.request();
    assert.ok(h.markup().includes(label));
    assert.match(h.markup(), /管理者/);
    let sends = 0;
    h.league.requestJoin = async () => { sends++; return receipt; };
    await h.request();
    assert.equal(sends, 0);
    assert.doesNotMatch(h.markup(), /already pending|承認待ち|参加申請しました|data-club-action="request"/);
    assert.match(h.markup(), /状況を更新/);
    assert.ok(h.saved());
  }
});

test("a lost response resolves only from a matching pending receipt without posting twice", async () => {
  let sent = 0;
  const h = historyHarness("pending", async () => { sent++; throw Error("lost response"); });
  await h.request();
  assert.equal(sent, 1);
  assert.match(h.markup(), /承認待ち/);
  assert.doesNotMatch(h.markup(), /lost response|参加申請しました|data-club-action="request"/);
  assert.equal(h.context.clubPathwayState.messageKind, "");
  assert.ok(h.saved());
});

test("a duplicate against active membership reports membership, not pending", async () => {
  const h = historyHarness("approved");
  h.league.listMyClubs = async () => [h.club, { ...h.destination, membership_role: "member" }];
  await h.request();
  assert.match(h.context.clubPathwayState.message, /参加中/);
  assert.doesNotMatch(h.markup(), /already pending|承認待ち|過去に承認/);
});

test("an unrelated, malformed or unreadable history cannot confirm a failed application", async () => {
  for (const read of [async () => [{ league_id: "elsewhere", request_id: "other", request_status: "pending" }],
    async () => [{ league_id: "club-2", request_status: "pending" }],
    async () => { throw Error("unavailable"); }, undefined]) {
    const h = historyHarness("pending");
    h.league.listMyJoinRequests = read;
    await h.request();
    assert.match(h.context.clubPathwayState.message, /確認できません/);
    assert.doesNotMatch(h.context.clubPathwayState.message, /already pending|承認待ち|参加申請しました/);
    assert.ok(h.saved());
  }
});

test("an account change while reconciling an application discards the previous outcome", async () => {
  const h = historyHarness("pending");
  h.league.listMyJoinRequests = async () => {
    h.setUser({ id: "other" });
    h.context.clubPathwayState = { ...h.context.clubPathwayState, busy: true, message: "new account" };
    return [h.history];
  };
  await h.request();
  assert.equal(h.context.clubPathwayState.message, "new account");
  assert.equal(h.context.clubPathwayState.busy, true);
  assert.ok(h.saved());
});

test("checking blocked history ignores pending requests for other clubs and tracks new decisions", async () => {
  const h = historyHarness("rejected");
  await h.request();
  h.league.listMyJoinRequests = async () => [h.history, {
    league_id: "elsewhere", request_status: "pending", request_id: "other",
  }];
  await h.click("refresh-membership", h.destination.league_id);
  assert.match(h.context.clubPathwayState.message, /管理者/);
  h.league.listMyJoinRequests = async () => [{ ...h.history, request_id: "new", request_status: "pending" }];
  await h.click("refresh-membership", h.destination.league_id);
  assert.match(h.context.clubPathwayState.message, /承認待ち/);
  assert.doesNotMatch(h.markup(), /前回の申請|data-club-action="request"/);
});

test("scoped decisions hide archived approval and verify the exact receipt", async () => {
  for (const reviewable of [false, true]) for (const approve of [false, true]) {
    for (const key of ["match", "wrong", null]) {
      const h = reviewHarness(null);
      const c = h.context;
      const pending = { league_id: "club-1", request_id: "r1", requester_display_name: "退会済み", review_key: "match", reviewable };
      c.clubPathwayState.pendingRequests = [pending];
      const league = c.window.YosoDataService.league;
      league.scopedReviews = true;
      const calls = [];
      league.reviewJoinRequest = async args => {
        calls.push({ ...args });
        return { league_id: "club-1", request_id: "r1", review_key: key, request_status: approve ? "approved" : "rejected" };
      };
      assert.equal(h.markup().includes('data-club-approve="true"'), reviewable);
      assert.ok(h.markup().includes('data-club-approve="false"'));
      await h.review(approve);
      const expected = { requestId: "r1", leagueId: "club-1", reviewKey: "match", approve };
      assert.deepEqual(calls, reviewable || !approve ? [expected] : []);
      assert.equal(/承認しました|拒否しました/.test(h.markup()), (reviewable || !approve) && key === "match");
    }
  }
});

test("a lost review reads once, ignores stale contexts and never attributes another tab's action", async () => {
  for (const [mode, expected, expectedReads] of [
    ["other-tab", "現在の審査記録は拒否です。", 1],
    ["other-club", "error", 1], ["pending", "error", 1],
    ["switch-user", "updated", 1], ["switch-club", "updated", 1], ["demoted", "updated", 1],
    ["mismatch", "error", 0], ["legacy", "error", 0],
  ]) {
    const h = reviewHarness(null);
    const c = h.context;
    const state = c.clubPathwayState;
    const league = c.window.YosoDataService.league;
    const row = state.pendingRequests[0];
    Object.assign(row, { review_key: "match", reviewable: true });
    league.scopedReviews = mode !== "legacy";
    let writes = 0, reads = 0;
    league.reviewJoinRequest = async () => {
      writes++;
      if (mode === "mismatch") return { ...row, review_key: "wrong", request_status: "approved" };
      throw Error("offline");
    };
    league.reviewRecord = async () => {
      reads++;
      if (mode === "switch-user") h.setUser({ id: "other" });
      if (mode === "switch-club") {
        state.myClubs.push({ ...h.club, league_id: "club-2" });
        c.onlineLeagueId = "club-2";
      }
      if (mode === "demoted") h.club.membership_role = "member";
      if (mode.startsWith("switch") || mode === "demoted") state.message = "updated";
      return { request_id: "r1", league_id: mode === "other-club" ? "club-2" : "club-1",
        status: mode === "pending" ? "pending" : "rejected" };
    };
    await h.review(true);
    assert.equal(writes, 1);
    assert.equal(reads, expectedReads, mode);
    assert.doesNotMatch(state.message, /承認しました|拒否しました/);
    if (expected === "error") assert.equal(state.messageKind, "error", mode);
    else assert.equal(state.message, expected, mode);
  }
});

test("an uncertain review hides server details and retires only that application until refresh", async () => {
  for (const approve of [true, false]) for (const failure of ["offline", "42501", "PGRST202", "wrong-receipt"]) {
    const h = reviewHarness(null);
    const state = h.context.clubPathwayState;
    const league = h.context.window.YosoDataService.league;
    const [pending] = state.pendingRequests;
    const other = { ...pending, request_id: "r2", requester_id: "p2" };
    state.pendingRequests.push(other);
    let writes = 0;
    league.reviewJoinRequest = async () => {
      writes++;
      // A membership refresh may have rebuilt the same pending row.
      state.pendingRequests = state.pendingRequests.map(row => ({ ...row }));
      if (failure === "wrong-receipt") return other;
      throw Object.assign(Error("internal-fixture-detail"), { code: failure });
    };
    await h.review(approve);
    assert.equal(state.messageKind, "error");
    assert.match(h.markup(), /再読み込み/);
    assert.doesNotMatch(h.markup(), /internal-fixture-detail|承認しました|拒否しました|data-club-request-id="r1"/);
    assert.match(h.markup(), /data-club-request-id="r2"/);
    await h.review(!approve);
    assert.equal(writes, 1);
    league.listPendingJoinRequests = async () => [pending, other];
    assert.equal(await h.context.refreshClubPathwayData(), true);
    assert.match(h.markup(), /data-club-request-id="r1"/);
    assert.equal(writes, 1);
  }
});

test("a late review error cannot change another account or club's feedback", async () => {
  for (const switchAccount of [true, false]) {
    const h = reviewHarness(null);
    const c = h.context;
    c.window.YosoDataService.league.reviewJoinRequest = async () => {
      if (switchAccount) h.setUser({ id: "other" });
      else {
        c.clubPathwayState.myClubs.push({ ...h.club, league_id: "club-2" });
        c.onlineLeagueId = "club-2";
      }
      c.clubPathwayState.message = "new screen";
      throw Error("internal-fixture-detail");
    };
    await h.review(true);
    assert.equal(c.clubPathwayState.message, "new screen");
    assert.equal(c.clubPathwayState.pendingRequests.length, 1);
  }
});

test("a list started before the review error cannot restore a stale button", async () => {
  const h = reviewHarness(null);
  const c = h.context;
  const league = c.window.YosoDataService.league;
  const [row] = c.clubPathwayState.pendingRequests;
  const other = { ...row, request_id: "r2", requester_id: "p2" };
  c.clubPathwayState.pendingRequests.push(other);
  let finishList, staleList, writes = 0;
  league.listPendingJoinRequests = () => new Promise(resolve => { finishList = resolve; });
  league.reviewJoinRequest = async () => {
    writes++;
    staleList = c.refreshClubPathwayData();
    throw Error("offline");
  };
  await h.review(true);
  finishList([row, other]);
  await staleList;
  assert.match(h.markup(), /data-club-request-id="r2"/);
  assert.doesNotMatch(h.markup(), /data-club-request-id="r1"/);
  await h.review(false);
  assert.equal(writes, 1);
  league.listPendingJoinRequests = async () => [row];
  assert.equal(await c.refreshClubPathwayData(), true);
  assert.match(h.markup(), /data-club-request-id="r1"/);
});

test("scoped review reconciles a refreshed row once and rejects a late queue during the read", async () => {
  for (const rotate of [false, true]) {
    const h = reviewHarness(null);
    const c = h.context;
    const state = c.clubPathwayState;
    const league = c.window.YosoDataService.league;
    league.scopedReviews = true;
    const row = { league_id: "club-1", request_id: "r1", review_key: "first", reviewable: true };
    const other = { ...row, request_id: "r2", review_key: "other" };
    state.pendingRequests = [row, other];
    let writes = 0, reads = 0, stale, finish;
    league.listPendingJoinRequests = async () => [row, other];
    league.reviewJoinRequest = async () => {
      writes++;
      await c.refreshClubPathwayData();
      throw Error("offline");
    };
    league.reviewRecord = async () => {
      reads++;
      if (rotate) {
        league.listPendingJoinRequests = async () => [{ ...row, review_key: "rotated" }, other];
        await c.refreshClubPathwayData();
      } else {
        league.listPendingJoinRequests = () => new Promise(resolve => { finish = resolve; });
        stale = c.refreshClubPathwayData();
      }
      return { request_id: "r1", league_id: "club-1", status: "approved" };
    };
    await h.review(true);
    assert.equal(writes, 1);
    assert.equal(reads, 1);
    if (rotate) {
      assert.equal(state.pendingRequests[0].review_key, "rotated");
      assert.doesNotMatch(state.message, /承認です|承認しました/);
    } else {
      finish([row, other]);
      await stale;
      assert.equal(state.message, "現在の審査記録は承認です。");
      assert.doesNotMatch(h.markup(), /data-club-request-id="r1"/);
    }
    assert.match(h.markup(), /data-club-request-id="r2"/);
  }
});

test("an already removed row can still confirm the decision for its current administrator", async () => {
  const h = reviewHarness(null);
  const state = h.context.clubPathwayState;
  const [pending] = state.pendingRequests;
  h.context.window.YosoDataService.league.reviewJoinRequest = async () => {
    await h.context.refreshClubPathwayData();
    return { ...pending, request_status: "approved" };
  };
  await h.review(true);
  assert.match(state.message, /承認しました/);
  assert.equal(state.pendingRequests.length, 0);
});

test("review refresh hides internal details and retires controls on any failed list", async () => {
  for (const method of ["listMyClubs", "listMyJoinRequests", "listPendingJoinRequests", "malformed"]) {
    const h = reviewHarness(null);
    const league = h.context.window.YosoDataService.league;
    if (method === "malformed") league.listPendingJoinRequests = async () => ({});
    else league[method] = async () => { throw Error("internal-fixture-detail"); };
    assert.equal(await h.context.refreshClubPathwayData(), false);
    assert.equal(h.context.clubPathwayState.pendingRequests.length, 0);
    assert.match(h.context.clubPathwayState.message, /再読み込み/);
    assert.doesNotMatch(h.markup(), /internal-fixture-detail|pending\.map|data-club-action="review"/);
  }
});

test("a superseded review list cannot restore admin access or clear the latest queue", async () => {
  for (const late of ["membership", "pending", "error"]) {
    const h = reviewHarness(null);
    const c = h.context;
    const league = c.window.YosoDataService.league;
    const [old] = c.clubPathwayState.pendingRequests;
    const fresh = { ...old, request_id: "r2", requester_id: "p2" };
    const delayed = Promise.withResolvers();
    const started = Promise.withResolvers();
    const method = late === "membership" ? "listMyClubs" : "listPendingJoinRequests";
    league[method] = () => {
      started.resolve();
      return delayed.promise;
    };
    const earlier = c.refreshClubPathwayData();
    await started.promise;
    league.listMyClubs = async () => [late === "membership" ? { ...h.club, membership_role: "member" } : h.club];
    league.listPendingJoinRequests = async () => [fresh];
    assert.equal(await c.refreshClubPathwayData(), true);
    if (late === "error") delayed.reject(Error("internal-fixture-detail"));
    else delayed.resolve(late === "membership" ? [h.club] : [old]);
    assert.equal(await earlier, false);
    assert.equal(c.clubPathwayState.message, "");
    assert.doesNotMatch(h.markup(), /data-club-request-id="r1"/);
    if (late === "membership") assert.equal(c.activeClubRecord().membership_role, "member");
    else assert.match(h.markup(), /data-club-request-id="r2"/);
  }
});

test("a review receipt after loss of administrator rights does not announce the decision", async () => {
  const h = reviewHarness(null);
  const c = h.context;
  const league = c.window.YosoDataService.league;
  const [row] = c.clubPathwayState.pendingRequests;
  league.listMyClubs = async () => [{ ...h.club, membership_role: "member" }];
  league.reviewJoinRequest = async () => {
    await c.refreshClubPathwayData();
    return { ...row, request_status: "approved" };
  };
  await h.review(true);
  assert.equal(c.activeClubRecord().membership_role, "member");
  assert.doesNotMatch(h.markup(), /承認しました|data-club-action="review"/);
});

test("incomplete, conflicting or cross-club pending rows leave no review buttons", async () => {
  const row = { request_id: "r1", requester_id: "p1" };
  for (const invalid of [null, {}, { ...row, request_id: " " }, { ...row, requester_id: "" },
    { ...row, requester_id: "p2" }, { ...row, request_id: "r2", league_id: "club-2" }]) {
    const h = reviewHarness(null);
    h.context.window.YosoDataService.league.listPendingJoinRequests = async () => [row, invalid];
    assert.equal(await h.context.refreshClubPathwayData(), false);
    assert.match(h.markup(), /再読み込み/);
    assert.doesNotMatch(h.markup(), /data-club-action="review"/);
  }
});

test("a late list for the previous club cannot clear the current club or replace its feedback", async () => {
  for (const earlySwitch of [true, false]) {
    const h = reviewHarness(null);
    const c = h.context;
    const state = c.clubPathwayState;
    const second = { ...h.club, league_id: "club-2" };
    state.myClubs.push(second);
    const league = c.window.YosoDataService.league;
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    league.listMyClubs = async () => [h.club, second];
    league[earlySwitch ? "listMyClubs" : "listPendingJoinRequests"] = () => {
      started.resolve();
      return delayed.promise;
    };
    const refresh = c.refreshClubPathwayData();
    await started.promise;
    c.onlineLeagueId = second.league_id;
    state.pendingRequests = [{ league_id: second.league_id, request_id: "r2", requester_id: "p2" }];
    state.message = "new club";
    if (earlySwitch) delayed.resolve([h.club]);
    else delayed.reject(Error("offline"));
    assert.equal(await refresh, false);
    assert.equal(state.message, "new club");
    assert.match(h.markup(), /data-club-request-id="r2"/);
  }
});

function resumeReviewHarness() {
  const h = reviewHarness(null);
  const c = h.context;
  const state = c.clubPathwayState;
  state.myRequests = [{ request_id: "out", request_status: "pending", league_id: "other" }];
  Object.assign(c, { document: { visibilityState: "visible" }, clubMembershipResumeRefresh: null,
    lastClubMembershipResumeRefreshUserId: "", lastClubMembershipResumeRefreshAt: 0 });
  const league = c.window.YosoDataService.league;
  league.listMyJoinRequests = async () => [...state.myRequests];
  return { club: h.club, c, state, league };
}

test("a late resume cannot switch back to the previous club", async () => {
  const { club, c, state, league } = resumeReviewHarness();
  const delayed = Promise.withResolvers();
  league.listMyClubs = () => delayed.promise;
  const earlier = c.refreshPendingClubMembershipOnResume();
  state.myClubs.push({ ...club, league_id: "club-2" });
  c.onlineLeagueId = "club-2";
  delayed.resolve([club]);
  assert.equal(await earlier, false);
  assert.equal(c.activeClubRecord().league_id, "club-2");
});

test("a resume membership check and a full refresh respect the newer revocation", async () => {
  for (const resumeFirst of [false, true]) for (const oldFinishesFirst of [false, true]) {
    const { club, c, state, league } = resumeReviewHarness();
    const delayed = Promise.withResolvers();
    league.listMyClubs = () => delayed.promise;
    const earlier = resumeFirst ? c.refreshPendingClubMembershipOnResume() : c.refreshClubPathwayData();
    const latest = Promise.withResolvers();
    league.listMyClubs = () => latest.promise;
    const newer = resumeFirst ? c.refreshClubPathwayData() : c.refreshPendingClubMembershipOnResume();
    const finishOld = async () => {
      delayed.resolve([club]);
      assert.equal(await earlier, false);
    };
    if (oldFinishesFirst) await finishOld();
    latest.resolve([{ ...club, membership_role: "member" }]);
    assert.equal(await newer, true);
    if (!oldFinishesFirst) await finishOld();
    assert.equal(c.activeClubRecord().membership_role, "member");
    assert.equal(c.onlineAuthUser.role, "member");
    assert.equal(c.onlineAuthUser.clubRole, "member");
    assert.equal(state.pendingRequests.length, 0);
  }
});

test("a failed history read cannot preserve owner rights after a change to co-owner", async () => {
  const { club, c, state, league } = resumeReviewHarness();
  league.listMyClubs = async () => [{ ...club, membership_role: "admin" }];
  league.listMyJoinRequests = async () => { throw Error("offline"); };
  assert.equal(await c.refreshPendingClubMembershipOnResume(), false);
  assert.equal(c.onlineAuthUser.clubRole, "co_owner");
  assert.equal(c.onlineAuthUser.role, "admin");
  assert.equal(state.pendingRequests.length, 1);
  assert.equal(state.myRequests[0].request_status, "pending");
});

test("failed confirmation for another club does not undo a verified demotion", async () => {
  for (const offline of [true, false]) {
    const { club, c, state, league } = resumeReviewHarness();
    const previous = state.myRequests;
    let reads = 0;
    league.listMyJoinRequests = async () => [{ ...previous[0], request_status: "approved" }];
    league.listMyClubs = async () => {
      if (++reads === 1) return [{ ...club, membership_role: "member" }];
      if (offline) throw Error("offline");
      return [{}];
    };
    assert.equal(await c.refreshPendingClubMembershipOnResume(), false);
    assert.equal(reads, 2);
    assert.equal(c.onlineAuthUser.clubRole, "member");
    assert.equal(c.activeClubRecord().membership_role, "member");
    assert.equal(state.pendingRequests.length, 0);
    assert.equal(state.myRequests, previous);
    assert.doesNotMatch(state.message, /承認されました/);
  }
});

function roleHarness() {
  const h = resumeReviewHarness();
  const { c } = h;
  Object.assign(c, {
    authRecoveryMode: false, onlineKoshienCatalogSequence: 0,
    invalidateOnlineKoshienScope() {},
    onlineAuthUser: { id: "user-1", displayName: "Viewer", role: "admin", clubRole: "owner" },
    onlineLeagueMembers: [
      { userId: "user-1", displayName: "Viewer", role: "owner" },
      { userId: "user-2", displayName: "Other", role: "member" },
    ],
    onlineLeagueAdminSaving: false, onlineLeagueAdminMessage: "",
    renderAuthFormMode() {},
    renderAccountSettings() { c.els.accountDisplayNameInput.value = "Viewer"; },
  });
  c.document.body = { classList: { toggle() {} } };
  c.els.accountName = {};
  c.els.accountDisplayNameInput = {};
  c.els.accountRole = {};
  c.els.leagueAdminManager = { querySelectorAll: () => [] };
  for (const [from, to] of [
    ["function currentAuthUser()", "function clearAuthSessionStorage()"],
    ["function renderAuthState()", "function isSupabaseAuthEnabled()"],
    ["function isClubOwner()", "function activeClubRecord()"],
    ["function renderLeagueAdminManager()", "function beginOnlineLeagueAdminOperation()"],
  ]) {
    assert.ok(app.indexOf(to) > app.indexOf(from), to);
    vm.runInNewContext(app.slice(app.indexOf(from), app.indexOf(to)), c);
  }
  c.render = () => {
    c.renderClubPathways();
    c.renderLeagueAdminManager();
  };
  c.renderAuthState();
  c.renderLeagueAdminManager();
  c.els.accountDisplayNameInput.value = "編集中";
  assert.match(c.els.accountName.textContent, /管理者/);
  assert.match(c.els.leagueAdminManager.innerHTML, /data-league-member-remove/);
  return h;
}

test("confirmed demotion removes account and member controls even when history fails", async () => {
  for (const resume of [false, true]) for (const offline of [false, true]) {
    const { c, league, club } = roleHarness();
    league.listMyClubs = async () => [{ ...club, membership_role: "member" }];
    if (offline) league.listMyJoinRequests = async () => { throw Error("offline"); };
    await (resume ? c.refreshPendingClubMembershipOnResume() : c.refreshClubPathwayData({ renderAfter: false }));
    assert.equal(c.isClubAdmin(), false);
    assert.equal(c.els.accountDisplayNameInput.value, "編集中");
    assert.equal(c.els.accountRole.value, "member");
    assert.doesNotMatch(c.els.leagueAdminManager.innerHTML, /<span>owner<\/span>/);
    assert.doesNotMatch(c.els.accountName.textContent, /管理者/);
    assert.doesNotMatch(c.els.leagueAdminManager.innerHTML, /data-league-admin-toggle|data-league-member-remove/);
  }
});

test("resume keeps verified restrictions on failed confirmation and a later member session stays restricted", async () => {
  for (const role of ["admin", "co_owner", null]) {
    const { c, league, club, state } = roleHarness();
    const previous = state.myRequests;
    let calls = 0;
    league.listMyClubs = async () => {
      if (++calls > 1) throw Error("offline");
      return role ? [{ ...club, membership_role: role }] : [];
    };
    league.listMyJoinRequests = async () => [{ ...previous[0], request_status: "approved" }];
    assert.equal(await c.refreshPendingClubMembershipOnResume(), false);
    assert.equal(calls, 2);
    assert.equal(state.myRequests, previous);
    assert.equal(c.isClubOwner(), false);
    assert.equal(c.isClubAdmin(), Boolean(role));
    assert.doesNotMatch(c.els.leagueAdminManager.innerHTML, /data-league-admin-toggle/);
    assert.equal(c.els.leagueAdminManager.innerHTML.includes("data-league-member-remove"), Boolean(role));
    c.onlineAuthUser = { ...c.onlineAuthUser, role: "member", clubRole: "member" };
    assert.equal(c.isClubAdmin(), false);
  }
});

test("history failure clears the old review and invite even for an already restricted session", async () => {
  const { c, state, league, club } = roleHarness();
  c.onlineAuthUser = { ...c.onlineAuthUser, role: "member", clubRole: "member" };
  const [host] = c.els.clubPathwayHosts;
  c.renderClubPathways();
  assert.match(host.innerHTML, /data-club-action="review"/);
  assert.match(host.innerHTML, /club-invite-code/);
  league.listMyClubs = async () => [{ ...club, membership_role: "member" }];
  league.listMyJoinRequests = async () => { throw Error("offline"); };
  assert.equal(await c.refreshPendingClubMembershipOnResume(), false);
  assert.equal(state.pendingRequests.length, 0);
  assert.doesNotMatch(host.innerHTML, /data-club-action="review"|club-invite-code/);
});
