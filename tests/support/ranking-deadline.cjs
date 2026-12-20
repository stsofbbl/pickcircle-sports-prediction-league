// Rehearse both an initial submission and a change against real database time.
// All connections and backups belong to disposable synthetic clusters.
const assert = require("node:assert/strict");
const { holding } = require("./ranking-hold-switch.cjs");

const fresh = "b0000000-0000-4000-a000-000000000008";
const edited = "b0000000-0000-4000-a000-000000000009";
const events = [fresh, edited];
const previous = { version: 1, candidateIds: ["a", "b", "c", "d"] };
const accepted = { version: 1, candidateIds: ["b", "d", "a", "c"] };
const late = { version: 1, candidateIds: ["d", "c", "b", "a"] };
const payload = pick => `,'${JSON.stringify(pick)}'`;

async function waitForQueue(sql) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
      AND application_name='deadline_queue' AND wait_event_type='Lock'
      AND cardinality(pg_blocking_pids(pid))>0;`) === "8") return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail("eight competing saves never reached their lock waits");
}

function tournamentApi(actor, club) {
  const rpc = (id, action, extra = "") =>
    `public.ranking_v1_api_${action}('${club}','${id}',auth.uid()${extra})`;
  const request = (user, id, ...args) => actor(user) + `SELECT ${rpc(id, ...args)}; COMMIT;`;
  const snapshot = (run, id) => JSON.parse(run(request(1, id, "snapshot")));
  const toggle = value => `SELECT ranking_v1_private.set_hold(${value});`;
  return { rpc, request, snapshot, toggle };
}

function verifyFinalization(copy, api) {
  const { request, snapshot, toggle } = api;
  assert.throws(() => copy(request(1, fresh, "close")), /ranking writes paused/);
  copy(toggle(false));
  for (const id of events) {
    assert.throws(() => copy(request(2, id, "save", payload(late))), /ranking prediction closed or unauthorized/);
    const view = JSON.parse(copy(request(2, id, "snapshot")));
    assert.equal(view.canSubmit, false);
    assert.deepEqual(view.ownPrediction, accepted);
    copy(request(1, id, "close"));
    const { revision } = JSON.parse(copy(request(1, id, "review")));
    const confirm = () => JSON.parse(copy(request(1, id, "finalize", `,'${revision}'` + payload(accepted))));
    assert.equal(confirm().recovered, false);
    assert.equal(confirm().recovered, true);
    const result = snapshot(copy, id);
    assert.equal(result.ranking.length, id === fresh ? 1 : 2);
    const winner = result.publishedPredictions.find(p =>
      p.prediction.candidateIds.join() === accepted.candidateIds.join());
    assert.ok(winner, "missing accepted prediction");
    assert.equal(result.ranking[0].playerId, winner.playerId);
  }
}

async function verifyDeadline(source, { actor, club, cup, history, restore, remove, verifyGate }) {
  const { sql } = source;
  const api = tournamentApi(actor, club);
  const { rpc, request, snapshot, toggle } = api;
  const deadline = sql("SELECT clock_timestamp()+interval '12 seconds';");
  for (const id of events) {
    const draft = JSON.parse(sql(request(1, id, "create_draft",
      `, 'Deadline Cup','soccer','${deadline}',(SELECT rules FROM public.events WHERE id='${cup}')`)));
    sql(request(1, id, "open", `,'${draft.revision}'`));
  }
  sql(request(2, edited, "save", payload(previous)));
  sql(request(1, edited, "save", payload(previous)));
  const initial = history(sql);
  const first = actor(2) + "SELECT " + events.map(id =>
    `(${rpc(id, "save", payload(accepted))}->'prediction'='${JSON.stringify(accepted)}'::jsonb)`).join(" AND ") + ";";
  let earlyArchive, pending;
  await holding(source, first, async () => {
    // pg_dump succeeds while the writer is open, but cannot see its picks.
    earlyArchive = source.backup();
    pending = Promise.allSettled(Array.from({ length: 8 }, (_, i) => {
      const peer = source.open();
      peer.input.end("SET application_name='deadline_queue';" + request(2, events[i % 2], "save", payload(late)));
      return peer.done;
    }));
    await waitForQueue(sql);
    for (const id of events) {
      const view = snapshot(sql, id);
      assert.equal(view.canSubmit, true);
      assert.equal(view.predictionsPublic, false);
      assert.deepEqual(view.publishedPredictions, []);
    }
    assert.throws(() => sql("SET lock_timeout='250ms';" + toggle(true)), /could not obtain lock/);
    sql(`SELECT pg_sleep(greatest(0,extract(epoch FROM '${deadline}'::timestamptz-clock_timestamp())+0.05));`);
    const provisional = snapshot(sql, fresh);
    assert.equal(provisional.predictionsPublic, true);
    assert.equal(provisional.canSubmit, false);
    assert.deepEqual(provisional.publishedPredictions, []);
    assert.deepEqual(snapshot(sql, edited).publishedPredictions.map(p => p.prediction), [previous, previous]);
    assert.throws(() => sql("SET lock_timeout='250ms';" + request(1, fresh, "close")), /lock timeout/);
  });
  for (const result of await pending) {
    assert.equal(result.status, "rejected");
    assert.match(result.reason.message, /ranking prediction closed or unauthorized/);
  }

  sql(toggle(true));
  const latest = history(sql);
  assert.notEqual(latest, initial);
  const stale = restore(earlyArchive).sql;
  assert.equal(history(stale), initial);
  assert.deepEqual(snapshot(stale, fresh).publishedPredictions, []);
  assert.deepEqual(JSON.parse(stale(request(2, edited, "snapshot"))).ownPrediction, previous);

  // Refresh from the still-available source after the writer has committed.
  // Never overwrite it or reopen a deadline to replay a pick.
  const copy = restore().sql;
  assert.equal(history(copy), latest);
  verifyFinalization(copy, api);
  const finished = history(copy);
  copy(remove);
  verifyGate(copy);
  assert.equal(history(copy), finished);
  assert.equal(history(sql), latest);
}

module.exports = { verifyDeadline };
