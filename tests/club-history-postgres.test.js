const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { randomBytes, randomInt } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { verifyClubDecision } = require("./support/club-browser.cjs");

const bin = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" }).stdout?.trim();
const available = bin && ["initdb", "pg_ctl", "psql"].every((name) => fs.existsSync(path.join(bin, name)));
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function disposableDatabase(t) {
  // A normal server is necessary: postgres --single bypasses row security after SET ROLE.
  // Never inherit connection settings, service files or a password from the caller.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-history-"));
  const data = path.join(dir, "data");
  const password = randomBytes(32).toString("hex");
  const passwordFile = path.join(dir, "password");
  const port = String(randomInt(49152, 65536));
  let started = false;
  t.after(() => {
    if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function run(name, args, input) {
    const env = { PATH: process.env.PATH, LC_ALL: "C", HOME: dir };
    if (name === "psql") env.PGPASSWORD = password;
    const result = spawnSync(path.join(bin, name), args, { encoding: "utf8", input, timeout: 30000, env });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout.trim();
  }

  fs.writeFileSync(passwordFile, password, { mode: 0o600 });
  run("initdb", ["-D", data, "--no-locale", "-E", "UTF8", "-U", "postgres",
    "-A", "scram-sha-256", "--pwfile", passwordFile]);
  fs.unlinkSync(passwordFile);
  run("pg_ctl", ["-D", data, "-l", path.join(dir, "db.log"), "-o", `-h 127.0.0.1 -k '' -p ${port}`, "-w", "start"]);
  started = true;
  return (sql) => run("psql", ["-XqAtw", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
    "-p", port, "-U", "postgres", "-d", "postgres"], sql);
}

test("club decisions use an isolated PostgreSQL server with row security", async (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  assert.ok(available, "Install PostgreSQL server binaries for the integration test");
  const sql = disposableDatabase(t);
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
