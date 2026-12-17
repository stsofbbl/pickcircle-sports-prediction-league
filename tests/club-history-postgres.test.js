const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { verifyClubDecision } = require("./support/club-browser.cjs");
const { available, disposableDatabase } = require("./support/postgres.cjs");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("club decisions use an isolated PostgreSQL server with row security", async (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const { sql } = disposableDatabase(t);
  sql([
    "tests/sql/club-history-setup.sql",
    "supabase/migrations/20260726150000_add_club_membership_workflow.sql",
    "supabase/migrations/20260727050621_fix_review_club_join_request_ambiguous_conflict.sql",
    "supabase/migrations/20260727144206_add_safe_club_and_account_deletion.sql",
  ].map(read).join("\n"));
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
