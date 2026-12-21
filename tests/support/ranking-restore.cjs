// Synthetic #62 -> #58 -> #60 rehearsal only. No production credentials or role dumps.
const assert = require("node:assert/strict");
const { disposableDatabase } = require("./postgres.cjs");
const { verifyPagesRestore } = require("./ranking-pages.cjs");
const { verifyIdentity, verifyRestoredCatalog } = require("./ranking-identity.cjs");
const { verifyHold } = require("./ranking-hold.cjs");
const gateway = "CREATE ROLE authenticator NOLOGIN NOINHERIT; GRANT anon, authenticated TO authenticator;";

const club = "00000000-0000-0000-0000-000000000010";
const cup = "b0000000-0000-4000-8000-000000000099";
const players = ["00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000012"];
const picks = [
  { version: 1, candidateIds: ["a", "b", "c", "d"] },
  { version: 1, candidateIds: ["b", "a", "d", "c"] },
];

function asUser(sql, user, statement) {
  return sql(`BEGIN;
    SET LOCAL SESSION AUTHORIZATION authenticator;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${user}';
    SET LOCAL ROLE authenticated;
    ${statement}
    COMMIT;`);
}

function savePick(sql, user, pick, event = cup) {
  const saved = asUser(sql, user, `SELECT public.ranking_v1_api_save('${club}','${event}',auth.uid(),'${JSON.stringify(pick)}');`);
  assert.deepEqual(JSON.parse(saved).prediction, pick);
}

function submitPicks(sql, inputs, { event = cup, sport = "baseball", orders = picks, interval = "2 days" } = {}) {
  sql(`BEGIN;
    ${inputs}
    SET LOCAL SESSION AUTHORIZATION authenticator;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
    SET LOCAL ROLE authenticated;
    DO $case$ DECLARE draft jsonb;
    BEGIN
      draft:=public.ranking_v1_api_create_draft('${club}','${event}',auth.uid(),'New Cup','${sport}',
        now()+interval '${interval}',(SELECT config FROM inputs));
      PERFORM public.ranking_v1_api_open('${club}','${event}',auth.uid(),draft->>'revision');
    END $case$;
    COMMIT;`);
  for (const [i, pick] of orders.entries()) savePick(sql, i + 1, pick, event);
}

// Use the fixture's closed event so the open cup still tests pre-deadline privacy.
function finalize(sql, revision, result = picks[0]) {
  return JSON.parse(asUser(sql, 1, `SELECT public.ranking_v1_api_finalize(
    '${club}','finalize-case',auth.uid(),'${revision}','${JSON.stringify(result)}');`));
}

function verifyVisibility(sql, expected = picks) {
  const snapshot = (user, event) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_snapshot('${club}','${event}',auth.uid());`));
  for (const [i, pick] of expected.entries()) {
    const open = snapshot(i + 1, cup);
    assert.equal(open.predictionsPublic, false);
    assert.deepEqual(open.ownPrediction, pick);
    assert.deepEqual(open.publishedPredictions, []);
    assert.equal(asUser(sql, i + 1, `SELECT count(*)=1 AND bool_and(user_id=auth.uid())
      FROM public.predictions WHERE event_id='${cup}';`), "t");
    const closed = snapshot(i + 1, "finalize-case");
    assert.deepEqual(closed.result, picks[0]);
    assert.deepEqual(closed.ranking.map(({ playerId, rank, score }) => [playerId, rank, score]), [
      [players[0], 1, 32.8],
      [players[1], 2, 11.6],
    ]);
  }
  for (const event of [cup, "finalize-case"]) assert.throws(() => snapshot(3, event), /ranking scope denied/);
  assert.equal(asUser(sql, 3, `SELECT NOT EXISTS (SELECT FROM public.predictions WHERE event_id='${cup}')
    AND NOT EXISTS (SELECT FROM public.scores WHERE event_id='finalize-case')
    AND NOT EXISTS (SELECT FROM public.results WHERE event_id='finalize-case');`), "t");
}

function restoreWithRoles(t, source, archive = source.backup(), options) {
  const cluster = disposableDatabase(t, options);
  const target = source.name ? cluster.createDatabase(source.name) : cluster;
  assert.notEqual(target.sql("SHOW data_directory;"), source.sql("SHOW data_directory;"));
  // pg_dump does not include cluster roles. A failed restore must leave no partial schema.
  assert.throws(() => target.restore(archive), /role .* does not exist/);
  assert.equal(target.sql("SELECT to_regclass('public.events') IS NULL AND to_regnamespace('ranking_v1_private') IS NULL;"), "t");
  target.sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
  target.sql(gateway);
  target.restore(archive);
  verifyIdentity(source.sql, target.sql);
  return target;
}

function verifyPageAccess(sql) {
  const read = (user, view, id = "NULL", missing = false) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_read('${club}',auth.uid(),'${view}',${id},NULL,${missing});`));
  for (const user of [1, 2]) {
    for (const [view, id] of [["list"], ["more", "'0'"], ["accepting"], ["snapshot", `'${cup}'`]]) {
      const page = read(user, view, id);
      assert.equal(page.paused, false);
      if (view === "snapshot") {
        assert.deepEqual(page.publishedPredictions, []);
        assert.equal(page.eventId, cup);
      } else assert.ok(page.events.some(e => e.id === cup));
    }
    assert.ok(!read(user, "accepting", "NULL", true).events.some(e => e.id === cup));
  }
  assert.throws(() => read(3, "list"), /ranking scope denied/);
  assert.throws(() => read(1, "save"), /invalid ranking read/);
  assert.throws(() => read(1, "list", "'unexpected'"), /invalid ranking read/);
  assert.throws(() => asUser(sql, 1, `SELECT public.ranking_v1_api_read('${club}',
    '00000000-0000-0000-0000-000000000002','list',NULL,NULL,false);`), /ranking scope denied/);
  const accepting = (user, onlyMissing) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_accepting('${club}',auth.uid(),NULL,NULL,${onlyMissing});`)).events;
  const more = (user) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_more('${club}',auth.uid(),'0');`)).events;
  for (const user of [1, 2]) {
    assert.ok(more(user).some((event) => event.id === cup));
    assert.equal(accepting(user, false).find((event) => event.id === cup)?.submitted, true);
    assert.equal(accepting(user, true).some((event) => event.id === cup), false);
  }
  assert.throws(() => more(3), /ranking scope denied/);
  assert.throws(() => accepting(3, true), /ranking scope denied/);
}

// Keep the reference fixture available for independent role/catalog comparisons.
// All saves, the simulated outage and each restore run on a separate test cluster.
function verifyRecoveryPoints(t, reference, { revision, digest, verifyGate }) {
  const { sql, wal } = restoreWithRoles(t, reference, reference.backup(), { archiveWal: true });
  const original = digest(sql);
  wal.backup();
  const first = { version: 1, candidateIds: ["d", "c", "a", "b"] };
  const second = { version: 1, candidateIds: ["c", "d", "b", "a"] };
  savePick(sql, 2, first);
  assert.equal(finalize(sql, revision).recovered, false);
  const confirmed = digest(sql);
  const confirmedSegment = wal.mark("confirmed");
  savePick(sql, 2, second);
  const updated = digest(sql);
  assert.notDeepEqual(updated, confirmed);
  assert.notEqual(wal.mark("updated"), confirmedSegment);

  // A committed edit is not protected just because earlier WAL was archived.
  savePick(sql, 2, picks[1]);
  const tail = digest(sql);
  assert.notDeepEqual(tail, updated);
  wal.interruptBeforeArchive();
  wal.restore({ useArchive: false }, run => {
    assert.deepEqual(digest(run), original);
    assert.notDeepEqual(digest(run), confirmed);
  });
  // Also replay to the end without specifying a target. A named point
  // alone would exclude the last edit even if its WAL had been archived.
  for (const [options, pick, expected] of [
    [{ until: "confirmed" }, first, confirmed],
    [{ until: "updated" }, second, updated],
    [{}, second, updated],
  ]) {
    wal.restore(options, run => {
      assert.deepEqual(digest(run), expected);
      assert.notDeepEqual(digest(run), tail);
      verifyIdentity(reference.sql, run);
      verifyGate(run);
      verifyVisibility(run, [picks[0], pick]);
      const retry = finalize(run, revision);
      assert.equal(retry.recovered, true);
      assert.equal(retry.scoreCount, 2);
      assert.deepEqual(digest(run), expected);
    });
  }
  wal.verifyGap(confirmedSegment, "updated");
  assert.deepEqual(digest(reference.sql), original);
}

async function verifyRankingRestore(t, source, { inputs, dataDigest, verifyGate }) {
  const { sql } = source;
  verifyGate(sql);
  sql(gateway);
  submitPicks(sql, inputs);
  const revision = asUser(sql, 1, `SELECT public.ranking_v1_api_review('${club}','finalize-case',auth.uid())->>'revision';`);
  assert.match(revision, /^[a-f0-9]{32}$/);
  const digest = (run) => [dataDigest(run), run(`
    SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM public.matches t;
    SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ranking_v1_private.finalize_receipts t;
    SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ranking_v1_private.prediction_players t;`)];
  await t.test("physical backup and WAL recover exact ranking points and fail on an archive gap", child => {
    verifyRecoveryPoints(child, source, { revision, digest, verifyGate });
  });
  await t.test("pause and resume ranking writes on a disposable copy", async (t) => {
    await verifyHold(t, source, { club, cup, picks, revision, dataDigest, verifyGate, finalize, restoreWithRoles });
  });
  assert.equal(finalize(sql, revision).recovered, false);
  verifyVisibility(sql);
  const before = digest(sql);
  const restored = restoreWithRoles(t, source).sql;
  assert.deepEqual(digest(restored), before);
  verifyGate(restored);
  verifyVisibility(restored);
  const retry = finalize(restored, revision);
  assert.equal(retry.recovered, true);
  assert.equal(retry.scoreCount, 2);
  assert.throws(() => finalize(restored, revision, picks[1]), /already finalized with different review or result/);
  assert.deepEqual(digest(restored), before);
  assert.deepEqual(digest(sql), before);
  await t.test("catalog and pause RPCs reject drift and retain post-restore predictions across removal", (t) => {
    verifyPagesRestore(sql, {
      restore: () => restoreWithRoles(t, source).sql, verifyGate, digest, verifyAccess: verifyPageAccess,
      changePrediction(copy) {
        const changed = { version: 1, candidateIds: ["d", "c", "b", "a"] };
        savePick(copy, 2, changed);
        const view = asUser(copy, 2, `SELECT public.ranking_v1_api_read('${club}',auth.uid(),'snapshot','${cup}',NULL,false);`);
        assert.deepEqual(JSON.parse(view).ownPrediction, changed);
      },
    });
    verifyVisibility(sql);
  });
  await t.test("six sports preserve separate private picks, deadlines and rankings across two restores", child => {
    verifySportsRestore(child, source, inputs, digest, verifyGate);
    assert.deepEqual(digest(sql), before);
  });
}

// Use the original catalog as the identity reference for both restores.
// pg_restore may represent owner-only grants as default ACLs on the first copy.
function verifySportsRestore(t, source, inputs, digest, verifyGate) {
  const seed = restoreWithRoles(t, source);
  const sports = ["volleyball", "tennis", "table-tennis", "rugby", "swimming", "judo"];
  const events = sports.map((sport, i) => ({
    sport, event: "b0000000-0000-4000-8000-" + String(310 + i).padStart(12, "0"),
    orders: i % 2 ? [picks[1], picks[0]] : picks, podium: i % 2 ? [players[1], players[0]] : players,
  }));
  const snapshot = (sql, user, event) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_snapshot('${club}','${event}',auth.uid());`));
  const close = (sql, event) => asUser(sql, 1,
    `SELECT public.ranking_v1_api_close('${club}','${event}',auth.uid());`);
  const legacy = sql => sql("SELECT to_jsonb(e) FROM public.events e WHERE id='legacy';");
  const original = legacy(source.sql);
  assert.ok(original);
  for (const fixture of events) {
    submitPicks(seed.sql, inputs, { ...fixture, interval: "20 seconds" });
    assert.throws(() => close(seed.sql, fixture.event), /deadline not reached/);
  }
  const open = restoreWithRoles(t, source, seed.backup());
  verifyGate(open.sql);
  assert.deepEqual(digest(open.sql), digest(seed.sql));
  for (const { event, sport, orders } of events) {
    for (const user of [1, 2]) {
      const view = snapshot(open.sql, user, event);
      assert.equal(view.sportType, sport);
      assert.equal(view.predictionsPublic, false);
      assert.deepEqual(view.ownPrediction, orders[user - 1]);
      assert.deepEqual(view.publishedPredictions, []);
      assert.equal(asUser(open.sql, user, `SELECT count(*)=1 AND bool_and(user_id=auth.uid())
        FROM public.predictions WHERE event_id='${event}';`), "t");
    }
    assert.throws(() => snapshot(open.sql, 3, event), /ranking scope denied/);
    assert.equal(asUser(open.sql, 3, `SELECT count(*) FROM public.predictions WHERE event_id='${event}';`), "0");
  }
  // Advance through the actual last deadline without rewriting an open event.
  open.sql(`SELECT pg_sleep(greatest(0, extract(epoch FROM prediction_deadline-clock_timestamp())))
    FROM public.events WHERE id='${events.at(-1).event}';`);
  const receipts = new Map();
  for (const { event, orders } of events) {
    assert.throws(() => savePick(open.sql, 1, orders[1], event), /prediction closed or unauthorized/);
    close(open.sql, event);
    const rev = asUser(open.sql, 1,
      `SELECT public.ranking_v1_api_review('${club}','${event}',auth.uid())->>'revision';`);
    const statement = `SELECT public.ranking_v1_api_finalize(
      '${club}','${event}',auth.uid(),'${rev}','${JSON.stringify(picks[0])}');`;
    assert.throws(() => asUser(open.sql, 2, statement), /ranking scope denied|ranking admin required/);
    const result = JSON.parse(asUser(open.sql, 1, statement));
    assert.equal(result.recovered, false);
    assert.equal(result.scoreCount, 2);
    receipts.set(event, statement);
  }
  const final = restoreWithRoles(t, source, open.backup()).sql;
  verifyRestoredCatalog(open.sql, final);
  verifyGate(final);
  const confirmed = digest(open.sql);
  assert.deepEqual(digest(final), confirmed);
  for (const { event, sport, podium } of events) {
    const retry = JSON.parse(asUser(final, 1, receipts.get(event)));
    assert.equal(retry.recovered, true);
    assert.equal(retry.scoreCount, 2);
    const first = snapshot(final, 1, event);
    assert.equal(first.sportType, sport);
    assert.deepEqual(first.ranking, snapshot(final, 2, event).ranking);
    assert.deepEqual(first.ranking.map(row => [row.rank, row.score]), [[1, 32.8], [2, 11.6]]);
    assert.deepEqual(first.ranking.map(row => row.playerId), podium);
    assert.throws(() => snapshot(final, 3, event), /ranking scope denied/);
  }
  assert.deepEqual(digest(final), confirmed);
  assert.equal(legacy(final), original);
}

module.exports = { verifyRankingRestore };
