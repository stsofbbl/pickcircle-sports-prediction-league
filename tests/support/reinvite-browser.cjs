const assert = require("node:assert/strict");
const { browseFixture, clubAppRoutes } = require("./club-browser.cjs");
const { read } = require("./club-fixture.cjs");

// Runs in an isolated profile. The server selects the role, never the page.
async function exercise({ owner, action, width, target, loseReceipt, unresolved, otherDecision, expected: snapshot }) {
  async function send(name, args = {}) {
    const response = await fetch("/rpc", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, args }),
    });
    if (!response.ok) throw Error("transport failure");
    return response.json();
  }
  const root = document.querySelector("main");
  const check = (ok, message) => { if (!ok) throw Error(message); };
  async function ready() {
    for (let n = 0; n < 150; n++) {
      if (root.getAttribute("aria-busy") === "false") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error("panel stayed busy");
  }
  function press(button) {
    check(button && !button.disabled, "missing control");
    button.scrollIntoView({ block: "center" });
    const r = button.getBoundingClientRect();
    check(r.height >= 44 && r.width > 0 && r.left >= 0 && r.right <= width + 1, "button bounds");
    check(button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), "button obscured");
    button.click();
  }
  try {
    mountReinvite(root, { owner, call: async (name, key) => {
      const reply = await send(name, { key });
      if (loseReceipt && name === action) throw Error("receipt lost");
      return reply;
    } });
    await ready();
    check(innerWidth === width && document.documentElement.scrollWidth <= width, "viewport");
    check(!root.querySelector("img"), "name interpreted as markup");
    if (action === "resume") {
      const cards = [...root.querySelectorAll("article")];
      check(cards.length === Object.keys(snapshot).length, "other account or obsolete status");
      if (!cards.length) check(root.innerText.includes("再招待や申請状況はありません"), "empty list or request failure");
      for (const [name, detail] of Object.entries(snapshot)) {
        const card = cards.find((item) => item.querySelector("strong").textContent === name);
        check(card?.innerText.includes(detail), "missing current state");
        const invited = detail === "申請期限";
        check(card.querySelectorAll("button").length === (invited ? 2 : 0), "obsolete action");
      }
      check(!localStorage.length && !sessionStorage.length, "unexpected stored data");
      if (performance.getEntriesByType("navigation")[0].type !== "reload") return location.reload();
      return await send("done", { result: "pass" });
    }
    if (action === "ambiguous") {
      check(root.querySelectorAll("article").length === 2, "ambiguous candidates missing");
      check(!root.querySelector('[data-action="offer"]'), "ambiguous candidate selectable");
      return await send("done", { result: "pass" });
    }
    const row = [...root.querySelectorAll("article")].find((item) => item.innerText.includes(target));
    check(row, "target missing");
    press(row.querySelector('[data-action="' + action + '"]'));
    press(root.querySelector('[data-action="back"]'));
    press(row.querySelector('[data-action="' + action + '"]'));
    if (action === "cancel" || action === "withdraw") check(root.innerText.includes("このクラブからは7日間"), "unclear scope");
    const confirm = root.querySelector('[data-action="confirm"]');
    press(confirm);
    confirm.click();
    await ready();
    const expected = { offer: "再招待しました", accept: "参加申請を受け付けました", cancel: "辞退しました", withdraw: "取り消しました" };
    check(root.innerText.includes(loseReceipt ? "確認できません" : expected[action]), "unexpected result");
    if (loseReceipt) {
      check(!root.innerText.includes(expected[action]), "false success");
      const outcome = { offer: "再招待", accept: "参加申請", cancel: "辞退", withdraw: "取り消し" };
      check(root.innerText.includes(outcome[action] + "の結果を確認できません") &&
        root.innerText.includes("再送せず「更新」"), "missing action-specific recovery");
      check(document.activeElement === root.querySelector('[data-action="refresh"]') &&
        root.scrollWidth <= root.clientWidth, "recovery focus or overflow");
      press(root.querySelector('[data-action="refresh"]'));
      await ready();
      check(document.activeElement === root.querySelector('[data-action="refresh"]'), "lost focus after reconciliation");
      const verified = { offer: "送信済みの招待", accept: "申請の受付", cancel: "辞退済み", withdraw: "取消済み" };
      check(root.querySelector('[role="status"]').innerText.includes(unresolved ? "前回の操作結果は確認できません" : verified[otherDecision || action]), "receipt not reconciled");
    }
    if (otherDecision) {
      check(!root.innerText.includes(expected[action]), "reported attempted action as successful");
      check(!root.querySelector("article button"), "obsolete invitation action");
      check(root.innerText.includes("承認待ち") === (otherDecision === "accept"), "other device decision mismatch");
      return await send("done", { result: "pass" });
    }
    const remaining = [...root.querySelectorAll("article")].find((item) => item.innerText.includes(target));
    if (action === "offer") {
      check(remaining?.innerText.includes("送信済み") && remaining.innerText.includes("申請期限"), "missing outbox");
      check(remaining.querySelector('[data-action="withdraw"]') && !remaining.querySelector('[data-action="offer"]'), "wrong action");
    } else if (action === "accept") {
      check(remaining?.innerText.includes("承認待ち") && !remaining.querySelector("button"), "missing pending state");
    } else check(!remaining, "stale action");
    await send("done", { result: "pass" });
  } catch (error) {
    await send("done", { result: error.message });
  }
}

async function visit(chrome, scenario, rpc) {
  const routes = new Map([
    ["/", `<!doctype html><iframe width="${scenario.width}" height="844" src="/club"></iframe>`],
    ["/club", '<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="/styles.css"><body><main></main><script src="/panel.js"></script></body></html>'],
    ["/styles.css", read("prototypes/club-reinvite/panel.css")],
    ["/panel.js", read("prototypes/club-reinvite/panel.js") + "\n;(" + exercise.toString() + ")(" + JSON.stringify(scenario) + ");"],
  ]);
  let writes = 0;
  await browseFixture(chrome, scenario, (name, args) => {
    if (name === scenario.action) writes++;
    return rpc(name, args);
  }, routes);
  assert.equal(writes, ["ambiguous", "resume"].includes(scenario.action) ? 0 : 1, "duplicate submission");
}

// Use the app's actual club selection and scope invalidation, with no backend.
// Keep the old root attached to exercise the interval before a page reload.
function switchScenario() {
  window.addEventListener("load", async () => {
    const root = document.body.appendChild(document.createElement("aside"));
    let clubSession;
    function select(league_id) {
      clubSession?.abort();
      clubSession = new AbortController();
      saveActiveClub({ league_id, league_name: league_id });
    }
    const old = { prior: crypto.randomUUID(), display_name: "Old", reviewed_at: new Date(), invitation: null };
    const click = (action) => root.querySelector('[data-action="' + action + '"]').click();
    function mount(call) {
      const scope = captureOnlineKoshienScope();
      return mountReinvite(root, { owner: true, call, signal: clubSession.signal, isCurrent: () => isOnlineKoshienScopeCurrent(scope) });
    }
    const check = (ok, message) => { if (!ok) throw Error(message); };
    let result = "pass";
    try {
      const session = new AbortController();
      await mountReinvite(root, { owner: true, signal: session.signal, call: () => [old] });
      click("offer");
      session.abort();
      check(!root.textContent, "previous account still visible");
      const stale = Promise.withResolvers();
      const previous = mountReinvite(root, { owner: true, call: () => stale.promise });
      await mountReinvite(root, { owner: false, call: () => [] });
      stale.resolve([old]);
      await previous;
      check(!root.textContent.includes("Old"), "late account response");

      select("A");
      const read = Promise.withResolvers();
      // Also exercise generation checks alone if a host abort is delayed.
      const scope = captureOnlineKoshienScope();
      const loading = mountReinvite(root, {
        owner: true, call: () => read.promise, isCurrent: () => isOnlineKoshienScopeCurrent(scope),
      });
      select("B");
      select("A");
      read.resolve([old]);
      await loading;
      check(!root.textContent.includes("Old"), "late list after round trip");

      const calls = [];
      const write = Promise.withResolvers();
      await mount((name) => {
        calls.push(name);
        return name === "owner_panel" ? [old] : write.promise;
      });
      click("offer");
      click("confirm");
      check(calls.join() === "owner_panel,offer", "write missing");
      select("B");
      write.resolve(crypto.randomUUID());
      await new Promise((resolve) => setTimeout(resolve, 0));
      check(calls.join() === "owner_panel,offer" && !root.textContent.includes("再招待しました"), "late write or cross-club refresh");

      calls.length = 0;
      await mount((name) => { calls.push(name); return [old]; });
      click("offer");
      const previousConfirm = root.querySelector('[data-action="confirm"]');
      select("A");
      check(!root.textContent, "previous club still visible");
      previousConfirm.click();
      check(calls.join() === "owner_panel", "old confirmation used");
      await mount(() => [{ ...old, display_name: "Current" }]);
      check(root.textContent.includes("Current") && !root.textContent.includes("Old"), "stale target");
    } catch (error) {
      result = error.message;
    }
    await fetch("/rpc", { method: "POST", body: JSON.stringify({ name: "done", args: { result } }) });
  });
}

async function verifySwitch(chrome) {
  const scenario = { owner: true, width: 320 };
  const setup = read("prototypes/club-reinvite/panel.js") + "\n;(" + switchScenario.toString() + ")();";
  await browseFixture(chrome, scenario, () => assert.fail("unexpected RPC"), clubAppRoutes(scenario, setup));
}


// Use browser lifecycle events without depending on the runner's BFCache eligibility.
async function lifecycleScenario() {
  const root = document.querySelector("main");
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const hide = () => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  const show = () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  const session = new AbortController();
  const row = { prior: crypto.randomUUID(), display_name: "Private", reviewed_at: new Date(), invitation: null };
  const calls = [];
  let result = "pass";
  try {
    const delayed = Promise.withResolvers();
    let resolveSession = () => ({ owner: true, call: (name) => { calls.push(name); return [row]; } });
    bindReinvite(root, { signal: session.signal, resolveSession: () => resolveSession() });
    await tick();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    check(!root.textContent, "backgrounded panel retained");
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    await tick();
    check(calls.join() === "owner_panel,owner_panel", "tab resume must read once");
    calls.length = 0;
    root.querySelector('[data-action="offer"]').click();
    const oldButton = root.querySelector('[data-action="confirm"]');
    hide();
    check(!root.textContent, "old confirmation retained");
    oldButton.click();
    resolveSession = () => delayed.promise;
    show();
    check(!root.textContent.includes("Private"), "stale data before identity check");
    hide();
    resolveSession = () => ({ owner: false, call: (name) => { calls.push(name); return []; } });
    show();
    show();
    await tick();
    delayed.resolve({ owner: true, call: () => { calls.push("stale"); return [row]; } });
    await tick();
    check(calls.join() === "recipient_panel" && !root.textContent.includes("Private"), "stale session or repeated read");
    hide();
    resolveSession = () => { throw Error("private reason"); };
    show();
    await tick();
    check(root.textContent.includes("再確認") && !root.textContent.includes("private reason"), "unsafe auth failure");
    resolveSession = () => ({ owner: false, call: () => [] });
    root.querySelector("button").click();
    await tick();
    check(root.textContent.includes("再招待や申請状況はありません"), "resume retry");
    session.abort();
    show();
    await tick();
    check(!root.textContent, "signed-out panel resumed");
  } catch (error) {
    result = error.message;
  }
  await fetch("/rpc", { method: "POST", body: JSON.stringify({ name: "done", args: { result } }) });
}

async function verifyLifecycle(chrome) {
  const routes = new Map([
    ["/", '<!doctype html><meta charset="utf-8"><main></main><script src="/panel.js"></script>'],
    ["/panel.js", read("prototypes/club-reinvite/panel.js") + "\n;(" + lifecycleScenario.toString() + ")();"],
  ]);
  await browseFixture(chrome, { owner: true }, () => assert.fail("unexpected RPC"), routes);
}

// Navigate away and back for real. Chromium may restore the document or reload it.
function backScenario() {
  const root = document.querySelector("main");
  const signal = new AbortController().signal;
  const report = (result) => fetch("/rpc", { method: "POST", body: JSON.stringify({ name: "done", args: { result } }) });
  bindReinvite(root, { signal, resolveSession: async () => {
    if (sessionStorage.returning) {
      if (root.textContent) await report("stale data before session check");
      return { owner: false, call: () => [] };
    }
    const row = { prior: crypto.randomUUID(), display_name: "Private", reviewed_at: new Date(), invitation: null };
    return { owner: true, call: () => [row] };
  } });
  window.addEventListener("pagehide", () => {
    sessionStorage.cleared = String(!root.textContent);
  });
  window.addEventListener("pageshow", async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!sessionStorage.returning) {
      if (!root.textContent.includes("Private")) return report("missing initial session");
      sessionStorage.returning = "yes";
      location.assign("/club");
      return;
    }
    const fresh = sessionStorage.cleared === "true" && !root.textContent.includes("Private")
      && root.textContent.includes("再招待や申請状況はありません");
    await report(fresh ? "pass" : "old session after history back");
  });
}

async function verifyHistoryBack(chrome) {
  const routes = new Map([
    ["/", '<!doctype html><meta charset="utf-8"><main></main><script src="/panel.js"></script>'],
    ["/panel.js", read("prototypes/club-reinvite/panel.js") + "\n;(" + backScenario.toString() + ")();"],
    ["/club", '<!doctype html><script src="/back.js"></script>'],
    ["/back.js", 'window.addEventListener("load", () => setTimeout(() => history.back(), 0));'],
  ]);
  await browseFixture(chrome, { owner: true }, () => assert.fail("unexpected RPC"), routes);
}

module.exports = { visit, verifySwitch, verifyLifecycle, verifyHistoryBack };
