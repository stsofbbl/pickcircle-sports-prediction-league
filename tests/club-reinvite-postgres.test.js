const assert = require("node:assert/strict");
const test = require("node:test");
const { available, disposableDatabase } = require("./support/postgres.cjs");
const { installClubFixture, read } = require("./support/club-fixture.cjs");

const id = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const owner = id(1), member = id(2), visitor = id(3), club = id(10);
const prototype = read("tests/sql/club-reinvite-prototype.sql");
const apply = "CREATE TEMP TABLE club_reinvite_fixture() ON COMMIT DROP;\n" + prototype;

function as(user, statement) {
  return `SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='${user}';
    ${statement}; RESET ROLE;`;
}

function actor(sql, user, statement) {
  return sql(`BEGIN; ${as(user, statement)} COMMIT;`);
}

const request = `SELECT request_id FROM public.request_club_join('${club}')`;
const review = (key, approve) => `SELECT request_status FROM public.review_club_join_request('${key}',${approve})`;
const issue = (key) => `SELECT reinvite.offer('${key}')`;
const accept = (key) => `SELECT reinvite.accept('${key}')`;
const membership = "SELECT membership_role FROM public.list_my_clubs()";
const history = "SELECT request_id||':'||request_status FROM public.list_my_club_join_requests()";

const inbox = "SELECT invitation FROM reinvite.inbox()";
const pending = `SELECT request_id FROM public.list_pending_club_join_requests('${club}')`;
const remove = (user) => `SELECT public.remove_club_member('${club}','${user}')`;
const cancel = (key) => `SELECT reinvite.cancel('${key}')`;
const copyName = "club_reinvite_test";

function failingStatement(statement, code) {
  // Match SQLSTATE without relying on localized messages.
  return `DO $$ BEGIN
    ${statement.replace(/^SELECT /, "PERFORM ")};
    RAISE EXCEPTION 'expected failure';
  EXCEPTION WHEN SQLSTATE '${code}' THEN NULL; END $$`;
}

function expectFailure(db, user, statement, code = "42501") {
  actor(db, user, failingStatement(statement, code));
}

function legacyRemoval(db) {
  db(`INSERT INTO public.league_members(league_id,user_id,role) VALUES ('${club}','${visitor}','member');`);
  actor(db, owner, remove(visitor));
  const first = actor(db, visitor, request);
  assert.equal(actor(db, visitor, membership), "");
  assert.equal(actor(db, owner, pending), first);
  expectFailure(db, visitor, request, "23505");
  assert.equal(actor(db, owner, review(first, true)), "approved");
  expectFailure(db, owner, review(first, false), "P0002");
  assert.equal(actor(db, visitor, membership), "member");
  assert.equal(actor(db, visitor, history), first + ":approved");
}

// Wait for observed lock contention, not a guessed duration or a second
// call after the first transaction commits.
async function race(db, openSession, user, statement, loserCode) {
  const first = openSession(copyName);
  const second = openSession(copyName);
  const both = Promise.all([first.done, second.done]);

  async function waitFor(condition) {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (db(`SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND ${condition});`) === "t") return;
      await Promise.race([both, new Promise((resolve) => setTimeout(resolve, 20))]);
    }
    throw Error("expected PostgreSQL lock state was not observed");
  }
  try {
    first.input.write(`SET application_name='winner'; BEGIN; ${as(user, statement)}\n`);
    await waitFor("application_name='winner' AND state='idle in transaction' AND query='RESET ROLE;'");
    const retry = loserCode ? failingStatement(statement, loserCode) : statement;
    second.input.end(`SET application_name='contender'; BEGIN; ${as(user, retry)} COMMIT;\n`);
    await waitFor("application_name='contender' AND cardinality(pg_blocking_pids(pid))>0");
    first.input.end("COMMIT;\n");
    const [winner, contender] = await both;
    if (!loserCode) assert.equal(contender, winner);
    return winner;
  } finally {
    if (!first.input.writableEnded) first.input.end("ROLLBACK;\n");
    if (!second.input.writableEnded) second.input.end();
    await Promise.allSettled([first.done, second.done, both]);
  }
}

test("club re-invitation on a disposable copy only", async (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const { sql, restoreCopy, openSession } = disposableDatabase(t);
  installClubFixture(sql);
  assert.throws(() => sql("BEGIN;\n" + apply + "\nROLLBACK;"), /fixture database required/);
  const db = restoreCopy(copyName);
  assert.throws(() => db(prototype), /fixture database required/);
  assert.equal(db("SELECT to_regnamespace('reinvite') IS NULL;"), "t");
  await t.test("removed legacy member without a request must apply and be reviewed", () => legacyRemoval(sql));
  const prior = actor(db, member, request);
  assert.equal(actor(db, owner, review(prior, false)), "rejected");
  // Normalize only the new nullable column. A changed predecessor must still fail.
  const original = () => db(`SELECT jsonb_build_object('previous_id',NULL) || to_jsonb(r)
    FROM public.league_join_requests r WHERE id='${prior}';`);
  const snapshot = original();

  await t.test("rehearsal rolls back to the original rejection and uniqueness rule", () => {
    db("BEGIN;\n" + apply + "\n" + as(owner, issue(prior)) + "\nROLLBACK;");
    assert.equal(db("SELECT to_regnamespace('reinvite') IS NULL;"), "t");
    assert.equal(original(), snapshot);
    expectFailure(db, member, request, "23505");
  });

  db("BEGIN;\n" + apply + "\nCOMMIT;");
  await t.test("legacy members still need approval after the prototype is installed", () => legacyRemoval(db));
  await t.test("only the owner can offer, only the recipient sees it, either can cancel", () => {
    db(`BEGIN; SET LOCAL ROLE anon; ${failingStatement(inbox, "42501")}; ROLLBACK;`);
    expectFailure(db, member, "SELECT 1 FROM reinvite.offers");
    expectFailure(db, member, issue(prior));
    expectFailure(db, visitor, issue(prior));
    const key = actor(db, owner, issue(prior));
    assert.equal(actor(db, owner, issue(prior)), key);
    assert.equal(actor(db, visitor, inbox), "");
    assert.equal(actor(db, member, inbox), key);
    expectFailure(db, visitor, accept(key));
    expectFailure(db, visitor, cancel(key));
    expectFailure(db, member, request, "23505");
    assert.equal(actor(db, owner, pending), "");
    actor(db, member, cancel(key));
    expectFailure(db, member, accept(key));
    const replacement = actor(db, owner, issue(prior));
    assert.notEqual(replacement, key);
    actor(db, owner, cancel(replacement));
    expectFailure(db, member, accept(replacement));
    const expiring = actor(db, owner, issue(prior));
    db(`UPDATE reinvite.offers SET expires_at=now()-interval '1 minute' WHERE id='${expiring}';`);
    assert.equal(actor(db, member, inbox), "");
    expectFailure(db, member, accept(expiring));
    assert.equal(actor(db, member, membership), "");
    assert.equal(original(), snapshot);
  });

  await t.test("losing owner rights invalidates an outstanding invitation", () => {
    const key = actor(db, owner, issue(prior));
    const hidden = db(`BEGIN;
      UPDATE public.league_members SET role='co_owner' WHERE league_id='${club}' AND user_id='${owner}';
      ${as(owner, failingStatement(issue(prior), "42501"))}
      ${as(member, inbox)}
      ${as(member, failingStatement(accept(key), "42501"))}
      ROLLBACK;`);
    assert.equal(hidden, "");
    actor(db, owner, cancel(key));
  });

  await t.test("concurrent offers, consents and reviews have one effect each", async () => {
    const invitation = await race(db, openSession, owner, issue(prior));
    const next = await race(db, openSession, member, accept(invitation), "42501");
    assert.notEqual(next, prior);
    assert.equal(actor(db, member, inbox), "");
    assert.equal(actor(db, member, membership), "");
    assert.equal(actor(db, member, history), next + ":pending\n" + prior + ":rejected");
    assert.equal(actor(db, owner, pending), next);
    expectFailure(db, member, review(next, true));
    expectFailure(db, owner, issue(prior));
    expectFailure(db, owner, issue(next));
    assert.equal(await race(db, openSession, owner, review(next, true), "P0002"), "approved");
    assert.equal(actor(db, member, membership), "member");
    assert.equal(actor(db, member, history), next + ":approved\n" + prior + ":rejected");
    assert.equal(original(), snapshot);
    expectFailure(db, owner, issue(next));

    actor(db, owner, remove(member));
    expectFailure(db, member, request, "23505");
    const secondOffer = actor(db, owner, issue(next));
    const last = actor(db, member, accept(secondOffer));
    assert.equal(actor(db, owner, review(last, false)), "rejected");
    assert.equal(actor(db, member, membership), "");
    assert.equal(actor(db, member, history), last + ":rejected\n" + next + ":approved\n" + prior + ":rejected");
    assert.equal(original(), snapshot);
    assert.equal(sql("SELECT to_regnamespace('reinvite') IS NULL;"), "t");
  });
});
