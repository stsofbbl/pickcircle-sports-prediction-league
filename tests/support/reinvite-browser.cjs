const assert = require("node:assert/strict");
const { browseFixture, clubAppRoutes } = require("./club-browser.cjs");
const { read } = require("./club-fixture.cjs");

// Runs in an isolated profile. The server selects the role, never the page.
async function exercise({ owner, action, width, target, loseReceipt, unresolved }) {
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
    const expected = { offer: "再招待しました", accept: "承認待ち", cancel: "辞退しました", withdraw: "取り消しました" };
    check(root.innerText.includes(loseReceipt ? "確認できません" : expected[action]), "unexpected result");
    if (loseReceipt) {
      check(!root.innerText.includes(expected[action]), "false success");
      press(root.querySelector('[data-action="refresh"]'));
      await ready();
      const verified = { offer: "送信済みの招待", accept: "申請の受付", cancel: "辞退済み", withdraw: "取消済み" };
      check(root.querySelector('[role="status"]').innerText.includes(unresolved ? "前回の操作結果は確認できません" : verified[action]), "receipt not reconciled");
    }
    const remaining = [...root.querySelectorAll("article")].find((item) => item.innerText.includes(target));
    if (action === "offer") {
      check(remaining?.innerText.includes("送信済み") && remaining.innerText.includes("申請期限"), "missing outbox");
      check(remaining.querySelector('[data-action="withdraw"]') && !remaining.querySelector('[data-action="offer"]'), "wrong action");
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
  assert.equal(writes, scenario.action === "ambiguous" ? 0 : 1, "duplicate submission");
}

// Use the app's actual club selection and scope invalidation, with no backend.
// Keep the old root attached to exercise the interval before a page reload.
function switchScenario() {
  window.addEventListener("load", async () => {
    const root = document.body.appendChild(document.createElement("aside"));
    const select = (league_id) => saveActiveClub({ league_id, league_name: league_id });
    const old = { prior: crypto.randomUUID(), display_name: "Old", reviewed_at: new Date(), invitation: null };
    const click = (action) => root.querySelector('[data-action="' + action + '"]').click();
    function mount(call) {
      const scope = captureOnlineKoshienScope();
      return mountReinvite(root, { owner: true, call, isCurrent: () => isOnlineKoshienScopeCurrent(scope) });
    }
    const check = (ok, message) => { if (!ok) throw Error(message); };
    let result = "pass";
    try {
      select("A");
      const read = Promise.withResolvers();
      const loading = mount(() => read.promise);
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
      select("A");
      click("confirm");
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

module.exports = { visit, verifySwitch };
