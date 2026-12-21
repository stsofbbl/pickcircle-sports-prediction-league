const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { browse } = require("./support/club-browser.cjs");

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

function testBrowser(t) {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find(name => spawnSync(name, ["--version"]).status === 0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip("Chrome unavailable");
  assert.ok(chrome);
  return chrome;
}

test("two local restarts keep Koshien picks and scores and online startup isolates the same key", async t => {
  const chrome = testBrowser(t);
  if (!chrome) return;
  const scenario = { owner: true, width: 360 };
  await browse(chrome, scenario, () => assert.fail("unexpected RPC"), workspaceStartup);
});

function workspaceTransition({ mode }) {
  let actor = "A";
  let revoked = false;
  const key = "yoso-league-state-v1";
  const saved = JSON.stringify({ leagueName: "Offline" });
  localStorage.setItem(key, saved);
  window.YosoSupabase = { hasConfig: () => true, config: () => ({ activeLeagueId: "club-" + actor, inviteCode: "LEGACY99" }) };
  window.YosoDataService = {
    isAuthEnabled: () => true, shouldAutoSaveKoshien: () => true,
    auth: { currentUser: async () => ({ id: actor, role: "member", clubRole: "member", displayName: actor }) },
    koshien: {
      loadSnapshot: async () => actor === "B" && mode !== "second" ?
        { skipped: true, league: { id: "club-B" }, reason: "koshien event is not found" } : {
          ok: true, currentUser: { id: actor, displayName: actor }, league: { id: "club-" + actor },
          event: { id: "ev-" + actor, league_id: "club-" + actor, preset_type: "koshien", name: "CUP_" + actor },
          members: [{ user_id: actor, profiles: { display_name: actor }, role: "member" }],
          predictions: [], results: null,
        },
    },
    league: {
      listMyClubs: async () => revoked ? [] :
        [{ league_id: "club-" + actor, league_name: "Club " + actor, membership_role: "member" }],
      listMyJoinRequests: async () => {
        if (revoked) throw Error("offline");
        return [{ league_id: "pending", request_id: "x", request_status: "pending" }];
      },
    },
  };
  window.addEventListener("load", async () => {
    const done = result => fetch("/rpc", {
      method: "POST", body: JSON.stringify({ name: "done", args: { result } }),
    });
    try {
      if (loadedKoshienOnlineEventId !== "ev-A" || !hasPendingClubMembershipRequest()
          || els.eventTitle.textContent !== "CUP_A") return done("initial load failed");
      if (mode === "offline") {
        window.YosoDataService.auth.currentUser = async () => { throw Error("offline"); };
        await handleSupabaseAuthEvent("SIGNED_IN", { user: { id: "B" } });
        if (currentAuthUser()) return done("previous account retained");
      } else if (mode === "late") {
        let finish;
        const pending = new Promise(resolve => { finish = resolve; });
        window.YosoDataService.auth.currentUser = () => pending;
        const earlier = handleSupabaseAuthEvent("SIGNED_IN");
        await handleSupabaseAuthEvent("SIGNED_OUT");
        finish({ id: "A", displayName: "A", role: "member" });
        await earlier;
        if (currentAuthUser()) return done("old session restored");
      } else if (mode === "refresh" || mode === "resume") {
        revoked = true;
        if (mode === "refresh") await refreshClubPathwayData();
        else await refreshPendingClubMembershipOnResume();
      } else {
        if (mode === "logout") await handleSupabaseAuthEvent("SIGNED_OUT");
        actor = "B";
        await handleSupabaseAuthEvent("SIGNED_IN");
      }
      if (state.events.some(event => event.id === "ev-A") || state.event.id === "ev-A"
          || document.body.textContent.includes("CUP_A")) return done("previous cup retained");
      if (mode === "second") {
        if (loadedKoshienOnlineEventId !== "ev-B" || els.eventTitle.textContent !== "CUP_B") return done("missing new cup");
      } else if (loadedKoshienOnlineEventId || state.events.length || state.event.id) return done("nonempty");
      if (els.dataConnectionLeagueId?.value === "LEGACY99"
          || document.body.textContent.includes("LEGACY99")) return done("legacy invite displayed");
      if (localStorage.getItem(key) !== saved) return done("legacy key changed");
      return done("pass");
    } catch {
      return done("transition failed");
    }
  });
}

for (const mode of ["offline", "late", "change", "logout", "second", "refresh", "resume"]) {
  test("online workspace clears the previous cup on " + mode, async t => {
    const chrome = testBrowser(t);
    if (!chrome) return;
    await browse(chrome, { owner: true, width: 320, mode }, () => assert.fail("unexpected RPC"), workspaceTransition);
  });
}
