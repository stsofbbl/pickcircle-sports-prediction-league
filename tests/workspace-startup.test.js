const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { browseFixture, clubAppRoutes } = require("./support/club-browser.cjs");

// Runs before app.js in a new profile with no remote credentials. Reload the
// whole script: calling loadState after initialization masks ordering failures.
function workspaceStartup() {
  const stage = Number(sessionStorage.getItem("step") || 0);
  if (stage === 3) {
    window.YosoSupabase = { hasConfig: () => true, config: () => ({}) };
    window.YosoDataService.auth = { currentUser: async () => null };
  }
  window.addEventListener("load", async () => {
    const done = result => fetch("/rpc", {
      method: "POST", body: JSON.stringify({ name: "done", args: { result } }),
    });
    try {
      if (stage === 0) {
        const cup = createEvent("koshien", ["Player"], { name: "Local Cup" });
        const other = createEvent("fightCard", ["Player"], { name: "Other" });
        const teams = cup.config.teams.slice(0, 8);
        cup.predictions.Player.teams = teams;
        cup.predictions.Player.captain = teams[0];
        cup.results.matches = [{
          match_id: "R1-1", round: "R1", match_no: 1, status: "completed",
          team_a_id: teams[0], team_b_id: teams[1], score_a: 3, score_b: 1,
          winner_id: teams[0], loser_id: teams[1],
        }, {
          match_id: "extra", round: "R2", match_no: 17, status: "scheduled",
        }];
        const mixed = { ...createDefaultState(), participants: ["Player"], events: [cup, other],
          event: other, activeEventId: other.id };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(mixed));
        sessionStorage.setItem("expected", JSON.stringify(mixed));
      } else if (stage < 3) {
        const expected = JSON.parse(sessionStorage.getItem("expected"));
        for (const view of [state, JSON.parse(localStorage.getItem(STORAGE_KEY))]) {
          const [cup, other] = view.events;
          const match = cup?.results?.matches?.find(row => row.match_id === "R1-1");
          const extra = cup?.results?.matches?.find(row => row.match_id === "extra");
          if (extra?.round !== "R2" || extra.match_no !== 17 || view.events.length !== 2 || view.activeEventId !== expected.activeEventId
              || other?.id !== expected.activeEventId || cup.id !== expected.events[0].id
              || JSON.stringify(cup.predictions.Player.teams) !== JSON.stringify(expected.events[0].predictions.Player.teams)
              || cup.predictions.Player.captain !== expected.events[0].predictions.Player.captain
              || match?.score_a !== 3 || match.score_b !== 1 || match.winner_id !== cup.predictions.Player.captain) {
            return done("local event changed");
          }
        }
        sessionStorage.setItem("saved", localStorage.getItem(STORAGE_KEY));
      } else {
        if (!onlineWorkspaceMode || state.events.length || state.event?.id
            || sessionStorage.getItem("saved") !== localStorage.getItem(STORAGE_KEY)) {
          return done("online fallback or overwrite");
        }
        return done("pass");
      }
      sessionStorage.setItem("step", String(stage + 1));
      location.reload();
    } catch {
      return done("startup failed");
    }
  });
}

test("two local restarts keep Koshien picks and scores and online startup isolates the same key", async t => {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find(name => spawnSync(name, ["--version"]).status === 0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip("Chrome unavailable");
  assert.ok(chrome);
  const scenario = { owner: true, width: 360 };
  const routes = clubAppRoutes(scenario, "(" + workspaceStartup.toString() + ")();");
  await browseFixture(chrome, scenario, () => assert.fail("unexpected RPC"), routes);
});
