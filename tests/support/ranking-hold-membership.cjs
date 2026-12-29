// Disposable hold DB only. All identities below belong to the synthetic fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const id = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");

function verifyMembership(sql, { actor, script, club, cup, save, history }) {
  // The third account remains an owner elsewhere. Give it a real submission here
  // so removing its membership and deleting account 2 exercise separate paths.
  sql(`BEGIN;
    INSERT INTO public.league_members(league_id,user_id,role) VALUES ('${club}','${id(3)}','member');
    INSERT INTO public.players(league_id,profile_id,display_name) VALUES ('${club}','${id(3)}','Guest');
    ${script("status")}
    ${fs.readFileSync(path.join(__dirname, "../sql/ranking-v1-pages-candidate.sql"), "utf8")}
    ${fs.readFileSync(path.join(__dirname, "../sql/ranking-v1-pages-read.sql"), "utf8")}
    COMMIT;`);
  const request = (user, statement) => sql(actor(user) + statement + "COMMIT;");
  const view = (user, event) => JSON.parse(request(user,
    `SELECT public.ranking_v1_api_read('${club}',auth.uid(),'snapshot','${event}',NULL,false);`));
  assert.equal(request(3, save), "t");
  const before = history();
  sql(script("apply"));
  for (const user of [2, 3]) {
    const current = view(user, cup);
    assert.equal(current.paused, true);
    assert.ok(current.ownPrediction);
    assert.deepEqual(current.publishedPredictions, []);
  }

  assert.throws(() => sql(`DELETE FROM auth.users WHERE id='${id(1)}';`), /club owner must delete/);
  assert.throws(() => request(1, `SELECT public.delete_club('${club}','Fixture Club');`), /ranking writes paused/);
  assert.equal(sql(`SELECT count(*) FROM public.leagues WHERE id='${club}';`), "1");
  assert.equal(history(), before);

  assert.equal(request(1, `SELECT public.remove_club_member('${club}','${id(3)}')->>'history_preserved';`), "true");
  sql(`DELETE FROM auth.users WHERE id='${id(2)}';`);
  assert.equal(sql(`SELECT auth_user_id IS NULL AND deleted_at IS NOT NULL FROM public.profiles WHERE id='${id(2)}';`), "t");
  assert.equal(sql(`SELECT count(*) FROM public.league_members WHERE league_id='${club}'
    AND user_id IN ('${id(2)}','${id(3)}') AND membership_status='removed';`), "2");

  for (const paused of [true, false]) {
    if (!paused) sql(script("resume"));
    for (const user of [2, 3]) {
      assert.throws(() => view(user, cup), /ranking scope denied/);
      assert.throws(() => view(user, "finalize-case"), /ranking scope denied/);
      assert.throws(() => request(user, save), /ranking scope denied/);
      assert.equal(request(user, `SELECT count(*) FROM public.predictions WHERE event_id='${cup}';`), "0");
    }
    const final = view(1, "finalize-case");
    assert.equal(final.paused, paused);
    assert.deepEqual(final.ranking.map(row => row.score), [32.8, 11.6]);
    for (const rows of [final.ranking, final.publishedPredictions]) {
      assert.match(rows.find(row => row.playerId === id(12)).name, /^退会済みメンバー-/);
    }
    assert.equal(history(), before);
  }
}

module.exports = { verifyMembership };
