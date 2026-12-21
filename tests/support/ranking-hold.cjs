// Only a disposable copy of the ranking fixture, never the source or a hosted DB.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { verifySchedule } = require("./ranking-hold-schedule.cjs");
const { verifyMembership } = require("./ranking-hold-membership.cjs");
const { verifySwitch, verifyGateTraffic } = require("./ranking-hold-switch.cjs");
const { verifyRecovery } = require("./ranking-hold-recovery.cjs");
const database = "ranking_hold_test";
const script = (name) => fs.readFileSync(path.join(__dirname, "../sql/ranking-hold-" + name + ".sql"), "utf8");

function actor(user, setup = "") {
  return `BEGIN;
    ${setup}
    SET LOCAL SESSION AUTHORIZATION authenticator;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${user}';
    SET LOCAL ROLE authenticated;`;
}

async function waitForLocks(sql, name, mode, granted, count, relation = "predictions") {
  for (let attempt = 0; attempt < 100; attempt++) {
    const observed = sql(`SELECT count(DISTINCT a.pid) FROM pg_stat_activity a JOIN pg_locks l ON a.pid=l.pid
      WHERE a.datname=current_database() AND application_name='${name}'
        AND l.relation='public.${relation}'::regclass AND l.mode='${mode}'
        AND l.granted=${granted} AND a.state='${granted ? "idle in transaction" : "active"}';`);
    if (Number(observed) === count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`expected ${count} ${mode} locks for ${name}`);
}

// Observe an actual lock held by a second client. Neither transition
// should wait behind traffic or leave a partially installed set of triggers.
async function contend(source, sql, statement, mode, transition, { relation = "predictions", begin = actor(1) } = {}) {
  const client = source.openSession(database);
  try {
    client.input.write(`SET application_name='hold_client'; ${begin} ${statement} RESET ROLE;\n`);
    await Promise.race([client.done, waitForLocks(sql, "hold_client", mode, true, 1, relation)]);
    assert.throws(() => sql(script(transition)), /could not obtain lock on relation/);
    assert.equal(sql("SELECT count(*) FROM pg_trigger WHERE tgname='hold_ranking' AND tgenabled='O';"), transition === "apply" ? "0" : "4");
    client.input.end("COMMIT;\n");
    assert.equal(await client.done, "t");
  } finally {
    if (!client.input.writableEnded) client.input.end("ROLLBACK;\n");
    await Promise.allSettled([client.done]);
  }
}

async function simultaneousSaves(source, sql, statements, paused) {
  const barrier = source.openSession(database);
  let pending;
  try {
    barrier.input.write("SET application_name='barrier'; BEGIN; LOCK TABLE public.predictions IN SHARE MODE;\n");
    await Promise.race([barrier.done, waitForLocks(sql, "barrier", "ShareLock", true, 1)]);
    pending = Promise.allSettled(statements.map((statement, index) => {
      const client = source.openSession(database);
      client.input.end("SET application_name='submit';" + actor(index + 1) + statement + "COMMIT;\n");
      return client.done;
    }));
    await waitForLocks(sql, "submit", "RowExclusiveLock", false, 2);
  } finally {
    barrier.input.end("ROLLBACK;\n");
    await barrier.done;
  }
  const results = await pending;
  for (const result of results) {
    if (paused) {
      assert.equal(result.status, "rejected");
      assert.match(result.reason.message, /ranking writes paused/);
    } else {
      assert.deepEqual(result, { status: "fulfilled", value: "t" });
    }
  }
}

function prepareWrites(sql, club, cup, pick) {
  const draft = "a0000000-0000-4000-8000-000000000090";
  const config = `(SELECT rules FROM public.events WHERE id='${cup}')`;
  const create = (id) => `SELECT public.ranking_v1_api_create_draft('${club}','${id}',auth.uid(),
    'Draft','soccer',now()+interval '2 days',${config})->>'revision';`;
  const rev = sql(actor(1) + create(draft) + "COMMIT;");
  assert.match(rev, /^[a-f0-9]{32}$/);
  return [
    `UPDATE public.predictions SET payload='${JSON.stringify(pick)}' WHERE event_id='${cup}' AND user_id=auth.uid() RETURNING id;`,
    `DELETE FROM public.predictions WHERE event_id='${cup}' AND user_id=auth.uid() RETURNING id;`,
    create("a0000000-0000-4000-8000-000000000091"),
    `SELECT public.ranking_v1_api_edit_draft('${club}','${draft}',auth.uid(),'${rev}','Edited','soccer',now()+interval '1 day',${config});`,
    `SELECT public.ranking_v1_api_open('${club}','${draft}',auth.uid(),'${rev}');`,
    `SELECT public.ranking_v1_api_close('${club}','management-expired',auth.uid());`,
  ];
}

async function verifyHold(t, source, { club, cup, picks, revision, dataDigest, verifyGate, finalize, restoreWithRoles }) {
  for (const name of ["apply", "resume", "switch", "unswitch"]) {
    assert.throws(() => source.sql(script(name)), /wrong test database/);
  }
  const copy = source.createDatabase(database);
  copy.restore(source.backup());
  const { sql } = copy;
  const saves = picks.map((pick) => {
    const payload = JSON.stringify(pick);
    return `SELECT public.ranking_v1_api_save('${club}','${cup}',auth.uid(),'${payload}')->'prediction'='${payload}'::jsonb;`;
  });
  await contend(source, sql, saves[1], "RowExclusiveLock", "apply");
  verifyGate(sql);
  const writes = prepareWrites(sql, club, cup, picks[0]);
  const attempt = (statement) => sql(actor(1) + statement + "ROLLBACK;");
  const snapshot = () => JSON.parse(attempt(`SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid());`));
  const digest = () => [dataDigest(sql), sql(`
    SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY to_jsonb(p))::text) FROM ranking_v1_private.prediction_players p;
    SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r))::text) FROM ranking_v1_private.finalize_receipts r;
    SELECT count(*) FROM ranking_v1_private.finalize_permits;
    SELECT count(*) FROM ranking_v1_private.management_permits;`)];
  const before = digest();
  const status = (user, id="auth.uid()") => JSON.parse(sql(actor(user) +
    `SELECT public.ranking_v1_api_write_status('${club}',${id}); ROLLBACK;`));
  const removeStatus = "DROP FUNCTION public.ranking_v1_api_write_status(uuid,uuid);";
  sql(script("status"));
  assert.equal(sql("SELECT has_function_privilege('anon','public.ranking_v1_api_write_status(uuid,uuid)','EXECUTE');"), "f");
  assert.throws(() => status(3), /ranking scope denied/);
  assert.throws(() => status(2, "'00000000-0000-0000-0000-000000000001'"), /ranking scope denied/);
  assert.equal(status(1).paused, false);
  sql(script("apply"));
  assert.equal(sql("SELECT count(*) FROM pg_trigger WHERE tgname='hold_ranking' AND tgenabled='O';"), "4");
  assert.deepEqual(status(2), { actorId: "00000000-0000-0000-0000-000000000002", leagueId: club, paused: true });
  await simultaneousSaves(source, sql, saves, true);
  for (const statement of writes) assert.throws(() => attempt(statement), /ranking writes paused/);
  assert.throws(() => finalize(sql, revision), /ranking writes paused/);
  assert.deepEqual(snapshot().ownPrediction, picks[1]);
  assert.deepEqual(snapshot().publishedPredictions, []);
  assert.throws(() => sql(actor(3) + `SELECT public.ranking_v1_api_snapshot('${club}','${cup}',auth.uid());`), /ranking scope denied/);
  // Legacy write must reach its row. Roll it back to preserve the original fixture.
  assert.equal(attempt(`UPDATE public.predictions SET payload='{"legacy":false}'
    WHERE event_id='legacy' AND user_id=auth.uid() RETURNING payload='{"legacy":false}'::jsonb;`), "t");
  assert.equal(sql("SELECT total_score=25 FROM public.scores WHERE event_id='legacy';"), "t");
  assert.deepEqual(digest(), before);
  await contend(source, sql, `SELECT count(*)=1 FROM public.predictions WHERE event_id='${cup}';`,
    "AccessShareLock", "resume");
  assert.throws(() => attempt(saves[0]), /ranking writes paused/);
  assert.equal(status(1).paused, true);
  sql(script("resume"));
  assert.equal(status(1).paused, false);
  sql(removeStatus);
  verifyGate(sql);
  for (const statement of writes) assert.ok(attempt(statement), statement);
  assert.deepEqual(digest(), before);
  await simultaneousSaves(source, sql, saves, false);
  assert.deepEqual(snapshot().ownPrediction, picks[0]);
  assert.equal(finalize(sql, revision).recovered, false);
  assert.equal(finalize(sql, revision).recovered, true);
  assert.equal(sql("SELECT count(*) FROM public.scores WHERE event_id='finalize-case';"), "2");

  // A second pause must leave published standings readable and retries idempotent.
  const rankings = () => JSON.parse(attempt(`SELECT public.ranking_v1_api_snapshot(
    '${club}','finalize-case',auth.uid());`)).ranking;
  const published = rankings();
  assert.deepEqual(published.map(({ rank, score }) => [rank, score]), [[1, 32.8], [2, 11.6]]);
  const finished = digest();
  sql(script("apply"));
  assert.deepEqual(rankings(), published);
  assert.equal(finalize(sql, revision).recovered, true);
  assert.throws(() => sql("UPDATE public.scores SET phase1_score=0 WHERE event_id='finalize-case';"), /ranking writes paused/);
  sql(script("resume"));
  assert.deepEqual(digest(), finished);
  verifyGate(sql);

  const history = (syncing = false) => sql(["public.events", "public.predictions", "public.results", "public.scores",
    "ranking_v1_private.prediction_players", "ranking_v1_private.finalize_receipts"].map(table =>
    `SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ${table} t
      ${syncing && table === "public.results" ? "WHERE event_id <> 'legacy'" : ""};`).join("\n"));
  await t.test("Koshien schedule commits survive both hold transitions", async () => {
    await verifySchedule(sql, {
      actor, script, history: () => history(true), save: saves[0],
      contend: (statement, transition, begin) => contend(source, sql, statement, "RowExclusiveLock",
        transition, { relation: "results", begin }),
    });
  });
  await t.test("installation and removal release all readers and writers after disconnect or commit", async () => {
    await verifyGateTraffic(copy, { actor, script, history, save: saves[0], club });
    verifyGate(sql);
  });
  await t.test("a dedicated hold row lets standings and Koshien sync proceed during transitions", async () => {
    await verifySwitch(copy, {
      actor, script, history, save: saves[0], club, cup,
      changePick: saves[1], expected: picks[1], writes,
      submitBoth: (paused) => simultaneousSaves(source, sql, saves, paused),
    });
    verifyGate(sql);
  });
  await verifyRecovery(t, copy, { createDatabase: source.createDatabase, actor, script, club, cup, restoreWithRoles, verifyGate });
  await t.test("removed and deleted members lose access without erasing picks or scores", () => {
    verifyMembership(sql, { actor, script, club, cup, save: saves[0], history });
  });
}

module.exports = { verifyHold };
