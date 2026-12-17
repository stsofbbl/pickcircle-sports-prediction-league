const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { available, disposableDatabase } = require("./support/postgres.cjs");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const baseline = read("prototypes/ranking-v1/preflight.sql");
const fixture = read("tests/sql/ranking-v1-save-visibility-fixture.sql");
const candidate = "supabase/release-candidates/koshien-official-integrity/";
const manifest = JSON.parse(read(candidate + "release-manifest.json"));
const core = ["events", "predictions", "scores", "results", "players", "league_members"];

function dataDigest(sql) {
  return sql(core.map((table) =>
    `SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM public.${table} t;`
  ).join("\n"));
}

// Compare actual digests too. Two different fixture schemas can both fail
// the recorded production check with the same count.
function inventory(sql, query) {
  const prefix = query.split("), expected(category,n,fingerprint) AS (")[0];
  return sql(`BEGIN READ ONLY; SET LOCAL search_path=public,extensions;
    ${prefix}) SELECT * FROM inventory ORDER BY category; ROLLBACK;`);
}

function inspect(sql, query, drift = "") {
  const statement = query.trim().replace(/;$/, "");
  const result = sql(`BEGIN ${drift ? "" : "READ ONLY"};
    SET LOCAL search_path=public,extensions;
    ${drift}
    SELECT json_agg(q ORDER BY q.category) FROM (${statement}) q;
    ROLLBACK;`);
  const rows = JSON.parse(result);
  const checks = Object.fromEntries(rows.map(({ category, ok, observed }) => [category, { ok, observed }]));
  assert.equal(Object.keys(checks).length, rows.length);
  return checks;
}

// pg_dump excludes temporary tables. Recreate only the fixture's case inputs
// and old-event snapshot, then execute the same ranking checks as CI.
function verifyRanking(sql) {
  const inputs = fixture.match(/CREATE TEMP TABLE inputs AS[^;]+;\s*GRANT SELECT ON inputs TO authenticated;/)[0];
  const snapshot = fixture.match(/CREATE TEMP TABLE legacy_snapshot AS[^;]+;/)[0];
  const files = [
    "prototypes/ranking-v1/save-visibility.sql",
    "prototypes/ranking-v1/finalize.sql",
    "prototypes/ranking-v1/membership-integrity.sql",
    "tests/sql/fixtures/ranking-v1-production-membership.sql",
    "prototypes/ranking-v1/api.sql",
    "tests/sql/ranking-v1-save-visibility-checks.sql",
    "tests/sql/ranking-v1-finalize-checks.sql",
    "tests/sql/ranking-v1-api-checks.sql",
    "prototypes/ranking-v1/management.sql",
    "tests/sql/ranking-v1-management-checks.sql",
    "tests/sql/ranking-v1-membership-checks.sql", // ends with ROLLBACK
  ];
  const sequence = ["tests/sql/ranking-v1-save-visibility-fixture.sql", ...files].join(" ");
  assert.ok(read(".github/workflows/yoso-tests.yml").includes(sequence), "review CI ranking test order");
  const results = sql([
    "BEGIN;", inputs, snapshot, "SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';",
    ...files.map(read),
  ].join("\n"));
  assert.equal(results.match(/^PASS:/gm)?.length, 5);
  assert.equal(sql("SELECT to_regnamespace('ranking_v1_private') IS NULL;"), "t");
}

test("restored ranking rehearsal distinguishes the four #58 additions from unexpected drift", (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const { sql, restoreCopy } = disposableDatabase(t);
  // Only the six shared tables have production-shaped definitions. Empty
  // dependencies support the first five #58 inputs, not the schedule RPCs.
  sql(fixture + `
    CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA extensions;
    CREATE TABLE public.matches(id uuid,event_id text);
    CREATE TABLE public.external_match_imports(external_key text,source text,source_url text,
      normalized_payload jsonb,event_id text,imported_match_id uuid);
    CREATE TABLE public.teams(event_id text,start_round int);
    CREATE TABLE public.event_teams(event_id text,metadata jsonb);
    COMMIT;`);
  const before = inspect(sql, baseline);
  const initialData = dataDigest(sql);
  const original = restoreCopy("before_drafts");
  assert.deepEqual(inspect(original, baseline), before);
  assert.equal(dataDigest(original), initialData);
  const initialInventory = inventory(sql, baseline);
  assert.equal(inventory(original, baseline), initialInventory);

  const changes = manifest.db_apply_order.slice(0, 5).map(({ path }) => read(path));
  sql(["BEGIN;", ...changes, "COMMIT;"].join("\n"));
  const after = inspect(sql, baseline);
  assert.equal(+after.constraints.observed, +before.constraints.observed + 1);
  assert.equal(+after.triggers.observed, +before.triggers.observed + 3);
  const restored = restoreCopy("after_drafts");
  assert.deepEqual(inspect(restored, baseline), after);
  assert.equal(dataDigest(restored), initialData);
  assert.equal(inventory(restored, baseline), inventory(sql, baseline));

  const query = execFileSync(process.execPath, ["scripts/ranking-preflight-after58.cjs"], { cwd: root, encoding: "utf8" });
  assert.equal(inventory(restored, query), initialInventory);
  const result = inspect(restored, query);
  const missing = inspect(original, query);
  assert.equal(Object.keys(before).length, 16);
  assert.equal(Object.keys(result).length, 21);
  // Preserve even the negative checks: synthetic data must never be certified for production.
  assert.equal(before.existing_ranking_events.ok, false);
  for (const [key, value] of Object.entries(before)) assert.deepEqual(result[key], value, key);
  // A role with SELECT but no visible club can see zero events. Prove the
  // count alone looks safe and must not be trusted in this session.
  const limitedRole = `
    GRANT SELECT ON public.profiles TO authenticated;
    GRANT USAGE ON SCHEMA extensions, yoso_admin_finalize_private TO authenticated;
    SET LOCAL ROLE authenticated;`;
  const limited = inspect(restored, query, limitedRole);
  assert.throws(() => inspect(restored, query, limitedRole + " SET LOCAL row_security = off;"),
    /query would be affected by row-level security policy/);
  assert.deepEqual(inspect(restored, query, "SET LOCAL row_security = off;"), result);
  assert.equal(limited.existing_ranking_events.ok, true);
  assert.equal(limited.inspection_visibility?.ok, false);
  assert.equal(result.inspection_visibility.ok, true);
  const additions = Object.keys(result).filter((key) => key !== "inspection_visibility" && !Object.hasOwn(before, key));
  for (const key of additions) {
    assert.equal(missing[key].ok, false, key);
    assert.equal(result[key].ok, true, key);
  }

  const privateSchema = "yoso_admin_finalize_private";
  for (const [category, drift] of [
    ["yoso_guard_koshien_draft_open", `GRANT EXECUTE ON FUNCTION ${privateSchema}.guard_koshien_draft_open() TO authenticated;`],
    ["yoso_keep_open_koshien_rounds_confirmed", "ALTER TABLE public.events DISABLE TRIGGER yoso_keep_open_koshien_rounds_confirmed;"],
    ["yoso_require_koshien_draft_open_permit", `ALTER FUNCTION ${privateSchema}.require_koshien_draft_open_permit() SECURITY INVOKER;`],
    ["yoso_import_event_identity_unique", read(candidate + "rollback-import-identity.sql")],
    ["yoso_guard_koshien_draft_open", `CREATE OR REPLACE FUNCTION ${privateSchema}.guard_koshien_draft_open()
      RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'drift'; END $$;`],
    ["yoso_guard_koshien_draft_open", `ALTER FUNCTION ${privateSchema}.guard_koshien_draft_open() SET search_path=public;`],
    ["yoso_import_event_identity_unique", read(candidate + "rollback-import-identity.sql") +
      "ALTER TABLE public.events ADD CONSTRAINT yoso_import_event_identity_unique UNIQUE(id, preset_type, season);"],
    ["triggers", `CREATE TRIGGER yoso_guard_koshien_draft_open BEFORE UPDATE ON public.scores
       FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`],
    ["core_tables_rls_disabled", "ALTER TABLE public.predictions DISABLE ROW LEVEL SECURITY;"],
    ["constraints", "ALTER TABLE public.events ADD CONSTRAINT extra CHECK (true);"],
  ]) {
    const changed = inspect(restored, query, drift);
    assert.equal(changed[category].ok, false, category);
    assert.notDeepEqual(changed[category], result[category], category);
    assert.deepEqual(inspect(restored, query), result);
  }
  for (const copy of [original, restored]) {
    assert.equal(copy("SET ROLE authenticated; SELECT row_security_active('public.predictions');"), "t");
    verifyRanking(copy);
    assert.equal(dataDigest(copy), initialData);
  }
  assert.deepEqual(inspect(restored, query), result);
});
