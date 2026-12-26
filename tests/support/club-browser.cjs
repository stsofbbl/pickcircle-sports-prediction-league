// Two independent Chrome profiles share only the disposable database. No SDK,
// remote scripts or real Auth sessions. Exercise the checked-out data service.
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "../..", file), "utf8");
const id = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const clubId = id(10);

// Runs inside the fixture page, after data-service.js and before app.js.
function installScenario({ user, owner, approve, loseResponse, width, clubName, scoped, archived, uncertain, reconciled }) {
  const errors = [];
  window.addEventListener("error", (e) => errors.push(e.message));
  window.addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));
  async function send(name, args = {}) {
    const response = await fetch("/rpc", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, args }),
    });
    if (!response.ok) throw Error("fixture failed: " + name);
    return response.json();
  }
  window.YosoSupabase = { hasConfig: () => true, config: () => ({}), client: () => ({ rpc: send }) };
  window.YosoDataService.auth = { currentUser: async () => user };

  const button = (action) => document.querySelector('#settings [data-club-action="' + action + '"]:not(:disabled)');
  const check = (value, message) => { if (!value) throw Error(message); };
  // The app shell clips overflow, so document width alone misses offscreen controls.
  function checkPanel(stage) {
    const panel = document.querySelector("#settings [data-club-pathway-host]");
    const box = panel.getBoundingClientRect();
    check(box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1,
      stage + " outside viewport " + Math.round(box.right) + "/" + innerWidth);
    check(panel.scrollWidth <= panel.clientWidth + 1, stage + " overflow " + panel.scrollWidth + "/" + panel.clientWidth);
    for (const control of panel.querySelectorAll("button")) {
      const rect = control.getBoundingClientRect();
      check(!rect.width || (rect.left >= box.left - 1 && rect.right <= box.right + 1), stage + " outside panel");
    }
  }

  function press(control) {
    control.scrollIntoView({ behavior: "instant", block: "center" });
    const rect = control.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    check(rect.width > 0 && rect.height > 0 && control.contains(hit), "unreachable " + control.dataset.clubAction);
    control.click();
  }

  async function waitFor(predicate, message) {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error(message);
  }

  window.addEventListener("load", async () => {
    try {
      await waitFor(() => !document.querySelector("#startupSplash"), "splash");
      check(innerWidth === width, "wrong viewport");
      if (owner) {
        await waitFor(() => button("review"), "pending request");
        checkPanel("review");
        if (scoped) {
          const panel = document.querySelector("#settings [data-club-pathway-host]");
          const [row] = clubPathwayState.pendingRequests;
          check(row.reviewable === !archived && !("requester_id" in row), "unexpected review contract");
          check(!document.body.innerHTML.includes(row.review_key), "review key in markup");
          check(!!panel.querySelector('[data-club-approve="true"]') === !archived, "approval visibility");
          check(panel.innerText.includes("承認不可") === archived, "archived account status");
        }
        press(document.querySelector('#settings [data-club-approve="' + approve + '"]'));
        await waitFor(() => !clubPathwayState.busy && !button("review"), "review completion");
        if (uncertain) {
          const expected = reconciled ? (approve ? "現在の審査記録は承認です" : "現在の審査記録は拒否です") : "審査結果を確認できません";
          check(document.querySelector("#settings").innerText.includes(expected), "missing review guidance");
          check(!/承認しました|拒否しました/.test(clubPathwayState.message), "uncertain write claimed as successful");
          check(!document.body.innerText.includes("internal-detail"), "raw error displayed");
        } else {
          check(clubPathwayState.message.includes(approve ? "承認しました" : "拒否しました"), "review outcome");
        }
      } else {
        await waitFor(() => button("lookup-invite"), "invitation");
        check(!button("request"), "unconfirmed invitation");
        press(button("lookup-invite"));
        await waitFor(() => button("request"), "manual request");
        checkPanel("invite");
        press(button("request"));
        await waitFor(() => button("refresh-membership"), "pending membership");
        check(new URL(location.href).searchParams.has("joinCode") === loseResponse, "lost receipt handling");
        checkPanel("pending");
        await send("run_owner");
        press(button("refresh-membership"));
        await waitFor(() => !clubPathwayState.busy && !button("refresh-membership"), "membership refresh");
        const result = document.querySelector("#settings [data-club-pathway-host]").innerText;
        check(result.includes(approve ? `「${clubName}」に参加しました` : `「${clubName}」への参加申請は承認されませんでした`), "applicant outcome");
        check(clubPathwayState.myClubs.length === Number(approve), "membership count");
        checkPanel("decision");
        check(document.documentElement.scrollWidth <= innerWidth, "page overflow");
      }
      if (owner || approve) {
        const checkName = (element, stage) => {
          check(element?.textContent.includes(clubName), stage + " missing club name");
          const box = element.getBoundingClientRect();
          check(box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1, stage + " outside viewport");
          check(element.scrollWidth <= element.clientWidth + 1,
            stage + " overflow " + element.scrollWidth + "/" + element.clientWidth);
        };
        for (const page of ["home", "active"]) {
          document.querySelector(`[data-nav-page="${page}"]`).click();
          await waitFor(() => document.querySelector(`#${page}.is-active`), page);
          if (page === "home") checkName(document.querySelector("#homeClubLine"), "club heading");
          // Measure the text grid, excluding the decorative glow outside the card.
          checkName(document.querySelector(`#${page} .online-tournament-state .tournament-main`), page);
        }
      }
      check(!errors.length, "page exception");
      await send("done", { result: "pass" });
    } catch (error) {
      await send("done", { result: error.message });
    }
  });
}

function clubAppRoutes(scenario, setup) {
  const routes = new Map();
  const index = read("index.html");
  const { width } = scenario;
  const page = scenario.owner ? "/club" : "/club?joinCode=FIXTURE1";
  // Linux desktop Chrome can enforce a minimum window width. Set the app viewport directly.
  routes.set("/", `<!doctype html><iframe width="${width}" height="844" src="${page}#settings"></iframe>`);
  routes.set("/club", index);
  for (const [, file] of index.matchAll(/<script src="\.\/((?:js\/)?[\w-]+\.js)(?:\?[^"]*)?"/g)) {
    let script = file.endsWith("config.js") ? "" : read(file);
    if (file === "js/data-service.js") {
      if (scenario.scoped) {
        assert.ok(script.includes("const scopedReviews = false;"));
        script = script.replace("const scopedReviews = false;", "const scopedReviews = true;");
      }
      script += "\n;" + setup;
    }
    routes.set("/" + file, script);
  }
  routes.set("/styles.css", read("styles.css"));
  return routes;
}

async function browse(chrome, scenario, rpc, install = installScenario) {
  const setup = "(" + install.toString() + ")(" + JSON.stringify(scenario) + ");";
  return browseFixture(chrome, scenario, rpc, clubAppRoutes(scenario, setup));
}

async function browseFixture(chrome, scenario, rpc, routes) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-decision-"));
  const { promise, resolve, reject } = Promise.withResolvers();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      assert.equal(req.headers.host, new URL(origin).host);
      res.setHeader("Content-Security-Policy", "default-src 'none'; frame-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'");
      if (req.method === "POST" && url.pathname === "/rpc") {
        assert.equal(req.headers.origin, origin);
        let body = "";
        for await (const part of req) body += part;
        const { name, args } = JSON.parse(body);
        if (name === "done") {
          res.end("{}");
          resolve(args.result);
          return;
        }
        res.end(JSON.stringify(await rpc(name, args)));
        return;
      }
      if (!routes.has(url.pathname)) return res.writeHead(404).end();
      const type = ["/", "/club"].includes(url.pathname) ? "text/html" : url.pathname.endsWith(".css") ? "text/css" : "text/javascript";
      res.setHeader("Content-Type", type + "; charset=utf-8");
      res.end(routes.get(url.pathname));
    } catch (error) {
      reject(error);
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const url = origin + "/";
  const browser = spawn(chrome, [
    "--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--no-proxy-server",
    "--user-data-dir=" + profile, "--window-size=800,900", url,
  ], { stdio: "ignore" });
  const closed = new Promise((finish) => browser.once("close", finish));
  browser.once("error", reject);
  const timer = setTimeout(() => reject(Error("Chrome scenario timeout")), scenario.owner ? 15000 : 40000);
  try {
    const result = await Promise.race([promise, closed.then(() => "browser exited")]);
    assert.equal(result, "pass", scenario.owner ? "owner" : "applicant");
  } finally {
    clearTimeout(timer);
    browser.kill();
    const stop = setTimeout(() => browser.kill("SIGKILL"), 2000);
    await closed;
    clearTimeout(stop);
    server.close();
    // Chrome child processes may finish a profile write just after the parent exits.
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 125 });
  }
}

async function verifyClubDecision({ chrome, sql, approve, loseResponse, width }) {
  // The club create/rename limit permits 80 characters without whitespace.
  const clubName = sql("UPDATE public.leagues SET name=repeat('W',80) WHERE invite_code='FIXTURE1' RETURNING name;");
  assert.equal(clubName.length, 80);
  const applicant = id(approve ? 2 : 3);
  let requestId, reviewed = false;
  async function visit(owner) {
    const user = owner
      ? { id: id(1), displayName: "Owner", clubRole: "owner" }
      : { id: applicant, displayName: "Applicant", clubRole: "member" };
    // Only fixed fixture SQL reaches psql. Never forward browser-provided SQL or identity.
    function rows(call) {
      return JSON.parse(sql(`SET ROLE authenticated; SET request.jwt.claim.sub='${user.id}';
        SELECT coalesce(json_agg(r), '[]') FROM public.${call} r;`));
    }
    return browse(chrome, { owner, user, approve, loseResponse, width, clubName }, async (name, args) => {
      if (name === "list_my_clubs") return { data: rows("list_my_clubs()") };
      if (name === "list_my_club_join_requests") return { data: rows("list_my_club_join_requests()") };
      if (owner && name === "list_pending_club_join_requests") {
        assert.equal(args.p_league_id, clubId);
        return { data: rows(`list_pending_club_join_requests('${clubId}')`) };
      }
      if (owner && name === "review_club_join_request") {
        assert.ok(!reviewed && requestId);
        assert.deepEqual(args, { p_request_id: requestId, p_approve: approve });
        const data = rows(`review_club_join_request('${requestId}',${approve})`);
        assert.equal(data[0].requester_id, applicant);
        reviewed = true;
        return { data };
      }
      assert.ok(!owner);
      if (name === "lookup_club_invite") {
        assert.equal(args.p_invite_code, "FIXTURE1");
        return { data: rows("lookup_club_invite('FIXTURE1')") };
      }
      if (name === "request_club_join") {
        assert.equal(args.p_league_id, clubId);
        assert.ok(!requestId, "duplicate submission");
        const data = rows(`request_club_join('${clubId}')`);
        requestId = data[0].request_id;
        assert.match(requestId, /^[0-9a-f-]{36}$/);
        return loseResponse ? { error: { message: "response lost" } } : { data };
      }
      assert.equal(name, "run_owner");
      assert.ok(requestId && !reviewed);
      await visit(true);
      return {};
    });
  }
  await visit(false);
  assert.ok(reviewed);
}

function testBrowser(t) {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find(name => spawnSync(name, ["--version"]).status === 0);
  if (!chrome && !process.env.GITHUB_ACTIONS) return t.skip("Chrome unavailable");
  assert.ok(chrome);
  return chrome;
}

module.exports = { verifyClubDecision, browse, browseFixture, clubAppRoutes, testBrowser };
