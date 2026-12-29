// Synthetic roles only. No logins or cluster-wide role dumps.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const catalog = fs.readFileSync(path.join(__dirname,
  "../../supabase/release-candidates/koshien-http-conflict/restore-catalog-fingerprint.sql"), "utf8");
const identity = fs.readFileSync(path.join(__dirname, "../sql/ranking-restore-identity.sql"), "utf8");

function fingerprint(sql, query, change = "") {
  return sql(`BEGIN ${change ? "" : "READ ONLY"};
    SET LOCAL search_path=pg_catalog;
    ${change}
    ${query}
    ROLLBACK;`);
}

// pg_dump omits explicit owner-only ACLs equal to the default. Expand
// NULL only for private schemas and their tables in this synthetic comparison.
// Keep the original release SQL and its raw comparison unchanged.
const effectiveCatalog = catalog
  .replace("unnest(n.nspacl)", `unnest(CASE WHEN n.nspname IN ('ranking_v1_private','yoso_admin_finalize_private')
    THEN coalesce(n.nspacl,acldefault('n',n.nspowner)) ELSE n.nspacl END)`)
  .replace(/(SELECT 'app_relations',[^;]*?)unnest\(c\.relacl\)/, `$1unnest(CASE WHEN (c.nspname,c.relname) IN (
      ('ranking_v1_private','write_gate'), ('ranking_v1_private','pick_revisions'),
      ('ranking_v1_private','finalize_permits'), ('ranking_v1_private','finalize_receipts'),
      ('ranking_v1_private','management_permits'), ('ranking_v1_private','prediction_players'),
      ('yoso_admin_finalize_private','draft_open_permits'))
    AND c.relkind='r' THEN coalesce(c.relacl,acldefault('r',c.relowner)) ELSE c.relacl END)`);

function verifyCatalog(source, copy, restoredHold) {
  // The hold fixture is itself a pg_restore copy. Its private ACLs may
  // already be NULL. Keep the raw source check for the first restore.
  const original = fingerprint(source, restoredHold ? effectiveCatalog : catalog);
  assert.equal(original.split("\n").length, 18);
  if (!restoredHold) assert.equal(fingerprint(source, effectiveCatalog), original);
  else assert.notEqual(fingerprint(copy, effectiveCatalog,
    "GRANT SELECT ON ranking_v1_private.write_gate TO authenticated;"), original);
  assert.equal(fingerprint(copy, effectiveCatalog), original);
  for (const change of [
    "GRANT USAGE ON SCHEMA ranking_v1_private TO anon;",
    "GRANT SELECT ON yoso_admin_finalize_private.draft_open_permits TO authenticated;",
  ]) assert.notEqual(fingerprint(copy, effectiveCatalog, change), original, change);
}

function verifyIdentity(source, copy) {
  const database = copy("SELECT current_database();");
  assert.match(database, /^(postgres|ranking_hold_test)$/);
  assert.equal(source("SELECT current_database();"), database);
  verifyCatalog(source, copy, database === "ranking_hold_test");
  const expected = fingerprint(source, identity);
  const counts = expected.split("\n").map((row) => {
    const [category, count, digest] = row.split("|");
    assert.match(digest, /^[0-9a-f]{64}$/);
    return [category, Number(count)];
  });
  assert.deepEqual(counts, [["auth_helpers", 1], ["auth_schema", 1], ["memberships", 2], ["roles", 5], ["settings", 0]]);
  assert.equal(fingerprint(copy, identity), expected);

  for (const change of [
    "REVOKE authenticated FROM authenticator;",
    "GRANT anon TO authenticator WITH SET FALSE;",
    "GRANT authenticated TO authenticator WITH INHERIT TRUE;",
    "GRANT authenticated TO authenticator WITH ADMIN OPTION;",
    "GRANT service_role TO authenticated;",
    "ALTER ROLE authenticated BYPASSRLS;",
    "ALTER ROLE authenticator SET search_path TO public;",
    `ALTER ROLE authenticated IN DATABASE ${database} SET row_security TO off;`,
    `ALTER DATABASE ${database} SET search_path TO auth;`,
    "REVOKE USAGE ON SCHEMA auth FROM authenticated;",
    "ALTER FUNCTION auth.uid() SECURITY DEFINER;",
    "REVOKE EXECUTE ON FUNCTION auth.uid() FROM PUBLIC;",
    "CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;",
  ]) assert.notEqual(fingerprint(copy, identity, change), expected, change);
  assert.equal(fingerprint(copy, identity), expected);

  assert.equal(fingerprint(copy, identity, "ALTER ROLE authenticated SET statement_timeout TO 1000;"), expected);

  // A change two grants away leaves the five direct role checks unchanged.
  const chain = "CREATE ROLE bridge; CREATE ROLE leaf; GRANT bridge TO authenticated; GRANT leaf TO bridge;";
  const changed = chain + "ALTER ROLE leaf BYPASSRLS;";
  assert.equal(fingerprint(copy, catalog, chain), fingerprint(copy, catalog, changed));
  assert.notEqual(fingerprint(copy, identity, chain), fingerprint(copy, identity, changed));
  verifyGateway(copy);
}

function verifyGateway(copy) {
  const gateway = "BEGIN; SET LOCAL SESSION AUTHORIZATION authenticator;";
  assert.equal(copy(gateway + `
    SELECT NOT has_function_privilege(current_user,'public.ranking_v1_api_list(uuid,uuid)','EXECUTE');
    SET LOCAL ROLE anon;
    SELECT auth.uid() IS NULL AND NOT has_function_privilege(current_user,'public.ranking_v1_api_list(uuid,uuid)','EXECUTE');
    ROLLBACK;`), "t\nt");
  // Reuse one connection. The first request's claim must not survive COMMIT.
  assert.equal(copy(gateway + `
    SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
    SELECT auth.uid()='00000000-0000-0000-0000-000000000001' AND row_security_active('public.predictions');
    COMMIT;
    ${gateway}
    SET LOCAL ROLE authenticated;
    SELECT auth.uid() IS NULL AND NOT EXISTS (SELECT FROM public.predictions);
    ROLLBACK;`), "t\nt");
  assert.throws(() => copy(gateway + "SET LOCAL ROLE service_role;"), /permission denied to set role/);
}

function verifyRestoredCatalog(first, second) {
  const raw = fingerprint(first, catalog);
  assert.equal(raw.split("\n").length, 18);
  assert.equal(fingerprint(second, catalog), raw);
}

module.exports = { verifyIdentity, verifyRestoredCatalog };
