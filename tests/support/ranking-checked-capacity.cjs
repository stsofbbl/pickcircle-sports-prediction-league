// Only disposable roles and data. Hold the last place open until a second member waits.
const assert = require("node:assert/strict");
const { compete, installComparison } = require("./ranking-checked-save.cjs");
const { tournamentApi } = require("./ranking-deadline.cjs");

async function verifyCheckedCapacity(copy, { actor, club, cup }) {
  const { sql } = copy;
  installComparison(sql);
  const { request, saveArgs, rpc, finalizeTwice } = tournamentApi(actor, club, true);
  const event = "c0000000-0000-4000-a000-000000000009";
  const common = { version: 1, candidateIds: ["a", "b", "c", "d"] };
  const winning = { version: 1, candidateIds: ["b", "d", "a", "c"] };
  const deadline = sql("SELECT clock_timestamp()+interval '12 seconds';");
  const draft = JSON.parse(sql(request(1, event, "create_draft",
    `, 'Capacity Cup','soccer','${deadline}',(SELECT rules FROM public.events WHERE id='${cup}')`)));
  sql(request(1, event, "open", `,'${draft.revision}'`));
  const submit = rpc(event, ...saveArgs(common, null));
  sql(`CREATE TEMP TABLE participants AS SELECT
      ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid AS id FROM generate_series(1,199) i;
    INSERT INTO auth.users(id) SELECT id FROM participants;
    INSERT INTO public.profiles(id,auth_user_id,display_name) SELECT id,id,'Fixture' FROM participants;
    INSERT INTO public.league_members(league_id,user_id,role) SELECT '${club}',id,'member' FROM participants;
    INSERT INTO public.players(league_id,profile_id,display_name) SELECT '${club}',id,'Fixture' FROM participants;
    GRANT SELECT ON participants TO authenticated;
    SET ROLE authenticated;
    DO $fill$ DECLARE u uuid; BEGIN FOR u IN SELECT id FROM participants LOOP
      PERFORM set_config('request.jwt.claim.sub',u::text,true);
      PERFORM ${submit};
    END LOOP; END $fill$;`);
  for (const disconnect of [false, true]) {
    const reply = await compete(copy, actor(1) + `SELECT ${submit} IS NOT NULL;`,
      request(2, event, ...saveArgs(common, null)), disconnect);
    assert.equal(sql(`SELECT count(*)=200 AND count(DISTINCT submission_slot)=200
      FROM ranking_v1_private.prediction_players WHERE event_id='${event}';`), "t");
    if (disconnect) {
      assert.equal(reply.status, "fulfilled");
      assert.deepEqual(JSON.parse(reply.value).prediction, common);
    } else {
      assert.equal(reply.status, "rejected");
      assert.match(reply.reason.message, /ranking prediction capacity reached/);
      assert.equal(sql(request(1, event, "checked_withdraw", `,'${JSON.stringify(common)}'`)), "t");
    }
  }
  sql(request(2, event, ...saveArgs(winning, common)));
  assert.throws(() => sql(request(2, event, ...saveArgs(common, common))), /ranking prediction changed/);
  const before = JSON.parse(sql(request(2, event, "snapshot")));
  assert.deepEqual(before.ownPrediction, winning);
  assert.deepEqual(before.publishedPredictions, []);
  sql(`SELECT pg_sleep(greatest(0,extract(epoch FROM '${deadline}'::timestamptz-clock_timestamp())+0.05));`);
  assert.throws(() => sql(request(2, event, "checked_withdraw", `,'${JSON.stringify(winning)}'`)),
    /ranking prediction closed or unauthorized/);
  const final = finalizeTwice(sql, event, winning);
  assert.equal(final.publishedPredictions.length, 200);
  assert.equal(final.ranking.length, 200);
  assert.equal(final.ranking.filter(row => row.rank === 1).length, 1);
  assert.equal(final.ranking.filter(row => row.rank === 2).length, 199);
  assert.deepEqual(final.publishedPredictions.find(p => p.playerId === final.ranking[0].playerId).prediction, winning);
  assert.equal(sql(`SELECT count(*) FROM public.scores WHERE event_id='${event}';`), "200");
}

module.exports = { verifyCheckedCapacity };
