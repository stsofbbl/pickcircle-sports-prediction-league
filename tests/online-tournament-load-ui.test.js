const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function loadMarkupHarness(status, reason = "", { localFormat = false } = {}) {
  const start = source.indexOf("function onlineTournamentLoadView()");
  const end = source.indexOf("\nfunction renderOnlineTournamentLoadSurfaces()", start);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({
    isSupabaseAuthEnabled: () => true,
    currentAuthUser: () => ({ id: "user-1" }),
    activeClubRecord: () => ({ league_name: "新しいクラブ" }),
    scopedLocalWorkspaceReady: () => localFormat,
    baseTemplateId: (value) => value,
    onlineKoshienLoadState: { status, reason },
    state: {
      leagueName: "端末内の古いクラブ",
      event: localFormat ? { id: "local-1", templateId: "rankingOdds" } : null,
    },
    escapeHtml: (value) => String(value),
    escapeAttr: (value) => String(value),
  });
  vm.runInContext(source.slice(start, end), context);
  const view = context.onlineTournamentLoadView();
  return { view, markup: view ? context.onlineTournamentLoadMarkup(view) : "" };
}

test("online loading state names the active club and hides local tournament content", () => {
  const { view, markup } = loadMarkupHarness("idle");

  assert.equal(view.status, "loading");
  assert.equal(view.clubName, "新しいクラブ");
  assert.match(markup, /オンライン大会を読み込んでいます/);
  assert.doesNotMatch(markup, /端末内の古いクラブ/);
});

test("an empty club has a clear no-tournament state and a retry action", () => {
  const { markup } = loadMarkupHarness("empty", "koshien event is not found");

  assert.match(markup, /受付中の大会はまだありません/);
  assert.match(markup, /data-online-tournament-retry/);
});

test("load errors explicitly state that another local tournament is not displayed", () => {
  const { markup } = loadMarkupHarness("error");

  assert.match(markup, /端末内の別大会は表示していません/);
  assert.match(source, /await loadKoshienOnlineState\(\{ force: true \}\)/);
});

test("a verified actor-scoped local format remains available in the integration workspace", () => {
  const { view } = loadMarkupHarness("error", "", { localFormat: true });

  assert.equal(view, null);
});
