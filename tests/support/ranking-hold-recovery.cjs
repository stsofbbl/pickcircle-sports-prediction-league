// Synthetic data only. Only the new cluster accepts a post-backup change.
const assert = require("node:assert/strict");
const { verifyCheckedSave, installComparison, removeComparison } = require("./ranking-checked-save.cjs");
const { verifyComparisonDrift, verifyLegacyRecovery, verifyQueuedClient, verifyPausedRestore } = require("./ranking-comparison-cutover.cjs");
const { verifyQueuedSnapshot } = require("./ranking-member-view.cjs");
const { verifyRejoin } = require("./ranking-rejoin.cjs");
const { verifyDeadline } = require("./ranking-deadline.cjs");
const { verifyCheckedCapacity } = require("./ranking-checked-capacity.cjs");
const { holding } = require("./ranking-hold-switch.cjs");

// Only the second member’s pick for this open event may change.
function history(run, exceptId) {
  return run(["public.events", "public.results", "public.scores", "public.matches",
    "public.players", "public.league_members", "ranking_v1_private.prediction_players",
    "ranking_v1_private.finalize_receipts", "public.predictions"].map(table =>
    `SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ${table} t
      ${table === "public.predictions" && exceptId ?
        `WHERE id <> ${exceptId}` : ""};`).join("\n"));
}

function interruptRemoval(run, remove) {
  // End the session after all DROP statements, just before COMMIT.
  const interrupted = remove.replace(/COMMIT;\s*$/, "SELECT to_regclass('ranking_v1_private.write_gate') IS NULL;");
  assert.equal(run(interrupted), "t");
  assert.equal(run("SELECT ranking_v1_private.gate_intact();"), "t");
}

async function verifyRecovery(t, source, { createDatabase, actor, script, club, cup, restoreWithRoles, verifyGate }) {
  const { sql } = source;
  const status = `SELECT public.ranking_v1_api_write_status('${club}',auth.uid());`;
  const paused = (run) => JSON.parse(run(actor(2) + status + "COMMIT;")).paused;
  const toggle = (value) => `SELECT ranking_v1_private.set_hold(${value});`;
  const snapshot = (run, user = 2) => JSON.parse(run(actor(user) +
    `SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid()); COMMIT;`));
  const changed = { version: 1, candidateIds: ["d", "c", "b", "a"] };
  const oldSaveSql = `SELECT public.ranking_v1_api_save('${club}','${cup}',auth.uid(),
    '${JSON.stringify(changed)}')->'prediction'='${JSON.stringify(changed)}'::jsonb;`;
  const save = actor(2) + oldSaveSql;
  const before = history(sql);
  const pickId = sql(actor(2) + `SELECT id FROM public.predictions
    WHERE event_id='${cup}' AND user_id=auth.uid(); COMMIT;`);
  assert.match(pickId, /^\d+$/);
  const protectedRows = history(sql, pickId);
  const remove = script("unswitch");
  assert.match(remove, /COMMIT;\s*$/);
  const original = snapshot(sql).ownPrediction;
  const other = snapshot(sql, 1).ownPrediction;
  const verifyPrivacy = (run) => {
    for (const [user, expected] of [[1, other], [2, changed]]) {
      const view = snapshot(run, user);
      assert.deepEqual(view.ownPrediction, expected);
      assert.equal(view.predictionsPublic, false);
      assert.deepEqual(view.publishedPredictions, []);
      assert.equal(run(actor(user) + `SELECT count(*)=1 AND bool_and(user_id=auth.uid())
        FROM public.predictions WHERE event_id='${cup}'; COMMIT;`), "t");
    }
  };
  assert.notDeepEqual(original, changed);
  sql(script("switch"));
  await t.test("comparison drift stops writes and prevents restart", child => {
    const run = restoreWithRoles(child, source).sql;
    verifyComparisonDrift(run, { actor, status, oldSaveSql, toggle });
    assert.equal(history(run), before);
  });
  await t.test("Koshien edits survive comparison failure and shared trigger recovery", async child => {
    await verifyLegacyRecovery(restoreWithRoles(child, source), { actor, toggle, paused, save, history });
    assert.equal(history(sql), before);
  });
  await t.test("queued old client follows commit or disconnect at cutover", async child => {
    const isolated = restoreWithRoles(child, source);
    await verifyQueuedClient(isolated, { save, remove, switchSql: script("switch"), verifyGate });
    assert.equal(history(isolated.sql), before);
  });
  await t.test("paused comparison survives restore, interrupted removal and reinstall", async child => {
    const restore = db => restoreWithRoles(child, db);
    await verifyPausedRestore(restore(source), restore, { actor, club, cup, save, toggle, paused, snapshot,
      original, changed, history, verifyPrivacy });
    assert.equal(history(sql), before);
  });
  await t.test("queued snapshot retains its version and only one same-order save commits", async child => {
    const isolated = restoreWithRoles(child, source);
    installComparison(isolated.sql);
    await verifyQueuedSnapshot(isolated, { actor, club, cup, original, changed });
    assert.equal(history(sql), before);
  });
  await t.test("rejoin needs consent and approval before editing the retained prediction", async child => {
    const isolated = restoreWithRoles(child, source);
    installComparison(isolated.sql);
    await verifyRejoin(isolated, createDatabase, { actor, club, cup, original, changed });
    assert.equal(history(sql), before);
  });
  await t.test("two devices cannot overwrite a concurrent prediction or recreate a removed one", async child => {
    const beforeRace = history(sql);
    await verifyCheckedSave(restoreWithRoles(child, source), { actor, club, cup, verifyGate, removeGateSql: remove });
    assert.equal(history(sql), beforeRace);
  });
  for (const stop of [true, false]) {
    // psql exits after the statement without a COMMIT or explicit ROLLBACK.
    assert.equal(sql("BEGIN;" + toggle(stop)), stop ? "t" : "f");
    assert.equal(paused(sql), !stop);
    sql(toggle(stop));
    assert.equal(paused(sql), stop);
    await t.test(`restore into a fresh cluster and retain the next pick after removal (paused=${stop})`, async (child) => {
      const target = restoreWithRoles(child, source);
      const run = target.sql;
      assert.equal(history(run), before);
      assert.equal(paused(run), stop);
      assert.deepEqual(snapshot(run).ownPrediction, original);
      assert.throws(() => run(actor(3) + status), /ranking scope denied/);
      assert.throws(() => run(actor(2) + "SELECT * FROM ranking_v1_private.write_gate;"), /permission denied/);
      assert.throws(() => run("SET ROLE service_role;" + toggle(false)), /permission denied/);
      if (stop) {
        assert.throws(() => run(save), /ranking writes paused/);
        assert.throws(() => run(remove), /cannot remove write gate/);
        assert.equal(history(run), before);
        run(toggle(false));
      }
      assert.equal(paused(run), false);
      await holding(target, save, () => {
        // Neither a pause nor a removal may overtake this uncommitted save.
        const bounded = (statement) => run("SET lock_timeout='250ms';" + statement);
        assert.throws(() => bounded(toggle(true)), /could not obtain lock/);
        assert.throws(() => bounded(remove), /could not obtain lock on relation/);
        assert.equal(paused(run), false);
        assert.deepEqual(snapshot(run).ownPrediction, original);
      });
      assert.equal(history(run, pickId), protectedRows);
      verifyPrivacy(run);
      const after = history(run);
      assert.notEqual(after, before);
      run(toggle(true));
      assert.equal(paused(run), true);
      run(toggle(false));
      interruptRemoval(run, remove);
      assert.equal(paused(run), false);
      assert.equal(history(run), after);
      run(remove);
      verifyGate(run);
      assert.equal(history(run), after);
      verifyPrivacy(run);
      assert.equal(history(sql), before);
      assert.equal(paused(sql), stop);
    });
  }
  await t.test("checked saves contend for the final slot and score exactly 200 entries", async child => {
    await verifyCheckedCapacity(restoreWithRoles(child, source), { actor, club, cup });
    assert.equal(history(sql), before);
  });
  for (const checked of [false, true]) {
    const mode = checked ? "compared" : "original";
    await t.test(`${mode} deadline overlap excludes late requests and detects a stale backup`, async child => {
      const isolated = restoreWithRoles(child, source);
      if (checked) installComparison(isolated.sql);
      await verifyDeadline(isolated, {
        actor, club, cup, checked, history, restore: archive => restoreWithRoles(child, isolated, archive),
        remove, verifyGate: run => {
          if (checked) removeComparison(run);
          verifyGate(run);
        },
      });
    });
    await t.test(`${mode} writer disconnect across deadline preserves eligible first picks and prior edits`, async child => {
      const isolated = restoreWithRoles(child, source);
      if (checked) installComparison(isolated.sql);
      await verifyDeadline(isolated, { actor, club, cup, checked, disconnect: true });
      assert.equal(history(sql), before);
    });
  }
  sql(remove);
  verifyGate(sql);
  assert.equal(history(sql), before);
}

module.exports = { verifyRecovery };
