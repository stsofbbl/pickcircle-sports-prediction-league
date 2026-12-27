// Only the disposable HTTP fixture. Exercise real schema-cache removal without
// dropping the write gate, the saved predictions or the original functions.
"use strict";
const signatures = [
  "ranking_v1_api_read(uuid,uuid,text,text,timestamptz,boolean)",
  "ranking_v1_api_write_status(uuid,uuid)",
  "ranking_v1_api_checked_save(uuid,text,uuid,jsonb,jsonb,uuid)",
];

function transition(restore) {
  const from = restore ? "ranking_v1_private" : "public";
  const to = restore ? "public" : "ranking_v1_private";
  const moves = signatures.map(signature => `
    ALTER FUNCTION ${from}.${signature} SET SCHEMA ${to};
    REVOKE ALL ON FUNCTION ${to}.${signature} FROM PUBLIC,anon,authenticated;
    ${restore ? `GRANT EXECUTE ON FUNCTION public.${signature} TO authenticated;` : ""}`).join("\n");
  return `BEGIN;
    SET LOCAL search_path=pg_catalog;
    SET LOCAL lock_timeout='1s';
    DO $$ BEGIN
      IF current_database()<>'yoso_ranking_v1_test' OR current_user<>'postgres'
        OR to_regrole('yoso_ranking_authenticator') IS NULL
        OR current_setting('yoso.http_fixture',true) IS DISTINCT FROM 'on'
      THEN RAISE EXCEPTION 'HTTP fixture required'; END IF;
      PERFORM ranking_v1_private.set_hold(true);
      IF (SELECT paused AND comparison_required FROM ranking_v1_private.write_gate
           WHERE singleton FOR UPDATE NOWAIT) IS DISTINCT FROM true
      THEN RAISE EXCEPTION 'ranking pause required'; END IF;
    END $$;
    ${moves}
    ${restore ? "UPDATE ranking_v1_private.pick_revisions SET revision=gen_random_uuid();" : ""}
    NOTIFY pgrst, 'reload schema';
    COMMIT;`;
}

module.exports = { remove: transition(false), restore: transition(true) };
