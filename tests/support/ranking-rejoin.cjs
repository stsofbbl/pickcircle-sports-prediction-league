// Combine the two guarded prototypes only on disposable fixture databases.
const assert = require("node:assert/strict");
const { read } = require("./club-fixture.cjs");
const { memberView } = require("./ranking-member-view.cjs");

function installJoin(sql) {
  // Only the missing table and request RPC. Keep the ranking fixture's
  // existing membership policies, triggers, and remove_club_member intact.
  const migration = read("supabase/migrations/20260726150000_add_club_membership_workflow.sql");
  function section(start, end) {
    const from = migration.indexOf(start);
    const to = migration.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return migration.slice(from, to);
  }
  sql(`BEGIN;
    ${section("create table if not exists public.league_join_requests", "create or replace function public.is_league_member")}
    ${section("create or replace function public.request_club_join", "create or replace function public.list_my_club_join_requests")}
    REVOKE ALL ON public.league_join_requests FROM anon, authenticated;
    REVOKE ALL ON FUNCTION public.request_club_join(uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.request_club_join(uuid) TO authenticated;
    ${read("supabase/migrations/20260727050621_fix_review_club_join_request_ambiguous_conflict.sql")}
    ${read("tests/sql/ranking-v1-pages-read.sql")}
    COMMIT;`);
}

function verifyRejoin(source, createDatabase, { actor, club, cup, original, changed }) {
  installJoin(source.sql);
  const member = "00000000-0000-0000-0000-000000000002";
  const request = `SELECT request_id FROM public.request_club_join('${club}');`;
  const remove = `SELECT public.remove_club_member('${club}','${member}');`;
  const { run, snapshot, save, withdraw } = memberView({ actor, club, cup });
  const slot = db => db.sql(`SELECT submission_slot FROM ranking_v1_private.prediction_players
    WHERE event_id='${cup}' AND user_id='${member}';`);
  const retained = slot(source);
  assert.ok(Number(retained) > 0);
  function approve(db, id, old) {
    const staleOperations = [save(old, changed), withdraw(old)];
    const review = `SELECT request_status FROM public.review_club_join_request('${id}',true);`;
    assert.throws(() => run(db, 2, review), /club admin permission/);
    assert.throws(() => snapshot(db), /ranking scope denied/);
    for (const statement of staleOperations) {
      assert.throws(() => run(db, 2, statement), /ranking scope denied/);
    }
    assert.equal(run(db, 1, review), "approved");
    assert.throws(() => run(db, 1, review), /pending join request not found/);
    const current = snapshot(db);
    assert.deepEqual(current.ownPrediction, original);
    assert.notEqual(current.pickRevision, old.pickRevision);
    assert.equal(slot(db), retained);
    for (const statement of staleOperations) {
      assert.throws(() => run(db, 2, statement), /ranking prediction changed/);
    }
    assert.equal(snapshot(db).pickRevision, current.pickRevision);
    return current;
  }

  const initial = snapshot(source);
  run(source, 1, remove);
  const prior = run(source, 2, request);
  const previous = approve(source, prior, initial);
  run(source, 1, remove);
  assert.throws(() => run(source, 2, request), /join request is already pending/);

  const copy = createDatabase("club_reinvite_test");
  copy.restore(source.backup());
  copy.sql("BEGIN; CREATE TEMP TABLE club_reinvite_fixture() ON COMMIT DROP;\n" +
    read("tests/sql/club-reinvite-prototype.sql") + "\nCOMMIT;");
  const invitation = run(copy, 1, `SELECT reinvite.offer('${prior}');`);
  const accept = `SELECT reinvite.accept('${invitation}');`;
  assert.throws(() => run(copy, 3, accept), /unavailable/);
  assert.throws(() => snapshot(copy), /ranking scope denied/);
  const next = run(copy, 2, accept);
  assert.throws(() => run(copy, 2, accept), /unavailable/);
  const fresh = approve(copy, next, previous);
  assert.equal(run(copy, 2, save(fresh, changed)), "t");
  assert.deepEqual(snapshot(copy).ownPrediction, changed);
  assert.equal(slot(copy), retained);
  assert.equal(copy.sql(`SELECT count(*) FROM public.league_join_requests
    WHERE requester_id='${member}' AND league_id='${club}' AND status='approved';`), "2");
  assert.throws(() => snapshot(source), /ranking scope denied/);
}

module.exports = { verifyRejoin };
