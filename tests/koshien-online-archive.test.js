const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const appSource = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
const serviceSource = fs.readFileSync(path.join(__dirname, "../js/data-service.js"), "utf8");

const scope = { leagueId: "club-1", userId: "admin" };

function serviceHarness({ user = { id: "admin" }, row = { id: "event-1", league_id: scope.leagueId, preset_type: "koshien", status: "archive", archived_at: "now" }, error = null } = {}) {
  const calls = [];
  const query = {
    delete() { calls.push(["delete"]); return this; },
    in(key, values) { calls.push(["in", key, Array.from(values)]); return this; },
    then(resolve) { resolve({ data: row ? [row] : [], error }); },
    update(value) { calls.push(["update", value]); return this; },
    eq(key, value) { calls.push(["eq", key, value]); return this; },
    is(key, value) { calls.push(["is", key, value]); return this; },
    select(value) { calls.push(["select", value]); return this; },
    async maybeSingle() { return { data: row, error }; },
  };
  const window = { YosoSupabase: {
    config: () => ({ activeLeagueId: scope.leagueId }),
    client: async () => ({ from: (table) => { calls.push(["from", table]); return query; } }),
    sessionUser: async () => user,
  }};
  vm.runInNewContext(serviceSource, { window, localStorage: {} });
  return { calls, remove: window.YosoDataService.koshien.deleteEvent, archive: window.YosoDataService.koshien.archiveEvent };
}

test("archive writes both status and archived_at with finalized precondition", async () => {
  const { calls, archive } = serviceHarness();
  await archive({ ...scope, eventId: "event-1" });
  assert.ok(calls.some((x) => x[1] === "league_id" && x[2] === scope.leagueId));
  assert.equal(calls[0][1], "events");
  assert.equal(calls[1][1].status, "archive");
  assert.ok(!Number.isNaN(Date.parse(calls[1][1].archived_at)));
  assert.ok(calls.some((x) => x[0] === "eq" && x[1] === "status" && x[2] === "finalized"));
  assert.ok(calls.some((x) => x[0] === "eq" && x[1] === "preset_type" && x[2] === "koshien"));
  assert.ok(calls.some((x) => x[0] === "is" && x[1] === "archived_at" && x[2] === null));
});

test("archive rejects unauthenticated and stale or unauthorized updates", async () => {
  const noUser = serviceHarness({ user: null });
  await assert.rejects(noUser.archive({ ...scope, eventId: "event-1" }), /ログイン/);
  assert.equal(noUser.calls.length, 0);
  const missing = serviceHarness({ row: null });
  await assert.rejects(missing.archive({ ...scope, eventId: "event-1" }), /状態が変更されたか/);
  const denied = serviceHarness({ error: { code: "42501", message: "denied" } });
  await assert.rejects(denied.archive({ ...scope, eventId: "event-1" }), /denied/);
});

function actionHarness({ requestedStatus = "archive", confirmed = true, admin = true,
  loadedId = "event-1", serverError = false, refreshOk = true } = {}) {
  const calls = [];
  const item = { id: "event-1", name: "大会", status: "finalized", resultFlow: { status: "finalized" } };
  const ctx = {
    state: { activeEventId: "event-1", event: item },
    onlineLeagueId: scope.leagueId,
    currentAuthUser: () => ({ id: scope.userId }),
    onlineKoshienCatalogScope: () => JSON.stringify([scope.userId, scope.leagueId]),
    loadedKoshienOnlineEventId: loadedId,
    isResultFinalized: (value) => value.resultFlow.status === "finalized",
    isClubAdmin: () => admin,
    alert: (message) => calls.push(["alert", message]),
    confirm: () => { calls.push(["confirm"]); return confirmed; },
    window: { YosoDataService: { koshien: { archiveEvent: async (args) => {
      calls.push(["server", args, item.status]);
      if (serverError) throw new Error("server rejected");
      return { id: item.id, status: "archive" };
    }}}},
    loadKoshienOnlineState: async ({ force }) => {
      calls.push(["refresh", force]);
      return refreshOk ? { ok: true, event: { id: item.id, status: "archive" } } : null;
    },
  };
  vm.createContext(ctx);
  const start = appSource.indexOf("let onlineKoshienArchiveBusy = false;");
  const end = appSource.indexOf('document.addEventListener("click", async (event) => {', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(appSource.slice(start, end), ctx);
  return { ctx, item, calls, requestedStatus };
}

test("archive action waits for server and forced reload without local status mutation", async () => {
  const { ctx, item, calls } = actionHarness();
  await ctx.archiveOnlineKoshienEvent(item, "archive");
  assert.deepEqual(calls.map((x) => x[0]), ["confirm", "server", "refresh"]);
  assert.equal(calls[1][2], "finalized");
  assert.equal(calls[2][1], true);
  assert.equal(item.status, "finalized");
});

test("archive action rejects other transitions, stale event and failed persistence", async () => {
  for (const options of [
    { requestedStatus: "open" }, { admin: false }, { loadedId: "other" },
    { confirmed: false }, { serverError: true }, { refreshOk: false },
  ]) {
    const { ctx, item, calls, requestedStatus } = actionHarness(options);
    await ctx.archiveOnlineKoshienEvent(item, requestedStatus);
    assert.equal(item.status, "finalized");
    if (requestedStatus !== "archive" || options.admin === false || options.loadedId === "other" || options.confirmed === false) {
      assert.equal(calls.some((x) => x[0] === "server"), false);
    }
    if (options.serverError || options.refreshOk === false) {
      assert.ok(calls.some((x) => x[0] === "alert"));
    }
  }
});

test("online Koshien status buttons do not offer local-only transitions", () => {
  assert.match(appSource, /const availableStatuses = onlineKoshien/);
  assert.match(appSource, /event.status === "finalized" && finalized \? \["archive"\] : \[\]/);
  assert.match(appSource, /await archiveOnlineKoshienEvent\(item, statusButton.dataset.eventStatus\)/);
});

test("online finalized Koshien DELETE UI has the same guard as the RLS policy", () => {
  const start = appSource.indexOf("function isProtectedOnlineKoshienEvent(event) {");
  const end = appSource.indexOf("let koshienAdminFinalizeBusy", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => ({ id: "owner" }),
    baseTemplateId: (id) => id,
  };
  vm.createContext(context);
  vm.runInContext(appSource.slice(start, end), context);
  const guarded = context.isProtectedOnlineKoshienEvent;
  const event = (templateId, status, resultStatus) => ({
    templateId, status, resultFlow: { status: resultStatus },
  });
  assert.equal(guarded(event("koshien", "finalized", "finalized")), true);
  assert.equal(guarded(event("koshien", "archive", "none")), true);
  assert.equal(guarded(event("koshien", "resultWait", "finalized")), true);
  assert.equal(guarded(event("koshien", "resultWait", "none")), false);
  assert.equal(guarded(event("worldCup", "finalized", "finalized")), false);
  context.currentAuthUser = () => null;
  assert.equal(guarded(event("koshien", "finalized", "finalized")), false);
  assert.match(appSource, /isProtectedOnlineKoshienEvent\(event\) \? "" : /);
  assert.match(appSource, /if \(isProtectedOnlineKoshienEvent\(target\)\)/);
});

test("delete matches only a named, unprotected Koshien event in the selected club", async () => {
  const { calls, remove } = serviceHarness();
  const args = { ...scope, eventId: "event-1", confirmationName: "大会" };
  assert.equal((await remove(args)).ok, true);
  for (const [key, value] of Object.entries({
    id: args.eventId, name: args.confirmationName, league_id: scope.leagueId, preset_type: "koshien",
  })) {
    assert.ok(calls.some(([op, k, v]) => op === "eq" && k === key && v === value), key);
  }
  assert.deepEqual(calls.find(([op]) => op === "in"), ["in", "status", ["draft", "open", "resultWait"]]);
  assert.ok(calls.some(([op, k, v]) => op === "is" && k === "archived_at" && v === null));
  await assert.rejects(serviceHarness({ row: null }).remove(args), /削除/);
});

test("delete and archive reject missing or changed club and session before writing", async () => {
  for (const change of [{ leagueId: "" }, { leagueId: "club-2" }, { userId: "" }, { userId: "other" }]) {
    const { calls, archive, remove } = serviceHarness();
    const args = { ...scope, ...change, eventId: "event-1", confirmationName: "大会" };
    await assert.rejects(archive(args));
    await assert.rejects(remove(args));
    assert.deepEqual(calls, []);
  }
});

test("archive ignores a response after switching clubs", async () => {
  const { ctx, item, calls } = actionHarness();
  const pending = ctx.archiveOnlineKoshienEvent(item, "archive");
  ctx.onlineKoshienCatalogScope = () => "another club";
  await pending;
  assert.deepEqual(calls.map(([op]) => op), ["confirm", "server"]);
  assert.equal(calls[1][1].leagueId, scope.leagueId);
  assert.equal(calls[1][1].userId, scope.userId);
});

function deleteHarness() {
  const calls = [];
  const target = { id: "event-1", templateId: "koshien", name: "大会" };
  const ctx = {
    state: { events: [target, { id: "event-2" }], activeEventId: target.id },
    loadedKoshienOnlineEventId: target.id,
    onlineLeagueId: scope.leagueId,
    onlineKoshienCatalogScope: () => "club-1",
    currentAuthUser: () => ({ id: scope.userId }),
    isSupabaseAuthEnabled: () => true, isClubAdmin: () => true,
    isProtectedOnlineKoshienEvent: () => false, baseTemplateId: (id) => id,
    confirm: () => true, alert: () => calls.push("alert"),
    setActiveEvent: (id) => { ctx.state.activeEventId = id; },
    render: () => calls.push("render"),
    refreshOnlineKoshienCatalog: () => calls.push("refresh"),
    document: { addEventListener: (_, listener) => { ctx.click = listener; } },
    window: { YosoDataService: { koshien: { deleteEvent: async (args) => {
      calls.push({ ...args });
      return { ok: true, eventId: target.id };
    } } } },
  };
  const start = appSource.indexOf('document.addEventListener("click", async (event) => {', appSource.indexOf("let onlineKoshienArchiveBusy"));
  const end = appSource.indexOf("els.rankingEventSelect?.addEventListener", start);
  vm.runInNewContext(appSource.slice(start, end), ctx);
  const click = () => ctx.click({ target: { closest: (selector) =>
    selector === "[data-event-delete]" ? { dataset: { eventId: target.id } } : null } });
  return { ctx, calls, click };
}

test("delete changes the local list only after a confirmed scoped response", async () => {
  const { ctx, calls, click } = deleteHarness();
  await click();
  assert.deepEqual(calls[0], { ...scope, eventId: "event-1", confirmationName: "大会" });
  assert.equal(ctx.state.events.length, 1);
  assert.equal(ctx.state.activeEventId, "event-2");
  assert.equal(ctx.loadedKoshienOnlineEventId, "");
  assert.ok(calls.includes("refresh"));
});

test("missing API, unselected event, wrong response or club change cannot remove local events", async () => {
  for (const mode of ["missing", "unselected", "wrong", "switched"]) {
    const { ctx, calls, click } = deleteHarness();
    if (mode === "missing") ctx.window.YosoDataService = null;
    if (mode === "unselected") ctx.loadedKoshienOnlineEventId = "";
    if (mode === "wrong") ctx.window.YosoDataService.koshien.deleteEvent = async () => ({ ok: true, eventId: "other" });
    const pending = click();
    if (mode === "switched") ctx.onlineKoshienCatalogScope = () => "club-2";
    await pending;
    assert.equal(ctx.state.events.length, 2);
    assert.equal(ctx.state.activeEventId, "event-1");
    assert.ok(!calls.includes("render"));
    if (mode !== "switched") assert.deepEqual(calls, ["alert"]);
  }
});

test("a mismatched returned club or preset is not accepted as successful deletion or archive", async () => {
  for (const change of [{ league_id: "different" }, { preset_type: "ranking_v1" }]) {
    const row = { id: "event-1", league_id: scope.leagueId, preset_type: "koshien",
      status: "archive", archived_at: "now", ...change };
    const { remove, archive } = serviceHarness({ row });
    await assert.rejects(remove({ ...scope, eventId: row.id, confirmationName: "大会" }), /対象大会だけ/);
    await assert.rejects(archive({ ...scope, eventId: row.id }), /状態が変更されたか/);
  }
});
