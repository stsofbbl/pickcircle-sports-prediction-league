const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { holding } = require("./support/ranking-hold-switch.cjs");
const { available, disposableDatabase } = require("./support/postgres.cjs");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const roles = "CREATE ROLE authenticator NOLOGIN NOINHERIT; GRANT authenticated, anon TO authenticator;";
const club = "'00000000-0000-0000-0000-000000000010'";
const cup = "'a0000000-0000-4000-8000-000000000005'";

function fixture(t) {
  const cluster = disposableDatabase(t);
  const db = cluster.createDatabase("ranking_hold_test");
  const files = [
    "tests/sql/ranking-v1-save-visibility-fixture.sql",
    "prototypes/ranking-v1/save-visibility.sql",
    "prototypes/ranking-v1/finalize.sql",
    "prototypes/ranking-v1/membership-integrity.sql",
    "tests/sql/fixtures/ranking-v1-production-membership.sql",
    "prototypes/ranking-v1/api.sql",
    "prototypes/ranking-v1/management.sql",
  ];
  db.sql(files.map(read).join("\n") + `
    ${roles}
    SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
    SELECT public.ranking_v1_api_open(${club},${cup},auth.uid(),
      public.ranking_v1_api_create_draft(${club},${cup},auth.uid(),'Practice','soccer',
        now()+interval '2 days',(SELECT config FROM inputs))->>'revision');
    COMMIT;`);
  return db;
}

function actor(id, query) {
  return `BEGIN; SET LOCAL SESSION AUTHORIZATION authenticator;
    SET LOCAL ROLE ${id ? "authenticated" : "anon"};
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${id}';
    SELECT ${query}; COMMIT;`;
}
const status = `public.ranking_v1_api_write_status(${club},auth.uid())->>'paused'`;
const snapshot = `public.ranking_v1_api_read(${club},auth.uid(),'snapshot',${cup},NULL,false)`;
const required = `SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
  AND proname IN ('ranking_v1_api_read','ranking_v1_api_write_status','ranking_v1_api_checked_save');`;

// Exclude only the gate and its replaceable concurrency markers.
function records(run) {
  const tables = ["public.events", "public.predictions", "public.scores", "public.results",
    "ranking_v1_private.prediction_players", "ranking_v1_private.finalize_receipts"];
  return run(tables.map(table => `SELECT count(*),md5(jsonb_agg(to_jsonb(r)
    ORDER BY to_jsonb(r)::text COLLATE "C")::text) FROM ${table} r;`).join("\n"));
}

function restore(t, dump) {
  const cluster = disposableDatabase(t);
  cluster.sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;" + roles);
  const restored = cluster.createDatabase("ranking_hold_test");
  restored.restore(dump);
  return restored.sql;
}

const first = {version: 1, candidateIds: ["a","b","c","d"]};
const second = {version: 1, candidateIds: ["b","d","a","c"]};
const json = pick => pick ? `'${JSON.stringify(pick)}'::jsonb` : "NULL";
const legacySave = actor(2, `public.ranking_v1_api_save(${club},${cup},auth.uid(),${json(first)})`);
function checked(view, pick, id = 2) {
  return actor(id, `public.ranking_v1_api_checked_save(${club},${cup},auth.uid(),
    ${json(pick)},${json(view.ownPrediction)},'${view.pickRevision}')`);
}

test("ranking client extension preserves submissions through a paused rollback and reinstall", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const db = fixture(t);
  const run = db.sql;
  assert.equal(run(required), "0");
  const plan = require("../prototypes/ranking-compat/plan.cjs");
  run(legacySave);
  run(plan.stage);
  assert.throws(() => run(legacySave), /ranking writes paused/);
  run(plan.install);
  assert.equal(run(required), "3");
  assert.equal(run(actor(2, status)), "true");
  const view = () => JSON.parse(run(actor(2, snapshot)));
  assert.equal(view().paused, true);
  assert.deepEqual(view().ownPrediction, first);
  assert.throws(() => run(checked(view(), second)), /ranking writes paused/);
  const paused = view();
  for (const [id, expected] of [[0, /permission denied/], [3, /ranking scope denied/]]) {
    for (const sql of [actor(id, status), actor(id, snapshot), checked(paused, second, id)]) {
      assert.throws(() => run(sql), expected);
    }
  }
  run(plan.resume);
  assert.equal(view().paused, false);
  assert.throws(() => run(legacySave), /comparison required/);
  const before = view();
  run(checked(before, second));
  assert.throws(() => run(checked(before, first)), /ranking prediction changed/);
  assert.deepEqual(view().ownPrediction, second);
  const owner = JSON.parse(run(actor(1, snapshot)));
  assert.equal(owner.ownPrediction, null);
  assert.deepEqual(owner.publishedPredictions, []);
  // Finalize a separate closed tournament while the first one remains open.
  const final = "'finalize-case'";
  const review = `public.ranking_v1_api_review(${club},${final},auth.uid())->>'revision'`;
  const revision = run(actor(1, review));
  assert.match(revision, /^[a-f0-9]{32}$/);
  const finalize = actor(1, `public.ranking_v1_api_finalize(${club},${final},auth.uid(),
    '${revision}',${json(first)})`);
  assert.equal(JSON.parse(run(finalize)).recovered, false);
  const rankings = actor(2, `public.ranking_v1_api_read(${club},auth.uid(),'snapshot',${final},NULL,false)->'ranking'`);
  const published = JSON.parse(run(rankings));
  assert.deepEqual(published.map(row => row.score), [32.8, 11.6]);
  const saved = view();
  assert.throws(() => run(plan.retire), /pause required/);
  run(plan.pause);
  const baseline = records(run);
  const copy = restore(t, db.backup());
  assert.equal(records(copy), baseline);
  assert.equal(copy(actor(2, status)), "true");
  assert.deepEqual(JSON.parse(copy(actor(2, snapshot))).ownPrediction, second);
  assert.deepEqual(JSON.parse(copy(rankings)), published);
  copy(plan.retire);
  assert.equal(records(copy), baseline);
  assert.throws(() => copy(legacySave), /ranking writes paused/);
  run(plan.retire);
  assert.equal(records(run), baseline);
  assert.equal(run(required), "0");
  assert.throws(() => run(legacySave), /ranking writes paused/);
  assert.equal(run("SELECT total_score=25 FROM public.scores WHERE event_id='legacy';"), "t");
  run(plan.install);
  assert.deepEqual(view().ownPrediction, second);
  assert.notEqual(view().pickRevision, saved.pickRevision);
  assert.equal(records(run), baseline);
  run(plan.resume);
  assert.equal(JSON.parse(run(finalize)).recovered, true);
  assert.deepEqual(JSON.parse(run(rankings)), published);
  assert.equal(records(run), baseline);
  assert.throws(() => run(checked(saved, first)), /ranking prediction changed/);
  run(checked(view(), first));
  assert.deepEqual(view().ownPrediction, first);
});

test("migration stops on incompatible catalogs, interrupted cutovers and active readers", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const plan = require("../prototypes/ranking-compat/plan.cjs");
  const db = fixture(t);
  const run = db.sql;
  const interrupt = sql => run(sql.replace(/COMMIT;$/, "")); // close the connection before commit
  run(plan.stage);
  interrupt(plan.install);
  assert.equal(run(required), "0");
  assert.throws(() => run(legacySave), /ranking writes paused/);
  run(plan.install);
  interrupt(plan.retire);
  assert.equal(run(actor(2, status)), "true");
  const read = "public.ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean)";
  run("GRANT EXECUTE ON FUNCTION " + read + " TO anon;");
  assert.throws(() => run(plan.resume), /interface drift/);
  assert.throws(() => run(plan.retire), /interface drift/);
  run("REVOKE EXECUTE ON FUNCTION " + read + " FROM anon;");
  assert.equal(run(actor(2, status)), "true");
  await holding(db, "BEGIN; SELECT EXISTS(SELECT FROM public.events);", () => {
    assert.throws(() => run(plan.retire), /could not obtain lock/);
    assert.equal(run(actor(2, status)), "true");
  });
  for (const drift of [
    "ALTER TABLE public.predictions DISABLE ROW LEVEL SECURITY;",
    "ALTER TABLE ranking_v1_private.write_gate DISABLE ROW LEVEL SECURITY;",
    "GRANT UPDATE ON ranking_v1_private.write_gate TO authenticated;",
    "ALTER TABLE public.scores DISABLE TRIGGER ranking_v1_score_guard;",
    "REVOKE EXECUTE ON FUNCTION public.ranking_v1_api_list(uuid,uuid) FROM authenticated;",
    "CREATE FUNCTION public.ranking_v1_api_read() RETURNS boolean LANGUAGE sql AS 'SELECT true';",
    "ALTER FUNCTION public.ranking_v1_api_write_status(uuid,uuid) SECURITY INVOKER;",
    "ALTER FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid) SECURITY DEFINER;",
  ]) {
    assert.throws(() => run(plan.resume.replace("BEGIN;", "BEGIN; "+drift)),
      /interface drift|incomplete ranking gate|unexpected #60 baseline/, drift);
    assert.equal(run(actor(2, status)), "true");
  }
  const suppressUpdate = `
    CREATE FUNCTION pg_temp.cancel_update() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER cancel_update BEFORE UPDATE ON ranking_v1_private.write_gate
      FOR EACH ROW EXECUTE FUNCTION pg_temp.cancel_update();`;
  const inject = (step, fault) => step.replace("BEGIN;", () => "BEGIN; " + fault);
  assert.throws(() => run(inject(plan.resume, suppressUpdate)), /gate state mismatch/);
  run(plan.resume);
  assert.equal(run(actor(2, status)), "false");
  assert.throws(() => run(inject(plan.pause, suppressUpdate)), /gate state mismatch/);
  assert.throws(() => run(inject(plan.pause,
    "ALTER FUNCTION ranking_v1_private.set_hold(boolean) STABLE;")), /interface drift/);
  assert.equal(run(actor(2, status)), "false");
  // Status reads can be broken when an emergency stop is most important.
  run("REVOKE EXECUTE ON FUNCTION " + read + " FROM authenticated;");
  run(plan.pause);
  assert.throws(() => run(legacySave), /ranking writes paused/);
});
