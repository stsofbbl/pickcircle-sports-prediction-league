const { spawnSync } = require("node:child_process");
const { visit, verifySwitch, verifyLifecycle, verifyHistoryBack } = require("./support/reinvite-browser.cjs");
const assert = require("node:assert/strict");
const test = require("node:test");
const { available, disposableDatabase } = require("./support/postgres.cjs");
const { installClubFixture, read } = require("./support/club-fixture.cjs");

const id = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const owner = id(1), member = id(2), visitor = id(3), club = id(10);
const prototype = read("tests/sql/club-reinvite-prototype.sql");
const apply = "CREATE TEMP TABLE club_reinvite_fixture() ON COMMIT DROP;\n" + prototype;

function installLinkedAccounts(sql) {
  installClubFixture(sql);
  sql(`ALTER TABLE public.players ADD COLUMN display_name text;
    INSERT INTO auth.users(id) SELECT id FROM public.profiles;
    UPDATE public.profiles SET auth_user_id=id;`);
}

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

const candidates = `SELECT prior FROM reinvite.candidates('${club}')`;
const sent = (league) => `SELECT invitation FROM reinvite.owner_panel('${league}') WHERE invitation IS NOT NULL`;
const receipt = (key) => `SELECT reinvite.receipt('${key}')`;
const withdraw = (key) => `SELECT reinvite.cancel('${key}',true)`;
const resumed = "SELECT state FROM reinvite.recipient_panel() ORDER BY state";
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

function endCooldown(db, key) {
  assert.equal(db(`UPDATE reinvite.offers SET blocked_until=now()-interval '1 minute'
    WHERE id='${key}' AND closed_at IS NOT NULL RETURNING id;`), key);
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
async function waitForActivity(db, condition, completion) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (db(`SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND ${condition});`) === "t") return;
    await Promise.race([completion, new Promise((resolve) => setTimeout(resolve, 20))]);
  }
  throw Error("expected PostgreSQL lock state was not observed");
}

async function race(db, openSession, user, statement, loserCode, secondUser = user, secondStatement = statement) {
  const first = openSession(copyName);
  const second = openSession(copyName);
  const both = Promise.all([first.done, second.done]);

  const waitFor = condition => waitForActivity(db, condition, both);
  try {
    first.input.write(`SET application_name='winner'; BEGIN; ${as(user, statement)}\n`);
    await waitFor("application_name='winner' AND state='idle in transaction' AND query='RESET ROLE;'");
    const retry = loserCode ? failingStatement(secondStatement, loserCode) : secondStatement;
    second.input.end(`SET application_name='contender'; BEGIN; ${as(secondUser, retry)} COMMIT;\n`);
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
  installLinkedAccounts(sql);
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
  await t.test("only the owner can offer, only the recipient sees it, either can cancel", async () => {
    db(`BEGIN; SET LOCAL ROLE anon; ${failingStatement(inbox, "42501")}; ROLLBACK;`);
    expectFailure(db, member, "SELECT 1 FROM reinvite.offers");
    expectFailure(db, member, "SELECT 1 FROM reinvite.recipients");
    expectFailure(db, owner, "SELECT 1 FROM reinvite.recipients");
    expectFailure(db, member, issue(prior));
    expectFailure(db, visitor, issue(prior));
    assert.equal(actor(db, visitor, candidates), "");
    assert.equal(actor(db, member, candidates), "");
    assert.equal(actor(db, owner, candidates), prior);
    const key = actor(db, owner, issue(prior));
    assert.equal(actor(db, owner, candidates), "");
    assert.equal(actor(db, owner, issue(prior)), key);
    assert.equal(actor(db, visitor, inbox), "");
    assert.equal(actor(db, member, inbox), key);
    assert.equal(actor(db, owner, sent(club)), key);
    assert.equal(actor(db, member, sent(club)), "");
    expectFailure(db, member, withdraw(key));
    expectFailure(db, owner, cancel(key));
    expectFailure(db, visitor, accept(key));
    expectFailure(db, visitor, cancel(key));
    expectFailure(db, member, request, "23505");
    assert.equal(actor(db, owner, pending), "");
    assert.equal(await race(db, openSession, member, cancel(key), "42501", owner, issue(prior)), key);
    assert.equal(actor(db, owner, sent(club)), "");
    assert.equal(actor(db, owner, receipt(key)), "");
    assert.equal(actor(db, member, receipt(key)), "cancel");
    expectFailure(db, member, accept(key));
    assert.equal(actor(db, owner, candidates), "");
    expectFailure(db, owner, issue(prior));
    endCooldown(db, key);
    assert.equal(actor(db, owner, candidates), prior);
    const replacement = actor(db, owner, issue(prior));
    assert.notEqual(replacement, key);
    assert.equal(await race(db, openSession, owner, withdraw(replacement), "42501", member, accept(replacement)), replacement);
    assert.equal(actor(db, owner, receipt(replacement)), "withdraw");
    assert.equal(actor(db, member, receipt(replacement)), "");
    assert.equal(actor(db, visitor, receipt(replacement)), "");
    expectFailure(db, member, accept(replacement));
    expectFailure(db, owner, issue(prior));
    endCooldown(db, replacement);
    const expiring = actor(db, owner, issue(prior));
    db(`UPDATE reinvite.offers SET expires_at=now()-interval '1 minute' WHERE id='${expiring}';`);
    assert.equal(actor(db, member, inbox), "");
    expectFailure(db, member, accept(expiring));
    expectFailure(db, owner, withdraw(expiring));
    expectFailure(db, member, cancel(expiring));
    assert.equal(actor(db, owner, sent(club)), "");
    assert.equal(actor(db, owner, candidates), prior);
    assert.equal(actor(db, member, membership), "");
    assert.equal(original(), snapshot);
  });

  await t.test("losing owner rights invalidates an outstanding invitation", () => {
    const key = actor(db, owner, issue(prior));
    const hidden = db(`BEGIN;
      UPDATE public.league_members SET role='co_owner' WHERE league_id='${club}' AND user_id='${owner}';
      ${as(owner, failingStatement(issue(prior), "42501"))}
      ${as(owner, sent(club))}
      ${as(owner, failingStatement(withdraw(key), "42501"))}
      ${as(member, failingStatement(cancel(key), "42501"))}
      ${as(member, inbox)}
      ${as(member, failingStatement(accept(key), "42501"))}
      ROLLBACK;`);
    assert.equal(hidden, "");
    actor(db, owner, withdraw(key));
    endCooldown(db, key);
  });

  await t.test("concurrent offers, consents and reviews have one effect each", async () => {
    const invitation = await race(db, openSession, owner, issue(prior));
    const next = await race(db, openSession, member, accept(invitation), "42501");
    assert.notEqual(next, prior);
    assert.equal(actor(db, member, receipt(invitation)), "accept");
    assert.equal(actor(db, owner, receipt(invitation)), "");
    expectFailure(db, owner, withdraw(invitation));
    assert.equal(actor(db, member, inbox), "");
    assert.equal(actor(db, member, membership), "");
    assert.equal(actor(db, member, history), next + ":pending\n" + prior + ":rejected");
    assert.equal(actor(db, owner, pending), next);
    assert.equal(actor(db, member, resumed), "pending");
    assert.equal(actor(db, owner, resumed), "");
    assert.equal(actor(db, visitor, resumed), "");
    db(`BEGIN; SET LOCAL ROLE anon; ${failingStatement(resumed, "42501")}; ROLLBACK;`);
    expectFailure(db, member, review(next, true));
    expectFailure(db, owner, issue(prior));
    expectFailure(db, owner, issue(next));
    assert.equal(await race(db, openSession, owner, review(next, true), "P0002"), "approved");
    assert.equal(actor(db, member, membership), "member");
    assert.equal(actor(db, member, resumed), "approved");
    assert.equal(actor(db, member, history), next + ":approved\n" + prior + ":rejected");
    assert.equal(original(), snapshot);
    expectFailure(db, owner, issue(next));

    actor(db, owner, remove(member));
    assert.equal(actor(db, member, resumed), "");
    expectFailure(db, member, request, "23505");
    assert.equal(actor(db, owner, candidates), next);
    const secondOffer = actor(db, owner, issue(next));
    const last = actor(db, member, accept(secondOffer));
    assert.equal(actor(db, owner, review(last, false)), "rejected");
    assert.equal(actor(db, member, membership), "");
    assert.equal(actor(db, member, resumed), "rejected");
    const fresh = actor(db, owner, issue(last));
    assert.equal(actor(db, member, resumed), "invited");
    actor(db, owner, withdraw(fresh));
    assert.equal(actor(db, member, resumed), "");
    assert.equal(actor(db, member, history), last + ":rejected\n" + next + ":approved\n" + prior + ":rejected");
    assert.equal(original(), snapshot);
    assert.equal(sql("SELECT to_regnamespace('reinvite') IS NULL;"), "t");
  });
});

test("mobile re-invitations use selected history, explicit consent and a separate review", async (t) => {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find((name) => spawnSync(name, ["--version"]).status === 0);
  if ((!chrome || !available) && !process.env.GITHUB_ACTIONS) return t.skip("Chrome or PostgreSQL unavailable");
  assert.ok(chrome && available);
  await t.test("history back clears the previous account before restoring", () => verifyHistoryBack(chrome));
  await t.test("restoring a page requires a fresh session before showing invitations", () => verifyLifecycle(chrome));
  await t.test("switching clubs invalidates old lists, submissions and confirmations", () => verifySwitch(chrome));
  await t.test("a new profile and reload recover only this account's current invitations and reviews", (t) => resumeFlow(t, chrome));
  await t.test("normal responses", (t) => mobileFlow(t, chrome, false));
  await t.test("lost responses and delayed commits", (t) => mobileFlow(t, chrome, true));
  for (const otherDecision of ["accept", "cancel"]) {
    await t.test("recipient sees the confirmed decision from another device: " + otherDecision, async (t) => {
      const { db, first } = twoClubFixture(t);
      const invitation = actor(db, owner, issue(first));
      const action = otherDecision === "accept" ? "cancel" : "accept";
      await visit(chrome, { owner: false, width: 320, action, otherDecision, loseReceipt: true,
        target: actor(db, member, "SELECT club_name FROM reinvite.inbox()") }, (name, args) => {
        if (name === "recipient_panel") {
          return JSON.parse(actor(db, member, "SELECT coalesce(json_agg(r),'[]') FROM reinvite.recipient_panel() r"));
        }
        assert.equal(args.key, invitation);
        if (name === "receipt") return actor(db, member, receipt(invitation));
        assert.equal(name, action);
        const operations = { accept, cancel };
        actor(db, member, operations[otherDecision](invitation));
        expectFailure(db, member, operations[action](invitation));
        return null;
      });
      assert.equal(Boolean(actor(db, owner, pending)), otherDecision === "accept");
      assert.equal(actor(db, member, membership), "");
    });
  }
});

function twoClubFixture(t) {
  const { sql, restoreCopy } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  const other = id(11);
  db(`BEGIN;
    ${apply}
    INSERT INTO public.leagues(id,name,invite_code,created_by) VALUES ('${other}','Other','FIXTURE2','${visitor}');
    INSERT INTO public.league_members(league_id,user_id,role) VALUES ('${other}','${visitor}','owner');
    COMMIT;`);
  const first = actor(db, member, request);
  const second = actor(db, member, `SELECT request_id FROM public.request_club_join('${other}')`);
  actor(db, owner, review(first, false));
  actor(db, visitor, review(second, false));
  return { db, other, first, second };
}

async function resumeFlow(t, chrome) {
  const { db, first, second } = twoClubFixture(t);
  const key = actor(db, owner, issue(first));
  const otherKey = actor(db, visitor, issue(second));
  const next = actor(db, member, accept(key));

  async function resume(user, width, expected) {
    let reads = 0;
    await visit(chrome, { owner: false, action: "resume", width, expected }, (name, args) => {
      assert.equal(name, "recipient_panel");
      assert.deepEqual(args, {});
      reads++;
      return JSON.parse(actor(db, user, "SELECT coalesce(json_agg(r),'[]') FROM reinvite.recipient_panel() r"));
    });
    assert.equal(reads, 2, "new session and hard reload each read once");
  }
  await resume(member, 320, { Test: "承認待ち", Other: "申請期限" });
  await resume(visitor, 390, {});
  actor(db, owner, review(next, true));
  const another = actor(db, member, accept(otherKey));
  actor(db, visitor, review(another, false));
  await resume(member, 390, { Test: "参加中", Other: "承認されませんでした" });
  actor(db, owner, remove(member));
  const fresh = actor(db, visitor, issue(another));
  await resume(member, 320, { Other: "申請期限" });
  actor(db, member, accept(fresh));
  // Simulate loss of the superseding offer, e.g. by issuer FK cascade.
  db(`DELETE FROM reinvite.offers WHERE id='${fresh}';`);
  assert.equal(actor(db, member, resumed), "pending");
  assert.equal(actor(db, owner, pending), "");
}

async function mobileFlow(t, chrome, loseReceipt) {
  const { sql, restoreCopy } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  const rows = (user, call) => JSON.parse(actor(db, user, `SELECT coalesce(json_agg(r),'[]') FROM reinvite.${call} r`));
  const keys = new Map([member, visitor].map((user) => [user, actor(db, user, request)]));
  // One transaction gives both decisions the same timestamp.
  db(`BEGIN;
      UPDATE public.profiles SET display_name='Visitor' WHERE id='${member}';
      UPDATE public.leagues SET name=repeat('W',80) WHERE id='${club}';
      ${as(owner, review(keys.get(member), false))}
      ${as(owner, review(keys.get(visitor), false))}
      COMMIT;`);
  await visit(chrome, { owner: true, action: "ambiguous", width: 320 }, (name) => {
    assert.equal(name, "owner_panel");
    return rows(owner, `owner_panel('${club}')`);
  });
  db(`UPDATE public.profiles SET display_name='<img src=x>'||repeat('W',40) WHERE id='${member}';`);

  for (const user of [member, visitor]) {
    const prior = keys.get(user);
    const target = user === member ? "<img src=x>" : "Visitor";
    const width = user === member ? 320 : 390;
    await visit(chrome, { owner: true, action: "offer", width, target, loseReceipt }, (name, args) => {
      if (name === "owner_panel") return rows(owner, `owner_panel('${club}')`);
      assert.equal(name, "offer");
      assert.equal(args.key, prior);
      return actor(db, owner, issue(prior));
    });
    assert.equal(actor(db, owner, pending), "");
    let key = actor(db, user, inbox);
    // A competing decline also empties the outbox, but does not prove withdrawal.
    const unresolved = loseReceipt && user === member;
    await visit(chrome, { owner: true, action: "withdraw", width, target, loseReceipt, unresolved }, (name, args) => {
      if (name === "owner_panel") return rows(owner, `owner_panel('${club}')`);
      assert.equal(args.key, key);
      if (name === "receipt") {
        // The delayed withdrawal commits immediately before reconciliation.
        if (!unresolved) actor(db, owner, withdraw(key));
        return actor(db, owner, receipt(key));
      }
      assert.equal(name, "withdraw");
      if (!loseReceipt) return actor(db, owner, withdraw(key));
      if (!unresolved) return null;
      actor(db, user, cancel(key));
      expectFailure(db, owner, withdraw(key));
      return null;
    });
    assert.equal(actor(db, user, inbox), "");
    expectFailure(db, owner, issue(prior));
    endCooldown(db, key);
    key = actor(db, owner, issue(prior));
    assert.match(key, /^[0-9a-f-]{36}$/);
    const action = user === member ? "accept" : "cancel";
    await visit(chrome, { owner: false, action, width, loseReceipt, target: "W".repeat(80) }, (name, args) => {
      if (name === "recipient_panel") return rows(user, "recipient_panel()");
      assert.equal(args.key, key);
      if (name === "receipt") return actor(db, user, receipt(key));
      assert.equal(name, action);
      return actor(db, user, user === member ? accept(key) : cancel(key));
    });
    assert.equal(actor(db, user, membership), "");
    assert.equal(actor(db, user, inbox), "");
    if (user === member) {
      const next = actor(db, owner, pending);
      assert.equal(actor(db, user, history), next + ":pending\n" + prior + ":rejected");
      assert.equal(actor(db, owner, review(next, true)), "approved");
      assert.equal(actor(db, user, membership), "member");
    } else {
      assert.equal(actor(db, owner, pending), "");
      assert.equal(actor(db, user, history), prior + ":rejected");
      expectFailure(db, owner, issue(prior));
    }
  }
}

test("declining one club blocks only that invitation path for exactly 168 hours", (t) => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL server binaries unavailable");
  const { db, other, first, second } = twoClubFixture(t);
  const otherCandidates = `SELECT prior FROM reinvite.candidates('${other}')`;
  assert.equal(actor(db, owner, candidates), first);
  assert.equal(actor(db, visitor, candidates), "");
  assert.equal(actor(db, visitor, otherCandidates), second);
  assert.equal(actor(db, owner, otherCandidates), "");
  expectFailure(db, visitor, issue(first));
  expectFailure(db, owner, issue(second));

  const declined = actor(db, owner, issue(first));
  const accepted = actor(db, visitor, issue(second));
  assert.equal(actor(db, owner, sent(other)), "");
  assert.equal(actor(db, visitor, sent(club)), "");
  assert.equal(actor(db, visitor, sent(other)), accepted);
  assert.equal(actor(db, owner, sent(club)), declined);
  expectFailure(db, owner, withdraw(accepted));
  expectFailure(db, visitor, withdraw(declined));
  actor(db, member, cancel(declined));
  assert.equal(db(`SELECT extract(epoch FROM blocked_until-closed_at) = 604800
    FROM reinvite.offers WHERE id='${declined}';`), "t");
  assert.equal(actor(db, member, inbox), accepted);
  const next = actor(db, member, accept(accepted));
  assert.equal(actor(db, visitor, review(next, true)), "approved");
  assert.equal(actor(db, member, "SELECT league_id FROM public.list_my_clubs()"), other);
  assert.equal(actor(db, owner, pending), "");
  expectFailure(db, owner, issue(first));
});

const queue = `SELECT coalesce(jsonb_agg(q),'[]') FROM public.club_review_queue('${club}') q`;
const decide = (row, approve) => `SELECT to_jsonb(d) FROM public.decide_club_request(
  '${row.league_id}','${row.request_id}','${row.review_key}',${approve}) d`;

test("pending review keys follow the application, never the account", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const { sql, restoreCopy, openSession } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  const existing = actor(db, member, request);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  const list = () => JSON.parse(actor(db, owner, queue));
  const [first] = list();
  assert.equal(first.request_id, existing);
  assert.equal(first.reviewable, true);
  assert.notEqual(first.review_key, member);
  assert.deepEqual(Object.keys(first).sort(),
    ["league_id", "request_id", "requested_at", "requester_display_name", "review_key", "reviewable"]);
  expectFailure(db, owner, "SELECT * FROM reinvite.review_keys");
  expectFailure(db, visitor, queue);
  expectFailure(db, member, decide(first, true));
  db(`BEGIN; SET LOCAL ROLE anon; ${failingStatement(queue, "42501")}; ROLLBACK;`);
  const secondId = actor(db, visitor, request);
  const second = list().find(row => row.request_id === secondId);
  assert.notEqual(second.review_key, first.review_key);
  assert.equal(db(`BEGIN;
    DELETE FROM public.league_join_requests WHERE id='${secondId}';
    SELECT review_key FROM reinvite.review_keys;
    ROLLBACK;`), first.review_key);
  assert.deepEqual(list().find(row => row.request_id === secondId), second);
  expectFailure(db, owner, decide({ ...first, review_key: second.review_key }, true));
  expectFailure(db, owner, decide({ ...first, league_id: id(77) }, true));
  expectFailure(db, owner, decide(first, null));
  assert.equal(actor(db, owner, review(secondId, false)), "rejected");
  const count = () => db("SELECT count(*) FROM reinvite.review_keys;");
  assert.equal(count(), "1");
  assert.deepEqual(list(), [first]);
  const result = JSON.parse(await race(db, openSession, owner, decide(first, true), "42501"));
  assert.deepEqual(result, { request_id: existing, league_id: club, review_key: first.review_key, request_status: "approved" });
  assert.equal(count(), "0");
  actor(db, owner, remove(member));
  const invitation = actor(db, owner, issue(existing));
  const successor = actor(db, member, accept(invitation));
  const [next] = list();
  assert.equal(next.request_id, successor);
  assert.notEqual(next.review_key, first.review_key);
  expectFailure(db, owner, decide(first, true));
  expectFailure(db, owner, decide({ ...next, review_key: first.review_key }, true));
  db(`DELETE FROM auth.users WHERE id='${member}';`);
  expectFailure(db, owner, decide(next, true));
  assert.deepEqual(list(), [{ ...next, reviewable: false, requester_display_name: "退会済み" }]);
  assert.equal(JSON.parse(actor(db, owner, decide(next, false))).request_status, "rejected");
  assert.equal(count(), "0");
  assert.equal(actor(db, member, membership), "");
});

test("mobile review uses scoped SQL without exposing the applicant ID", async t => {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find(name => spawnSync(name, ["--version"]).status === 0);
  if ((!chrome || !available) && !process.env.GITHUB_ACTIONS) return t.skip("Chrome or PostgreSQL unavailable");
  assert.ok(chrome && available);
  const { browse } = require("./support/club-browser.cjs");
  for (const [mode, width] of [["active", 320], ["archived", 390], ["lost", 430],
    ["lost-decline", 320], ["lost-both", 390], ["different-id", 430], ["deleted-late", 320], ["ambiguous", 390]]) {
    await t.test(mode, async child => {
      const { sql, restoreCopy } = disposableDatabase(child);
      installLinkedAccounts(sql);
      const db = restoreCopy(copyName);
      db("BEGIN;\n" + apply + "\nCOMMIT;");
      const archive = `DELETE FROM auth.users WHERE id='${member}';`;
      // A display name must not control admission.
      db(`UPDATE public.profiles SET display_name='退会済み' WHERE id='${member}';`);
      const pendingId = actor(db, member, request);
      const archived = mode === "archived" || mode === "lost-decline";
      if (archived) db(archive);
      const [row] = JSON.parse(actor(db, owner, queue));
      const approve = !archived;
      const user = { id: owner, displayName: "Owner", clubRole: "owner" };
      const missing = mode.startsWith("lost") || mode === "deleted-late" || mode === "different-id";
      const uncertain = missing || mode === "ambiguous";
      const reconciled = mode === "lost" || mode === "lost-decline";
      let reads = 0;
      let attempts = 0;
      await browse(chrome, { user, owner: true, scoped: true, archived, approve, uncertain, reconciled, width, clubName: "Test" }, (name, args) => {
        if (name === "list_my_clubs" || name === "list_my_club_join_requests") {
          return { data: JSON.parse(actor(db, owner, `SELECT coalesce(json_agg(r),'[]') FROM public.${name}() r`)) };
        }
        if (name === "club_review_queue") {
          assert.deepEqual(args, { p_league_id: club });
          const data = JSON.parse(actor(db, owner, queue));
          assert.ok(data.every(item => !("requester_id" in item)));
          return { data };
        }
        if (name === "my_club_review") {
          assert.equal(++reads, 1);
          assert.deepEqual(args, { p_league_id: club, p_request_id: pendingId });
          if (mode === "lost-both") return { error: { message: "internal-detail" } };
          const value = actor(db, owner, `SELECT public.my_club_review('${club}','${pendingId}')`);
          const data = value ? JSON.parse(value) : null;
          if (mode === "different-id") data.request_id = id(84);
          return { data };
        }
        assert.equal(name, "decide_club_request");
        assert.deepEqual(args, { p_league_id: club, p_request_id: pendingId, p_review_key: row.review_key, p_approve: approve });
        assert.equal(++attempts, 1);
        if (mode === "deleted-late") {
          db(archive);
          expectFailure(db, owner, decide(row, true));
        } else {
          const receipt = JSON.parse(actor(db, owner, decide(row, approve)));
          assert.ok(!("requester_id" in receipt));
          if (mode === "ambiguous") return { data: [receipt, { ...receipt, request_status: "rejected" }] };
          if (!uncertain) return { data: [receipt] };
        }
        return { error: { message: "internal-detail" } };
      });
      assert.equal(attempts, 1);
      assert.equal(reads, missing ? 1 : 0);
      const expected = mode === "deleted-late" ? "pending" : archived ? "rejected" : "approved";
      assert.equal(db(`SELECT status FROM public.league_join_requests WHERE id='${pendingId}';`), expected);
      assert.equal(actor(db, member, membership), expected === "approved" ? "member" : "");
    });
  }
});

test("only the deciding admin can read a final record while still authorized", t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const { sql, restoreCopy } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  db(`INSERT INTO public.league_members(league_id,user_id,role) VALUES ('${club}','${visitor}','co_owner');`);
  const record = (key, league = club) => `SELECT public.my_club_review('${league}','${key}')`;
  const prior = actor(db, member, request);
  const [row] = JSON.parse(actor(db, owner, queue));
  db("BEGIN;" + as(owner, decide(row, true)) + "ROLLBACK;");
  assert.equal(actor(db, owner, record(prior)), "");
  actor(db, owner, decide(row, false));
  const rejected = { request_id: prior, league_id: club, status: "rejected" };
  assert.deepEqual(JSON.parse(actor(db, owner, record(prior))), rejected);
  db(`BEGIN; SET LOCAL ROLE anon; ${failingStatement(record(prior), "42501")}; ROLLBACK;`);
  for (const user of [member, visitor]) assert.equal(actor(db, user, record(prior)), "");
  assert.equal(actor(db, owner, record(prior, id(81))), "");
  const next = actor(db, member, accept(actor(db, owner, issue(prior))));
  const [second] = JSON.parse(actor(db, visitor, queue));
  actor(db, visitor, decide(second, true));
  assert.deepEqual(JSON.parse(actor(db, visitor, record(next))), { request_id: next, league_id: club, status: "approved" });
  assert.equal(actor(db, owner, record(next)), "");
  assert.deepEqual(JSON.parse(actor(db, owner, record(prior))), rejected);
  actor(db, owner, remove(visitor));
  assert.equal(actor(db, visitor, record(next)), "");
  assert.equal(db("SELECT count(*) FROM reinvite.review_keys;"), "0");
});

test("legacy and scoped reviews serialize opposing decisions in both orders", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const { sql, restoreCopy, openSession } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  for (const [user, scopedFirst] of [[member, true], [visitor, false]]) {
    const key = actor(db, user, request);
    const [row] = JSON.parse(actor(db, owner, queue));
    const scoped = decide(row, true);
    const legacy = review(key, false);
    await race(db, openSession, owner, scopedFirst ? scoped : legacy, scopedFirst ? "P0002" : "42501",
      owner, scopedFirst ? legacy : scoped);
    assert.equal(actor(db, user, membership), scopedFirst ? "member" : "");
    assert.equal(actor(db, user, history), key + (scopedFirst ? ":approved" : ":rejected"));
    assert.equal(actor(db, owner, queue), "[]");
  }
});

function reviewSnapshot(sql) {
  return sql(`SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.league_join_requests r;
    SELECT jsonb_agg(to_jsonb(k) ORDER BY request_id) FROM reinvite.review_keys k;
    SELECT jsonb_agg(to_jsonb(m) ORDER BY league_id,user_id) FROM public.league_members m;
    SELECT jsonb_agg(jsonb_build_array(r.id, p.id IS NOT NULL, a.id IS NOT NULL) ORDER BY r.id)
      FROM public.league_join_requests r
      LEFT JOIN reinvite.recipients p ON p.id=r.requester_id
      LEFT JOIN auth.users a ON a.id=r.requester_id
      WHERE r.status='pending';`);
}

const restartReviews = `REVOKE EXECUTE ON FUNCTION public.list_pending_club_join_requests(uuid) FROM PUBLIC,anon,authenticated;
  UPDATE reinvite.review_keys SET review_key=gen_random_uuid();
  GRANT EXECUTE ON FUNCTION public.decide_club_request(uuid,uuid,uuid,boolean) TO authenticated;`;

test("offline restore rejects stale history and retires both old review paths before reopening", t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const cluster = disposableDatabase(t);
  installLinkedAccounts(cluster.sql);
  const source = cluster.createDatabase(copyName);
  source.restore(cluster.backup());
  const db = source.sql;
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  const prior = actor(db, member, request);
  const pendingId = actor(db, visitor, request);
  const before = JSON.parse(actor(db, owner, queue));
  const closed = before.find(row => row.request_id === prior);
  const open = before.find(row => row.request_id === pendingId);
  const oldDump = source.backup();
  actor(db, owner, decide(closed, false));
  const obsolete = cluster.createDatabase("queue_obsolete");
  obsolete.restore(oldDump);
  const current = cluster.createDatabase("queue_current");
  current.restore(source.backup());

  // Both copies would accept an old screen. Probe only inside rollback.
  const probe = (sql, row) => JSON.parse(sql("BEGIN;" + as(owner, decide(row, true)) + "ROLLBACK;")).request_status;
  assert.equal(probe(obsolete.sql, closed), "approved");
  assert.equal(probe(current.sql, open), "approved");
  const original = reviewSnapshot(db);
  // Synthetic, quiescent databases only. Rotation cannot recover lost decisions.
  function cutover(copy, end) {
    if (reviewSnapshot(copy) !== original) throw Error("review snapshot differs");
    copy(`BEGIN;
      REVOKE EXECUTE ON FUNCTION public.review_club_join_request(uuid,boolean) FROM PUBLIC,anon,authenticated;
      ${restartReviews}
      ${end};`);
  }
  assert.throws(() => cutover(obsolete.sql, "COMMIT"), /snapshot differs/);
  cutover(current.sql, "ROLLBACK");
  assert.equal(reviewSnapshot(current.sql), original);
  assert.equal(current.sql("BEGIN;" + as(owner, review(pendingId, false)) + "ROLLBACK;"), "rejected");
  cutover(current.sql, "COMMIT");
  expectFailure(current.sql, owner, pending);
  expectFailure(current.sql, owner, review(pendingId, false));
  expectFailure(current.sql, owner, decide(open, true));
  expectFailure(current.sql, owner, decide(closed, true));
  const [fresh] = JSON.parse(actor(current.sql, owner, queue));
  assert.equal(fresh.request_id, pendingId);
  assert.notEqual(fresh.review_key, open.review_key);
  assert.equal(JSON.parse(actor(current.sql, owner, decide(fresh, true))).request_status, "approved");
  assert.equal(actor(current.sql, visitor, membership), "member");
  assert.equal(actor(current.sql, member, history), prior + ":rejected");
  assert.equal(actor(db, visitor, membership), "");
  assert.equal(reviewSnapshot(db), original);
});

// These grants cover only the five entry points exercised by this fixture.
// Commit their removal independently so a lock timeout cannot reopen writes.
const pauseApplications = `REVOKE EXECUTE ON FUNCTION public.request_club_join(uuid),
  reinvite.accept(uuid),public.remove_club_member(uuid,uuid),public.review_club_join_request(uuid,boolean),
  public.decide_club_request(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;`;
// Disposable fixture only. No managed Auth tables are accessed by this test.
const lockApplications = `LOCK TABLE public.league_join_requests, reinvite.review_keys,
  public.league_members, public.profiles, auth.users IN EXCLUSIVE MODE`;

function assertOtherPathsPaused(db, card) {
  expectFailure(db, owner, review(card.request_id, false));
  expectFailure(db, visitor, request);
  for (const rpc of ["public.request_club_join(uuid)", "reinvite.accept(uuid)", "public.remove_club_member(uuid,uuid)"]) {
    assert.equal(db(`SELECT has_function_privilege('authenticated','${rpc}','EXECUTE');`), "f", rpc);
  }
}

function assertPaused(db, card) {
  assertOtherPathsPaused(db, card);
  expectFailure(db, owner, decide(card, false));
}

async function backupWithQueuedReview(source, card, pendingCard, scoped, commit) {
  const statement = scoped ? decide(card, true) : review(card.request_id, true);
  const db = source.sql;
  const blocker = source.open(), reviewer = source.open(), gate = source.open();
  const sessions = [blocker, reviewer, gate];
  const done = Promise.all(sessions.map(session => session.done));
  const wait = condition => waitForActivity(db, condition, done);
  try {
    blocker.input.write(`SET application_name='holder'; BEGIN;
      SELECT id FROM public.league_join_requests WHERE id='${card.request_id}' FOR UPDATE;\n`);
    await wait("application_name='holder' AND state='idle in transaction'");
    reviewer.input.end(`SET application_name='reviewer'; BEGIN; ${as(owner, statement)} ${commit ? "COMMIT" : "ROLLBACK"};\n`);
    await wait("application_name='reviewer' AND cardinality(pg_blocking_pids(pid))>0");

    db("BEGIN;" + pauseApplications + "COMMIT;");
    db(`BEGIN; SET LOCAL lock_timeout='100ms'; ${failingStatement(lockApplications, "55P03")}; ROLLBACK;`);
    assertPaused(db, pendingCard);
    gate.input.write(`SET application_name='drain'; BEGIN; SET LOCAL lock_timeout='5s'; ${lockApplications};\n`);
    await wait("application_name='drain' AND cardinality(pg_blocking_pids(pid))>0");
    blocker.input.end("COMMIT;\n");
    assert.match(await reviewer.done, /approved/);
    await wait("application_name='drain' AND state='idle in transaction'");
    // EXCLUSIVE still permits the separate pg_dump connection to read.
    db(`BEGIN; SET LOCAL lock_timeout='100ms';
      ${failingStatement(`DELETE FROM auth.users WHERE id='${visitor}'`, "55P03")}; ROLLBACK;`);
    const expected = reviewSnapshot(db);
    const rights = functionAccess(db);
    const dump = source.backup();
    assert.equal(db(`SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON l.pid=a.pid
      WHERE a.datname=current_database() AND a.application_name='drain' AND l.granted
        AND l.mode='ExclusiveLock' AND l.locktype='relation' AND l.relation IN
        ('public.league_join_requests'::regclass,'reinvite.review_keys'::regclass,'public.league_members'::regclass,
          'public.profiles'::regclass,'auth.users'::regclass);`), "5");
    gate.input.end("COMMIT;\n");
    await done;
    return { dump, expected, rights };
  } finally {
    for (const { input } of sessions) if (!input.writableEnded) input.end("ROLLBACK;\n");
    await Promise.allSettled([done, ...sessions.map(session => session.done)]);
  }
}

// pg_dump does not recreate cluster roles. Compare effective rights by
// signature, since object identifiers differ between independent clusters.
function functionAccess(sql) {
  return sql(`SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), r.rolname,
      has_schema_privilege(r.oid,n.oid,'USAGE'), has_function_privilege(r.oid,p.oid,'EXECUTE')
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles r
    WHERE n.nspname IN ('public','reinvite') AND r.rolname IN ('anon','authenticated')
    ORDER BY 1,2,3,4;`);
}

function restoreReviewCopy(t, source, dump, expected) {
  const restored = disposableDatabase(t).createDatabase("after_wait");
  const copy = restored.sql;
  assert.notEqual(copy("SHOW data_directory;"), source.sql("SHOW data_directory;"));
  assert.throws(() => restored.restore(dump), /role .* does not exist/);
  assert.equal(copy("SELECT to_regnamespace('reinvite') IS NULL AND to_regclass('public.league_join_requests') IS NULL;"), "t");
  copy("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;");
  restored.restore(dump);
  const rights = functionAccess(source.sql);
  assert.ok(rights.includes("review_club_join_request") && rights.includes("decide_club_request"));
  assert.equal(reviewSnapshot(copy), expected);
  assert.equal(functionAccess(copy), rights);

  // Data can match even when a default grant or inherited privilege reopens a retired path.
  const grantReview = "GRANT EXECUTE ON FUNCTION public.review_club_join_request(uuid,boolean) TO";
  for (const change of [
    `${grantReview} authenticated;`,
    `${grantReview} PUBLIC;`,
    `CREATE ROLE fixture_reviewer NOLOGIN; ${grantReview} fixture_reviewer;
      GRANT fixture_reviewer TO authenticated;`,
    "REVOKE USAGE ON SCHEMA reinvite FROM authenticated;",
  ]) {
    const drift = sql => copy(`BEGIN; ${change} ${sql} ROLLBACK;`);
    assert.equal(reviewSnapshot(drift), expected);
    assert.notEqual(functionAccess(drift), rights, change);
    assert.equal(functionAccess(copy), rights);
  }
  return copy;
}

// The source and copy are quiescent fixtures here, not a cross-cluster transaction.
function resumeReviewCopy(source, copy, expected, rights) {
  if (reviewSnapshot(source) !== expected || reviewSnapshot(copy) !== expected) {
    throw Error("review snapshot differs");
  }
  if (functionAccess(source) !== rights || functionAccess(copy) !== rights) throw Error("review access differs");
  copy("BEGIN;" + restartReviews + "COMMIT;");
}

test("restore waits for reviews already queued when applications pause", async t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  for (const scoped of [false, true]) for (const commit of [true, false]) {
    await t.test((scoped ? "scoped" : "legacy") + (commit ? " commit" : " rollback"), async child => {
      const cluster = disposableDatabase(child);
      installLinkedAccounts(cluster.sql);
      const source = cluster.createDatabase(copyName);
      source.restore(cluster.backup());
      const db = source.sql;
      db("BEGIN;\n" + apply + "\nCOMMIT;");
      const key = actor(db, member, request);
      const other = actor(db, visitor, request);
      const cards = JSON.parse(actor(db, owner, queue));
      const card = cards.find(row => row.request_id === key);
      const pendingCard = cards.find(row => row.request_id === other);
      const before = reviewSnapshot(db);
      const { dump, expected, rights } = await backupWithQueuedReview(source, card, pendingCard, scoped, commit);
      assert.equal(expected === before, !commit);
      const copy = restoreReviewCopy(child, source, dump, expected);
      assert.equal(actor(copy, member, history), key + (commit ? ":approved" : ":pending"));
      assert.equal(actor(copy, member, membership), commit ? "member" : "");
      assertPaused(copy, pendingCard);
      copy("BEGIN;" + restartReviews + "ROLLBACK;");
      assertPaused(copy, pendingCard);
      assert.equal(reviewSnapshot(copy), expected);
      assert.equal(functionAccess(copy), functionAccess(db));
      resumeReviewCopy(db, copy, expected, rights);
      assertOtherPathsPaused(copy, pendingCard);
      expectFailure(copy, owner, pending);
      expectFailure(copy, owner, decide(pendingCard, false));
      expectFailure(copy, owner, decide(card, false));
      const refreshed = JSON.parse(actor(copy, owner, queue)).find(row => row.request_id === other);
      assert.equal(JSON.parse(actor(copy, owner, decide(refreshed, false))).request_status, "rejected");
      assert.equal(actor(copy, member, history), key + (commit ? ":approved" : ":pending"));
      assert.equal(reviewSnapshot(db), expected);
    });
  }
});

test("a mobile legacy review fails closed at cutover and a refreshed scoped screen can decide", async t => {
  const chrome = process.env.CHROME_BIN || ["google-chrome", "chromium", "chromium-browser"]
    .find(name => spawnSync(name, ["--version"]).status === 0);
  if ((!chrome || !available) && !process.env.GITHUB_ACTIONS) return t.skip("Chrome or PostgreSQL unavailable");
  assert.ok(chrome && available);
  const { browse } = require("./support/club-browser.cjs");
  const { sql, restoreCopy } = disposableDatabase(t);
  installLinkedAccounts(sql);
  const db = restoreCopy(copyName);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  const key = actor(db, member, request);
  const [old] = JSON.parse(actor(db, owner, queue));
  const user = { id: owner, displayName: "Owner", clubRole: "owner" };
  const screen = { user, owner: true, approve: true, archived: false, width: 320, clubName: "Test" };
  const rows = call => JSON.parse(actor(db, owner, `SELECT json_agg(r) FROM public.${call} r`) || "[]");
  const attempts = [];
  await browse(chrome, { ...screen, uncertain: true }, (name, args) => {
    if (name === "list_my_clubs" || name === "list_my_club_join_requests") return { data: rows(name + "()") };
    if (name === "list_pending_club_join_requests") {
      assert.deepEqual(args, { p_league_id: club });
      return { data: rows(`list_pending_club_join_requests('${club}')`) };
    }
    assert.equal(name, "review_club_join_request");
    assert.deepEqual(args, { p_request_id: key, p_approve: true });
    attempts.push(name);
    // The screen has loaded, but the database now requires a fresh scoped key.
    db("BEGIN;" + pauseApplications + restartReviews + "COMMIT;");
    expectFailure(db, owner, review(key, true));
    return { error: { code: "42501", message: "internal-detail" } };
  });
  assert.equal(actor(db, member, membership), "");
  assert.equal(actor(db, member, history), key + ":pending");
  expectFailure(db, owner, pending);
  expectFailure(db, owner, decide(old, true));
  const [fresh] = JSON.parse(actor(db, owner, queue));
  assert.notEqual(fresh.review_key, old.review_key);
  await browse(chrome, { ...screen, scoped: true }, (name, args) => {
    if (name === "list_my_clubs" || name === "list_my_club_join_requests") return { data: rows(name + "()") };
    if (name === "club_review_queue") {
      assert.deepEqual(args, { p_league_id: club });
      return { data: JSON.parse(actor(db, owner, queue)) };
    }
    assert.equal(name, "decide_club_request");
    assert.deepEqual(args, { p_league_id: club, p_request_id: key, p_review_key: fresh.review_key, p_approve: true });
    attempts.push(name);
    return { data: [JSON.parse(actor(db, owner, decide(fresh, true)))] };
  });
  assert.deepEqual(attempts, ["review_club_join_request", "decide_club_request"]);
  assert.equal(actor(db, member, history), key + ":approved");
  assert.equal(actor(db, member, membership), "member");
});

test("a paused restore must not re-enable a pending applicant archived after backup", t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const cluster = disposableDatabase(t);
  installLinkedAccounts(cluster.sql);
  const source = cluster.createDatabase(copyName);
  source.restore(cluster.backup());
  const db = source.sql;
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  actor(db, member, request);
  const [card] = JSON.parse(actor(db, owner, queue));
  assert.equal(card.reviewable, true);
  db(pauseApplications);
  const before = reviewSnapshot(db);
  const rights = functionAccess(db);
  const stale = source.backup();

  // Synthetic Auth deletion after the backup lock has been released.
  db(`DELETE FROM auth.users WHERE id='${member}';`);
  const after = reviewSnapshot(db);
  assert.notEqual(before, after);
  assert.equal(JSON.parse(actor(db, owner, queue))[0].reviewable, false);
  const target = disposableDatabase(t);
  target.sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;");
  const obsolete = target.createDatabase("before_archive");
  obsolete.restore(stale);
  assert.equal(functionAccess(obsolete.sql), functionAccess(db));
  assert.equal(reviewSnapshot(obsolete.sql), before);
  assert.throws(() => resumeReviewCopy(db, obsolete.sql, before, rights), /snapshot differs/);
  assert.throws(() => resumeReviewCopy(db, obsolete.sql, after, rights), /snapshot differs/);
  assertPaused(obsolete.sql, card);
  assert.equal(reviewSnapshot(obsolete.sql), before);

  const current = target.createDatabase("after_archive");
  current.restore(source.backup());
  const grant = "GRANT EXECUTE ON FUNCTION public.remove_club_member(uuid,uuid) TO authenticated;";
  current.sql(grant);
  assert.throws(() => resumeReviewCopy(db, current.sql, after, rights), /access differs/);
  db(grant);
  assert.throws(() => resumeReviewCopy(db, current.sql, after, rights), /access differs/);
  assert.equal(reviewSnapshot(current.sql), after);
  db(pauseApplications);
  current.sql(pauseApplications);
  assertPaused(current.sql, card);
  resumeReviewCopy(db, current.sql, after, rights);
  const [fresh] = JSON.parse(actor(current.sql, owner, queue));
  assert.equal(fresh.reviewable, false);
  expectFailure(current.sql, owner, decide(fresh, true));
  assert.equal(actor(current.sql, member, membership), "");
});

test("pausing reviews also holds removal of current club members", t => {
  if (!available && !process.env.GITHUB_ACTIONS) return t.skip("PostgreSQL unavailable");
  const cluster = disposableDatabase(t);
  installLinkedAccounts(cluster.sql);
  const db = cluster.restoreCopy(copyName);
  db("BEGIN;\n" + apply + "\nCOMMIT;");
  const approved = actor(db, visitor, request);
  actor(db, owner, review(approved, true));
  const removed = db("BEGIN;" + as(owner, remove(visitor)) + "ROLLBACK;");
  assert.equal(JSON.parse(removed).removed, true);
  db(pauseApplications);
  expectFailure(db, owner, remove(visitor));
  assert.equal(actor(db, visitor, membership), "member");
});
