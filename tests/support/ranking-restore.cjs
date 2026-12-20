// Synthetic #62 -> #58 -> #60 rehearsal only. No production credentials or role dumps.
const assert = require("node:assert/strict");
const { disposableDatabase } = require("./postgres.cjs");
const { verifyPagesRestore } = require("./ranking-pages.cjs");
const { verifyIdentity } = require("./ranking-identity.cjs");
const { verifyHold } = require("./ranking-hold.cjs");
const gateway = "CREATE ROLE authenticator NOLOGIN NOINHERIT; GRANT anon, authenticated TO authenticator;";

const club = "00000000-0000-0000-0000-000000000010";
const cup = "b0000000-0000-4000-8000-000000000099";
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

function submitPicks(sql, inputs) {
  sql(`BEGIN;
    ${inputs}
    SET LOCAL SESSION AUTHORIZATION authenticator;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
    SET LOCAL ROLE authenticated;
    DO $case$ DECLARE draft jsonb;
    BEGIN
      draft:=public.ranking_v1_api_create_draft('${club}','${cup}',auth.uid(),'New Cup','baseball',
        now()+interval '2 days',(SELECT config FROM inputs));
      PERFORM public.ranking_v1_api_open('${club}','${cup}',auth.uid(),draft->>'revision');
    END $case$;
    COMMIT;`);
  for (const [i, pick] of picks.entries()) {
    const saved = asUser(sql, i + 1, `SELECT public.ranking_v1_api_save('${club}','${cup}',auth.uid(),'${JSON.stringify(pick)}');`);
    assert.deepEqual(JSON.parse(saved).prediction, pick);
  }
}

// Use the fixture's closed event so the open cup still tests pre-deadline privacy.
function finalize(sql, revision, result = picks[0]) {
  return JSON.parse(asUser(sql, 1, `SELECT public.ranking_v1_api_finalize(
    '${club}','finalize-case',auth.uid(),'${revision}','${JSON.stringify(result)}');`));
}

function verifyVisibility(sql) {
  const snapshot = (user, event) => JSON.parse(asUser(sql, user,
    `SELECT public.ranking_v1_api_snapshot('${club}','${event}',auth.uid());`));
  for (const [i, pick] of picks.entries()) {
    const open = snapshot(i + 1, cup);
    assert.equal(open.predictionsPublic, false);
    assert.deepEqual(open.ownPrediction, pick);
    assert.deepEqual(open.publishedPredictions, []);
    assert.equal(asUser(sql, i + 1, `SELECT count(*)=1 AND bool_and(user_id=auth.uid())
      FROM public.predictions WHERE event_id='${cup}';`), "t");
    const closed = snapshot(i + 1, "finalize-case");
    assert.deepEqual(closed.result, picks[0]);
    assert.deepEqual(closed.ranking.map(({ playerId, rank, score }) => [playerId, rank, score]), [
      ["00000000-0000-0000-0000-000000000001", 1, 32.8],
      ["00000000-0000-0000-0000-000000000012", 2, 11.6],
    ]);
  }
  for (const event of [cup, "finalize-case"]) assert.throws(() => snapshot(3, event), /ranking scope denied/);
  assert.equal(asUser(sql, 3, `SELECT NOT EXISTS (SELECT FROM public.predictions WHERE event_id='${cup}')
    AND NOT EXISTS (SELECT FROM public.scores WHERE event_id='finalize-case')
    AND NOT EXISTS (SELECT FROM public.results WHERE event_id='finalize-case');`), "t");
}

function restoreWithRoles(t, source) {
  const cluster = disposableDatabase(t);
  const target = source.name ? cluster.createDatabase(source.name) : cluster;
  assert.notEqual(target.sql("SHOW data_directory;"), source.sql("SHOW data_directory;"));
  const archive = source.backup();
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

async function verifyRankingRestore(t, source, { inputs, dataDigest, verifyGate }) {
  const { sql } = source;
  verifyGate(sql);
  sql(gateway);
  submitPicks(sql, inputs);
  const revision = asUser(sql, 1, `SELECT public.ranking_v1_api_review('${club}','finalize-case',auth.uid())->>'revision';`);
  assert.match(revision, /^[a-f0-9]{32}$/);
  await t.test("pause and resume ranking writes on a disposable copy", async (t) => {
    await verifyHold(t, source, { club, cup, picks, revision, dataDigest, verifyGate, finalize, restoreWithRoles });
  });
  assert.equal(finalize(sql, revision).recovered, false);
  verifyVisibility(sql);
  const digest = (run) => [dataDigest(run), run(`
    SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ranking_v1_private.finalize_receipts t;
    SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text) FROM ranking_v1_private.prediction_players t;`)];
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
        const saved = asUser(copy, 2, `SELECT public.ranking_v1_api_save('${club}','${cup}',auth.uid(),'${JSON.stringify(changed)}');`);
        assert.deepEqual(JSON.parse(saved).prediction, changed);
        const view = asUser(copy, 2, `SELECT public.ranking_v1_api_read('${club}',auth.uid(),'snapshot','${cup}',NULL,false);`);
        assert.deepEqual(JSON.parse(view).ownPrediction, changed);
      },
    });
    verifyVisibility(sql);
  });
}

module.exports = { verifyRankingRestore };
