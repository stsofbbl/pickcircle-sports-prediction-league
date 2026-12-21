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
      AND cardinality(pg_blocking_pids(pid))>0;`) === String(attempts.length)) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail("eight competing saves never reached their lock waits");
}

function tournamentApi(actor, club, checked = false) {
  const saveArgs = (order, expected) => checked
    ? ["checked_save", payload(order) + (expected ? payload(expected) : ",NULL")]
    : ["save", payload(order)];
  const rpc = (id, action, extra = "") => {
    const args = `'${club}','${id}',auth.uid()`;
    const revision = action.startsWith("checked_") ? `,public.ranking_v1_api_pick_revision(${args})` : "";
    return `public.ranking_v1_api_${action}(${args}${extra}${revision})`;
  };
  const request = (user, id, ...args) => actor(user) + `SELECT ${rpc(id, ...args)}; COMMIT;`;
  const snapshot = (run, id) => JSON.parse(run(request(1, id, "snapshot")));
  const toggle = value => `SELECT ranking_v1_private.set_hold(${value});`;
  function finalizeTwice(run, id, result) {
    run(request(1, id, "close"));
    const { revision } = JSON.parse(run(request(1, id, "review")));
    const confirm = () => JSON.parse(run(request(1, id, "finalize", `,'${revision}'` + payload(result))));
    assert.equal(confirm().recovered, false);
    assert.equal(confirm().recovered, true);
    return snapshot(run, id);
  }
  return { rpc, request, snapshot, toggle, finalizeTwice, checked, saveArgs };
}

function verifyFinalization(copy, api) {
  const { request, finalizeTwice, toggle } = api;
  assert.throws(() => copy(request(1, fresh, "close")), /ranking writes paused/);
  copy(toggle(false));
  for (const id of events) {
    assert.throws(() => copy(request(2, id, ...api.saveArgs(late, accepted))), /ranking prediction closed or unauthorized/);
    const view = JSON.parse(copy(request(2, id, "snapshot")));
    assert.equal(view.canSubmit, false);
    assert.deepEqual(view.ownPrediction, accepted);
    const result = finalizeTwice(copy, id, accepted);
    assert.equal(result.ranking.length, id === fresh ? 1 : 2);
    const winner = result.publishedPredictions.find(p =>
      p.prediction.candidateIds.join() === accepted.candidateIds.join());
    assert.ok(winner, "missing accepted prediction");
    assert.equal(result.ranking[0].playerId, winner.playerId);
  }
}

// Each event receives four different orders while the first session holds both locks.
const attempts = ["acbd", "dcba", "badc", "cadb"].flatMap(order =>
  events.map(id => ({ id, pick: { version: 1, candidateIds: [...order] } })));

function verifyDisconnected(sql, actor, { request, finalizeTwice, checked, saveArgs }, deadline, results) {
  for (const id of events) {
    const batch = results.filter(reply => reply.id === id);
    assert.equal(batch.length, 4);
    const saved = batch.filter(reply => reply.status === "fulfilled");
    assert.equal(saved.length, id === fresh ? 1 : 0);
    for (const reply of batch) {
      if (reply.status === "rejected") assert.match(reply.reason.message,
        checked && id === fresh ? /ranking prediction changed/ : /ranking prediction closed or unauthorized/);
    }
    // A queued insert can have its own pre-deadline timestamp. An edit must
    // recheck eligibility once it obtains the existing row.
    const view = JSON.parse(sql(request(2, id, "snapshot")));
    const expected = id === fresh ? saved[0].pick : previous;
    assert.deepEqual(view.ownPrediction, expected);
    if (id === fresh) assert.deepEqual(JSON.parse(saved[0].value).prediction, expected);
    assert.deepEqual(view.publishedPredictions.map(p => p.prediction), id === fresh ? [expected] : [previous, previous]);
    assert.equal(sql(actor(2) + `SELECT submitted_at < '${deadline}'::timestamptz
      AND updated_at < '${deadline}'::timestamptz FROM public.predictions
      WHERE event_id='${id}' AND user_id=auth.uid(); COMMIT;`), "t");
    assert.throws(() => sql(request(2, id, ...saveArgs(accepted, expected))), /ranking prediction closed or unauthorized/);
    const result = finalizeTwice(sql, id, late);
    assert.equal(result.ranking.length, view.publishedPredictions.length);
    assert.deepEqual(result.publishedPredictions, view.publishedPredictions);
  }
}

async function verifyDeadline(source, { actor, club, cup, history, restore, remove, verifyGate, disconnect = false, checked = false }) {
  const { sql } = source;
  const api = tournamentApi(actor, club, checked);
  const { rpc, request, snapshot, toggle, saveArgs } = api;
  const queuedSave = (id, order) => saveArgs(order, id === fresh ? null : previous);
  const deadline = sql("SELECT clock_timestamp()+interval '12 seconds';");
  for (const id of events) {
    const draft = JSON.parse(sql(request(1, id, "create_draft",
      `, 'Deadline Cup','soccer','${deadline}',(SELECT rules FROM public.events WHERE id='${cup}')`)));
    sql(request(1, id, "open", `,'${draft.revision}'`));
  }
  sql(request(2, edited, ...saveArgs(previous, null)));
  sql(request(1, edited, ...saveArgs(previous, null)));
  const initial = disconnect ? null : history(sql);
  const first = actor(2) + "SELECT " + events.map(id =>
    `(${rpc(id, ...queuedSave(id, accepted))}->'prediction'='${JSON.stringify(accepted)}'::jsonb)`).join(" AND ") + ";";
  let earlyArchive, pending;
  await holding(source, first, async () => {
    // pg_dump succeeds while the writer is open, but cannot see its picks.
    if (!disconnect) earlyArchive = source.backup();
    pending = Promise.all(attempts.map(({ id, pick }) => {
      const peer = source.open();
      peer.input.end("SET application_name='deadline_queue';" + request(2, id, ...queuedSave(id, pick)));
      return peer.done.then(
        value => ({ id, pick, status: "fulfilled", value }),
        reason => ({ id, pick, status: "rejected", reason })
      );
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
  }, { disconnect });
  const results = await pending;
  if (disconnect) return verifyDisconnected(sql, actor, api, deadline, results);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    assert.match(result.reason.message, checked ? /ranking prediction changed/ : /ranking prediction closed or unauthorized/);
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

module.exports = { verifyDeadline, tournamentApi };
