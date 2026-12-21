// Use the same snapshot as a signed-in participant. Never refresh the
// submitted version inside a write, even if the prior order is unchanged.
const assert = require("node:assert/strict");
const { holding } = require("./ranking-hold-switch.cjs");
const { read } = require("./club-fixture.cjs");

function memberView({ actor, club, cup }) {
  const args = `'${club}','${cup}',auth.uid()`;
  const query = `SELECT public.ranking_v1_api_read('${club}',auth.uid(),'snapshot','${cup}',NULL,false)`;
  const run = (db, user, statement) => db.sql(actor(user) + statement + "COMMIT;");
  const snapshot = db => JSON.parse(run(db, 2, query + ";"));
  const save = ({ ownPrediction, pickRevision }, pick) => `SELECT public.ranking_v1_api_checked_save(${args},
    '${JSON.stringify(pick)}','${JSON.stringify(ownPrediction)}','${pickRevision}')->'prediction'='${JSON.stringify(pick)}'::jsonb;`;
  const withdraw = ({ ownPrediction, pickRevision }) => `SELECT public.ranking_v1_api_checked_withdraw(${args},
    '${JSON.stringify(ownPrediction)}','${pickRevision}');`;
  return { query, run, snapshot, save, withdraw };
}

// A queued writer may be waiting on another waiter, not on the leader.
// Require every session to have a real blocker before releasing the leader.
async function queue(copy, leader, statement, count, disconnect, whileBlocked) {
  let results;
  await holding(copy, leader, async () => {
    results = Promise.allSettled(Array.from({ length: count }, () => {
      const peer = copy.open();
      peer.input.end("SET application_name='pick_queue';" + statement);
      return peer.done;
    }));
    for (let n = 0; n < 100; n++) {
      const waiting = copy.sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
        AND application_name='pick_queue' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0;`);
      if (Number(waiting) === count) return whileBlocked?.();
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail("not all participants reached the lock queue");
  }, { disconnect });
  return results;
}

async function verifyQueuedSnapshot(copy, context) {
  const { actor, original, changed } = context;
  const { query, run, snapshot, save } = memberView(context);
  copy.sql("BEGIN;\n" + read("tests/sql/ranking-v1-pages-read.sql") + "\nCOMMIT;");
  const start = snapshot(copy);
  assert.deepEqual(start.ownPrediction, original);
  // Acquire the statement snapshot before waiting on the barrier.
  const leader = "BEGIN; DO $$ BEGIN PERFORM pg_advisory_xact_lock(73); END $$; SELECT true;";
  const reader = actor(2) + `WITH barrier AS MATERIALIZED (SELECT pg_advisory_xact_lock(73))
    ${query} FROM barrier; COMMIT;`;
  const [reply] = await queue(copy, leader, reader, 1, false, () => {
    assert.equal(run(copy, 2, save(start, changed)), "t");
    assert.equal(run(copy, 2, save(snapshot(copy), original)), "t");
  });
  assert.equal(reply.status, "fulfilled");
  const stale = JSON.parse(reply.value);
  assert.deepEqual(stale.ownPrediction, original);
  assert.equal(stale.pickRevision, start.pickRevision);
  const refreshed = snapshot(copy);
  assert.notEqual(refreshed.pickRevision, start.pickRevision);
  assert.throws(() => run(copy, 2, save(stale, changed)), /ranking prediction changed/);
  assert.equal(snapshot(copy).pickRevision, refreshed.pickRevision);

  for (const disconnect of [false, true]) {
    const current = snapshot(copy);
    const edit = actor(2) + save(current, original);
    const results = await queue(copy, edit, edit + "COMMIT;", 12, disconnect);
    const winners = results.filter(r => r.status === "fulfilled");
    assert.equal(winners.length, disconnect ? 1 : 0);
    for (const result of results) {
      if (result.status === "rejected") assert.match(result.reason.message, /ranking prediction changed/);
      else assert.equal(result.value, "t");
    }
    const latest = snapshot(copy);
    assert.deepEqual(latest.ownPrediction, original);
    assert.notEqual(latest.pickRevision, current.pickRevision);
  }
}

module.exports = { memberView, verifyQueuedSnapshot };
