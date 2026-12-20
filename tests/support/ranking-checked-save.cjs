// Two sessions for one synthetic member, using a separate disposable copy.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { holding } = require("./ranking-hold-switch.cjs");
const withdrawal = "public.ranking_v1_api_checked_withdraw(uuid,text,uuid,jsonb,uuid)";
const signature = "public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid)";

const setupSql = fs.readFileSync(path.join(__dirname, "../sql/ranking-v1-checked-save.sql"), "utf8");
function installComparison(sql) {
  sql("BEGIN;\n" + setupSql + "\nCOMMIT;");
  for (const name of [signature, withdrawal]) {
    assert.equal(sql(`SELECT NOT has_function_privilege('anon','${name}','EXECUTE')
      AND has_function_privilege('authenticated','${name}','EXECUTE')
      AND NOT prosecdef FROM pg_proc WHERE oid='${name}'::regprocedure;`), "t");
  }
}

const removalSql = `
    DROP TRIGGER ranking_v1_require_comparison ON public.predictions;
    DROP FUNCTION ranking_v1_private.route_prediction();
    DROP FUNCTION ranking_v1_private.compare_prediction(jsonb);
    DROP FUNCTION public.ranking_v1_api_pick_revision(uuid,text,uuid);
    DROP TABLE ranking_v1_private.pick_revisions;
    DROP FUNCTION ${withdrawal};
    DROP FUNCTION ${signature};`;
function removeComparison(sql) {
  sql("BEGIN;" + removalSql + "COMMIT;");
}

async function compete(copy, leader, follower, disconnect) {
  let waiting;
  await holding(copy, leader, async pid => {
    const peer = copy.open();
    peer.input.end("SET application_name='competing_pick';" + follower);
    waiting = Promise.allSettled([peer.done]);
    for (let n = 0; n < 100; n++) {
      if (copy.sql(`SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='competing_pick'
        AND datname=current_database() AND ${pid}=ANY(pg_blocking_pids(pid)));`) === "t") return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail("second save did not wait for first");
  }, { disconnect });
  const [result] = await waiting;
  return result;
}

async function verifyCheckedSave(copy, { actor, club, cup, verifyGate, removeGateSql }) {
  const { sql } = copy;
  const value = pick => pick === null ? "NULL" : `'${JSON.stringify(pick)}'::jsonb`;
  const view = () => JSON.parse(sql(actor(2) +
    `SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid())->'ownPrediction'; COMMIT;`));
  const revision = `public.ranking_v1_api_pick_revision('${club}','${cup}',auth.uid())`;
  const save = (pick, expected, id = cup, token = revision) => `SELECT public.ranking_v1_api_checked_save(
    '${club}','${id}',auth.uid(),${value(pick)},${value(expected)},${token})->'prediction'=${value(pick)};`;
  const withdraw = (expected, token = revision) => `SELECT public.ranking_v1_api_checked_withdraw(
    '${club}','${cup}',auth.uid(),${value(expected)},${token});`;
  const deletePrediction = expected => assert.equal(sql(actor(2) + withdraw(expected) + "COMMIT;"), "t");
  const original = view();
  const first = { version: 1, candidateIds: ["c", "b", "d", "a"] };
  const second = { version: 1, candidateIds: ["d", "c", "a", "b"] };
  installComparison(sql);
  assert.equal(sql(actor(1) + `UPDATE public.predictions SET payload='{"legacy":false}'
    WHERE event_id='legacy' AND user_id=auth.uid() RETURNING true; ROLLBACK;`), "t");
  assert.equal(sql("SELECT total_score=25 FROM public.scores WHERE event_id='legacy';"), "t");
  assert.equal(sql(actor(2) + save(first, original) +
    "SELECT nullif(current_setting('yoso.prediction_comparison',true),'') IS NULL; ROLLBACK;"), "t\nt");
  assert.throws(() => sql(actor(3) + save(first, null)), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + save(first, null, "legacy")), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + save(first, null, "finalize-case")), /ranking prediction closed or unauthorized/);
  assert.throws(() => sql(actor(2) + save({ ...first, score: 100 }, original)), /ranking prediction invalid/);

  // A signed-in member with a stale tab must not replace the current order.
  const oldSave = `SELECT public.ranking_v1_api_save('${club}','${cup}',auth.uid(),${value(first)});`;
  const mine = `WHERE event_id='${cup}' AND user_id=auth.uid()`;
  const unchecked = [
    oldSave,
    `SELECT set_config('yoso.prediction_comparison',jsonb_build_array('UPDATE','${cup}',auth.uid(),
      ${value(second)},${value(first)})::text,true);
      UPDATE public.predictions SET payload=${value(first)} ${mine};`,
    `UPDATE public.predictions SET payload=${value(first)} ${mine};`,
    `DELETE FROM public.predictions ${mine};`,
  ];
  for (const statement of unchecked) {
    assert.throws(() => sql(actor(2) + statement + "ROLLBACK;"), /ranking prediction comparison required/);
  }
  assert.deepEqual(view(), original);

  // Capture a prior revision as an actual old tab would. Re-reading it at
  // submit time would miss intervening changes that restore the same order.
  const capture = user => sql(actor(user) + `SELECT quote_literal(${revision}); COMMIT;`);
  const priorMembership = capture(2);
  const member = "00000000-0000-0000-0000-000000000002";
  sql(actor(1) + `SELECT public.remove_club_member('${club}','${member}'); COMMIT;`);
  assert.throws(() => capture(2), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + save(first, original, cup, priorMembership)), /ranking scope denied/);
  // Model the membership update from review_club_join_request in this copy.
  sql(`UPDATE public.league_members SET membership_status='active',role='member',joined_at=now()
    WHERE league_id='${club}' AND user_id='${member}';`);
  const initial = capture(2);
  assert.notEqual(initial, priorMembership);
  assert.throws(() => capture(3), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + "SELECT * FROM ranking_v1_private.pick_revisions;"), /permission denied/);
  const rejected = statement => {
    const before = capture(2);
    assert.throws(() => sql(actor(2) + statement + "COMMIT;"), /ranking prediction changed/);
    assert.equal(capture(2), before);
  };
  rejected(save(first, original, cup, priorMembership));
  rejected(withdraw(original, priorMembership));
  rejected(save(first, original, cup, capture(1)));
  rejected(save(first, original, cup, "NULL"));
  const commit = (next, prior) => assert.equal(sql(actor(2) + save(next, prior) + "COMMIT;"), "t");
  commit(first, original);
  commit(original, first);
  rejected(save(second, original, cup, initial));
  rejected(withdraw(original, initial));
  const same = capture(2);
  deletePrediction(original);
  const empty = capture(2);
  commit(original, null);
  rejected(withdraw(original, same));
  deletePrediction(original);
  rejected(save(first, null, cup, empty));
  assert.equal(view(), null);
  commit(original, null);
  assert.deepEqual(view(), original);

  async function race(expected, disconnect) {
    const result = await compete(copy, actor(2) + save(first, expected),
      actor(2) + save(second, expected) + "COMMIT;", disconnect);
    if (disconnect) assert.deepEqual(result, { status: "fulfilled", value: "t" });
    else {
      assert.equal(result.status, "rejected");
      assert.match(result.reason.message, /ranking prediction changed/);
    }
    assert.deepEqual(view(), disconnect ? second : first);
  }

  sql("SELECT ranking_v1_private.set_hold(true);");
  assert.throws(() => sql(actor(2) + save(first, original)), /ranking writes paused/);
  assert.throws(() => sql(actor(2) + withdraw(original)), /ranking writes paused/);
  sql("SELECT ranking_v1_private.set_hold(false);");
  assert.deepEqual(view(), original);
  await race(original, false);
  assert.equal(sql(actor(2) + save(original, first) + "COMMIT;"), "t");
  await race(original, true);
  assert.throws(() => sql(actor(2) + withdraw(first)), /ranking prediction changed/);
  assert.throws(() => sql(actor(3) + withdraw(second)), /ranking scope denied/);
  const concurrentWithdrawal = await compete(copy, actor(2) + save(first, second),
    actor(2) + withdraw(second) + "COMMIT;", false);
  assert.equal(concurrentWithdrawal.status, "rejected");
  assert.match(concurrentWithdrawal.reason.message, /ranking prediction changed/);
  assert.deepEqual(view(), first);
  deletePrediction(first);
  assert.throws(() => sql(actor(2) + `INSERT INTO public.predictions(event_id,user_id,payload)
    VALUES ('${cup}',auth.uid(),${value(first)});`), /ranking prediction comparison required/);
  assert.throws(() => sql(actor(2) + save(first, second)), /ranking prediction changed/);
  assert.equal(view(), null);
  await race(null, false);
  deletePrediction(first);
  await race(null, true);
  const deleted = actor(2, `DELETE FROM auth.users WHERE id='${member}';`);
  assert.throws(() => sql(deleted + `SELECT ${revision};`), /ranking scope denied/);
  assert.throws(() => sql(deleted + withdraw(second, capture(2))), /ranking scope denied/);
  assert.equal(sql(`BEGIN; DELETE FROM auth.users WHERE id='${member}';
    SELECT payload=${value(second)} FROM public.predictions
    WHERE event_id='${cup}' AND user_id='${member}'; ROLLBACK;`), "t");
  sql(removeGateSql);
  removeComparison(sql);
  assert.ok(sql(actor(2) + oldSave + "ROLLBACK;"));
  verifyGate(sql);
  assert.deepEqual(view(), second);
}

module.exports = { setupSql, removalSql, compete, verifyCheckedSave, installComparison, removeComparison };
