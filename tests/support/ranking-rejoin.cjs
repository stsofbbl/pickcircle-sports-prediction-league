// Combine the two guarded prototypes only on disposable fixture databases.
const assert = require("node:assert/strict");
const { read } = require("./club-fixture.cjs");
const { compete } = require("./ranking-checked-save.cjs");
const { memberView } = require("./ranking-member-view.cjs");

function joinRequestSql() {
  // Only the missing table and request RPC. Keep the ranking fixture's
  // existing membership policies, triggers, and remove_club_member intact.
  const migration = read("supabase/migrations/20260726150000_add_club_membership_workflow.sql");
  function section(start, end) {
    const from = migration.indexOf(start);
    const to = migration.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return migration.slice(from, to);
  }
  return `
    ${section("create table if not exists public.league_join_requests", "create or replace function public.is_league_member")}
    ${section("create or replace function public.request_club_join", "create or replace function public.list_my_club_join_requests")}
    ${section("create or replace function public.list_pending_club_join_requests", "create or replace function public.review_club_join_request")}
    REVOKE ALL ON FUNCTION public.list_pending_club_join_requests(uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.list_pending_club_join_requests(uuid) TO authenticated;
    REVOKE ALL ON public.league_join_requests FROM anon, authenticated;
    REVOKE ALL ON FUNCTION public.request_club_join(uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.request_club_join(uuid) TO authenticated;
    ${read("supabase/migrations/20260727050621_fix_review_club_join_request_ambiguous_conflict.sql")}
  `;
}

function installJoin(sql) {
  sql(`BEGIN;
    ${joinRequestSql()}
    ${read("tests/sql/ranking-v1-pages-read.sql")}
    COMMIT;`);
}

async function verifyRejoin(source, createDatabase, { actor, club, cup, original, changed }) {
  installJoin(source.sql);
  const member = "00000000-0000-0000-0000-000000000002";
  const request = `SELECT request_id FROM public.request_club_join('${club}');`;
  const remove = `SELECT public.remove_club_member('${club}','${member}');`;
  const { run, snapshot, save, withdraw } = memberView({ actor, club, cup });
  const slot = db => db.sql(`SELECT submission_slot FROM ranking_v1_private.prediction_players
    WHERE event_id='${cup}' AND user_id='${member}';`);
  const legacyApproval = id => `SELECT request_status FROM public.review_club_join_request('${id}',true);`;
  const scopedApproval = (id, key) => `SELECT request_status FROM public.decide_club_request(
    '${club}','${id}','${key}',true);`;
  const retained = slot(source);
  assert.ok(Number(retained) > 0);
  function approve(db, id, old, key) {
    const staleOperations = [save(old, changed), withdraw(old)];
    const review = key ? scopedApproval(id, key) : legacyApproval(id);
    assert.throws(() => run(db, 2, review), key ? /unavailable/ : /club admin permission/);
    assert.throws(() => snapshot(db), /ranking scope denied/);
    for (const statement of staleOperations) {
      assert.throws(() => run(db, 2, statement), /ranking scope denied/);
    }
    assert.equal(run(db, 1, review), "approved");
    assert.throws(() => run(db, 1, review), key ? /unavailable/ : /pending join request not found/);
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
  // Replay each stage after Auth deletion, rolling back for the next stage.
  const erase = `DELETE FROM auth.users WHERE id='${member}';`;
  const archived = (user, statement) => copy.sql(actor(user, erase) + statement + "ROLLBACK;");
  const panel = `SELECT count(*) FROM reinvite.owner_panel('${club}');`;
  const offer = `SELECT reinvite.offer('${prior}');`;
  assert.equal(run(copy, 1, panel), "1");
  assert.equal(archived(1, panel), "0");
  assert.throws(() => archived(1, offer), /unavailable/);
  const invitation = run(copy, 1, offer);
  const accept = `SELECT reinvite.accept('${invitation}');`;
  assert.equal(archived(1, panel), "0");
  assert.equal(archived(2, "SELECT count(*) FROM reinvite.inbox();"), "0");
  assert.throws(() => archived(2, accept), /unavailable/);
  assert.throws(() => archived(2, `SELECT reinvite.cancel('${invitation}');`), /unavailable/);
  assert.throws(() => run(copy, 3, accept), /unavailable/);
  assert.throws(() => snapshot(copy), /ranking scope denied/);
  const next = run(copy, 2, accept);
  assert.throws(() => run(copy, 2, accept), /unavailable/);
  assert.equal(archived(2, "SELECT count(*) FROM reinvite.recipient_panel();"), "0");
  assert.equal(archived(2, `SELECT reinvite.receipt('${invitation}');`), "");
  assert.throws(() => archived(1, `SELECT request_status FROM public.review_club_join_request('${next}',true);`), /unavailable/);
  // Start both review protocols from the same accepted invitation.
  const scoped = createDatabase("scoped_rejoin");
  scoped.restore(copy.backup());
  const oldList = `SELECT request_id FROM public.list_pending_club_join_requests('${club}');`;
  const reviewKey = () => run(scoped, 1, `SELECT review_key FROM public.club_review_queue('${club}')
    WHERE request_id='${next}';`);
  assert.equal(run(scoped, 1, oldList), next);
  const staleKey = reviewKey();
  scoped.sql(`BEGIN;
    REVOKE EXECUTE ON FUNCTION public.review_club_join_request(uuid,boolean),
      public.list_pending_club_join_requests(uuid) FROM PUBLIC,anon,authenticated;
    UPDATE reinvite.review_keys SET review_key=gen_random_uuid();
    COMMIT;`);
  const key = reviewKey();
  assert.ok(staleKey && key && key !== staleKey);
  assert.throws(() => run(scoped, 1, oldList), /permission denied/);
  assert.throws(() => run(scoped, 1, legacyApproval(next)), /permission denied/);
  assert.throws(() => run(scoped, 1, scopedApproval(next, staleKey)), /unavailable/);
  function approveAndEdit(db, reviewKey) {
    const fresh = approve(db, next, previous, reviewKey);
    assert.equal(run(db, 2, save(fresh, changed)), "t");
    assert.deepEqual(snapshot(db).ownPrediction, changed);
    assert.equal(slot(db), retained);
    assert.equal(db.sql(`SELECT count(*) FROM public.league_join_requests
      WHERE requester_id='${member}' AND league_id='${club}' AND status='approved';`), "2");
  }
  approveAndEdit(scoped, key);
  assert.throws(() => snapshot(copy), /ranking scope denied/);
  approveAndEdit(copy);
  // Queue approval behind a real profile archive. A disconnected deletion
  // permits approval (probe rolled back). A committed deletion must prevent it.
  run(copy, 1, remove);
  const last = run(copy, 1, `SELECT reinvite.offer('${next}');`);
  const pending = run(copy, 2, `SELECT reinvite.accept('${last}');`);
  const deletion = "BEGIN;" + erase + "SELECT true;";
  const review = actor(1) + `SELECT request_status FROM public.review_club_join_request('${pending}',true);`;
  assert.deepEqual(await compete(copy, deletion, review + "ROLLBACK;", true),
    { status: "fulfilled", value: "approved" });
  const history = () => copy.sql(`SELECT to_jsonb(p) FROM public.predictions p WHERE user_id='${member}' ORDER BY event_id;
    SELECT to_jsonb(s) FROM public.scores s ORDER BY to_jsonb(s)::text;
    SELECT to_jsonb(r) FROM ranking_v1_private.pick_revisions r WHERE user_id='${member}' ORDER BY event_id;`);
  const before = history();
  const blocked = await compete(copy, deletion, review + "COMMIT;", false);
  assert.equal(blocked.status, "rejected");
  assert.match(blocked.reason.message, /unavailable/);
  assert.equal(copy.sql(`SELECT deleted_at IS NOT NULL AND auth_user_id IS NULL FROM public.profiles WHERE id='${member}';`), "t");
  assert.equal(copy.sql(`SELECT status FROM public.league_join_requests WHERE id='${pending}';`), "pending");
  assert.equal(copy.sql(`SELECT membership_status FROM public.league_members WHERE user_id='${member}' AND league_id='${club}';`), "removed");
  assert.equal(copy.sql(actor(1) + `SELECT request_status FROM public.review_club_join_request('${pending}',false);
    ROLLBACK;`), "rejected");
  assert.equal(history(), before);
  assert.equal(run(copy, 1, panel), "0");
  assert.throws(() => snapshot(copy), /ranking scope denied/);
  assert.throws(() => snapshot(source), /ranking scope denied/);
}

module.exports = { joinRequestSql, verifyRejoin };
