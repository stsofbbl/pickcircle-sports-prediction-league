const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { available, disposableDatabase } = require("./support/postgres.cjs");
const { holding } = require("./support/ranking-hold-switch.cjs");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const candidate = file => read("supabase/release-candidates/koshien-official-integrity/" + file + ".sql");

// Retain the synthetic scores, submission and three imports immediately
// after the fixture has tested removing the import constraints.
function seed(sql) {
  for (const file of [
    "tests/sql/koshien-admin-finalize-setup.sql",
    "tests/sql/fixtures/koshien-production-reopen.sql",
    "supabase/migrations/20261124000000_admin_finalize_koshien_results.sql",
    "tests/sql/fixtures/koshien-lifecycle-setup.sql",
    "tests/sql/fixtures/koshien-lifecycle-production-functions.sql",
    "supabase/migrations/20261124100000_guard_koshien_draft_open.sql",
    "supabase/migrations/20261124110000_keep_open_koshien_rounds_confirmed.sql",
    "supabase/migrations/20261124120000_keep_confirmed_koshien_start_rounds.sql",
  ]) sql(read(file));
  const lifecycle = execFileSync("python3", ["scripts/assemble-koshien-integrity-test.py",
    "tests/sql/koshien-lifecycle-integration.sql"], { cwd: root, encoding: "utf8" });
  const marker = candidate("rollback-import-identity").trim();
  const end = lifecycle.indexOf("\nROLLBACK;", lifecycle.indexOf(marker));
  assert.ok(lifecycle.includes(marker) && end > 0 && end === lifecycle.lastIndexOf("\nROLLBACK;"));
  sql(lifecycle.slice(0, end) + "\nCOMMIT;");
}

const tables = ["events", "matches", "external_match_imports"];
// Rehearsal only. Prevent waiting behind an existing reader with
// partially acquired DDL locks. The unmodified SQL is tested separately.
const prelock = "LOCK TABLE public.events, public.matches, public.external_match_imports " +
  "IN ACCESS EXCLUSIVE MODE NOWAIT;\n";
const timeout = "SET LOCAL lock_timeout='150ms';";

const member = "SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';";
const readPicks = "SELECT count(*) FROM public.phase1_picks WHERE event_id='lifecycle-draft';";
const readAsMember = "BEGIN;" + timeout + member + readPicks + "COMMIT;";

test("Koshien import locks, rollback and recovery preserve predictions through the last archived edit", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const cluster = disposableDatabase(t, { archiveWal: true });
  const db = cluster.createDatabase("koshien_import_test");
  const { sql } = db;
  seed(sql);
  const fingerprint = () => sql(candidate("data-fingerprint"));
  const baseline = fingerprint();
  const baselineRows = baseline.split("\n");
  assert.equal(baselineRows.length, 9);
  assert.match(baseline, /^external_match_imports\|3\|/m);
  assert.match(baseline, /^phase1_picks\|8\|/m);
  assert.equal(sql("SELECT total_score FROM public.scores WHERE event_id='test-finalize';"), "30");
  const installed = () => sql("SELECT count(*) FROM pg_constraint WHERE conname IN (" +
    "'yoso_import_event_identity','yoso_import_match_event','yoso_import_identity'," +
    "'yoso_import_event_identity_unique','yoso_import_match_identity_unique');");
  const { wal } = cluster;
  wal.backup();
  let updated;
  for (const apply of [true, false]) {
    const ddl = candidate(apply ? "import-identity" : "rollback-import-identity");
    await checkContention(db, { ddl, apply, installed, fingerprint });
    if (apply) {
      editPrediction(sql, 2);
      const changed = fingerprint().split("\n").filter((row, i) => row !== baselineRows[i]);
      assert.deepEqual(changed.map(row => row.split("|")[0]), ["phase1_picks", "predictions"]);
      updated = fingerprint();
      wal.mark("reopened");
    }
  }
  const after = fingerprint();
  for (const file of ["import-identity", "rollback-import-identity"]) {
    sql("BEGIN;" + timeout + prelock + candidate(file) + "\nCOMMIT;");
    assert.equal(fingerprint(), after);
  }
  assert.equal(installed(), "0");
  assert.equal(after, updated);
  wal.mark("reverted");
  verifyRecovery({ sql, wal, baseline, updated, fingerprint, installed });
});

async function checkContention(db, { ddl, apply, installed, fingerprint }) {
  const { sql } = db;
  const before = fingerprint();
  const previous = apply ? "0" : "5";
  const expected = apply ? "5" : "0";
  assert.equal(installed(), previous);
  assert.equal(sql(readAsMember), "8");
  for (const table of tables) {
    await holding(db, "BEGIN; SELECT true FROM public." + table + " LIMIT 1;", async () => {
      assert.throws(() => sql("BEGIN;" + timeout + ddl + "\nCOMMIT;"), /lock timeout/);
      assert.throws(() => sql("BEGIN;" + timeout + prelock + ddl + "\nCOMMIT;"), /could not obtain lock/);
    });
    assert.equal(fingerprint(), before);
    assert.equal(installed(), previous);
  }
  for (const disconnect of [true, false]) {
    await holding(db, "BEGIN;\n" + ddl + "\nSELECT true;", async pid => {
      const locks = sql("SELECT relname FROM pg_locks l JOIN pg_class c ON c.oid=l.relation " +
        "WHERE l.pid=" + pid + " AND l.granted AND l.mode='AccessExclusiveLock' " +
        "AND relname IN ('events','matches','external_match_imports') ORDER BY relname;");
      assert.deepEqual(locks.split("\n"), [...tables].sort());
      for (const table of tables) {
        assert.throws(() => sql("BEGIN;" + timeout + "SELECT 1 FROM public." + table + " LIMIT 1;COMMIT;"), /lock timeout/);
      }
      // Direct table visibility is not a proxy for the participant's RLS path.
      assert.equal(sql("BEGIN;" + timeout + readPicks + "COMMIT;"), "8");
      assert.throws(() => sql(readAsMember), /lock timeout/);
      assert.throws(() => editPrediction(sql, 4), /lock timeout/);
    }, { disconnect });
    assert.equal(fingerprint(), before);
    assert.equal(installed(), disconnect ? previous : expected);
    assert.equal(sql(readAsMember), "8");
  }
}

function verifyRecovery({ sql, wal, baseline, updated, fingerprint, installed }) {
  // A later committed prediction is missing if its WAL has not been archived.
  editPrediction(sql, 3);
  const tail = fingerprint();
  assert.notEqual(tail, updated);
  wal.interruptBeforeArchive();
  for (const [options, expected, constraints, captain] of [
    [{ useArchive: false }, baseline, "0", 1],
    [{ until: "reopened" }, updated, "5", 2],
    [{ until: "reverted" }, updated, "0", 2],
    [{}, updated, "0", 2],
  ]) {
    // db.sql follows the active temporary cluster, including after restore.
    wal.restore(options, () => {
      assert.equal(fingerprint(), expected);
      assert.notEqual(fingerprint(), tail);
      assert.equal(installed(), constraints);
      assert.equal(sql(`SELECT pick_order FROM public.phase1_picks
        WHERE event_id='lifecycle-draft' AND captain;`), String(captain));
      assert.equal(sql(`BEGIN; SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
        SELECT count(*) FROM public.phase1_picks WHERE event_id='lifecycle-draft';
        SELECT count(*) FROM public.predictions WHERE event_id='lifecycle-draft'; ROLLBACK;`), "0\n0");
    });
  }
}

function editPrediction(sql, captain) {
  assert.equal(sql(`BEGIN; ${timeout} ${member}
    WITH picks AS (
      SELECT array_agg(id ORDER BY seed) AS ids FROM (
        SELECT id,seed FROM public.teams WHERE event_id='lifecycle-draft' AND start_round=1 ORDER BY seed LIMIT 8
      ) eligible
    )
    SELECT public.save_koshien_phase1_prediction('lifecycle-draft',ids,ids[${captain}],
      '{"fixture":true}'::jsonb)->>'pickCount' FROM picks; COMMIT;`), "8");
}
