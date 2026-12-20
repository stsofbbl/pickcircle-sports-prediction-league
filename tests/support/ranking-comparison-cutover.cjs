// Rehearse both installation orders on synthetic restore clusters only.
const assert = require("node:assert/strict");
const { rows, schedule } = require("./ranking-hold-schedule.cjs");
const { holding } = require("./ranking-hold-switch.cjs");
const { compete, installComparison, removeComparison, setupSql, removalSql } = require("./ranking-checked-save.cjs");

const intact = "SELECT ranking_v1_private.comparison_intact();";
const brokenComparison = `CREATE OR REPLACE FUNCTION ranking_v1_private.compare_prediction(p_actual jsonb) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'unexpected body'; END $$;`;
const legacyUpdate = `UPDATE public.predictions SET payload='{"legacy":false}'
  WHERE event_id='legacy' AND user_id=auth.uid() RETURNING payload='{"legacy":false}'::jsonb;`;

function verifyComparisonDrift(run, { actor, status, oldSaveSql, toggle }) {
  const changes = [
    `CREATE TRIGGER redundant_comparison BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
      FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.route_prediction();`,
    "ALTER TABLE public.predictions DISABLE TRIGGER ranking_v1_require_comparison;",
    "DROP TRIGGER ranking_v1_require_comparison ON public.predictions;",
    "ALTER TABLE public.predictions DISABLE ROW LEVEL SECURITY;",
    "ALTER FUNCTION public.ranking_v1_api_pick_revision(uuid,text,uuid) VOLATILE;",
    "GRANT SELECT ON ranking_v1_private.pick_revisions TO authenticated;",
    "ALTER TABLE ranking_v1_private.pick_revisions DISABLE ROW LEVEL SECURITY;",
    "DROP FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid);",
    "DROP FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid);",
    "ALTER FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid) SECURITY DEFINER;",
    "ALTER FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid) RESET ALL;",
    "GRANT EXECUTE ON FUNCTION ranking_v1_private.route_prediction() TO authenticated;",
    "GRANT EXECUTE ON FUNCTION ranking_v1_private.compare_prediction(jsonb) TO authenticated;",
    "ALTER FUNCTION ranking_v1_private.compare_prediction(jsonb) SECURITY DEFINER;",
    "DROP FUNCTION ranking_v1_private.compare_prediction(jsonb);",
    "GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid) TO anon;",
    "REVOKE EXECUTE ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid) FROM authenticated;",
    "CREATE FUNCTION public.ranking_v1_api_checked_save() RETURNS boolean LANGUAGE sql AS 'SELECT false';",
    brokenComparison,
  ];
  installComparison(run);
  assert.equal(run(intact), "t");
  const sync = schedule("auto_sync_koshien_official_schedule", rows(11).slice(0, 33));
  for (const change of changes) {
    assert.equal(run(actor(1, change) + legacyUpdate + "ROLLBACK;"), "t", change);
    assert.equal(run(`BEGIN; ${change} SET LOCAL ROLE service_role;
      SELECT (${sync}->>'changed')::int=32; RESET ROLE;
      SELECT total_score=25 FROM public.scores WHERE event_id='legacy'; ROLLBACK;`), "t\nt", change);
    assert.equal(JSON.parse(run(actor(2, change) + status + "ROLLBACK;")).paused, true, change);
    assert.throws(() => run(actor(2, change) + oldSaveSql), /ranking writes paused/, change);
    assert.throws(() => run("BEGIN;" + toggle(true) + change + toggle(false) + "ROLLBACK;"),
      /incomplete comparison gate/, change);
  }
  assert.equal(run(intact), "t");
  assert.equal(JSON.parse(run(actor(2) + status + "ROLLBACK;")).paused, false);
}

// A fault in the shared trigger itself still affects both event types. Rehearse
// restoring its verified definition without dropping the trigger or lifting the hold.
async function verifyLegacyRecovery(copy, { actor, toggle, paused, save, history }) {
  const run = copy.sql;
  installComparison(run);
  assert.equal(run(intact), "t");
  const definition = name => run(`SELECT pg_get_functiondef('ranking_v1_private.${name}'::regprocedure);`);
  const compare = definition("compare_prediction(jsonb)");
  const route = definition("route_prediction()");
  const id = run(actor(1) + "SELECT id FROM public.predictions WHERE event_id='legacy' AND user_id=auth.uid(); COMMIT;");
  assert.match(id, /^\d+$/);
  const protectedHistory = history(run, id);
  run(brokenComparison);
  assert.equal(paused(run), true);
  run(toggle(true));
  assert.equal(run(actor(1) + legacyUpdate + "COMMIT;"), "t");
  assert.equal(run(actor(2) + `INSERT INTO public.predictions(event_id,user_id,payload)
    VALUES ('legacy',auth.uid(),'{"legacy":true}') RETURNING true;
    DELETE FROM public.predictions WHERE event_id='legacy' AND user_id=auth.uid() RETURNING true;
    ROLLBACK;`), "t\nt");
  run(compare);
  assert.equal(run(intact), "t");
  assert.equal(paused(run), true);
  const after = history(run);
  run(`CREATE OR REPLACE FUNCTION ranking_v1_private.route_prediction() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'route unavailable'; END $$;`);
  assert.equal(run(intact), "f");
  assert.throws(() => run(actor(1) + legacyUpdate), /route unavailable/);
  assert.throws(() => run(toggle(false)), /incomplete comparison gate/);
  const repair = "BEGIN; SET LOCAL lock_timeout='250ms';" + route + ";" + intact;
  assert.equal(run(repair), "t"); // disconnect before commit
  assert.equal(run(intact), "f");
  await holding(copy, actor(1) + `SELECT payload='{"legacy":false}'::jsonb FROM public.predictions WHERE id=${id};`, () => {
    assert.throws(() => run("BEGIN; SET LOCAL lock_timeout='250ms';" + removalSql + "COMMIT;"), /lock timeout/);
    assert.equal(run(repair + "COMMIT;"), "t");
    assert.equal(run(actor(1) + legacyUpdate + "ROLLBACK;"), "t");
    assert.equal(paused(run), true);
    assert.throws(() => run(save), /ranking writes paused/);
  });
  run(toggle(false));
  assert.equal(paused(run), false);
  assert.throws(() => run(save), /ranking prediction comparison required/);
  assert.equal(history(run), after);
  assert.equal(history(run, id), protectedHistory);
}

async function verifyQueuedClient(copy, { save, remove, switchSql, verifyGate }) {
  // The old client is already blocked on the table when installation ends.
  for (const disconnect of [true, false]) {
    const result = await compete(copy, "BEGIN;\n" + setupSql + "\nSELECT true;", save + "ROLLBACK;", disconnect);
    if (disconnect) assert.deepEqual(result, { status: "fulfilled", value: "t" });
    else {
      assert.equal(result.status, "rejected");
      assert.match(result.reason.message, /ranking prediction comparison required/);
    }
  }
  copy.sql(remove);
  verifyGate(copy.sql, { withComparison: true });
  // Reinstall the switch after the comparison layer, as in the HTTP fixture.
  copy.sql(switchSql);
  assert.equal(copy.sql("SELECT comparison_required FROM ranking_v1_private.write_gate;"), "t");
  copy.sql(remove);
  removeComparison(copy.sql);
  verifyGate(copy.sql);
}

async function verifyPausedRestore(copy, restore, { actor, club, cup, save, toggle, paused, snapshot,
  original, changed, history, verifyPrivacy }) {
  const run = copy.sql;
  const checked = (order, expected) => actor(2) + `SELECT public.ranking_v1_api_checked_save(
    '${club}','${cup}',auth.uid(),'${JSON.stringify(order)}','${JSON.stringify(expected)}',
    public.ranking_v1_api_pick_revision('${club}','${cup}',auth.uid()))
    ->'prediction'='${JSON.stringify(order)}'::jsonb;`;
  await holding(copy, save, () => {
    assert.throws(() => installComparison(run), /could not obtain lock/);
    assert.equal(run("SELECT comparison_required FROM ranking_v1_private.write_gate;"), "f");
  });
  verifyPrivacy(run);
  run(toggle(true));
  const before = history(run);
  installComparison(run);
  assert.equal(history(run), before);
  assert.throws(() => run(checked(original, changed)), /ranking writes paused/);
  run(toggle(false));
  await holding(copy, checked(original, changed), () => {
    assert.throws(() => run("BEGIN; SET LOCAL lock_timeout='250ms';" + removalSql + "COMMIT;"), /lock timeout/);
    assert.equal(run("SELECT ranking_v1_private.comparison_intact();"), "t");
  });
  assert.deepEqual(snapshot(run).ownPrediction, original);
  run(toggle(true));
  const latest = history(run);
  const ownRevision = sql => sql(actor(2) +
    `SELECT public.ranking_v1_api_pick_revision('${club}','${cup}',auth.uid()); COMMIT;`);
  const latestRevision = ownRevision(run);
  const restored = restore(copy).sql;
  assert.equal(history(restored), latest);
  assert.equal(ownRevision(restored), latestRevision);
  assert.equal(paused(restored), true);
  assert.throws(() => restored(checked(changed, original)), /ranking writes paused/);
  // Disconnect after the last DROP, then retry the removal to completion.
  assert.equal(restored("BEGIN;" + removalSql + "SELECT NOT ranking_v1_private.comparison_intact();"), "t");
  assert.equal(restored("SELECT ranking_v1_private.comparison_intact();"), "t");
  removeComparison(restored);
  assert.throws(() => restored(toggle(false)), /incomplete comparison gate/);
  assert.equal(restored("SELECT paused FROM ranking_v1_private.write_gate;"), "t");
  assert.throws(() => restored(save), /ranking writes paused/);
  assert.equal(history(restored), latest);
  installComparison(restored);
  assert.notEqual(ownRevision(restored), latestRevision);
  restored(toggle(false));
  assert.throws(() => restored(save), /ranking prediction comparison required/);
  assert.equal(restored(checked(changed, original) + "COMMIT;"), "t");
  verifyPrivacy(restored);
  assert.equal(history(run), latest);
}

module.exports = { verifyComparisonDrift, verifyLegacyRecovery, verifyQueuedClient, verifyPausedRestore };
