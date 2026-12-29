// Two live connections to the disposable DB. Observe a real lock before probing.
const assert = require("node:assert/strict");
const { rows, schedule, checkSchedule, resultHistory } = require("./ranking-hold-schedule.cjs");

// Leave the transaction open until the competing reads and writes complete.
async function holding({ sql, open }, statement, probe, { disconnect = false } = {}) {
  const client = open();
  try {
    client.input.write(`${statement}\nSET LOCAL application_name='held_transition';\n`);
    let pid;
    for (let i = 0; i < 100; i++) {
      pid = sql(`SELECT pid FROM pg_stat_activity WHERE datname=current_database()
        AND application_name='held_transition' AND state='idle in transaction';`);
      if (pid) break;
      if (i === 99) assert.fail("transaction never became idle");
      await Promise.race([client.done, new Promise(resolve => setTimeout(resolve, 20))]);
    }
    assert.match(pid, /^\d+$/);
    await probe(pid);
    client.input.end(disconnect ? "" : "COMMIT;\n");
    assert.equal(await client.done, "t");
  } finally {
    if (!client.input.writableEnded) client.input.end("ROLLBACK;\n");
    await Promise.allSettled([client.done]);
  }
}

// Hold each DDL transaction just before commit. Observe both an interrupted
// deployment and a retry while readers, predictions and schedule updates compete.
async function verifyGateTraffic(copy, { actor, script, history, save, club }) {
  const { sql } = copy;
  const before = history();
  const sync = schedule("auto_sync_koshien_official_schedule", rows(11).slice(0, 33));
  const requests = [
    { kind: "read", statement: actor(1) + `SELECT jsonb_array_length(public.ranking_v1_api_snapshot(
      '${club}','finalize-case',auth.uid())->'ranking')=2;` },
    { kind: "save", statement: actor(1) + save },
    { kind: "sync", statement: `BEGIN; SET LOCAL ROLE service_role; SELECT (${sync}->>'changed')::int=32;` },
  ];
  const clients = Array.from({ length: 4 }, () => requests).flat();
  async function probe(held) {
    const results = await Promise.allSettled(clients.map(({ statement }) => {
      const peer = copy.open();
      peer.input.end((held ? "SET lock_timeout='400ms';" : "") + statement + "ROLLBACK;");
      return peer.done;
    }));
    for (const [index, result] of results.entries()) {
      const { kind } = clients[index];
      if (held === "unswitch" || (held === "switch" && kind !== "read")) {
        assert.equal(result.status, "rejected", kind);
        assert.match(result.reason.message, /lock timeout/);
      } else assert.deepEqual(result, { status: "fulfilled", value: "t" }, kind);
    }
  }
  for (const step of ["switch", "unswitch"]) {
    const ddl = script(step);
    assert.match(ddl, /COMMIT;\s*$/);
    for (const disconnect of [true, false]) {
      await holding(copy, ddl.replace(/COMMIT;\s*$/, "SELECT true;"), () => probe(step), { disconnect });
      const installed = disconnect ? step === "unswitch" : step === "switch";
      assert.equal(sql("SELECT count(*) FROM pg_trigger WHERE tgname='hold_ranking';"), installed ? "4" : "0");
      assert.equal(sql("SELECT to_regclass('ranking_v1_private.write_gate') IS NOT NULL;"), installed ? "t" : "f");
      await probe(null);
      checkSchedule(sql, rows(9));
      assert.equal(sql("SELECT total_score=25 FROM public.scores WHERE event_id='legacy';"), "t");
      assert.equal(history(), before);
    }
  }
}

async function verifySwitch(copy, { actor, script, history, save, club, cup, changePick, expected, writes, submitBoth }) {
  const { sql } = copy;
  const timed = (statement) => sql("SET lock_timeout='250ms'; " + statement);
  const triggerCount = () => sql("SELECT count(*) FROM pg_trigger WHERE tgname='hold_ranking';");
  const standings = () => timed(actor(1) + `SELECT public.ranking_v1_api_snapshot(
    '${club}','finalize-case',auth.uid())->'ranking'; COMMIT;`);
  const published = standings();
  const before = history(true);
  const original = resultHistory(sql);
  const early = schedule("auto_sync_koshien_official_schedule", rows(10).slice(0, 33));
  const late = schedule("auto_sync_koshien_late_schedule", rows(10).slice(33));
  const sync = (rpc) => JSON.parse(timed(`SET ROLE service_role; SELECT ${rpc};`));

  // Control: installing the old DDL first blocks a later schedule write.
  // Removing the triggers first blocks even a standings read.
  for (const step of ["apply", "resume"]) {
    const ddl = script(step);
    assert.match(ddl, /COMMIT;\s*$/);
    await holding(copy, ddl.replace(/COMMIT;\s*$/, "SELECT true;"), () => {
      assert.throws(() => sync(early), /lock timeout/);
      if (step === "resume") assert.throws(standings, /lock timeout/);
      else assert.equal(standings(), published);
    });
    assert.equal(triggerCount(), step === "apply" ? "4" : "0");
    checkSchedule(sql, rows(9));
  }
  sql(script("switch"));
  assert.equal(triggerCount(), "4");
  for (const role of ["anon", "authenticated", "service_role"]) {
    const begin = `BEGIN; SET LOCAL ROLE ${role};`;
    for (const operation of [
      "SELECT * FROM ranking_v1_private.write_gate;",
      "UPDATE ranking_v1_private.write_gate SET paused=true;",
      "SELECT ranking_v1_private.set_hold(true);",
    ]) assert.throws(() => sql(begin + operation), /permission denied/);
  }
  const status = `SELECT public.ranking_v1_api_write_status('${club}',auth.uid());`;
  assert.throws(() => sql("BEGIN; SET LOCAL ROLE anon; SELECT public.ranking_v1_api_write_status(NULL,NULL);"), /permission denied/);
  assert.throws(() => sql(actor(3) + status), /ranking scope denied/);
  assert.throws(() => sql(actor(2) + status.replace("auth.uid()", "'00000000-0000-0000-0000-000000000001'")), /ranking scope denied/);
  for (const change of [
    "ALTER TABLE public.results DISABLE TRIGGER hold_ranking;",
    "DROP TRIGGER hold_ranking ON public.results;",
  ]) {
    assert.throws(() => sql("BEGIN;" + change + "SELECT ranking_v1_private.set_hold(false);"), /incomplete write gate/);
    const state = sql(actor(1, change) + status + "ROLLBACK;");
    assert.equal(JSON.parse(state).paused, true);
  }
  const missing = actor(1, "DELETE FROM ranking_v1_private.write_gate;");
  assert.equal(JSON.parse(sql(missing + status + "ROLLBACK;")).paused, true);
  assert.throws(() => sql(missing + save), /ranking writes paused/);
  const toggle = (paused) => `BEGIN; SELECT ranking_v1_private.set_hold(${paused}) IS NOT DISTINCT FROM ${paused};`;
  const paused = (user) => JSON.parse(timed(actor(user) +
    `SELECT public.ranking_v1_api_write_status('${club}',auth.uid()); COMMIT;`)).paused;
  const write = () => timed(actor(1) + save + "ROLLBACK;");
  assert.equal(paused(1), false);
  assert.equal(write(), "t");
  for (const next of [true, false]) {
    const rpc = next ? early : late;
    await holding(copy, toggle(next), (pid) => {
      assert.equal(sql(`SELECT count(*) FROM pg_locks WHERE pid=${pid} AND locktype='relation'
        AND relation IN ('public.events'::regclass,'public.predictions'::regclass,
          'public.results'::regclass,'public.scores'::regclass);`), "0");
      assert.equal(paused(2), !next);
      assert.equal(standings(), published);
      assert.equal(sync(rpc).changed, next ? 32 : 1);
      assert.throws(write, /ranking writes paused/);
      assert.throws(() => timed(toggle(!next)), /could not obtain lock/);
    });
    assert.equal(sync(rpc).idempotent, true);
    assert.equal(paused(1), next);
    if (next) {
      assert.throws(write, /ranking writes paused/);
      for (const statement of writes) assert.throws(() => timed(actor(1) + statement), /ranking writes paused/);
      assert.throws(() => sql(script("unswitch")), /cannot remove write gate/);
      assert.equal(paused(1), true);
      await submitBoth(true);
    } else assert.equal(write(), "t");
  }
  checkSchedule(sql, rows(10));
  assert.equal(resultHistory(sql), original);
  assert.equal(history(true), before);
  // Hold a real changed pick open. Stop must back off, then preserve it
  // through both transitions and removal of the candidate.
  await submitBoth(false);
  await holding(copy, actor(1) + changePick, () => {
    assert.throws(() => timed(toggle(true)), /could not obtain lock/);
    assert.equal(paused(2), false);
  });
  const latest = history();
  const savedPick = () => JSON.parse(timed(actor(1) +
    `SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid())->'ownPrediction'; COMMIT;`));
  for (const value of [true, true, false, false]) {
    assert.equal(sql(toggle(value) + "COMMIT;"), "t");
    assert.equal(paused(1), value);
    assert.deepEqual(savedPick(), expected);
  }
  sql(script("unswitch"));
  assert.equal(triggerCount(), "0");
  assert.equal(history(), latest);
  assert.deepEqual(savedPick(), expected);
  assert.equal(standings(), published);
}

module.exports = { verifySwitch, verifyGateTraffic, holding };
