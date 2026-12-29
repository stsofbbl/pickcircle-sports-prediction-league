const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

test("offline catalog check rejects drift, malformed inputs and reused files without logging private values", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yoso-private-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sql = fs.readFileSync(path.join(__dirname,
    "../supabase/release-candidates/koshien-http-conflict/restore-catalog-fingerprint.sql"), "utf8");
  const names = [...sql.split(/categories\s*\(\s*category\s*\)\s+AS\s*\(\s*VALUES/i)[1].matchAll(/\('([a-z_]+)'\)/g)].map(m => m[1]);
  assert.equal(names.length, 18);
  const rows = names.map(name => name + "|1|" + "a".repeat(32));
  const files = ["before", "after", "restored"].map(name => path.join(dir, name));
  const run = (expected, args = files) => {
    const result = spawnSync(process.execPath, [path.join(__dirname, "../scripts/check-restore-catalog.cjs"), ...args], { encoding: "utf8" });
    assert.equal(result.status, expected);
    assert.doesNotMatch(result.stderr + result.stdout, /yoso-private-|PRIVATE|a{32}/);
    return result.stderr;
  };
  files.forEach(file => fs.writeFileSync(file, rows.join("\n") + "\n"));
  fs.writeFileSync(files[2], [...rows].reverse().join("\r\n"));
  run(0);
  run(2, [files[0], files[0], files[2]]);
  run(2, [files[0], files[1], path.join(dir, "PRIVATE")]);
  fs.writeFileSync(files[1], rows.join("\n").replace("roles|1", "roles|2"));
  assert.match(run(1), /source changed roles/);
  fs.writeFileSync(files[2], rows.join("\n").replace("app_functions|1|a", "app_functions|1|b"));
  assert.match(run(1), /restore differs app_functions/);
  for (const bad of ["", rows.slice(1).join("\n"), [...rows.slice(1), rows[1]].join("\n"),
    rows.join("\n").replace("roles|1", "roles|-1"), rows.join("\n").replace("roles", "PRIVATE"),
    rows.join("\n").slice(0, -1)]) {
    fs.writeFileSync(files[2], bad);
    run(2);
  }
});
