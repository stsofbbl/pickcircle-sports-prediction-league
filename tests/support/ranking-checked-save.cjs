// Two sessions for one synthetic member, using a separate disposable copy.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { holding } = require("./ranking-hold-switch.cjs");
const signature = "public.ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb)";

async function verifyCheckedSave(copy, { actor, club, cup, verifyGate, removeGateSql }) {
  const { sql } = copy;
  const value = pick => pick === null ? "NULL" : `'${JSON.stringify(pick)}'::jsonb`;
  const view = () => JSON.parse(sql(actor(2) +
    `SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid())->'ownPrediction'; COMMIT;`));
  const save = (pick, expected, id = cup) => `SELECT public.ranking_v1_api_checked_save(
    '${club}','${id}',auth.uid(),${value(pick)},${value(expected)})->'prediction'=${value(pick)};`;
  const deletePrediction = () => assert.equal(sql(actor(2) +
    `DELETE FROM public.predictions WHERE event_id='${cup}' AND user_id=auth.uid() RETURNING true; COMMIT;`), "t");
  const original = view();
  const first = { version: 1, candidateIds: ["c", "b", "d", "a"] };
  const second = { version: 1, candidateIds: ["d", "c", "a", "b"] };
  const setup = fs.readFileSync(path.join(__dirname, "../sql/ranking-v1-checked-save.sql"), "utf8");
  sql("BEGIN;\n" + setup + "\nCOMMIT;");
  assert.equal(sql(`SELECT NOT has_function_privilege('anon','${signature}','EXECUTE')
    AND has_function_privilege('authenticated','${signature}','EXECUTE')
    AND NOT prosecdef FROM pg_proc WHERE oid='${signature}'::regprocedure;`), "t");
  assert.throws(() => sql(actor(3) + save(first, null)), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + save(first, null, "legacy")), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + save(first, null, "finalize-case")), /ranking prediction closed or unauthorized/);
  assert.throws(() => sql(actor(2) + save({ ...first, score: 100 }, original)), /ranking prediction invalid/);

  async function race(expected, disconnect) {
    let waiting;
    await holding(copy, actor(2) + save(first, expected), async pid => {
      const peer = copy.open();
      peer.input.end("SET application_name='competing_pick';" + actor(2) + save(second, expected) + "COMMIT;");
      waiting = Promise.allSettled([peer.done]);
      for (let n = 0; n < 100; n++) {
        if (sql(`SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='competing_pick'
          AND datname=current_database() AND ${pid}=ANY(pg_blocking_pids(pid)));`) === "t") return;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.fail("second save did not wait for first");
    }, { disconnect });
    const [result] = await waiting;
    if (disconnect) assert.deepEqual(result, { status: "fulfilled", value: "t" });
    else {
      assert.equal(result.status, "rejected");
      assert.match(result.reason.message, /ranking prediction changed/);
    }
    assert.deepEqual(view(), disconnect ? second : first);
  }

  sql("SELECT ranking_v1_private.set_hold(true);");
  assert.throws(() => sql(actor(2) + save(first, original)), /ranking writes paused/);
  sql("SELECT ranking_v1_private.set_hold(false);");
  assert.deepEqual(view(), original);
  await race(original, false);
  assert.equal(sql(actor(2) + save(original, first) + "COMMIT;"), "t");
  await race(original, true);
  deletePrediction();
  assert.throws(() => sql(actor(2) + save(first, second)), /ranking prediction changed/);
  assert.equal(view(), null);
  await race(null, false);
  deletePrediction();
  await race(null, true);
  sql(`DROP FUNCTION ${signature};`);
  sql(removeGateSql);
  verifyGate(sql);
  assert.deepEqual(view(), second);
}

module.exports = { verifyCheckedSave };
