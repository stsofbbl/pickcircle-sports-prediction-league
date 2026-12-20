// Rehearse both installation orders on synthetic restore clusters only.
const assert = require("node:assert/strict");
const { holding } = require("./ranking-hold-switch.cjs");
const { compete, installComparison, removeComparison, setupSql, removalSql } = require("./ranking-checked-save.cjs");

function verifyComparisonDrift(run, { actor, status, oldSaveSql, toggle }) {
  const intact = "SELECT ranking_v1_private.comparison_intact();";
  const changes = [
    `CREATE TRIGGER redundant_comparison BEFORE INSERT OR UPDATE OR DELETE ON public.predictions
      FOR EACH ROW EXECUTE FUNCTION ranking_v1_private.compare_prediction();`,
    "ALTER TABLE public.predictions DISABLE TRIGGER ranking_v1_require_comparison;",
    "DROP TRIGGER ranking_v1_require_comparison ON public.predictions;",
    "ALTER TABLE public.predictions DISABLE ROW LEVEL SECURITY;",
    "DROP FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb);",
    "DROP FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb);",
    "ALTER FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb) SECURITY DEFINER;",
    "ALTER FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb) RESET ALL;",
    "GRANT EXECUTE ON FUNCTION ranking_v1_private.compare_prediction() TO authenticated;",
    "GRANT EXECUTE ON FUNCTION public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb) TO anon;",
    "REVOKE EXECUTE ON FUNCTION public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb) FROM authenticated;",
    "CREATE FUNCTION public.ranking_v1_api_checked_save() RETURNS boolean LANGUAGE sql AS 'SELECT false';",
    `CREATE OR REPLACE FUNCTION ranking_v1_private.compare_prediction() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'unexpected body'; END $$;`,
  ];
  installComparison(run);
  assert.equal(run(intact), "t");
  for (const change of changes) {
    assert.equal(JSON.parse(run(actor(2, change) + status + "ROLLBACK;")).paused, true, change);
    assert.throws(() => run(actor(2, change) + oldSaveSql), /ranking writes paused/, change);
    assert.throws(() => run("BEGIN;" + toggle(true) + change + toggle(false) + "ROLLBACK;"),
      /incomplete comparison gate/, change);
  }
  assert.equal(run(intact), "t");
  assert.equal(JSON.parse(run(actor(2) + status + "ROLLBACK;")).paused, false);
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
    '${club}','${cup}',auth.uid(),'${JSON.stringify(order)}','${JSON.stringify(expected)}')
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
  const restored = restore(copy).sql;
  assert.equal(history(restored), latest);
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
  restored(toggle(false));
  assert.throws(() => restored(save), /ranking prediction comparison required/);
  assert.equal(restored(checked(changed, original) + "COMMIT;"), "t");
  verifyPrivacy(restored);
  assert.equal(history(run), latest);
}

module.exports = { verifyComparisonDrift, verifyQueuedClient, verifyPausedRestore };
