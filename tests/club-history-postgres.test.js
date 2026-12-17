const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const bin = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" }).stdout?.trim();
const available = bin && ["initdb", "postgres"].every((name) => fs.existsSync(path.join(bin, name)));

test("reviewed club requests stay distinct from pending and active membership in PostgreSQL", (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  assert.ok(available, "Install PostgreSQL server binaries for the integration test");
  // Single-user mode operates only on this disposable cluster. No network or shared DB.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function run(name, args, input) {
    const result = spawnSync(path.join(bin, name), args, {
      encoding: "utf8", input, timeout: 30000, env: { PATH: process.env.PATH, LC_ALL: "C" },
    });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.doesNotMatch(result.stderr, /(?:ERROR|FATAL|PANIC):/);
    return result.stdout;
  }
  run("initdb", ["-D", dir, "--no-locale", "-E", "UTF8", "-A", "reject"]);
  const files = [
    "tests/sql/club-history-setup.sql",
    "supabase/migrations/20260726150000_add_club_membership_workflow.sql",
    "supabase/migrations/20260727050621_fix_review_club_join_request_ambiguous_conflict.sql",
    "supabase/migrations/20260727144206_add_safe_club_and_account_deletion.sql",
    "tests/sql/club-history-checks.sql",
  ];
  // postgres --single -j separates commands with a blank line after a semicolon.
  const input = files.map((file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8")
    .replace(/^[ \t]*\r?\n/gm, "").trim()).join("\n\n");
  const output = run("postgres", ["--single", "-j", "-D", dir, "postgres"], input + "\n\n");
  assert.match(output, /club-history-checked/);
});
