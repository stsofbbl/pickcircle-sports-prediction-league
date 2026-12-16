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
    captureOnlineKoshienScope: () => ({ userId: String(user?.id || "") }),
    isOnlineKoshienScopeCurrent: (scope) => scope.userId === String(user?.id || ""),
    clubRoleLabel: (value) => value,
    escapeHtml: (value) => String(value),
    escapeAttr: (value) => String(value),
    render: () => {},
  };
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(app.slice(start, end), context);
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
