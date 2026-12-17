const assert = require("node:assert/strict");
const { browseFixture } = require("./club-browser.cjs");
const { read } = require("./club-fixture.cjs");

// Runs in an isolated profile. The server selects the role, never the page.
async function exercise({ owner, action, width, target, loseReceipt }) {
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
    if (action === "cancel") check(root.innerText.includes("このクラブからは7日間"), "unclear scope");
    const confirm = root.querySelector('[data-action="confirm"]');
    press(confirm);
    confirm.click();
    await ready();
    const expected = { offer: "再招待しました", accept: "承認待ち", cancel: "辞退しました" };
    check(root.innerText.includes(loseReceipt ? "確認できません" : expected[action]), "unexpected result");
    if (loseReceipt) {
      check(!root.innerText.includes(expected[action]), "false success");
      press(root.querySelector('[data-action="refresh"]'));
      await ready();
    }
    check(!root.querySelector("article") || !root.innerText.includes(target), "stale action");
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

module.exports = { visit };
