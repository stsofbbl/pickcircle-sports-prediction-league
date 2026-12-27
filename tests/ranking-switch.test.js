const assert = require("node:assert/strict");
const test = require("node:test");
const { browse, testBrowser } = require("./support/club-browser.cjs");

function installRanking({ width }) {
  const events = ["one", "two", "failed"].map(id => ({
    prediction_deadline: id === "one" ? "2035-07-31T15:00:00.000Z" : "2035-08-01T00:12:34+09:00",
    id, league_id: "club", preset_type: "koshien", status: id === "two" ? "archive" : "finalized",
    name: id === "two" ? "決勝 <test> " + "あ".repeat(70) : id,
  }));
  const user = { id: "viewer", displayName: "Viewer", role: "member", clubRole: "member" };
  const loads = [];
  let finish;
  window.alert = () => {};
  let approved = false;
  window.confirm = () => approved;
  window.YosoSupabase = { config: () => ({ url: "https://fixture.invalid", activeLeagueId: "club" }), hasConfig: () => true };
  window.YosoDataService = {
    isAuthEnabled: () => true, shouldAutoSaveKoshien: () => true,
    auth: { currentUser: async () => user },
    league: {
      listMyClubs: async () => [{ league_id: "club", membership_role: "member" }],
      listMyJoinRequests: async () => [],
    },
    koshien: {
      listEvents: async () => ({ events, leagueId: "club", userId: user.id }),
      loadSnapshot: async ({ eventId, strictEventId }) => {
        const event = events.find(row => row.id === eventId) || events[0];
        loads.push([event.id, strictEventId]);
        if (event.id === "failed") throw Error("offline");
        if (event.id === "two") await new Promise(resolve => { finish = resolve; });
        return { ok: true, currentUser: user, league: { id: "club" }, event, predictions: [],
          members: ["peer", user.id].map(user_id => ({ user_id, profiles: { display_name: user.displayName }, role: "member" })),
          players: [{ id: "player", profile_id: user.id }, { id: "other", profile_id: "peer" }],
          scores: [{ player_id: "other", total_score: 48 }, { player_id: "player", total_score: event.id === "one" ? 11.6 : 32.8 }],
        };
      },
    },
  };
  window.addEventListener("load", async () => {
    const done = result => fetch("/rpc", {
      method: "POST", body: JSON.stringify({ name: "done", args: { result } }),
    });
    const pause = () => new Promise(resolve => setTimeout(resolve, 20));
    const check = (ok, message) => { if (!ok) throw Error(message); };
    try {
      location.hash = "#ranking";
      for (let i = 0; i < 100 && (!document.querySelector("#ranking.is-active") || !loadedKoshienOnlineEventId); i++) await pause();
      const checkDeadline = event => {
        history.replaceState(null, "", "#active");
        renderPage();
        const field = document.querySelector("[data-manage-event-deadline]");
        const instant = new Date(event.prediction_deadline);
        const pad = n => String(n).padStart(2, "0");
        const expected = instant.getFullYear() + "-" + pad(instant.getMonth() + 1) + "-" + pad(instant.getDate())
          + "T" + pad(instant.getHours()) + ":" + pad(instant.getMinutes())
          + (instant.getSeconds() ? ":" + pad(instant.getSeconds()) : "");
        check(field?.value === expected && field.disabled, "online deadline missing or shifted");
        check(state.event.deadline === event.prediction_deadline, "stored deadline changed");
        const box = field.getBoundingClientRect();
        check(box.width > 0 && box.left >= 0 && box.right <= width + 1 && field.scrollWidth <= field.clientWidth + 1,
          "deadline clipped " + [box.x, box.right, field.scrollWidth, field.clientWidth]);
        history.replaceState(null, "", "#ranking");
        renderPage();
      };
      checkDeadline(events[0]);
      const select = document.querySelector("#rankingEventSelect");
      const scores = document.querySelector("#scoreboard");
      const choose = id => {
        select.value = id;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      };
      check(innerWidth === width && select.value === "one" && scores.textContent.includes("11.6"), "initial score");
      check(!document.querySelector("#rankingTabs") && !document.body.textContent.includes("今月 / 全期間"), "misleading periods");
      const rect = select.getBoundingClientRect();
      check(rect.left >= 0 && rect.right <= width + 1 && rect.height >= 44, "mobile picker");
      choose("two");
      check(select.value === "one" && loads.length === 1, "cancelled switch");
      approved = true;
      choose("two");
      check(select.disabled && scores.hidden && !scores.getClientRects().length && finish, "stale score while loading");
      finish();
      for (let i = 0; i < 100 && select.disabled; i++) await pause();
      check(select.value === "two" && !scores.hidden && scores.textContent.includes("32.8")
        && !scores.textContent.includes("11.6") && els.homeTotalScore.textContent.includes("32.8"), "switch score");
      checkDeadline(events[1]);
      check(loads.length === 2 && loads[1][1] && !select.querySelector("test"), "strict selection");
      check(select.getBoundingClientRect().right <= width + 1 && document.documentElement.scrollWidth <= width, "long name");
      check(select.selectedOptions[0].textContent.includes("アーカイブ"), "archive label");
      setActiveEvent("one");
      render();
      check(scores.hidden && els.homeTotalScore.textContent === "—", "cached event");
      approved = false;
      choose("two");
      check(loads.length === 2 && !select.disabled, "unsaved cached event");
      approved = true;
      choose("failed");
      for (let i = 0; i < 100 && select.disabled; i++) await pause();
      check(scores.hidden && !scores.getClientRects().length && select.value === "" && !select.disabled, "failed load");
      approved = false;
      choose("one");
      check(loads.length === 3 && select.value === "", "cancelled retry");
      approved = true;
      choose("one");
      for (let i = 0; i < 100 && select.disabled; i++) await pause();
      check(!scores.hidden && scores.textContent.includes("11.6"), "retry");
      // The integration workspace also owns explicitly scoped local formats.
      check(activateScopedLocalWorkspace({ league_id: "club" }), "local workspace");
      const player = "Former member";
      const local = createEvent("rankingOdds", [player], { name: "端末の順位予想" });
      local.status = "finalized";
      local.resultFlow.status = "finalized";
      local.predictions[player].picks[0] = local.results.finalTop4[0] = "Team";
      local.predictions[player].odds[0] = 2;
      scopedLocalWorkspace.ids.add(local.id);
      state.events.push(local);
      render();
      check(select.querySelector('option[value="' + local.id + '"]').textContent.includes("端末内のみ"), "local choice label");
      const beforeLocal = loads.length;
      choose(local.id);
      check(select.value === local.id && !scores.hidden && loads.length === beforeLocal
        && scores.textContent.includes(formatScore(templates.rankingOdds.basePoints[0] * 2))
        && state.participants.length === 1 && state.participants[0] === player, "local ranking in club");
      const saved = JSON.parse(localStorage.getItem(scopedLocalWorkspace.key));
      check(saved.events.length === 1 && saved.events[0].id === local.id
        && Object.keys(saved.events[0].predictions).join() === player, "only original local roster persisted");
      choose("failed");
      for (let i = 0; i < 100 && select.disabled; i++) await pause();
      check(scores.hidden && select.value === "" && els.homeTotalScore.textContent === "—", "failed online load from local");
      choose(local.id);
      check(select.value === local.id && !scores.hidden, "explicit local return");
      choose("one");
      for (let i = 0; i < 100 && select.disabled; i++) await pause();
      check(select.value === "one" && !scores.hidden && scores.textContent.includes("11.6")
        && loads.length === beforeLocal + 2, "return to exact online ranking");
      await handleSupabaseAuthEvent("SIGNED_OUT");
      check(scores.hidden && !select.textContent.includes("決勝") && !select.textContent.includes("端末の順位予想"), "signed out");
      return done("pass");
    } catch (error) {
      return done(error.message);
    }
  });
}

for (const width of [320, 430]) {
  test("ranking displays only the selected club event at " + width + "px", async t => {
    const chrome = testBrowser(t);
    if (!chrome) return;
    await browse(chrome, { owner: true, width }, () => assert.fail("unexpected RPC"), installRanking);
  });
}

function installLocalRanking() {
  window.addEventListener("load", async () => {
    const done = result => fetch("/rpc", {
      method: "POST", body: JSON.stringify({ name: "done", args: { result } }),
    });
    try {
      const first = createEvent("fightCard", ["Player"], { name: "First" });
      const second = createEvent("rankingOdds", ["Player"], { name: "Second" });
      second.deadline = "2035-08-01T00:15";
      second.status = "finalized";
      second.resultFlow.status = "finalized";
      second.predictions.Player.picks[0] = second.results.finalTop4[0] = "Team";
      second.predictions.Player.odds[0] = 2;
      state.participants = ["Player"];
      state.events = [first, second];
      setActiveEvent(first.id);
      render();
      const deadline = document.querySelector("[data-manage-event-deadline]");
      if (deadline.disabled || deadline.value !== "") return done("open deadline");
      deadline.value = "2035-07-15T09:30";
      deadline.dispatchEvent(new Event("change", { bubbles: true }));
      if (state.event.deadline !== "2035-07-15T09:30") return done("edited deadline");
      const select = els.rankingEventSelect;
      select.value = second.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const points = templates.rankingOdds.basePoints[0] * 2;
      if (document.querySelector("[data-manage-event-deadline]").value !== "2035-08-01T00:15"
          || state.event.id !== second.id || saved.activeEventId !== second.id || saved.events.length !== 2
          || els.scoreboard.hidden || els.scoreboard.querySelector(".score-value").textContent !== formatScore(points)) {
        return done("local selection or points");
      }
      return done("pass");
    } catch (error) {
      return done(error.message);
    }
  });
}

test("local ranking selects and persists the requested event without an online request", async t => {
  const chrome = testBrowser(t);
  if (!chrome) return;
  await browse(chrome, { owner: true, width: 360 }, () => assert.fail("unexpected RPC"), installLocalRanking);
});
