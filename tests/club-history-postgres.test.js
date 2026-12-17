const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { installClubFixture, read } = require("./support/club-fixture.cjs");
const test = require("node:test");
const { verifyClubDecision } = require("./support/club-browser.cjs");
const { available, disposableDatabase } = require("./support/postgres.cjs");

test("club decisions use an isolated PostgreSQL server with row security", async (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const { sql } = disposableDatabase(t);
  installClubFixture(sql);
  assert.equal(sql("SET ROLE authenticated; SELECT row_security_active('public.league_join_requests');"), "t");
  assert.equal(sql("BEGIN;\n" + read("tests/sql/club-history-checks.sql") + "\nROLLBACK;"), "club-history-checked");

  for (const scenario of [
    { title: "rejection after normal receipt", approve: false, loseResponse: false, width: 390 },
    { title: "approval after lost response", approve: true, loseResponse: true, width: 320 },
  ]) {
    await t.test(scenario.title, async (sub) => {
      const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
        .find((name) => spawnSync(name, ["--version"]).status === 0);
      if (!chrome && !process.env.GITHUB_ACTIONS) return sub.skip("Chrome unavailable");
      assert.ok(chrome, "Install Chrome for club verification");
      await verifyClubDecision({ chrome, sql, ...scenario });
    });
  }
});
